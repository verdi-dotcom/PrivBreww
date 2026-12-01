const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const { requireRoles } = require('../middleware/auth');
const { generatePickupCode } = require('../security');

const router = express.Router();

function expireOverdueOrders() {
    const now = Date.now();
    let changed = false;
    db.update(d => {
        d.orders.forEach(o => {
            if (o.status === 'pending' && !o.paymentProof && now > o.deadline) {
                o.status = 'cancelled';
                changed = true;
                if (o.pointsUsed > 0 && o.userId) {
                    const owner = d.users.find(u => u.id === o.userId);
                    if (owner) owner.dp += o.pointsUsed;
                }
            }
        });
    });
    return changed;
}

function canAccessOrder(user, guestSessionId, order) {
    if (!order) return false;
    if (user.role === 'Admin' || user.role === 'SuperAdmin') return true;
    if (user.role === 'LoggedIn_User') {
        return order.userId === user.id || (order.guestSessionId && order.guestSessionId === guestSessionId);
    }
    return order.guestSessionId === guestSessionId || order.guestSessionId === 'GUEST-SEED-01';
}

router.get('/', (req, res) => {
    expireOverdueOrders();
    const data = db.read();

    if (req.user.role === 'Admin' || req.user.role === 'SuperAdmin') {
        return res.json({ orders: data.orders });
    }

    const visible = data.orders.filter(o => canAccessOrder(req.user, req.guestSessionId, o));
    res.json({ orders: visible });
});

// Verify Order ID / Invoice OR Pickup QR/Barcode (for Live Chat & Staff Pickup Scanner)
router.get('/verify/:code', (req, res) => {
    expireOverdueOrders();
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    // Support scanning QR payload like "PRIVBREW|INV-202611-0001|PB-202611-0001-7K2M"
    const tokens = rawCode.split('|').map(t => t.trim()).filter(Boolean);
    const data = db.read();

    const order = data.orders.find(o => {
        const inv = o.invoice.toUpperCase();
        const pk = (o.pickupCode || '').toUpperCase();
        return tokens.includes(inv) || tokens.includes(pk) || inv === rawCode || pk === rawCode;
    });

    if (!order) {
        return res.status(404).json({ verified: false, error: 'Order ID atau QR/Barcode Pickup tidak ditemukan.' });
    }

    // Check whether customer is authorized if not staff
    if (req.user.role !== 'Admin' && req.user.role !== 'SuperAdmin') {
        if (!canAccessOrder(req.user, req.guestSessionId, order)) {
            return res.status(403).json({ verified: false, error: 'Order ID ditemukan tetapi bukan milik sesi/akun Anda.' });
        }
    }

    // An order is "payment/order verified" when it is not cancelled (and specifically paid/processing/completed, or active pending)
    const isPaymentVerified = ['processing', 'completed', 'refund_requested', 'refunded', 'refund_rejected'].includes(order.status);

    res.json({
        verified: true,
        isPaymentVerified,
        order: {
            invoice: order.invoice,
            pickupCode: order.pickupCode,
            customerName: order.customerName,
            fulfillment: order.fulfillment,
            status: order.status,
            refundStatus: order.refundStatus || null,
            finalAmount: order.finalAmount,
            items: order.items,
            paymentMethod: order.paymentMethod,
            paymentProof: order.paymentProof,
            deliveryProof: order.deliveryProof,
            createdAt: order.createdAt
        }
    });
});

// Generate real QR code SVG for Order Pickup / Payment
router.get('/:invoice/qr', async (req, res) => {
    const inv = String(req.params.invoice || '').trim().toUpperCase();
    const data = db.read();
    const order = data.orders.find(o => o.invoice.toUpperCase() === inv);
    if (!order) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    if (!canAccessOrder(req.user, req.guestSessionId, order)) {
        return res.status(403).json({ error: 'Tidak memiliki akses ke QR pesanan ini.' });
    }

    const payload = `PRIVBREW|${order.invoice}|${order.pickupCode || order.invoice}`;
    try {
        const svg = await QRCode.toString(payload, {
            type: 'svg',
            margin: 1,
            width: 180,
            color: { dark: '#261710', light: '#FFFFFF' }
        });
        res.json({
            invoice: order.invoice,
            pickupCode: order.pickupCode || order.invoice,
            qrPayload: payload,
            svg
        });
    } catch (err) {
        res.status(500).json({ error: 'Gagal menghasilkan QR Code.' });
    }
});

