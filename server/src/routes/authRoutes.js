const { Router } = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('../db/database');
const { generateToken, authenticateToken, requireRole } = require('../middleware/auth');
const { disconnectManagers } = require('../services/notificationService');
const { sendResendEmail } = require('../services/resendClient');
const { buildActionEmailHtml } = require('../services/emailTemplates');

const router = Router();

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_TTL_MS = 30 * 60 * 1000;
const BCRYPT_ROUNDS = 12;

const rateBuckets = new Map();
function rateLimit(bucketName, maxRequests = 20, windowMs = 15 * 60 * 1000) {
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, value] of rateBuckets) {
      if (value.reset <= now) rateBuckets.delete(key);
    }
    const key = `${bucketName}:${req.user?.id || req.ip}`;
    if (!rateBuckets.has(key) && rateBuckets.size >= 10000) {
      return res.status(503).json({ error: 'Please try again later.' });
    }
    const entry = rateBuckets.get(key) || { count: 0, reset: now + windowMs };
    entry.count += 1;
    rateBuckets.set(key, entry);
    if (entry.count > maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    return next();
  };
}

function cleanEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

function generateSecureToken() {
  return crypto.randomBytes(32).toString('hex');
}

function getFrontendOrigin() {
  const configured = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean)[0];
  return (configured || 'http://localhost:5173').replace(/\/+$/, '');
}

function validatePassword(password, confirmPassword) {
  const pw = typeof password === 'string' ? password : '';
  if (pw.length < 8 || pw.length > 128) {
    return 'Password must be between 8 and 128 characters.';
  }
  if (confirmPassword !== undefined && pw !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    mobile: user.mobile,
    role: user.role,
    backup_email: user.backup_email || null,
  };
}

function sendToken(res, user, message, rememberMe = false) {
  const token = generateToken(
    { id: user.id, session_version: user.session_version },
    rememberMe ? '30d' : '7d',
  );
  return res.json({ message, token, user: publicUser(user) });
}

async function emailAvailable(email, connection = db, excludeUserId = null) {
  const existing = await connection
    .prepare('SELECT id FROM users WHERE (LOWER(email) = ? OR LOWER(backup_email) = ?) LIMIT 1')
    .get(email, email);
  if (!existing) return true;
  return excludeUserId !== null && Number(existing.id) === Number(excludeUserId);
}

// ---------------- CUSTOMER AUTH ----------------

// POST /api/auth/register
router.post('/register', rateLimit('auth-register', 15), async (req, res) => {
  const fullName = String(req.body.full_name ?? req.body.name ?? '').trim();
  const email = cleanEmail(req.body.email);
  const password = req.body.password;
  const confirmPassword = req.body.confirm_password;
  const mobile = String(req.body.mobile || '').trim();

  if (fullName.length < 2 || fullName.length > 120) {
    return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
  }
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  const pwError = validatePassword(password, confirmPassword);
  if (pwError) return res.status(400).json({ error: pwError });

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const result = await db.transaction(async (tx) => {
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`user-email:${email}`);
    if (!await emailAvailable(email, tx)) {
      return { conflict: true };
    }
    const inserted = await tx.prepare(`
      INSERT INTO users (email, password_hash, full_name, mobile, role, permissions)
      VALUES (?, ?, ?, ?, 'customer', ?)
    `).run(email, passwordHash, fullName, mobile, JSON.stringify(['view_bookings']));

    const userId = inserted.lastInsertRowid;
    // Link any existing guest bookings with this email to the new customer account
    await tx.prepare('UPDATE bookings SET customer_id = ? WHERE LOWER(customer_email) = ? AND customer_id IS NULL')
      .run(userId, email);

    const user = await tx.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    return { user };
  });

  if (result.conflict) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  return res.status(201).json({
    message: 'Account created successfully.',
    token: generateToken({ id: result.user.id, session_version: result.user.session_version }),
    user: publicUser(result.user),
  });
});

