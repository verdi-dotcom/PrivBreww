const express = require('express');
const db = require('../db');
const { requireRoles } = require('../middleware/auth');

const router = express.Router();

function canAccessRefund(user, guestSessionId, order) {
    if (!order) return false;
    if (user.role === 'Admin' || user.role === 'SuperAdmin') return true;
    if (user.role === 'LoggedIn_User') {
        return order.userId === user.id || (order.guestSessionId && order.guestSessionId === guestSessionId);
    }
    return order.guestSessionId === guestSessionId || order.guestSessionId === 'GUEST-SEED-01';
}

router.get('/', (req, res) => {
    const data = db.read();
    if (req.user.role === 'Admin' || req.user.role === 'SuperAdmin') {
        return res.json({ refunds: data.refundRequests });
    }
    const visible = data.refundRequests.filter(r => {
        if (req.user.role === 'LoggedIn_User') {
            return r.userId === req.user.id || (r.guestSessionId && r.guestSessionId === req.guestSessionId);
        }
        return r.guestSessionId === req.guestSessionId || r.guestSessionId === 'GUEST-SEED-01';
    });
    res.json({ refunds: visible });
});

router.post('/', requireRoles('Guest_User', 'LoggedIn_User'), (req, res) => {
    const { orderInvoice, reasonCategory, reasonDetail, refundMethod, refundAccount } = req.body || {};
    const inv = String(orderInvoice || '').trim().toUpperCase();
    const cleanReasonCat = String(reasonCategory || '').trim();
    const cleanDetail = String(reasonDetail || '').trim();
    const cleanMethod = String(refundMethod || 'Transfer Bank / E-Wallet').trim();
    const cleanAccount = String(refundAccount || '').trim();

    if (!inv || !cleanReasonCat || cleanDetail.length < 5) {
        return res.status(400).json({ error: 'Order ID, alasan refund, dan detail penjelasan (min. 5 karakter) wajib diisi.' });
    }
    if (cleanMethod !== 'Konversi ke Discount Points (DP)' && !cleanAccount) {
        return res.status(400).json({ error: 'Nomor rekening / e-wallet tujuan pengembalian dana wajib diisi.' });
    }
    if (cleanMethod === 'Konversi ke Discount Points (DP)' && req.user.role !== 'LoggedIn_User') {
        return res.status(400).json({ error: 'Konversi ke Discount Points hanya tersedia untuk Member (LoggedIn_User).' });
    }

    let created = null;
    let errorMsg = null;

    db.update(d => {
        const order = d.orders.find(o => o.invoice.toUpperCase() === inv);
        if (!order) {
            errorMsg = { status: 404, msg: 'Pesanan tidak ditemukan.' };
            return;
        }
        if (!canAccessRefund(req.user, req.guestSessionId, order)) {
            errorMsg = { status: 403, msg: 'Anda tidak memiliki akses untuk mengajukan refund pada pesanan ini.' };
            return;
        }
        if (!['processing', 'completed', 'refund_rejected'].includes(order.status)) {
            errorMsg = {
                status: 400,
                msg: `Pesanan berstatus "${order.status}" tidak dapat diajukan refund (hanya pesanan yang sudah dibayar).`
            };
            return;
        }
        const activeReq = d.refundRequests.find(r => r.orderInvoice === order.invoice && r.status === 'pending');
        if (activeReq) {
            errorMsg = { status: 409, msg: 'Pengajuan refund untuk pesanan ini sudah sedang diproses.' };
            return;
        }

        order.previousStatusBeforeRefund = order.status;
        order.status = 'refund_requested';
        order.refundStatus = 'pending';

        created = {
            id: 'RFD-' + Date.now(),
            orderInvoice: order.invoice,
            pickupCode: order.pickupCode,
            userId: req.user.role === 'LoggedIn_User' ? req.user.id : null,
            guestSessionId: req.user.role === 'Guest_User' ? req.guestSessionId : null,
            customerName: order.customerName,
            reasonCategory: cleanReasonCat,
            reasonDetail: cleanDetail,
            refundMethod: cleanMethod,
            refundAccount: cleanMethod === 'Konversi ke Discount Points (DP)' ? req.user.id : cleanAccount,
            refundAmount: order.finalAmount,
            status: 'pending',
            adminNote: '',
            processedBy: null,
            processedAt: null,
            createdAt: Date.now()
        };

        d.refundRequests.unshift(created);
        db.addAuditLog(d, req.user, 'REFUND_REQ', `Pengajuan refund ${created.id} untuk ${order.invoice} (${cleanReasonCat}).`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.status(201).json({ refund: created });
});

router.patch('/:id/decide', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const id = String(req.params.id || '').trim();
    const { decision, adminNote } = req.body || {};

    if (!['approved', 'rejected'].includes(decision)) {
        return res.status(400).json({ error: 'Keputusan refund harus "approved" atau "rejected".' });
    }
    const cleanNote = String(adminNote || '').trim();
    if (decision === 'rejected' && !cleanNote) {
        return res.status(400).json({ error: 'Catatan alasan penolakan wajib diisi jika menolak refund.' });
    }

    let updated = null;
    let errorMsg = null;

    db.update(d => {
        const ref = d.refundRequests.find(r => r.id === id);
        if (!ref) {
            errorMsg = { status: 404, msg: 'Pengajuan refund tidak ditemukan.' };
            return;
        }
        if (ref.status !== 'pending') {
            errorMsg = { status: 400, msg: 'Pengajuan refund ini sudah diproses sebelumnya.' };
            return;
        }

        const order = d.orders.find(o => o.invoice === ref.orderInvoice);
        ref.status = decision;
        ref.adminNote = cleanNote || (decision === 'approved' ? 'Refund disetujui dan dana telah diproses oleh Admin.' : '');
        ref.processedBy = req.user.name;
        ref.processedAt = Date.now();

        if (order) {
            if (decision === 'approved') {
                const wasCompleted = order.previousStatusBeforeRefund === 'completed' || Boolean(order.deliveryProof);
                order.status = 'refunded';
                order.refundStatus = 'approved';

                if (order.userId) {
                    const owner = d.users.find(u => u.id === order.userId);
                    if (owner) {
                        if (wasCompleted && order.pointsEarned > 0) {
                            owner.dp = Math.max(0, owner.dp - order.pointsEarned);
                        }
                        if (order.pointsUsed > 0) {
                            owner.dp += order.pointsUsed;
                        }
                        if (ref.refundMethod === 'Konversi ke Discount Points (DP)') {
                            const dpRate = d.systemConfig.dpValueRupiah || 100;
                            owner.dp += Math.max(1, Math.round(ref.refundAmount / dpRate));
                        }
                    }
                }
            } else {
                order.status = order.previousStatusBeforeRefund || (order.deliveryProof ? 'completed' : 'processing');
                order.refundStatus = 'rejected';
            }
        }

        updated = ref;
        db.addAuditLog(d, req.user, 'REFUND_DECIDE', `Staff ${decision.toUpperCase()} refund ${ref.id} (${ref.orderInvoice}).`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ refund: updated });
});

module.exports = router;
