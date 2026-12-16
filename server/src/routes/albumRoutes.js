const { Router } = require("express");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { deleteMedia } = require("../services/cloudinaryService");
const { emitPublicEvent } = require("../services/notificationService");

const router = Router();
const NO_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

function validHttpUrl(url) {
  if (!url) return true;
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function attachAlbumImages(albums) {
  if (!albums.length) return [];
  const ids = albums.map((a) => a.id);
  const marks = ids.map(() => '?').join(',');
  const images = await db.prepare(
    `SELECT id, album_id, image_url, public_id, caption, display_order, created_at
     FROM album_images WHERE album_id IN (${marks})
     ORDER BY display_order ASC, id ASC`
  ).all(...ids);

  const byAlbum = new Map();
  for (const img of images) {
    if (!byAlbum.has(img.album_id)) byAlbum.set(img.album_id, []);
    byAlbum.get(img.album_id).push(img);
  }
  return albums.map((album) => {
    const albumImgs = byAlbum.get(album.id) || [];
    return { ...album, image_count: albumImgs.length, images: albumImgs };
  });
}

// GET /api/albums - Public active wedding albums sorted by latest publication timestamp first
router.get('/', async (_req, res) => {
  res.set('Cache-Control', NO_CACHE);
  const albums = await db.prepare(
    `SELECT id, title, category, event_date, description, cover_image_url, external_url, is_active, display_order, published_at, created_at
     FROM albums
     WHERE is_active = 1
     ORDER BY COALESCE(published_at, created_at) DESC, id DESC`
  ).all();
  const enriched = await attachAlbumImages(albums);
  return res.json({ albums: enriched });
});

// GET /api/albums/admin/all - All albums for admin management
router.get('/admin/all', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
  res.set('Cache-Control', NO_CACHE);
  const albums = await db.prepare('SELECT * FROM albums ORDER BY display_order ASC, id DESC').all();
  const enriched = await attachAlbumImages(albums);
  return res.json({ albums: enriched });
});

// GET /api/albums/:id - Public single active album
router.get('/:id', async (req, res) => {
  res.set('Cache-Control', NO_CACHE);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid album ID.' });
  const album = await db.prepare(
    'SELECT id, title, category, event_date, description, cover_image_url, external_url, is_active, display_order, created_at FROM albums WHERE id = ? AND is_active = 1'
  ).get(id);
  if (!album) return res.status(404).json({ error: 'Album not found.' });
  const [enriched] = await attachAlbumImages([album]);
  return res.json({ album: enriched });
});

// POST /api/albums/admin - Create a new album
router.post('/admin', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { title, category, event_date, description, cover_image_url, cover_public_id, external_url, is_active = 1, display_order } = req.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Album title is required.' });
  }
  if (external_url && !validHttpUrl(external_url)) {
    return res.status(400).json({ error: 'External album URL must start with http:// or https://.' });
  }
  const activeFlag = is_active === 0 || is_active === false ? 0 : 1;
  let orderVal = Number(display_order);
  if (!Number.isInteger(orderVal)) {
    const maxRow = await db.prepare('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM albums').get();
    orderVal = Number(maxRow?.max_order || 0) + 1;
  }

  const result = await db.prepare(`
    INSERT INTO albums (title, category, event_date, description, cover_image_url, cover_public_id, external_url, is_active, display_order, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END)
  `).run(
    title.trim().slice(0, 160),
    category ? String(category).trim().slice(0, 80) : 'Wedding',
    event_date ? String(event_date).trim().slice(0, 40) : null,
    description ? String(description).trim().slice(0, 1000) : '',
    cover_image_url ? String(cover_image_url).trim() : null,
    cover_public_id ? String(cover_public_id).trim() : null,
    external_url ? String(external_url).trim() : null,
    activeFlag,
    orderVal,
    activeFlag
  );

  emitPublicEvent('albums:updated', { action: 'created', id: Number(result.lastInsertRowid), ts: Date.now() });
  return res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Album created successfully.' });
});

// PATCH /api/albums/admin/reorder - Reorder albums
router.patch('/admin/reorder', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isInteger(Number(id)) && Number(id) > 0)) {
    return res.status(400).json({ error: 'Valid ordered album IDs are required.' });
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.prepare('UPDATE albums SET display_order = ? WHERE id = ?').run(i + 1, Number(ids[i]));
    }
  });
  emitPublicEvent('albums:updated', { action: 'reordered', ts: Date.now() });
  return res.json({ message: 'Album display order updated.' });
});

