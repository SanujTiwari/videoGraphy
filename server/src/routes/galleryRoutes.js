const { Router } = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { isConfigured, uploadMedia, deleteMedia } = require("../services/cloudinaryService");
const router = Router();

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov'
};

// GET /api/gallery - media uploaded by the admin (public)
router.get('/', async (_req, res) => {
  const photos = await db.prepare('SELECT id, title, category, image_url, media_type, public_id, created_at FROM gallery_photos ORDER BY id DESC').all();
  return res.json({ photos });
});

// GET /api/gallery/storage-status - check if Cloudinary is active or using local fallback
router.get('/storage-status', async (_req, res) => {
  const status = await isConfigured();
  return res.json(status);
});

// POST /api/gallery/admin - upload a photo or video
router.post('/admin', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { title, category, image_data, media_type = 'image' } = req.body;

  if (!title || !image_data) {
    return res.status(400).json({ error: 'Title and media file are required' });
  }

  const match = typeof image_data === 'string' && /^data:(image\/(?:jpeg|png|webp)|video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/]+={0,2})$/.exec(image_data);
  if (!match || !['image', 'video'].includes(media_type) || !match[1].startsWith(`${media_type}/`)) {
    return res.status(400).json({ error: 'Choose a supported image or video file.' });
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
    return res.status(400).json({ error: 'Media must be no larger than 10 MB.' });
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
        INSERT INTO gallery_photos (title, category, image_url, media_type, public_id)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        title,
        category || 'Wedding',
        uploadResult.url,
        uploadResult.resource_type || media_type,
        uploadResult.public_id
      );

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
    INSERT INTO gallery_photos (title, category, image_url, media_type, public_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(title, category || 'Wedding', `/uploads/${fileName}`, 'image', null);

  return res.status(201).json({
    message: 'Photo uploaded to local storage (Configure Cloudinary in Settings for cloud backup & video support)',
    id: Number(result.lastInsertRowid),
    storage: 'local'
  });
});

// DELETE /api/gallery/admin/:id - Delete media from Cloudinary and database
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const photo = await db.prepare('SELECT * FROM gallery_photos WHERE id = ?').get(req.params.id);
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
  return res.json({ message: 'Media deleted successfully from gallery and storage.' });
});

module.exports = router;
