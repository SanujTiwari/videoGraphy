const { Router } = require("express");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { emitPublicEvent } = require("../services/notificationService");
const router = Router();
const NO_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

// Simple per-IP rate limiter for public review submissions (5 requests per 15 minutes)
const reviewRateStore = new Map();
const REVIEW_WINDOW_MS = 15 * 60 * 1000;
const REVIEW_MAX_REQUESTS = 5;

function sanitizeText(value, maxLen = 1000) {
    if (typeof value !== 'string') return '';
    return value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function checkReviewRateLimit(ip) {
    const now = Date.now();
    const key = ip || 'unknown';
    const entries = (reviewRateStore.get(key) || []).filter((ts) => now - ts < REVIEW_WINDOW_MS);
    if (entries.length >= REVIEW_MAX_REQUESTS) {
        reviewRateStore.set(key, entries);
        return false;
    }
    entries.push(now);
    reviewRateStore.set(key, entries);
    return true;
}

// GET /api/reviews - Approved reviews ordered newest approved first
router.get('/', async (_req, res) => {
    res.set('Cache-Control', NO_CACHE);
    const reviews = await db.prepare(
        "SELECT id, customer_name, event_type, rating, title, comment, image_url, is_featured, reply, approved_at, created_at FROM reviews WHERE status = 'approved' ORDER BY COALESCE(approved_at, created_at) DESC, id DESC LIMIT 50"
    ).all();
    return res.json({ reviews });
});

// POST /api/reviews - Submit review (Public, moderated before publishing)
router.post('/', async (req, res) => {
    if (!checkReviewRateLimit(req.ip)) {
        return res.status(429).json({ error: 'Too many review submissions. Please wait a few minutes and try again.' });
    }

    const { booking_ref, customer_name, event_type, rating, title, comment, image_url, website } = req.body || {};
    // Honeypot check against automated spam bots
    if (website && String(website).trim() !== '') {
        return res.status(400).json({ error: 'Invalid submission.' });
    }

    const cleanName = sanitizeText(customer_name, 80);
    const cleanComment = sanitizeText(comment, 1500);
    const cleanTitle = sanitizeText(title, 120) || 'Client Experience';
    const cleanEvent = sanitizeText(event_type, 80) || 'Wedding Event';
    const numericRating = Number(rating);

    if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    }
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
        return res.status(400).json({ error: 'Rating must be a whole number between 1 and 5.' });
    }
    if (cleanComment.length < 10) {
        return res.status(400).json({ error: 'Please write at least 10 characters of feedback.' });
    }

    let bookingId = null;
    if (booking_ref && typeof booking_ref === 'string') {
        const booking = await db.prepare('SELECT id FROM bookings WHERE booking_ref = ?').get(booking_ref.trim());
        if (booking) bookingId = booking.id;
    }

    const stmt = db.prepare(`
        INSERT INTO reviews (booking_id, customer_name, event_type, rating, title, comment, image_url, status, is_featured)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0)
    `);
    const result = await stmt.run(bookingId, cleanName, cleanEvent, numericRating, cleanTitle, cleanComment, image_url || null);
    return res.status(201).json({
        id: Number(result.lastInsertRowid),
        message: 'Thank you for your feedback! Your review will be visible once approved by the studio.'
    });
});

// GET /api/reviews/admin - All reviews for admin moderation (supports optional pagination)
router.get('/admin', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    res.set('Cache-Control', NO_CACHE);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset = (page - 1) * limit;
    const reviews = await db.prepare('SELECT * FROM reviews ORDER BY id DESC LIMIT ? OFFSET ?').all(limit, offset);
    return res.json({ reviews, page, limit });
});

// PATCH /api/reviews/admin/:id - Approve, hide, edit, feature, or reply
router.patch('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid review ID.' });
    const { status, is_featured, reply, customer_name, event_type, rating, comment } = req.body || {};
    if (status !== undefined && !['pending', 'approved', 'hidden', 'rejected'].includes(status)) {
        return res.status(400).json({ error: 'Invalid review status.' });
    }
    if (rating !== undefined && (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 5)) {
        return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    }
    const existing = await db.prepare('SELECT id, status, approved_at FROM reviews WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Review not found.' });

    const cleanReply = reply !== undefined ? (reply === null ? null : sanitizeText(String(reply), 1000)) : undefined;
    const cleanName = customer_name !== undefined ? sanitizeText(String(customer_name), 80) : undefined;
    const cleanEvent = event_type !== undefined ? sanitizeText(String(event_type), 80) : undefined;
    const cleanComment = comment !== undefined ? sanitizeText(String(comment), 1500) : undefined;
    const becameApproved = status === 'approved' && (existing.status !== 'approved' || !existing.approved_at);

    await db.prepare(`
        UPDATE reviews
        SET status = COALESCE(?, status),
            is_featured = COALESCE(?, is_featured),
            reply = COALESCE(?, reply),
            customer_name = COALESCE(?, customer_name),
            event_type = COALESCE(?, event_type),
            rating = COALESCE(?, rating),
            comment = COALESCE(?, comment),
            approved_at = CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE approved_at END
        WHERE id = ?
    `).run(
        status ?? null,
        is_featured !== undefined ? (is_featured ? 1 : 0) : null,
        cleanReply !== undefined ? cleanReply : null,
        cleanName || null,
        cleanEvent || null,
        rating !== undefined ? Number(rating) : null,
        cleanComment || null,
        becameApproved ? 1 : 0,
        req.params.id
    );
    emitPublicEvent('reviews:updated', { action: 'updated', id, ts: Date.now() });
    return res.json({ message: 'Review updated successfully.' });
});

// DELETE /api/reviews/admin/:id - Delete review
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid review ID.' });
    const existing = await db.prepare('SELECT id FROM reviews WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Review not found.' });
    await db.prepare('DELETE FROM reviews WHERE id = ?').run(id);
    emitPublicEvent('reviews:updated', { action: 'deleted', id, ts: Date.now() });
    return res.json({ message: 'Review deleted successfully.' });
});

module.exports = router;