// POST /api/auth/login (Customer email + password)
router.post('/login', rateLimit('auth-login', 30), async (req, res) => {
  const email = cleanEmail(req.body.email);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const rememberMe = Boolean(req.body.remember_me);

  if (!emailRegex.test(email) || !password) {
    return res.status(400).json({ error: 'Please enter your email and password.' });
  }

  const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(backup_email) = ? LIMIT 1')
    .get(email, email);

  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (user.role !== 'customer') {
    return res.status(403).json({ error: 'Please use the admin sign-in option.' });
  }
  if (!user.password_hash) {
    return res.status(401).json({ error: 'Please use Forgot Password to set a password for your account.' });
  }
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  return sendToken(res, user, 'Login successful', rememberMe);
});

// ---------------- ADMIN AUTH (Strict Email + Password) ----------------

// POST /api/auth/admin/login
router.post('/admin/login', rateLimit('admin-login', 20), async (req, res) => {
  const email = cleanEmail(req.body.email);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const rememberMe = Boolean(req.body.remember_me);

  if (!emailRegex.test(email) || !password) {
    return res.status(400).json({ error: 'Please enter your administrator email and password.' });
  }

  const admin = await db.prepare(`
    SELECT * FROM users
    WHERE role IN ('owner', 'manager')
      AND (LOWER(email) = ? OR LOWER(backup_email) = ?)
    LIMIT 1
  `).get(email, email);

  if (!admin) {
    return res.status(403).json({ error: 'Access denied. Only the registered administrator email can sign in here.' });
  }
  if (!admin.password_hash) {
    return res.status(401).json({ error: 'Administrator password is not set. Use Forgot Password to set it.' });
  }
  const valid = await bcrypt.compare(password, admin.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid administrator credentials.' });
  }
  return sendToken(res, admin, 'Admin login successful', rememberMe);
});

// ---------------- FORGOT & RESET PASSWORD ----------------

