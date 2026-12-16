const { Router } = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { isConfigured, getCloudinaryConfig, uploadMedia, createUploadSignature, deleteMedia } = require("../services/cloudinaryService");
const { emitPublicEvent } = require("../services/notificationService");
const router = Router();
const NO_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB video upload limit
const SUPPORTED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SUPPORTED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov'
};

// GET /api/gallery - public active gallery items ordered newest published first
router.get('/', async (_req, res) => {
  res.set('Cache-Control', NO_CACHE);
  const photos = await db.prepare(
    `SELECT id, title, category, description, image_url, media_type, public_id, is_active, display_order, published_at, created_at
     FROM gallery_photos
     WHERE is_active = 1
     ORDER BY COALESCE(published_at, created_at) DESC, id DESC`
  ).all();
  return res.json({ photos });
});

// GET /api/gallery/admin/all - all gallery items (including hidden) for admin management
router.get('/admin/all', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
  res.set('Cache-Control', NO_CACHE);
  const photos = await db.prepare(
    `SELECT id, title, category, description, image_url, media_type, public_id, is_active, display_order, published_at, created_at
     FROM gallery_photos
     ORDER BY COALESCE(published_at, created_at) DESC, id DESC`
  ).all();
  return res.json({ photos });
});

// GET /api/gallery/storage-status - check if Cloudinary is active or using local fallback
router.get('/storage-status', async (_req, res) => {
  const status = await isConfigured();
  return res.json(status);
});

