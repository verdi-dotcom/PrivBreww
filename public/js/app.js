/* ============================================================================
   PrivBrew Full-Stack Client Controller
   Integrates: Express REST API, Email 2FA, Categories/Catalog CRUD, Refund,
               Live Chat (Guest & Member <-> Staff), QR/Barcode Pickup Pass.
============================================================================ */

const CART_STORAGE_KEY = 'privbrew_cart_v2';

const state = {
    user: {
        id: 'GUEST-01',
        role: 'Guest_User',
        roleCode: '001',
        name: 'Pelanggan 01',
        email: null,
        phone: null,
        dp: 0,
        isPrivacyAgreed: false
    },
    guestSessionId: '',
    maintenanceMode: false,
    demoEmailPreview: true,
    systemConfig: {
        dpValueRupiah: 100,
        paymentTimeoutMinutes: 60,
        merchantQrisAccount: 'PrivBrew Official QRIS (NMID: ID10260088192) / BCA 8830-1928-44'
    },
    categories: [],
    products: [],
    cart: loadCart(),
    orders: [],
    refunds: [],
    reviews: [],
    chatThreads: [],
    users: [],
    auditLogs: []
};

let activePage = 'catalog';
let selectedCategory = 'Semua';
let historyStatusFilter = 'all';
let searchQuery = '';
let currentCustomProduct = null;
let customSelection = { size: 'Medium', sugar: 'Normal Sugar', ice: 'Normal Ice', qty: 1 };
let activeTransferInvoice = null;
let timerInterval = null;

// Auth CAPTCHA & 2FA State
let captchaChallengeIds = { login: '', register: '' };
let pendingVerificationId = null;

// Live Chat State
let liveChatOpen = false;
let liveChatComposeMeta = { serviceGroup: 'customer_service', templateType: 'General Chat', verifiedOrderInvoice: '' };
let activeCustomerThreadId = null;
let activeStaffThreadId = null;
let staffChatFilter = 'all';
let chatPollInterval = null;

/* ----------------------------------------------------------------------------
   1. CORE HELPERS (API FETCH, ESCAPE HTML, CURRENCY, TOAST, SVG ART)
---------------------------------------------------------------------------- */
async function apiFetch(url, options = {}) {
    const opts = {
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options
    };
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || `HTTP ${res.status}`);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function loadCart() {
    try {
        const raw = localStorage.getItem(CART_STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function saveCart() {
    try {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
    } catch { /* ignore */ }
}

function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const colors = {
        success: 'bg-espresso-900 text-white border-amber-500/40',
        warning: 'bg-amber-600 text-white border-amber-300',
        error: 'bg-rose-600 text-white border-rose-300'
    };
    const icons = {
        success: 'fa-circle-check text-amber-400',
        warning: 'fa-triangle-exclamation text-white',
        error: 'fa-circle-xmark text-white'
    };
    const toast = document.createElement('div');
    toast.className = `pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl shadow-lg border text-xs sm:text-sm font-medium fade-in ${colors[type] || colors.success}`;
    toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.success} text-base"></i><span class="flex-1">${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s';
        setTimeout(() => toast.remove(), 300);
    }, 3400);
}

function getDrinkSvg(color = '#78350F', accent = '#FDE68A') {
    return `
    <svg viewBox="0 0 120 120" class="w-full h-full drop-shadow-sm" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="60" cy="60" r="52" fill="${escapeHtml(accent)}" fill-opacity="0.45"/>
        <path d="M72 16L64 42" stroke="#D97706" stroke-width="5" stroke-linecap="round"/>
        <rect x="34" y="36" width="52" height="8" rx="4" fill="#FFFFFF" stroke="#3E2723" stroke-width="2.5"/>
        <path d="M38 44H82L76 98C75.5 101.5 72.5 104 69 104H51C47.5 104 44.5 101.5 44 98L38 44Z" fill="#FFFFFF" stroke="#3E2723" stroke-width="2.5"/>
        <path d="M41 56H79L74.5 96C74.2 98.5 72 100 69.5 100H50.5C48 100 45.8 98.5 45.5 96L41 56Z" fill="${escapeHtml(color)}"/>
        <rect x="48" y="61" width="11" height="11" rx="2.5" transform="rotate(-10 48 61)" fill="#FFFFFF" fill-opacity="0.45"/>
        <rect x="62" y="64" width="10" height="10" rx="2.5" transform="rotate(12 62 64)" fill="#FFFFFF" fill-opacity="0.4"/>
    </svg>`;
}

function getProductVisualHtml(p, sizeClass = 'w-28 h-28') {
    if (p.imageUrl) {
        return `<img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.name)}" class="w-full h-full object-cover rounded-xl">`;
    }
    return `<div class="${sizeClass} mx-auto">${getDrinkSvg(p.color, p.accent)}</div>`;
}

function maskCustomerName(name) {
    if (!name || name.toLowerCase().startsWith('pelanggan')) return 'Anonim';
    const trimmed = name.trim();
    if (trimmed.length <= 2) return trimmed[0] + '***';
    return trimmed[0] + '***' + trimmed[trimmed.length - 1];
}

/* ----------------------------------------------------------------------------
   2. BOOTSTRAP & SESSION SYNC
---------------------------------------------------------------------------- */
async function refreshSessionAndCatalog() {
    const [me, catData] = await Promise.all([
        apiFetch('/api/auth/me'),
        apiFetch('/api/catalog')
    ]);
    state.user = me.user;
    state.guestSessionId = me.guestSessionId;
    state.maintenanceMode = me.maintenanceMode;
    state.systemConfig = me.systemConfig;
    state.demoEmailPreview = me.demoEmailPreview;
    state.categories = catData.categories || [];
    state.products = catData.products || [];
}

async function refreshOrdersAndRefunds() {
    const [ordRes, refRes] = await Promise.all([
        apiFetch('/api/orders'),
        apiFetch('/api/refunds')
    ]);
    state.orders = ordRes.orders || [];
    state.refunds = refRes.refunds || [];
}

/* ----------------------------------------------------------------------------
   3. ROLE-BASED ROUTING, SIDEBAR & GLOBAL UI
---------------------------------------------------------------------------- */
function getAllowedPagesForRole(role) {
    if (role === 'Admin') {
        return ['staff-analytics', 'staff-orders', 'staff-products', 'staff-chat', 'staff-reviews'];
    }
    if (role === 'SuperAdmin') {
        return ['sa-overview', 'sa-users', 'sa-config', 'sa-audit'];
    }
    return ['catalog', 'checkout', 'history', 'reviews', 'settings', 'login', 'maintenance'];
}

function getDefaultHomeForRole(role) {
    if (role === 'Admin') return 'staff-analytics';
    if (role === 'SuperAdmin') return 'sa-overview';
    return 'catalog';
}

function handleBrandClick() {
    navigateTo(getDefaultHomeForRole(state.user.role));
}

