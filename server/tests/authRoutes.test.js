require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';

test('admin 5-step email change workflow: YES approval, NO rejection, token security, session revocation, and delivery failure', async (t) => {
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
    owner: {
      id: 1,
      email: 'owner@studio.test',
      backup_email: null,
      password_hash: bcrypt.hashSync('AdminSecret123!', 4),
      role: 'owner',
      full_name: 'Owner',
      session_version: 0,
    },
    otherUser: { id: 2, email: 'taken@example.test', backup_email: null, role: 'customer' },
    requests: [],
    audits: [],
    emails: [],
    failEmail: false,
    failOnSecondEmail: false,
  };

  const fakeDb = {
    async transaction(cb) { return cb(fakeDb); },
    prepare(sql) {
      return {
        async get(...args) {
          if (sql.includes('pg_advisory_xact_lock')) return {};
          if (sql.includes('SELECT id, email, full_name, role, session_version FROM users WHERE id')) {
            return args[0] === 1 ? { ...state.owner } : undefined;
          }
          if (sql.includes('SELECT id FROM users WHERE (LOWER(email)')) {
            const match = [state.owner, state.otherUser].find((u) => u.email === args[0] || u.backup_email === args[1]);
            return match ? { id: match.id } : undefined;
          }
          if (sql.includes('SELECT * FROM users WHERE id = ?')) {
            return args[0] === 1 ? { ...state.owner } : undefined;
          }
          if (sql.includes('FROM admin_email_change_requests') && sql.includes('LIMIT 1')) {
            return state.requests.find((r) => r.admin_user_id === args[0] && ['pending_old_approval', 'approved_pending_new_verify'].includes(r.status));
          }
          if (sql.includes('UPDATE admin_email_change_requests') && sql.includes("SET status = 'rejected'")) {
            const [now, hash, expiry] = args;
            const row = state.requests.find((r) => r.reject_token_hash === hash && r.status === 'pending_old_approval' && r.expires_at > expiry);
            if (!row) return undefined;
            row.status = 'rejected';
            row.old_decided_at = now;
            return { ...row };
          }
          if (sql.includes('UPDATE admin_email_change_requests') && sql.includes("SET status = 'approved_pending_new_verify'")) {
            const [now, verifyHash, approveHash, expiry] = args;
            const row = state.requests.find((r) => r.approve_token_hash === approveHash && r.status === 'pending_old_approval' && r.expires_at > expiry);
            if (!row) return undefined;
            row.status = 'approved_pending_new_verify';
            row.old_decided_at = now;
            row.verify_new_token_hash = verifyHash;
            return { ...row };
          }
          if (sql.includes('UPDATE admin_email_change_requests') && sql.includes("SET status = 'completed'")) {
            const [now, verifyHash, expiry] = args;
            const row = state.requests.find((r) => r.verify_new_token_hash === verifyHash && r.status === 'approved_pending_new_verify' && r.expires_at > expiry);
            if (!row) return undefined;
            row.status = 'completed';
            row.completed_at = now;
            return { ...row };
          }
          return undefined;
        },
        async run(...args) {
          if (sql.includes('UPDATE admin_email_change_requests') && sql.includes("SET status = 'expired'")) {
            for (const r of state.requests) {
              if (r.admin_user_id === args[0] && ['pending_old_approval', 'approved_pending_new_verify'].includes(r.status) && r.expires_at <= args[1]) {
                r.status = 'expired';
              }
            }
            return { changes: 1 };
          }
          if (sql.includes('UPDATE admin_email_change_requests') && sql.includes("SET status = 'cancelled'")) {
            const r = state.requests.find((x) => x.id === args[0]);
            if (r) r.status = 'cancelled';
            return { changes: 1 };
          }
          if (sql.includes('INSERT INTO admin_email_change_requests')) {
            const row = {
              id: state.requests.length + 1,
              admin_user_id: args[0],
              old_email: args[1],
              new_email: args[2],
              approve_token_hash: args[3],
              reject_token_hash: args[4],
              verify_new_token_hash: null,
              status: 'pending_old_approval',
              expires_at: args[5],
              created_at: args[6],
            };
            state.requests.push(row);
            return { lastInsertRowid: row.id, changes: 1 };
          }
          if (sql.includes('UPDATE users SET email = ?, session_version = session_version + 1')) {
            state.owner.email = args[0];
            state.owner.session_version += 1;
            return { changes: 1 };
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            state.audits.push({ user: args[0], action: args[1], details: args[2] });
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
        if (state.failEmail) return { ok: false, status: 503, safeMessage: 'Email delivery failed.' };
        state.emails.push(payload);
        return { ok: true, id: `mail-${state.emails.length}` };
      },
    },
  };
  require.cache[notifPath] = { exports: { disconnectManagers() {} } };
  delete require.cache[authMwPath];
  delete require.cache[routesPath];

  const { generateToken } = require('../src/middleware/auth');
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../src/routes/authRoutes'));

  const server = await new Promise((resolve) => {
    const inst = app.listen(0, '127.0.0.1', () => resolve(inst));
  });
  const url = `http://127.0.0.1:${server.address().port}/api/auth`;
  const post = (p, body, token) => fetch(url + p, {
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

  const adminToken = generateToken({ id: 1, session_version: 0 });

  // Reject wrong password or already-assigned email
  assert.equal((await post('/admin/email-change/request', { new_email: 'newowner@studio.test', current_password: 'Wrong' }, adminToken)).status, 401);
  assert.equal((await post('/admin/email-change/request', { new_email: 'taken@example.test', current_password: 'AdminSecret123!' }, adminToken)).status, 409);

  // Delivery failure cancels pending request cleanly
  state.failEmail = true;
  const failedReq = await post('/admin/email-change/request', { new_email: 'newowner@studio.test', current_password: 'AdminSecret123!' }, adminToken);
  assert.equal(failedReq.status, 503);
  assert.equal(state.requests[0].status, 'cancelled');
  state.failEmail = false;

  // Step 1 & 2: Request & NO rejection
  const req1 = await post('/admin/email-change/request', { new_email: 'newowner@studio.test', current_password: 'AdminSecret123!' }, adminToken);
  assert.equal(req1.status, 200);
  const confirmMail1 = state.emails.at(-1);
  assert.deepEqual(confirmMail1.to, ['owner@studio.test']);
  assert.match(confirmMail1.text, /An attempt was made to change the administrator email address/);
  const rejectToken1 = confirmMail1.text.match(/action=reject&token=([a-f0-9]+)/)[1];
  const approveToken1 = confirmMail1.text.match(/action=approve&token=([a-f0-9]+)/)[1];

  const rejectRes = await post('/admin/email-change/respond', { action: 'reject', token: rejectToken1 });
  assert.equal(rejectRes.status, 200);
  assert.equal(state.owner.email, 'owner@studio.test');
  // Stale approve token after rejection must fail
  assert.equal((await post('/admin/email-change/respond', { action: 'approve', token: approveToken1 })).status, 400);

  // Step 1 -> YES approval -> Step 4 new-email verification -> Step 5 completion + session revocation
  const req2 = await post('/admin/email-change/request', { new_email: 'newowner@studio.test', current_password: 'AdminSecret123!' }, adminToken);
  assert.equal(req2.status, 200);
  const approveToken2 = state.emails.at(-1).text.match(/action=approve&token=([a-f0-9]+)/)[1];

  const approveRes = await post('/admin/email-change/respond', { action: 'approve', token: approveToken2 });
  assert.equal(approveRes.status, 200);
  // Email must NOT change yet before new-email verification
  assert.equal(state.owner.email, 'owner@studio.test');

  const verifyMail = state.emails.at(-1);
  assert.deepEqual(verifyMail.to, ['newowner@studio.test']);
  const verifyToken = verifyMail.text.match(/action=verify-new&token=([a-f0-9]+)/)[1];

  const verifyRes = await post('/admin/email-change/verify-new', { token: verifyToken });
  assert.equal(verifyRes.status, 200);
  assert.equal(state.owner.email, 'newowner@studio.test');
  assert.equal(state.owner.session_version, 1);

  // Reusing verify token fails
  assert.equal((await post('/admin/email-change/verify-new', { token: verifyToken })).status, 400);

  // Old admin JWT is revoked
  assert.equal((await fetch(`${url}/me`, { headers: { Authorization: `Bearer ${adminToken}` } })).status, 401);

  // Both old and new email addresses were notified of completion
  const lastTwoTargets = state.emails.slice(-2).flatMap((m) => m.to).sort();
  assert.deepEqual(lastTwoTargets, ['newowner@studio.test', 'owner@studio.test']);
});
