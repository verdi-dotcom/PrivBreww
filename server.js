require('dotenv').config();

const express = require('express');
const path = require('path');
const { attachSession } = require('./src/middleware/auth');

const authRoutes = require('./src/routes/auth');
const catalogRoutes = require('./src/routes/catalog');
const ordersRoutes = require('./src/routes/orders');
const refundsRoutes = require('./src/routes/refunds');
const chatRoutes = require('./src/routes/chat');
const reviewsRoutes = require('./src/routes/reviews');
const adminRoutes = require('./src/routes/admin');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
});

app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true, limit: '4mb' }));
app.use(attachSession);

// Health check endpoint for hosting providers (Render, Railway, Fly.io, Docker)
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'PrivBrew Full-Stack Server',
        timestamp: new Date().toISOString()
    });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/refunds', refundsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/reviews', reviewsRoutes);
app.use('/api/admin', adminRoutes);

// Static Frontend
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR));

app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint tidak ditemukan.' });
    }
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

if (require.main === module) {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`PrivBrew server running on http://localhost:${PORT}`);
    });
}

module.exports = app;
