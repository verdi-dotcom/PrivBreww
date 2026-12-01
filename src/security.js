const crypto = require('crypto');

const SESSION_SECRET = process.env.SESSION_SECRET || 'privbrew-dev-hmac-secret-2026-change-in-prod';
const SESSION_COOKIE_NAME = 'pb_session';
const GUEST_COOKIE_NAME = 'pb_guest_id';

// In-memory CAPTCHA store (short-lived 5 min challenges)
const captchaStore = new Map();

function cleanExpiredCaptchas() {
    const now = Date.now();
    for (const [id, entry] of captchaStore.entries()) {
        if (entry.expiresAt < now) captchaStore.delete(id);
    }
}

function createCaptchaChallenge() {
    cleanExpiredCaptchas();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars.charAt(crypto.randomInt(0, chars.length));
    }

    const challengeId = crypto.randomBytes(12).toString('hex');
    captchaStore.set(challengeId, {
        code,
        expiresAt: Date.now() + 5 * 60 * 1000
    });

    const svg = renderCaptchaSvg(code);
    return { challengeId, svg };
}

function verifyCaptchaChallenge(challengeId, userInput) {
    cleanExpiredCaptchas();
    if (!challengeId || !userInput) return false;
    const entry = captchaStore.get(challengeId);
    if (!entry) return false;
    captchaStore.delete(challengeId); // Single-use challenge
    if (entry.expiresAt < Date.now()) return false;
    return entry.code.toUpperCase() === String(userInput).trim().toUpperCase();
}

function renderCaptchaSvg(code) {
    const w = 176;
    const h = 48;
    const lineColors = ['#D97706', '#94A3B8', '#059669', '#7C3AED'];
    const charColors = ['#261710', '#92400E', '#1E3A8A', '#5B21B6', '#065F46'];

    let lines = '';
    for (let i = 0; i < 6; i++) {
        const x1 = crypto.randomInt(0, w);
        const y1 = crypto.randomInt(0, h);
        const x2 = crypto.randomInt(0, w);
        const y2 = crypto.randomInt(0, h);
        lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${lineColors[i % lineColors.length]}" stroke-width="1.2" opacity="0.7"/>`;
    }

    let dots = '';
    for (let i = 0; i < 28; i++) {
        const cx = crypto.randomInt(2, w - 2);
        const cy = crypto.randomInt(2, h - 2);
        dots += `<circle cx="${cx}" cy="${cy}" r="1.2" fill="rgba(62,39,35,0.28)"/>`;
    }

    let charsSvg = '';
    for (let i = 0; i < code.length; i++) {
        const x = 18 + i * 24;
        const y = 26 + crypto.randomInt(-4, 5);
        const rot = crypto.randomInt(-14, 15);
        const color = charColors[i % charColors.length];
        charsSvg += `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" fill="${color}" font-family="monospace" font-weight="800" font-size="24">${code[i]}</text>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
            <linearGradient id="capBg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#FAF5EB"/>
                <stop offset="100%" stop-color="#F3E8D2"/>
            </linearGradient>
        </defs>
        <rect width="${w}" height="${h}" rx="8" fill="url(#capBg)"/>
        ${lines}
        ${dots}
        ${charsSvg}
    </svg>`;
}

function signSessionPayload(payload) {
    const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
    return `${data}.${sig}`;
}

function verifySessionToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [data, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }
    try {
        const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
        if (parsed.exp && parsed.exp < Date.now()) return null;
        return parsed;
    } catch {
        return null;
    }
}

function parseCookies(req) {
    const header = req.headers.cookie || '';
    const out = {};
    header.split(';').forEach(part => {
        const idx = part.indexOf('=');
        if (idx === -1) return;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (k) out[k] = decodeURIComponent(v);
    });
    return out;
}

function setCookie(res, name, value, options = {}) {
    const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
    if (options.httpOnly !== false) parts.push('HttpOnly');
    if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
    if (process.env.NODE_ENV === 'production' && options.secure) parts.push('Secure');
    const prev = res.getHeader('Set-Cookie');
    const next = Array.isArray(prev) ? [...prev, parts.join('; ')] : prev ? [prev, parts.join('; ')] : [parts.join('; ')];
    res.setHeader('Set-Cookie', next);
}

function clearCookie(res, name) {
    setCookie(res, name, '', { maxAge: 0 });
}

function maskCustomerName(name) {
    if (!name || name.toLowerCase().startsWith('pelanggan')) return 'Anonim';
    const trimmed = name.trim();
    if (trimmed.length <= 2) return trimmed[0] + '***';
    return trimmed[0] + '***' + trimmed[trimmed.length - 1];
}

function generateNumericOtp(length = 6) {
    let out = '';
    for (let i = 0; i < length; i++) {
        out += String(crypto.randomInt(0, 10));
    }
    return out;
}

function generatePickupCode(invoice) {
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `PB-${invoice.replace('INV-', '')}-${rand}`;
}

module.exports = {
    SESSION_COOKIE_NAME,
    GUEST_COOKIE_NAME,
    createCaptchaChallenge,
    verifyCaptchaChallenge,
    signSessionPayload,
    verifySessionToken,
    parseCookies,
    setCookie,
    clearCookie,
    maskCustomerName,
    generateNumericOtp,
    generatePickupCode
};
