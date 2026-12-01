const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';
process.env.RESEND_API_KEY = 'test-key';
process.env.EMAIL_FROM = 'test@example.com';

let row;
let deliveredCode;
let failDelivery = false;
let providerError = null;
let nextId = 0;
const db = {
    transaction: (callback) => callback(db),
    prepare(sql) {
        return {
            async get(...args) {
                if (sql.includes('pg_advisory_xact_lock')) return {};
                if (sql.includes('SELECT created_at')) return row;
                if (sql.includes('SET used_at')) {
                    const [now, target, purpose, hash, expiry, max] = args;
                    if (row && row.target === target && row.purpose === purpose && row.code_hash === hash &&
                        row.expires_at > expiry && row.attempts < max && !row.used_at) {
                        row.used_at = now;
                        return { extra: row.extra };
                    }
                }
                if (sql.includes('SET attempts')) {
                    const [target, purpose, hash, expiry, max] = args;
                    if (row && row.target === target && row.purpose === purpose && row.code_hash !== hash &&
                        row.expires_at > expiry && row.attempts < max && !row.used_at) {
                        return { attempts: ++row.attempts };
                    }
                }
                return undefined;
            },
            async run(...args) {
                if (sql.startsWith('DELETE FROM otp_codes')) {
                    if (sql.includes('id =')) {
                        if (row?.id === args[0]) row = undefined;
                    } else if (row?.target === args[0] && row?.purpose === args[1]) row = undefined;
                } else if (sql.startsWith('INSERT INTO otp_codes')) {
                    const [target, purpose, code_hash, extra, expires_at, created_at] = args;
                    row = { id: ++nextId, target, purpose, code_hash, extra, expires_at, created_at, attempts: 0 };
                    return { lastInsertRowid: row.id };
                }
                return {};
            },
        };
    },
};

require.cache[require.resolve('../src/db/database')] = { exports: { db } };
require.cache[require.resolve('resend')] = { exports: { Resend: class {
    constructor() {
        this.emails = { send: async ({ text }) => {
            deliveredCode = text.match(/\b\d{6}\b/)[0];
            return { error: providerError || (failDelivery ? { message: 'Rejected' } : null) };
        } };
    }
} } };
const { sendOtp, checkOtp } = require('../src/services/otpService');

test('email OTP safeguards', async (t) => {
    const email = 'customer@example.com';
    const purpose = 'user_login';
    const reset = () => { row = undefined; deliveredCode = undefined; failDelivery = false; providerError = null; };

    await t.test('rejects SMS and missing email configuration', async () => {
        reset();
        await assert.rejects(sendOtp('sms', email, purpose), /Only email/);
        delete process.env.RESEND_API_KEY;
        await assert.rejects(sendOtp('email', email, purpose), /not configured/);
        process.env.RESEND_API_KEY = 'test-key';
    });
    await t.test('enforces expiry, cooldown and single use without returning codes', async () => {
        reset();
        assert.deepEqual(await sendOtp('email', email, purpose), {});
        assert.match(deliveredCode, /^\d{6}$/);
        assert.equal(row.expires_at - row.created_at, 300000);
        await assert.rejects(sendOtp('email', email, purpose), { status: 429 });
        assert.equal((await checkOtp(email, purpose, deliveredCode)).ok, true);
        assert.equal((await checkOtp(email, purpose, deliveredCode)).ok, false);
        await assert.rejects(sendOtp('email', email, purpose), { status: 429 });
    });
    await t.test('locks after five incorrect attempts', async () => {
        reset();
        await sendOtp('email', email, purpose);
        const wrong = deliveredCode === '123456' ? '123457' : '123456';
        for (let i = 0; i < 5; i++) assert.equal((await checkOtp(email, purpose, wrong)).ok, false);
        assert.equal(row.attempts, 5);
        assert.equal((await checkOtp(email, purpose, deliveredCode)).ok, false);
    });
    await t.test('rejects expired codes and clears failed deliveries', async () => {
        reset();
        await sendOtp('email', email, purpose);
        row.expires_at = Date.now() - 1;
        assert.equal((await checkOtp(email, purpose, deliveredCode)).ok, false);
        reset();
        failDelivery = true;
        await assert.rejects(sendOtp('email', email, purpose), /Could not send/);
        assert.equal(row, undefined);
        reset();
        providerError = { statusCode: 429, name: 'rate_limit_exceeded', message: 'Daily quota exceeded' };
        await assert.rejects(sendOtp('email', email, purpose), { status: 429 });
        assert.equal(row, undefined);
    });
});
