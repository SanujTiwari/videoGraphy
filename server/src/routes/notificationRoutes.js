const { Router } = require("express");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const router = Router();
// GET /api/admin/notifications - Get manager notifications
router.get('/admin', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
    const notifications = await db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 50').all();
    const formatted = [];
    for (const n of notifications) {
        const deliveries = await db.prepare(`SELECT id, channel, recipient, purpose, status, attempt_count, last_error
            FROM notification_deliveries WHERE notification_id = ? ORDER BY id ASC`).all(n.id);
        formatted.push({
            ...n,
            payload: n.payload_json ? JSON.parse(n.payload_json) : null,
            deliveries,
        });
    }
    const unreadCount = await db.prepare('SELECT COUNT(*) as count FROM notifications WHERE is_read = 0').get();
    return res.json({
        unread_count: unreadCount.count,
        notifications: formatted,
    });
});
// PATCH /api/admin/notifications/:id/read - Mark notification as read
router.patch('/admin/:id/read', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
    return res.json({ message: 'Notification marked as read' });
});
// PATCH /api/admin/notifications/read-all - Mark all as read
router.patch('/admin/read-all', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
    await db.prepare('UPDATE notifications SET is_read = 1').run();
    return res.json({ message: 'All notifications marked as read' });
});
// DELETE /api/admin/notifications/:id - Delete a notification
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid notification ID.' });
    await db.prepare('DELETE FROM notifications WHERE id = ?').run(id);
    return res.json({ message: 'Notification deleted.' });
});
// This former test endpoint sent fabricated customer data to an external address.
router.post('/admin/test', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
    return res.status(410).json({ error: 'Test booking notifications are disabled. Test delivery in a separate staging environment.' });
});

module.exports = router;
