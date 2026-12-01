const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'privbrew.db.json');

function ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
}

function createSeedData() {
    const now = Date.now();
    return {
        categories: [
            {
                id: 1,
                name: 'Kopi',
                slug: 'kopi',
                icon: 'fa-mug-hot',
                color: '#78350F',
                accent: '#FDE68A',
                description: 'Racikan espresso Arabika house-blend dengan gula aren dan susu segar.'
            },
            {
                id: 2,
                name: 'Teh',
                slug: 'teh',
                icon: 'fa-leaf',
                color: '#15803D',
                accent: '#BBF7D0',
                description: 'Seduhan daun teh pilihan, Uji Matcha Jepang, dan teh buah aromatik.'
            },
            {
                id: 3,
                name: 'Boba',
                slug: 'boba',
                icon: 'fa-glass-water',
                color: '#451A03',
                accent: '#F59E0B',
                description: 'Mutiara tapioka kenyal dimasak karamel gula merah hangat.'
            },
            {
                id: 4,
                name: 'Non-Kopi',
                slug: 'non-kopi',
                icon: 'fa-cookie-bite',
                color: '#3E2723',
                accent: '#D7CCC8',
                description: 'Cokelat Belgia, Hojicha, dan pilihan bebas kafein untuk semua suasana.'
            }
        ],
        products: [
            {
                id: 1,
                categoryId: 1,
                category: 'Kopi',
                slug: 'kopi',
                name: 'Es Kopi Susu Gula Aren',
                description: 'Double shot espresso Arabika house-blend berpadu susu segar creamy dan gula aren organik.',
                price: 22000,
                rating: 4.9,
                badge: 'Best Seller',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#78350F',
                accent: '#FDE68A'
            },
            {
                id: 2,
                categoryId: 1,
                category: 'Kopi',
                slug: 'kopi',
                name: 'Caramel Macchiato Iced',
                description: 'Espresso lembut di atas susu dingin dengan sirup vanila dan saus karamel panggang.',
                price: 26000,
                rating: 4.8,
                badge: '',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#92400E',
                accent: '#FCD34D'
            },
            {
                id: 3,
                categoryId: 2,
                category: 'Teh',
                slug: 'teh',
                name: 'Uji Matcha Oat Latte',
                description: 'Bubuk matcha Jepang autentik dikocok halus bersama susu oat nabati yang gurih.',
                price: 28000,
                rating: 4.9,
                badge: 'Favorit',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#15803D',
                accent: '#BBF7D0'
            },
            {
                id: 4,
                categoryId: 2,
                category: 'Teh',
                slug: 'teh',
                name: 'Lychee Earl Grey Iced Tea',
                description: 'Seduhan teh hitam Earl Grey harum bergamot dengan buah leci segar dan sensasi dingin.',
                price: 20000,
                rating: 4.7,
                badge: '',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#B45309',
                accent: '#FED7AA'
            },
            {
                id: 5,
                categoryId: 3,
                category: 'Boba',
                slug: 'boba',
                name: 'Brown Sugar Boba Fresh Milk',
                description: 'Mutiara tapioka kenyal dimasak dengan karamel gula merah hangat dan susu segar murni.',
                price: 25000,
                rating: 4.8,
                badge: 'Populer',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#451A03',
                accent: '#F59E0B'
            },
            {
                id: 6,
                categoryId: 3,
                category: 'Boba',
                slug: 'boba',
                name: 'Roasted Oolong Milk Tea Boba',
                description: 'Teh Oolong panggang aromatik dipadu krimer lembut dan topping brown sugar boba.',
                price: 24000,
                rating: 4.6,
                badge: '',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#713F12',
                accent: '#FEF08A'
            },
            {
                id: 7,
                categoryId: 4,
                category: 'Non-Kopi',
                slug: 'non-kopi',
                name: 'Belgian Dark Chocolate',
                description: 'Cokelat hitam Belgia pekat dan lembut dengan keseimbangan manis yang pas.',
                price: 24000,
                rating: 4.9,
                badge: '',
                imageUrl: '',
                isAvailable: true,
                allowDrinkCustomization: true,
                color: '#3E2723',
                accent: '#D7CCC8'
            },
            {
                id: 8,
                categoryId: 4,
                category: 'Non-Kopi',
                slug: 'non-kopi',
                name: 'Kyoto Hojicha Cream',
                description: 'Teh hijau panggang Jepang dengan aroma nutty khas dan lapisan milk foam gurih.',
                price: 27000,
                rating: 4.7,
                badge: '',
                imageUrl: '',
                isAvailable: false,
                allowDrinkCustomization: true,
                color: '#5D4037',
                accent: '#EFEBE9'
            }
        ],
        users: [
            {
                id: 'USR-002',
                role: 'LoggedIn_User',
                roleCode: '002',
                name: 'Syarifudin Bejana',
                email: 'syarifudin@privbrew.id',
                phone: '0812-8899-0011',
                passHash: bcrypt.hashSync('member123', 10),
                dp: 150,
                isPrivacyAgreed: true,
                emailVerifiedAt: new Date(now - 7 * 86400000).toISOString()
            },
            {
                id: 'STF-003',
                role: 'Admin',
                roleCode: '003',
                name: 'Admin Gerai (Naila)',
                email: 'staff@privbrew.id',
                phone: null,
                passHash: bcrypt.hashSync('staff123', 10),
                dp: 0,
                isPrivacyAgreed: true,
                emailVerifiedAt: new Date(now - 30 * 86400000).toISOString()
            },
            {
                id: 'SYS-004',
                role: 'SuperAdmin',
                roleCode: '004',
                name: 'Super Admin (Faiz)',
                email: 'root@privbrew.id',
                phone: null,
                passHash: bcrypt.hashSync('admin123', 10),
                dp: 0,
                isPrivacyAgreed: true,
                emailVerifiedAt: new Date(now - 30 * 86400000).toISOString()
            }
        ],
        pendingRegistrations: [],
        mailbox: [],
        orders: [
            {
                invoice: 'INV-202611-0001',
                pickupCode: 'PB-202611-0001-7K2M',
                userId: null,
                guestSessionId: 'GUEST-SEED-01',
                customerName: 'Pelanggan 01',
                customerContact: null,
                fulfillment: 'Pickup di Gerai',
                address: '',
                items: [
                    { productId: 1, name: 'Es Kopi Susu Gula Aren', size: 'Large', sugar: 'Less Sugar', ice: 'Normal Ice', qty: 2, unitPrice: 25000 }
                ],
                totalAmount: 50000,
                pointsUsed: 0,
                discountAmount: 0,
                finalAmount: 50000,
                pointsEarned: 0,
                paymentMethod: 'QRIS Dinamis (Auto-Verify)',
                senderAccount: 'QRIS E-Wallet',
                receiverAccount: 'PrivBrew Official QRIS (NMID: ID10260088192)',
                paymentProof: 'verified_qris_receipt.png',
                deliveryProof: 'Minuman diterima pelanggan di gerai (Verified by Staff)',
                status: 'completed',
                refundStatus: null,
                createdAt: now - 86400000,
                deadline: now - 82800000
            },
            {
                invoice: 'INV-202611-0002',
                pickupCode: 'PB-202611-0002-9R4P',
                userId: 'USR-002',
                guestSessionId: null,
                customerName: 'Syarifudin Bejana',
                customerContact: 'syarifudin@privbrew.id',
                fulfillment: 'Delivery Kurir',
                address: 'Jl. Margonda Raya No. 102, Depok',
                items: [
                    { productId: 3, name: 'Uji Matcha Oat Latte', size: 'Medium', sugar: 'Less Sugar', ice: 'Normal Ice', qty: 1, unitPrice: 28000 }
                ],
                totalAmount: 33000,
                pointsUsed: 0,
                discountAmount: 0,
                finalAmount: 33000,
                pointsEarned: 6,
                paymentMethod: 'Transfer Bank BCA',
                senderAccount: 'BCA 7721-9012 a.n. Syarifudin',
                receiverAccount: 'BCA 8830-1928-44 a.n. PrivBrew Indonesia',
                paymentProof: 'struk_bca_0002.jpg',
                deliveryProof: null,
                status: 'processing',
                refundStatus: null,
                createdAt: now - 1800000,
                deadline: now + 1800000
            },
            {
                invoice: 'INV-202611-0003',
                pickupCode: 'PB-202611-0003-5V8W',
                userId: 'USR-002',
                guestSessionId: null,
                customerName: 'Syarifudin Bejana',
                customerContact: 'syarifudin@privbrew.id',
                fulfillment: 'Pickup di Gerai',
                address: '',
                items: [
                    { productId: 5, name: 'Brown Sugar Boba Fresh Milk', size: 'Large', sugar: 'Normal Sugar', ice: 'Less Ice', qty: 1, unitPrice: 28000 }
                ],
                totalAmount: 28000,
                pointsUsed: 0,
                discountAmount: 0,
                finalAmount: 28000,
                pointsEarned: 5,
                paymentMethod: 'QRIS Dinamis (Auto-Verify)',
                senderAccount: 'QRIS GoPay',
                receiverAccount: 'PrivBrew Official QRIS (NMID: ID10260088192)',
                paymentProof: 'qris_0003.png',
                deliveryProof: 'Diterima di meja pickup gerai (Verified QR)',
                status: 'completed',
                refundStatus: null,
                createdAt: now - 43200000,
                deadline: now - 39600000
            }
        ],
        reviews: [
            {
                id: 101,
                invoice: 'INV-202611-0001',
                productId: 1,
                productName: 'Es Kopi Susu Gula Aren',
                rating: 5,
                text: 'Kopi susunya pas banget dengan opsi Less Sugar! Suka banget konsep pesan tanpa harus bikin akun dan kasih nomor pribadi.',
                displayName: 'Anonim',
                createdAt: '29 Nov 2026, 14:20'
            },
            {
                id: 102,
                invoice: 'INV-202611-0003',
                productId: 5,
                productName: 'Brown Sugar Boba Fresh Milk',
                rating: 5,
                text: 'Pickup di gerai pakai QR Code cepat sekali, langsung discan kasir dan minumannya sudah siap.',
                displayName: 'S***a',
                createdAt: '30 Nov 2026, 11:05'
            }
        ],
        refundRequests: [],
        chatThreads: [
            {
                id: 'CHAT-SEED-001',
                senderType: 'LoggedIn_User',
                userId: 'USR-002',
                guestSessionId: null,
                senderName: 'Syarifudin Bejana',
                serviceGroup: 'customer_service',
                templateType: 'Tanya Status Progress',
                verifiedOrderInvoice: 'INV-202611-0002',
                subject: 'Progress Pesanan INV-202611-0002',
                status: 'open',
                createdAt: now - 1200000,
                updatedAt: now - 900000,
                messages: [
                    {
                        id: 1,
                        senderRole: 'customer',
                        senderName: 'Syarifudin Bejana',
                        text: 'Halo Admin, saya ingin menanyakan status progress pesanan INV-202611-0002. Apakah kurir sudah berangkat?',
                        orderRef: {
                            invoice: 'INV-202611-0002',
                            pickupCode: 'PB-202611-0002-9R4P',
                            status: 'processing',
                            fulfillment: 'Delivery Kurir',
                            finalAmount: 33000
                        },
                        createdAt: now - 1200000
                    },
                    {
                        id: 2,
                        senderRole: 'staff',
                        senderName: 'Admin Gerai (Naila)',
                        text: 'Halo Kak Syarifudin! Uji Matcha Oat Latte sedang selesai diracik dan dikemas. Kurir akan berangkat dalam ±5 menit ya.',
                        orderRef: null,
                        createdAt: now - 900000
                    }
                ]
            }
        ],
        auditLogs: [
            { time: '01 Des 2026, 09:00', actor: 'System Kernel (004)', type: 'BOOT', desc: 'Inisialisasi PrivBrew Full-Stack Node.js + Privacy-Focused Policy & RBAC Engine aktif.' },
            { time: '01 Des 2026, 10:15', actor: 'Guest_User (001)', type: 'PRIVACY', desc: 'Sesi anonim Pelanggan 01 dibuat dengan atribut email=NULL, no_hp=NULL.' },
            { time: '01 Des 2026, 11:30', actor: 'Admin Gerai (003)', type: 'ORDER', desc: 'Verifikasi bukti bayar INV-202611-0002 -> status diubah ke processing.' }
        ],
        maintenanceMode: false,
        systemConfig: {
            dpValueRupiah: 100,
            paymentTimeoutMinutes: 60,
            merchantQrisAccount: 'PrivBrew Official QRIS (NMID: ID10260088192) / BCA 8830-1928-44'
        }
    };
}

