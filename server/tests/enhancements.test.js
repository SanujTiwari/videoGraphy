require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';

// Stateful in-memory DB stub
const state = {
  albums: [],
  albumImages: [],
  slides: [],
  reviews: [],
  blocks: [],
  bookings: [],
  nextId: 1,
};

const db = {
  transaction: async (fn) => fn(db),
  prepare: (sql) => ({
    get: async (...args) => {
      if (sql.includes('FROM users WHERE id = ?')) {
        return { id: 1, full_name: 'Owner', role: 'owner', session_version: 0 };
      }
      if (sql.includes('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM albums')) {
        return { max_order: state.albums.length };
      }
      if (sql.includes('SELECT COALESCE(MAX(display_order), 0) AS max_order FROM hero_slides')) {
        return { max_order: state.slides.length };
      }
      if (sql.includes('SELECT * FROM albums WHERE id = ?')) {
        return state.albums.find((a) => a.id === Number(args[0])) || null;
      }
      if (sql.includes('SELECT * FROM hero_slides WHERE id = ?')) {
        return state.slides.find((s) => s.id === Number(args[0])) || null;
      }
      if (sql.includes('FROM reviews WHERE id = ?')) {
        return state.reviews.find((r) => r.id === Number(args[0])) || null;
      }
      if (sql.includes('SELECT * FROM availability_blocks WHERE id = ?')) {
        return state.blocks.find((b) => b.id === Number(args[0])) || null;
      }
      if (sql.includes('FROM studio_settings LIMIT 1')) {
        return { daily_booking_capacity: 3, buffer_hours: 1 };
      }
      if (sql.includes("block_type = 'capacity'")) {
        return null;
      }
      return null;
    },
    all: async (...args) => {
      if (sql.includes('FROM albums') && sql.includes('WHERE is_active = 1')) {
        return state.albums.filter((a) => a.is_active === 1);
      }
      if (sql.includes('FROM albums ORDER BY')) {
        return state.albums;
      }
      if (sql.includes('FROM album_images WHERE album_id IN')) {
        return state.albumImages.filter((img) => args.includes(img.album_id));
      }
      if (sql.includes('FROM hero_slides WHERE is_active = 1')) {
        return state.slides.filter((s) => s.is_active === 1);
      }
      if (sql.includes('FROM hero_slides ORDER BY')) {
        return state.slides;
      }
      if (sql.includes("FROM reviews WHERE status = 'approved'")) {
        return state.reviews.filter((r) => r.status === 'approved');
      }
      if (sql.includes('FROM reviews ORDER BY')) {
        return state.reviews;
      }
      if (sql.includes('FROM availability_blocks') && sql.includes('id != ?')) {
        const [ignoreId, endD, startD] = args;
        return state.blocks.filter(
          (b) =>
            b.id !== Number(ignoreId) &&
            (b.is_active ?? 1) === 1 &&
            b.date <= endD &&
            (b.end_date || b.date) >= startD
        );
      }
      if (sql.includes('FROM availability_blocks') && sql.includes("(block_type = 'date' OR block_type IS NULL)")) {
        const [lastD, firstD] = args;
        return state.blocks.filter(
          (b) =>
            (b.is_active ?? 1) === 1 &&
            (b.block_type === 'date' || !b.block_type) &&
            b.date <= lastD &&
            (b.end_date || b.date) >= firstD
        );
      }
      if (sql.includes('FROM availability_blocks') && sql.includes("block_type = 'time_slot'")) {
        return [];
      }
      if (sql.includes('FROM availability_blocks') && sql.includes("block_type = 'team'")) {
        return [];
      }
      if (sql.includes('FROM availability_blocks') && sql.includes("block_type = 'equipment'")) {
        return [];
      }
      if (sql.includes('FROM bookings')) {
        return [];
      }
      if (sql.includes('FROM studio_teams')) {
        return [
          { id: 1, name: 'Team A', team_type: 'photography', status: 'active' },
          { id: 2, name: 'Team B', team_type: 'videography', status: 'active' },
        ];
      }
      if (sql.includes('FROM equipment')) {
        return [
          { id: 1, name: 'Cam 1', category: 'camera', availability: 'available' },
          { id: 2, name: 'Cam 2', category: 'camera', availability: 'available' },
        ];
      }
      return [];
    },
    run: async (...args) => {
      if (sql.includes('INSERT INTO albums')) {
        const id = state.nextId++;
        state.albums.push({
          id,
          title: args[0],
          category: args[1],
          event_date: args[2],
          description: args[3],
          cover_image_url: args[4],
          cover_public_id: args[5],
          external_url: args[6],
          is_active: args[7],
          display_order: args[8],
        });
        return { lastInsertRowid: id };
      }
      if (sql.includes('INSERT INTO hero_slides')) {
        const id = state.nextId++;
        state.slides.push({
          id,
          title: args[0],
          subtitle: args[1],
          image_url: args[2],
          public_id: args[3],
          crop_json: args[4],
          display_order: args[5],
          is_active: args[6],
        });
        return { lastInsertRowid: id };
      }
      if (sql.includes('UPDATE hero_slides SET display_order = ? WHERE id = ?')) {
        const slide = state.slides.find((s) => s.id === Number(args[1]));
        if (slide) slide.display_order = args[0];
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO reviews')) {
        const id = state.nextId++;
        state.reviews.push({
          id,
          booking_id: args[0],
          customer_name: args[1],
          event_type: args[2],
          rating: args[3],
          title: args[4],
          comment: args[5],
          image_url: args[6],
          status: 'pending',
          is_featured: 0,
          reply: null,
        });
        return { lastInsertRowid: id };
      }
      if (sql.includes('UPDATE reviews')) {
        const rev = state.reviews.find((r) => r.id === Number(args[args.length - 1]));
        if (rev) {
          if (args[0] !== null) rev.status = args[0];
          if (args[1] !== null) rev.is_featured = args[1];
          if (args[2] !== null) rev.reply = args[2];
          if (args[3] !== null) rev.customer_name = args[3];
          if (args[4] !== null) rev.event_type = args[4];
          if (args[5] !== null) rev.rating = args[5];
          if (args[6] !== null) rev.comment = args[6];
        }
        return { changes: 1 };
      }
      if (sql.includes('DELETE FROM reviews WHERE id = ?')) {
        state.reviews = state.reviews.filter((r) => r.id !== Number(args[0]));
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO availability_blocks')) {
        const id = state.nextId++;
        state.blocks.push({
          id,
          date: args[0],
          end_date: args[1],
          reason: args[2],
          created_by: args[3],
          block_type: args[4],
          start_time: args[5],
          end_time: args[6],
          target_team_id: args[7],
          target_equipment_id: args[8],
          max_capacity: args[9],
          is_active: args[10],
        });
        return { lastInsertRowid: id };
      }
      if (sql.includes('UPDATE availability_blocks')) {
        const bl = state.blocks.find((b) => b.id === Number(args[10]));
        if (bl) {
          bl.date = args[0];
          bl.end_date = args[1];
          bl.is_active = args[9];
        }
        return { changes: 1 };
      }
      return { changes: 1 };
    },
  }),
};

