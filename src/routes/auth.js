const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { isSmtpConfigured, sendVerificationOtpEmail } = require('../mailer');
const {
    SESSION_COOKIE_NAME,
    GUEST_COOKIE_NAME,
    createCaptchaChallenge,
    verifyCaptchaChallenge,
    signSessionPayload,
    setCookie,
    clearCookie,
    generateNumericOtp
} = require('../security');
const { sanitizeUser } = require('../middleware/auth');

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.get('/captcha', (req, res) => {
    const challenge = createCaptchaChallenge();
    res.json(challenge);
});

router.get('/me', (req, res) => {
    const data = db.read();
    res.json({
        user: req.user,
        guestSessionId: req.guestSessionId,
        maintenanceMode: data.maintenanceMode,
        systemConfig: data.systemConfig,
        smtpConfigured: isSmtpConfigured(),
        demoEmailPreview: !isSmtpConfigured() && process.env.DEMO_EMAIL_PREVIEW !== 'false'
    });
});

router.post('/login', (req, res) => {
    const { identifier, password, captchaChallengeId, captchaCode } = req.body || {};

    if (!verifyCaptchaChallenge(captchaChallengeId, captchaCode)) {
        db.update(data => {
            db.addAuditLog(data, req.user, 'SECURITY', 'Percobaan login ditolak: Kode CAPTCHA tidak valid.');
        });
        return res.status(400).json({ error: 'Kode CAPTCHA tidak sesuai atau sudah kedaluwarsa. Silakan ketik ulang.' });
    }

    const cleanId = String(identifier || '').trim().toLowerCase();
    const pass = String(password || '');
    if (!cleanId || !pass) {
        return res.status(400).json({ error: 'Email/No. HP dan kata sandi wajib diisi.' });
    }

    const data = db.read();
    const matched = data.users.find(u =>
        (u.email && u.email.toLowerCase() === cleanId) ||
        (u.phone && u.phone.toLowerCase() === cleanId)
    );

    if (!matched) {
        const pending = data.pendingRegistrations.find(p => p.email.toLowerCase() === cleanId);
        if (pending) {
            return res.status(403).json({
                error: 'Email Anda belum menyelesaikan verifikasi 2-langkah. Silakan selesaikan verifikasi OTP di tab Daftar Member Baru.'
            });
        }
        return res.status(401).json({ error: 'Akun tidak ditemukan. Silakan daftar dan verifikasi email terlebih dahulu.' });
    }

    if (!matched.emailVerifiedAt && matched.email) {
        return res.status(403).json({ error: 'Email akun ini belum terverifikasi.' });
    }

    const validPass = matched.passHash ? bcrypt.compareSync(pass, matched.passHash) : false;
    if (!validPass) {
        db.update(d => {
            db.addAuditLog(d, matched, 'SECURITY', `Percobaan login gagal (password salah) untuk ${cleanId}.`);
        });
        return res.status(401).json({ error: 'Kata sandi salah untuk akun tersebut.' });
    }

    const token = signSessionPayload({
        userId: matched.id,
        role: matched.role,
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7
    });
    setCookie(res, SESSION_COOKIE_NAME, token, { httpOnly: true, maxAge: 60 * 60 * 24 * 7 });

    db.update(d => {
        db.addAuditLog(d, matched, 'AUTH', `Login berhasil (CAPTCHA Verified) masuk sebagai ${matched.role}.`);
    });

    res.json({ user: sanitizeUser(matched) });
});

