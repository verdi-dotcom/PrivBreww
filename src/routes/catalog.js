const express = require('express');
const db = require('../db');
const { requireRoles } = require('../middleware/auth');

const router = express.Router();

function slugify(text) {
    return String(text || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-');
}

router.get('/', (req, res) => {
    const data = db.read();
    res.json({
        categories: data.categories,
        products: data.products
    });
});

// Create new Category (Admin / SuperAdmin)
router.post('/categories', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const { name, slug, icon, color, accent, description } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) {
        return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
    }
    const cleanSlug = slugify(slug || cleanName);
    if (!cleanSlug) {
        return res.status(400).json({ error: 'Slug kategori tidak valid.' });
    }

    let created = null;
    let conflict = false;

    db.update(d => {
        if (d.categories.some(c => c.slug === cleanSlug || c.name.toLowerCase() === cleanName.toLowerCase())) {
            conflict = true;
            return;
        }
        const nextId = d.categories.reduce((max, c) => Math.max(max, Number(c.id) || 0), 0) + 1;
        created = {
            id: nextId,
            name: cleanName,
            slug: cleanSlug,
            icon: String(icon || 'fa-mug-hot').trim(),
            color: String(color || '#78350F').trim(),
            accent: String(accent || '#FDE68A').trim(),
            description: String(description || '').trim()
        };
        d.categories.push(created);
        db.addAuditLog(d, req.user, 'CATEGORY', `Kategori baru "${cleanName}" (${cleanSlug}) ditambahkan oleh ${req.user.role}.`);
    });

    if (conflict) {
        return res.status(409).json({ error: 'Kategori atau slug tersebut sudah ada.' });
    }
    res.status(201).json({ category: created });
});

// Update Category (Admin / SuperAdmin)
router.put('/categories/:id', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const id = Number(req.params.id);
    const { name, slug, icon, color, accent, description } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!cleanName) {
        return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
    }
    const cleanSlug = slugify(slug || cleanName);

    let updated = null;
    let errorMsg = null;

    db.update(d => {
        const cat = d.categories.find(c => c.id === id);
        if (!cat) {
            errorMsg = { status: 404, msg: 'Kategori tidak ditemukan.' };
            return;
        }
        const dup = d.categories.some(c => c.id !== id && (c.slug === cleanSlug || c.name.toLowerCase() === cleanName.toLowerCase()));
        if (dup) {
            errorMsg = { status: 409, msg: 'Nama atau slug kategori bentrok dengan kategori lain.' };
            return;
        }
        cat.name = cleanName;
        cat.slug = cleanSlug;
        cat.icon = String(icon || cat.icon || 'fa-mug-hot').trim();
        cat.color = String(color || cat.color || '#78350F').trim();
        cat.accent = String(accent || cat.accent || '#FDE68A').trim();
        cat.description = String(description ?? cat.description ?? '').trim();

        // Sync products using this category
        d.products.forEach(p => {
            if (p.categoryId === id) {
                p.category = cat.name;
                p.slug = cat.slug;
            }
        });

        updated = cat;
        db.addAuditLog(d, req.user, 'CATEGORY', `Kategori "${cleanName}" (${cleanSlug}) diperbarui oleh ${req.user.role}.`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ category: updated });
});

// Delete Category (Admin / SuperAdmin)
router.delete('/categories/:id', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const id = Number(req.params.id);
    let errorMsg = null;

    db.update(d => {
        const cat = d.categories.find(c => c.id === id);
        if (!cat) {
            errorMsg = { status: 404, msg: 'Kategori tidak ditemukan.' };
            return;
        }
        const usedCount = d.products.filter(p => p.categoryId === id || p.category === cat.name).length;
        if (usedCount > 0) {
            errorMsg = { status: 409, msg: `Kategori "${cat.name}" masih digunakan oleh ${usedCount} item katalog. Pindahkan atau hapus item tersebut terlebih dahulu.` };
            return;
        }
        d.categories = d.categories.filter(c => c.id !== id);
        db.addAuditLog(d, req.user, 'CATEGORY', `Kategori "${cat.name}" dihapus oleh ${req.user.role}.`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ ok: true });
});

