const { Resend } = require('resend');
const nodemailer = require('nodemailer');

const RESEND_FREE_DAILY_LIMIT = 100;
const RESEND_FREE_MONTHLY_LIMIT = 3000;

let quotaState = {
  dayKey: '',
  dayCount: 0,
  monthKey: '',
  monthCount: 0,
};

function currentKeys(now = new Date()) {
  const iso = now.toISOString();
  return {
    dayKey: iso.slice(0, 10),
    monthKey: iso.slice(0, 7),
  };
}

function syncQuotaWindow(now = new Date()) {
  const { dayKey, monthKey } = currentKeys(now);
  if (quotaState.dayKey !== dayKey) {
    quotaState.dayKey = dayKey;
    quotaState.dayCount = 0;
  }
  if (quotaState.monthKey !== monthKey) {
    quotaState.monthKey = monthKey;
    quotaState.monthCount = 0;
  }
}

function resetFreeQuotaForTests() {
  quotaState = { dayKey: '', dayCount: 0, monthKey: '', monthCount: 0 };
}

function getFreeQuotaUsage() {
  syncQuotaWindow();
  return {
    dailyUsed: quotaState.dayCount,
    dailyLimit: RESEND_FREE_DAILY_LIMIT,
    monthlyUsed: quotaState.monthCount,
    monthlyLimit: RESEND_FREE_MONTHLY_LIMIT,
  };
}

function classifyResendError(err) {
  const statusCode = Number(err?.statusCode ?? err?.status ?? 0) || null;
  const name = String(err?.name || '').toLowerCase();
  const message = String(err?.message || '').toLowerCase();

  if (statusCode === 403 || name === 'validation_error') {
    return {
      ok: false,
      retryable: false,
      status: 403,
      code: 'forbidden',
      safeMessage: 'Email sender domain is not verified or recipient is restricted on Resend.',
    };
  }
  if (statusCode === 429 || name.includes('rate_limit') || name.includes('quota') || message.includes('rate limit') || message.includes('quota')) {
    const isQuotaExceeded = message.includes('daily') || message.includes('monthly') || name.includes('quota');
    return {
      ok: false,
      retryable: !isQuotaExceeded,
      status: 429,
      code: 'rate_limited',
      safeMessage: 'Resend free-plan email rate limit reached. Please try again later.',
    };
  }
  return {
    ok: false,
    retryable: true,
    status: statusCode || 502,
    code: 'provider_error',
    safeMessage: 'Email provider delivery failed.',
  };
}

function classifySmtpError(err) {
  const code = String(err?.code || '').toUpperCase();
  const responseCode = Number(err?.responseCode || 0) || null;
  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534) {
    return {
      ok: false,
      retryable: false,
      status: 503,
      code: 'auth_error',
      safeMessage: 'SMTP email authentication failed. Check your Gmail App Password.',
    };
  }
  if (responseCode === 421 || responseCode === 450 || responseCode === 451 || responseCode === 454) {
    return {
      ok: false,
      retryable: true,
      status: 429,
      code: 'rate_limited',
      safeMessage: 'Email provider rate limit reached. Please try again later.',
    };
  }
  return {
    ok: false,
    retryable: true,
    status: 502,
    code: 'provider_error',
    safeMessage: 'Email provider delivery failed.',
  };
}

function resolveSmtpFrom(smtpUser) {
  const configured = String(process.env.EMAIL_FROM || '').trim();
  if (!configured || configured.toLowerCase().includes('onboarding@resend.dev')) {
    return `Anmol VideoGraphy <${smtpUser}>`;
  }
  return configured;
}

async function sendSmtpEmail(payload) {
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 465);

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
      auth: { user: smtpUser, pass: smtpPass },
    });
    const info = await transporter.sendMail({
      from: resolveSmtpFrom(smtpUser),
      to: Array.isArray(payload.to) ? payload.to.join(', ') : payload.to,
      subject: payload.subject,
      text: payload.text,
      ...(payload.html ? { html: payload.html } : {}),
    });
    if (Array.isArray(info?.rejected) && info.rejected.length > 0) {
      return {
        ok: false,
        retryable: false,
        status: 502,
        code: 'rejected',
        safeMessage: 'Email recipient was rejected by the SMTP server.',
      };
    }
    return { ok: true, id: info?.messageId || null };
  } catch (err) {
    const classified = classifySmtpError(err);
    const code = String(err?.code || '').toUpperCase();
    const isNetworkBlock = ['ETIMEDOUT', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ESOCKET'].includes(code);
    return { ...classified, isNetworkBlock };
  }
}

