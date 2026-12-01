const crypto = require('crypto');
const db = require('../db');
const {
    SESSION_COOKIE_NAME,
    GUEST_COOKIE_NAME,
    parseCookies,
    setCookie,
    verifySessionToken
} = require('../security');

function sanitizeUser(user) {
    if (!user) return null;
    const { passHash, ...safe } = user;
    return safe;
}

function attachSession(req, res, next) {
    const cookies = parseCookies(req);
    let guestId = cookies[GUEST_COOKIE_NAME];

    if (!guestId || !guestId.startsWith('GUEST-')) {
        guestId = 'GUEST-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        setCookie(res, GUEST_COOKIE_NAME, guestId, { httpOnly: true, maxAge: 60 * 60 * 24 * 30 });
    }
    req.guestSessionId = guestId;

    const token = cookies[SESSION_COOKIE_NAME];
    const parsed = verifySessionToken(token);
    if (parsed && parsed.userId) {
        const data = db.read();
        const found = data.users.find(u => u.id === parsed.userId);
        if (found) {
            req.user = sanitizeUser(found);
            return next();
        }
    }

    const guestName = cookies.pb_guest_name ? String(cookies.pb_guest_name).slice(0, 40) : 'Pelanggan 01';
    req.user = {
        id: guestId,
        role: 'Guest_User',
        roleCode: '001',
        name: guestName || 'Pelanggan 01',
        email: null,
        phone: null,
        dp: 0,
        isPrivacyAgreed: false,
        emailVerifiedAt: null
    };
    return next();
}

function requireRoles(...roles) {
    return (req, res, next) => {
        if (!req.user || !roles.includes(req.user.role)) {
            return res.status(403).json({
                error: `Akses ditolak: Role "${req.user?.role || 'Unknown'}" tidak memiliki izin untuk aksi ini.`
            });
        }
        next();
    };
}

module.exports = {
    attachSession,
    requireRoles,
    sanitizeUser
};
