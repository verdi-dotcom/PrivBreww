const nodemailer = require('nodemailer');

function isSmtpConfigured() {
    return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function createTransporter() {
    if (!isSmtpConfigured()) return null;
    return nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        }
    });
}

async function sendVerificationOtpEmail({ toEmail, name, otpCode, expiresMinutes = 10 }, db) {
    const subject = `[PrivBrew] Kode Verifikasi Email (2FA): ${otpCode}`;
    const html = `
        <div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #F3E8D2;border-radius:16px;background:#FDFBF7;">
            <div style="background:#261710;color:#fff;padding:16px 20px;border-radius:12px;">
                <h2 style="margin:0;font-size:18px;color:#FBBF24;">PrivBrew &bull; Verifikasi Email 2-Langkah</h2>
                <p style="margin:4px 0 0;font-size:12px;color:#FDE68A;">Privacy-Focused Drink Catalog &amp; Ordering</p>
            </div>
            <div style="padding:20px 4px;">
                <p style="font-size:14px;color:#1E293B;">Halo <strong>${name}</strong>,</p>
                <p style="font-size:13px;color:#475569;line-height:1.6;">
                    Untuk mengaktifkan akun Member PrivBrew Anda secara resmi, masukkan kode verifikasi 6-digit berikut sebelum <strong>${expiresMinutes} menit</strong>:
                </p>
                <div style="margin:20px 0;text-align:center;background:#FAF5EB;border:2px dashed #D97706;border-radius:12px;padding:16px;">
                    <span style="font-family:monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#261710;">${otpCode}</span>
                </div>
                <p style="font-size:12px;color:#64748B;">
                    Jika Anda tidak merasa mendaftar di PrivBrew, abaikan email ini. Akun tidak akan dibuat sebelum kode ini diverifikasi.
                </p>
            </div>
        </div>
    `;

    // Record in simulated mailbox for demo/local inspection when SMTP is not configured
    const mailRecord = {
        id: 'MAIL-' + Date.now(),
        to: toEmail,
        subject,
        otpCode,
        bodyPreview: `Kode Verifikasi 2FA PrivBrew Anda: ${otpCode} (Berlaku ${expiresMinutes} menit)`,
        sentVia: isSmtpConfigured() ? 'smtp' : 'demo_mailbox',
        createdAt: new Date().toISOString()
    };

    if (db) {
        db.update(data => {
            data.mailbox.unshift(mailRecord);
            if (data.mailbox.length > 30) data.mailbox.pop();
        });
    }

    if (isSmtpConfigured()) {
        const transporter = createTransporter();
        await transporter.sendMail({
            from: process.env.SMTP_FROM || `"PrivBrew Security" <${process.env.SMTP_USER}>`,
            to: toEmail,
            subject,
            html
        });
        return { mode: 'smtp', previewAllowed: false };
    }

    return {
        mode: 'demo_mailbox',
        previewAllowed: process.env.DEMO_EMAIL_PREVIEW !== 'false',
        mailRecord
    };
}

module.exports = {
    isSmtpConfigured,
    sendVerificationOtpEmail
};
