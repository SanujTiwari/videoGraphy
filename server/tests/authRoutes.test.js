require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';
const owner = { id: 1, email: 'owner@example.test', backup_email: null, role: 'owner', full_name: 'Owner', session_version: 0 };
const db = {
    transaction: (callback) => callback(db),
    prepare(sql) {
        return {
            async get() {
                if (sql.includes('pg_advisory_xact_lock')) return {};
                if (sql.includes('FROM users')) return owner;
                return undefined;
            },
        };
    },
};
require.cache[require.resolve('../src/db/database')] = { exports: { db } };
require.cache[require.resolve('../src/services/otpService')] = { exports: {
    sendOtp: async () => ({}), checkOtp: async () => ({ ok: true }),
} };
require.cache[require.resolve('../src/services/notificationService')] = { exports: { disconnectManagers() {} } };
const { generateToken } = require('../src/middleware/auth');
const app = express();
app.use(express.json());
app.use('/api/auth', require('../src/routes/authRoutes'));
app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));

test('email-only routes and session revocation', async () => {
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const url = `http://127.0.0.1:${server.address().port}/api/auth`;
    const post = (path, body, token) => fetch(url + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
    });
    try {
        assert.equal((await post('/user/send-otp', { mobile: '9876543210' })).status, 400);
        assert.equal((await post('/user/verify-otp', { email: owner.email, otp: '123456' })).status, 403);
        assert.equal((await post('/admin/change-email', { field: 'email', new_email: 'new@example.test' })).status, 401);
        const token = generateToken({ id: owner.id, session_version: 0 });
        assert.equal((await fetch(url + '/me', { headers: { Authorization: `Bearer ${token}` } })).status, 200);
        owner.session_version++;
        assert.equal((await fetch(url + '/me', { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
