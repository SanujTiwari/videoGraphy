const crypto = require('crypto');
const { db } = require('../db/database');
const { sendResendEmail } = require('./resendClient');
const { buildOtpEmailHtml } = require('./emailTemplates');

const OTP_LIFETIME_MS = 5 * 60 * 1000;
const RESEND_WAIT_MS = 60 * 1000;
const MAX_TRIES = 5;

function hashCode(target, purpose, code) {
    return crypto.createHmac('sha256', process.env.JWT_SECRET)
        .update(JSON.stringify([target, purpose, code])).digest('hex');
}

async function sendOtp(kind, target, purpose, extra) {
    if (kind !== 'email') throw new Error('Only email verification is supported.');
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
        throw new Error('Email verification is not configured. Contact the studio.');
    }

    const now = Date.now();
    const code = String(crypto.randomInt(100000, 1000000));
    const id = await db.transaction(async (tx) => {
        await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))').get(target, purpose);
        const last = await tx.prepare('SELECT created_at FROM otp_codes WHERE target = ? AND purpose = ? ORDER BY id DESC LIMIT 1').get(target, purpose);
        if (last && now - last.created_at < RESEND_WAIT_MS) {
            const remaining = Math.ceil((RESEND_WAIT_MS - (now - last.created_at)) / 1000);
            const error = new Error(`Please wait ${remaining} seconds before requesting a new OTP.`);
            error.status = 429;
            throw error;
        }
        await tx.prepare('DELETE FROM otp_codes WHERE target = ? AND purpose = ?').run(target, purpose);
        const row = await tx.prepare('INSERT INTO otp_codes (target, purpose, code_hash, extra, attempts, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
            .run(target, purpose, hashCode(target, purpose, code), extra || null, now + OTP_LIFETIME_MS, now);
        return row.lastInsertRowid;
    });

    const result = await sendResendEmail({
        to: [target],
        subject: 'Your Anmol VideoGraphy verification code',
        text: `Your verification code is ${code}. It expires in 5 minutes. Do not share it with anyone.`,
        html: buildOtpEmailHtml(code, purpose),
    });
    if (!result.ok) {
        await db.prepare('DELETE FROM otp_codes WHERE id = ?').run(id);
        console.error('Email verification delivery failed.');
        if (result.code === 'rate_limited') {
            const err = new Error(result.safeMessage);
            err.status = 429;
            throw err;
        }
        throw new Error('Could not send the verification email. Please try again.');
    }
    return {};
}

async function checkOtp(target, purpose, code) {
    if (!/^\d{6}$/.test(code)) return { ok: false, error: 'Enter the 6-digit verification code.' };
    const now = Date.now();
    const hash = hashCode(target, purpose, code);
    const consumed = await db.prepare(`
        UPDATE otp_codes SET used_at = ? WHERE target = ? AND purpose = ? AND code_hash = ?
        AND expires_at > ? AND attempts < ? AND used_at IS NULL RETURNING extra
    `).get(now, target, purpose, hash, now, MAX_TRIES);
    if (consumed) return { ok: true, extra: consumed.extra };

    const wrong = await db.prepare(`
        UPDATE otp_codes SET attempts = attempts + 1
        WHERE target = ? AND purpose = ? AND code_hash != ? AND expires_at > ? AND attempts < ? AND used_at IS NULL
        RETURNING attempts
    `).get(target, purpose, hash, now, MAX_TRIES);
    if (wrong) {
        if (wrong.attempts >= MAX_TRIES) return { ok: false, error: 'Too many incorrect attempts. Please request a new OTP.' };
        const remaining = MAX_TRIES - wrong.attempts;
        return { ok: false, error: `Invalid OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` };
    }
    return { ok: false, error: 'Verification code is expired, unavailable, or locked. Please request a new one.' };
}

module.exports = { sendOtp, checkOtp };