// POST /api/gallery/admin/upload-signature - Signed direct/chunked upload params (supports up to 100 MB videos)
router.post('/admin/upload-signature', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { category = 'Wedding', media_type = 'video', mime_type, file_size, folder_prefix = 'anmol_videography' } = req.body || {};
  if (!['image', 'video'].includes(media_type)) {
    return res.status(400).json({ error: 'Invalid media type.' });
  }
  const allowedMimes = media_type === 'video' ? SUPPORTED_VIDEO_MIMES : SUPPORTED_IMAGE_MIMES;
  if (mime_type && !allowedMimes.has(String(mime_type).toLowerCase())) {
    return res.status(400).json({
      error: media_type === 'video'
        ? 'Unsupported video format. Allowed: MP4, WebM, MOV.'
        : 'Unsupported image format. Allowed: JPG, PNG, WebP.'
    });
  }
  const safePrefix = ['anmol_videography', 'anmol_albums', 'anmol_hero_slider'].includes(folder_prefix)
    ? folder_prefix
    : 'anmol_videography';
  try {
    const sig = await createUploadSignature({ category, media_type, folderPrefix: safePrefix });
    return res.json({ ...sig });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// POST /api/gallery/admin/cleanup - Clean up orphaned Cloudinary upload if save fails/cancels
router.post('/admin/cleanup', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { public_id, media_type = 'video' } = req.body || {};
  if (!public_id || typeof public_id !== 'string' || public_id.length > 255) {
    return res.status(400).json({ error: 'Valid public_id is required.' });
  }
  const deleted = await deleteMedia(public_id, media_type === 'video' ? 'video' : 'image');
  return res.json({ deleted });
});

// POST /api/gallery/admin - upload a photo or video (supports signed direct Cloudinary upload or base64 for small images)
router.post('/admin', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { title, category, description, image_data, image_url, public_id, bytes, media_type = 'image', is_active = 1 } = req.body;
  const activeFlag = is_active === 0 || is_active === false ? 0 : 1;
  const cleanDescription = typeof description === 'string' ? description.trim().slice(0, 1000) : '';

  if (!title || (!image_data && !image_url)) {
    return res.status(400).json({ error: 'Title and media file are required' });
  }
  if (!['image', 'video'].includes(media_type)) {
    return res.status(400).json({ error: 'Choose a supported image or video type.' });
  }

  // Signed direct Cloudinary upload registration path (recommended for large videos up to 100 MB)
  if (image_url && !image_data) {
    const cloudConfig = await getCloudinaryConfig();
    if (!cloudConfig) {
      return res.status(400).json({ error: 'Cloudinary is not configured.' });
    }
    const expectedPrefix = `https://res.cloudinary.com/${cloudConfig.cloud_name}/`;
    if (typeof image_url !== 'string' || !image_url.startsWith(expectedPrefix) || !public_id || typeof public_id !== 'string') {
      return res.status(400).json({ error: 'Invalid Cloudinary media reference.' });
    }
    const result = await db.prepare(`
      INSERT INTO gallery_photos (title, category, description, image_url, media_type, public_id, is_active, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END)
    `).run(title.trim(), category || 'Wedding', cleanDescription, image_url, media_type, public_id, activeFlag, activeFlag);

    emitPublicEvent('gallery:updated', { action: 'created', id: Number(result.lastInsertRowid), ts: Date.now() });
    return res.status(201).json({
      message: `${media_type === 'video' ? 'Video' : 'Photo'} uploaded successfully!`,
      id: Number(result.lastInsertRowid),
      url: image_url,
      public_id,
      storage: 'cloudinary'
    });
  }

  const match = typeof image_data === 'string' && /^data:(image\/(?:jpeg|png|webp)|video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/]+={0,2})$/.exec(image_data);
  if (!match || !match[1].startsWith(`${media_type}/`)) {
    return res.status(400).json({ error: 'Choose a supported image or video file.' });
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return res.status(400).json({ error: 'Direct base64 upload must be no larger than 15 MB. Use signed upload for larger videos.' });
  }
  const validContent = {
    'image/jpeg': () => buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
    'image/png': () => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/webp': () => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
    'video/mp4': () => buffer.toString('ascii', 4, 8) === 'ftyp',
    'video/quicktime': () => buffer.toString('ascii', 4, 8) === 'ftyp',
    'video/webm': () => buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  };
  if (!validContent[match[1]]()) return res.status(400).json({ error: 'The file content does not match its format.' });

  const cloudStatus = await isConfigured();

  // If Cloudinary is configured, upload to Cloudinary directly!
  if (cloudStatus.isConfigured) {
    try {
      const uploadResult = await uploadMedia(image_data, {
        title,
        category: category || 'Wedding',
        media_type: media_type === 'video' ? 'video' : 'image'
      });

      const result = await db.prepare(`
        INSERT INTO gallery_photos (title, category, description, image_url, media_type, public_id, is_active, published_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END)
      `).run(
        title,
        category || 'Wedding',
        cleanDescription,
        uploadResult.url,
        uploadResult.resource_type || media_type,
        uploadResult.public_id,
        activeFlag,
        activeFlag
      );

      emitPublicEvent('gallery:updated', { action: 'created', id: Number(result.lastInsertRowid), ts: Date.now() });
      return res.status(201).json({
        message: `${media_type === 'video' ? 'Video' : 'Photo'} uploaded to Cloudinary successfully!`,
        id: Number(result.lastInsertRowid),
        url: uploadResult.url,
        public_id: uploadResult.public_id,
        storage: 'cloudinary'
      });
    } catch (err) {
      console.error('Cloudinary upload failed.');
      return res.status(500).json({ error: 'Cloudinary upload failed.' });
    }
  }

  // Fallback: local disk storage (images only)
  if (media_type === 'video') {
    return res.status(400).json({
      error: 'Video upload requires Cloudinary. Please configure your Cloudinary credentials in Settings > Cloudinary Storage.'
    });
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const fileName = `${crypto.randomBytes(8).toString('hex')}.${EXTENSIONS[match[1]] || 'jpg'}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, fileName), buffer);

  const result = await db.prepare(`
    INSERT INTO gallery_photos (title, category, description, image_url, media_type, public_id, is_active, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END)
  `).run(title, category || 'Wedding', cleanDescription, `/uploads/${fileName}`, 'image', null, activeFlag, activeFlag);

  emitPublicEvent('gallery:updated', { action: 'created', id: Number(result.lastInsertRowid), ts: Date.now() });
  return res.status(201).json({
    message: 'Photo uploaded to local storage (Configure Cloudinary in Settings for cloud backup & video support)',
    id: Number(result.lastInsertRowid),
    storage: 'local'
  });
});

// PATCH /api/gallery/admin/:id - Update title/category or replace media (cleans up old asset)
router.patch('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid media ID' });
  const existing = await db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Media not found' });

  const { title, category, description, is_active, display_order, image_url, public_id, media_type, bytes } = req.body || {};
  let nextUrl = existing.image_url;
  let nextPublicId = existing.public_id;
  let nextType = existing.media_type || 'image';

  if (image_url && public_id) {
    const cloudConfig = await getCloudinaryConfig();
    if (!cloudConfig) return res.status(400).json({ error: 'Cloudinary is not configured.' });
    const expectedPrefix = `https://res.cloudinary.com/${cloudConfig.cloud_name}/`;
    if (typeof image_url !== 'string' || !image_url.startsWith(expectedPrefix)) {
      return res.status(400).json({ error: 'Invalid Cloudinary media URL.' });
    }
    const resolvedType = media_type === 'video' ? 'video' : 'image';
    const maxBytes = resolvedType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (bytes !== undefined && (!Number.isFinite(Number(bytes)) || Number(bytes) <= 0 || Number(bytes) > maxBytes)) {
      await deleteMedia(public_id, resolvedType).catch(() => {});
      return res.status(400).json({ error: resolvedType === 'video' ? 'Video exceeds 100 MB limit.' : 'Image exceeds 15 MB limit.' });
    }
    if (existing.public_id && existing.public_id !== public_id) {
      await deleteMedia(existing.public_id, existing.media_type || 'image').catch(() => {});
    } else if (existing.image_url && existing.image_url.startsWith('/uploads/')) {
      const localFile = path.join(UPLOAD_DIR, path.basename(existing.image_url));
      if (fs.existsSync(localFile)) fs.unlinkSync(localFile);
    }
    nextUrl = image_url;
    nextPublicId = public_id;
    nextType = resolvedType;
  }

  const nextActive = is_active !== undefined ? (is_active === 0 || is_active === false ? 0 : 1) : (existing.is_active ?? 1);
  const becamePublished = nextActive === 1 && (Number(existing.is_active) === 0 || !existing.published_at);

  await db.prepare(`
    UPDATE gallery_photos
    SET title = COALESCE(?, title),
        category = COALESCE(?, category),
        description = COALESCE(?, description),
        is_active = ?,
        display_order = ?,
        published_at = CASE WHEN ? = 1 THEN to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') ELSE published_at END,
        image_url = ?,
        public_id = ?,
        media_type = ?
    WHERE id = ?
  `).run(
    title ? String(title).trim() : null,
    category ? String(category).trim() : null,
    description !== undefined ? String(description || '').trim().slice(0, 1000) : null,
    nextActive,
    display_order !== undefined && Number.isInteger(Number(display_order)) ? Number(display_order) : (existing.display_order || 0),
    becamePublished ? 1 : 0,
    nextUrl,
    nextPublicId,
    nextType,
    existing.id
  );

  emitPublicEvent('gallery:updated', { action: 'updated', id: existing.id, ts: Date.now() });
  return res.json({ message: 'Gallery item updated successfully.', image_url: nextUrl, media_type: nextType, is_active: nextActive });
});

// DELETE /api/gallery/admin/:id - Delete media from Cloudinary and database
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid media ID' });
  const photo = await db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(id);
  if (!photo) return res.status(404).json({ error: 'Media not found' });

  // If stored in Cloudinary, delete from Cloudinary
  if (photo.public_id) {
    const deleted = await deleteMedia(photo.public_id, photo.media_type || 'image');
    if (!deleted) return res.status(502).json({ error: 'Could not delete the media from Cloudinary. Please try again.' });
  }

  // If stored locally, delete local file
  if (photo.image_url && photo.image_url.startsWith('/uploads/')) {
    const file = path.join(UPLOAD_DIR, path.basename(photo.image_url));
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }

  await db.prepare('DELETE FROM gallery_photos WHERE id = ?').run(photo.id);
  emitPublicEvent('gallery:updated', { action: 'deleted', id: photo.id, ts: Date.now() });
  return res.json({ message: 'Photo/Video deleted successfully.' });
});

module.exports = router;
