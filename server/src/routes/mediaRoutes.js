const { Router } = require('express');
const { db } = require('../db/database');
const { requireRole, authenticateToken } = require('../middleware/auth');
const { randomBytes } = require('crypto');
const { uploadMedia, createPrivateDownloadUrl, deleteMedia } = require('../services/cloudinaryService');

const router = Router();
const privateAssetMarker = 'cloudinary-authenticated:';
const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']);

function parsePrivateAsset(value) {
  if (typeof value !== 'string' || !value.startsWith(privateAssetMarker)) return null;
  try {
    const asset = JSON.parse(value.slice(privateAssetMarker.length));
    if (asset.access_type !== 'authenticated' || !asset.public_id || !asset.format || !['image', 'video'].includes(asset.resource_type)) return null;
    return asset;
  } catch {
    return null;
  }
}

function validateUpload(data, mediaType) {
  const match = typeof data === 'string' && /^data:(image\/(?:jpeg|png|webp)|video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || !allowedTypes.has(match[1]) || !match[1].startsWith(`${mediaType}/`)) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) return null;
  const valid = {
    'image/jpeg': buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
    'image/png': buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/webp': buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
    'video/mp4': buffer.toString('ascii', 4, 8) === 'ftyp',
    'video/quicktime': buffer.toString('ascii', 4, 8) === 'ftyp',
    'video/webm': buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  };
  return valid[match[1]] ? { mime: match[1] } : null;
}

// Public bearer token access returns a short-lived Cloudinary download signature,
// never the stored source URL or Cloudinary public ID.
router.get('/access/:token', async (req, res) => {
  const token = req.params.token;
  if (!/^[a-f0-9]{32,64}$/i.test(token)) return res.status(404).json({ error: 'Private gallery access link invalid or expired.' });
  const media = await db.prepare(`
    SELECT m.id, m.title, m.category, m.media_type, m.file_url, m.expires_at
    FROM media_deliveries m WHERE m.access_token = ?
  `).get(token);
  const expiry = media?.expires_at ? new Date(media.expires_at).getTime() : NaN;
  if (!media || !Number.isFinite(expiry) || expiry <= Date.now()) {
    return res.status(404).json({ error: 'Private gallery access link invalid or expired.' });
  }
  const asset = parsePrivateAsset(media.file_url);
  if (!asset) {
    return res.status(410).json({ error: 'This media item must be re-uploaded as private Cloudinary media before it can be shared securely.' });
  }
  let url;
  try {
    url = await createPrivateDownloadUrl(asset);
  } catch {
    console.error('Private media URL generation failed.');
    return res.status(503).json({ error: 'Private media is temporarily unavailable.' });
  }
  await db.prepare('UPDATE media_deliveries SET download_count = download_count + 1 WHERE id = ?').run(media.id);
  res.set('Cache-Control', 'no-store, private');
  return res.json({ media: {
    id: media.id,
    title: media.title,
    category: media.category,
    media_type: media.media_type,
    url,
    expires_at: media.expires_at,
  } });
});

router.get('/admin', authenticateToken, requireRole(['owner', 'manager']), async (_req, res) => {
  const mediaList = await db.prepare(`
    SELECT m.id, m.booking_id, m.title, m.category, m.media_type, m.access_token,
           m.expires_at, m.download_count, m.created_at,
           b.booking_ref, b.customer_name, b.event_type
    FROM media_deliveries m JOIN bookings b ON m.booking_id = b.id
    ORDER BY m.id DESC
  `).all();
  return res.json({ media_deliveries: mediaList });
});

// New private customer media is uploaded as Cloudinary authenticated content.
// Public portfolio uploads continue through /api/gallery and remain public.
router.post('/admin', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
  const { booking_id, title, category, media_type, file_data } = req.body;
  const bookingId = Number(booking_id);
  if (!Number.isInteger(bookingId) || bookingId < 1 || typeof title !== 'string' || !title.trim() ||
      !['image', 'video'].includes(media_type) || !validateUpload(file_data, media_type)) {
    return res.status(400).json({ error: 'Provide a booking, title, supported media type, and valid media file (maximum 10 MB).' });
  }

  let uploaded;
  try {
    uploaded = await uploadMedia(file_data, {
      category: category || 'Customer Delivery',
      media_type,
      access_type: 'authenticated',
    });
  } catch {
    console.error('Private Cloudinary upload failed.');
    return res.status(502).json({ error: 'Private media upload failed.' });
  }

  const accessToken = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const storedAsset = `${privateAssetMarker}${JSON.stringify({
    access_type: 'authenticated',
    public_id: uploaded.public_id,
    resource_type: uploaded.resource_type,
    format: uploaded.format,
  })}`;
  try {
    const result = await db.prepare(`
      INSERT INTO media_deliveries (booking_id, title, category, media_type, file_url, thumbnail_url, access_token, expires_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(bookingId, title.trim(), category || 'Full Event Album', media_type, storedAsset, accessToken, expiresAt);
    return res.status(201).json({
      message: 'Private media delivery created.',
      id: Number(result.lastInsertRowid),
      access_token: accessToken,
      shareable_link: `/gallery/client/${accessToken}`,
      expires_at: expiresAt,
    });
  } catch {
    await deleteMedia(uploaded.public_id, uploaded.resource_type, 'authenticated').catch(() => {});
    return res.status(500).json({ error: 'Could not save private media delivery.' });
  }
});

module.exports = router;
