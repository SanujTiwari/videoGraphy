require('express-async-errors');
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

test('private media endpoint signs authenticated Cloudinary assets and refuses legacy source URLs', async (t) => {
  const dbPath = require.resolve('../src/db/database');
  const authPath = require.resolve('../src/middleware/auth');
  const cloudPath = require.resolve('../src/services/cloudinaryService');
  const routePath = require.resolve('../src/routes/mediaRoutes');
  const saved = [dbPath, authPath, cloudPath, routePath].map((key) => require.cache[key]);
  const state = { row: null, storedSource: null, signedCalls: 0, counts: 0 };
  const fakeDb = {
    prepare(sql) {
      return {
        async get(token) {
          if (sql.includes('FROM media_deliveries')) return state.row && state.row.access_token === token ? { ...state.row } : undefined;
          return undefined;
        },
        async all() { return []; },
        async run(...args) {
          if (sql.includes('INSERT INTO media_deliveries')) {
            state.storedSource = args[4];
            state.row = {
              id: 9, title: args[1], category: args[2], media_type: args[3], file_url: args[4],
              access_token: args[5], expires_at: args[6], download_count: 0,
            };
            return { lastInsertRowid: 9 };
          }
          if (sql.includes('download_count')) { state.counts += 1; return { changes: 1 }; }
          return { changes: 1 };
        },
      };
    },
  };
  require.cache[dbPath] = { exports: { db: fakeDb } };
  require.cache[authPath] = { exports: {
    authenticateToken: (req, _res, next) => { req.user = { id: 1, role: 'owner' }; next(); },
    requireRole: () => (_req, _res, next) => next(),
  } };
  require.cache[cloudPath] = { exports: {
    uploadMedia: async (_data, options) => ({ public_id: 'private/customer_asset', resource_type: options.media_type, format: 'png' }),
    createPrivateDownloadUrl: async (asset) => { state.signedCalls += 1; assert.equal(asset.access_type, 'authenticated'); return 'https://signed.example.test/short-lived'; },
    deleteMedia: async () => true,
  } };
  delete require.cache[routePath];
  const router = require('../src/routes/mediaRoutes');
  const app = express();
  app.use(express.json());
  app.use('/api/media', router);
  const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api/media`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    [dbPath, authPath, cloudPath, routePath].forEach((key, i) => {
      delete require.cache[key];
      if (saved[i]) require.cache[key] = saved[i];
    });
  });

  await t.test('creates authenticated media and returns a short-lived signed URL only', async () => {
    const upload = await fetch(`${base}/admin`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ booking_id: 3, title: 'Album', media_type: 'image', file_data: 'data:image/png;base64,iVBORw0KGgo=' }),
    });
    assert.equal(upload.status, 201);
    const created = await upload.json();
    assert.ok(created.access_token);
    assert.match(state.storedSource, /^cloudinary-authenticated:/);
    assert.doesNotMatch(state.storedSource, /^https?:/);

    const access = await fetch(`${base}/access/${created.access_token}`);
    const result = await access.json();
    assert.equal(access.status, 200);
    assert.equal(result.media.url, 'https://signed.example.test/short-lived');
    assert.equal(Object.hasOwn(result.media, 'file_url'), false);
    assert.equal(JSON.stringify(result).includes('private/customer_asset'), false);
    assert.equal(state.signedCalls, 1);
    assert.equal(state.counts, 1);
  });

  await t.test('does not return legacy raw source URLs', async () => {
    state.row = {
      id: 10, title: 'Old album', category: 'Wedding', media_type: 'image',
      file_url: 'https://res.cloudinary.com/example/image/upload/public_asset.jpg',
      access_token: 'a'.repeat(64), expires_at: new Date(Date.now() + 60_000).toISOString(),
    };
    const response = await fetch(`${base}/access/${state.row.access_token}`);
    const body = await response.json();
    assert.equal(response.status, 410);
    assert.equal(JSON.stringify(body).includes('res.cloudinary.com'), false);
  });
});
