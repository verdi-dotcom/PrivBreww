/**
 * PrivBrew Figma Page Exporter (SVG Vector + PNG High-Res)
 *
 * Launches headless Microsoft Edge / Chrome against the local PrivBrew server,
 * navigates through all Customer (Guest & Member), Auth 2FA, Live Chat,
 * Staff Admin, and Super Admin pages/modals, and exports:
 *   - exports/svg/*.svg  (Editable vector & text layers for native Figma drag-and-drop)
 *   - exports/png/*.png  (Full-page visual reference screenshots)
 *
 * Usage: npm run export:figma
 */

const fs = require('fs');
const path = require('path');
const app = require('../server');
const db = require('../src/db');

const ROOT_DIR = path.join(__dirname, '..');
const SVG_DIR = path.join(ROOT_DIR, 'exports', 'svg');
const PNG_DIR = path.join(ROOT_DIR, 'exports', 'png');

function findBrowserExecutable() {
    const candidates = [
        process.env.BROWSER_PATH,
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser'
    ].filter(Boolean);

    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }
    throw new Error('Tidak menemukan Microsoft Edge atau Google Chrome. Set env BROWSER_PATH ke lokasi browser.');
}

function ensureExportDirs() {
    fs.mkdirSync(SVG_DIR, { recursive: true });
    fs.mkdirSync(PNG_DIR, { recursive: true });
}

function extractCaptchaCode(svgHtml) {
    const matches = [...String(svgHtml || '').matchAll(/font-size="24">([A-Z0-9])<\/text>/g)];
    return matches.map(m => m[1]).join('');
}

/**
 * Browser-side DOM -> Editable Figma SVG Serializer
 * Converts rendered DOM boxes, gradients, borders, inputs, inline SVGs,
 * FontAwesome icons, images, and text lines into pure SVG primitives
 * (no <foreignObject>, so Figma imports every box & text as editable layers).
 */