// Create new Order (Customer: Guest_User 001 & LoggedIn_User 002)
router.post('/', requireRoles('Guest_User', 'LoggedIn_User'), (req, res) => {
    const data = db.read();
    if (data.maintenanceMode) {
        return res.status(503).json({ error: 'Portal pemesanan sedang dalam Maintenance Mode.' });
    }

    const {
        items,
        fulfillment,
        address,
        customerName,
        customerContact,
        paymentMethod,
        useDp
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Keranjang masih kosong! Pilih item terlebih dahulu.' });
    }

    const cleanFulfillment = fulfillment === 'Delivery Kurir' ? 'Delivery Kurir' : 'Pickup di Gerai';
    const cleanAddress = String(address || '').trim();
    if (cleanFulfillment === 'Delivery Kurir' && !cleanAddress) {
        return res.status(400).json({ error: 'Alamat pengantaran wajib diisi untuk metode Delivery Kurir.' });
    }

    const cleanContact = String(customerContact || '').trim();
    // Requirement: Email / No. HP untuk Kirim Invoice is NON-ESSENTIAL for Guest, ESSENTIAL/WAJIB for Logged-in!
    if (req.user.role === 'LoggedIn_User' && !cleanContact) {
        return res.status(400).json({
            error: 'Email / No. HP untuk kirim invoice WAJIB diisi untuk akun Member (Logged-in Account).'
        });
    }

    const resolvedItems = [];
    let subtotal = 0;

    for (const item of items) {
        const product = data.products.find(p => p.id === Number(item.productId));
        if (!product || !product.isAvailable) {
            return res.status(400).json({ error: `Item "${item.name || item.productId}" tidak tersedia atau stok habis.` });
        }
        const qty = Math.max(1, Math.min(99, Number(item.qty) || 1));
        const size = product.allowDrinkCustomization
            ? (item.size === 'Large' ? 'Large' : 'Medium')
            : (item.size || 'Reguler');
        const sugar = product.allowDrinkCustomization ? (item.sugar || 'Normal Sugar') : 'Standar';
        const ice = product.allowDrinkCustomization ? (item.ice || 'Normal Ice') : 'Standar';
        const sizeExtra = (product.allowDrinkCustomization && size === 'Large') ? 3000 : 0;
        const unitPrice = product.price + sizeExtra;
        subtotal += unitPrice * qty;

        resolvedItems.push({
            productId: product.id,
            name: product.name,
            size,
            sugar,
            ice,
            qty,
            unitPrice
        });
    }

    const deliveryFee = cleanFulfillment === 'Delivery Kurir' ? 5000 : 0;
    const dpRate = data.systemConfig.dpValueRupiah || 100;

    let pointsUsed = 0;
    let discountAmount = 0;
    let updatedUserDp = req.user.dp || 0;

    if (req.user.role === 'LoggedIn_User' && useDp) {
        const dbUser = data.users.find(u => u.id === req.user.id);
        const availDp = dbUser ? dbUser.dp : 0;
        if (availDp >= 100) {
            pointsUsed = Math.floor(availDp / 100) * 100;
            discountAmount = Math.min(subtotal, pointsUsed * dpRate);
            updatedUserDp = availDp - pointsUsed;
        }
    }

    const finalAmount = Math.max(0, subtotal + deliveryFee - discountAmount);
    const pointsEarned = req.user.role === 'LoggedIn_User' && finalAmount > 0
        ? Math.max(1, Math.floor(finalAmount / 5000))
        : 0;

    const now = Date.now();
    const timeoutMs = (data.systemConfig.paymentTimeoutMinutes || 60) * 60 * 1000;
    let newOrder = null;

    db.update(d => {
        if (pointsUsed > 0 && req.user.role === 'LoggedIn_User') {
            const dbUser = d.users.find(u => u.id === req.user.id);
            if (dbUser) dbUser.dp = Math.max(0, dbUser.dp - pointsUsed);
        }

        const seq = String(d.orders.length + 1).padStart(4, '0');
        const ym = new Date().toISOString().slice(0, 7).replace('-', '');
        const invoice = `INV-${ym}-${seq}`;
        const pickupCode = generatePickupCode(invoice);

        newOrder = {
            invoice,
            pickupCode,
            userId: req.user.role === 'LoggedIn_User' ? req.user.id : null,
            guestSessionId: req.user.role === 'Guest_User' ? req.guestSessionId : null,
            customerName: String(customerName || req.user.name || 'Pelanggan 01').trim() || 'Pelanggan 01',
            customerContact: cleanContact || null,
            fulfillment: cleanFulfillment,
            address: cleanFulfillment === 'Delivery Kurir' ? cleanAddress : '',
            items: resolvedItems,
            totalAmount: subtotal + deliveryFee,
            pointsUsed,
            discountAmount,
            finalAmount,
            pointsEarned,
            paymentMethod: String(paymentMethod || 'QRIS Dinamis (Auto-Verify)'),
            senderAccount: '',
            receiverAccount: d.systemConfig.merchantQrisAccount,
            paymentProof: null,
            deliveryProof: null,
            status: 'pending',
            refundStatus: null,
            createdAt: now,
            deadline: now + timeoutMs
        };

        d.orders.unshift(newOrder);
        db.addAuditLog(d, req.user, 'ORDER', `Pesanan baru ${invoice} (Pickup: ${pickupCode}) dibuat (${req.user.role}).`);
    });

    res.status(201).json({ order: newOrder, remainingDp: updatedUserDp });
});

