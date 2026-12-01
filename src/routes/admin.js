const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireRoles, sanitizeUser } = require('../middleware/auth');

const router = express.Router();

router.get('/users', requireRoles('SuperAdmin'), (req, res) => {
    const data = db.read();
    res.json({ users: data.users.map(sanitizeUser) });
});

router.post('/users', requireRoles('SuperAdmin'), (req, res) => {
    const { name, role, email, password } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const roleCodeMap = { LoggedIn_User: '002', Admin: '003', SuperAdmin: '004' };

    if (!cleanName || !cleanEmail || !cleanPass || !roleCodeMap[role]) {
        return res.status(400).json({ error: 'Nama, role valid, email, dan password wajib diisi.' });
    }

    let created = null;
    let conflict = false;

    db.update(d => {
        if (d.users.some(u => u.email && u.email.toLowerCase() === cleanEmail)) {
            conflict = true;
            return;
        }
        const prefix = role === 'Admin' ? 'STF' : role === 'SuperAdmin' ? 'SYS' : 'USR';
        created = {
            id: `${prefix}-${Math.floor(100 + Math.random() * 900)}`,
            role,
            roleCode: roleCodeMap[role],
            name: cleanName,
            email: cleanEmail,
            phone: null,
            passHash: bcrypt.hashSync(cleanPass, 10),
            dp: 0,
            isPrivacyAgreed: true,
            emailVerifiedAt: new Date().toISOString()
        };
        d.users.push(created);
        db.addAuditLog(d, req.user, 'USER_MGMT', `Super Admin menambahkan akun "${cleanName}" dengan role ${role}.`);
    });

    if (conflict) return res.status(409).json({ error: 'Email tersebut sudah digunakan.' });
    res.status(201).json({ user: sanitizeUser(created) });
});

router.delete('/users/:id', requireRoles('SuperAdmin'), (req, res) => {
    const id = req.params.id;
    if (id === req.user.id) {
        return res.status(400).json({ error: 'Tidak dapat menghapus akun yang sedang aktif.' });
    }

    let deleted = false;
    db.update(d => {
        const target = d.users.find(u => u.id === id);
        if (!target) return;
        deleted = true;
        d.users = d.users.filter(u => u.id !== id);
        db.addAuditLog(d, req.user, 'USER_MGMT', `Super Admin menghapus akun "${target.name}".`);
    });

    if (!deleted) return res.status(404).json({ error: 'User tidak ditemukan.' });
    res.json({ ok: true });
});

router.patch('/config', requireRoles('SuperAdmin'), (req, res) => {
    const { maintenanceMode, dpValueRupiah, paymentTimeoutMinutes, merchantQrisAccount } = req.body || {};

    let updated = null;
    db.update(d => {
        if (typeof maintenanceMode === 'boolean') {
            d.maintenanceMode = maintenanceMode;
            db.addAuditLog(d, req.user, 'SYSTEM', `Maintenance Mode diubah ke: ${maintenanceMode ? 'AKTIF' : 'NONAKTIF'}.`);
        }
        if (dpValueRupiah !== undefined) {
            d.systemConfig.dpValueRupiah = Math.max(10, Number(dpValueRupiah) || 100);
        }
        if (paymentTimeoutMinutes !== undefined) {
            d.systemConfig.paymentTimeoutMinutes = Math.max(5, Math.min(180, Number(paymentTimeoutMinutes) || 60));
        }
        if (merchantQrisAccount !== undefined) {
            d.systemConfig.merchantQrisAccount = String(merchantQrisAccount).trim() || d.systemConfig.merchantQrisAccount;
        }
        if (dpValueRupiah !== undefined || paymentTimeoutMinutes !== undefined || merchantQrisAccount !== undefined) {
            db.addAuditLog(d, req.user, 'CONFIG', 'Parameter sistem (DP rate, timeout, rekening merchant) diperbarui.');
        }
        updated = {
            maintenanceMode: d.maintenanceMode,
            systemConfig: d.systemConfig
        };
    });

    res.json(updated);
});

router.get('/audit', requireRoles('SuperAdmin'), (req, res) => {
    const data = db.read();
    res.json({ auditLogs: data.auditLogs });
});

router.post('/privacy-purge', requireRoles('SuperAdmin'), (req, res) => {
    let removed = 0;
    db.update(d => {
        const before = d.orders.length;
        d.orders = d.orders.filter(o => !(o.status === 'cancelled' && o.userId === null));
        removed = before - d.orders.length;
        db.addAuditLog(d, req.user, 'PRIVACY_PURGE', `Pembersihan data Guest kadaluarsa: ${removed} record dihapus sesuai UU PDP.`);
    });
    res.json({ removed });
});

router.post('/factory-reset', requireRoles('SuperAdmin'), (req, res) => {
    const fresh = db.resetDemo();
    res.json({ ok: true, maintenanceMode: fresh.maintenanceMode });
});

module.exports = router;