function serializeDomToEditableSvg() {
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const docW = Math.max(document.documentElement.scrollWidth, window.innerWidth);
    const docH = Math.max(document.documentElement.scrollHeight, window.innerHeight);

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('xmlns', SVG_NS);
    svg.setAttribute('width', String(docW));
    svg.setAttribute('height', String(docH));
    svg.setAttribute('viewBox', `0 0 ${docW} ${docH}`);

    const defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);

    const rootBg = document.createElementNS(SVG_NS, 'rect');
    rootBg.setAttribute('x', '0');
    rootBg.setAttribute('y', '0');
    rootBg.setAttribute('width', String(docW));
    rootBg.setAttribute('height', String(docH));
    rootBg.setAttribute('fill', '#FDFBF7');
    svg.appendChild(rootBg);

    let gradCounter = 0;

    function isHidden(el) {
        if (!el || el.nodeType !== 1) return true;
        if (el.classList && el.classList.contains('hidden')) return true;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return true;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            if (el.tagName !== 'SECTION' && el.tagName !== 'MAIN' && el.tagName !== 'DIV') return true;
        }
        return false;
    }

    function parseGradient(bgImage) {
        if (!bgImage || !bgImage.includes('gradient(')) return null;
        const colors = bgImage.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/g);
        if (!colors || colors.length < 2) return null;
        const id = `pbGrad_${++gradCounter}`;
        const lg = document.createElementNS(SVG_NS, 'linearGradient');
        lg.setAttribute('id', id);
        lg.setAttribute('x1', '0%');
        lg.setAttribute('y1', '0%');
        lg.setAttribute('x2', '100%');
        lg.setAttribute('y2', '100%');
        const stop1 = document.createElementNS(SVG_NS, 'stop');
        stop1.setAttribute('offset', '0%');
        stop1.setAttribute('stop-color', colors[0]);
        const stop2 = document.createElementNS(SVG_NS, 'stop');
        stop2.setAttribute('offset', '100%');
        stop2.setAttribute('stop-color', colors[colors.length - 1]);
        lg.appendChild(stop1);
        lg.appendChild(stop2);
        defs.appendChild(lg);
        return `url(#${id})`;
    }

    function addRect(rect, st, targetGroup) {
        const bg = st.backgroundColor;
        const gradFill = parseGradient(st.backgroundImage);
        const hasBg = gradFill || (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent');
        const bw = parseFloat(st.borderTopWidth) || parseFloat(st.borderBottomWidth) || 0;
        const bc = st.borderTopColor || st.borderBottomColor || '#E2E8F0';
        const hasBorder = bw > 0 && bc !== 'rgba(0, 0, 0, 0)' && bc !== 'transparent';

        if (!hasBg && !hasBorder) return;

        const r = document.createElementNS(SVG_NS, 'rect');
        r.setAttribute('x', (rect.left + window.scrollX).toFixed(1));
        r.setAttribute('y', (rect.top + window.scrollY).toFixed(1));
        r.setAttribute('width', rect.width.toFixed(1));
        r.setAttribute('height', rect.height.toFixed(1));
        const rx = Math.min(parseFloat(st.borderTopLeftRadius) || 0, rect.width / 2, rect.height / 2);
        if (rx > 0) {
            r.setAttribute('rx', rx.toFixed(1));
            r.setAttribute('ry', rx.toFixed(1));
        }
        r.setAttribute('fill', gradFill || (hasBg ? bg : 'none'));
        if (hasBorder) {
            r.setAttribute('stroke', bc);
            r.setAttribute('stroke-width', String(bw));
        }
        if (Number(st.opacity) < 1) {
            r.setAttribute('opacity', st.opacity);
        }
        targetGroup.appendChild(r);
    }

    function addTextLines(textNode, parentEl, st, targetGroup) {
        const raw = textNode.nodeValue;
        if (!raw || !raw.trim()) return;

        const range = document.createRange();
        range.selectNodeContents(textNode);
        const fullRects = range.getClientRects();
        const lines = [];

        if (fullRects.length <= 1) {
            const snippet = raw.replace(/\s+/g, ' ').trim();
            const r = range.getBoundingClientRect();
            if (snippet && r.width > 0) {
                lines.push({ text: snippet, rect: r });
            }
        } else {
            // Word-based line splitting (much faster than char-by-char)
            const tokenMatches = [...raw.matchAll(/\S+/g)];
            let idx = 0;
            while (idx < tokenMatches.length) {
                const startOffset = tokenMatches[idx].index;
                range.setStart(textNode, startOffset);
                range.setEnd(textNode, startOffset + tokenMatches[idx][0].length);
                const firstRect = range.getBoundingClientRect();
                const lineTop = firstRect.top;
                let endIdx = idx;

                while (endIdx + 1 < tokenMatches.length) {
                    const nextToken = tokenMatches[endIdx + 1];
                    range.setEnd(textNode, nextToken.index + nextToken[0].length);
                    const rects = range.getClientRects();
                    if (rects.length > 1 || (rects[0] && Math.abs(rects[0].top - lineTop) > 4)) {
                        break;
                    }
                    endIdx++;
                }

                const lastToken = tokenMatches[endIdx];
                const endOffset = lastToken.index + lastToken[0].length;
                range.setStart(textNode, startOffset);
                range.setEnd(textNode, endOffset);
                const r = range.getBoundingClientRect();
                const snippet = raw.slice(startOffset, endOffset).replace(/\s+/g, ' ').trim();
                if (snippet && r.width > 0) {
                    lines.push({ text: snippet, rect: r });
                }
                idx = endIdx + 1;
            }
        }

        const fontSize = parseFloat(st.fontSize) || 14;
        const fontWeight = st.fontWeight || '400';
        const fontFamily = (st.fontFamily || 'Inter, sans-serif').replace(/"/g, "'");
        const color = st.color || '#1E293B';

        for (const line of lines) {
            const t = document.createElementNS(SVG_NS, 'text');
            t.setAttribute('x', (line.rect.left + window.scrollX).toFixed(1));
            t.setAttribute('y', (line.rect.top + window.scrollY + fontSize * 0.88).toFixed(1));
            t.setAttribute('fill', color);
            t.setAttribute('font-family', fontFamily);
            t.setAttribute('font-size', fontSize.toFixed(1));
            t.setAttribute('font-weight', fontWeight);
            t.textContent = line.text;
            targetGroup.appendChild(t);
        }
    }

    function addControlText(el, rect, st, targetGroup) {
        let value = '';
        let isPlaceholder = false;
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            if (el.type === 'checkbox' || el.type === 'radio' || el.type === 'hidden') return;
            value = el.value || el.placeholder || '';
            isPlaceholder = !el.value && Boolean(el.placeholder);
            if (el.type === 'password' && el.value) value = '••••••••';
        } else if (el.tagName === 'SELECT') {
            const opt = el.options[el.selectedIndex];
            value = opt ? opt.text : '';
        }
        if (!value) return;

        const fontSize = parseFloat(st.fontSize) || 13;
        const padLeft = parseFloat(st.paddingLeft) || 12;
        const t = document.createElementNS(SVG_NS, 'text');
        t.setAttribute('x', (rect.left + window.scrollX + padLeft).toFixed(1));
        t.setAttribute('y', (rect.top + window.scrollY + Math.min(rect.height / 2 + fontSize * 0.35, fontSize + 10)).toFixed(1));
        t.setAttribute('fill', isPlaceholder ? '#94A3B8' : (st.color || '#1E293B'));
        t.setAttribute('font-family', 'Inter, sans-serif');
        t.setAttribute('font-size', fontSize.toFixed(1));
        t.textContent = value.slice(0, 80);
        targetGroup.appendChild(t);
    }

    function walk(node, parentGroup) {
        if (!node) return;
        if (node.nodeType === 3) {
            const parentEl = node.parentElement;
            if (parentEl && !isHidden(parentEl)) {
                addTextLines(node, parentEl, getComputedStyle(parentEl), parentGroup);
            }
            return;
        }
        if (node.nodeType !== 1) return;

        const el = node;
        if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'LINK', 'META'].includes(el.tagName)) return;
        if (isHidden(el)) return;

        const rect = el.getBoundingClientRect();
        const st = getComputedStyle(el);

        // Clone inline SVGs (drink cups, QR codes, barcodes, CAPTCHA) directly as vector sub-SVGs
        if (el.tagName.toLowerCase() === 'svg') {
            const clone = el.cloneNode(true);
            clone.setAttribute('x', (rect.left + window.scrollX).toFixed(1));
            clone.setAttribute('y', (rect.top + window.scrollY).toFixed(1));
            clone.setAttribute('width', rect.width.toFixed(1));
            clone.setAttribute('height', rect.height.toFixed(1));
            parentGroup.appendChild(clone);
            return;
        }

        const g = document.createElementNS(SVG_NS, 'g');
        const label = el.id || (el.className && typeof el.className === 'string' ? el.className.split(' ')[0] : el.tagName.toLowerCase());
        if (label) g.setAttribute('id', label.slice(0, 40));

        addRect(rect, st, g);

        // FontAwesome icon fallback circle/glyph
        if (el.tagName === 'I' && el.className.includes('fa-')) {
            const beforeSt = getComputedStyle(el, '::before');
            const glyph = beforeSt && beforeSt.content && beforeSt.content !== 'none'
                ? beforeSt.content.replace(/['"]/g, '')
                : '';
            if (glyph) {
                const fontSize = parseFloat(st.fontSize) || 14;
                const iconTxt = document.createElementNS(SVG_NS, 'text');
                iconTxt.setAttribute('x', (rect.left + window.scrollX + rect.width / 2).toFixed(1));
                iconTxt.setAttribute('y', (rect.top + window.scrollY + rect.height / 2 + fontSize * 0.35).toFixed(1));
                iconTxt.setAttribute('text-anchor', 'middle');
                iconTxt.setAttribute('fill', st.color || '#D97706');
                iconTxt.setAttribute('font-family', beforeSt.fontFamily || 'Font Awesome 6 Free');
                iconTxt.setAttribute('font-weight', beforeSt.fontWeight || '900');
                iconTxt.setAttribute('font-size', fontSize.toFixed(1));
                iconTxt.textContent = glyph;
                g.appendChild(iconTxt);
            }
        }

        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
            addControlText(el, rect, st, g);
        }

        if (el.tagName === 'IMG' && el.src) {
            const img = document.createElementNS(SVG_NS, 'image');
            img.setAttribute('x', (rect.left + window.scrollX).toFixed(1));
            img.setAttribute('y', (rect.top + window.scrollY).toFixed(1));
            img.setAttribute('width', rect.width.toFixed(1));
            img.setAttribute('height', rect.height.toFixed(1));
            img.setAttribute('href', el.src);
            g.appendChild(img);
        }

        for (const child of el.childNodes) {
            walk(child, g);
        }

        if (g.childNodes.length > 0) {
            parentGroup.appendChild(g);
        }
    }

    walk(document.body, svg);
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
}

