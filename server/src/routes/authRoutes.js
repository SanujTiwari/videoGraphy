const { Router } = require("express");
const { db } = require("../db/database");
const { generateToken, authenticateToken, requireRole } = require("../middleware/auth");
const { sendOtp, checkOtp } = require("../services/otpService");
const { disconnectManagers } = require("../services/notificationService");
const router = Router();

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const requests = new Map();
router.use((req, res, next) => {
    if (!req.path.includes('otp') && !req.path.includes('email')) return next();
    const now = Date.now();
    for (const [key, value] of requests) if (value.reset <= now) requests.delete(key);
    const key = req.ip;
    if (!requests.has(key) && requests.size >= 10000) return res.status(503).json({ error: 'Please try again later.' });
    const entry = requests.get(key) || { count: 0, reset: now + 15 * 60 * 1000 };
    entry.count += 1;
    requests.set(key, entry);
    if (entry.count > 30) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    next();
});

function cleanEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function publicUser(user) {
    return { id: user.id, email: user.email, full_name: user.full_name, mobile: user.mobile, role: user.role, backup_email: user.backup_email || null };
}

function sendToken(res, user, message) {
    const token = generateToken({ id: user.id, session_version: user.session_version });
    return res.json({ message, token, user: publicUser(user) });
}

// Sends the OTP and returns an error response if something fails
async function sendOtpOrFail(res, kind, target, purpose, extra) {
    try {
        const result = await sendOtp(kind, target, purpose, extra);
        return res.json({ message: 'OTP sent to your email.', ...result });
    }
    catch (err) {
        if (err.status === 429 || err.message.startsWith('Email verification is not configured') || err.message.startsWith('Could not send')) {
            return res.status(err.status || 503).json({ error: err.message });
        }
        console.error('Could not request verification code:', err.message);
        return res.status(500).json({ error: 'Could not request a verification code. Please try again.' });
    }
}

// ---------------- USER (email + OTP) ----------------

// POST /api/auth/user/send-otp
router.post('/user/send-otp', async (req, res) => {
    if (req.body.email) {
        const email = cleanEmail(req.body.email);
        if (!emailRegex.test(email)) {
            return res.status(400).json({ error: 'Please enter a valid email address' });
        }
        return sendOtpOrFail(res, 'email', email, 'user_login');
    }

    return res.status(400).json({ error: 'Please provide a valid email address' });
});

// POST /api/auth/user/verify-otp (finds or creates customer account automatically)
router.post('/user/verify-otp', async (req, res) => {
    const otp = String(req.body.otp || '').trim();
    if (!otp) {
        return res.status(400).json({ error: 'Please provide the 6-digit OTP' });
    }

    if (req.body.email) {
        const email = cleanEmail(req.body.email);
        if (!emailRegex.test(email)) {
            return res.status(400).json({ error: 'Please enter a valid email address' });
        }

        const result = await checkOtp(email, 'user_login', otp);
        if (!result.ok) return res.status(400).json({ error: result.error });

        const user = await db.transaction(async (tx) => {
            await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`user-email:${email}`);
            let found = await tx.prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(backup_email) = ? LIMIT 1').get(email, email);
            if (!found) {
                const created = await tx.prepare(`
                  INSERT INTO users (email, password_hash, full_name, mobile, role, permissions)
                  VALUES (?, '', 'Customer', '', 'customer', ?)
                `).run(email, JSON.stringify(['view_bookings']));
                found = await tx.prepare('SELECT * FROM users WHERE id = ?').get(created.lastInsertRowid);
            }
            return found;
        });
        if (user && user.role !== 'customer') {
            return res.status(403).json({ error: 'Please use the admin sign-in option.' });
        }
        return sendToken(res, user, 'Login successful');
    }

    return res.status(400).json({ error: 'Please provide email and OTP' });
});

// ---------------- ADMIN / OWNER (email + OTP) ----------------

