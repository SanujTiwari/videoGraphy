const { Router } = require("express");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { deleteMedia } = require("../services/cloudinaryService");
const { emitPublicEvent } = require("../services/notificationService");

const router = Router();
const NO_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

function parseCrop(raw) {
  if (!raw) return { x: 50, y: 50, zoom: 1, aspect: '4/3' };
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return { x: 50, y: 50, zoom: 1, aspect: '4/3' };
  }
}

function serializeSlide(row) {
  return {
    ...row,
    crop: parseCrop(row.crop_json),
  };
}

// GET /api/slider - Public active hero slides
router.get('/', async (_req, res) => {
  res.set('Cache-Control', NO_CACHE);
  res.set('Pragma', 'no-cache');
  const rows = await db.prepare(
    'SELECT id, title, subtitle, image_url, crop_json, display_order, is_active FROM hero_slides WHERE is_active = 1 ORDER BY display_order ASC, id ASC'
  ).all();
  return res.json({ slides: rows.map(serializeSlide) });
});

// GET /api/slider/admin/all - All hero slides for admin management
router.get('/admin/all', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
  res.set('Cache-Control', NO_CACHE);
  const rows = await db.prepare('SELECT * FROM hero_slides ORDER BY display_order ASC, id ASC').all();
  return res.json({ slides: rows.map(serializeSlide) });
});

function validSlideImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// POST /api/slider/admin - Create hero slide
router.post('/admin', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { title, subtitle, image_url, public_id, crop, display_order, is_active = 1 } = req.body || {};
  if (!validSlideImageUrl(image_url)) {
    return res.status(400).json({ error: 'A valid http(s) slide image URL is required.' });
  }
  const activeFlag = is_active === 0 || is_active === false ? 0 : 1;
  let orderVal = Number(display_order);
  if (!Number.isInteger(orderVal)) {
    const maxRow = await db.prepare('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM hero_slides').get();
    orderVal = Number(maxRow?.max_order || 0) + 1;
  }

  const cropJson = JSON.stringify(parseCrop(crop));
  const result = await db.prepare(`
    INSERT INTO hero_slides (title, subtitle, image_url, public_id, crop_json, display_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    title ? String(title).trim().slice(0, 140) : '',
    subtitle ? String(subtitle).trim().slice(0, 240) : '',
    image_url.trim(),
    public_id ? String(public_id).trim() : null,
    cropJson,
    orderVal,
    activeFlag
  );

  emitPublicEvent('slider:updated', { action: 'created', id: Number(result.lastInsertRowid), ts: Date.now() });
  return res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Hero slide added successfully.' });
});

// PATCH /api/slider/admin/reorder - Reorder hero slides
router.patch('/admin/reorder', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isInteger(Number(id)) && Number(id) > 0)) {
    return res.status(400).json({ error: 'Valid ordered slide IDs are required.' });
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.prepare('UPDATE hero_slides SET display_order = ? WHERE id = ?').run(i + 1, Number(ids[i]));
    }
  });
  emitPublicEvent('slider:updated', { action: 'reordered', ts: Date.now() });
  return res.json({ message: 'Hero slider order updated.' });
});

// PATCH /api/slider/admin/:id - Update hero slide info, crop, or active status
router.patch('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid slide ID.' });
  const existing = await db.prepare('SELECT * FROM hero_slides WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Hero slide not found.' });

  const { title, subtitle, image_url, public_id, crop, is_active, display_order } = req.body || {};
  if (image_url !== undefined && image_url !== null && image_url !== '' && !validSlideImageUrl(image_url)) {
    return res.status(400).json({ error: 'Invalid slide image URL.' });
  }
  const nextCropJson = crop !== undefined ? JSON.stringify(parseCrop(crop)) : existing.crop_json;

  await db.prepare(`
    UPDATE hero_slides
    SET title = ?,
        subtitle = ?,
        image_url = ?,
        public_id = ?,
        crop_json = ?,
        is_active = ?,
        display_order = ?,
        updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
    WHERE id = ?
  `).run(
    title !== undefined ? String(title || '').trim().slice(0, 140) : existing.title,
    subtitle !== undefined ? String(subtitle || '').trim().slice(0, 240) : existing.subtitle,
    image_url !== undefined && image_url ? String(image_url).trim() : existing.image_url,
    public_id !== undefined ? (public_id || null) : existing.public_id,
    nextCropJson,
    is_active !== undefined ? (is_active === 0 || is_active === false ? 0 : 1) : existing.is_active,
    display_order !== undefined && Number.isInteger(Number(display_order)) ? Number(display_order) : existing.display_order,
    existing.id
  );

  emitPublicEvent('slider:updated', { action: 'updated', id: existing.id, ts: Date.now() });
  return res.json({ message: 'Hero slide updated successfully.' });
});

// DELETE /api/slider/admin/:id - Remove hero slide (deletes Cloudinary asset only if not shared with gallery_photos)
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid slide ID.' });
  const existing = await db.prepare('SELECT * FROM hero_slides WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Hero slide not found.' });

  if (existing.public_id) {
    const sharedGallery = await db.prepare('SELECT id FROM gallery_photos WHERE public_id = ? LIMIT 1').get(existing.public_id);
    const sharedSlide = await db.prepare('SELECT id FROM hero_slides WHERE public_id = ? AND id != ? LIMIT 1').get(existing.public_id, existing.id);
    if (!sharedGallery && !sharedSlide) {
      await deleteMedia(existing.public_id, 'image').catch(() => {});
    }
  }

  await db.prepare('DELETE FROM hero_slides WHERE id = ?').run(existing.id);
  emitPublicEvent('slider:updated', { action: 'deleted', id: existing.id, ts: Date.now() });
  return res.json({ message: 'Hero slide removed successfully.' });
});

module.exports = router;