// Upload payment proof / simulate QRIS auto-verify
router.post('/:invoice/pay', requireRoles('Guest_User', 'LoggedIn_User'), (req, res) => {
    const inv = String(req.params.invoice || '').trim().toUpperCase();
    const { senderAccount, paymentProof, mode } = req.body || {};

    let updated = null;
    let errorMsg = null;

    db.update(d => {
        const order = d.orders.find(o => o.invoice.toUpperCase() === inv);
        if (!order) {
            errorMsg = { status: 404, msg: 'Pesanan tidak ditemukan.' };
            return;
        }
        if (!canAccessOrder(req.user, req.guestSessionId, order)) {
            errorMsg = { status: 403, msg: 'Akses ditolak untuk pesanan ini.' };
            return;
        }
        if (order.status !== 'pending') {
            errorMsg = { status: 400, msg: `Pesanan berstatus "${order.status}" dan tidak dapat dibayar lagi.` };
            return;
        }
        if (Date.now() > order.deadline) {
            order.status = 'cancelled';
            errorMsg = { status: 400, msg: 'Batas waktu pembayaran sudah habis.' };
            return;
        }

        order.senderAccount = String(senderAccount || (mode === 'auto' ? 'QRIS Auto-Callback' : 'Transfer Pelanggan')).trim();
        order.paymentProof = String(paymentProof || (mode === 'auto' ? 'qris_auto_verified.png' : 'bukti_transfer.png')).trim();
        order.status = 'processing';
        updated = order;
        db.addAuditLog(d, req.user, 'PAYMENT', `Pembayaran ${order.invoice} terkonfirmasi (${order.senderAccount}).`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ order: updated });
});

// Simulate timeout
router.post('/:invoice/timeout', requireRoles('Guest_User', 'LoggedIn_User'), (req, res) => {
    const inv = String(req.params.invoice || '').trim().toUpperCase();
    let updated = null;

    db.update(d => {
        const order = d.orders.find(o => o.invoice.toUpperCase() === inv);
        if (!order || !canAccessOrder(req.user, req.guestSessionId, order)) return;
        order.deadline = Date.now() - 1000;
        order.status = 'cancelled';
        if (order.pointsUsed > 0 && order.userId) {
            const owner = d.users.find(u => u.id === order.userId);
            if (owner) owner.dp += order.pointsUsed;
        }
        updated = order;
        db.addAuditLog(d, req.user, 'ORDER', `Pesanan ${order.invoice} dibatalkan otomatis (timeout pembayaran).`);
    });

    if (!updated) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    res.json({ order: updated });
});

// Staff advance order status (or complete via QR/Barcode Pickup verification)
router.patch('/:invoice/status', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const inv = String(req.params.invoice || '').trim().toUpperCase();
    const { status, pickupVerified } = req.body || {};

    let updated = null;
    let errorMsg = null;

    db.update(d => {
        const order = d.orders.find(o => o.invoice.toUpperCase() === inv);
        if (!order) {
            errorMsg = { status: 404, msg: 'Pesanan tidak ditemukan.' };
            return;
        }

        if (!['processing', 'completed', 'cancelled'].includes(status)) {
            errorMsg = { status: 400, msg: 'Status target tidak valid.' };
            return;
        }

        const prevStatus = order.status;
        order.status = status;

        if (status === 'processing' && !order.paymentProof) {
            order.paymentProof = 'verified_by_staff.png';
        }
        if (status === 'completed') {
            order.deliveryProof = pickupVerified
                ? `Pickup di gerai terverifikasi QR/Barcode (${order.pickupCode}) pada ${new Date().toLocaleTimeString('id-ID')} oleh ${req.user.name}`
                : `Pesanan diterima pembeli pada ${new Date().toLocaleTimeString('id-ID')} (Verified by Staff)`;

            if (prevStatus !== 'completed' && order.pointsEarned > 0 && order.userId) {
                const owner = d.users.find(u => u.id === order.userId);
                if (owner) owner.dp += order.pointsEarned;
            }
        }

        updated = order;
        db.addAuditLog(d, req.user, 'ORDER', `Staff mengubah status ${order.invoice} menjadi "${status}"${pickupVerified ? ' via Scan QR/Barcode' : ''}.`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ order: updated });
});

module.exports = router;
