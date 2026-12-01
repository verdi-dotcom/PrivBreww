const express = require('express');
const db = require('../db');
const { requireRoles } = require('../middleware/auth');

const router = express.Router();

function canAccessThread(user, guestSessionId, thread) {
    if (!thread) return false;
    if (user.role === 'Admin' || user.role === 'SuperAdmin') return true;
    if (user.role === 'LoggedIn_User') {
        return thread.userId === user.id || (thread.guestSessionId && thread.guestSessionId === guestSessionId);
    }
    return thread.guestSessionId === guestSessionId;
}

function buildVerifiedOrderSnapshot(data, rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return null;
    const tokens = code.split('|').map(t => t.trim()).filter(Boolean);

    const order = data.orders.find(o => {
        const inv = o.invoice.toUpperCase();
        const pk = (o.pickupCode || '').toUpperCase();
        return tokens.includes(inv) || tokens.includes(pk) || inv === code || pk === code;
    });

    if (!order) return { error: 'Order ID / QR Pickup tidak ditemukan di sistem.' };

    const isVerified = ['processing', 'completed', 'refund_requested', 'refunded', 'refund_rejected'].includes(order.status);
    if (!isVerified) {
        return {
            error: `Order ${order.invoice} masih berstatus "${order.status}" (belum terverifikasi pembayarannya).`
        };
    }

    return {
        snapshot: {
            invoice: order.invoice,
            pickupCode: order.pickupCode,
            status: order.status,
            fulfillment: order.fulfillment,
            finalAmount: order.finalAmount,
            itemsSummary: order.items.map(i => `${i.qty}x ${i.name}`).join(', ')
        }
    };
}

router.get('/threads', (req, res) => {
    const data = db.read();
    let threads = data.chatThreads;

    if (req.user.role !== 'Admin' && req.user.role !== 'SuperAdmin') {
        threads = threads.filter(t => canAccessThread(req.user, req.guestSessionId, t));
    }

    const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({ threads: sorted });
});

router.post('/threads', requireRoles('Guest_User', 'LoggedIn_User'), (req, res) => {
    const { serviceGroup, templateType, verifiedOrderInvoice, subject, messageText } = req.body || {};

    const validGroups = ['customer_service', 'account_service', 'feedback'];
    if (!validGroups.includes(serviceGroup)) {
        return res.status(400).json({ error: 'Kategori layanan chat tidak valid.' });
    }

    const cleanText = String(messageText || '').trim();
    if (!cleanText) {
        return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
    }

    const data = db.read();
    let orderSnapshot = null;

    if (verifiedOrderInvoice && String(verifiedOrderInvoice).trim()) {
        const check = buildVerifiedOrderSnapshot(data, verifiedOrderInvoice);
        if (check.error) {
            return res.status(400).json({ error: check.error });
        }
        orderSnapshot = check.snapshot;
    } else if (templateType === 'Tanya Status Progress') {
        return res.status(400).json({
            error: 'Untuk template "Tanya Status Progress", silakan sertakan Order ID yang sudah terverifikasi pembayarannya.'
        });
    }

    const now = Date.now();
    let createdThread = null;

    db.update(d => {
        const threadId = 'CHAT-' + String(now).slice(-6) + '-' + Math.floor(10 + Math.random() * 89);
        createdThread = {
            id: threadId,
            senderType: req.user.role,
            userId: req.user.role === 'LoggedIn_User' ? req.user.id : null,
            guestSessionId: req.user.role === 'Guest_User' ? req.guestSessionId : null,
            senderName: req.user.name || 'Pelanggan 01',
            serviceGroup,
            templateType: String(templateType || 'General Chat').trim(),
            verifiedOrderInvoice: orderSnapshot ? orderSnapshot.invoice : null,
            subject: String(subject || templateType || 'Pertanyaan Pelanggan').trim().slice(0, 140),
            status: 'open',
            createdAt: now,
            updatedAt: now,
            messages: [
                {
                    id: 1,
                    senderRole: 'customer',
                    senderName: req.user.name || 'Pelanggan 01',
                    text: cleanText,
                    orderRef: orderSnapshot,
                    createdAt: now
                }
            ]
        };

        d.chatThreads.unshift(createdThread);
        db.addAuditLog(d, req.user, 'LIVE_CHAT', `Thread chat baru "${createdThread.templateType}" dibuat (${req.user.role}).`);
    });

    res.status(201).json({ thread: createdThread });
});

router.post('/threads/:id/messages', (req, res) => {
    const threadId = String(req.params.id || '').trim();
    const { messageText, verifiedOrderInvoice } = req.body || {};
    const cleanText = String(messageText || '').trim();

    if (!cleanText) {
        return res.status(400).json({ error: 'Isi pesan tidak boleh kosong.' });
    }

    const data = db.read();
    let orderSnapshot = null;
    if (verifiedOrderInvoice && String(verifiedOrderInvoice).trim()) {
        const check = buildVerifiedOrderSnapshot(data, verifiedOrderInvoice);
        if (check.error) {
            return res.status(400).json({ error: check.error });
        }
        orderSnapshot = check.snapshot;
    }

    let updatedThread = null;
    let errorMsg = null;

    db.update(d => {
        const thread = d.chatThreads.find(t => t.id === threadId);
        if (!thread) {
            errorMsg = { status: 404, msg: 'Percakapan tidak ditemukan.' };
            return;
        }
        if (!canAccessThread(req.user, req.guestSessionId, thread)) {
            errorMsg = { status: 403, msg: 'Akses ditolak untuk percakapan ini.' };
            return;
        }

        const isStaff = req.user.role === 'Admin' || req.user.role === 'SuperAdmin';
        const now = Date.now();
        const msg = {
            id: (thread.messages[thread.messages.length - 1]?.id || 0) + 1,
            senderRole: isStaff ? 'staff' : 'customer',
            senderName: req.user.name || (isStaff ? 'Admin Gerai' : 'Pelanggan 01'),
            text: cleanText,
            orderRef: orderSnapshot,
            createdAt: now
        };

        thread.messages.push(msg);
        thread.updatedAt = now;
        if (!isStaff && thread.status === 'resolved') {
            thread.status = 'open';
        }
        if (orderSnapshot && !thread.verifiedOrderInvoice) {
            thread.verifiedOrderInvoice = orderSnapshot.invoice;
        }

        updatedThread = thread;
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ thread: updatedThread });
});

router.patch('/threads/:id/status', (req, res) => {
    const threadId = String(req.params.id || '').trim();
    const { status } = req.body || {};
    if (!['open', 'resolved'].includes(status)) {
        return res.status(400).json({ error: 'Status thread harus open atau resolved.' });
    }

    let updated = null;
    let errorMsg = null;

    db.update(d => {
        const thread = d.chatThreads.find(t => t.id === threadId);
        if (!thread) {
            errorMsg = { status: 404, msg: 'Percakapan tidak ditemukan.' };
            return;
        }
        if (!canAccessThread(req.user, req.guestSessionId, thread)) {
            errorMsg = { status: 403, msg: 'Akses ditolak.' };
            return;
        }
        thread.status = status;
        thread.updatedAt = Date.now();
        updated = thread;
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ thread: updated });
});

module.exports = router;
