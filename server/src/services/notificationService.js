const crypto = require('crypto');
const { db } = require('../db/database');
const { sendResendEmail } = require('./resendClient');
const { buildBookingEmailHtml } = require('./emailTemplates');

const MAX_DELIVERY_ATTEMPTS = 3;
let ioInstance = null;

function setSocketIOInstance(io) { ioInstance = io; }
function emitPublicEvent(event, payload = {}) { if (ioInstance) ioInstance.emit(event, payload); }
function disconnectManagers() { if (ioInstance) ioInstance.in('managers').disconnectSockets(true); }
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function deliverEmail(notificationId, recipient, subject, text, purpose, html = undefined) {
  const normalizedRecipient = String(recipient || '').trim().toLowerCase();
  const deliveryId = await db.transaction(async (tx) => {
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`notification:${notificationId}:email:${normalizedRecipient}`);
    let row = normalizedRecipient
      ? await tx.prepare(`SELECT * FROM notification_deliveries
          WHERE notification_id = ? AND purpose = ?`).get(notificationId, purpose)
      : null;
    if (!row) {
      await tx.prepare(`INSERT INTO notification_deliveries (notification_id, channel, recipient, purpose, status, attempt_count)
        VALUES (?, 'email', ?, ?, 'pending', 0) ON CONFLICT DO NOTHING`).run(notificationId, normalizedRecipient, purpose);
      row = await tx.prepare(`SELECT * FROM notification_deliveries
        WHERE notification_id = ? AND purpose = ?`).get(notificationId, purpose);
    }
    if (!row) throw new Error('Could not create notification delivery record.');
    return row.id;
  });

  // Persist the pending row before contacting Resend so crashes leave work
  // visible and a booking retry can resume the same idempotent delivery.
  return db.transaction(async (tx) => {
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`notification:${notificationId}:email:${normalizedRecipient}`);
    const row = await tx.prepare('SELECT * FROM notification_deliveries WHERE id = ?').get(deliveryId);
    if (!row) throw new Error('Notification delivery record is unavailable.');
    if (row.status === 'sent') return 'sent';
    if (!normalizedRecipient || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      await tx.prepare("UPDATE notification_deliveries SET status = 'failed', last_error = ? WHERE id = ?")
        .run('Email delivery is not configured.', row.id);
      return 'failed';
    }
    if (Number(row.attempt_count) >= MAX_DELIVERY_ATTEMPTS) return 'failed';

    for (let attempt = Number(row.attempt_count) + 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt += 1) {
      await tx.prepare("UPDATE notification_deliveries SET status = 'pending', attempt_count = ?, last_error = NULL WHERE id = ?")
        .run(attempt, row.id);
      const idempotencyKey = `anmol-notification-${notificationId}-${purpose}-${crypto.createHash('sha256').update(normalizedRecipient).digest('hex')}`;
      const result = await sendResendEmail(
        { to: [normalizedRecipient], subject, text, ...(html ? { html } : {}) },
        { idempotencyKey },
      );
      if (result.ok) {
        await tx.prepare("UPDATE notification_deliveries SET status = 'sent', last_error = NULL WHERE id = ?")
          .run(row.id);
        return 'sent';
      }
      await tx.prepare("UPDATE notification_deliveries SET status = 'failed', last_error = ? WHERE id = ?")
        .run(result.safeMessage, row.id);
      console.error('Booking email delivery attempt failed.');
      if (!result.retryable) break;
      if (attempt < MAX_DELIVERY_ATTEMPTS) await delay(250 * (2 ** (attempt - 1)));
    }
    return 'failed';
  });
}

async function getBookingPayload(payload, tx) {
  if (payload?.customer_email && payload?.booking_ref) return payload;
  const booking = await tx.prepare('SELECT * FROM bookings WHERE id = ?').get(payload?.booking_id);
  if (!booking) throw new Error('Booking notification has no booking record.');
  return {
    booking_id: booking.id,
    booking_ref: booking.booking_ref,
    customer_name: booking.customer_name,
    customer_email: booking.customer_email,
    customer_mobile: booking.customer_mobile,
    event_type: booking.event_type,
    package_name: booking.package_name,
    event_date: booking.event_date,
    event_time: booking.event_start_time,
    venue: `${booking.venue}, ${booking.city}`,
    total_amount: booking.total_amount,
    special_requirements: booking.special_requirements,
  };
}

