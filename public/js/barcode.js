/**
 * Pure JavaScript Code-39 SVG Barcode Generator for PrivBrew Pickup Codes
 * Generates crisp, scannable black/white bars alongside the text Order ID.
 */
(function (global) {
    const CODE39_MAP = {
        '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
        '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
        '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
        'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
        'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
        'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
        'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
        'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
        'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
        '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
        '$': 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn'
    };

    function renderBarcodeSvg(rawText, options = {}) {
        const clean = '*' + String(rawText || 'PRIVBREW')
            .toUpperCase()
            .replace(/[^0-9A-Z\-. $/+%]/g, '-') + '*';

        const narrow = options.narrow || 2;
        const wide = options.wide || 5;
        const height = options.height || 52;
        const quietZone = 10;

        let x = quietZone;
        let rects = '';

        for (let cIdx = 0; cIdx < clean.length; cIdx++) {
            const pattern = CODE39_MAP[clean[cIdx]] || CODE39_MAP['-'];
            for (let pIdx = 0; pIdx < pattern.length; pIdx++) {
                const isBar = pIdx % 2 === 0;
                const w = pattern[pIdx] === 'w' ? wide : narrow;
                if (isBar) {
                    rects += `<rect x="${x}" y="4" width="${w}" height="${height}" fill="#1E293B"/>`;
                }
                x += w;
            }
            // Inter-character narrow space
            x += narrow;
        }

        const totalWidth = x + quietZone;
        const label = String(rawText || '').toUpperCase();

        return `
        <svg viewBox="0 0 ${totalWidth} ${height + 24}" class="w-full max-w-[260px] h-auto mx-auto bg-white rounded-lg border border-slate-200 p-1.5" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Barcode ${label}">
            <rect width="${totalWidth}" height="${height + 24}" fill="#FFFFFF"/>
            ${rects}
            <text x="${totalWidth / 2}" y="${height + 18}" text-anchor="middle" font-family="monospace" font-size="11" font-weight="700" fill="#261710">${label}</text>
        </svg>`;
    }

    global.PrivBrewBarcode = { renderBarcodeSvg };
})(window);