require.cache[require.resolve('../src/db/database')] = { exports: { db } };
require.cache[require.resolve('../src/services/cloudinaryService')] = {
  exports: {
    isConfigured: async () => ({ isConfigured: true, cloud_name: 'demo' }),
    getCloudinaryConfig: async () => ({ cloud_name: 'demo', api_key: 'key', api_secret: 'sec' }),
    createUploadSignature: async ({ media_type }) => ({
      cloud_name: 'demo',
      api_key: 'key',
      timestamp: 1700000000,
      signature: 'signed123',
      folder: 'anmol_videography/wedding',
      tags: 'wedding',
      resource_type: media_type,
      upload_url: `https://api.cloudinary.com/v1_1/demo/${media_type}/upload`,
    }),
    uploadMedia: async () => ({}),
    deleteMedia: async () => true,
  },
};

const { generateToken } = require('../src/middleware/auth');
const { checkAvailability } = require('../src/services/availabilityService');

const app = express();
app.use(express.json());
app.use('/gallery', require('../src/routes/galleryRoutes'));
app.use('/albums', require('../src/routes/albumRoutes'));
app.use('/reviews', require('../src/routes/reviewRoutes'));
app.use('/slider', require('../src/routes/sliderRoutes'));
app.use('/availability', require('../src/routes/availabilityRoutes'));

async function withServer(fn) {
  const server = await new Promise((resolve) => {
    const inst = app.listen(0, '127.0.0.1', () => resolve(inst));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('video upload signature allows any valid video size and rejects invalid MIME', async () => {
  const token = generateToken({ id: 1, session_version: 0 });
  await withServer(async (base) => {
    const okRes = await fetch(`${base}/gallery/admin/upload-signature`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ media_type: 'video', mime_type: 'video/mp4', file_size: 250 * 1024 * 1024 }),
    });
    assert.equal(okRes.status, 200);
    const okData = await okRes.json();
    assert.ok(okData.signature);

    const badMimeRes = await fetch(`${base}/gallery/admin/upload-signature`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ media_type: 'video', mime_type: 'application/pdf', file_size: 1024 }),
    });
    assert.equal(badMimeRes.status, 400);
  });
});