// POST /api/auth/forgot-password
router.post('/forgot-password', rateLimit('forgot-password', 10), async (req, res) => {
  const email = cleanEmail(req.body.email);
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const user = await db.prepare('SELECT id, email, full_name, role FROM users WHERE LOWER(email) = ? LIMIT 1').get(email);
  if (!user) {
    return res.json({ message: 'If an account exists for this email, a password reset link has been sent.' });
  }

  const rawToken = generateSecureToken();
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;

  const tokenRowId = await db.transaction(async (tx) => {
    await tx.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL').run(user.id);
    const inserted = await tx.prepare(`
      INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `).run(user.id, tokenHash, expiresAt, now);
    return inserted.lastInsertRowid;
  });

  const resetUrl = `${getFrontendOrigin()}/reset-password?token=${encodeURIComponent(rawToken)}`;
  const mailResult = await sendResendEmail({
    to: [user.email],
    subject: 'Reset your Anmol VideoGraphy password',
    text: `You requested a password reset for your Anmol VideoGraphy account.\n\nOpen this link to set a new password (valid for 30 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: buildActionEmailHtml({
      badge: 'Password Reset',
      heading: 'Reset Your Password',
      paragraphs: [
        `Hello ${user.full_name || 'there'}, we received a request to reset the password for your Anmol VideoGraphy account.`,
        'Click the button below to choose a new password. This link expires in 30 minutes and can only be used once.',
      ],
      actions: [{ label: 'Reset Password', url: resetUrl }],
      footerNote: 'If you did not request a password reset, no changes have been made to your account.',
    }),
  });

  if (!mailResult.ok) {
    await db.prepare('DELETE FROM password_reset_tokens WHERE id = ?').run(tokenRowId);
    return res.status(mailResult.status === 429 ? 429 : 503).json({
      error: mailResult.status === 429
        ? mailResult.safeMessage
        : 'Could not send the password reset email. Please try again later.',
    });
  }

  return res.json({ message: 'If an account exists for this email, a password reset link has been sent.' });
});

// POST /api/auth/reset-password
router.post('/reset-password', rateLimit('reset-password', 15), async (req, res) => {
  const rawToken = String(req.body.token || '').trim();
  const pwError = validatePassword(req.body.password, req.body.confirm_password);
  if (!rawToken) {
    return res.status(400).json({ error: 'Reset token is required.' });
  }
  if (pwError) {
    return res.status(400).json({ error: pwError });
  }

  const tokenHash = hashToken(rawToken);
  const newHash = await bcrypt.hash(req.body.password, BCRYPT_ROUNDS);
  const now = Date.now();

  const updated = await db.transaction(async (tx) => {
    const consumed = await tx.prepare(`
      UPDATE password_reset_tokens
      SET used_at = ?
      WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
      RETURNING user_id
    `).get(now, tokenHash, now);

    if (!consumed) return null;

    await tx.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?')
      .run(newHash, consumed.user_id);
    return consumed.user_id;
  });

  if (!updated) {
    return res.status(400).json({ error: 'Reset link is invalid or has expired. Please request a new one.' });
  }

  return res.json({ message: 'Password reset successful. You can now sign in with your new password.' });
});

// ---------------- AUTHENTICATED PROFILE & PASSWORD ----------------

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
  const user = await db.prepare('SELECT id, email, full_name, mobile, role, backup_email, permissions, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  return res.json({
    user: {
      ...user,
      permissions: user.permissions ? JSON.parse(user.permissions) : [],
    },
  });
});

// PATCH /api/auth/profile
router.patch('/profile', authenticateToken, async (req, res) => {
  const fullName = String(req.body.full_name || '').trim();
  const mobile = String(req.body.mobile || '').trim();
  if (fullName.length < 2 || fullName.length > 120) {
    return res.status(400).json({ error: 'Please enter a valid full name (at least 2 characters).' });
  }
  await db.prepare('UPDATE users SET full_name = ?, mobile = ? WHERE id = ?').run(fullName, mobile, req.user.id);
  const updated = await db.prepare('SELECT id, email, full_name, mobile, role, backup_email, permissions, created_at FROM users WHERE id = ?')
    .get(req.user.id);
  return res.json({ message: 'Profile updated.', user: updated });
});

// POST /api/auth/change-password
router.post('/change-password', authenticateToken, rateLimit('change-password', 15), async (req, res) => {
  const currentPassword = typeof req.body.current_password === 'string' ? req.body.current_password : '';
  const pwError = validatePassword(req.body.new_password, req.body.confirm_password);
  if (!currentPassword) {
    return res.status(400).json({ error: 'Current password is required.' });
  }
  if (pwError) {
    return res.status(400).json({ error: pwError });
  }

  const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !user.password_hash) {
    return res.status(400).json({ error: 'Password cannot be changed for this account.' });
  }
  const valid = await bcrypt.compare(currentPassword, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const newHash = await bcrypt.hash(req.body.new_password, BCRYPT_ROUNDS);
  const updated = await db.transaction(async (tx) => {
    await tx.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?')
      .run(newHash, user.id);
    return tx.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  });

  return sendToken(res, updated, 'Password updated successfully.');
});

// POST /api/auth/logout
router.post('/logout', authenticateToken, async (req, res) => {
  await db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').run(req.user.id);
  if (['owner', 'manager'].includes(req.user.role)) disconnectManagers();
  return res.json({ message: 'Logged out.' });
});

// ---------------- ADMIN EMAIL CHANGE (5-STEP WORKFLOW) ----------------

// GET /api/auth/admin/email-change/status
router.get('/admin/email-change/status', authenticateToken, requireRole(['owner']), async (req, res) => {
  const now = Date.now();
  await db.prepare(`
    UPDATE admin_email_change_requests
    SET status = 'expired'
    WHERE admin_user_id = ? AND status IN ('pending_old_approval', 'approved_pending_new_verify') AND expires_at <= ?
  `).run(req.user.id, now);

  const pending = await db.prepare(`
    SELECT id, old_email, new_email, status, expires_at, created_at
    FROM admin_email_change_requests
    WHERE admin_user_id = ? AND status IN ('pending_old_approval', 'approved_pending_new_verify')
    ORDER BY id DESC LIMIT 1
  `).get(req.user.id);

  return res.json({ pending: pending || null });
});

// POST /api/auth/admin/email-change/cancel
router.post('/admin/email-change/cancel', authenticateToken, requireRole(['owner']), async (req, res) => {
  const cancelled = await db.prepare(`
    UPDATE admin_email_change_requests
    SET status = 'cancelled'
    WHERE admin_user_id = ? AND status IN ('pending_old_approval', 'approved_pending_new_verify')
    RETURNING id
  `).get(req.user.id);
  if (!cancelled) {
    return res.status(404).json({ error: 'No active email change request to cancel.' });
  }
  await db.prepare('INSERT INTO audit_logs (user_name, action, details) VALUES (?, ?, ?)')
    .run(req.user.full_name || 'Owner', 'ADMIN_EMAIL_CHANGE_CANCELLED', `Request #${cancelled.id} cancelled by admin`);
  return res.json({ message: 'Pending email change request cancelled.' });
});

// Step 1: Request email change (requires current admin password; sends YES/NO confirmation to CURRENT email)
router.post('/admin/email-change/request', authenticateToken, requireRole(['owner']), rateLimit('admin-email-change', 5), async (req, res) => {
  const newEmail = cleanEmail(req.body.new_email);
  const currentPassword = typeof req.body.current_password === 'string' ? req.body.current_password : '';

  if (!emailRegex.test(newEmail)) {
    return res.status(400).json({ error: 'Please enter a valid new email address.' });
  }
  if (!currentPassword) {
    return res.status(400).json({ error: 'Current administrator password is required.' });
  }

  const admin = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!admin || !admin.password_hash) {
    return res.status(400).json({ error: 'Administrator password is not configured.' });
  }
  const passwordValid = await bcrypt.compare(currentPassword, admin.password_hash);
  if (!passwordValid) {
    return res.status(401).json({ error: 'Current administrator password is incorrect.' });
  }
  if (newEmail === cleanEmail(admin.email)) {
    return res.status(400).json({ error: 'New email must be different from your current administrator email.' });
  }

  const approveToken = generateSecureToken();
  const rejectToken = generateSecureToken();
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;

  const created = await db.transaction(async (tx) => {
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`admin-email-change:${admin.id}`);
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`user-email:${newEmail}`);

    if (!await emailAvailable(newEmail, tx)) {
      return { conflict: 'This email address is already assigned to another account.' };
    }

    await tx.prepare(`
      UPDATE admin_email_change_requests
      SET status = 'expired'
      WHERE admin_user_id = ? AND status IN ('pending_old_approval', 'approved_pending_new_verify') AND expires_at <= ?
    `).run(admin.id, now);

    const existingActive = await tx.prepare(`
      SELECT id FROM admin_email_change_requests
      WHERE admin_user_id = ? AND status IN ('pending_old_approval', 'approved_pending_new_verify')
      LIMIT 1
    `).get(admin.id);
    if (existingActive) {
      return { conflict: 'An email change request is already pending. Please complete or cancel it first.' };
    }

    const inserted = await tx.prepare(`
      INSERT INTO admin_email_change_requests (
        admin_user_id, old_email, new_email, approve_token_hash, reject_token_hash, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, 'pending_old_approval', ?, ?)
    `).run(admin.id, admin.email, newEmail, hashToken(approveToken), hashToken(rejectToken), expiresAt, now);

    return { requestId: inserted.lastInsertRowid };
  });

  if (created.conflict) {
    return res.status(409).json({ error: created.conflict });
  }

  const origin = getFrontendOrigin();
  const approveUrl = `${origin}/admin/email-change?action=approve&token=${encodeURIComponent(approveToken)}`;
  const rejectUrl = `${origin}/admin/email-change?action=reject&token=${encodeURIComponent(rejectToken)}`;

  // Step 2: Send confirmation to the CURRENT admin email
  const mailResult = await sendResendEmail({
    to: [admin.email],
    subject: 'Approve or reject administrator email change',
    text: [
      'An attempt was made to change the administrator email address associated with your VideoGraphy account.',
      '',
      `Requested new email: ${newEmail}`,
      '',
      'Do you approve this change?',
      '',
      `YES — Approve Email Change: ${approveUrl}`,
      `NO — Reject Email Change: ${rejectUrl}`,
      '',
      'These links expire in 30 minutes and can only be used once.',
    ].join('\n'),
    html: buildActionEmailHtml({
      badge: 'Admin Security Alert',
      heading: 'Confirm Administrator Email Change',
      paragraphs: [
        'An attempt was made to change the administrator email address associated with your VideoGraphy account.',
        'Do you approve this change?',
      ],
      highlightLabel: 'Requested New Email',
      highlightValue: newEmail,
      actions: [
        { label: 'YES — Approve Email Change', url: approveUrl, variant: 'success' },
        { label: 'NO — Reject Email Change', url: rejectUrl, variant: 'danger' },
      ],
      footerNote: 'These links expire in 30 minutes and can only be used once. If you did not initiate this request, click NO immediately.',
    }),
  });

  if (!mailResult.ok) {
    await db.prepare("UPDATE admin_email_change_requests SET status = 'cancelled' WHERE id = ?").run(created.requestId);
    return res.status(mailResult.status === 429 ? 429 : 503).json({
      error: 'Could not send confirmation email to your current administrator address. Request was not activated.',
    });
  }

  await db.prepare('INSERT INTO audit_logs (user_name, action, details) VALUES (?, ?, ?)')
    .run(admin.full_name || 'Owner', 'ADMIN_EMAIL_CHANGE_REQUESTED', `Request #${created.requestId} to ${newEmail}`);

  return res.json({
    message: 'Confirmation email sent to your current administrator email address.',
    pending: {
      id: created.requestId,
      old_email: admin.email,
      new_email: newEmail,
      status: 'pending_old_approval',
      expires_at: expiresAt,
    },
  });
});