async function navigateTo(pageId) {
    const role = state.user.role;
    const allowed = getAllowedPagesForRole(role);

    if (!allowed.includes(pageId)) {
        showToast(`Akses ditolak: Halaman tersebut bukan bagian dari workspace ${role}.`, 'warning');
        pageId = getDefaultHomeForRole(role);
    }

    const isCustomer = role === 'Guest_User' || role === 'LoggedIn_User';
    if (isCustomer && state.maintenanceMode && pageId !== 'login') {
        pageId = 'maintenance';
    }

    activePage = pageId;
    document.querySelectorAll('.page-view').forEach(el => el.classList.add('hidden'));
    const target = document.getElementById(`page-${pageId}`);
    if (target) target.classList.remove('hidden');

    syncGlobalUI();
    toggleSidebar(false);
    closeProfileDropdown();

    try {
        if (pageId === 'catalog') {
            await refreshSessionAndCatalog();
            renderCatalog();
        } else if (pageId === 'checkout') {
            await refreshSessionAndCatalog();
            renderCheckoutPage();
        } else if (pageId === 'history') {
            await refreshOrdersAndRefunds();
            renderOrdersHistory();
        } else if (pageId === 'reviews') {
            await refreshOrdersAndRefunds();
            const revRes = await apiFetch('/api/reviews');
            state.reviews = revRes.reviews || [];
            renderReviewsPage();
        } else if (pageId === 'settings') {
            renderSettingsPage();
        } else if (pageId === 'login') {
            await Promise.all([loadCaptcha('login'), loadCaptcha('register')]);
        } else if (pageId === 'staff-analytics') {
            await Promise.all([refreshOrdersAndRefunds(), refreshChatThreads()]);
            renderStaffAnalytics();
        } else if (pageId === 'staff-orders') {
            await refreshOrdersAndRefunds();
            renderStaffOrders();
        } else if (pageId === 'staff-products') {
            await refreshSessionAndCatalog();
            renderStaffProducts();
        } else if (pageId === 'staff-chat') {
            await refreshChatThreads();
            renderStaffChatPage();
        } else if (pageId === 'staff-reviews') {
            const revRes = await apiFetch('/api/reviews');
            state.reviews = revRes.reviews || [];
            renderStaffReviews();
        } else if (pageId === 'sa-users') {
            const uRes = await apiFetch('/api/admin/users');
            state.users = uRes.users || [];
            renderSuperAdminUsers();
        } else if (pageId === 'sa-config') {
            renderSuperAdminConfig();
        } else if (pageId === 'sa-audit') {
            const aRes = await apiFetch('/api/admin/audit');
            state.auditLogs = aRes.auditLogs || [];
            renderSuperAdminAudit();
        }
    } catch (err) {
        showToast(err.message || 'Gagal memuat data halaman.', 'error');
    }

    manageChatPolling();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function buildSidebarBtn(pageId, iconClass, label, badgeVal, activeBgClass) {
    const isMatch = activePage === pageId;
    const baseClass = isMatch
        ? `${activeBgClass} text-white shadow-xs`
        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900';
    const badgeHtml = badgeVal !== null && badgeVal !== undefined
        ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${isMatch ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'}">${escapeHtml(badgeVal)}</span>`
        : '';
    return `
        <button onclick="navigateTo('${pageId}')" class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${baseClass}">
            <span class="flex items-center gap-3">
                <i class="fa-solid ${iconClass} w-4 text-center"></i>
                <span>${escapeHtml(label)}</span>
            </span>
            ${badgeHtml}
        </button>
    `;
}

function renderRoleSidebar() {
    const role = state.user.role;
    const container = document.getElementById('sidebar-nav-container');
    const totalCartQty = state.cart.reduce((sum, item) => sum + item.qty, 0);
    const pendingCount = state.orders.filter(o => o.status === 'pending').length;
    const openChatCount = state.chatThreads.filter(t => t.status === 'open').length;

    if (role === 'Admin') {
        container.innerHTML = `
            <div>
                <p class="px-3 text-[11px] font-bold uppercase tracking-wider text-blue-600 mb-2">Workspace Staff (003)</p>
                <nav class="space-y-1">
                    ${buildSidebarBtn('staff-analytics', 'fa-chart-pie', 'Dashboard Analitik', null, 'bg-blue-600')}
                    ${buildSidebarBtn('staff-orders', 'fa-clipboard-check', 'Pesanan, QR & Refund', pendingCount > 0 ? pendingCount : null, 'bg-blue-600')}
                    ${buildSidebarBtn('staff-products', 'fa-mug-hot', 'Kategori & Katalog', null, 'bg-blue-600')}
                    ${buildSidebarBtn('staff-chat', 'fa-headset', 'Live Chat CS', openChatCount > 0 ? openChatCount : null, 'bg-blue-600')}
                    ${buildSidebarBtn('staff-reviews', 'fa-comments', 'Daftar Ulasan', null, 'bg-blue-600')}
                </nav>
            </div>
            <div class="pt-3 border-t border-slate-200/70">
                <button onclick="logoutToGuest()" class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50 transition">
                    <i class="fa-solid fa-right-from-bracket w-4 text-center"></i>
                    <span>Keluar Workspace Staff</span>
                </button>
            </div>
        `;
    } else if (role === 'SuperAdmin') {
        container.innerHTML = `
            <div>
                <p class="px-3 text-[11px] font-bold uppercase tracking-wider text-purple-700 mb-2">Panel Super Admin (004)</p>
                <nav class="space-y-1">
                    ${buildSidebarBtn('sa-overview', 'fa-server', 'System Overview', null, 'bg-purple-700')}
                    ${buildSidebarBtn('sa-users', 'fa-users-gear', 'Manajemen Role & User', null, 'bg-purple-700')}
                    ${buildSidebarBtn('sa-config', 'fa-sliders', 'Maintenance & Konfigurasi', state.maintenanceMode ? 'ON' : null, 'bg-purple-700')}
                    ${buildSidebarBtn('sa-audit', 'fa-shield-virus', 'Audit Log & Privacy Purge', null, 'bg-purple-700')}
                </nav>
            </div>
            <div class="pt-3 border-t border-slate-200/70">
                <button onclick="logoutToGuest()" class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50 transition">
                    <i class="fa-solid fa-right-from-bracket w-4 text-center"></i>
                    <span>Keluar Super Admin</span>
                </button>
            </div>
        `;
    } else {
        container.innerHTML = `
            <div>
                <p class="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Menu Pelanggan</p>
                <nav class="space-y-1">
                    ${buildSidebarBtn('catalog', 'fa-store', 'Katalog Minuman', null, 'bg-amber-600')}
                    ${buildSidebarBtn('checkout', 'fa-bag-shopping', 'Ordering / Checkout', totalCartQty, 'bg-amber-600')}
                    ${buildSidebarBtn('history', 'fa-clock-rotate-left', 'History, QR & Refund', pendingCount > 0 ? pendingCount : null, 'bg-amber-600')}
                    ${buildSidebarBtn('reviews', 'fa-star-half-stroke', 'Ulasan Anonim', null, 'bg-amber-600')}
                    ${buildSidebarBtn('settings', 'fa-user-shield', 'Settings & Privasi', null, 'bg-amber-600')}
                </nav>
            </div>
            <div class="pt-3 border-t border-amber-900/10">
                <p class="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Autentikasi &amp; Bantuan</p>
                ${buildSidebarBtn('login', 'fa-key', role === 'LoggedIn_User' ? 'Ganti Akun / Login' : 'Login / Daftar 2FA', null, 'bg-espresso-900')}
                <button onclick="openLiveChat()" class="w-full mt-1 flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-emerald-700 hover:bg-emerald-50 transition">
                    <i class="fa-solid fa-headset w-4 text-center"></i>
                    <span>Live Chat CS / Bantuan</span>
                </button>
            </div>
        `;
    }
}

function toggleSidebar(forceState) {
    const sidebar = document.getElementById('left-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const isOpen = !sidebar.classList.contains('-translate-x-full');
    const nextState = typeof forceState === 'boolean' ? forceState : !isOpen;
    sidebar.classList.toggle('-translate-x-full', !nextState);
    backdrop.classList.toggle('hidden', !nextState);
}

function toggleProfileDropdown() {
    document.getElementById('profile-dropdown-menu').classList.toggle('hidden');
}

function closeProfileDropdown() {
    document.getElementById('profile-dropdown-menu').classList.add('hidden');
}

function dropdownNavigate(pageId) {
    closeProfileDropdown();
    navigateTo(pageId);
}

document.addEventListener('click', (e) => {
    const wrapper = document.getElementById('profile-dropdown-wrapper');
    if (wrapper && !wrapper.contains(e.target)) closeProfileDropdown();
});

function syncGlobalUI() {
    const user = state.user;
    const role = user.role;
    const isGuest = role === 'Guest_User';
    const isCustomer = role === 'Guest_User' || role === 'LoggedIn_User';
    const totalCartQty = state.cart.reduce((sum, item) => sum + item.qty, 0);

    document.getElementById('maintenance-banner').classList.toggle('hidden', !state.maintenanceMode);

    // Demo Mailbox Button
    const mailboxBtn = document.getElementById('demo-mailbox-nav-btn');
    if (state.demoEmailPreview) {
        mailboxBtn.classList.remove('hidden');
        mailboxBtn.classList.add('inline-flex');
    } else {
        mailboxBtn.classList.add('hidden');
        mailboxBtn.classList.remove('inline-flex');
    }

    // Live chat widget visible ONLY for customers (Guest & Logged-in)
    document.getElementById('livechat-widget').classList.toggle('hidden', !isCustomer);

    const navSearch = document.getElementById('navbar-search-container');
    const navCartBtn = document.getElementById('nav-cart-btn');
    if (isCustomer) {
        navSearch.classList.remove('hidden');
        navSearch.classList.add('md:flex');
        navCartBtn.classList.remove('hidden');
        document.getElementById('nav-cart-count').textContent = totalCartQty;
    } else {
        navSearch.classList.add('hidden');
        navSearch.classList.remove('md:flex');
        navCartBtn.classList.add('hidden');
    }

    const wsBadge = document.getElementById('navbar-workspace-badge');
    const navSub = document.getElementById('navbar-subtitle');
    const logoBox = document.getElementById('brand-logo-box');

    if (role === 'Admin') {
        logoBox.className = 'w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-blue-800 text-white flex items-center justify-center shadow-sm';
        wsBadge.className = 'hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200';
        wsBadge.innerHTML = '<i class="fa-solid fa-user-tie text-[9px]"></i> Staff Workspace';
        navSub.textContent = 'Operasional Pesanan, Kategori, Refund & Live Chat';
    } else if (role === 'SuperAdmin') {
        logoBox.className = 'w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-purple-900 text-white flex items-center justify-center shadow-sm';
        wsBadge.className = 'hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200';
        wsBadge.innerHTML = '<i class="fa-solid fa-server text-[9px]"></i> System Control';
        navSub.textContent = 'Front-End & Back-End Administration';
    } else {
        logoBox.className = 'w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-amber-700 text-white flex items-center justify-center shadow-sm';
        wsBadge.className = 'hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200';
        wsBadge.innerHTML = '<i class="fa-solid fa-shield-halved text-[9px]"></i> Privacy-First';
        navSub.textContent = 'Artisan Drinks • Zero-Tracking Order';
    }

    const navDp = document.getElementById('nav-dp-badge');
    if (role === 'LoggedIn_User') {
        navDp.classList.remove('hidden');
        navDp.classList.add('inline-flex');
        document.getElementById('nav-dp-value').textContent = `${user.dp} DP`;
    } else {
        navDp.classList.add('hidden');
        navDp.classList.remove('inline-flex');
    }

    document.getElementById('profile-bubble-name').textContent = user.name;
    const roleLabels = {
        'Guest_User': 'Guest (001)',
        'LoggedIn_User': 'Member (002)',
        'Admin': 'Staff Admin (003)',
        'SuperAdmin': 'Super Admin (004)'
    };
    document.getElementById('profile-bubble-role').textContent = roleLabels[role] || role;

    const avatarEl = document.getElementById('profile-avatar-icon');
    if (isGuest) avatarEl.innerHTML = '<i class="fa-solid fa-user-secret"></i>';
    else if (role === 'Admin') avatarEl.innerHTML = '<i class="fa-solid fa-user-tie"></i>';
    else if (role === 'SuperAdmin') avatarEl.innerHTML = '<i class="fa-solid fa-shield-halved"></i>';
    else avatarEl.textContent = user.name.charAt(0).toUpperCase();

    document.getElementById('dd-user-name').textContent = user.name;
    document.getElementById('dd-role-badge').textContent = `${user.roleCode} • ${role}`;
    document.getElementById('dd-user-sub').textContent = isGuest
        ? 'Sesi Anonim • Email/HP: NULL'
        : `${user.email || user.phone || 'Akun Terdaftar'}`;

    const ddDpRow = document.getElementById('dd-dp-row');
    if (isCustomer) {
        ddDpRow.classList.remove('hidden');
        document.getElementById('dd-dp-amount').textContent = role === 'LoggedIn_User'
            ? `${user.dp} DP (${formatRupiah(user.dp * state.systemConfig.dpValueRupiah)})`
            : '0 DP (Khusus Member)';
    } else {
        ddDpRow.classList.add('hidden');
    }

    const ddLinks = document.getElementById('dd-dynamic-links');
    if (role === 'Admin') {
        ddLinks.innerHTML = `
            <button onclick="dropdownNavigate('staff-analytics')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50 hover:text-blue-800 rounded-xl transition"><i class="fa-solid fa-chart-pie w-4 text-blue-600"></i> Dashboard Analitik</button>
            <button onclick="dropdownNavigate('staff-orders')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50 hover:text-blue-800 rounded-xl transition"><i class="fa-solid fa-clipboard-check w-4 text-blue-600"></i> Pesanan, QR &amp; Refund</button>
            <button onclick="dropdownNavigate('staff-products')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50 hover:text-blue-800 rounded-xl transition"><i class="fa-solid fa-mug-hot w-4 text-blue-600"></i> Kategori &amp; Katalog</button>
            <button onclick="dropdownNavigate('staff-chat')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50 hover:text-blue-800 rounded-xl transition"><i class="fa-solid fa-headset w-4 text-blue-600"></i> Live Chat Pelanggan</button>
            <div class="pt-1.5 mt-1 border-t border-slate-100">
                <button onclick="logoutToGuest()" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-xl transition"><i class="fa-solid fa-right-from-bracket w-4"></i> Logout ke Portal Pelanggan</button>
            </div>`;
    } else if (role === 'SuperAdmin') {
        ddLinks.innerHTML = `
            <button onclick="dropdownNavigate('sa-overview')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-purple-50 hover:text-purple-800 rounded-xl transition"><i class="fa-solid fa-server w-4 text-purple-600"></i> System Overview</button>
            <button onclick="dropdownNavigate('sa-users')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-purple-50 hover:text-purple-800 rounded-xl transition"><i class="fa-solid fa-users-gear w-4 text-purple-600"></i> Manajemen Role &amp; User</button>
            <button onclick="dropdownNavigate('sa-config')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-purple-50 hover:text-purple-800 rounded-xl transition"><i class="fa-solid fa-sliders w-4 text-purple-600"></i> Maintenance Mode</button>
            <button onclick="dropdownNavigate('sa-audit')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-purple-50 hover:text-purple-800 rounded-xl transition"><i class="fa-solid fa-shield-virus w-4 text-purple-600"></i> Audit Log &amp; Privacy</button>
            <div class="pt-1.5 mt-1 border-t border-slate-100">
                <button onclick="logoutToGuest()" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-xl transition"><i class="fa-solid fa-right-from-bracket w-4"></i> Logout ke Portal Pelanggan</button>
            </div>`;
    } else {
        ddLinks.innerHTML = `
            <button onclick="dropdownNavigate('checkout')" class="w-full flex items-center justify-between px-3 py-2 text-sm text-slate-700 hover:bg-amber-50 hover:text-amber-800 rounded-xl transition">
                <span class="flex items-center gap-2.5"><i class="fa-solid fa-cart-shopping w-4 text-amber-600"></i> Order (Keranjang)</span>
                <span class="text-xs font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">${totalCartQty}</span>
            </button>
            <button onclick="dropdownNavigate('history')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-amber-50 hover:text-amber-800 rounded-xl transition"><i class="fa-solid fa-receipt w-4 text-amber-600"></i> History, QR &amp; Refund</button>
            <button onclick="dropdownNavigate('reviews')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-amber-50 hover:text-amber-800 rounded-xl transition"><i class="fa-solid fa-star-half-stroke w-4 text-amber-600"></i> Review Order ID</button>
            <button onclick="dropdownNavigate('settings')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-slate-700 hover:bg-amber-50 hover:text-amber-800 rounded-xl transition"><i class="fa-solid fa-gear w-4 text-amber-600"></i> Settings &amp; Privasi</button>
            <div class="pt-1.5 mt-1 border-t border-slate-100 space-y-0.5">
                <button onclick="dropdownNavigate('login')" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 rounded-xl transition"><i class="fa-solid fa-right-to-bracket w-4"></i> Login / Daftar 2FA</button>
                <button onclick="logoutToGuest()" class="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-xl transition"><i class="fa-solid fa-user-secret w-4"></i> Reset / Logout ke Guest</button>
            </div>`;
    }

    const sfTitle = document.getElementById('sidebar-footer-title');
    const sfNote = document.getElementById('sidebar-privacy-note');
    if (role === 'Admin') {
        sfTitle.textContent = 'Staff Access (ROLE_ID: 003)';
        sfNote.innerHTML = 'Kelola pesanan, verifikasi QR pickup, kategori/katalog, refund, dan live chat pelanggan.';
    } else if (role === 'SuperAdmin') {
        sfTitle.textContent = 'Root Control (ROLE_ID: 004)';
        sfNote.innerHTML = 'Hak penuh arsitektur sistem, manajemen role &amp; audit kepatuhan UU PDP.';
    } else if (role === 'LoggedIn_User') {
        sfTitle.textContent = 'Member Terverifikasi (002)';
        sfNote.innerHTML = `Login sebagai <strong>${escapeHtml(user.name)}</strong>. Saldo: <strong>${user.dp} DP</strong>. Email terverifikasi 2FA.`;
    } else {
        sfTitle.textContent = 'Privacy-Focused Active';
        sfNote.innerHTML = `Anda berbelanja sebagai <strong>${escapeHtml(user.name)}</strong>. Tanpa email wajib, tanpa nomor HP tersimpan permanen.`;
    }

    const heroLabel = document.getElementById('hero-guest-label');
    if (heroLabel) heroLabel.textContent = user.name;
    const heroRolePill = document.getElementById('hero-role-pill');
    if (heroRolePill) {
        heroRolePill.textContent = role === 'LoggedIn_User'
            ? `Member Terverifikasi 2FA (${user.name} • ROLE_ID: 002)`
            : 'Otomatis Mode Tamu Anonim (ROLE_ID: 001)';
    }

    const lcGreet = document.getElementById('lc-user-greeting');
    if (lcGreet) lcGreet.textContent = `${user.name} (${role === 'LoggedIn_User' ? 'Member' : 'Guest'})`;

    renderRoleSidebar();
}

/* ----------------------------------------------------------------------------
   4. CUSTOMER: DYNAMIC CATALOG & CUSTOMIZATION
---------------------------------------------------------------------------- */
function handleGlobalSearch(val) {
    searchQuery = val.trim().toLowerCase();
    if (activePage !== 'catalog') navigateTo('catalog');
    else renderCatalog();
}

function setCategoryFilter(cat) {
    selectedCategory = cat;
    renderCatalog();
}

function renderCatalog() {
    const dynamicCats = ['Semua', ...state.categories.map(c => c.name)];
    if (!dynamicCats.includes(selectedCategory)) selectedCategory = 'Semua';

    const tabsEl = document.getElementById('category-tabs');
    tabsEl.innerHTML = dynamicCats.map(catName => {
        const active = selectedCategory === catName;
        const catObj = state.categories.find(c => c.name === catName);
        const iconHtml = catObj ? `<i class="fa-solid ${escapeHtml(catObj.icon || 'fa-tag')} mr-1.5"></i>` : '';
        return `<button onclick="setCategoryFilter('${escapeHtml(catName)}')" class="px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
            active
                ? 'bg-espresso-900 text-white shadow-xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-amber-50 hover:text-amber-800'
        }">${iconHtml}${escapeHtml(catName)}</button>`;
    }).join('');

    const recSection = document.getElementById('personalized-section');
    if (state.user.role === 'LoggedIn_User') {
        recSection.classList.remove('hidden');
        document.getElementById('rec-user-name').textContent = state.user.name;
        const recs = state.products.filter(p => p.isAvailable).slice(0, 3);
        document.getElementById('personalized-grid').innerHTML = recs.map(p => `
            <div class="bg-white p-3.5 rounded-xl border border-amber-200/70 flex items-center gap-3 shadow-2xs">
                <div class="w-14 h-14 shrink-0 flex items-center justify-center overflow-hidden rounded-xl">${getProductVisualHtml(p, 'w-14 h-14')}</div>
                <div class="min-w-0 flex-1">
                    <div class="font-bold text-xs text-espresso-900 truncate">${escapeHtml(p.name)}</div>
                    <div class="text-xs font-bold text-amber-700 mt-0.5">${formatRupiah(p.price)}</div>
                    <button onclick="openCustomModal(${p.id})" class="mt-1.5 text-[11px] font-bold text-espresso-900 bg-amber-100 hover:bg-amber-200 px-2.5 py-1 rounded-lg transition">+ Pesan Cepat</button>
                </div>
            </div>
        `).join('');
    } else {
        recSection.classList.add('hidden');
    }

    const filtered = state.products.filter(p => {
        const matchCat = selectedCategory === 'Semua' || p.category === selectedCategory;
        const matchSearch = !searchQuery ||
            p.name.toLowerCase().includes(searchQuery) ||
            p.description.toLowerCase().includes(searchQuery) ||
            p.category.toLowerCase().includes(searchQuery);
        return matchCat && matchSearch;
    });

    document.getElementById('product-count-label').textContent = filtered.length;
    const gridEl = document.getElementById('product-grid');

    if (filtered.length === 0) {
        gridEl.innerHTML = `
            <div class="col-span-full bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                <i class="fa-solid fa-mug-hot text-3xl text-slate-300"></i>
                <p class="font-bold text-slate-700">Item tidak ditemukan</p>
                <p class="text-xs text-slate-500">Coba kata kunci lain atau pilih kategori "Semua".</p>
            </div>`;
        return;
    }

    gridEl.innerHTML = filtered.map(p => `
        <div class="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs hover:shadow-md transition flex flex-col justify-between group ${!p.isAvailable ? 'opacity-75' : ''}">
            <div>
                <div class="relative h-44 bg-gradient-to-br from-cream-100 to-amber-100/60 flex items-center justify-center p-4 overflow-hidden">
                    ${getProductVisualHtml(p, 'w-28 h-28 group-hover:scale-105 transition-transform duration-200')}
                    <span class="absolute top-3 left-3 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/95 text-espresso-900 shadow-2xs">
                        ${escapeHtml(p.category)}
                    </span>
                    <div class="absolute top-3 right-3 flex items-center gap-1.5">
                        ${p.badge ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white shadow-xs">${escapeHtml(p.badge)}</span>` : ''}
                        <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/95 text-white flex items-center gap-1">
                            <i class="fa-solid fa-star text-[9px]"></i> ${p.rating}
                        </span>
                    </div>
                    ${!p.isAvailable ? `
                        <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center">
                            <span class="px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-bold uppercase tracking-wider">Stok Habis</span>
                        </div>` : ''}
                </div>
                <div class="p-4">
                    <h3 class="font-display font-bold text-base text-espresso-900 group-hover:text-amber-700 transition">${escapeHtml(p.name)}</h3>
                    <p class="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">${escapeHtml(p.description)}</p>
                </div>
            </div>
            <div class="px-4 pb-4 pt-2 flex items-center justify-between gap-2 border-t border-slate-50">
                <div>
                    <span class="text-[10px] text-slate-400 block">${p.allowDrinkCustomization !== false ? 'Mulai dari' : 'Harga satuan'}</span>
                    <span class="font-display font-extrabold text-base text-amber-700">${formatRupiah(p.price)}</span>
                </div>
                <button onclick="openCustomModal(${p.id})" ${!p.isAvailable ? 'disabled' : ''} class="px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                    p.isAvailable ? 'bg-espresso-900 hover:bg-amber-600 text-white shadow-2xs' : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }">
                    <i class="fa-solid ${p.allowDrinkCustomization !== false ? 'fa-sliders' : 'fa-cart-plus'}"></i>
                    <span>${p.isAvailable ? 'Pesan' : 'Habis'}</span>
                </button>
            </div>
        </div>
    `).join('');
}

function openCustomModal(productId) {
    const product = state.products.find(p => p.id === productId);
    if (!product || !product.isAvailable) return;

    currentCustomProduct = product;
    const allowCustom = product.allowDrinkCustomization !== false;
    customSelection = allowCustom
        ? { size: 'Medium', sugar: 'Normal Sugar', ice: 'Normal Ice', qty: 1 }
        : { size: 'Reguler', sugar: 'Standar', ice: 'Standar', qty: 1 };

    document.getElementById('cm-illustration').innerHTML = getProductVisualHtml(product, 'w-24 h-24');
    document.getElementById('cm-category-badge').textContent = product.category;
    document.getElementById('cm-title').textContent = product.name;
    document.getElementById('cm-desc').textContent = product.description;
    document.getElementById('cm-base-price').textContent = formatRupiah(product.price);
    document.getElementById('cm-qty').textContent = '1';
    document.getElementById('cm-drink-options').classList.toggle('hidden', !allowCustom);

    updateCustomModalUI();
    const modal = document.getElementById('custom-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeCustomModal() {
    const modal = document.getElementById('custom-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function selectCustomOption(type, value) {
    customSelection[type] = value;
    updateCustomModalUI();
}

function changeCustomQty(delta) {
    customSelection.qty = Math.max(1, customSelection.qty + delta);
    document.getElementById('cm-qty').textContent = customSelection.qty;
    updateCustomModalUI();
}

function updateCustomModalUI() {
    if (!currentCustomProduct) return;
    document.querySelectorAll('.cm-opt-size').forEach(btn => {
        const active = btn.getAttribute('data-opt-size') === customSelection.size;
        btn.className = `cm-opt-size py-2 px-3 rounded-xl border text-xs font-bold transition ${
            active ? 'border-amber-600 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
        }`;
    });
    document.querySelectorAll('.cm-opt-sugar').forEach(btn => {
        const active = btn.getAttribute('data-opt-sugar') === customSelection.sugar;
        btn.className = `cm-opt-sugar py-2 px-2 rounded-xl border text-xs font-semibold transition ${
            active ? 'border-amber-600 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
        }`;
    });
    document.querySelectorAll('.cm-opt-ice').forEach(btn => {
        const active = btn.getAttribute('data-opt-ice') === customSelection.ice;
        btn.className = `cm-opt-ice py-2 px-2 rounded-xl border text-xs font-semibold transition ${
            active ? 'border-amber-600 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
        }`;
    });

    const allowCustom = currentCustomProduct.allowDrinkCustomization !== false;
    const sizeExtra = (allowCustom && customSelection.size === 'Large') ? 3000 : 0;
    const total = (currentCustomProduct.price + sizeExtra) * customSelection.qty;
    document.getElementById('cm-total-price').textContent = formatRupiah(total);
}

function confirmAddToCart() {
    if (!currentCustomProduct) return;
    const allowCustom = currentCustomProduct.allowDrinkCustomization !== false;
    const sizeExtra = (allowCustom && customSelection.size === 'Large') ? 3000 : 0;
    const unitPrice = currentCustomProduct.price + sizeExtra;

    const existingIndex = state.cart.findIndex(item =>
        item.productId === currentCustomProduct.id &&
        item.size === customSelection.size &&
        item.sugar === customSelection.sugar &&
        item.ice === customSelection.ice
    );

    if (existingIndex > -1) {
        state.cart[existingIndex].qty += customSelection.qty;
    } else {
        state.cart.push({
            productId: currentCustomProduct.id,
            name: currentCustomProduct.name,
            imageUrl: currentCustomProduct.imageUrl || '',
            color: currentCustomProduct.color,
            accent: currentCustomProduct.accent,
            size: customSelection.size,
            sugar: customSelection.sugar,
            ice: customSelection.ice,
            qty: customSelection.qty,
            unitPrice
        });
    }

    saveCart();
    syncGlobalUI();
    closeCustomModal();
    showToast(`${currentCustomProduct.name} (${customSelection.size}) ditambahkan ke keranjang!`);
}

/* ----------------------------------------------------------------------------
   5. CHECKOUT (EMAIL/HP NON-ESSENTIAL FOR GUEST, ESSENTIAL FOR LOGGED-IN)
---------------------------------------------------------------------------- */
function renderCheckoutPage() {
    const container = document.getElementById('cart-items-container');
    const clearBtn = document.getElementById('clear-cart-btn');
    const user = state.user;
    const dpRate = state.systemConfig.dpValueRupiah;
    const isMember = user.role === 'LoggedIn_User';

    document.getElementById('co-name').value = user.name || 'Pelanggan 01';

    // Conditional requirement on Email / No. HP untuk Kirim Invoice
    const contactInput = document.getElementById('co-contact');
    const reqStar = document.getElementById('co-contact-req-star');
    const badge = document.getElementById('co-contact-badge');
    const hint = document.getElementById('co-contact-hint');

    if (isMember) {
        contactInput.required = true;
        contactInput.value = user.email || user.phone || '';
        contactInput.placeholder = 'Wajib untuk akun Member (contoh: nama@email.com)';
        reqStar.classList.remove('hidden');
        badge.textContent = 'Wajib (Member 002)';
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700';
        hint.textContent = 'Wajib diisi untuk akun Logged-in agar invoice & riwayat Discount Points tersinkronisasi.';
    } else {
        contactInput.required = false;
        contactInput.value = '';
        contactInput.placeholder = 'Opsional bagi Guest — kosongkan untuk privasi maksimal';
        reqStar.classList.add('hidden');
        badge.textContent = 'Opsional / Non-Essential (Guest)';
        badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
        hint.textContent = 'Non-essential untuk Guest: boleh dikosongkan. Anda tetap bisa melacak pesanan & QR Pickup lewat Transaction History.';
    }

    if (state.cart.length === 0) {
        clearBtn.classList.add('hidden');
        container.innerHTML = `
            <div class="text-center py-8 space-y-3">
                <div class="w-14 h-14 rounded-2xl bg-cream-100 text-amber-600 flex items-center justify-center mx-auto text-2xl"><i class="fa-solid fa-mug-hot"></i></div>
                <p class="font-bold text-slate-700 text-sm">Keranjang belanja masih kosong</p>
                <button type="button" onclick="navigateTo('catalog')" class="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition">Pilih Menu di Katalog</button>
            </div>`;
    } else {
        clearBtn.classList.remove('hidden');
        container.innerHTML = state.cart.map((item, idx) => `
            <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-cream-50/70 border border-amber-900/10">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="w-12 h-12 shrink-0 overflow-hidden rounded-xl flex items-center justify-center">${getProductVisualHtml(item, 'w-12 h-12')}</div>
                    <div class="min-w-0">
                        <h4 class="font-bold text-sm text-espresso-900 truncate">${escapeHtml(item.name)}</h4>
                        <div class="flex flex-wrap gap-1 mt-1">
                            <span class="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">${escapeHtml(item.size)}</span>
                            <span class="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">${escapeHtml(item.sugar)}</span>
                            <span class="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">${escapeHtml(item.ice)}</span>
                        </div>
                        <div class="text-xs font-bold text-amber-700 mt-1">${formatRupiah(item.unitPrice * item.qty)}</div>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" onclick="updateCartItemQty(${idx}, -1)" class="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 font-bold text-xs">-</button>
                    <span class="w-6 text-center text-xs font-bold">${item.qty}</span>
                    <button type="button" onclick="updateCartItemQty(${idx}, 1)" class="w-7 h-7 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 font-bold text-xs">+</button>
                    <button type="button" onclick="removeCartItem(${idx})" title="Hapus item" class="w-7 h-7 rounded-lg text-rose-500 hover:bg-rose-50 ml-1 text-xs"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
        `).join('');
    }

    const dpBalanceEl = document.getElementById('co-dp-balance');
    const guestMsg = document.getElementById('co-dp-guest-msg');
    const memberCtrl = document.getElementById('co-dp-member-controls');
    const useDpCheckbox = document.getElementById('co-use-dp');

    dpBalanceEl.textContent = `${user.dp} DP`;
    if (isMember) {
        guestMsg.classList.add('hidden');
        memberCtrl.classList.remove('hidden');
        const canRedeem = user.dp >= 100;
        useDpCheckbox.disabled = !canRedeem;
        if (!canRedeem) useDpCheckbox.checked = false;
        const redeemablePoints = canRedeem ? Math.floor(user.dp / 100) * 100 : 100;
        document.getElementById('co-dp-redeem-label').textContent = `Gunakan ${redeemablePoints} DP (Potongan ${formatRupiah(redeemablePoints * dpRate)})`;
        document.getElementById('co-dp-min-note').textContent = canRedeem
            ? `Poin mencukupi! Rasio aktif: 1 DP = ${formatRupiah(dpRate)}.`
            : `Saldo Anda ${user.dp} DP. Minimal penukaran adalah 100 DP.`;
    } else {
        guestMsg.classList.remove('hidden');
        memberCtrl.classList.add('hidden');
        useDpCheckbox.checked = false;
    }

    renderCheckoutSummary();
}

function updateCartItemQty(index, delta) {
    state.cart[index].qty += delta;
    if (state.cart[index].qty <= 0) state.cart.splice(index, 1);
    saveCart();
    syncGlobalUI();
    renderCheckoutPage();
}

function removeCartItem(index) {
    state.cart.splice(index, 1);
    saveCart();
    syncGlobalUI();
    renderCheckoutPage();
}

function clearCart() {
    state.cart = [];
    saveCart();
    syncGlobalUI();
    renderCheckoutPage();
    showToast('Keranjang belanja dikosongkan.', 'warning');
}

function toggleDeliveryAddress() {
    const fulfillment = document.querySelector('input[name="fulfillment"]:checked').value;
    const isDelivery = fulfillment === 'Delivery Kurir';
    document.getElementById('delivery-address-box').classList.toggle('hidden', !isDelivery);
    document.getElementById('co-address').required = isDelivery;
    renderCheckoutSummary();
}

function resetToGenericName() {
    document.getElementById('co-name').value = 'Pelanggan 01';
    showToast('Nama disetel ke anonim: Pelanggan 01');
}

function renderCheckoutSummary() {
    const subtotal = state.cart.reduce((sum, item) => sum + (item.unitPrice * item.qty), 0);
    const fulfillment = document.querySelector('input[name="fulfillment"]:checked')?.value || 'Pickup di Gerai';
    const deliveryFee = (fulfillment === 'Delivery Kurir' && subtotal > 0) ? 5000 : 0;
    const dpRate = state.systemConfig.dpValueRupiah;

    const useDp = document.getElementById('co-use-dp')?.checked && state.user.role === 'LoggedIn_User';
    const pointsUsed = useDp ? Math.floor(state.user.dp / 100) * 100 : 0;
    const discountAmount = Math.min(subtotal, pointsUsed * dpRate);
    const finalTotal = Math.max(0, subtotal + deliveryFee - discountAmount);

    document.getElementById('co-subtotal').textContent = formatRupiah(subtotal);

    const delivRow = document.getElementById('co-delivery-fee-row');
    delivRow.classList.toggle('hidden', deliveryFee === 0);
    delivRow.classList.toggle('flex', deliveryFee > 0);

    const discRow = document.getElementById('co-discount-row');
    discRow.classList.toggle('hidden', discountAmount === 0);
    discRow.classList.toggle('flex', discountAmount > 0);
    document.getElementById('co-discount').textContent = `- ${formatRupiah(discountAmount)}`;

    document.getElementById('co-final-total').textContent = formatRupiah(finalTotal);

    const earnedPreview = document.getElementById('co-earned-preview');
    if (state.user.role === 'LoggedIn_User' && finalTotal > 0) {
        const earned = Math.max(1, Math.floor(finalTotal / 5000));
        document.getElementById('co-points-earned').textContent = earned;
        earnedPreview.classList.remove('hidden');
    } else {
        earnedPreview.classList.add('hidden');
    }
}

async function submitOrder(e) {
    e.preventDefault();
    if (state.cart.length === 0) {
        showToast('Keranjang masih kosong! Pilih menu terlebih dahulu.', 'warning');
        return;
    }

    const fulfillment = document.querySelector('input[name="fulfillment"]:checked').value;
    const address = document.getElementById('co-address').value.trim();
    const customerName = document.getElementById('co-name').value.trim() || 'Pelanggan 01';
    const customerContact = document.getElementById('co-contact').value.trim();
    const paymentMethod = document.getElementById('co-payment').value;
    const useDp = document.getElementById('co-use-dp')?.checked && state.user.role === 'LoggedIn_User';

    if (state.user.role === 'LoggedIn_User' && !customerContact) {
        showToast('Email / No. HP untuk kirim invoice WAJIB diisi untuk akun Member!', 'error');
        document.getElementById('co-contact').focus();
        return;
    }

    try {
        const res = await apiFetch('/api/orders', {
            method: 'POST',
            body: JSON.stringify({
                items: state.cart,
                fulfillment,
                address,
                customerName,
                customerContact,
                paymentMethod,
                useDp
            })
        });

        state.cart = [];
        saveCart();
        if (typeof res.remainingDp === 'number' && state.user.role === 'LoggedIn_User') {
            state.user.dp = res.remainingDp;
        }
        await refreshOrdersAndRefunds();
        syncGlobalUI();

        showToast(`Pesanan ${res.order.invoice} dibuat! Kode Pickup QR/Barcode: ${res.order.pickupCode}`);
        await navigateTo('history');
        openTransferModal(res.order.invoice);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* ----------------------------------------------------------------------------
   6. TRANSACTION HISTORY, QR/BARCODE ALTERNATIVE ORDER ID & REFUND
---------------------------------------------------------------------------- */
function getStatusBadgeHtml(status) {
    const map = {
        pending: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800"><i class="fa-solid fa-hourglass-half mr-1"></i>Pending Bayar</span>',
        processing: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800"><i class="fa-solid fa-blender mr-1"></i>Diproses</span>',
        completed: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800"><i class="fa-solid fa-circle-check mr-1"></i>Selesai</span>',
        cancelled: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800"><i class="fa-solid fa-ban mr-1"></i>Dibatalkan (Timeout)</span>',
        refund_requested: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800"><i class="fa-solid fa-rotate-left mr-1"></i>Menunggu Refund</span>',
        refunded: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-purple-100 text-purple-800"><i class="fa-solid fa-money-bill-transfer mr-1"></i>Dana Direfund</span>',
        refund_rejected: '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700"><i class="fa-solid fa-circle-xmark mr-1"></i>Refund Ditolak</span>'
    };
    return map[status] || escapeHtml(status);
}

function setHistoryFilter(status) {
    historyStatusFilter = status;
    renderOrdersHistory();
}

function renderOrdersHistory() {
    const filters = [
        { key: 'all', label: 'Semua Pesanan' },
        { key: 'pending', label: 'Pending Bayar' },
        { key: 'processing', label: 'Diproses' },
        { key: 'completed', label: 'Selesai' },
        { key: 'refund_requested', label: 'Proses Refund' },
        { key: 'refunded', label: 'Direfund' },
        { key: 'cancelled', label: 'Dibatalkan' }
    ];
    document.getElementById('history-filter-tabs').innerHTML = filters.map(f => `
        <button onclick="setHistoryFilter('${f.key}')" class="px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
            historyStatusFilter === f.key
                ? 'bg-espresso-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-amber-50'
        }">${f.label}</button>
    `).join('');

    const visibleOrders = state.orders.filter(o =>
        historyStatusFilter === 'all' || o.status === historyStatusFilter
    );

    const listEl = document.getElementById('orders-history-list');
    if (visibleOrders.length === 0) {
        listEl.innerHTML = `
            <div class="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                <p class="font-bold text-slate-700">Tidak ada pesanan pada filter ini</p>
                <p class="text-xs text-slate-500">Mulai pesan item favoritmu dari halaman katalog.</p>
            </div>`;
        return;
    }

    listEl.innerHTML = visibleOrders.map(order => {
        const dateStr = new Date(order.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
        const itemsSummary = order.items.map(i => `${i.qty}x ${i.name} (${i.size})`).join(', ');
        const canRefund = ['processing', 'completed', 'refund_rejected'].includes(order.status);
        const refundInfo = state.refunds.find(r => r.orderInvoice === order.invoice);

        return `
        <div class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div class="space-y-1.5 min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono font-extrabold text-sm text-espresso-900">${escapeHtml(order.invoice)}</span>
                    <span class="font-mono text-[11px] px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-bold" title="Alternative Order ID untuk QR/Barcode Pickup">
                        <i class="fa-solid fa-qrcode mr-1"></i>${escapeHtml(order.pickupCode || order.invoice)}
                    </span>
                    ${getStatusBadgeHtml(order.status)}
                    <span class="text-xs text-slate-400">&bull; ${dateStr}</span>
                </div>
                <p class="text-xs text-slate-600 font-medium">Pemesan: <strong>${escapeHtml(order.customerName)}</strong> (${escapeHtml(order.fulfillment)})</p>
                <p class="text-xs text-slate-500 truncate">${escapeHtml(itemsSummary)}</p>
                <div class="text-sm font-extrabold text-amber-700 pt-0.5">${formatRupiah(order.finalAmount)} <span class="text-[11px] font-normal text-slate-400">via ${escapeHtml(order.paymentMethod)}</span></div>
                ${refundInfo ? `
                    <div class="mt-1 p-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
                        <strong>Info Refund (${escapeHtml(refundInfo.status.toUpperCase())}):</strong> ${escapeHtml(refundInfo.reasonCategory)}
                        ${refundInfo.adminNote ? ` &bull; Catatan Staff: <em>${escapeHtml(refundInfo.adminNote)}</em>` : ''}
                    </div>` : ''}
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
                ${order.status === 'completed' ? `
                    <button onclick="goToReviewOrder('${escapeHtml(order.invoice)}')" class="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition">
                        <i class="fa-solid fa-star mr-1"></i> Ulas Anonim
                    </button>` : ''}
                ${canRefund ? `
                    <button onclick="openRefundModal('${escapeHtml(order.invoice)}')" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition">
                        <i class="fa-solid fa-rotate-left mr-1"></i> Ajukan Refund
                    </button>` : ''}
                <button onclick="openTransferModal('${escapeHtml(order.invoice)}')" class="px-4 py-2 rounded-xl bg-espresso-900 hover:bg-amber-600 text-white text-xs font-bold transition">
                    <i class="fa-solid fa-qrcode mr-1"></i> Detail, QR &amp; Barcode
                </button>
            </div>
        </div>`;
    }).join('');
}

async function openTransferModal(invoiceId) {
    const order = state.orders.find(o => o.invoice === invoiceId);
    if (!order) return;
    activeTransferInvoice = invoiceId;

    document.getElementById('tm-invoice').textContent = order.invoice;
    renderTransferModalBody(order);

    const modal = document.getElementById('transfer-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');

    // Fetch real scannable QR code SVG from backend
    try {
        const qrData = await apiFetch(`/api/orders/${encodeURIComponent(order.invoice)}/qr`);
        const qrContainer = document.getElementById('tm-pickup-qr-svg');
        if (qrContainer) qrContainer.innerHTML = qrData.svg;
    } catch { /* ignore */ }

    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        const currentOrder = state.orders.find(o => o.invoice === activeTransferInvoice);
        if (!currentOrder) return;
        const timerEl = document.getElementById('tm-countdown');
        if (!timerEl) return;

        if (currentOrder.status !== 'pending' || currentOrder.paymentProof) {
            timerEl.textContent = currentOrder.status === 'cancelled' ? '00:00:00 (Kadaluarsa)' : 'Terkonfirmasi';
            return;
        }

        const diff = currentOrder.deadline - Date.now();
        if (diff <= 0) {
            timerEl.textContent = '00:00:00 (Kadaluarsa)';
            refreshOrdersAndRefunds().then(() => {
                renderOrdersHistory();
                const refreshed = state.orders.find(o => o.invoice === activeTransferInvoice);
                if (refreshed) renderTransferModalBody(refreshed);
            });
        } else {
            const hrs = String(Math.floor(diff / 3600000)).padStart(2, '0');
            const mins = String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0');
            const secs = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
            timerEl.textContent = `${hrs}:${mins}:${secs}`;
        }
    }, 1000);
}

function closeTransferModal() {
    if (timerInterval) clearInterval(timerInterval);
    activeTransferInvoice = null;
    const modal = document.getElementById('transfer-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function renderTransferModalBody(order) {
    const body = document.getElementById('tm-body');
    const isPending = order.status === 'pending';
    const pickupCode = order.pickupCode || order.invoice;
    const barcodeSvg = window.PrivBrewBarcode ? window.PrivBrewBarcode.renderBarcodeSvg(pickupCode) : '';

    body.innerHTML = `
        <div class="p-3.5 rounded-2xl bg-cream-100 border border-amber-200 flex items-center justify-between">
            <div>
                <span class="text-[11px] text-slate-500 block">Status Pesanan</span>
                <div class="mt-0.5">${getStatusBadgeHtml(order.status)}</div>
            </div>
            <div class="text-right">
                <span class="text-[11px] text-slate-500 block">Batas Waktu Bayar (${state.systemConfig.paymentTimeoutMinutes} Menit)</span>
                <span id="tm-countdown" class="font-mono font-extrabold text-sm text-rose-600">
                    ${isPending && !order.paymentProof ? 'Menghitung...' : (order.status === 'cancelled' ? '00:00:00 (Batal Otomatis)' : 'Sudah Dibayar')}
                </span>
            </div>
        </div>

        <!-- QR / BARCODE ALTERNATIVE ORDER ID (FOR IN-PERSON PICKUP AT STORE) -->
        <div id="printable-pickup-area" class="p-4 rounded-2xl border-2 border-dashed border-espresso-900/20 bg-cream-50/70 space-y-3">
            <div class="flex items-center justify-between">
                <div>
                    <span class="text-[10px] font-bold uppercase tracking-wider text-amber-800">Alternative Order ID (In-Person Store Pickup)</span>
                    <div class="font-mono font-extrabold text-sm text-espresso-900">${escapeHtml(order.invoice)} &bull; ${escapeHtml(pickupCode)}</div>
                </div>
                <button type="button" onclick="window.print()" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-700">
                    <i class="fa-solid fa-print mr-1"></i> Cetak
                </button>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div class="bg-white rounded-xl p-2.5 border border-slate-200 text-center">
                    <div id="tm-pickup-qr-svg" class="flex items-center justify-center min-h-[140px]">
                        <span class="text-xs text-slate-400">Memuat QR...</span>
                    </div>
                    <span class="text-[10px] text-slate-500 font-semibold">Scan QR di Kasir Gerai</span>
                </div>
                <div class="bg-white rounded-xl p-2.5 border border-slate-200 text-center space-y-1.5">
                    ${barcodeSvg}
                    <span class="block text-[10px] text-slate-500 font-semibold">Barcode Alternatif Pickup</span>
                </div>
            </div>
        </div>

        <div class="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-100">
            <div>
                <span class="text-slate-400 block">Nama Pelanggan</span>
                <span class="font-bold text-slate-800">${escapeHtml(order.customerName)}</span>
            </div>
            <div>
                <span class="text-slate-400 block">Kontak Invoice</span>
                <span class="font-bold text-slate-800">${escapeHtml(order.customerContact || 'NULL (Guest Anonim)')}</span>
            </div>
            <div class="col-span-2 pt-1 border-t border-slate-200/70">
                <span class="text-slate-400 block">Tujuan Pembayaran (Merchant)</span>
                <span class="font-bold text-espresso-900">${escapeHtml(order.receiverAccount)}</span>
            </div>
        </div>

        <div class="space-y-1.5">
            <span class="text-xs font-bold text-slate-700">Rincian Produk &amp; Biaya</span>
            <div class="border border-slate-100 rounded-xl p-3 space-y-1.5 text-xs">
                ${order.items.map(i => `
                    <div class="flex justify-between">
                        <span>${i.qty}x ${escapeHtml(i.name)} (${escapeHtml(i.size)}, ${escapeHtml(i.sugar)}, ${escapeHtml(i.ice)})</span>
                        <span class="font-semibold">${formatRupiah(i.unitPrice * i.qty)}</span>
                    </div>
                `).join('')}
                ${order.discountAmount > 0 ? `
                    <div class="flex justify-between text-emerald-600">
                        <span>Diskon (${order.pointsUsed} DP)</span>
                        <span>- ${formatRupiah(order.discountAmount)}</span>
                    </div>` : ''}
                <div class="flex justify-between font-extrabold text-sm text-espresso-900 pt-1.5 border-t border-slate-100">
                    <span>Total Transfer</span>
                    <span class="text-amber-700">${formatRupiah(order.finalAmount)}</span>
                </div>
            </div>
        </div>

        ${isPending && (state.user.role === 'Guest_User' || state.user.role === 'LoggedIn_User') ? `
        <div class="space-y-3 pt-2 border-t border-slate-100">
            <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">No. Rekening / Nama Pengirim</label>
                <input type="text" id="tm-sender-input" value="${escapeHtml(order.senderAccount || '')}" placeholder="Contoh: BCA 12345678 a.n. Pelanggan" class="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl">
            </div>
            <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Unggah Bukti Transfer (JPG/PNG)</label>
                <input type="file" id="tm-proof-file" accept="image/*" onchange="handleProofUpload('${escapeHtml(order.invoice)}', this)" class="w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-amber-50 file:text-amber-800 hover:file:bg-amber-100">
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1">
                <button type="button" onclick="simulateAutoPayment('${escapeHtml(order.invoice)}')" class="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">
                    <i class="fa-solid fa-bolt mr-1"></i> Simulasi Bayar Sukses
                </button>
                <button type="button" onclick="simulateOrderTimeout('${escapeHtml(order.invoice)}')" class="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition">
                    <i class="fa-solid fa-clock mr-1"></i> Simulasi Timeout
                </button>
            </div>
        </div>` : ''}

        ${order.paymentProof ? `
        <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            <p class="font-bold"><i class="fa-solid fa-receipt mr-1"></i> Bukti Pembayaran Terlampir (${escapeHtml(order.paymentProof)})</p>
            <p class="text-[11px] mt-0.5">Pengirim: ${escapeHtml(order.senderAccount || 'Terverifikasi Otomatis')}</p>
        </div>` : ''}

        ${order.deliveryProof ? `
        <div class="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
            <p class="font-bold"><i class="fa-solid fa-box-open mr-1"></i> Bukti Barang Sampai &amp; Diterima</p>
            <p class="text-[11px] mt-0.5">${escapeHtml(order.deliveryProof)}</p>
        </div>` : ''}
    `;
}

async function handleProofUpload(invoiceId, input) {
    if (!input.files || !input.files[0]) return;
    const senderAccount = document.getElementById('tm-sender-input')?.value.trim() || 'Transfer Pelanggan';
    try {
        const res = await apiFetch(`/api/orders/${encodeURIComponent(invoiceId)}/pay`, {
            method: 'POST',
            body: JSON.stringify({ senderAccount, paymentProof: input.files[0].name, mode: 'upload' })
        });
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        renderOrdersHistory();
        openTransferModal(res.order.invoice);
        showToast('Bukti transfer berhasil diunggah! Pesanan sedang diproses.');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function simulateAutoPayment(invoiceId) {
    const senderAccount = document.getElementById('tm-sender-input')?.value.trim() || 'QRIS Auto-Callback';
    try {
        const res = await apiFetch(`/api/orders/${encodeURIComponent(invoiceId)}/pay`, {
            method: 'POST',
            body: JSON.stringify({ senderAccount, paymentProof: 'qris_auto_verified.png', mode: 'auto' })
        });
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        renderOrdersHistory();
        openTransferModal(res.order.invoice);
        showToast('Pembayaran terverifikasi otomatis! Pesanan masuk dapur.');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function simulateOrderTimeout(invoiceId) {
    try {
        await apiFetch(`/api/orders/${encodeURIComponent(invoiceId)}/timeout`, { method: 'POST' });
        await refreshSessionAndCatalog();
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        renderOrdersHistory();
        const refreshed = state.orders.find(o => o.invoice === invoiceId);
        if (refreshed) renderTransferModalBody(refreshed);
        showToast(`Simulasi Timeout: Pesanan ${invoiceId} otomatis dibatalkan.`, 'error');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// REFUND MODAL LOGIC
function openRefundModal(invoiceId) {
    const order = state.orders.find(o => o.invoice === invoiceId);
    if (!order) return;
    document.getElementById('rf-invoice').value = order.invoice;
    document.getElementById('rf-invoice-title').textContent = order.invoice;
    document.getElementById('rf-amount-label').textContent = formatRupiah(order.finalAmount);
    document.getElementById('rf-reason-detail').value = '';
    document.getElementById('rf-account').value = '';

    const dpOpt = document.getElementById('rf-opt-dp');
    dpOpt.disabled = state.user.role !== 'LoggedIn_User';
    document.getElementById('rf-method').value = 'Transfer Bank / E-Wallet';
    toggleRefundAccountBox();

    const modal = document.getElementById('refund-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeRefundModal() {
    const modal = document.getElementById('refund-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function toggleRefundAccountBox() {
    const method = document.getElementById('rf-method').value;
    const isDp = method === 'Konversi ke Discount Points (DP)';
    document.getElementById('rf-account-box').classList.toggle('hidden', isDp);
    document.getElementById('rf-account').required = !isDp;
}

async function submitRefundForm(e) {
    e.preventDefault();
    const orderInvoice = document.getElementById('rf-invoice').value;
    const reasonCategory = document.getElementById('rf-reason-cat').value;
    const reasonDetail = document.getElementById('rf-reason-detail').value.trim();
    const refundMethod = document.getElementById('rf-method').value;
    const refundAccount = document.getElementById('rf-account').value.trim();

    try {
        await apiFetch('/api/refunds', {
            method: 'POST',
            body: JSON.stringify({ orderInvoice, reasonCategory, reasonDetail, refundMethod, refundAccount })
        });
        closeRefundModal();
        await refreshOrdersAndRefunds();
        renderOrdersHistory();
        showToast(`Pengajuan refund untuk ${orderInvoice} terkirim ke Admin/Staff!`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* ----------------------------------------------------------------------------
   7. ANONYMOUS REVIEWS & SETTINGS
---------------------------------------------------------------------------- */
function goToReviewOrder(invoiceId) {
    navigateTo('reviews').then(() => {
        const input = document.getElementById('rev-invoice-input');
        input.value = invoiceId;
        validateReviewInvoice(invoiceId);
    });
}

function validateReviewInvoice(val) {
    const code = val.trim().toUpperCase();
    const hint = document.getElementById('rev-invoice-hint');
    const select = document.getElementById('rev-product-select');
    const order = state.orders.find(o => o.invoice.toUpperCase() === code);

    if (!order) {
        hint.innerHTML = '<span class="text-slate-500">Masukkan Order ID dari pesanan yang sudah berstatus <strong>Completed</strong>.</span>';
        select.innerHTML = '<option value="">-- Order ID belum ditemukan --</option>';
        return;
    }
    if (order.status !== 'completed') {
        hint.innerHTML = `<span class="text-amber-700 font-semibold">Status pesanan masih "${escapeHtml(order.status)}". Ulasan hanya terbuka setelah status Selesai.</span>`;
        select.innerHTML = '<option value="">-- Pesanan belum selesai --</option>';
        return;
    }
    hint.innerHTML = '<span class="text-emerald-700 font-bold"><i class="fa-solid fa-circle-check"></i> Order ID Valid! Silakan pilih produk.</span>';
    select.innerHTML = order.items.map(item =>
        `<option value="${item.productId}">${escapeHtml(item.name)} (${escapeHtml(item.size)})</option>`
    ).join('');
    updateReviewMaskPreview();
}

function setReviewRating(stars) {
    document.getElementById('rev-rating-value').value = stars;
    document.querySelectorAll('.star-btn').forEach(btn => {
        const s = Number(btn.getAttribute('data-star'));
        btn.classList.toggle('text-amber-400', s <= stars);
        btn.classList.toggle('text-slate-200', s > stars);
    });
}

function updateReviewMaskPreview() {
    const mode = document.getElementById('rev-mask-mode').value;
    document.getElementById('rev-mask-preview').textContent = mode === 'anonim' ? 'Anonim' : maskCustomerName(state.user.name);
}

async function submitAnonymousReview(e) {
    e.preventDefault();
    const invoice = document.getElementById('rev-invoice-input').value.trim().toUpperCase();
    const productId = Number(document.getElementById('rev-product-select').value);
    const rating = Number(document.getElementById('rev-rating-value').value);
    const text = document.getElementById('rev-text').value.trim();
    const maskMode = document.getElementById('rev-mask-mode').value;

    try {
        const res = await apiFetch('/api/reviews', {
            method: 'POST',
            body: JSON.stringify({ invoice, productId, rating, text, maskMode })
        });
        document.getElementById('rev-text').value = '';
        state.reviews.unshift(res.review);
        renderReviewsPage();
        showToast(`Ulasan berhasil dikirim sebagai "${res.review.displayName}"!`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function renderReviewsPage() {
    updateReviewMaskPreview();
    const listEl = document.getElementById('public-reviews-list');
    listEl.innerHTML = state.reviews.map(r => `
        <div class="p-4 rounded-xl bg-cream-50/70 border border-amber-900/10 space-y-1.5">
            <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                    <span class="w-7 h-7 rounded-full bg-espresso-900 text-amber-300 text-xs font-bold flex items-center justify-center"><i class="fa-solid fa-user-shield"></i></span>
                    <div>
                        <span class="font-bold text-xs text-espresso-900">${escapeHtml(r.displayName)}</span>
                        <span class="text-[10px] font-mono text-slate-400 ml-1.5">&bull; ${escapeHtml(r.invoice)}</span>
                    </div>
                </div>
                <div class="text-amber-400 text-xs">${'<i class="fa-solid fa-star"></i>'.repeat(r.rating)}</div>
            </div>
            <div class="text-[11px] font-bold text-amber-800">${escapeHtml(r.productName)}</div>
            <p class="text-xs text-slate-600 leading-relaxed">"${escapeHtml(r.text)}"</p>
            <div class="text-[10px] text-slate-400">${escapeHtml(r.createdAt)}</div>
        </div>
    `).join('');
}

function renderSettingsPage() {
    const u = state.user;
    document.getElementById('set-user-id').textContent = `#${u.id}`;
    document.getElementById('set-role-name').textContent = `${u.roleCode} • ${u.role}`;
    document.getElementById('set-user-name').textContent = u.name;
    document.getElementById('set-user-contact').textContent = u.role === 'Guest_User'
        ? 'NULL (Terlindungi)'
        : `${u.email || u.phone || '-'} (2FA Verified)`;
    document.getElementById('set-privacy-agreed').textContent = u.isPrivacyAgreed ? 'true (Explicit Consent)' : 'false (Anonim)';
    document.getElementById('set-user-dp').textContent = `${u.dp} DP`;
    document.getElementById('set-edit-name').value = u.name;
    document.getElementById('set-upgrade-btn').classList.toggle('hidden', u.role === 'LoggedIn_User');
}

async function updateSessionDisplayName() {
    const newName = document.getElementById('set-edit-name').value.trim();
    if (!newName) return;
    try {
        const res = await apiFetch('/api/auth/guest/name', {
            method: 'POST',
            body: JSON.stringify({ name: newName })
        });
        state.user = res.user;
        syncGlobalUI();
        renderSettingsPage();
        showToast('Nama tampilan sesi diperbarui.');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function wipeLocalGuestData() {
    try {
        await apiFetch('/api/auth/guest/wipe', { method: 'POST' });
        state.cart = [];
        saveCart();
        await refreshSessionAndCatalog();
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        navigateTo('catalog');
        showToast('Jejak sesi lokal dibersihkan. Anda kembali sebagai Pelanggan 01.');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* ----------------------------------------------------------------------------
   8. AUTHENTICATION, SERVER CAPTCHA & 2-STEP EMAIL VERIFICATION
---------------------------------------------------------------------------- */
async function loadCaptcha(target = 'login') {
    try {
        const data = await apiFetch('/api/auth/captcha');
        captchaChallengeIds[target] = data.challengeId;
        const box = document.getElementById(`${target}-captcha-box`);
        if (box) box.innerHTML = data.svg;
        const errEl = document.getElementById('login-captcha-error');
        if (target === 'login' && errEl) errEl.classList.add('hidden');
    } catch (err) {
        showToast('Gagal memuat CAPTCHA server.', 'error');
    }
}

function switchAuthTab(tab) {
    const loginForm = document.getElementById('auth-login-form');
    const regWrap = document.getElementById('auth-register-wrapper');
    const loginBtn = document.getElementById('tab-login-btn');
    const regBtn = document.getElementById('tab-register-btn');

    if (tab === 'login') {
        loginForm.classList.remove('hidden');
        regWrap.classList.add('hidden');
        loginBtn.className = 'py-3.5 text-sm font-bold text-amber-700 border-b-2 border-amber-600 bg-amber-50/30 transition';
        regBtn.className = 'py-3.5 text-sm font-bold text-slate-500 hover:text-slate-800 transition';
        loadCaptcha('login');
    } else {
        loginForm.classList.add('hidden');
        regWrap.classList.remove('hidden');
        regBtn.className = 'py-3.5 text-sm font-bold text-amber-700 border-b-2 border-amber-600 bg-amber-50/30 transition';
        loginBtn.className = 'py-3.5 text-sm font-bold text-slate-500 hover:text-slate-800 transition';
        loadCaptcha('register');
    }
}

function fillDemoCredentials(roleKey) {
    switchAuthTab('login');
    const creds = {
        member: { email: 'syarifudin@privbrew.id', pass: 'member123' },
        staff: { email: 'staff@privbrew.id', pass: 'staff123' },
        superadmin: { email: 'root@privbrew.id', pass: 'admin123' }
    };
    const target = creds[roleKey];
    if (!target) return;
    document.getElementById('login-identifier').value = target.email;
    document.getElementById('login-password').value = target.pass;
    const capInput = document.getElementById('login-captcha-input');
    capInput.value = '';
    capInput.focus();
    showToast('Kredensial demo diisi! Sekarang ketik 6 karakter CAPTCHA untuk masuk.');
}

async function handleManualLogin(e) {
    e.preventDefault();
    const identifier = document.getElementById('login-identifier').value.trim();
    const password = document.getElementById('login-password').value;
    const captchaCode = document.getElementById('login-captcha-input').value.trim();

    try {
        const res = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
                identifier,
                password,
                captchaChallengeId: captchaChallengeIds.login,
                captchaCode
            })
        });
        state.user = res.user;
        document.getElementById('login-captcha-input').value = '';
        await refreshSessionAndCatalog();
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        showToast(`Selamat datang, ${state.user.name} (${state.user.role})!`);
        navigateTo(getDefaultHomeForRole(state.user.role));
    } catch (err) {
        loadCaptcha('login');
        document.getElementById('login-captcha-input').value = '';
        const errEl = document.getElementById('login-captcha-error');
        if (errEl) {
            errEl.textContent = err.message;
            errEl.classList.remove('hidden');
        }
        showToast(err.message, 'error');
    }
}

async function handleRegisterStep1(e) {
    e.preventDefault();
    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const phone = document.getElementById('reg-phone').value.trim();
    const password = document.getElementById('reg-pass').value;
    const isPrivacyAgreed = document.getElementById('reg-privacy-consent').checked;
    const captchaCode = document.getElementById('register-captcha-input').value.trim();

    try {
        const res = await apiFetch('/api/auth/register/request-otp', {
            method: 'POST',
            body: JSON.stringify({
                name,
                email,
                phone,
                password,
                isPrivacyAgreed,
                captchaChallengeId: captchaChallengeIds.register,
                captchaCode
            })
        });

        pendingVerificationId = res.verificationId;
        document.getElementById('otp-target-email').textContent = res.email;
        document.getElementById('reg-otp-input').value = '';

        const demoBanner = document.getElementById('otp-demo-banner');
        if (res.demoOtpPreview) {
            demoBanner.classList.remove('hidden');
            document.getElementById('otp-demo-code').textContent = res.demoOtpPreview;
        } else {
            demoBanner.classList.add('hidden');
        }

        // Move UI to Step 2
        document.getElementById('auth-register-form').classList.add('hidden');
        document.getElementById('auth-register-otp-form').classList.remove('hidden');
        document.getElementById('reg-step1-pill').className = 'px-3 py-1 rounded-full bg-emerald-100 text-emerald-800';
        document.getElementById('reg-step2-pill').className = 'px-3 py-1 rounded-full bg-amber-600 text-white';

        showToast(`Kode verifikasi 6-digit telah dikirim ke ${res.email}!`);
    } catch (err) {
        loadCaptcha('register');
        document.getElementById('register-captcha-input').value = '';
        showToast(err.message, 'error');
    }
}

async function handleRegisterStep2Verify(e) {
    e.preventDefault();
    const otpCode = document.getElementById('reg-otp-input').value.trim();
    try {
        const res = await apiFetch('/api/auth/register/verify-otp', {
            method: 'POST',
            body: JSON.stringify({ verificationId: pendingVerificationId, otpCode })
        });
        pendingVerificationId = null;
        state.user = res.user;
        backToRegisterStep1();
        await refreshSessionAndCatalog();
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        showToast(res.message);
        navigateTo('catalog');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function resendRegisterOtp() {
    if (!pendingVerificationId) return;
    try {
        const res = await apiFetch('/api/auth/register/resend-otp', {
            method: 'POST',
            body: JSON.stringify({ verificationId: pendingVerificationId })
        });
        if (res.demoOtpPreview) {
            document.getElementById('otp-demo-banner').classList.remove('hidden');
            document.getElementById('otp-demo-code').textContent = res.demoOtpPreview;
        }
        showToast(`Kode OTP baru dikirim ke ${res.email}.`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function backToRegisterStep1() {
    document.getElementById('auth-register-otp-form').classList.add('hidden');
    document.getElementById('auth-register-form').classList.remove('hidden');
    document.getElementById('reg-step1-pill').className = 'px-3 py-1 rounded-full bg-amber-600 text-white';
    document.getElementById('reg-step2-pill').className = 'px-3 py-1 rounded-full bg-slate-100 text-slate-500';
    loadCaptcha('register');
}

async function openDemoMailboxModal() {
    const modal = document.getElementById('demo-mailbox-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    const listEl = document.getElementById('demo-mailbox-list');
    try {
        const res = await apiFetch('/api/auth/demo-mailbox');
        if (!res.emails.length) {
            listEl.innerHTML = '<p class="text-slate-500 text-center py-6">Kotak masuk demo masih kosong. Daftar akun Member baru untuk melihat email verifikasi OTP.</p>';
            return;
        }
        listEl.innerHTML = res.emails.map(m => `
            <div class="p-3.5 rounded-2xl bg-cream-50 border border-amber-200 space-y-1">
                <div class="flex justify-between items-center">
                    <span class="font-bold text-espresso-900">Ke: ${escapeHtml(m.to)}</span>
                    <span class="text-[10px] text-slate-400">${new Date(m.createdAt).toLocaleTimeString('id-ID')}</span>
                </div>
                <div class="font-semibold text-amber-900">${escapeHtml(m.subject)}</div>
                <div class="p-2 rounded-lg bg-white border border-amber-200 font-mono font-extrabold text-base tracking-widest text-center text-espresso-900">
                    ${escapeHtml(m.otpCode)}
                </div>
            </div>
        `).join('');
    } catch (err) {
        listEl.innerHTML = `<p class="text-rose-600">${escapeHtml(err.message)}</p>`;
    }
}

function closeDemoMailboxModal() {
    const modal = document.getElementById('demo-mailbox-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function logoutToGuest() {
    try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
        await refreshSessionAndCatalog();
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        navigateTo('catalog');
        showToast('Anda kembali ke Portal Pelanggan (Guest_User).');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* ----------------------------------------------------------------------------
   9. STAFF / ADMIN WORKSPACE (ANALYTICS, ORDERS + QR SCANNER + REFUND, CATEGORIES & CATALOG CRUD, LIVE CHAT)
---------------------------------------------------------------------------- */
function renderStaffAnalytics() {
    const completedOrders = state.orders.filter(o => o.status === 'completed');
    const activeOrders = state.orders.filter(o => o.status === 'pending' || o.status === 'processing');
    const totalRevenue = completedOrders.reduce((sum, o) => sum + o.finalAmount, 0);
    const pendingRefunds = state.refunds.filter(r => r.status === 'pending').length;
    const approvedRefunds = state.refunds.filter(r => r.status === 'approved').length;

    const itemCounts = {};
    state.orders.forEach(o => {
        if (!['cancelled', 'refunded'].includes(o.status)) {
            o.items.forEach(i => {
                itemCounts[i.name] = (itemCounts[i.name] || 0) + i.qty;
            });
        }
    });
    const sortedProducts = Object.entries(itemCounts).sort((a, b) => b[1] - a[1]);
    const bestSeller = sortedProducts[0]?.[0] || '-';

    document.getElementById('stat-revenue').textContent = formatRupiah(totalRevenue);
    document.getElementById('stat-active-orders').textContent = activeOrders.length;
    document.getElementById('stat-refund-summary').textContent = `${pendingRefunds} / ${approvedRefunds}`;
    document.getElementById('stat-bestseller').textContent = bestSeller;

    const totalAll = Math.max(1, state.orders.length);
    const statuses = [
        { key: 'completed', label: 'Selesai (Completed)', color: 'bg-emerald-500' },
        { key: 'processing', label: 'Sedang Diproses (Processing)', color: 'bg-blue-500' },
        { key: 'pending', label: 'Menunggu Bayar (Pending)', color: 'bg-amber-500' },
        { key: 'refund_requested', label: 'Menunggu Refund', color: 'bg-orange-500' },
        { key: 'refunded', label: 'Dana Direfund', color: 'bg-purple-500' },
        { key: 'cancelled', label: 'Dibatalkan Timeout', color: 'bg-rose-500' }
    ];
    document.getElementById('staff-status-bars').innerHTML = statuses.map(s => {
        const count = state.orders.filter(o => o.status === s.key).length;
        const pct = Math.round((count / totalAll) * 100);
        return `
            <div>
                <div class="flex justify-between font-semibold text-slate-700 mb-1">
                    <span>${s.label}</span>
                    <span>${count} pesanan (${pct}%)</span>
                </div>
                <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div class="h-full ${s.color} rounded-full" style="width: ${pct}%"></div>
                </div>
            </div>
        `;
    }).join('');

    document.getElementById('staff-top-products-list').innerHTML = sortedProducts.length > 0
        ? sortedProducts.map(([name, qty], idx) => `
            <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                <span class="font-bold text-slate-800">#${idx + 1} ${escapeHtml(name)}</span>
                <span class="font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">${qty} item</span>
            </div>
        `).join('')
        : '<p class="text-slate-400">Belum ada data penjualan.</p>';
}

function renderStaffOrders() {
    // Refund Queue
    const pendingRefunds = state.refunds.filter(r => r.status === 'pending');
    document.getElementById('staff-refund-pending-badge').textContent = `${pendingRefunds.length} Pending`;

    const refContainer = document.getElementById('staff-refunds-list');
    if (state.refunds.length === 0) {
        refContainer.innerHTML = '<p class="text-xs text-slate-400">Belum ada pengajuan refund dari pelanggan.</p>';
    } else {
        refContainer.innerHTML = state.refunds.map(r => `
            <div class="p-3.5 rounded-2xl border ${r.status === 'pending' ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-slate-50/50'} flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div class="space-y-1 text-xs">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="font-mono font-bold text-espresso-900">${escapeHtml(r.id)}</span>
                        <span class="font-mono font-bold text-amber-800">&bull; ${escapeHtml(r.orderInvoice)}</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.status === 'pending' ? 'bg-amber-100 text-amber-800' :
                            r.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }">${escapeHtml(r.status.toUpperCase())}</span>
                        <span class="font-extrabold text-rose-700">${formatRupiah(r.refundAmount)}</span>
                    </div>
                    <p class="text-slate-700"><strong>Pemohon:</strong> ${escapeHtml(r.customerName)} &bull; <strong>Alasan:</strong> ${escapeHtml(r.reasonCategory)}</p>
                    <p class="text-slate-600">"${escapeHtml(r.reasonDetail)}"</p>
                    <p class="text-slate-500"><strong>Tujuan:</strong> ${escapeHtml(r.refundMethod)} (${escapeHtml(r.refundAccount)})</p>
                    ${r.adminNote ? `<p class="text-slate-500 italic">Catatan Staff (${escapeHtml(r.processedBy)}): ${escapeHtml(r.adminNote)}</p>` : ''}
                </div>
                ${r.status === 'pending' ? `
                <div class="flex flex-wrap gap-2 shrink-0">
                    <button onclick="decideRefund('${escapeHtml(r.id)}', 'approved')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">
                        <i class="fa-solid fa-check mr-1"></i> Setujui Refund
                    </button>
                    <button onclick="decideRefund('${escapeHtml(r.id)}', 'rejected')" class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition">
                        <i class="fa-solid fa-xmark mr-1"></i> Tolak
                    </button>
                </div>` : ''}
            </div>
        `).join('');
    }

    // Orders Table
    const ordersTbody = document.getElementById('staff-orders-tbody');
    ordersTbody.innerHTML = state.orders.map(o => `
        <tr class="hover:bg-slate-50/70">
            <td class="py-3 px-3 text-xs">
                <div class="font-mono font-bold text-espresso-900">${escapeHtml(o.invoice)}</div>
                <div class="font-mono text-[10px] text-amber-700"><i class="fa-solid fa-qrcode mr-1"></i>${escapeHtml(o.pickupCode || '-')}</div>
            </td>
            <td class="py-3 px-3 text-xs">
                <div class="font-bold text-slate-800">${escapeHtml(o.customerName)}</div>
                <div class="text-slate-400">${escapeHtml(o.customerContact || 'Guest Anonim (NULL)')}</div>
            </td>
            <td class="py-3 px-3 text-xs text-slate-600">
                ${o.items.map(i => `<div>${i.qty}x ${escapeHtml(i.name)} (${escapeHtml(i.size)})</div>`).join('')}
            </td>
            <td class="py-3 px-3 text-xs">
                <div class="font-bold text-amber-700">${formatRupiah(o.finalAmount)}</div>
                <div class="text-[11px] text-slate-400">${escapeHtml(o.paymentMethod)}</div>
            </td>
            <td class="py-3 px-3">${getStatusBadgeHtml(o.status)}</td>
            <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                ${o.status === 'pending' ? `
                    <button onclick="staffAdvanceOrder('${escapeHtml(o.invoice)}', 'processing')" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold">Verifikasi Bayar</button>` : ''}
                ${o.status === 'processing' ? `
                    <button onclick="staffAdvanceOrder('${escapeHtml(o.invoice)}', 'completed')" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold">Selesai &amp; Bukti Terima</button>` : ''}
                <button onclick="openTransferModal('${escapeHtml(o.invoice)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold">Detail</button>
            </td>
        </tr>
    `).join('');
}

async function staffAdvanceOrder(invoiceId, nextStatus, pickupVerified = false) {
    try {
        await apiFetch(`/api/orders/${encodeURIComponent(invoiceId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: nextStatus, pickupVerified })
        });
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        renderStaffOrders();
        showToast(`Status pesanan ${invoiceId} diperbarui menjadi "${nextStatus}".`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function decideRefund(refundId, decision) {
    const adminNote = decision === 'rejected'
        ? prompt('Masukkan alasan penolakan refund untuk pelanggan:')
        : (prompt('Catatan opsional persetujuan refund (misal nomor referensi transfer):') || 'Refund disetujui & dana diproses.');

    if (decision === 'rejected' && (!adminNote || !adminNote.trim())) {
        showToast('Alasan penolakan wajib diisi.', 'warning');
        return;
    }

    try {
        await apiFetch(`/api/refunds/${encodeURIComponent(refundId)}/decide`, {
            method: 'PATCH',
            body: JSON.stringify({ decision, adminNote })
        });
        await refreshOrdersAndRefunds();
        renderStaffOrders();
        showToast(`Pengajuan refund ${refundId} telah ${decision === 'approved' ? 'DISETUJUI' : 'DITOLAK'}.`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// STAFF QR / BARCODE PICKUP SCANNER
function openPickupScannerModal() {
    document.getElementById('scanner-code-input').value = '';
    document.getElementById('scanner-result-box').innerHTML = '';
    const modal = document.getElementById('pickup-scanner-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('scanner-code-input').focus();
}

function closePickupScannerModal() {
    const modal = document.getElementById('pickup-scanner-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function lookupPickupCode() {
    const code = document.getElementById('scanner-code-input').value.trim();
    const box = document.getElementById('scanner-result-box');
    if (!code) return;
    try {
        const res = await apiFetch(`/api/orders/verify/${encodeURIComponent(code)}`);
        const o = res.order;
        box.innerHTML = `
            <div class="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                <div class="flex justify-between items-center">
                    <span class="font-mono font-extrabold text-espresso-900">${escapeHtml(o.invoice)}</span>
                    ${getStatusBadgeHtml(o.status)}
                </div>
                <div class="text-slate-700">Kode Pickup: <strong class="font-mono">${escapeHtml(o.pickupCode)}</strong></div>
                <div class="text-slate-700">Pemesan: <strong>${escapeHtml(o.customerName)}</strong> (${escapeHtml(o.fulfillment)})</div>
                <div class="text-slate-600">${o.items.map(i => `${i.qty}x ${escapeHtml(i.name)} (${escapeHtml(i.size)})`).join(', ')}</div>
                ${o.status === 'processing' ? `
                    <button onclick="confirmPickupDone('${escapeHtml(o.invoice)}')" class="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition">
                        <i class="fa-solid fa-check-double mr-1"></i> Konfirmasi Pickup Gerai Selesai
                    </button>` : ''}
            </div>
        `;
    } catch (err) {
        box.innerHTML = `<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">${escapeHtml(err.message)}</div>`;
    }
}

async function confirmPickupDone(invoice) {
    await staffAdvanceOrder(invoice, 'completed', true);
    closePickupScannerModal();
}

// CATEGORIES & PRODUCTS CRUD (ADMIN / STAFF)
function renderStaffProducts() {
    // Categories Grid
    document.getElementById('staff-category-count').textContent = `${state.categories.length} Kategori`;
    const catGrid = document.getElementById('staff-categories-grid');
    catGrid.innerHTML = state.categories.map(c => `
        <div class="p-3.5 rounded-2xl border border-slate-200 bg-cream-50/50 flex flex-col justify-between gap-2">
            <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                    <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white" style="background:${escapeHtml(c.color || '#78350F')}">
                        <i class="fa-solid ${escapeHtml(c.icon || 'fa-tag')}"></i>
                    </div>
                    <div class="min-w-0">
                        <div class="font-bold text-xs text-espresso-900 truncate">${escapeHtml(c.name)}</div>
                        <div class="font-mono text-[10px] text-slate-400 truncate">/${escapeHtml(c.slug)}</div>
                    </div>
                </div>
            </div>
            <p class="text-[11px] text-slate-500 line-clamp-2">${escapeHtml(c.description || 'Tanpa deskripsi')}</p>
            <div class="flex gap-1.5 pt-1 border-t border-slate-200/70">
                <button onclick="openCategoryModal(${c.id})" class="flex-1 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 text-[11px] font-bold">Edit</button>
                <button onclick="deleteCategory(${c.id})" class="flex-1 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold">Hapus</button>
            </div>
        </div>
    `).join('');

    // Products Table
    const prodTbody = document.getElementById('staff-products-tbody');
    prodTbody.innerHTML = state.products.map(p => `
        <tr class="hover:bg-slate-50/70">
            <td class="py-3 px-3 text-xs">
                <div class="flex items-center gap-2.5">
                    <div class="w-9 h-9 rounded-lg overflow-hidden shrink-0 flex items-center justify-center bg-cream-100">${getProductVisualHtml(p, 'w-9 h-9')}</div>
                    <div>
                        <div class="font-bold text-espresso-900">${escapeHtml(p.name)}</div>
                        ${p.badge ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">${escapeHtml(p.badge)}</span>` : ''}
                    </div>
                </div>
            </td>
            <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(p.category)} <span class="font-mono text-[10px] text-slate-400">(${escapeHtml(p.slug)})</span></td>
            <td class="py-3 px-3 text-xs font-semibold text-blue-700">${formatRupiah(p.price)}</td>
            <td class="py-3 px-3 text-[11px] text-slate-600">${p.allowDrinkCustomization !== false ? 'Minuman (Size/Sugar/Ice)' : 'Item Standar'}</td>
            <td class="py-3 px-3">
                <button onclick="toggleProductStock(${p.id})" class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${p.isAvailable ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">
                    ${p.isAvailable ? 'Tersedia' : 'Habis'}
                </button>
            </td>
            <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                <button onclick="openProductModal(${p.id})" class="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 text-xs font-bold">Edit</button>
                <button onclick="deleteProduct(${p.id})" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold">Hapus</button>
            </td>
        </tr>
    `).join('');
}

function autoFillCategorySlug() {
    const idVal = document.getElementById('cf-id').value;
    if (idVal) return;
    const name = document.getElementById('cf-name').value;
    document.getElementById('cf-slug').value = name.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');
}

function openCategoryModal(catId = null) {
    const modal = document.getElementById('category-form-modal');
    if (catId) {
        const c = state.categories.find(x => x.id === catId);
        if (!c) return;
        document.getElementById('cf-modal-title').textContent = 'Edit Kategori Katalog';
        document.getElementById('cf-id').value = c.id;
        document.getElementById('cf-name').value = c.name;
        document.getElementById('cf-slug').value = c.slug;
        document.getElementById('cf-icon').value = c.icon || 'fa-mug-hot';
        document.getElementById('cf-color').value = c.color || '#78350F';
        document.getElementById('cf-accent').value = c.accent || '#FDE68A';
        document.getElementById('cf-desc').value = c.description || '';
    } else {
        document.getElementById('cf-modal-title').textContent = 'Tambah Kategori Baru';
        document.getElementById('cf-id').value = '';
        document.getElementById('cf-name').value = '';
        document.getElementById('cf-slug').value = '';
        document.getElementById('cf-icon').value = 'fa-martini-glass-citrus';
        document.getElementById('cf-color').value = '#0F766E';
        document.getElementById('cf-accent').value = '#CCFBF1';
        document.getElementById('cf-desc').value = '';
    }
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeCategoryModal() {
    const modal = document.getElementById('category-form-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function saveCategoryForm(e) {
    e.preventDefault();
    const idVal = document.getElementById('cf-id').value;
    const payload = {
        name: document.getElementById('cf-name').value.trim(),
        slug: document.getElementById('cf-slug').value.trim(),
        icon: document.getElementById('cf-icon').value,
        color: document.getElementById('cf-color').value,
        accent: document.getElementById('cf-accent').value,
        description: document.getElementById('cf-desc').value.trim()
    };

    try {
        if (idVal) {
            await apiFetch(`/api/catalog/categories/${idVal}`, { method: 'PUT', body: JSON.stringify(payload) });
            showToast(`Kategori "${payload.name}" diperbarui!`);
        } else {
            await apiFetch('/api/catalog/categories', { method: 'POST', body: JSON.stringify(payload) });
            showToast(`Kategori baru "${payload.name}" ditambahkan!`);
        }
        closeCategoryModal();
        await refreshSessionAndCatalog();
        renderStaffProducts();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function deleteCategory(catId) {
    try {
        await apiFetch(`/api/catalog/categories/${catId}`, { method: 'DELETE' });
        await refreshSessionAndCatalog();
        renderStaffProducts();
        showToast('Kategori dihapus.', 'warning');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function handleProductImageUpload(input) {
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];
    if (file.size > 1500000) {
        showToast('Ukuran gambar maksimal 1.5 MB.', 'warning');
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        document.getElementById('pf-image-url').value = reader.result;
        showToast('Gambar berhasil dimuat untuk item katalog.');
    };
    reader.readAsDataURL(file);
}

function openProductModal(productId = null) {
    const modal = document.getElementById('product-form-modal');
    const catSelect = document.getElementById('pf-category');
    catSelect.innerHTML = state.categories.map(c =>
        `<option value="${c.id}">${escapeHtml(c.name)}</option>`
    ).join('');

    document.getElementById('pf-image-file').value = '';

    if (productId) {
        const p = state.products.find(item => item.id === productId);
        if (!p) return;
        document.getElementById('pf-modal-title').textContent = 'Edit Item Katalog';
        document.getElementById('pf-id').value = p.id;
        document.getElementById('pf-name').value = p.name;
        catSelect.value = String(p.categoryId || state.categories.find(c => c.name === p.category)?.id || '');
        document.getElementById('pf-price').value = p.price;
        document.getElementById('pf-badge').value = p.badge || '';
        document.getElementById('pf-color').value = p.color || '#78350F';
        document.getElementById('pf-accent').value = p.accent || '#FDE68A';
        document.getElementById('pf-image-url').value = p.imageUrl || '';
        document.getElementById('pf-desc').value = p.description;
        document.getElementById('pf-allow-custom').checked = p.allowDrinkCustomization !== false;
        document.getElementById('pf-available').checked = p.isAvailable;
    } else {
        document.getElementById('pf-modal-title').textContent = 'Tambah Item ke Katalog';
        document.getElementById('pf-id').value = '';
        document.getElementById('pf-name').value = '';
        document.getElementById('pf-price').value = '';
        document.getElementById('pf-badge').value = '';
        document.getElementById('pf-color').value = '#78350F';
        document.getElementById('pf-accent').value = '#FDE68A';
        document.getElementById('pf-image-url').value = '';
        document.getElementById('pf-desc').value = '';
        document.getElementById('pf-allow-custom').checked = true;
        document.getElementById('pf-available').checked = true;
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeProductModal() {
    const modal = document.getElementById('product-form-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function saveProductForm(e) {
    e.preventDefault();
    const idVal = document.getElementById('pf-id').value;
    const payload = {
        name: document.getElementById('pf-name').value.trim(),
        categoryId: Number(document.getElementById('pf-category').value),
        price: Number(document.getElementById('pf-price').value),
        badge: document.getElementById('pf-badge').value.trim(),
        color: document.getElementById('pf-color').value,
        accent: document.getElementById('pf-accent').value,
        imageUrl: document.getElementById('pf-image-url').value.trim(),
        description: document.getElementById('pf-desc').value.trim(),
        allowDrinkCustomization: document.getElementById('pf-allow-custom').checked,
        isAvailable: document.getElementById('pf-available').checked
    };

    try {
        if (idVal) {
            await apiFetch(`/api/catalog/products/${idVal}`, { method: 'PUT', body: JSON.stringify(payload) });
            showToast(`Item "${payload.name}" diperbarui!`);
        } else {
            await apiFetch('/api/catalog/products', { method: 'POST', body: JSON.stringify(payload) });
            showToast(`Item baru "${payload.name}" ditambahkan ke katalog!`);
        }
        closeProductModal();
        await refreshSessionAndCatalog();
        renderStaffProducts();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function toggleProductStock(productId) {
    try {
        const res = await apiFetch(`/api/catalog/products/${productId}/stock`, { method: 'PATCH' });
        await refreshSessionAndCatalog();
        renderStaffProducts();
        showToast(`Stok "${res.product.name}" diubah menjadi ${res.product.isAvailable ? 'Tersedia' : 'Habis'}.`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function deleteProduct(productId) {
    try {
        await apiFetch(`/api/catalog/products/${productId}`, { method: 'DELETE' });
        await refreshSessionAndCatalog();
        renderStaffProducts();
        showToast('Item dihapus dari katalog.', 'warning');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function renderStaffReviews() {
    const listEl = document.getElementById('staff-reviews-list');
    listEl.innerHTML = state.reviews.map(r => `
        <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs space-y-1.5">
            <div class="flex items-center justify-between">
                <span class="font-bold text-xs text-espresso-900">${escapeHtml(r.displayName)} <span class="font-mono text-slate-400">(${escapeHtml(r.invoice)})</span></span>
                <span class="text-amber-400 text-xs">${'<i class="fa-solid fa-star"></i>'.repeat(r.rating)}</span>
            </div>
            <div class="text-xs font-bold text-blue-700">${escapeHtml(r.productName)}</div>
            <p class="text-xs text-slate-600">"${escapeHtml(r.text)}"</p>
            <div class="text-[10px] text-slate-400">${escapeHtml(r.createdAt)}</div>
        </div>
    `).join('');
}

/* ----------------------------------------------------------------------------
   10. LIVE CHAT IN-WEB (CUSTOMER & GUEST <-> ADMIN/STAFF)
---------------------------------------------------------------------------- */
async function refreshChatThreads() {
    try {
        const res = await apiFetch('/api/chat/threads');
        state.chatThreads = res.threads || [];
    } catch { /* ignore */ }
}

function manageChatPolling() {
    if (chatPollInterval) {
        clearInterval(chatPollInterval);
        chatPollInterval = null;
    }
    const shouldPoll = liveChatOpen || activePage === 'staff-chat';
    if (!shouldPoll) return;

    chatPollInterval = setInterval(async () => {
        await refreshChatThreads();
        if (liveChatOpen && activeCustomerThreadId) renderCustomerChatThread();
        if (liveChatOpen && !document.getElementById('lc-view-menu').classList.contains('hidden')) {
            renderLiveChatThreadsHistory();
        }
        if (activePage === 'staff-chat') renderStaffChatPage();
    }, 3000);
}

function openLiveChat() {
    toggleLiveChat(true);
}

async function toggleLiveChat(force) {
    const panel = document.getElementById('livechat-panel');
    liveChatOpen = typeof force === 'boolean' ? force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !liveChatOpen);

    if (liveChatOpen) {
        await Promise.all([refreshChatThreads(), refreshOrdersAndRefunds()]);
        showLiveChatMenu();
    }
    manageChatPolling();
}

function showLiveChatMenu() {
    activeCustomerThreadId = null;
    document.getElementById('lc-back-btn').classList.add('hidden');
    document.getElementById('lc-header-title').textContent = 'PrivBrew Live Chat';
    document.getElementById('lc-header-sub').textContent = 'Pelanggan & Guest ↔ Admin/Staff';
    document.getElementById('lc-view-menu').classList.remove('hidden');
    document.getElementById('lc-view-compose').classList.add('hidden');
    document.getElementById('lc-view-thread').classList.add('hidden');
    renderLiveChatThreadsHistory();
}

function renderLiveChatThreadsHistory() {
    const box = document.getElementById('lc-threads-history');
    if (state.chatThreads.length === 0) {
        box.innerHTML = '<p class="text-[11px] text-slate-400 px-1">Belum ada riwayat percakapan aktif.</p>';
        return;
    }
    box.innerHTML = state.chatThreads.map(t => {
        const lastMsg = t.messages[t.messages.length - 1];
        return `
        <button onclick="openCustomerChatThread('${escapeHtml(t.id)}')" class="w-full p-2.5 rounded-xl bg-white border border-slate-200 hover:border-amber-400 text-left transition space-y-1">
            <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-bold text-espresso-900 truncate">${escapeHtml(t.templateType)}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${t.status === 'open' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}">${t.status === 'open' ? 'Aktif' : 'Selesai'}</span>
            </div>
            ${t.verifiedOrderInvoice ? `<div class="text-[10px] font-mono text-amber-700 font-semibold">Ref: ${escapeHtml(t.verifiedOrderInvoice)}</div>` : ''}
            <p class="text-[11px] text-slate-500 truncate">${escapeHtml(lastMsg ? `${lastMsg.senderName}: ${lastMsg.text}` : '')}</p>
        </button>`;
    }).join('');
}

function selectChatTemplate(serviceGroup, templateType) {
    liveChatComposeMeta = { serviceGroup, templateType, verifiedOrderInvoice: '' };

    document.getElementById('lc-view-menu').classList.add('hidden');
    document.getElementById('lc-view-thread').classList.add('hidden');
    document.getElementById('lc-view-compose').classList.remove('hidden');
    document.getElementById('lc-back-btn').classList.remove('hidden');

    const groupNames = {
        customer_service: 'Customer Service',
        account_service: 'Account Service',
        feedback: 'Feedback / Saran / Pesan'
    };
    document.getElementById('lc-compose-group-label').textContent = groupNames[serviceGroup] || serviceGroup;
    document.getElementById('lc-compose-template-label').textContent = templateType;

    const showOrderRef = serviceGroup === 'customer_service';
    document.getElementById('lc-order-ref-box').classList.toggle('hidden', !showOrderRef);

    const isProgress = templateType === 'Tanya Status Progress';
    document.getElementById('lc-order-id-input').required = isProgress;
    document.getElementById('lc-order-req-label').textContent = isProgress
        ? '(Wajib — Order ID Verified)'
        : '(Opsional — Lampirkan Order ID)';
    document.getElementById('lc-order-id-input').value = '';
    document.getElementById('lc-order-verify-result').innerHTML = '';

    // Quick selectable verified orders for customer
    const verifiedOrders = state.orders.filter(o =>
        ['processing', 'completed', 'refund_requested', 'refunded', 'refund_rejected'].includes(o.status)
    );
    document.getElementById('lc-quick-orders').innerHTML = verifiedOrders.slice(0, 4).map(o => `
        <button type="button" onclick="pickOrderForChat('${escapeHtml(o.invoice)}')" class="text-[10px] font-mono px-2 py-0.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200">
            ${escapeHtml(o.invoice)}
        </button>
    `).join('');

    const templates = {
        'Refund Chat': 'Halo Admin/Staff, saya ingin menanyakan atau mengajukan refund untuk pesanan saya dengan kendala: ',
        'Complain': 'Halo Admin/Staff, saya ingin menyampaikan komplain terkait pesanan/pelayanan: ',
        'General Chat': 'Halo Admin/Staff PrivBrew, saya ingin bertanya mengenai: ',
        'Tanya Status Progress': 'Halo Admin/Staff, saya ingin menanyakan status progress pesanan/barang saya yang sudah terverifikasi.',
        'Account Service': 'Halo Admin/Staff, saya mengalami kendala terkait akun website PrivBrew (verifikasi email 2FA / login / saldo DP): ',
        'Feedback / Saran / Pesan': 'Halo tim PrivBrew, berikut feedback / saran / pesan dari saya: '
    };
    document.getElementById('lc-compose-message').value = templates[templateType] || '';
}

function pickOrderForChat(invoice) {
    document.getElementById('lc-order-id-input').value = invoice;
    verifyOrderForLiveChat();
}

async function verifyOrderForLiveChat() {
    const code = document.getElementById('lc-order-id-input').value.trim();
    const resBox = document.getElementById('lc-order-verify-result');
    if (!code) {
        resBox.innerHTML = '';
        return;
    }
    try {
        const res = await apiFetch(`/api/orders/verify/${encodeURIComponent(code)}`);
        if (!res.isPaymentVerified) {
            liveChatComposeMeta.verifiedOrderInvoice = '';
            resBox.innerHTML = `<div class="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">Order <strong>${escapeHtml(res.order.invoice)}</strong> ditemukan (status: ${escapeHtml(res.order.status)}), tetapi belum terverifikasi bayar.</div>`;
            return;
        }
        liveChatComposeMeta.verifiedOrderInvoice = res.order.invoice;
        resBox.innerHTML = `
            <div class="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                <i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i>
                <strong>Terverifikasi:</strong> ${escapeHtml(res.order.invoice)} (${escapeHtml(res.order.status)}) &bull; ${formatRupiah(res.order.finalAmount)}
            </div>`;
    } catch (err) {
        liveChatComposeMeta.verifiedOrderInvoice = '';
        resBox.innerHTML = `<div class="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">${escapeHtml(err.message)}</div>`;
    }
}

async function submitNewLiveChat(e) {
    e.preventDefault();
    const orderInput = document.getElementById('lc-order-id-input').value.trim();
    const messageText = document.getElementById('lc-compose-message').value.trim();

    try {
        const res = await apiFetch('/api/chat/threads', {
            method: 'POST',
            body: JSON.stringify({
                serviceGroup: liveChatComposeMeta.serviceGroup,
                templateType: liveChatComposeMeta.templateType,
                verifiedOrderInvoice: orderInput || liveChatComposeMeta.verifiedOrderInvoice || '',
                messageText
            })
        });
        await refreshChatThreads();
        openCustomerChatThread(res.thread.id);
        showToast('Pesan Live Chat terkirim ke Admin/Staff!');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function openCustomerChatThread(threadId) {
    activeCustomerThreadId = threadId;
    document.getElementById('lc-view-menu').classList.add('hidden');
    document.getElementById('lc-view-compose').classList.add('hidden');
    document.getElementById('lc-view-thread').classList.remove('hidden');
    document.getElementById('lc-back-btn').classList.remove('hidden');
    renderCustomerChatThread();
}

function renderCustomerChatThread() {
    const thread = state.chatThreads.find(t => t.id === activeCustomerThreadId);
    if (!thread) return showLiveChatMenu();

    document.getElementById('lc-header-title').textContent = thread.templateType;
    document.getElementById('lc-header-sub').textContent = `${thread.id} • ${thread.status === 'open' ? 'Aktif' : 'Selesai'}`;

    document.getElementById('lc-thread-meta').innerHTML = `
        <span class="font-bold text-espresso-900">${escapeHtml(thread.templateType)}</span>
        ${thread.verifiedOrderInvoice ? `<span class="font-mono text-amber-800 bg-amber-100 px-2 py-0.5 rounded">${escapeHtml(thread.verifiedOrderInvoice)}</span>` : '<span></span>'}
    `;

    const msgBox = document.getElementById('lc-thread-messages');
    msgBox.innerHTML = thread.messages.map(m => {
        const isMe = m.senderRole === 'customer';
        return `
        <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
            <span class="text-[10px] text-slate-400 mb-0.5">${escapeHtml(m.senderName)} &bull; ${new Date(m.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
            <div class="max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                isMe ? 'bg-espresso-900 text-white rounded-br-xs' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
            }">
                ${m.orderRef ? `
                    <div class="mb-1.5 p-2 rounded-xl bg-amber-50 text-espresso-900 border border-amber-200 text-[11px]">
                        <div class="font-mono font-bold">${escapeHtml(m.orderRef.invoice)} (${escapeHtml(m.orderRef.status)})</div>
                        <div>${escapeHtml(m.orderRef.itemsSummary || '')} &bull; ${formatRupiah(m.orderRef.finalAmount)}</div>
                    </div>` : ''}
                <div>${escapeHtml(m.text)}</div>
            </div>
        </div>`;
    }).join('');
    msgBox.scrollTop = msgBox.scrollHeight;
}

async function sendCustomerChatReply(e) {
    e.preventDefault();
    const input = document.getElementById('lc-reply-input');
    const messageText = input.value.trim();
    if (!messageText || !activeCustomerThreadId) return;

    try {
        await apiFetch(`/api/chat/threads/${encodeURIComponent(activeCustomerThreadId)}/messages`, {
            method: 'POST',
            body: JSON.stringify({ messageText })
        });
        input.value = '';
        await refreshChatThreads();
        renderCustomerChatThread();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// STAFF LIVE CHAT PAGE
function setStaffChatFilter(group) {
    staffChatFilter = group;
    renderStaffChatPage();
}

function renderStaffChatPage() {
    const tabs = [
        { key: 'all', label: 'Semua' },
        { key: 'customer_service', label: 'Customer Service' },
        { key: 'account_service', label: 'Account Service' },
        { key: 'feedback', label: 'Feedback' }
    ];
    document.getElementById('staff-chat-filter-tabs').innerHTML = tabs.map(t => `
        <button onclick="setStaffChatFilter('${t.key}')" class="px-3 py-1 rounded-lg text-xs font-bold transition ${
            staffChatFilter === t.key ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
        }">${t.label}</button>
    `).join('');

    const filtered = state.chatThreads.filter(t => staffChatFilter === 'all' || t.serviceGroup === staffChatFilter);
    const listEl = document.getElementById('staff-chat-thread-list');

    if (filtered.length === 0) {
        listEl.innerHTML = '<p class="text-xs text-slate-400 py-8 text-center">Belum ada percakapan pada kategori ini.</p>';
    } else {
        listEl.innerHTML = filtered.map(t => {
            const active = activeStaffThreadId === t.id;
            const last = t.messages[t.messages.length - 1];
            return `
            <button onclick="selectStaffChatThread('${escapeHtml(t.id)}')" class="w-full p-3 rounded-xl border text-left transition space-y-1 ${
                active ? 'border-blue-500 bg-blue-50/70' : 'border-slate-200 hover:bg-slate-50'
            }">
                <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-xs text-espresso-900 truncate">${escapeHtml(t.senderName)}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${t.senderType === 'Guest_User' ? 'bg-slate-200 text-slate-700' : 'bg-amber-100 text-amber-800'}">
                        ${t.senderType === 'Guest_User' ? 'Guest (001)' : 'Member (002)'}
                    </span>
                </div>
                <div class="flex items-center justify-between text-[11px]">
                    <span class="font-semibold text-blue-700">${escapeHtml(t.templateType)}</span>
                    <span class="font-bold ${t.status === 'open' ? 'text-emerald-600' : 'text-slate-400'}">${t.status.toUpperCase()}</span>
                </div>
                ${t.verifiedOrderInvoice ? `<div class="text-[10px] font-mono text-amber-800">Order Ref: ${escapeHtml(t.verifiedOrderInvoice)}</div>` : ''}
                <p class="text-[11px] text-slate-500 truncate">${escapeHtml(last ? last.text : '')}</p>
            </button>`;
        }).join('');
    }

    if (!activeStaffThreadId && filtered.length > 0) {
        activeStaffThreadId = filtered[0].id;
    }

    const thread = state.chatThreads.find(t => t.id === activeStaffThreadId);
    const header = document.getElementById('staff-chat-room-header');
    const msgBox = document.getElementById('staff-chat-messages');
    const replyForm = document.getElementById('staff-chat-reply-form');

    if (!thread) {
        header.innerHTML = '<div class="text-xs text-slate-500">Pilih percakapan untuk membalas pelanggan.</div>';
        msgBox.innerHTML = '';
        replyForm.classList.add('hidden');
        return;
    }

    replyForm.classList.remove('hidden');
    header.innerHTML = `
        <div>
            <div class="font-bold text-sm text-espresso-900">${escapeHtml(thread.senderName)} <span class="text-xs font-normal text-slate-500">(${escapeHtml(thread.senderType)})</span></div>
            <div class="text-xs text-blue-700 font-semibold">${escapeHtml(thread.templateType)} ${thread.verifiedOrderInvoice ? `&bull; Ref: ${escapeHtml(thread.verifiedOrderInvoice)}` : ''}</div>
        </div>
        <button onclick="toggleStaffThreadStatus('${escapeHtml(thread.id)}', '${thread.status === 'open' ? 'resolved' : 'open'}')" class="px-3 py-1.5 rounded-xl text-xs font-bold ${
            thread.status === 'open' ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-slate-200 text-slate-700'
        }">
            ${thread.status === 'open' ? 'Tandai Selesai' : 'Buka Kembali'}
        </button>
    `;

    msgBox.innerHTML = thread.messages.map(m => {
        const isStaff = m.senderRole === 'staff';
        return `
        <div class="flex flex-col ${isStaff ? 'items-end' : 'items-start'}">
            <span class="text-[10px] text-slate-400 mb-0.5">${escapeHtml(m.senderName)} &bull; ${new Date(m.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
            <div class="max-w-[80%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                isStaff ? 'bg-blue-600 text-white rounded-br-xs' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
            }">
                ${m.orderRef ? `
                    <div class="mb-1.5 p-2 rounded-xl bg-amber-50 text-espresso-900 border border-amber-200 text-[11px]">
                        <div class="font-mono font-bold">Order Verified: ${escapeHtml(m.orderRef.invoice)} (${escapeHtml(m.orderRef.status)})</div>
                        <div>${escapeHtml(m.orderRef.itemsSummary || '')} &bull; ${formatRupiah(m.orderRef.finalAmount)}</div>
                    </div>` : ''}
                <div>${escapeHtml(m.text)}</div>
            </div>
        </div>`;
    }).join('');
    msgBox.scrollTop = msgBox.scrollHeight;
}

function selectStaffChatThread(threadId) {
    activeStaffThreadId = threadId;
    renderStaffChatPage();
}

function insertStaffQuickReply(text) {
    const input = document.getElementById('staff-chat-reply-input');
    input.value = text;
    input.focus();
}

async function sendStaffChatReply(e) {
    e.preventDefault();
    const input = document.getElementById('staff-chat-reply-input');
    const messageText = input.value.trim();
    if (!messageText || !activeStaffThreadId) return;

    try {
        await apiFetch(`/api/chat/threads/${encodeURIComponent(activeStaffThreadId)}/messages`, {
            method: 'POST',
            body: JSON.stringify({ messageText })
        });
        input.value = '';
        await refreshChatThreads();
        renderStaffChatPage();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function toggleStaffThreadStatus(threadId, status) {
    try {
        await apiFetch(`/api/chat/threads/${encodeURIComponent(threadId)}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status })
        });
        await refreshChatThreads();
        syncGlobalUI();
        renderStaffChatPage();
        showToast(`Status percakapan diubah ke "${status}".`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* ----------------------------------------------------------------------------
   11. SUPER ADMIN WORKSPACE (ROLE_ID: 004)
---------------------------------------------------------------------------- */
function renderSuperAdminUsers() {
    const tbody = document.getElementById('sa-users-tbody');
    tbody.innerHTML = state.users.map(u => `
        <tr class="hover:bg-slate-50/70">
            <td class="py-3 px-3 font-mono font-bold text-xs text-slate-700">${escapeHtml(u.id)}</td>
            <td class="py-3 px-3 font-bold text-xs text-espresso-900">${escapeHtml(u.name)}</td>
            <td class="py-3 px-3 text-xs">
                <span class="px-2 py-0.5 rounded font-bold ${
                    u.role === 'SuperAdmin' ? 'bg-purple-100 text-purple-800' :
                    u.role === 'Admin' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                }">${escapeHtml(u.roleCode)} &bull; ${escapeHtml(u.role)}</span>
            </td>
            <td class="py-3 px-3 text-xs text-slate-600">${escapeHtml(u.email || u.phone || 'NULL')}</td>
            <td class="py-3 px-3 text-xs">
                <span class="text-emerald-700 font-bold"><i class="fa-solid fa-envelope-circle-check"></i> ${u.emailVerifiedAt ? 'Verified' : 'Unverified'}</span>
            </td>
            <td class="py-3 px-3 text-xs font-bold text-amber-700">${u.dp} DP</td>
            <td class="py-3 px-3 text-right">
                ${u.id !== state.user.id ? `
                    <button onclick="deleteUserBySuperAdmin('${escapeHtml(u.id)}')" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">Hapus</button>` : '<span class="text-[11px] text-slate-400 italic">Sesi Aktif</span>'}
            </td>
        </tr>
    `).join('');
}

function openAddUserModal() {
    const modal = document.getElementById('add-user-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeAddUserModal() {
    const modal = document.getElementById('add-user-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

async function saveNewUserBySuperAdmin(e) {
    e.preventDefault();
    const payload = {
        name: document.getElementById('au-name').value.trim(),
        role: document.getElementById('au-role').value,
        email: document.getElementById('au-email').value.trim(),
        password: document.getElementById('au-pass').value
    };
    try {
        await apiFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
        closeAddUserModal();
        const uRes = await apiFetch('/api/admin/users');
        state.users = uRes.users || [];
        renderSuperAdminUsers();
        showToast(`Akun ${payload.name} (${payload.role}) berhasil ditambahkan.`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function deleteUserBySuperAdmin(userId) {
    try {
        await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
        const uRes = await apiFetch('/api/admin/users');
        state.users = uRes.users || [];
        renderSuperAdminUsers();
        showToast('Akun pengguna dihapus.', 'warning');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function renderSuperAdminConfig() {
    const badge = document.getElementById('sa-maint-badge');
    const btn = document.getElementById('sa-maint-toggle-btn');
    if (state.maintenanceMode) {
        badge.textContent = 'MAINTENANCE AKTIF';
        badge.className = 'text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800';
        btn.textContent = 'Nonaktifkan Mode Maintenance (Buka Portal Pelanggan)';
    } else {
        badge.textContent = 'ONLINE / NORMAL';
        badge.className = 'text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800';
        btn.textContent = 'Aktifkan Mode Maintenance';
    }
    document.getElementById('cfg-dp-value').value = state.systemConfig.dpValueRupiah;
    document.getElementById('cfg-timeout-mins').value = state.systemConfig.paymentTimeoutMinutes;
    document.getElementById('cfg-merchant-qris').value = state.systemConfig.merchantQrisAccount;
}

async function toggleMaintenanceMode() {
    try {
        const res = await apiFetch('/api/admin/config', {
            method: 'PATCH',
            body: JSON.stringify({ maintenanceMode: !state.maintenanceMode })
        });
        state.maintenanceMode = res.maintenanceMode;
        syncGlobalUI();
        renderSuperAdminConfig();
        showToast(state.maintenanceMode ? 'Mode Maintenance diaktifkan.' : 'Website kembali beroperasi normal.');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function saveSystemConfig(e) {
    e.preventDefault();
    try {
        const res = await apiFetch('/api/admin/config', {
            method: 'PATCH',
            body: JSON.stringify({
                dpValueRupiah: Number(document.getElementById('cfg-dp-value').value),
                paymentTimeoutMinutes: Number(document.getElementById('cfg-timeout-mins').value),
                merchantQrisAccount: document.getElementById('cfg-merchant-qris').value.trim()
            })
        });
        state.systemConfig = res.systemConfig;
        showToast('Konfigurasi sistem berhasil disimpan!');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function renderSuperAdminAudit() {
    const tbody = document.getElementById('sa-audit-tbody');
    tbody.innerHTML = state.auditLogs.map(log => `
        <tr class="hover:bg-slate-50/70">
            <td class="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">${escapeHtml(log.time)}</td>
            <td class="py-2.5 px-3 font-bold text-slate-800">${escapeHtml(log.actor)}</td>
            <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded font-bold text-[10px] bg-purple-50 text-purple-800">${escapeHtml(log.type)}</span></td>
            <td class="py-2.5 px-3 text-slate-600">${escapeHtml(log.desc)}</td>
        </tr>
    `).join('');
}

async function purgeCancelledGuestOrders() {
    try {
        const res = await apiFetch('/api/admin/privacy-purge', { method: 'POST' });
        const aRes = await apiFetch('/api/admin/audit');
        state.auditLogs = aRes.auditLogs || [];
        renderSuperAdminAudit();
        showToast(`Privacy Purge selesai: ${res.removed} data pesanan Guest kadaluarsa dihapus.`);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

async function factoryResetDemo() {
    try {
        await apiFetch('/api/admin/factory-reset', { method: 'POST' });
        await refreshSessionAndCatalog();
        const aRes = await apiFetch('/api/admin/audit');
        state.auditLogs = aRes.auditLogs || [];
        syncGlobalUI();
        renderSuperAdminAudit();
        showToast('Seluruh data aplikasi dikembalikan ke pengaturan awal demo.');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* ----------------------------------------------------------------------------
   12. CROSS-REFERENCE SRS & DOKUMEN MODAL
---------------------------------------------------------------------------- */
function openDocsModal() {
    const modal = document.getElementById('docs-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    switchDocsTab('draft');
}

function closeDocsModal() {
    const modal = document.getElementById('docs-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function switchDocsTab(tabKey) {
    document.querySelectorAll('.doc-tab-btn').forEach(btn => {
        btn.className = 'doc-tab-btn py-3 px-4 border-b-2 border-transparent text-slate-500 hover:text-slate-800 whitespace-nowrap';
    });
    const activeBtn = document.getElementById(`doc-tab-${tabKey}`);
    if (activeBtn) activeBtn.className = 'doc-tab-btn py-3 px-4 border-b-2 border-amber-600 text-amber-800 whitespace-nowrap';

    const body = document.getElementById('docs-modal-body');
    if (tabKey === 'draft') {
        body.innerHTML = `
            <div class="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
                <h4 class="font-display font-bold text-espresso-900">Konsep &amp; Revisi Full-Stack PrivBrew (Kelompok 6 — PBW)</h4>
                <p><strong>Fitur Revisi Terintegrasi Front-End &amp; Back-End:</strong></p>
                <ul class="list-disc pl-5 space-y-1 text-xs">
                    <li><strong>2-Step Email Verification:</strong> Pendaftaran Member memverifikasi kode OTP 6-digit ke Email sebelum akun resmi tersimpan di database.</li>
                    <li><strong>Dynamic Categories &amp; Katalog CRUD:</strong> Admin/Staff dapat membuat, mengedit, atau menghapus kategori dan menambahkan item katalog apa pun (minuman, makanan, atau merchandise).</li>
                    <li><strong>Refund Workflow:</strong> Pelanggan dapat mengajukan refund atas pesanan berbayar dan Admin memproses (Setujui / Tolak).</li>
                    <li><strong>Live Chat In-Web (Guest &amp; Member &harr; Admin/Staff):</strong> Menu Customer Service (Refund Chat, Complain, General Chat, Tanya Status Progress dengan Verified Order ID), Account Service, dan Feedback/Saran/Pesan.</li>
                    <li><strong>QR/Barcode Alternative Order ID:</strong> Setiap pesanan memiliki kode pickup <code>PB-...</code> dalam bentuk QR Code &amp; Barcode untuk pickup tatap muka di gerai.</li>
                    <li><strong>Invoice Contact Policy:</strong> Email/No. HP di Checkout bersifat <em>Non-Essential/Opsional</em> bagi Guest dan <em>Wajib/Essential</em> bagi Logged-in Member.</li>
                </ul>
            </div>`;
    } else if (tabKey === 'srs') {
        body.innerHTML = `
            <h4 class="font-display font-bold text-espresso-900">Spesifikasi Kebutuhan Perangkat Lunak (SRS v1.1 + Revisi)</h4>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>FR-01 &amp; FR-02:</strong> Katalog dinamis berbasis kategori slug &amp; kustomisasi minuman.</div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>FR-03 &amp; FR-04:</strong> Guest Checkout (kontak opsional) vs Member Checkout (kontak wajib).</div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>FR-05 &amp; FR-06:</strong> Auto-cancel timeout pembayaran &amp; QR/Barcode Pickup Pass.</div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>FR-07 &amp; FR-08:</strong> Ulasan anonim Order ID dengan identity masking.</div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>FR-09 &amp; FR-10:</strong> 2-Step Verification Email Member &amp; Loyalty DP.</div>
                <div class="p-3 rounded-xl bg-slate-50 border"><strong>FR-11 &amp; FR-12:</strong> Refund System &amp; Live Chat CS/Account/Feedback.</div>
            </div>`;
    } else if (tabKey === 'db') {
        body.innerHTML = `
            <h4 class="font-display font-bold text-espresso-900">Kamus Data &amp; Skema Basis Data (<code>database/schema.sql</code>)</h4>
            <div class="space-y-2 text-xs font-mono">
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>1. roles:</strong> role_id (PK), role_name</div>
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>2. users:</strong> user_id, role_id, email (NULL), no_hp (NULL), pass_hash, dp, email_verified_at</div>
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>3. email_verifications:</strong> email, otp_code_hash, pending_pass_hash, expires_at</div>
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>4. categories:</strong> id, category_name, slug, icon, color, accent</div>
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>5. products:</strong> id, category_id, product_name, price, image_url, allow_drink_customization</div>
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>6. orders &amp; order_items:</strong> order_invoice, pickup_code (QR/Barcode), customer_contact (NULL for Guest)</div>
                <div class="p-2.5 bg-slate-50 rounded-lg border"><strong>7. refund_requests &amp; chat_threads &amp; reviews</strong></div>
            </div>`;
    } else if (tabKey === 'uupdp') {
        body.innerHTML = `
            <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                <h4 class="font-display font-bold text-emerald-950">Kepatuhan UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi</h4>
                <p class="text-xs text-emerald-900">Data Minimization diterapkan ketat: Guest User tidak diwajibkan mengisi Email/No. HP saat checkout dan tetap mendapat QR/Barcode Pickup ID serta akses Live Chat CS.</p>
            </div>`;
    }
}

/* ----------------------------------------------------------------------------
   13. APPLICATION BOOTSTRAP
---------------------------------------------------------------------------- */
window.addEventListener('DOMContentLoaded', async () => {
    try {
        await refreshSessionAndCatalog();
        await refreshOrdersAndRefunds();
        syncGlobalUI();
        await navigateTo(getDefaultHomeForRole(state.user.role));
    } catch (err) {
        console.error('Bootstrap error:', err);
        showToast('Gagal terhubung ke server backend PrivBrew.', 'error');
    }
});