function resolveBrevoSender() {
  const explicit = String(process.env.BREVO_SENDER_EMAIL || '').trim();
  if (explicit) return explicit;
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  if (smtpUser) return smtpUser;
  const from = String(process.env.EMAIL_FROM || '').trim();
  const match = from.match(/<([^>]+)>/);
  const addr = (match ? match[1] : from).trim();
  if (addr && !addr.toLowerCase().includes('onboarding@resend.dev')) return addr;
  return '';
}

async function sendBrevoEmail(payload) {
  const apiKey = String(process.env.BREVO_API_KEY || '').trim();
  const senderEmail = resolveBrevoSender();
  if (!apiKey || !senderEmail) {
    return {
      ok: false,
      retryable: false,
      status: 503,
      code: 'not_configured',
      safeMessage: 'Brevo sender email is not configured.',
    };
  }

  const recipients = (Array.isArray(payload.to) ? payload.to : [payload.to])
    .map((email) => String(email || '').trim())
    .filter(Boolean)
    .map((email) => ({ email }));

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: {
          name: String(process.env.BREVO_SENDER_NAME || 'Anmol VideoGraphy').trim(),
          email: senderEmail,
        },
        to: recipients,
        subject: payload.subject,
        textContent: payload.text,
        ...(payload.html ? { htmlContent: payload.html } : {}),
      }),
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          retryable: false,
          status: 403,
          code: 'forbidden',
          safeMessage: 'Brevo API key or sender is not authorized.',
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          retryable: false,
          status: 429,
          code: 'rate_limited',
          safeMessage: 'Brevo daily email limit reached. Please try again later.',
        };
      }
      return {
        ok: false,
        retryable: true,
        status: res.status || 502,
        code: 'provider_error',
        safeMessage: 'Email provider delivery failed.',
      };
    }

    const data = await res.json().catch(() => ({}));
    return { ok: true, id: data?.messageId || null };
  } catch {
    return {
      ok: false,
      retryable: true,
      status: 502,
      code: 'provider_error',
      safeMessage: 'Email provider delivery failed.',
    };
  }
}

/**
 * Sends a single email via Brevo HTTPS API (if BREVO_API_KEY is set),
 * Gmail/SMTP (if SMTP_USER + SMTP_PASS are set), or Resend's free plan.
 */
async function sendResendEmail(payload, options = undefined) {
  if (process.env.BREVO_API_KEY) {
    return sendBrevoEmail(payload);
  }

  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const smtpRes = await sendSmtpEmail(payload);
    if (smtpRes.ok || !smtpRes.isNetworkBlock || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      return smtpRes;
    }
    // Fallback to Resend HTTPS if outbound SMTP port is blocked (e.g. Render free tier)
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    return {
      ok: false,
      retryable: false,
      status: 503,
      code: 'not_configured',
      safeMessage: 'Email delivery is not configured.',
    };
  }

  syncQuotaWindow();
  if (quotaState.dayCount >= RESEND_FREE_DAILY_LIMIT || quotaState.monthCount >= RESEND_FREE_MONTHLY_LIMIT) {
    return {
      ok: false,
      retryable: false,
      status: 429,
      code: 'rate_limited',
      safeMessage: 'Resend free-plan email quota reached (100/day or 3,000/month).',
    };
  }

  try {
    const resend = new Resend(apiKey);
    const response = options
      ? await resend.emails.send({ ...payload, from }, options)
      : await resend.emails.send({ ...payload, from });

    if (response?.error) {
      return classifyResendError(response.error);
    }

    quotaState.dayCount += 1;
    quotaState.monthCount += 1;
    return { ok: true, id: response?.data?.id || null };
  } catch (err) {
    return classifyResendError(err);
  }
}

module.exports = {
  RESEND_FREE_DAILY_LIMIT,
  RESEND_FREE_MONTHLY_LIMIT,
  sendResendEmail,
  classifyResendError,
  getFreeQuotaUsage,
  resetFreeQuotaForTests,
};