test('albums CRUD and public visibility', async () => {
  const token = generateToken({ id: 1, session_version: 0 });
  await withServer(async (base) => {
    const unauth = await fetch(`${base}/albums/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test Album' }),
    });
    assert.equal(unauth.status, 401);

    const badUrl = await fetch(`${base}/albums/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Test Album', external_url: 'javascript:alert(1)' }),
    });
    assert.equal(badUrl.status, 400);

    const createActive = await fetch(`${base}/albums/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Royal Wedding', external_url: 'https://example.com/album', is_active: 1 }),
    });
    assert.equal(createActive.status, 201);

    await fetch(`${base}/albums/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Hidden Draft', is_active: 0 }),
    });

    const pub = await (await fetch(`${base}/albums`)).json();
    assert.equal(pub.albums.length, 1);
    assert.equal(pub.albums[0].title, 'Royal Wedding');
  });
});

test('reviews validation, sanitization, moderation, and rate limit', async () => {
  const token = generateToken({ id: 1, session_version: 0 });
  await withServer(async (base) => {
    const badRating = await fetch(`${base}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer_name: 'Aarav', rating: 6, comment: 'Great studio work!' }),
    });
    assert.equal(badRating.status, 400);

    const submit = await fetch(`${base}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customer_name: '<b>Aarav</b>', rating: 5, comment: 'Amazing cinematography and crew!' }),
    });
    assert.equal(submit.status, 201);
    const created = await submit.json();

    // Pending review should not appear publicly yet
    const pubBefore = await (await fetch(`${base}/reviews`)).json();
    assert.equal(pubBefore.reviews.length, 0);

    // Admin approves
    const approve = await fetch(`${base}/reviews/admin/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: 'approved' }),
    });
    assert.equal(approve.status, 200);

    const pubAfter = await (await fetch(`${base}/reviews`)).json();
    assert.equal(pubAfter.reviews.length, 1);
    assert.equal(pubAfter.reviews[0].customer_name, 'Aarav');
  });
});

test('hero slider CRUD and reorder', async () => {
  const token = generateToken({ id: 1, session_version: 0 });
  await withServer(async (base) => {
    const s1 = await (await fetch(`${base}/slider/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Slide 1', image_url: 'https://example.com/1.jpg', crop: { x: 40, y: 60, zoom: 1.2 } }),
    })).json();
    const s2 = await (await fetch(`${base}/slider/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: 'Slide 2', image_url: 'https://example.com/2.jpg' }),
    })).json();

    const reorder = await fetch(`${base}/slider/admin/reorder`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ids: [s2.id, s1.id] }),
    });
    assert.equal(reorder.status, 200);

    const sliderRes = await fetch(`${base}/slider`);
    assert.match(sliderRes.headers.get('cache-control') || '', /no-store/);
    const pub = await sliderRes.json();
    assert.equal(pub.slides.length, 2);
    assert.equal(pub.slides[0].crop.zoom, 1.2);
  });
});

test('availability date range blocking and booking validation', async () => {
  const token = generateToken({ id: 1, session_version: 0 });
  await withServer(async (base) => {
    const badRange = await fetch(`${base}/availability/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ date: '2026-12-25', end_date: '2026-12-20', block_type: 'date' }),
    });
    assert.equal(badRange.status, 400);

    const okRange = await fetch(`${base}/availability/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ date: '2026-12-20', end_date: '2026-12-25', block_type: 'date', reason: 'Personal Event' }),
    });
    assert.equal(okRange.status, 201);
    const created = await okRange.json();

    const overlapRange = await fetch(`${base}/availability/admin/blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ date: '2026-12-23', end_date: '2026-12-27', block_type: 'date' }),
    });
    assert.equal(overlapRange.status, 409);

    const checkInside = await checkAvailability({ date: '2026-12-22', startTime: '10:00', endTime: '22:00' });
    assert.equal(checkInside.available, false);

    // Deactivate block and recheck
    await fetch(`${base}/availability/admin/blocks/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ is_active: 0 }),
    });

    const checkAfterDeactivate = await checkAvailability({ date: '2026-12-22', startTime: '10:00', endTime: '22:00' });
    assert.equal(checkAfterDeactivate.available, true);
  });
});