async function capturePage(page, name) {
    await page.evaluate(() => new Promise(r => setTimeout(r, 350)));
    const svgContent = await page.evaluate(serializeDomToEditableSvg);
    const svgPath = path.join(SVG_DIR, `${name}.svg`);
    const pngPath = path.join(PNG_DIR, `${name}.png`);

    fs.writeFileSync(svgPath, svgContent, 'utf8');
    await page.screenshot({ path: pngPath, fullPage: true });
    console.log(`  ✓ Exported ${name}.svg & ${name}.png`);
}

async function runExport() {
    const puppeteer = (await import('puppeteer-core')).default;
    ensureExportDirs();
    db.resetDemo();

    const browserPath = findBrowserExecutable();
    console.log(`Using browser: ${browserPath}`);

    const server = await new Promise(resolve => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    console.log(`Temporary PrivBrew server started at ${baseUrl}`);

    const browser = await puppeteer.launch({
        executablePath: browserPath,
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });

    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

        await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 30000 });
        await page.evaluate(() => document.fonts.ready);

        // 1. Guest Catalog
        await capturePage(page, '01-guest-katalog');

        // 2. Drink Customization Modal
        await page.evaluate(() => openCustomModal(1));
        await capturePage(page, '02-guest-custom-modal');
        await page.evaluate(() => confirmAddToCart());

        // 3. Guest Checkout (Non-Essential Contact)
        await page.evaluate(async () => { await navigateTo('checkout'); });
        await capturePage(page, '03-guest-checkout');

        // 4. Guest Transaction History
        await page.evaluate(async () => { await navigateTo('history'); });
        await capturePage(page, '04-guest-history');

        // 5. QR & Barcode Alternative Order ID Modal
        await page.evaluate(async () => { await openTransferModal('INV-202611-0001'); });
        await capturePage(page, '05-guest-qr-barcode-modal');
        await page.evaluate(() => closeTransferModal());

        // 6. Live Chat In-Web Overlay Menu
        await page.evaluate(async () => { await toggleLiveChat(true); });
        await capturePage(page, '06-guest-livechat-menu');
        await page.evaluate(async () => { await toggleLiveChat(false); });

        // 7. Anonymous Reviews
        await page.evaluate(async () => { await navigateTo('reviews'); });
        await capturePage(page, '07-guest-reviews');

        // 8. Settings & Privacy
        await page.evaluate(async () => { await navigateTo('settings'); });
        await capturePage(page, '08-guest-settings');

        // 9. Login Portal
        await page.evaluate(async () => { await navigateTo('login'); });
        await capturePage(page, '09-auth-login');

        // 10. Register 2-Step Email Verification (Step 2 OTP screen)
        await page.evaluate(async () => {
            switchAuthTab('register');
            await new Promise(r => setTimeout(r, 300));
            const capSvg = document.getElementById('register-captcha-box').innerHTML;
            const matches = [...capSvg.matchAll(/font-size="24">([A-Z0-9])<\/text>/g)];
            const code = matches.map(m => m[1]).join('');
            document.getElementById('reg-name').value = 'Budi Santoso';
            document.getElementById('reg-email').value = 'budi.demo@privbrew.id';
            document.getElementById('reg-phone').value = '081234567890';
            document.getElementById('reg-pass').value = 'demo1234';
            document.getElementById('register-captcha-input').value = code;
            document.getElementById('reg-privacy-consent').checked = true;
            await handleRegisterStep1(new Event('submit'));
        });
        await capturePage(page, '10-auth-register-2fa');

        // Helper to login cleanly in page context
        async function loginAs(email, password) {
            await page.evaluate(async (em, pw) => {
                await navigateTo('login');
                await new Promise(r => setTimeout(r, 300));
                const capSvg = document.getElementById('login-captcha-box').innerHTML;
                const matches = [...capSvg.matchAll(/font-size="24">([A-Z0-9])<\/text>/g)];
                const code = matches.map(m => m[1]).join('');
                document.getElementById('login-identifier').value = em;
                document.getElementById('login-password').value = pw;
                document.getElementById('login-captcha-input').value = code;
                await handleManualLogin(new Event('submit'));
            }, email, password);
            await page.evaluate(() => new Promise(r => setTimeout(r, 400)));
        }

        // 11. Member Checkout (Required Invoice Contact + DP)
        await loginAs('syarifudin@privbrew.id', 'member123');
        await page.evaluate(async () => { openCustomModal(3); confirmAddToCart(); await navigateTo('checkout'); });
        await capturePage(page, '11-member-checkout');

        // 12–15. Staff Admin Workspace
        await loginAs('staff@privbrew.id', 'staff123');
        await capturePage(page, '12-staff-analytics');

        await page.evaluate(async () => { await navigateTo('staff-orders'); });
        await capturePage(page, '13-staff-orders-refund');

        await page.evaluate(async () => { await navigateTo('staff-products'); });
        await capturePage(page, '14-staff-categories-catalog');

        await page.evaluate(async () => { await navigateTo('staff-chat'); });
        await capturePage(page, '15-staff-livechat');

        // 16. Super Admin Workspace
        await loginAs('root@privbrew.id', 'admin123');
        await capturePage(page, '16-superadmin-overview');

        console.log(`\nSelesai! Semua halaman berhasil di-export ke:\n  SVG (Figma): ${SVG_DIR}\n  PNG (Preview): ${PNG_DIR}`);
    } finally {
        await browser.close();
        server.close();
        db.resetDemo();
    }
}

runExport().catch(err => {
    console.error('Export gagal:', err);
    process.exit(1);
});