// Create Product / Catalog Item (Admin / SuperAdmin)
router.post('/products', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const {
        name,
        categoryId,
        category,
        price,
        description,
        badge,
        imageUrl,
        isAvailable,
        allowDrinkCustomization,
        color,
        accent
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const numPrice = Number(price);
    const cleanDesc = String(description || '').trim();

    if (!cleanName || !Number.isFinite(numPrice) || numPrice < 1000 || !cleanDesc) {
        return res.status(400).json({ error: 'Nama, harga valid (min Rp 1.000), dan deskripsi wajib diisi.' });
    }

    let created = null;
    let errorMsg = null;

    db.update(d => {
        const cat = d.categories.find(c => c.id === Number(categoryId) || c.name === category);
        if (!cat) {
            errorMsg = { status: 400, msg: 'Kategori yang dipilih tidak valid.' };
            return;
        }
        created = {
            id: Date.now(),
            categoryId: cat.id,
            category: cat.name,
            slug: cat.slug,
            name: cleanName,
            description: cleanDesc,
            price: Math.round(numPrice),
            rating: 5.0,
            badge: String(badge || '').trim(),
            imageUrl: String(imageUrl || '').trim(),
            isAvailable: isAvailable !== false,
            allowDrinkCustomization: allowDrinkCustomization !== false,
            color: String(color || cat.color || '#78350F').trim(),
            accent: String(accent || cat.accent || '#FDE68A').trim()
        };
        d.products.unshift(created);
        db.addAuditLog(d, req.user, 'PRODUCT', `Item katalog baru "${cleanName}" (${cat.name}) ditambahkan oleh ${req.user.role}.`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.status(201).json({ product: created });
});

// Update Product / Catalog Item (Admin / SuperAdmin)
router.put('/products/:id', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const id = Number(req.params.id);
    const {
        name,
        categoryId,
        category,
        price,
        description,
        badge,
        imageUrl,
        isAvailable,
        allowDrinkCustomization,
        color,
        accent
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const numPrice = Number(price);
    const cleanDesc = String(description || '').trim();

    if (!cleanName || !Number.isFinite(numPrice) || numPrice < 1000 || !cleanDesc) {
        return res.status(400).json({ error: 'Nama, harga valid, dan deskripsi wajib diisi.' });
    }

    let updated = null;
    let errorMsg = null;

    db.update(d => {
        const prod = d.products.find(p => p.id === id);
        if (!prod) {
            errorMsg = { status: 404, msg: 'Item katalog tidak ditemukan.' };
            return;
        }
        const cat = d.categories.find(c => c.id === Number(categoryId) || c.name === category);
        if (!cat) {
            errorMsg = { status: 400, msg: 'Kategori yang dipilih tidak valid.' };
            return;
        }

        prod.name = cleanName;
        prod.categoryId = cat.id;
        prod.category = cat.name;
        prod.slug = cat.slug;
        prod.price = Math.round(numPrice);
        prod.description = cleanDesc;
        prod.badge = String(badge || '').trim();
        prod.imageUrl = String(imageUrl ?? prod.imageUrl ?? '').trim();
        prod.isAvailable = Boolean(isAvailable);
        prod.allowDrinkCustomization = allowDrinkCustomization !== false;
        prod.color = String(color || cat.color || prod.color).trim();
        prod.accent = String(accent || cat.accent || prod.accent).trim();

        updated = prod;
        db.addAuditLog(d, req.user, 'PRODUCT', `Item katalog "${cleanName}" diperbarui oleh ${req.user.role}.`);
    });

    if (errorMsg) return res.status(errorMsg.status).json({ error: errorMsg.msg });
    res.json({ product: updated });
});

// Toggle Stock (Admin / SuperAdmin)
router.patch('/products/:id/stock', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const id = Number(req.params.id);
    let updated = null;

    db.update(d => {
        const prod = d.products.find(p => p.id === id);
        if (!prod) return;
        prod.isAvailable = !prod.isAvailable;
        updated = prod;
        db.addAuditLog(d, req.user, 'PRODUCT', `Stok "${prod.name}" diubah ke ${prod.isAvailable ? 'Tersedia' : 'Habis'}.`);
    });

    if (!updated) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    res.json({ product: updated });
});

// Delete Product (Admin / SuperAdmin)
router.delete('/products/:id', requireRoles('Admin', 'SuperAdmin'), (req, res) => {
    const id = Number(req.params.id);
    let deletedName = null;

    db.update(d => {
        const prod = d.products.find(p => p.id === id);
        if (!prod) return;
        deletedName = prod.name;
        d.products = d.products.filter(p => p.id !== id);
        db.addAuditLog(d, req.user, 'PRODUCT', `Item katalog "${deletedName}" dihapus oleh ${req.user.role}.`);
    });

    if (!deletedName) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    res.json({ ok: true });
});

module.exports = router;