// PATCH /api/albums/admin/:id - Update album
router.patch('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid album ID.' });
  const existing = await db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Album not found.' });

  const { title, category, event_date, description, cover_image_url, cover_public_id, external_url, is_active, display_order } = req.body || {};
  if (title !== undefined && (!title || !String(title).trim())) {
    return res.status(400).json({ error: 'Album title cannot be empty.' });
  }
  if (external_url !== undefined && external_url !== null && external_url !== '' && !validHttpUrl(external_url)) {
    return res.status(400).json({ error: 'External album URL must start with http:// or https://.' });
  }

  if (cover_public_id && existing.cover_public_id && cover_public_id !== existing.cover_public_id) {
    await deleteMedia(existing.cover_public_id, 'image').catch(() => {});
  }

  const nextActive = is_active !== undefined ? (is_active === 0 || is_active === false ? 0 : 1) : existing.is_active;
  const becamePublished = nextActive === 1 && (Number(existing.is_active) === 0 || !existing.published_at);

  await db.prepare(`
    UPDATE albums
    SET title = ?,
        category = ?,
        event_date = ?,
        description = ?,
        cover_image_url = ?,
        cover_public_id = ?,
        external_url = ?,
        is_active = ?,
        display_order = ?,
        published_at = CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE published_at END,
        updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
    WHERE id = ?
  `).run(
    title !== undefined ? String(title).trim().slice(0, 160) : existing.title,
    category !== undefined ? (String(category || 'Wedding').trim().slice(0, 80) || 'Wedding') : (existing.category || 'Wedding'),
    event_date !== undefined ? (event_date ? String(event_date).trim().slice(0, 40) : null) : (existing.event_date || null),
    description !== undefined ? String(description || '').trim().slice(0, 1000) : existing.description,
    cover_image_url !== undefined ? (cover_image_url || null) : existing.cover_image_url,
    cover_public_id !== undefined ? (cover_public_id || null) : existing.cover_public_id,
    external_url !== undefined ? (external_url ? String(external_url).trim() : null) : existing.external_url,
    nextActive,
    display_order !== undefined && Number.isInteger(Number(display_order)) ? Number(display_order) : existing.display_order,
    becamePublished ? 1 : 0,
    existing.id
  );

  emitPublicEvent('albums:updated', { action: 'updated', id: existing.id, ts: Date.now() });
  return res.json({ message: 'Album updated successfully.' });
});

// DELETE /api/albums/admin/:id - Delete album and clean up its Cloudinary assets
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid album ID.' });
  const existing = await db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Album not found.' });

  const images = await db.prepare('SELECT public_id FROM album_images WHERE album_id = ?').all(existing.id);
  if (existing.cover_public_id) {
    await deleteMedia(existing.cover_public_id, 'image').catch(() => {});
  }
  for (const img of images) {
    if (img.public_id) await deleteMedia(img.public_id, 'image').catch(() => {});
  }

  await db.prepare('DELETE FROM albums WHERE id = ?').run(existing.id);
  emitPublicEvent('albums:updated', { action: 'deleted', id: existing.id, ts: Date.now() });
  return res.json({ message: 'Album deleted successfully.' });
});

// PATCH /api/albums/admin/:id/images/reorder - Reorder photos within an album
router.patch('/admin/:id/images/reorder', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const albumId = Number(req.params.id);
  const { ids } = req.body || {};
  if (!Number.isInteger(albumId) || albumId < 1 || !Array.isArray(ids) || !ids.length || !ids.every((v) => Number.isInteger(Number(v)) && Number(v) > 0)) {
    return res.status(400).json({ error: 'Valid album ID and ordered image IDs are required.' });
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.prepare('UPDATE album_images SET display_order = ? WHERE id = ? AND album_id = ?').run(i + 1, Number(ids[i]), albumId);
    }
  });
  emitPublicEvent('albums:updated', { action: 'images_reordered', id: albumId, ts: Date.now() });
  return res.json({ message: 'Album photos reordered.' });
});

// POST /api/albums/admin/:id/images - Add uploaded images to an album
router.post('/admin/:id/images', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid album ID.' });
  const album = await db.prepare('SELECT id FROM albums WHERE id = ?').get(id);
  if (!album) return res.status(404).json({ error: 'Album not found.' });

  const rawImages = Array.isArray(req.body?.images)
    ? req.body.images
    : req.body?.image_url
      ? [{ image_url: req.body.image_url, public_id: req.body.public_id, caption: req.body.caption }]
      : [];

  if (!rawImages.length) {
    return res.status(400).json({ error: 'At least one image URL is required.' });
  }

  const maxOrderRow = await db.prepare('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM album_images WHERE album_id = ?').get(album.id);
  let nextOrder = Number(maxOrderRow?.max_order || 0);
  const insertedIds = [];

  for (const item of rawImages) {
    if (!item?.image_url || !validHttpUrl(item.image_url)) continue;
    nextOrder += 1;
    const result = await db.prepare(`
      INSERT INTO album_images (album_id, image_url, public_id, caption, display_order)
      VALUES (?, ?, ?, ?, ?)
    `).run(album.id, String(item.image_url).trim(), item.public_id || null, item.caption ? String(item.caption).trim().slice(0, 240) : null, nextOrder);
    insertedIds.push(Number(result.lastInsertRowid));
  }

  if (!insertedIds.length) {
    return res.status(400).json({ error: 'No valid images were provided.' });
  }
  emitPublicEvent('albums:updated', { action: 'images_added', id: album.id, ts: Date.now() });
  return res.status(201).json({ ids: insertedIds, message: `${insertedIds.length} image(s) added to album.` });
});

// DELETE /api/albums/admin/:id/images/:imageId - Delete one album image
router.delete('/admin/:id/images/:imageId', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const albumId = Number(req.params.id);
  const imageId = Number(req.params.imageId);
  if (!Number.isInteger(albumId) || albumId < 1 || !Number.isInteger(imageId) || imageId < 1) {
    return res.status(400).json({ error: 'Invalid album or image ID.' });
  }
  const img = await db.prepare('SELECT * FROM album_images WHERE id = ? AND album_id = ?').get(imageId, albumId);
  if (!img) return res.status(404).json({ error: 'Album image not found.' });

  if (img.public_id) {
    await deleteMedia(img.public_id, 'image').catch(() => {});
  }
  await db.prepare('DELETE FROM album_images WHERE id = ?').run(img.id);
  emitPublicEvent('albums:updated', { action: 'image_deleted', id: albumId, ts: Date.now() });
  return res.json({ message: 'Album image removed.' });
});

module.exports = router;