router.post('/register/request-otp', async (req, res) => {
    try {
        const { name, email, phone, password, isPrivacyAgreed, captchaChallengeId, captchaCode } = req.body || {};

        if (!verifyCaptchaChallenge(captchaChallengeId, captchaCode)) {
            return res.status(400).json({ error: 'Kode CAPTCHA registrasi salah atau kedaluwarsa.' });
        }

        const cleanName = String(name || '').trim();
        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanPhone = String(phone || '').trim() || null;
        const cleanPass = String(password || '');

        if (!cleanName || cleanName.length < 2) {
            return res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
        }
        if (!EMAIL_REGEX.test(cleanEmail)) {
            return res.status(400).json({ error: 'Alamat Email valid wajib diisi untuk verifikasi 2-langkah.' });
        }
        if (cleanPass.length < 4) {
            return res.status(400).json({ error: 'Kata sandi minimal 4 karakter.' });
        }
        if (!isPrivacyAgreed) {
            return res.status(400).json({ error: 'Anda wajib menyetujui Privacy Disclaimer (UU PDP).' });
        }

        const data = db.read();
        const emailExists = data.users.some(u => u.email && u.email.toLowerCase() === cleanEmail);
        if (emailExists) {
            return res.status(409).json({ error: 'Email tersebut sudah terdaftar dan terverifikasi. Silakan langsung login.' });
        }

        const otpCode = generateNumericOtp(6);
        const verificationId = 'VER-' + crypto.randomBytes(6).toString('hex').toUpperCase();
        const expiresAt = Date.now() + 10 * 60 * 1000;

        const pendingRecord = {
            verificationId,
            name: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            passHash: bcrypt.hashSync(cleanPass, 10),
            otpHash: bcrypt.hashSync(otpCode, 8),
            isPrivacyAgreed: true,
            attempts: 0,
            expiresAt,
            createdAt: Date.now()
        };

        db.update(d => {
            d.pendingRegistrations = d.pendingRegistrations.filter(
                p => p.email.toLowerCase() !== cleanEmail && p.expiresAt > Date.now()
            );
            d.pendingRegistrations.push(pendingRecord);
            db.addAuditLog(d, req.user, '2FA_SENT', `Kode verifikasi email dikirim ke ${cleanEmail} (akun belum dibuat sebelum verifikasi).`);
        });

        const mailResult = await sendVerificationOtpEmail({
            toEmail: cleanEmail,
            name: cleanName,
            otpCode,
            expiresMinutes: 10
        }, db);

        res.json({
            ok: true,
            verificationId,
            email: cleanEmail,
            expiresInSeconds: 600,
            deliveryMode: mailResult.mode,
            demoOtpPreview: mailResult.previewAllowed ? otpCode : undefined
        });
    } catch (err) {
        console.error('Register OTP error:', err);
        res.status(500).json({ error: 'Gagal mengirim kode verifikasi email. Periksa konfigurasi SMTP.' });
    }
});

router.post('/register/resend-otp', async (req, res) => {
    try {
        const { verificationId } = req.body || {};
        const data = db.read();
        const pending = data.pendingRegistrations.find(p => p.verificationId === verificationId);
        if (!pending) {
            return res.status(404).json({ error: 'Sesi verifikasi tidak ditemukan. Silakan isi ulang form pendaftaran.' });
        }

        const otpCode = generateNumericOtp(6);
        db.update(d => {
            const target = d.pendingRegistrations.find(p => p.verificationId === verificationId);
            if (target) {
                target.otpHash = bcrypt.hashSync(otpCode, 8);
                target.attempts = 0;
                target.expiresAt = Date.now() + 10 * 60 * 1000;
            }
            db.addAuditLog(d, req.user, '2FA_RESEND', `Kode verifikasi ulang dikirim ke ${pending.email}.`);
        });

        const mailResult = await sendVerificationOtpEmail({
            toEmail: pending.email,
            name: pending.name,
            otpCode,
            expiresMinutes: 10
        }, db);

        res.json({
            ok: true,
            verificationId,
            email: pending.email,
            expiresInSeconds: 600,
            deliveryMode: mailResult.mode,
            demoOtpPreview: mailResult.previewAllowed ? otpCode : undefined
        });
    } catch (err) {
        console.error('Resend OTP error:', err);
        res.status(500).json({ error: 'Gagal mengirim ulang OTP.' });
    }
});