// POST /api/auth/admin/send-otp
router.post('/admin/send-otp', async (req, res) => {
    const email = cleanEmail(req.body.email);
    if (!emailRegex.test(email)) return res.status(400).json({ error: 'Please enter a valid email address' });

    const admin = await db.prepare('SELECT * FROM users WHERE role IN (?, ?) AND (LOWER(email) = ? OR LOWER(backup_email) = ?) LIMIT 1').get('owner', 'manager', email, email);

    // Prevent email enumeration by returning a generic success message, or simply block it.
    // The requirement says: "Only an authorized email can request an admin OTP."
    if (!admin) {
        return res.status(403).json({ error: 'Unauthorized email address.' });
    }

    return sendOtpOrFail(res, 'email', email, 'admin_login');
});

// POST /api/auth/admin/verify-otp
router.post('/admin/verify-otp', async (req, res) => {
    const email = cleanEmail(req.body.email);
    const otp = String(req.body.otp || '').trim();

    const admin = await db.prepare('SELECT * FROM users WHERE role IN (?, ?) AND (LOWER(email) = ? OR LOWER(backup_email) = ?) LIMIT 1').get('owner', 'manager', email, email);

    if (!admin) {
        return res.status(403).json({ error: 'Unauthorized email address.' });
    }

    const result = await checkOtp(email, 'admin_login', otp);
    if (!result.ok) return res.status(400).json({ error: result.error });

    return sendToken(res, admin, 'Login successful');
});

// POST /api/auth/admin/change-email  { field: 'email' | 'backup_email', new_email }
// Sends an OTP to the NEW email. Nothing changes until it is confirmed.
async function emailAvailable(email, connection = db) {
    const existing = await connection.prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(backup_email) = ? LIMIT 1').get(email, email);
    return !existing;
}

router.post('/admin/change-email', authenticateToken, requireRole(['owner']), async (req, res) => {
    const newEmail = cleanEmail(req.body.new_email);
    const field = req.body.field;
    if (!['email', 'backup_email'].includes(field)) return res.status(400).json({ error: 'Invalid email field.' });
    if (!emailRegex.test(newEmail)) return res.status(400).json({ error: 'Please enter a valid email address' });
    if (!await emailAvailable(newEmail)) return res.status(409).json({ error: 'This email address is already in use.' });
    return sendOtpOrFail(res, 'email', newEmail, `admin_change_${req.user.id}_${field}`);
});

// POST /api/auth/admin/confirm-email  { field, new_email, otp }
router.post('/admin/confirm-email', authenticateToken, requireRole(['owner']), async (req, res) => {
    const newEmail = cleanEmail(req.body.new_email);
    const field = req.body.field;
    if (!['email', 'backup_email'].includes(field) || !emailRegex.test(newEmail)) return res.status(400).json({ error: 'Invalid email or field.' });
    if (!await emailAvailable(newEmail)) return res.status(409).json({ error: 'This email address is already in use.' });
    const result = await checkOtp(newEmail, `admin_change_${req.user.id}_${field}`, String(req.body.otp || '').trim());
    if (!result.ok) return res.status(400).json({ error: result.error });

    const admin = await db.transaction(async (tx) => {
        await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`user-email:${newEmail}`);
        if (!await emailAvailable(newEmail, tx)) return null;
        await tx.prepare(`UPDATE users SET ${field} = ?, session_version = session_version + 1 WHERE id = ?`).run(newEmail, req.user.id);
        return tx.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    });
    if (!admin) return res.status(409).json({ error: 'This email address is already in use.' });
    disconnectManagers();
    return sendToken(res, admin, field === 'email' ? 'Admin email changed.' : 'Backup email saved.');
});

// ---------------- Common ----------------

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
    const user = await db.prepare('SELECT id, email, full_name, mobile, role, backup_email, permissions, created_at FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({
        user: {
            ...user,
            permissions: user.permissions ? JSON.parse(user.permissions) : [],
        },
    });
});

module.exports = router;
