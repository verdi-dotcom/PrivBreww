const assert = require('assert');
const app = require('../server');
const db = require('../src/db');

function extractCaptchaText(svg) {
    const matches = [...svg.matchAll(/font-size="24">([A-Z0-9])<\/text>/g)];
    return matches.map(m => m[1]).join('');
}

class CookieClient {
    constructor(baseUrl) {
        this.baseUrl = baseUrl;
        this.cookies = {};
    }

    updateCookies(res) {
        const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
        for (const line of setCookie) {
            const pair = line.split(';')[0];
            const idx = pair.indexOf('=');
            if (idx === -1) continue;
            const k = pair.slice(0, idx).trim();
            const v = pair.slice(idx + 1).trim();
            if (v === '') delete this.cookies[k];
            else this.cookies[k] = v;
        }
    }

    cookieHeader() {
        return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    }

    async req(path, options = {}) {
        const headers = {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        };
        const cookieStr = this.cookieHeader();
        if (cookieStr) headers.Cookie = cookieStr;

        const res = await fetch(`${this.baseUrl}${path}`, { ...options, headers });
        this.updateCookies(res);
        const data = await res.json().catch(() => ({}));
        return { status: res.status, data };
    }
}

async function runTests() {
    db.resetDemo();
    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    console.log(`Running PrivBrew integration tests on ${baseUrl}...`);

    try {
        // 1. Health & Guest Session
        const guest = new CookieClient(baseUrl);
        const health = await guest.req('/health');
        assert.strictEqual(health.status, 200);
        assert.strictEqual(health.data.status, 'ok');

        const meGuest = await guest.req('/api/auth/me');
        assert.strictEqual(meGuest.status, 200);
        assert.strictEqual(meGuest.data.user.role, 'Guest_User');
        console.log('✓ 1. Health check & Guest_User session verified');

        // 2. Guest Checkout: Invoice Email/Phone is NON-ESSENTIAL (can be blank)
        const guestOrderRes = await guest.req('/api/orders', {
            method: 'POST',
            body: JSON.stringify({
                items: [{ productId: 1, qty: 1, size: 'Medium', sugar: 'Less Sugar', ice: 'Normal Ice' }],
                fulfillment: 'Pickup di Gerai',
                customerName: 'Pelanggan 01',
                customerContact: '',
                paymentMethod: 'QRIS Dinamis (Auto-Verify)'
            })
        });
        assert.strictEqual(guestOrderRes.status, 201);
        assert.strictEqual(guestOrderRes.data.order.customerContact, null);
        assert.ok(guestOrderRes.data.order.pickupCode.startsWith('PB-'));
        const guestInv = guestOrderRes.data.order.invoice;
        const guestPickup = guestOrderRes.data.order.pickupCode;
        console.log(`✓ 2. Guest checkout with blank contact succeeded (${guestInv}, Pickup: ${guestPickup})`);

        // 3. QR Code generation & Pickup verification
        const qrRes = await guest.req(`/api/orders/${guestInv}/qr`);
        assert.strictEqual(qrRes.status, 200);
        assert.ok(qrRes.data.svg.includes('<svg'));

        // Pay guest order so it becomes verified (processing)
        const payRes = await guest.req(`/api/orders/${guestInv}/pay`, {
            method: 'POST',
            body: JSON.stringify({ mode: 'auto' })
        });
        assert.strictEqual(payRes.status, 200);
        assert.strictEqual(payRes.data.order.status, 'processing');

        const verifyRes = await guest.req(`/api/orders/verify/${guestPickup}`);
        assert.strictEqual(verifyRes.status, 200);
        assert.strictEqual(verifyRes.data.verified, true);
        assert.strictEqual(verifyRes.data.isPaymentVerified, true);
        console.log('✓ 3. QR/Barcode Alternative Order ID & verification working');

        // 4. 2-Step Email Verification before account is officially created
        const regClient = new CookieClient(baseUrl);
        const capReg = await regClient.req('/api/auth/captcha');
        const capRegCode = extractCaptchaText(capReg.data.svg);
        const newEmail = `tester.${Date.now()}@privbrew.id`;

        const otpReq = await regClient.req('/api/auth/register/request-otp', {
            method: 'POST',
            body: JSON.stringify({
                name: 'Tester 2FA',
                email: newEmail,
                phone: '08123456789',
                password: 'secret123',
                isPrivacyAgreed: true,
                captchaChallengeId: capReg.data.challengeId,
                captchaCode: capRegCode
            })
        });
        assert.strictEqual(otpReq.status, 200);
        assert.ok(otpReq.data.verificationId);
        assert.strictEqual(otpReq.data.demoOtpPreview.length, 6);

        // Ensure user is NOT yet in db.users before OTP verification
        assert.strictEqual(db.read().users.some(u => u.email === newEmail), false);

        // Wrong OTP rejected
        const badVerify = await regClient.req('/api/auth/register/verify-otp', {
            method: 'POST',
            body: JSON.stringify({ verificationId: otpReq.data.verificationId, otpCode: '000000' })
        });
        if (otpReq.data.demoOtpPreview !== '000000') {
            assert.strictEqual(badVerify.status, 400);
        }

        // Valid OTP officially creates account
        const goodVerify = await regClient.req('/api/auth/register/verify-otp', {
            method: 'POST',
            body: JSON.stringify({
                verificationId: otpReq.data.verificationId,
                otpCode: otpReq.data.demoOtpPreview
            })
        });
        assert.strictEqual(goodVerify.status, 201);
        assert.strictEqual(goodVerify.data.user.role, 'LoggedIn_User');
        assert.strictEqual(goodVerify.data.user.dp, 50);
        assert.ok(goodVerify.data.user.emailVerifiedAt);
        assert.strictEqual(db.read().users.some(u => u.email === newEmail), true);
        console.log('✓ 4. 2-Step Email Verification creates account only after OTP verified');

        // 5. Logged-in Checkout: Invoice Email/Phone is ESSENTIAL/WAJIB
        const memberEmptyContactOrder = await regClient.req('/api/orders', {
            method: 'POST',
            body: JSON.stringify({
                items: [{ productId: 1, qty: 1, size: 'Medium', sugar: 'Normal Sugar', ice: 'Normal Ice' }],
                fulfillment: 'Pickup di Gerai',
                customerName: 'Tester 2FA',
                customerContact: '',
                paymentMethod: 'QRIS Dinamis (Auto-Verify)'
            })
        });
        assert.strictEqual(memberEmptyContactOrder.status, 400);

        const memberValidOrder = await regClient.req('/api/orders', {
            method: 'POST',
            body: JSON.stringify({
                items: [{ productId: 1, qty: 1, size: 'Medium', sugar: 'Normal Sugar', ice: 'Normal Ice' }],
                fulfillment: 'Pickup di Gerai',
                customerName: 'Tester 2FA',
                customerContact: newEmail,
                paymentMethod: 'QRIS Dinamis (Auto-Verify)'
            })
        });
        assert.strictEqual(memberValidOrder.status, 201);
        console.log('✓ 5. Logged-in checkout enforces required Email/No. HP invoice contact');

        // 6. Live Chat In-Web (Guest & Member <-> Admin/Staff)
        const chatGuest = await guest.req('/api/chat/threads', {
            method: 'POST',
            body: JSON.stringify({
                serviceGroup: 'customer_service',
                templateType: 'Tanya Status Progress',
                verifiedOrderInvoice: guestInv,
                messageText: 'Halo Admin, apakah pesanan saya sudah diproses?'
            })
        });
        assert.strictEqual(chatGuest.status, 201);
        assert.strictEqual(chatGuest.data.thread.senderType, 'Guest_User');
        assert.strictEqual(chatGuest.data.thread.verifiedOrderInvoice, guestInv);
        assert.ok(chatGuest.data.thread.messages[0].orderRef);

        // Refund Request by Guest on paid order
        const refundReq = await guest.req('/api/refunds', {
            method: 'POST',
            body: JSON.stringify({
                orderInvoice: guestInv,
                reasonCategory: 'Pesanan terlalu lama / belum diterima',
                reasonDetail: 'Sudah menunggu 40 menit belum siap diambil.',
                refundMethod: 'Transfer Bank / E-Wallet',
                refundAccount: 'BCA 11223344 a.n. Pelanggan'
            })
        });
        assert.strictEqual(refundReq.status, 201);
        assert.strictEqual(refundReq.data.refund.status, 'pending');
        console.log('✓ 6. Live Chat (with Verified Order ID) & Customer Refund request verified');

        // 7. Admin/Staff Login, Categories CRUD, Catalog Add-Anything, Refund Approve, Live Chat Reply
        const staff = new CookieClient(baseUrl);
        const capStaff = await staff.req('/api/auth/captcha');
        const capStaffCode = extractCaptchaText(capStaff.data.svg);
        const loginStaff = await staff.req('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
                identifier: 'staff@privbrew.id',
                password: 'staff123',
                captchaChallengeId: capStaff.data.challengeId,
                captchaCode: capStaffCode
            })
        });
        assert.strictEqual(loginStaff.status, 200);
        assert.strictEqual(loginStaff.data.user.role, 'Admin');

        // Create Category
        const newCat = await staff.req('/api/catalog/categories', {
            method: 'POST',
            body: JSON.stringify({
                name: 'Pastry & Snack',
                slug: 'pastry-snack',
                icon: 'fa-cookie-bite',
                color: '#B45309',
                accent: '#FEF3C7',
                description: 'Pendamping kopi hangat'
            })
        });
        assert.strictEqual(newCat.status, 201);

        // Add Any Item to Catalog
        const newProd = await staff.req('/api/catalog/products', {
            method: 'POST',
            body: JSON.stringify({
                name: 'Butter Croissant Artisan',
                categoryId: newCat.data.category.id,
                price: 29000,
                badge: 'New',
                description: 'Croissant mentega Prancis renyah.',
                allowDrinkCustomization: false,
                isAvailable: true
            })
        });
        assert.strictEqual(newProd.status, 201);

        // Staff replies to Guest Live Chat
        const staffReply = await staff.req(`/api/chat/threads/${chatGuest.data.thread.id}/messages`, {
            method: 'POST',
            body: JSON.stringify({ messageText: 'Halo Kak! Pesanan sedang kami siapkan dan refund juga sudah masuk antrean.' })
        });
        assert.strictEqual(staffReply.status, 200);
        assert.strictEqual(staffReply.data.thread.messages.length, 2);

        // Staff approves Refund
        const approveRefund = await staff.req(`/api/refunds/${refundReq.data.refund.id}/decide`, {
            method: 'PATCH',
            body: JSON.stringify({ decision: 'approved', adminNote: 'Dana ditransfer via BCA.' })
        });
        assert.strictEqual(approveRefund.status, 200);
        assert.strictEqual(approveRefund.data.refund.status, 'approved');

        const guestOrdersAfter = await guest.req('/api/orders');
        const refundedOrder = guestOrdersAfter.data.orders.find(o => o.invoice === guestInv);
        assert.strictEqual(refundedOrder.status, 'refunded');
        console.log('✓ 7. Admin Categories/Catalog CRUD, Live Chat Reply & Refund Approval verified');

        console.log('\nALL 7 INTEGRATION TEST SUITES PASSED SUCCESSFULLY!');
    } finally {
        server.close();
        db.resetDemo();
    }
}

runTests().catch(err => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