router.post('/register/verify-otp', (req, res) => {
    const { verificationId, otpCode } = req.body || {};
    const cleanOtp = String(otpCode || '').trim();
    if (!verificationId || cleanOtp.length !== 6) {
        return res.status(400).json({ error: 'Masukkan 6 digit kode verifikasi email yang valid.' });
    }

    let createdUser = null;
    let errorResp = null;

    db.update(d => {
        const idx = d.pendingRegistrations.findIndex(p => p.verificationId === verificationId);
        if (idx === -1) {
            errorResp = { status: 404, error: 'Sesi verifikasi tidak ditemukan atau sudah kedaluwarsa.' };
            return;
        }
        const pending = d.pendingRegistrations[idx];
        if (pending.expiresAt < Date.now()) {
            d.pendingRegistrations.splice(idx, 1);
            errorResp = { status: 400, error: 'Kode verifikasi sudah kedaluwarsa. Silakan daftar ulang.' };
            return;
        }
        if (pending.attempts >= 5) {
            d.pendingRegistrations.splice(idx, 1);
            errorResp = { status: 429, error: 'Terlalu banyak percobaan salah. Silakan minta kode verifikasi baru.' };
            return;
        }

        const isMatch = bcrypt.compareSync(cleanOtp, pending.otpHash);
        if (!isMatch) {
            pending.attempts += 1;
            errorResp = { status: 400, error: `Kode verifikasi salah. Sisa percobaan: ${5 - pending.attempts}.` };
            return;
        }

        // Check duplicate email race
        if (d.users.some(u => u.email && u.email.toLowerCase() === pending.email.toLowerCase())) {
            d.pendingRegistrations.splice(idx, 1);
            errorResp = { status: 409, error: 'Email ini sudah terdaftar.' };
            return;
        }

        const userId = 'USR-' + String(Math.floor(100 + Math.random() * 900)) + String(Date.now()).slice(-2);
        createdUser = {
            id: userId,
            role: 'LoggedIn_User',
            roleCode: '002',
            name: pending.name,
            email: pending.email,
            phone: pending.phone,
            passHash: pending.passHash,
            dp: 50,
            isPrivacyAgreed: true,
            emailVerifiedAt: new Date().toISOString()
        };

        d.users.push(createdUser);
        d.pendingRegistrations.splice(idx, 1);
        db.addAuditLog(d, createdUser, 'REGISTER', `Email ${createdUser.email} terverifikasi 2FA. Akun Member resmi dibuat (+50 DP).`);
    });

    if (errorResp) {
        return res.status(errorResp.status).json({ error: errorResp.error });
    }

    const token = signSessionPayload({
        userId: createdUser.id,
        role: createdUser.role,
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7
    });
    setCookie(res, SESSION_COOKIE_NAME, token, { httpOnly: true, maxAge: 60 * 60 * 24 * 7 });

    res.status(201).json({
        user: sanitizeUser(createdUser),
        message: 'Email berhasil diverifikasi! Akun Member resmi aktif (+50 DP).'
    });
});

router.get('/demo-mailbox', (req, res) => {
    if (isSmtpConfigured() || process.env.DEMO_EMAIL_PREVIEW === 'false') {
        return res.status(403).json({ error: 'Demo mailbox dinonaktifkan saat SMTP aktif.' });
    }
    const data = db.read();
    res.json({ emails: data.mailbox.slice(0, 15) });
});

router.post('/logout', (req, res) => {
    const prevRole = req.user?.role;
    clearCookie(res, SESSION_COOKIE_NAME);
    db.update(d => {
        db.addAuditLog(d, req.user, 'AUTH', `Logout dari ${prevRole} kembali ke Guest_User.`);
    });
    res.json({ ok: true });
});

router.post('/guest/name', (req, res) => {
    if (req.user.role !== 'Guest_User') {
        const cleanName = String(req.body?.name || '').trim();
        if (!cleanName) return res.status(400).json({ error: 'Nama tidak boleh kosong.' });
        let updatedUser = null;
        db.update(d => {
            const u = d.users.find(x => x.id === req.user.id);
            if (u) {
                u.name = cleanName.slice(0, 60);
                updatedUser = sanitizeUser(u);
            }
        });
        return res.json({ user: updatedUser });
    }

    const cleanName = String(req.body?.name || 'Pelanggan 01').trim().slice(0, 40) || 'Pelanggan 01';
    setCookie(res, 'pb_guest_name', cleanName, { httpOnly: true, maxAge: 60 * 60 * 24 * 30 });
    res.json({ user: { ...req.user, name: cleanName } });
});

router.post('/guest/wipe', (req, res) => {
    clearCookie(res, SESSION_COOKIE_NAME);
    const newGuestId = 'GUEST-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    setCookie(res, GUEST_COOKIE_NAME, newGuestId, { httpOnly: true, maxAge: 60 * 60 * 24 * 30 });
    setCookie(res, 'pb_guest_name', 'Pelanggan 01', { httpOnly: true, maxAge: 60 * 60 * 24 * 30 });
    res.json({ ok: true, guestSessionId: newGuestId });
});

module.exports = router;