let cachedDb = null;

function loadDb() {
    if (cachedDb) return cachedDb;
    ensureDataDir();
    if (fs.existsSync(DB_FILE)) {
        try {
            const raw = fs.readFileSync(DB_FILE, 'utf8');
            cachedDb = JSON.parse(raw);
            return cachedDb;
        } catch (err) {
            console.error('Failed to parse existing DB, recreating seed:', err);
        }
    }
    cachedDb = createSeedData();
    saveDb(cachedDb);
    return cachedDb;
}

function saveDb(data = cachedDb) {
    ensureDataDir();
    cachedDb = data;
    const tmpFile = DB_FILE + '.tmp';
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
}

function read() {
    return loadDb();
}

function update(mutator) {
    const db = loadDb();
    const result = mutator(db);
    saveDb(db);
    return result;
}

function resetDemo() {
    cachedDb = createSeedData();
    saveDb(cachedDb);
    return cachedDb;
}

function addAuditLog(db, actorUser, type, desc) {
    const timeStr = new Date().toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
    db.auditLogs.unshift({
        time: timeStr,
        actor: actorUser ? `${actorUser.name} (${actorUser.roleCode})` : 'Guest_User (001)',
        type,
        desc
    });
    if (db.auditLogs.length > 80) db.auditLogs.length = 80;
}

module.exports = {
    read,
    update,
    saveDb,
    resetDemo,
    addAuditLog
};
