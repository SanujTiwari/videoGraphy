require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';
const db = { prepare: () => ({ get: async () => ({ id: 1, role: 'owner', session_version: 0 }) }) };
require.cache[require.resolve('../src/db/database')] = { exports: { db } };
require.cache[require.resolve('../src/services/cloudinaryService')] = { exports: {
    isConfigured: async () => ({ isConfigured: false }), uploadMedia: async () => {}, deleteMedia: async () => true,
} };
const { generateToken } = require('../src/middleware/auth');
const app = express();
app.use(express.json());
app.use('/gallery', require('../src/routes/galleryRoutes'));

test('gallery upload requires authorization and valid file content', async () => {
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const url = `http://127.0.0.1:${server.address().port}/gallery/admin`;
    const token = generateToken({ id: 1, session_version: 0 });
    const upload = (image_data, authenticated) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ title: 'Test', media_type: 'image', image_data }),
    });
    try {
        assert.equal((await upload('https://example.test/image.jpg', false)).status, 401);
        assert.equal((await upload('https://example.test/image.jpg', true)).status, 400);
        assert.equal((await upload('data:image/png;base64,SGVsbG8=', true)).status, 400);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
