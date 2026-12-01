require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';

test('customer signup, login, forgot/reset password, and strict admin login', async (t) => {
  const dbPath = require.resolve('../src/db/database');
  const resendClientPath = require.resolve('../src/services/resendClient');
  const notifPath = require.resolve('../src/services/notificationService');
  const routesPath = require.resolve('../src/routes/authRoutes');
  const authMwPath = require.resolve('../src/middleware/auth');

  const orig = {
    db: require.cache[dbPath],
    resendClient: require.cache[resendClientPath],
    notif: require.cache[notifPath],
    routes: require.cache[routesPath],
  };

  const state = {
    users: [
      {
        id: 1,
        email: 'owner@studio.test',
        backup_email: null,
        password_hash: bcrypt.hashSync('OwnerPass123!', 4),
        full_name: 'Studio Owner',
        mobile: '',
        role: 'owner',
        permissions: JSON.stringify(['all']),
        session_version: 0,
      },
    ],
    resetTokens: [],
    linkedBookings: [],
    sentEmails: [],
    failEmail: false,
  };

  const fakeDb = {
    async transaction(cb) { return cb(fakeDb); },
    prepare(sql) {
      return {
        async get(...args) {
          if (sql.includes('pg_advisory_xact_lock')) return {};
          if (sql.includes('SELECT id FROM users WHERE (LOWER(email)')) {
            return state.users.find((u) => u.email === args[0] || u.backup_email === args[1]);
          }
          if (sql.includes('FROM users') && sql.includes("role IN ('owner', 'manager')")) {
            return state.users.find((u) => ['owner', 'manager'].includes(u.role) && (u.email === args[0] || u.backup_email === args[1]));
          }
          if (sql.includes('FROM users WHERE LOWER(email) = ? OR LOWER(backup_email)')) {
            return state.users.find((u) => u.email === args[0] || u.backup_email === args[1]);
          }
          if (sql.includes('FROM users WHERE LOWER(email) = ?')) {
            return state.users.find((u) => u.email === args[0]);
          }
          if (sql.includes('FROM users WHERE id = ?')) {
            return state.users.find((u) => u.id === args[0]);
          }
          if (sql.includes('UPDATE password_reset_tokens') && sql.includes('RETURNING user_id')) {
            const [now, hash, expiry] = args;
            const row = state.resetTokens.find((r) => r.token_hash === hash && r.used_at === null && r.expires_at > expiry);
            if (!row) return undefined;
            row.used_at = now;
            return { user_id: row.user_id };
          }
          return undefined;
        },
        async run(...args) {
          if (sql.includes('INSERT INTO users')) {
            const user = {
              id: state.users.length + 1,
              email: args[0],
              password_hash: args[1],
              full_name: args[2],
              mobile: args[3],
              role: 'customer',
              permissions: args[4],
              session_version: 0,
              backup_email: null,
            };
            state.users.push(user);
            return { lastInsertRowid: user.id, changes: 1 };
          }
          if (sql.includes('UPDATE bookings SET customer_id')) {
            state.linkedBookings.push({ customer_id: args[0], email: args[1] });
            return { changes: 1 };
          }
          if (sql.includes('DELETE FROM password_reset_tokens WHERE user_id')) {
            state.resetTokens = state.resetTokens.filter((r) => !(r.user_id === args[0] && r.used_at === null));
            return { changes: 1 };
          }
          if (sql.includes('DELETE FROM password_reset_tokens WHERE id')) {
            state.resetTokens = state.resetTokens.filter((r) => r.id !== args[0]);
            return { changes: 1 };
          }
          if (sql.includes('INSERT INTO password_reset_tokens')) {
            const row = { id: state.resetTokens.length + 1, user_id: args[0], token_hash: args[1], expires_at: args[2], used_at: null, created_at: args[3] };
            state.resetTokens.push(row);
            return { lastInsertRowid: row.id, changes: 1 };
          }
          if (sql.includes('UPDATE users SET password_hash = ?, session_version = session_version + 1')) {
            const u = state.users.find((x) => x.id === args[1]);
            if (u) { u.password_hash = args[0]; u.session_version += 1; }
            return { changes: 1 };
          }
          return { changes: 1 };
        },
      };
    },
  };

  require.cache[dbPath] = { exports: { db: fakeDb } };
  require.cache[resendClientPath] = {
    exports: {
      async sendResendEmail(payload) {
        if (state.failEmail) return { ok: false, status: 503, safeMessage: 'Email provider delivery failed.' };
        state.sentEmails.push(payload);
        return { ok: true, id: 'mock-id' };
      },
    },
  };
  require.cache[notifPath] = { exports: { disconnectManagers() {} } };
  delete require.cache[authMwPath];
  delete require.cache[routesPath];

  const { requireRole, authenticateToken } = require('../src/middleware/auth');
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/authRoutes'));
  app.get('/api/admin-only', authenticateToken, requireRole(['owner', 'manager']), (_req, res) => res.json({ ok: true }));

  const server = await new Promise((resolve) => {
    const inst = app.listen(0, '127.0.0.1', () => resolve(inst));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body, token) => fetch(`${baseUrl}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    delete require.cache[routesPath];
    delete require.cache[authMwPath];
    if (orig.db) require.cache[dbPath] = orig.db;
    else delete require.cache[dbPath];
    if (orig.resendClient) require.cache[resendClientPath] = orig.resendClient;
    else delete require.cache[resendClientPath];
    if (orig.notif) require.cache[notifPath] = orig.notif;
    else delete require.cache[notifPath];
  });

  // 1. Customer signup, password hashing, duplicate email prevention, role forced to customer
  const regRes = await post('/api/auth/register', {
    full_name: 'Alice Customer',
    email: 'alice@example.test',
    password: 'Password123!',
    confirm_password: 'Password123!',
    role: 'owner', // must be ignored server-side
  });
  assert.equal(regRes.status, 201);
  const regBody = await regRes.json();
  assert.equal(regBody.user.role, 'customer');
  assert.ok(regBody.token);
  const savedAlice = state.users.find((u) => u.email === 'alice@example.test');
  assert.notEqual(savedAlice.password_hash, 'Password123!');
  assert.equal(bcrypt.compareSync('Password123!', savedAlice.password_hash), true);
  assert.equal(state.linkedBookings.length, 1);

  const dupRes = await post('/api/auth/register', {
    full_name: 'Alice Dup',
    email: 'alice@example.test',
    password: 'Password123!',
    confirm_password: 'Password123!',
  });
  assert.equal(dupRes.status, 409);

  // 2. Customer login (correct & incorrect password)
  const badLogin = await post('/api/auth/login', { email: 'alice@example.test', password: 'WrongPassword!' });
  assert.equal(badLogin.status, 401);
  const okLogin = await post('/api/auth/login', { email: 'alice@example.test', password: 'Password123!', remember_me: true });
  assert.equal(okLogin.status, 200);
  const customerToken = (await okLogin.json()).token;

  // 6. Customer cannot access admin APIs
  const forbiddenAdmin = await fetch(`${baseUrl}/api/admin-only`, {
    headers: { Authorization: `Bearer ${customerToken}` },
  });
  assert.equal(forbiddenAdmin.status, 403);

  // 4 & 5. Admin login strict email restriction
  const custAsAdmin = await post('/api/auth/admin/login', { email: 'alice@example.test', password: 'Password123!' });
  assert.equal(custAsAdmin.status, 403);
  const unknownAsAdmin = await post('/api/auth/admin/login', { email: 'hacker@example.test', password: 'OwnerPass123!' });
  assert.equal(unknownAsAdmin.status, 403);
  const badAdminPw = await post('/api/auth/admin/login', { email: 'owner@studio.test', password: 'Wrong!' });
  assert.equal(badAdminPw.status, 401);
  const okAdmin = await post('/api/auth/admin/login', { email: 'owner@studio.test', password: 'OwnerPass123!' });
  assert.equal(okAdmin.status, 200);

  // 3. Forgot password & reset password flow (single-use + session revocation)
  const forgotRes = await post('/api/auth/forgot-password', { email: 'alice@example.test' });
  assert.equal(forgotRes.status, 200);
  assert.equal(state.sentEmails.length, 1);
  const resetToken = state.sentEmails[0].text.match(/token=([a-f0-9]+)/)[1];

  const resetRes = await post('/api/auth/reset-password', {
    token: resetToken,
    password: 'NewPassword456!',
    confirm_password: 'NewPassword456!',
  });
  assert.equal(resetRes.status, 200);

  // Reusing the same reset token must fail
  const reuseRes = await post('/api/auth/reset-password', {
    token: resetToken,
    password: 'AnotherPassword789!',
    confirm_password: 'AnotherPassword789!',
  });
  assert.equal(reuseRes.status, 400);

  // Old customer token was revoked by session_version increment
  assert.equal((await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${customerToken}` } })).status, 401);

  // Login with new password succeeds
  const newLogin = await post('/api/auth/login', { email: 'alice@example.test', password: 'NewPassword456!' });
  assert.equal(newLogin.status, 200);

  // Obsolete OTP routes are gone
  assert.equal((await post('/api/auth/user/send-otp', { email: 'alice@example.test' })).status, 404);
});
