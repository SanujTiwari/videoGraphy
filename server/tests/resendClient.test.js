const test = require('node:test');
const assert = require('node:assert/strict');

test('Resend free-plan client handles success, 403, 100/day quota, and failed deliveries safely', async (t) => {
  const resendPath = require.resolve('resend');
  const clientPath = require.resolve('../src/services/resendClient');
  const notifPath = require.resolve('../src/services/notificationService');
  const dbPath = require.resolve('../src/db/database');
  const orig = {
    resend: require.cache[resendPath],
    client: require.cache[clientPath],
    notif: require.cache[notifPath],
    db: require.cache[dbPath],
    apiKey: process.env.RESEND_API_KEY,
    emailFrom: process.env.EMAIL_FROM,
  };

  let nextResult = { data: { id: 'mail-1' }, error: null };
  let sendCalls = 0;

  class FakeResend {
    constructor() {
      this.emails = {
        send: async () => {
          sendCalls += 1;
          if (typeof nextResult === 'function') return nextResult();
          return nextResult;
        },
      };
    }
  }

  t.after(() => {
    if (orig.resend) require.cache[resendPath] = orig.resend;
    else delete require.cache[resendPath];
    if (orig.client) require.cache[clientPath] = orig.client;
    else delete require.cache[clientPath];
    if (orig.notif) require.cache[notifPath] = orig.notif;
    else delete require.cache[notifPath];
    if (orig.db) require.cache[dbPath] = orig.db;
    else delete require.cache[dbPath];
    if (orig.apiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = orig.apiKey;
    if (orig.emailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = orig.emailFrom;
  });

  require.cache[resendPath] = { exports: { Resend: FakeResend } };
  delete require.cache[clientPath];
  process.env.RESEND_API_KEY = 're_test_secret_key';
  process.env.EMAIL_FROM = 'Anmol VideoGraphy <bookings@verified-domain.test>';
  const client = require('../src/services/resendClient');

  await t.test('succeeds and tracks daily/monthly free-plan quota', async () => {
    client.resetFreeQuotaForTests();
    sendCalls = 0;
    nextResult = { data: { id: 'msg-ok-1' }, error: null };

    const res = await client.sendResendEmail({ to: ['user@example.test'], subject: 'Hi', text: 'Test' });
    assert.equal(res.ok, true);
    assert.equal(res.id, 'msg-ok-1');
    assert.equal(client.getFreeQuotaUsage().dailyUsed, 1);
    assert.equal(client.getFreeQuotaUsage().monthlyUsed, 1);
  });

  await t.test('handles 403 domain/recipient rejection without retrying or exposing keys', async () => {
    client.resetFreeQuotaForTests();
    sendCalls = 0;
    nextResult = {
      error: { statusCode: 403, name: 'validation_error', message: 'You can only send testing emails to your own email address.' },
    };

    const res = await client.sendResendEmail({ to: ['other@example.test'], subject: 'Hi', text: 'Test' });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
    assert.equal(res.retryable, false);
    assert.equal(res.code, 'forbidden');
    assert.doesNotMatch(res.safeMessage, /re_test_secret_key/);
  });

  await t.test('handles Resend 429 rate-limit and enforces 100/day free-plan cap', async () => {
    client.resetFreeQuotaForTests();
    sendCalls = 0;
    nextResult = {
      error: { statusCode: 429, name: 'daily_quota_exceeded', message: 'Daily email sending quota exceeded' },
    };

    const rateRes = await client.sendResendEmail({ to: ['user@example.test'], subject: 'Hi', text: 'Test' });
    assert.equal(rateRes.ok, false);
    assert.equal(rateRes.status, 429);
    assert.equal(rateRes.retryable, false);
    assert.equal(rateRes.code, 'rate_limited');

    // Fill 100/day local quota
    client.resetFreeQuotaForTests();
    sendCalls = 0;
    nextResult = { data: { id: 'ok' }, error: null };
    for (let i = 0; i < client.RESEND_FREE_DAILY_LIMIT; i += 1) {
      const okRes = await client.sendResendEmail({ to: ['user@example.test'], subject: 'Hi', text: 'Test' });
      assert.equal(okRes.ok, true);
    }
    assert.equal(sendCalls, 100);

    const blocked = await client.sendResendEmail({ to: ['user@example.test'], subject: 'Hi', text: 'Test' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.code, 'rate_limited');
    assert.equal(sendCalls, 100, '101st email must be blocked locally without calling Resend');
  });

  await t.test('notificationService never marks 403 or failed sends as delivered and stops on non-retryable 403', async () => {
    client.resetFreeQuotaForTests();
    sendCalls = 0;
    nextResult = { error: { statusCode: 403, name: 'validation_error', message: 'Domain not verified' } };

    const deliveries = [];
    const fakeDb = {
      async transaction(callback) {
        return callback({
          prepare(sql) {
            return {
              async get(...args) {
                if (sql.includes('FROM notification_deliveries') && sql.includes('WHERE id = ?')) {
                  return deliveries.find((d) => d.id === args[0]);
                }
                if (sql.includes('FROM notification_deliveries')) {
                  return deliveries.find((d) => d.notification_id === args[0] && d.purpose === args[1]);
                }
                return undefined;
              },
              async run(...args) {
                if (sql.includes('INSERT INTO notification_deliveries')) {
                  const row = { id: deliveries.length + 1, notification_id: args[0], recipient: args[1], purpose: args[2], status: 'pending', attempt_count: 0 };
                  deliveries.push(row);
                  return { lastInsertRowid: row.id };
                }
                if (sql.includes('UPDATE notification_deliveries')) {
                  const row = deliveries.find((d) => d.id === args.at(-1));
                  if (sql.includes('attempt_count = ?')) { row.attempt_count = args[0]; row.status = 'pending'; }
                  else if (sql.includes("status = 'sent'")) { row.status = 'sent'; }
                  else { row.status = 'failed'; row.last_error = args[0]; }
                  return { changes: 1 };
                }
                return { changes: 1 };
              },
            };
          },
        });
      },
    };

    require.cache[dbPath] = { exports: { db: fakeDb } };
    delete require.cache[notifPath];
    const { sendBookingStatusEmail } = require('../src/services/notificationService');

    const status = await sendBookingStatusEmail(99, {
      booking_ref: 'AV-403',
      customer_email: 'customer@example.test',
      event_type: 'Wedding',
      event_date: '2035-01-01',
    }, 'confirmed');

    assert.equal(status, 'failed');
    assert.equal(sendCalls, 1, 'non-retryable 403 must not retry 3 times');
    assert.equal(deliveries[0].status, 'failed');
    assert.match(deliveries[0].last_error, /domain is not verified/i);
  });

  await t.test('uses Gmail SMTP when SMTP_USER and SMTP_PASS are set and handles auth failures safely', async () => {
    const nmPath = require.resolve('nodemailer');
    const origNm = require.cache[nmPath];
    const origSmtpUser = process.env.SMTP_USER;
    const origSmtpPass = process.env.SMTP_PASS;
    const origEmailFrom = process.env.EMAIL_FROM;
    let sentMail = null;
    let smtpError = null;

    require.cache[nmPath] = {
      exports: {
        createTransport() {
          return {
            async sendMail(mail) {
              if (smtpError) throw smtpError;
              sentMail = mail;
              return { messageId: 'smtp-msg-1', rejected: [] };
            },
          };
        },
      },
    };

    try {
      delete require.cache[clientPath];
      process.env.SMTP_USER = 'studio@gmail.com';
      process.env.SMTP_PASS = 'secret-app-password';
      process.env.EMAIL_FROM = 'Anmol VideoGraphy <onboarding@resend.dev>';
      const smtpClient = require('../src/services/resendClient');

      const okRes = await smtpClient.sendResendEmail({
        to: ['anyuser@gmail.com'],
        subject: 'OTP',
        text: '123456',
        html: '<p>123456</p>',
      });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.id, 'smtp-msg-1');
      assert.equal(sentMail.from, 'Anmol VideoGraphy <studio@gmail.com>');
      assert.equal(sentMail.to, 'anyuser@gmail.com');
      assert.equal(sentMail.html, '<p>123456</p>');

      smtpError = Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
      const errRes = await smtpClient.sendResendEmail({
        to: ['anyuser@gmail.com'],
        subject: 'OTP',
        text: '123456',
      });
      assert.equal(errRes.ok, false);
      assert.equal(errRes.retryable, false);
      assert.equal(errRes.status, 503);
      assert.doesNotMatch(errRes.safeMessage, /secret-app-password/);
    } finally {
      if (origNm) require.cache[nmPath] = origNm;
      else delete require.cache[nmPath];
      if (origSmtpUser === undefined) delete process.env.SMTP_USER;
      else process.env.SMTP_USER = origSmtpUser;
      if (origSmtpPass === undefined) delete process.env.SMTP_PASS;
      else process.env.SMTP_PASS = origSmtpPass;
      if (origEmailFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = origEmailFrom;
    }
  });

  await t.test('emailTemplates builds action/booking HTML and escapes untrusted fields', async () => {
    const { buildActionEmailHtml, buildBookingEmailHtml } = require('../src/services/emailTemplates');
    const actionHtml = buildActionEmailHtml({
      badge: 'Admin Security Alert',
      heading: 'Confirm Email Change',
      paragraphs: ['Requested new email: newadmin@example.test'],
      highlightLabel: 'Requested New Email',
      highlightValue: 'newadmin@example.test',
      actions: [
        { label: 'YES — Approve Email Change', url: 'https://example.test/approve' },
        { label: 'NO — Reject Email Change', url: 'https://example.test/reject', variant: 'danger' },
      ],
      footerNote: 'Expires in 30 minutes.',
    });
    assert.match(actionHtml, /Anmol VideoGraphy/);
    assert.match(actionHtml, /YES — Approve Email Change/);
    assert.match(actionHtml, /NO — Reject Email Change/);

    const bookingHtml = buildBookingEmailHtml({
      badge: 'Booking Received',
      heading: 'Confirmed',
      intro: 'Hello <script>alert(1)</script>',
      bookingRef: 'AV-9001',
      rows: [['Customer', '<b>Alice</b>']],
      footerNote: 'Thank you',
    });
    assert.doesNotMatch(bookingHtml, /<script>/);
    assert.match(bookingHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(bookingHtml, /AV-9001/);
  });

  await t.test('uses Brevo HTTPS API when BREVO_API_KEY is set and handles 401/429 safely', async () => {
    const origFetch = global.fetch;
    const origKey = process.env.BREVO_API_KEY;
    const origSender = process.env.BREVO_SENDER_EMAIL;
    let fetchCalls = [];
    let nextStatus = 201;
    let nextBody = { messageId: '<brevo-1>' };

    global.fetch = async (url, opts) => {
      fetchCalls.push({ url, opts });
      return {
        ok: nextStatus >= 200 && nextStatus < 300,
        status: nextStatus,
        async json() { return nextBody; },
      };
    };

    try {
      delete require.cache[clientPath];
      process.env.BREVO_API_KEY = 'xkeysib-secret-test';
      process.env.BREVO_SENDER_EMAIL = 'sanujvirat@gmail.com';
      const brevoClient = require('../src/services/resendClient');

      const okRes = await brevoClient.sendResendEmail({
        to: ['videographyanmol@gmail.com'],
        subject: 'Verify',
        text: 'Hello',
        html: '<p>Hello</p>',
      });
      assert.equal(okRes.ok, true);
      assert.equal(okRes.id, '<brevo-1>');
      assert.equal(fetchCalls[0].url, 'https://api.brevo.com/v3/smtp/email');

      nextStatus = 401;
      const authErr = await brevoClient.sendResendEmail({ to: ['a@b.test'], subject: 'S', text: 'T' });
      assert.equal(authErr.ok, false);
      assert.equal(authErr.retryable, false);
      assert.equal(authErr.status, 403);
      assert.doesNotMatch(authErr.safeMessage, /xkeysib-secret-test/);

      nextStatus = 429;
      const rateErr = await brevoClient.sendResendEmail({ to: ['a@b.test'], subject: 'S', text: 'T' });
      assert.equal(rateErr.ok, false);
      assert.equal(rateErr.retryable, false);
      assert.equal(rateErr.status, 429);
    } finally {
      global.fetch = origFetch;
      if (origKey === undefined) delete process.env.BREVO_API_KEY;
      else process.env.BREVO_API_KEY = origKey;
      if (origSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
      else process.env.BREVO_SENDER_EMAIL = origSender;
    }
  });
});
