const express = require('express');
const db = require('../db');
const { requireRoles } = require('../middleware/auth');
const { maskCustomerName } = require('../security');

const router = express.Router();

router.get('/', (req, res) => {
    const data = db.read();
    res.json({ reviews: data.reviews });
});

router.post('/', requireRoles('Guest_User', 'LoggedIn_User'), (req, res) => {
    const { invoice, productId, rating, text, maskMode } = req.body || {};
    const inv = String(invoice || '').trim().toUpperCase();
    const numRating = Math.max(1, Math.min(5, Number(rating) || 5));
    const cleanText = String(text || '').trim() || 'Minuman segar dan pelayanan cepat!';

    let created = null;
    let errorMsg = null;

    db.update(d => {
        const order = d.orders.find(o => o.invoice.toUpperCase() === inv && o.status === 'completed');
        if (!order) {
            errorMsg = { status: 400, msg: 'Order ID tidak valid atau pesanan belum berstatus Selesai (Completed).' };
            return;
        }

        const prodId = Number(productId);
        const product = d.products.find(p => p.id === prodId) || order.items[0];
        const displayName = maskMode === 'masked' ? maskCustomerName(order.customerName) : 'Anonim';

        created = {
            id: Date.now(),
            invoice: order.invoice,
            productId: prodId || (product ? product.productId || product.id : 1),
            productName: product ? product.name : 'Menu PrivBrew',
            rating: numRating,
            text: cleanText,
            displayName,
            createdAt: new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
        };

        d.reviews.unshift(created);
        db.addAuditLog(d, req.user, 'REVIEW', `Ulasan anonim (${displayName}) dikirim untuk ${order.invoice}.`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.status(201).json({ review: created });
});

module.exports = router;