// Step 3 & 4: Current admin email responds YES (approve) or NO (reject)
router.post('/admin/email-change/respond', rateLimit('admin-email-respond', 20), async (req, res) => {
  const action = String(req.body.action || '').trim().toLowerCase();
  const rawToken = String(req.body.token || '').trim();
  if (!['approve', 'reject'].includes(action) || !rawToken) {
    return res.status(400).json({ error: 'Invalid confirmation action or token.' });
  }

  const tokenHash = hashToken(rawToken);
  const now = Date.now();

  if (action === 'reject') {
    const rejected = await db.prepare(`
      UPDATE admin_email_change_requests
      SET status = 'rejected', old_decided_at = ?
      WHERE reject_token_hash = ? AND status = 'pending_old_approval' AND expires_at > ?
      RETURNING *
    `).get(now, tokenHash, now);

    if (!rejected) {
      return res.status(400).json({ error: 'This confirmation link is invalid, expired, or has already been used.' });
    }

    await db.prepare('INSERT INTO audit_logs (user_name, action, details) VALUES (?, ?, ?)')
      .run('Owner', 'ADMIN_EMAIL_CHANGE_REJECTED', `Request #${rejected.id} rejected; email kept as ${rejected.old_email}`);

    await sendResendEmail({
      to: [rejected.old_email],
      subject: 'Administrator email change rejected',
      text: `The request to change your VideoGraphy administrator email to ${rejected.new_email} was rejected. Your administrator email remains ${rejected.old_email}.`,
      html: buildActionEmailHtml({
        badge: 'Security Update',
        heading: 'Email Change Rejected',
        paragraphs: [
          `The request to change your administrator email to ${rejected.new_email} was rejected.`,
          `Your administrator email remains unchanged (${rejected.old_email}).`,
        ],
        footerNote: 'If you did not expect this, consider changing your administrator password immediately.',
      }),
    });

    return res.json({
      status: 'rejected',
      message: 'Email change request rejected. Your administrator email remains unchanged.',
    });
  }

  // action === 'approve'
  const verifyNewToken = generateSecureToken();
  const verifyNewHash = hashToken(verifyNewToken);

  const approved = await db.prepare(`
    UPDATE admin_email_change_requests
    SET status = 'approved_pending_new_verify', old_decided_at = ?, verify_new_token_hash = ?
    WHERE approve_token_hash = ? AND status = 'pending_old_approval' AND expires_at > ?
    RETURNING *
  `).get(now, verifyNewHash, tokenHash, now);

  if (!approved) {
    return res.status(400).json({ error: 'This confirmation link is invalid, expired, or has already been used.' });
  }

  const verifyUrl = `${getFrontendOrigin()}/admin/email-change?action=verify-new&token=${encodeURIComponent(verifyNewToken)}`;
  const mailResult = await sendResendEmail({
    to: [approved.new_email],
    subject: 'Verify your new VideoGraphy administrator email',
    text: `Your administrator email change was approved. Click this link to verify your new email address and complete the change (expires in 30 minutes):\n${verifyUrl}`,
    html: buildActionEmailHtml({
      badge: 'Verify New Email',
      heading: 'Verify New Administrator Email',
      paragraphs: [
        'Your current administrator email approved this email change.',
        'Click below to verify this new email address and complete the update. Your administrator email will not change until this step is completed.',
      ],
      highlightLabel: 'New Administrator Email',
      highlightValue: approved.new_email,
      actions: [{ label: 'Verify New Email & Complete Change', url: verifyUrl, variant: 'primary' }],
      footerNote: 'This link expires in 30 minutes and can only be used once.',
    }),
  });

  if (!mailResult.ok) {
    await db.prepare("UPDATE admin_email_change_requests SET status = 'cancelled' WHERE id = ?").run(approved.id);
    await db.prepare('INSERT INTO audit_logs (user_name, action, details) VALUES (?, ?, ?)')
      .run('Owner', 'ADMIN_EMAIL_CHANGE_FAILED_DELIVERY', `Request #${approved.id} cancelled because verification email to ${approved.new_email} failed`);
    return res.status(mailResult.status === 429 ? 429 : 503).json({
      error: 'Could not send verification link to the new email address. Email change was cancelled.',
    });
  }

  await db.prepare('INSERT INTO audit_logs (user_name, action, details) VALUES (?, ?, ?)')
    .run('Owner', 'ADMIN_EMAIL_CHANGE_APPROVED', `Request #${approved.id} approved; verification sent to ${approved.new_email}`);

  return res.json({
    status: 'approved_pending_new_verify',
    message: 'Approved. A verification link has been sent to the new email address.',
  });
});