async function sendInstantBookingNotification(input) {
  const result = await db.transaction(async (tx) => {
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`booking-notification:${input.booking_id}`);
    let notification = await tx.prepare(`SELECT id, payload_json FROM notifications
      WHERE booking_id = ? AND type = 'new_booking' ORDER BY id LIMIT 1`).get(input.booking_id);
    const payload = notification?.payload_json
      ? JSON.parse(notification.payload_json)
      : await getBookingPayload(input, tx);
    let created = false;
    if (!notification) {
      const inserted = await tx.prepare(`INSERT INTO notifications (booking_id, title, message, type, is_read, payload_json)
        VALUES (?, ?, ?, 'new_booking', 0, ?)`)
        .run(payload.booking_id, `New booking request: #${payload.booking_ref}`,
          `New ${payload.event_type} request for ${payload.package_name} on ${payload.event_date}.`, JSON.stringify(payload));
      notification = { id: Number(inserted.lastInsertRowid) };
      created = true;
    }
    const settings = await tx.prepare('SELECT manager_email FROM studio_settings LIMIT 1').get();
    return { notificationId: Number(notification.id), payload, managerEmail: settings?.manager_email || null, created };
  });

  const { notificationId, payload } = result;
  const title = `New booking request: #${payload.booking_ref}`;
  const message = `New ${payload.event_type} request for ${payload.package_name} on ${payload.event_date}.`;
  if (result.created && ioInstance) ioInstance.to('managers').emit('manager_notification', {
    id: notificationId, title, message, type: 'new_booking', payload, created_at: new Date().toISOString(),
  });
  const addOns = (payload.add_ons || []).map((a) => `${a.name} x${a.quantity}`).join(', ') || 'None';
  const text = [
    `Booking ID: ${payload.booking_ref}`,
    `Customer: ${payload.customer_name}`,
    `Mobile: ${payload.customer_mobile}`,
    `Email: ${payload.customer_email}`,
    `Package: ${payload.package_name}`,
    `Event: ${payload.event_type}`,
    `Date and time: ${payload.event_date} ${payload.event_time || ''}`,
    `Location: ${payload.venue}`,
    `Add-ons: ${addOns}`,
    `Estimated price: ₹${payload.total_amount}`,
    `Special requirements: ${payload.special_requirements || 'None'}`,
  ].join('\n');
  const managerHtml = buildBookingEmailHtml({
    badge: 'Studio Alert',
    heading: `New Booking Request #${payload.booking_ref}`,
    intro: 'A new wedding booking request has been submitted and is awaiting studio review.',
    bookingRef: payload.booking_ref,
    rows: [
      ['Customer', payload.customer_name],
      ['Mobile', payload.customer_mobile],
      ['Email', payload.customer_email],
      ['Package', payload.package_name],
      ['Event', payload.event_type],
      ['Date & Time', `${payload.event_date} ${payload.event_time || ''}`.trim()],
      ['Location', payload.venue],
      ['Add-ons', addOns],
      ['Estimated Price', `₹${payload.total_amount}`],
      ['Requirements', payload.special_requirements || 'None'],
    ],
    footerNote: 'Sign in to the Studio Dashboard to review resources and approve or update this booking.',
  });
  const customerHtml = buildBookingEmailHtml({
    badge: 'Booking Received',
    heading: 'We Received Your Booking Request',
    intro: `Thank you, ${payload.customer_name || 'Guest'}. Our team is reviewing availability for your event and will confirm shortly.`,
    bookingRef: payload.booking_ref,
    rows: [
      ['Event', payload.event_type],
      ['Package', payload.package_name],
      ['Date & Time', `${payload.event_date} ${payload.event_time || ''}`.trim()],
      ['Location', payload.venue],
    ],
    footerNote: 'Keep your booking reference handy to track your booking status anytime.',
  });
  const managerStatus = await deliverEmail(notificationId, result.managerEmail, title, text, 'booking_manager', managerHtml);
  const customerStatus = await deliverEmail(notificationId, payload.customer_email,
    `Booking request #${payload.booking_ref}`,
    `We received your booking request for ${payload.event_type} on ${payload.event_date}. Your reference is ${payload.booking_ref}. The studio will review your request.`,
    'booking_customer',
    customerHtml);
  return { notificationId, managerStatus, customerStatus };
}

async function sendBookingStatusEmail(notificationId, booking, status) {
  const readableStatus = status.replace(/_/g, ' ');
  const html = buildBookingEmailHtml({
    badge: 'Status Update',
    heading: `Booking Status: ${readableStatus}`,
    intro: `Your booking ${booking.booking_ref} for ${booking.event_type} on ${booking.event_date} has been updated.`,
    bookingRef: booking.booking_ref,
    rows: [
      ['Current Status', readableStatus],
      ['Event', booking.event_type],
      ['Event Date', booking.event_date],
    ],
    footerNote: 'Please contact Anmol VideoGraphy if you have any questions about this update.',
  });
  return deliverEmail(notificationId, booking.customer_email, `Booking update #${booking.booking_ref}`,
    `Your booking ${booking.booking_ref} for ${booking.event_type} on ${booking.event_date} is now ${readableStatus}. Please contact the studio if you have questions.`,
    'booking_status',
    html);
}

module.exports = { setSocketIOInstance, emitPublicEvent, disconnectManagers, sendInstantBookingNotification, sendBookingStatusEmail };
