/**
 * Builds a 100% self-contained standalone HTML file (PrivBrew_Standalone.html)
 * that runs directly via file:// (double-click in browser) without Node.js.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const htmlPath = path.join(ROOT, 'public', 'index.html');
const barcodePath = path.join(ROOT, 'public', 'js', 'barcode.js');
const appPath = path.join(ROOT, 'public', 'js', 'app.js');
const outPath = path.join(ROOT, 'PrivBrew_Standalone.html');

const indexHtml = fs.readFileSync(htmlPath, 'utf8');
const barcodeJs = fs.readFileSync(barcodePath, 'utf8');
const appJs = fs.readFileSync(appPath, 'utf8');

const standaloneFetchShim = `
/* ============================================================================
   PRIVBREW STANDALONE IN-BROWSER BACKEND SHIM (localStorage)
   Enables full functionality when opened directly via file:// without Node.js
============================================================================ */
(function () {
    const DB_KEY = 'privbrew_standalone_db_v2';
    const realFetch = window.fetch.bind(window);
    const captchas = new Map();

    function seedDb() {
        const now = Date.now();
        return {
            currentUser: { id: 'GUEST-LOCAL-01', role: 'Guest_User', roleCode: '001', name: 'Pelanggan 01', email: null, phone: null, dp: 0, isPrivacyAgreed: false, emailVerifiedAt: null },
            guestSessionId: 'GUEST-LOCAL-01',
            maintenanceMode: false,
            systemConfig: { dpValueRupiah: 100, paymentTimeoutMinutes: 60, merchantQrisAccount: 'PrivBrew Official QRIS (NMID: ID10260088192) / BCA 8830-1928-44' },
            categories: [
                { id: 1, name: 'Kopi', slug: 'kopi', icon: 'fa-mug-hot', color: '#78350F', accent: '#FDE68A', description: 'Racikan espresso Arabika house-blend dengan gula aren dan susu segar.' },
                { id: 2, name: 'Teh', slug: 'teh', icon: 'fa-leaf', color: '#15803D', accent: '#BBF7D0', description: 'Seduhan daun teh pilihan, Uji Matcha Jepang, dan teh buah aromatik.' },
                { id: 3, name: 'Boba', slug: 'boba', icon: 'fa-glass-water', color: '#451A03', accent: '#F59E0B', description: 'Mutiara tapioka kenyal dimasak karamel gula merah hangat.' },
                { id: 4, name: 'Non-Kopi', slug: 'non-kopi', icon: 'fa-cookie-bite', color: '#3E2723', accent: '#D7CCC8', description: 'Cokelat Belgia, Hojicha, dan pilihan bebas kafein.' }
            ],
            products: [
                { id: 1, categoryId: 1, category: 'Kopi', slug: 'kopi', name: 'Es Kopi Susu Gula Aren', description: 'Double shot espresso Arabika house-blend berpadu susu segar creamy dan gula aren organik.', price: 22000, rating: 4.9, badge: 'Best Seller', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#78350F', accent: '#FDE68A' },
                { id: 2, categoryId: 1, category: 'Kopi', slug: 'kopi', name: 'Caramel Macchiato Iced', description: 'Espresso lembut di atas susu dingin dengan sirup vanila dan saus karamel panggang.', price: 26000, rating: 4.8, badge: '', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#92400E', accent: '#FCD34D' },
                { id: 3, categoryId: 2, category: 'Teh', slug: 'teh', name: 'Uji Matcha Oat Latte', description: 'Bubuk matcha Jepang autentik dikocok halus bersama susu oat nabati yang gurih.', price: 28000, rating: 4.9, badge: 'Favorit', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#15803D', accent: '#BBF7D0' },
                { id: 4, categoryId: 2, category: 'Teh', slug: 'teh', name: 'Lychee Earl Grey Iced Tea', description: 'Seduhan teh hitam Earl Grey harum bergamot dengan buah leci segar dan sensasi dingin.', price: 20000, rating: 4.7, badge: '', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#B45309', accent: '#FED7AA' },
                { id: 5, categoryId: 3, category: 'Boba', slug: 'boba', name: 'Brown Sugar Boba Fresh Milk', description: 'Mutiara tapioka kenyal dimasak dengan karamel gula merah hangat dan susu segar murni.', price: 25000, rating: 4.8, badge: 'Populer', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#451A03', accent: '#F59E0B' },
                { id: 6, categoryId: 3, category: 'Boba', slug: 'boba', name: 'Roasted Oolong Milk Tea Boba', description: 'Teh Oolong panggang aromatik dipadu krimer lembut dan topping brown sugar boba.', price: 24000, rating: 4.6, badge: '', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#713F12', accent: '#FEF08A' },
                { id: 7, categoryId: 4, category: 'Non-Kopi', slug: 'non-kopi', name: 'Belgian Dark Chocolate', description: 'Cokelat hitam Belgia pekat dan lembut dengan keseimbangan manis yang pas.', price: 24000, rating: 4.9, badge: '', imageUrl: '', isAvailable: true, allowDrinkCustomization: true, color: '#3E2723', accent: '#D7CCC8' },
                { id: 8, categoryId: 4, category: 'Non-Kopi', slug: 'non-kopi', name: 'Kyoto Hojicha Cream', description: 'Teh hijau panggang Jepang dengan aroma nutty khas dan lapisan milk foam gurih.', price: 27000, rating: 4.7, badge: '', imageUrl: '', isAvailable: false, allowDrinkCustomization: true, color: '#5D4037', accent: '#EFEBE9' }
            ],
            users: [
                { id: 'USR-002', role: 'LoggedIn_User', roleCode: '002', name: 'Syarifudin Bejana', email: 'syarifudin@privbrew.id', phone: '0812-8899-0011', pass: 'member123', dp: 150, isPrivacyAgreed: true, emailVerifiedAt: new Date(now - 604800000).toISOString() },
                { id: 'STF-003', role: 'Admin', roleCode: '003', name: 'Admin Gerai (Naila)', email: 'staff@privbrew.id', phone: null, pass: 'staff123', dp: 0, isPrivacyAgreed: true, emailVerifiedAt: new Date(now - 2592000000).toISOString() },
                { id: 'SYS-004', role: 'SuperAdmin', roleCode: '004', name: 'Super Admin (Faiz)', email: 'root@privbrew.id', phone: null, pass: 'admin123', dp: 0, isPrivacyAgreed: true, emailVerifiedAt: new Date(now - 2592000000).toISOString() }
            ],
            pendingRegistrations: [],
            mailbox: [],
            orders: [
                { invoice: 'INV-202611-0001', pickupCode: 'PB-202611-0001-7K2M', userId: null, guestSessionId: 'GUEST-LOCAL-01', customerName: 'Pelanggan 01', customerContact: null, fulfillment: 'Pickup di Gerai', address: '', items: [{ productId: 1, name: 'Es Kopi Susu Gula Aren', size: 'Large', sugar: 'Less Sugar', ice: 'Normal Ice', qty: 2, unitPrice: 25000 }], totalAmount: 50000, pointsUsed: 0, discountAmount: 0, finalAmount: 50000, pointsEarned: 0, paymentMethod: 'QRIS Dinamis (Auto-Verify)', senderAccount: 'QRIS E-Wallet', receiverAccount: 'PrivBrew Official QRIS (NMID: ID10260088192)', paymentProof: 'verified_qris_receipt.png', deliveryProof: 'Minuman diterima pelanggan di gerai', status: 'completed', refundStatus: null, createdAt: now - 86400000, deadline: now - 82800000 },
                { invoice: 'INV-202611-0002', pickupCode: 'PB-202611-0002-9R4P', userId: 'USR-002', guestSessionId: null, customerName: 'Syarifudin Bejana', customerContact: 'syarifudin@privbrew.id', fulfillment: 'Delivery Kurir', address: 'Jl. Margonda Raya No. 102, Depok', items: [{ productId: 3, name: 'Uji Matcha Oat Latte', size: 'Medium', sugar: 'Less Sugar', ice: 'Normal Ice', qty: 1, unitPrice: 28000 }], totalAmount: 33000, pointsUsed: 0, discountAmount: 0, finalAmount: 33000, pointsEarned: 6, paymentMethod: 'Transfer Bank BCA', senderAccount: 'BCA 7721-9012 a.n. Syarifudin', receiverAccount: 'BCA 8830-1928-44 a.n. PrivBrew Indonesia', paymentProof: 'struk_bca_0002.jpg', deliveryProof: null, status: 'processing', refundStatus: null, createdAt: now - 1800000, deadline: now + 1800000 }
            ],
            reviews: [
                { id: 101, invoice: 'INV-202611-0001', productId: 1, productName: 'Es Kopi Susu Gula Aren', rating: 5, text: 'Kopi susunya pas banget dengan opsi Less Sugar! Suka konsep pesan tanpa harus kasih kontak pribadi.', displayName: 'Anonim', createdAt: '29 Nov 2026, 14:20' }
            ],
            refundRequests: [],
            chatThreads: [
                {
                    id: 'CHAT-SEED-001', senderType: 'LoggedIn_User', userId: 'USR-002', guestSessionId: null, senderName: 'Syarifudin Bejana',
                    serviceGroup: 'customer_service', templateType: 'Tanya Status Progress', verifiedOrderInvoice: 'INV-202611-0002',
                    subject: 'Progress Pesanan INV-202611-0002', status: 'open', createdAt: now - 1200000, updatedAt: now - 900000,
                    messages: [
                        { id: 1, senderRole: 'customer', senderName: 'Syarifudin Bejana', text: 'Halo Admin, apakah pesanan INV-202611-0002 sudah diproses?', orderRef: { invoice: 'INV-202611-0002', status: 'processing', finalAmount: 33000 }, createdAt: now - 1200000 },
                        { id: 2, senderRole: 'staff', senderName: 'Admin Gerai (Naila)', text: 'Halo Kak! Uji Matcha Oat Latte sedang diracik ya.', orderRef: null, createdAt: now - 900000 }
                    ]
                }
            ],
            auditLogs: [
                { time: '01 Des 2026, 09:00', actor: 'System Kernel (004)', type: 'BOOT', desc: 'PrivBrew Standalone HTML Edition aktif.' }
            ]
        };
    }

    function getDb() {
        try {
            const raw = localStorage.getItem(DB_KEY);
            if (raw) return JSON.parse(raw);
        } catch {}
        const d = seedDb();
        localStorage.setItem(DB_KEY, JSON.stringify(d));
        return d;
    }

    function saveDb(d) {
        localStorage.setItem(DB_KEY, JSON.stringify(d));
    }

    function jsonRes(data, status = 200) {
        return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    }

    function makeQrSvg(text) {
        let cells = '';
        let hash = 0;
        for (let i = 0; i < text.length; i++) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
        for (let r = 0; r < 11; r++) {
            for (let c = 0; c < 11; c++) {
                const isFinder = (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3);
                const bit = isFinder || (((hash >> ((r * 11 + c) % 24)) ^ (r * 7 + c * 13)) & 1);
                if (bit) cells += '<rect x="' + (12 + c * 12) + '" y="' + (12 + r * 12) + '" width="10" height="10" fill="#261710"/>';
            }
        }
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 156 156" width="156" height="156"><rect width="156" height="156" fill="#fff"/>' + cells + '</svg>';
    }

    window.fetch = async function (url, options = {}) {
        const u = typeof url === 'string' ? url : url.url;
        if (!u.startsWith('/api/')) return realFetch(url, options);

        const method = (options.method || 'GET').toUpperCase();
        const body = options.body ? JSON.parse(options.body) : {};
        const d = getDb();
        const pathOnly = u.split('?')[0];

        // AUTH
        if (pathOnly === '/api/auth/me') {
            return jsonRes({ user: d.currentUser, guestSessionId: d.guestSessionId, maintenanceMode: d.maintenanceMode, systemConfig: d.systemConfig, smtpConfigured: false, demoEmailPreview: true });
        }
        if (pathOnly === '/api/auth/captcha') {
            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let code = '';
            for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
            const id = 'CAP-' + Math.random().toString(36).slice(2, 10);
            captchas.set(id, code);
            let txt = '';
            for (let i = 0; i < 6; i++) txt += '<text x="' + (18 + i * 24) + '" y="28" fill="#261710" font-family="monospace" font-weight="800" font-size="24">' + code[i] + '</text>';
            return jsonRes({ challengeId: id, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="176" height="48"><rect width="176" height="48" rx="8" fill="#FAF5EB"/>' + txt + '</svg>' });
        }
        if (pathOnly === '/api/auth/login' && method === 'POST') {
            const exp = captchas.get(body.captchaChallengeId);
            captchas.delete(body.captchaChallengeId);
            if (!exp || exp !== String(body.captchaCode || '').trim().toUpperCase()) return jsonRes({ error: 'Kode CAPTCHA tidak sesuai.' }, 400);
            const id = String(body.identifier || '').trim().toLowerCase();
            const matched = d.users.find(x => (x.email && x.email.toLowerCase() === id) || (x.phone && x.phone.toLowerCase() === id));
            if (!matched) return jsonRes({ error: 'Akun tidak ditemukan atau belum verifikasi email 2FA.' }, 401);
            if (matched.pass !== body.password) return jsonRes({ error: 'Kata sandi salah.' }, 401);
            d.currentUser = JSON.parse(JSON.stringify(matched));
            saveDb(d);
            return jsonRes({ user: d.currentUser });
        }
        if (pathOnly === '/api/auth/register/request-otp' && method === 'POST') {
            const exp = captchas.get(body.captchaChallengeId);
            captchas.delete(body.captchaChallengeId);
            if (!exp || exp !== String(body.captchaCode || '').trim().toUpperCase()) return jsonRes({ error: 'Kode CAPTCHA salah.' }, 400);
            const email = String(body.email || '').trim().toLowerCase();
            if (d.users.some(x => x.email && x.email.toLowerCase() === email)) return jsonRes({ error: 'Email sudah terdaftar.' }, 409);
            const otp = String(Math.floor(100000 + Math.random() * 900000));
            const verId = 'VER-' + Date.now();
            d.pendingRegistrations.push({ verificationId: verId, name: body.name, email, phone: body.phone || null, pass: body.password, otp });
            d.mailbox.unshift({ id: 'MAIL-' + Date.now(), to: email, subject: '[PrivBrew] Kode Verifikasi 2FA: ' + otp, otpCode: otp, createdAt: new Date().toISOString() });
            saveDb(d);
            return jsonRes({ ok: true, verificationId: verId, email, demoOtpPreview: otp });
        }
        if (pathOnly === '/api/auth/register/verify-otp' && method === 'POST') {
            const idx = d.pendingRegistrations.findIndex(p => p.verificationId === body.verificationId);
            if (idx === -1) return jsonRes({ error: 'Sesi verifikasi tidak ditemukan.' }, 404);
            const p = d.pendingRegistrations[idx];
            if (p.otp !== String(body.otpCode || '').trim()) return jsonRes({ error: 'Kode OTP salah.' }, 400);
            const newUser = { id: 'USR-' + Math.floor(100 + Math.random() * 900), role: 'LoggedIn_User', roleCode: '002', name: p.name, email: p.email, phone: p.phone, pass: p.pass, dp: 50, isPrivacyAgreed: true, emailVerifiedAt: new Date().toISOString() };
            d.users.push(newUser);
            d.pendingRegistrations.splice(idx, 1);
            d.currentUser = JSON.parse(JSON.stringify(newUser));
            saveDb(d);
            return jsonRes({ user: newUser, message: 'Email terverifikasi! Akun Member resmi dibuat (+50 DP).' }, 201);
        }
        if (pathOnly === '/api/auth/demo-mailbox') return jsonRes({ emails: d.mailbox });
        if (pathOnly === '/api/auth/logout' && method === 'POST') {
            d.currentUser = { id: d.guestSessionId, role: 'Guest_User', roleCode: '001', name: 'Pelanggan 01', email: null, phone: null, dp: 0, isPrivacyAgreed: false };
            saveDb(d);
            return jsonRes({ ok: true });
        }
        if (pathOnly === '/api/auth/guest/name' && method === 'POST') {
            d.currentUser.name = body.name || 'Pelanggan 01';
            saveDb(d);
            return jsonRes({ user: d.currentUser });
        }
        if (pathOnly === '/api/auth/guest/wipe' && method === 'POST') {
            d.currentUser = { id: d.guestSessionId, role: 'Guest_User', roleCode: '001', name: 'Pelanggan 01', email: null, phone: null, dp: 0, isPrivacyAgreed: false };
            saveDb(d);
            return jsonRes({ ok: true });
        }

        // CATALOG
        if (pathOnly === '/api/catalog') return jsonRes({ categories: d.categories, products: d.products });
        if (pathOnly === '/api/catalog/categories' && method === 'POST') {
            const cat = { id: Date.now(), ...body };
            d.categories.push(cat);
            saveDb(d);
            return jsonRes({ category: cat }, 201);
        }
        if (pathOnly.startsWith('/api/catalog/categories/') && method === 'PUT') {
            const id = Number(pathOnly.split('/').pop());
            const c = d.categories.find(x => x.id === id);
            if (!c) return jsonRes({ error: 'Kategori tidak ditemukan' }, 404);
            Object.assign(c, body);
            saveDb(d);
            return jsonRes({ category: c });
        }
        if (pathOnly.startsWith('/api/catalog/categories/') && method === 'DELETE') {
            const id = Number(pathOnly.split('/').pop());
            d.categories = d.categories.filter(x => x.id !== id);
            saveDb(d);
            return jsonRes({ ok: true });
        }
        if (pathOnly === '/api/catalog/products' && method === 'POST') {
            const cat = d.categories.find(c => c.id === Number(body.categoryId));
            const prod = { id: Date.now(), categoryId: cat?.id || 1, category: cat?.name || 'Kopi', slug: cat?.slug || 'kopi', rating: 5.0, ...body };
            d.products.unshift(prod);
            saveDb(d);
            return jsonRes({ product: prod }, 201);
        }
        if (pathOnly.match(/^\\/api\\/catalog\\/products\\/\\d+\\/stock$/) && method === 'PATCH') {
            const id = Number(pathOnly.split('/')[4]);
            const p = d.products.find(x => x.id === id);
            if (p) p.isAvailable = !p.isAvailable;
            saveDb(d);
            return jsonRes({ product: p });
        }
        if (pathOnly.match(/^\\/api\\/catalog\\/products\\/\\d+$/) && method === 'PUT') {
            const id = Number(pathOnly.split('/').pop());
            const p = d.products.find(x => x.id === id);
            const cat = d.categories.find(c => c.id === Number(body.categoryId));
            if (p) Object.assign(p, body, cat ? { category: cat.name, slug: cat.slug } : {});
            saveDb(d);
            return jsonRes({ product: p });
        }
        if (pathOnly.match(/^\\/api\\/catalog\\/products\\/\\d+$/) && method === 'DELETE') {
            const id = Number(pathOnly.split('/').pop());
            d.products = d.products.filter(x => x.id !== id);
            saveDb(d);
            return jsonRes({ ok: true });
        }

        // ORDERS
        if (pathOnly === '/api/orders' && method === 'GET') return jsonRes({ orders: d.orders });
        if (pathOnly === '/api/orders' && method === 'POST') {
            if (d.currentUser.role === 'LoggedIn_User' && !String(body.customerContact || '').trim()) {
                return jsonRes({ error: 'Email / No. HP untuk kirim invoice WAJIB diisi untuk akun Member.' }, 400);
            }
            const seq = String(d.orders.length + 1).padStart(4, '0');
            const inv = 'INV-202612-' + seq;
            const pk = 'PB-202612-' + seq + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
            const sub = body.items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
            const deliv = body.fulfillment === 'Delivery Kurir' ? 5000 : 0;
            const order = { invoice: inv, pickupCode: pk, userId: d.currentUser.role === 'LoggedIn_User' ? d.currentUser.id : null, guestSessionId: d.guestSessionId, customerName: body.customerName || 'Pelanggan 01', customerContact: body.customerContact || null, fulfillment: body.fulfillment, address: body.address || '', items: body.items, totalAmount: sub + deliv, pointsUsed: 0, discountAmount: 0, finalAmount: sub + deliv, pointsEarned: d.currentUser.role === 'LoggedIn_User' ? Math.max(1, Math.floor((sub + deliv) / 5000)) : 0, paymentMethod: body.paymentMethod, senderAccount: '', receiverAccount: d.systemConfig.merchantQrisAccount, paymentProof: null, deliveryProof: null, status: 'pending', createdAt: Date.now(), deadline: Date.now() + 3600000 };
            d.orders.unshift(order);
            saveDb(d);
            return jsonRes({ order, remainingDp: d.currentUser.dp }, 201);
        }
        if (pathOnly.startsWith('/api/orders/verify/')) {
            const code = decodeURIComponent(pathOnly.split('/').pop()).toUpperCase();
            const order = d.orders.find(o => o.invoice.toUpperCase() === code || (o.pickupCode || '').toUpperCase() === code);
            if (!order) return jsonRes({ error: 'Order ID / QR Pickup tidak ditemukan.' }, 404);
            return jsonRes({ verified: true, isPaymentVerified: ['processing', 'completed', 'refund_requested', 'refunded'].includes(order.status), order });
        }
        if (pathOnly.match(/^\\/api\\/orders\\/[^/]+\\/qr$/)) {
            const inv = decodeURIComponent(pathOnly.split('/')[3]);
            return jsonRes({ svg: makeQrSvg(inv) });
        }
        if (pathOnly.match(/^\\/api\\/orders\\/[^/]+\\/pay$/) && method === 'POST') {
            const inv = decodeURIComponent(pathOnly.split('/')[3]);
            const o = d.orders.find(x => x.invoice === inv);
            if (o) { o.status = 'processing'; o.paymentProof = body.paymentProof || 'qris_auto.png'; o.senderAccount = body.senderAccount || 'QRIS'; }
            saveDb(d);
            return jsonRes({ order: o });
        }
        if (pathOnly.match(/^\\/api\\/orders\\/[^/]+\\/status$/) && method === 'PATCH') {
            const inv = decodeURIComponent(pathOnly.split('/')[3]);
            const o = d.orders.find(x => x.invoice === inv);
            if (o) { o.status = body.status; if (body.status === 'completed') o.deliveryProof = 'Verified by Staff'; }
            saveDb(d);
            return jsonRes({ order: o });
        }

        // REFUNDS
        if (pathOnly === '/api/refunds' && method === 'GET') return jsonRes({ refunds: d.refundRequests });
        if (pathOnly === '/api/refunds' && method === 'POST') {
            const o = d.orders.find(x => x.invoice === body.orderInvoice);
            if (o) o.status = 'refund_requested';
            const r = { id: 'RFD-' + Date.now(), ...body, customerName: d.currentUser.name, refundAmount: o ? o.finalAmount : 0, status: 'pending', adminNote: '', createdAt: Date.now() };
            d.refundRequests.unshift(r);
            saveDb(d);
            return jsonRes({ refund: r }, 201);
        }
        if (pathOnly.match(/^\\/api\\/refunds\\/[^/]+\\/decide$/) && method === 'PATCH') {
            const id = decodeURIComponent(pathOnly.split('/')[3]);
            const r = d.refundRequests.find(x => x.id === id);
            if (r) {
                r.status = body.decision;
                r.adminNote = body.adminNote || '';
                r.processedBy = d.currentUser.name;
                const o = d.orders.find(x => x.invoice === r.orderInvoice);
                if (o) o.status = body.decision === 'approved' ? 'refunded' : 'processing';
            }
            saveDb(d);
            return jsonRes({ refund: r });
        }

        // LIVE CHAT
        if (pathOnly === '/api/chat/threads' && method === 'GET') return jsonRes({ threads: d.chatThreads });
        if (pathOnly === '/api/chat/threads' && method === 'POST') {
            const ord = body.verifiedOrderInvoice ? d.orders.find(o => o.invoice === body.verifiedOrderInvoice) : null;
            const t = { id: 'CHAT-' + Date.now(), senderType: d.currentUser.role, userId: d.currentUser.id, senderName: d.currentUser.name, serviceGroup: body.serviceGroup, templateType: body.templateType, verifiedOrderInvoice: ord ? ord.invoice : null, status: 'open', createdAt: Date.now(), updatedAt: Date.now(), messages: [{ id: 1, senderRole: 'customer', senderName: d.currentUser.name, text: body.messageText, orderRef: ord ? { invoice: ord.invoice, status: ord.status, finalAmount: ord.finalAmount } : null, createdAt: Date.now() }] };
            d.chatThreads.unshift(t);
            saveDb(d);
            return jsonRes({ thread: t }, 201);
        }
        if (pathOnly.match(/^\\/api\\/chat\\/threads\\/[^/]+\\/messages$/) && method === 'POST') {
            const id = decodeURIComponent(pathOnly.split('/')[4]);
            const t = d.chatThreads.find(x => x.id === id);
            if (t) {
                const isStaff = d.currentUser.role === 'Admin' || d.currentUser.role === 'SuperAdmin';
                t.messages.push({ id: t.messages.length + 1, senderRole: isStaff ? 'staff' : 'customer', senderName: d.currentUser.name, text: body.messageText, createdAt: Date.now() });
                t.updatedAt = Date.now();
            }
            saveDb(d);
            return jsonRes({ thread: t });
        }
        if (pathOnly.match(/^\\/api\\/chat\\/threads\\/[^/]+\\/status$/) && method === 'PATCH') {
            const id = decodeURIComponent(pathOnly.split('/')[4]);
            const t = d.chatThreads.find(x => x.id === id);
            if (t) t.status = body.status;
            saveDb(d);
            return jsonRes({ thread: t });
        }

        // REVIEWS & ADMIN
        if (pathOnly === '/api/reviews' && method === 'GET') return jsonRes({ reviews: d.reviews });
        if (pathOnly === '/api/reviews' && method === 'POST') {
            const r = { id: Date.now(), ...body, productName: 'Menu PrivBrew', displayName: body.maskMode === 'masked' ? 'P***1' : 'Anonim', createdAt: 'Baru saja' };
            d.reviews.unshift(r);
            saveDb(d);
            return jsonRes({ review: r }, 201);
        }
        if (pathOnly === '/api/admin/users' && method === 'GET') return jsonRes({ users: d.users });
        if (pathOnly === '/api/admin/audit') return jsonRes({ auditLogs: d.auditLogs });
        if (pathOnly === '/api/admin/config' && method === 'PATCH') {
            if (typeof body.maintenanceMode === 'boolean') d.maintenanceMode = body.maintenanceMode;
            Object.assign(d.systemConfig, body);
            saveDb(d);
            return jsonRes({ maintenanceMode: d.maintenanceMode, systemConfig: d.systemConfig });
        }
        if (pathOnly === '/api/admin/factory-reset' && method === 'POST') {
            const fresh = seedDb();
            saveDb(fresh);
            return jsonRes({ ok: true });
        }

        return jsonRes({ ok: true });
    };
})();
`;

const inlinedScripts = `
    <script>\n${standaloneFetchShim}\n    </script>
    <script>\n${barcodeJs}\n    </script>
    <script>\n${appJs}\n    </script>
`;

const outputHtml = indexHtml.replace(
    /\s*<script src="\/js\/barcode\.js"><\/script>\s*<script src="\/js\/app\.js"><\/script>/,
    inlinedScripts
);

fs.writeFileSync(outPath, outputHtml, 'utf8');
console.log(`✓ Standalone HTML berhasil dibuat: ${outPath}`);