// Step 5: Verify new email address & atomically complete the change
router.post('/admin/email-change/verify-new', rateLimit('admin-email-verify', 20), async (req, res) => {
  const rawToken = String(req.body.token || '').trim();
  if (!rawToken) {
    return res.status(400).json({ error: 'Verification token is required.' });
  }

  const tokenHash = hashToken(rawToken);
  const now = Date.now();

  const completed = await db.transaction(async (tx) => {
    const reqRow = await tx.prepare(`
      UPDATE admin_email_change_requests
      SET status = 'completed', completed_at = ?
      WHERE verify_new_token_hash = ? AND status = 'approved_pending_new_verify' AND expires_at > ?
      RETURNING *
    `).get(now, tokenHash, now);

    if (!reqRow) return { invalid: true };

    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`user-email:${reqRow.new_email}`);
    if (!await emailAvailable(reqRow.new_email, tx, reqRow.admin_user_id)) {
      throw Object.assign(new Error('This email address is already assigned to another account.'), { status: 409 });
    }

    await tx.prepare('UPDATE users SET email = ?, session_version = session_version + 1 WHERE id = ?')
      .run(reqRow.new_email, reqRow.admin_user_id);

    await tx.prepare('INSERT INTO audit_logs (user_name, action, details) VALUES (?, ?, ?)')
      .run('Owner', 'ADMIN_EMAIL_CHANGED', `Admin #${reqRow.admin_user_id} email changed from ${reqRow.old_email} to ${reqRow.new_email}`);

    return { reqRow };
  }).catch((err) => {
    if (err.status === 409) return { conflict: err.message };
    throw err;
  });

  if (completed.invalid) {
    return res.status(400).json({ error: 'This verification link is invalid, expired, or has already been used.' });
  }
  if (completed.conflict) {
    return res.status(409).json({ error: completed.conflict });
  }

  disconnectManagers();

  const { old_email: oldEmail, new_email: newEmail } = completed.reqRow;
  const noticeHtml = buildActionEmailHtml({
    badge: 'Security Notice',
    heading: 'Administrator Email Updated',
    paragraphs: [
      `The administrator email for your Anmol VideoGraphy account has been changed from ${oldEmail} to ${newEmail}.`,
      'All existing administrator sessions have been signed out. Please sign in again using the new administrator email.',
    ],
    footerNote: 'If you did not authorize this change, contact your technical administrator immediately.',
  });
  const noticeText = `The administrator email for your Anmol VideoGraphy account has been changed from ${oldEmail} to ${newEmail}. All existing administrator sessions have been signed out.`;

  await Promise.all([
    sendResendEmail({ to: [oldEmail], subject: 'Administrator email changed', text: noticeText, html: noticeHtml }),
    sendResendEmail({ to: [newEmail], subject: 'Administrator email changed', text: noticeText, html: noticeHtml }),
  ]);

  return res.json({
    status: 'completed',
    message: 'Administrator email updated. All sessions have been signed out; please sign in with your new email.',
  });
});

module.exports = router;
