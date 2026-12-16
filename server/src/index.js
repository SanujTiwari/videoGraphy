require("express-async-errors");
require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const { checkSchemaReady } = require("./db/database");
const { verifySession, getSecret } = require("./middleware/auth");
const { setSocketIOInstance } = require("./services/notificationService");
// Import Route Handlers
const authRoutes = require("./routes/authRoutes");
const serviceRoutes = require("./routes/serviceRoutes");
const packageRoutes = require("./routes/packageRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const availabilityRoutes = require("./routes/availabilityRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const customerRoutes = require("./routes/customerRoutes");
const employeeRoutes = require("./routes/employeeRoutes");
const equipmentRoutes = require("./routes/equipmentRoutes");
const invoiceRoutes = require("./routes/invoiceRoutes");
const inquiryRoutes = require("./routes/inquiryRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const couponRoutes = require("./routes/couponRoutes");
const mediaRoutes = require("./routes/mediaRoutes");
const reportRoutes = require("./routes/reportRoutes");
const studioRoutes = require("./routes/studioRoutes");
const galleryRoutes = require("./routes/galleryRoutes");
const albumRoutes = require("./routes/albumRoutes");
const sliderRoutes = require("./routes/sliderRoutes");
const socialRoutes = require("./routes/socialRoutes");
const path = require("path");
const app = express();
const server = http.createServer(app);
const allowedOrigins = (process.env.FRONTEND_URL || '').split(',').map((url) => url.trim().replace(/\/+$/, '')).filter(Boolean);
const corsOptions = {
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin) || (!allowedOrigins.length && process.env.NODE_ENV !== 'production')) {
            return callback(null, true);
        }
        return callback(new Error('Origin is not allowed'));
    },
};
// Initialize Socket.IO with CORS for real-time manager alerts
const io = new Server(server, {
    cors: {
        origin: corsOptions.origin,
        methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
});
setSocketIOInstance(io);
// Middleware
app.use(cors(corsOptions));
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));
io.use(async (socket, next) => {
    try {
        const user = await verifySession(socket.handshake.auth?.token);
        if (!['owner', 'manager'].includes(user.role)) return next(new Error('Unauthorized'));
        next();
    } catch (err) {
        next(new Error('Unauthorized'));
    }
});
// Socket.IO Connection Event
io.on('connection', (socket) => {
    console.log('[WEBSOCKET CONNECTED] Client ID:', socket.id);
    socket.join('managers');
    socket.on('disconnect', () => {
        console.log('[WEBSOCKET DISCONNECTED] Client ID:', socket.id);
    });
});
// REST API Route Registration
app.use('/api/auth', authRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/admin/notifications', notificationRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/staff', employeeRoutes);
app.use('/api/equipment', equipmentRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/studio', studioRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/albums', albumRoutes);
app.use('/api/slider', sliderRoutes);
app.use('/api/social', socialRoutes);
// Uploaded photos
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
// Root Status Health Check
app.get(['/', '/api/health'], (_req, res) => {
    res.json({
        status: 'ONLINE',
        brand: 'Anmol VideoGraphy',
        platform: 'Wedding Management & Studio Booking Platform',
        timestamp: new Date().toISOString(),
    });
});
// Catches rejected promises from async route handlers
app.use((err, _req, res, _next) => {
    console.error('Unhandled route error:', err?.message || err);
    res.status(500).json({ error: 'Internal server error' });
});
const PORT = process.env.PORT || 5000;
server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error('Port ' + PORT + ' is already in use. An old server is still running. Close it (or change PORT in server/.env) and start again.');
        process.exit(1);
    }
    throw err;
});
async function start() {
    getSecret();
    if (process.env.NODE_ENV === 'production' && allowedOrigins.length === 0) {
        throw new Error('FRONTEND_URL must specify the allowed website origin in production.');
    }
    await checkSchemaReady();
    server.listen(PORT, () => console.log(`Anmol VideoGraphy server running on port ${PORT}`));
}
start().catch((err) => {
    // Only emit fixed, reviewed messages or machine error codes. Driver messages
    // can contain connection details, so never print err.message/err.stack here.
    const safeMessages = new Map([
        ['JWT_SECRET must be configured with at least 32 bytes.', 'JWT_SECRET is missing or too short.'],
        ['FRONTEND_URL must specify the allowed website origin in production.', 'FRONTEND_URL must specify the allowed website origin in production.'],
        ['Database schema is not ready; required columns are missing.', 'Database schema is not ready; required columns are missing.'],
        ['Database safety indexes are missing.', 'Database safety indexes are missing.'],
        ['DATABASE_URL is not configured', 'DATABASE_URL is not configured.'],
        ['STAGING_DATABASE_URL is not configured', 'STAGING_DATABASE_URL is not configured.'],
        ['APP_DATABASE_TARGET must be either staging or production', 'APP_DATABASE_TARGET must be either staging or production.'],
        ['Refusing staging database use. STAGING_DATABASE_URL, STAGING_NEON_EXPECTED_HOST, and STAGING_NEON_EXPECTED_DATABASE must be configured.', 'Staging URL and expected Neon host/database identity must be configured.'],
        ['Refusing staging database use. STAGING_DATABASE_URL is not a valid PostgreSQL URL.', 'The staging URL is not a valid PostgreSQL URL.'],
        ['Refusing staging database use. The staging target must be a Neon PostgreSQL endpoint.', 'The staging target must be a Neon PostgreSQL endpoint.'],
        ['Refusing staging database use. The staging endpoint does not match STAGING_NEON_EXPECTED_HOST.', 'The staging host does not match the configured expected host.'],
        ['Refusing staging database use. The database name does not match STAGING_NEON_EXPECTED_DATABASE.', 'The staging database name does not match the configured expected database.'],
        ['Refusing staging database use. DATABASE_URL is required to exclude the production endpoint.', 'DATABASE_URL is required to compare and exclude the production endpoint.'],
        ['Refusing staging database use. DATABASE_URL could not be safely compared with the staging endpoint.', 'The production and staging endpoint identities could not be safely compared.'],
        ['Refusing staging database use. The staging endpoint matches the production endpoint.', 'The staging endpoint matches the production endpoint and was refused.'],
    ]);
    const code = typeof err?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(err.code)
        ? err.code
        : (typeof err?.cause?.code === 'string' && /^[A-Z0-9_]{1,32}$/.test(err.cause.code) ? err.cause.code : null);
    const safeMessage = safeMessages.get(err?.message);
    const safeDetails = Array.isArray(err?.safeDetails)
        ? err.safeDetails.filter((detail) => typeof detail === 'string' && /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/.test(detail)).slice(0, 40)
        : [];
    console.error(safeMessage
        ? `Server startup failed: ${safeMessage}${safeDetails.length ? ` ${safeDetails.join(', ')}` : ''}`
        : `Server startup failed during configuration or database readiness checks${code ? ` (error code ${code})` : ''}.`);
    process.exitCode = 1;
});
