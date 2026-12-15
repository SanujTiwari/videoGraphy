const { Router } = require("express");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { sendInstantBookingNotification, sendBookingStatusEmail } = require("../services/notificationService");
const { couponError, couponDiscount } = require("../services/couponService");
const crypto = require("crypto");
const { 
  checkAvailability, 
  allocateResourcesForBooking, 
  releaseBookingResources, 
  APPROVED_STATUSES,
  validDate
} = require("../services/availabilityService");

const router = Router();
// Helper to generate unique booking reference with customer name and event date
function generateBookingRef(customerName, eventDate) {
    const cleanName = String(customerName || 'GUEST')
        .trim()
        .split(/\s+/)[0]
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 8) || 'GUEST';
    const cleanDate = String(eventDate || '').replace(/[^0-9]/g, '').slice(0, 8) || String(new Date().getFullYear());
    const randomCode = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `${cleanName}-${cleanDate}-${randomCode}`;
}

// POST /api/bookings - Submit new booking request (Public or Logged-in Customer)
router.post('/', (req, res, next) => req.headers.authorization ? authenticateToken(req, res, next) : next(), async (req, res) => {
    try {
        const { customer_name, customer_email, customer_mobile, event_type, event_types, package_id, package_name, event_date, event_start_time, event_end_time, venue, city, guest_count, special_requirements, add_ons, coupon_code } = req.body;
        const customer_id = req.user?.role === 'customer' ? req.user.id : null;
        const rawEvents = Array.isArray(event_types)
            ? event_types
            : typeof event_type === 'string'
                ? event_type.split(',')
                : [];
        const normalizedEvents = Array.from(
            new Set(
                rawEvents
                    .filter((item) => typeof item === 'string')
                    .map((item) => item.trim().slice(0, 60))
                    .filter(Boolean)
            )
        );
        if (normalizedEvents.length === 0) {
            return res.status(400).json({ error: 'Please select at least one event type.' });
        }
        const resolvedEventType = normalizedEvents.join(', ');
        const resolvedEventTypesJson = JSON.stringify(normalizedEvents);
        if (![customer_name, customer_email, customer_mobile, event_date, venue, city].every(value => typeof value === 'string' && value.trim())) {
            return res.status(400).json({
                error: 'Mandatory fields missing. Please provide name, email, mobile, event_type, event_date, venue, and city.',
            });
        }
        const mobileRegex = /^(\+91[\s-]?)?[6789]\d{9}$/;
        if (!mobileRegex.test(customer_mobile.trim())) {
            return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number' });
        }
        if (add_ons !== undefined && !Array.isArray(add_ons)) return res.status(400).json({ error: 'Invalid add-ons.' });
        if (coupon_code && typeof coupon_code !== 'string') return res.status(400).json({ error: 'Invalid coupon code.' });
        const requestKey = req.get('Idempotency-Key') || crypto.randomUUID();
        if (!/^[a-f0-9-]{36}$/i.test(requestKey)) return res.status(400).json({ error: 'Invalid booking request key.' });
        const requestHash = crypto.createHash('sha256').update(JSON.stringify({ body: req.body, customer_id })).digest('hex');
        const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
        const result = await db.transaction(async (tx) => {
            await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get('booking-schedule');
            const previous = await tx.prepare('SELECT request_hash, response_json FROM booking_submissions WHERE request_key = ?').get(requestKey);
            if (previous) {
                if (previous.request_hash !== requestHash) throw invalid('This request key was already used for a different booking.', 409);
                return { response: JSON.parse(previous.response_json), replayed: true };
            }
            const selectedAddons = [];
            const seenAddons = new Set();
            for (const addon of add_ons || []) {
                if (!addon || typeof addon !== 'object') throw invalid('Invalid add-on selection.');
                const id = Number(addon.id);
                const quantity = addon.quantity === undefined ? 1 : Number(addon.quantity);
                if (!Number.isInteger(id) || id < 1 || seenAddons.has(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
                    throw invalid('Invalid add-on selection.');
                }
                const saved = await tx.prepare('SELECT id, name, price FROM add_ons WHERE id = ?').get(id);
                if (!saved) throw invalid('An add-on is no longer available.');
                seenAddons.add(id);
                selectedAddons.push({ ...saved, quantity });
            }
            const availCheck = await checkAvailability({
                date: event_date, startTime: event_start_time || '10:00', endTime: event_end_time || '22:00',
                packageId: package_id ? Number(package_id) : null, addOns: selectedAddons,
            }, tx);
            if (!availCheck.available) throw invalid(availCheck.reason || 'Requested date/time slot is not available.', 409);
            let packagePrice = 0;
            let packagePriceMax = null;
            let selectedPackageName = package_name || 'Custom Package';
            if (package_id) {
                const pkg = await tx.prepare("SELECT * FROM packages WHERE id = ? AND status = 'active'").get(package_id);
                if (!pkg) throw invalid('The selected package is no longer available.');
                packagePrice = pkg.price;
                packagePriceMax = pkg.price_max || null;
                selectedPackageName = pkg.name;
            }
            const itemRecords = [];
            if (packagePrice > 0) itemRecords.push({ type: 'package', name: selectedPackageName, qty: 1, unitPrice: packagePrice, totalPrice: packagePrice });
            let addOnsTotal = 0;
            for (const addon of selectedAddons) {
                const total = addon.price * addon.quantity;
                addOnsTotal += total;
                itemRecords.push({ type: 'addon', name: addon.name, qty: addon.quantity, unitPrice: addon.price, totalPrice: total });
            }
            const rawTotal = packagePrice + addOnsTotal;
            let discountAmount = 0;
            if (coupon_code) {
                const coupon = await tx.prepare('SELECT * FROM coupons WHERE code = ? FOR UPDATE').get(coupon_code.toUpperCase().trim());
                const error = couponError(coupon, rawTotal);
                if (error) throw invalid(error);
                discountAmount = couponDiscount(coupon, rawTotal);
                await tx.prepare('UPDATE coupons SET current_uses = current_uses + 1 WHERE id = ?').run(coupon.id);
            }
            const finalTotal = rawTotal - discountAmount;
            const studioSettings = await tx.prepare('SELECT advance_percentage FROM studio_settings LIMIT 1').get();
            const advancePercent = studioSettings?.advance_percentage ?? 30.0;
            const advanceAmount = Math.round((finalTotal * advancePercent) / 100);
            const remainingAmount = finalTotal - advanceAmount;
            const bookingRef = generateBookingRef(customer_name, event_date);
            const insertBookingStmt = tx.prepare(`
      INSERT INTO bookings (
        booking_ref, customer_id, customer_name, customer_email, customer_mobile,
        event_type, event_types_json, package_id, package_name, event_date, event_start_time, event_end_time,
        venue, city, guest_count, special_requirements, total_amount, advance_amount,
        remaining_amount, payment_status, booking_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending')
    `);
            const bookingResult = await insertBookingStmt.run(bookingRef, customer_id || null, customer_name, customer_email, customer_mobile, resolvedEventType, resolvedEventTypesJson, package_id || null, selectedPackageName, event_date, event_start_time || '10:00', event_end_time || '22:00', venue, city, guest_count || null, special_requirements || null, finalTotal, advanceAmount, remainingAmount);
            const bookingId = Number(bookingResult.lastInsertRowid);
            const insertItemStmt = tx.prepare(`
      INSERT INTO booking_items (booking_id, item_type, item_name, quantity, unit_price, total_price)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
            for (const item of itemRecords) {
                await insertItemStmt.run(bookingId, item.type, item.name, item.qty, item.unitPrice, item.totalPrice);
            }
            await tx.prepare(`
      INSERT INTO booking_status_history (booking_id, status, notes, changed_by_name)
      VALUES (?, 'pending', 'Booking request submitted by customer.', ?)
    `).run(bookingId, customer_name);
            await tx.prepare(`
      INSERT INTO audit_logs (user_name, action, details)
      VALUES (?, 'BOOKING_SUBMITTED', ?)
    `).run(customer_name, `Submitted booking #${bookingRef} for ${resolvedEventType} on ${event_date}`);
            const response = {
                message: 'Booking request submitted successfully!',
                booking: {
                    id: bookingId, booking_ref: bookingRef, customer_name, customer_email, customer_mobile,
                    event_type: resolvedEventType, event_types: normalizedEvents, package_name: selectedPackageName, event_date, venue: `${venue}, ${city}`,
                    total_amount: finalTotal, advance_amount: advanceAmount, remaining_amount: remainingAmount,
                    booking_status: 'pending', payment_status: 'pending',
                },
            };
            await tx.prepare('INSERT INTO booking_submissions (request_key, request_hash, booking_id, response_json) VALUES (?, ?, ?, ?)')
                .run(requestKey, requestHash, bookingId, JSON.stringify(response));
            return {
                response,
                notification: {
                    booking_id: bookingId, booking_ref: bookingRef, customer_name, customer_email, customer_mobile,
                    event_type: resolvedEventType, package_name: selectedPackageName, package_price_max: packagePriceMax, add_ons: selectedAddons,
                    event_date, event_time: event_start_time, venue: `${venue}, ${city}`, total_amount: finalTotal,
                    advance_amount: advanceAmount, special_requirements, created_at: new Date().toISOString(),
                },
            };
        });
        try {
            const notificationInput = result.notification || { booking_id: result.response.booking?.id };
            const delivery = await sendInstantBookingNotification(notificationInput);
            if (delivery.managerStatus !== 'sent' || delivery.customerStatus !== 'sent') {
                result.response.notification_warning = 'Booking saved, but an email could not be sent. Please contact the studio with your booking reference.';
            }
        } catch {
            console.error('Booking saved but notification delivery could not be completed.');
            result.response.notification_warning = 'Booking saved, but notification delivery could not be completed. Please contact the studio with your booking reference.';
        }
        return res.status(result.replayed ? 200 : 201).json(result.response);
    }
    catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        if (err.code === '23P01') return res.status(409).json({ error: 'Selected date and time slot overlaps an existing approved booking.' });
        console.error('Error creating booking:', err);
        return res.status(500).json({ error: 'Internal server error while processing booking request' });
    }
});
// GET /api/bookings/track/:ref - Track booking status publicly with Booking Ref
router.get('/track/:ref', authenticateToken, async (req, res) => {
    const ref = req.params.ref.trim();
    const booking = await db.prepare('SELECT * FROM bookings WHERE booking_ref = ?').get(ref);
    if (!booking) {
        return res.status(404).json({ error: 'Booking reference not found. Please check your booking code.' });
    }
    if (!['owner', 'manager'].includes(req.user.role) && booking.customer_id !== req.user.id && booking.customer_email.toLowerCase() !== req.user.email.toLowerCase()) {
        return res.status(404).json({ error: 'Booking reference not found.' });
    }
    const items = await db.prepare('SELECT * FROM booking_items WHERE booking_id = ?').all(booking.id);
    const statusHistory = await db.prepare('SELECT * FROM booking_status_history WHERE booking_id = ? ORDER BY id DESC').all(booking.id);
    const payments = await db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC').all(booking.id);
    const media = await db.prepare('SELECT id, title, category, media_type, access_token, expires_at FROM media_deliveries WHERE booking_id = ?').all(booking.id);
    return res.json({
        booking: {
            ...booking,
            items,
            status_history: statusHistory,
            payments,
            media_deliveries: media,
        },
    });
});
// GET /api/bookings/my-bookings - Customer portal bookings
router.get('/my-bookings', authenticateToken, async (req, res) => {
    if (!req.user)
        return res.status(401).json({ error: 'Unauthorized' });
    const bookings = await db.prepare(`
    SELECT * FROM bookings
    WHERE deleted_at IS NULL AND (customer_id = ? OR customer_email = ?)
    ORDER BY id DESC
  `).all(req.user.id, req.user.email);
    return res.json({ bookings });
});
// GET /api/admin/bookings - Searchable, filterable list for Admin & Manager
router.get('/admin/all', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { status, payment_status, search, date, deleted } = req.query;
    let query = deleted === 'only'
        ? 'SELECT * FROM bookings WHERE deleted_at IS NOT NULL'
        : 'SELECT * FROM bookings WHERE deleted_at IS NULL';
    const params = [];
    if (status && status !== 'all') {
        query += ' AND booking_status = ?';
        params.push(status);
    }
    if (payment_status && payment_status !== 'all') {
        query += ' AND payment_status = ?';
        params.push(payment_status);
    }
    if (date) {
        query += ' AND event_date = ?';
        params.push(date);
    }
    if (search) {
        query += ' AND (customer_name LIKE ? OR customer_email LIKE ? OR customer_mobile LIKE ? OR booking_ref LIKE ? OR venue LIKE ?)';
        const term = `%${search}%`;
        params.push(term, term, term, term, term);
    }
    query += deleted === 'only' ? ' ORDER BY deleted_at DESC, id DESC' : ' ORDER BY id DESC';
    const bookings = await db.prepare(query).all(...params);
    const trashRow = await db.prepare('SELECT COUNT(*) AS count FROM bookings WHERE deleted_at IS NOT NULL').get();
    return res.json({ bookings, trash_count: Number(trashRow?.count || 0) });
});
// GET /api/admin/bookings/:id - Single booking details
router.get('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id);
    if (!booking)
        return res.status(404).json({ error: 'Booking not found' });
    const items = await db.prepare('SELECT * FROM booking_items WHERE booking_id = ?').all(booking.id);
    const statusHistory = await db.prepare('SELECT * FROM booking_status_history WHERE booking_id = ? ORDER BY id DESC').all(booking.id);
    const payments = await db.prepare('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC').all(booking.id);
    const staffAssignments = await db.prepare(`
    SELECT sa.*, s.name as staff_name, s.role as staff_role, s.mobile as staff_mobile
    FROM staff_assignments sa
    JOIN staff s ON sa.staff_id = s.id
    WHERE sa.booking_id = ?
  `).all(booking.id);
    return res.json({
        booking: {
            ...booking,
            items,
            status_history: statusHistory,
            payments,
            staff_assignments: staffAssignments,
        },
    });
});
// PATCH /api/admin/bookings/:id/status - Update Booking Status Workflow
router.patch('/admin/:id/status', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { status, notes } = req.body;
    const bookingId = req.params.id;
    const validStatuses = [
        'pending',
        'under_review',
        'awaiting_advance',
        'confirmed',
        'in_progress',
        'editing',
        'album_production',
        'ready_for_delivery',
        'completed',
        'rejected',
        'cancelled',
    ];
    if (!status || !validStatuses.includes(status)) {
        return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }
    try {
        const result = await db.transaction(async (tx) => {
            await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get('booking-schedule');
            const booking = await tx.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
            if (!booking) return false;
            if (APPROVED_STATUSES.includes(status)) {
                await allocateResourcesForBooking(booking.id, tx);
            } else if (['cancelled', 'rejected'].includes(status)) {
                await releaseBookingResources(booking.id, tx);
            }
            await tx.prepare('UPDATE bookings SET booking_status = ? WHERE id = ?').run(status, bookingId);
            await tx.prepare(`
    INSERT INTO booking_status_history (booking_id, status, notes, changed_by_name)
    VALUES (?, ?, ?, ?)
  `).run(bookingId, status, notes || `Status updated to ${status}`, req.user.full_name);
            await tx.prepare(`
    INSERT INTO audit_logs (user_name, action, details)
    VALUES (?, 'STATUS_CHANGE', ?)
  `).run(req.user.full_name, `Booking #${booking.booking_ref} status changed to ${status}`);
            if (booking.booking_status === status) return { booking };
            const notification = await tx.prepare(`
                INSERT INTO notifications (booking_id, title, message, type)
                VALUES (?, ?, ?, 'status_update')
            `).run(booking.id, `Booking update: #${booking.booking_ref}`, `Booking status changed to ${status}.`);
            return { booking, notificationId: Number(notification.lastInsertRowid) };
        });
        if (!result) return res.status(404).json({ error: 'Booking not found' });
        if (result.notificationId) {
            try {
                const delivery = await sendBookingStatusEmail(result.notificationId, result.booking, status);
                if (delivery !== 'sent') {
                    return res.json({ message: `Booking status updated to ${status}`, status, notification_warning: 'Customer email failed. Please contact the customer directly.' });
                }
            } catch (err) {
                console.error('Booking status saved but notification failed:', err.message);
                return res.json({ message: `Booking status updated to ${status}`, status, notification_warning: 'Customer notification failed. Please contact the customer directly.' });
            }
        }
    } catch (err) {
        if (err.status === 409) return res.status(409).json({ error: err.message });
        if (err.code === '23P01') return res.status(409).json({ error: 'Booking cannot be approved because its time slot overlaps an existing approved booking.' });
        throw err;
    }
    return res.json({ message: `Booking status updated to ${status}`, status });
});
// PATCH /api/admin/bookings/:id/reschedule - Reschedule event date
router.patch('/admin/:id/reschedule', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { new_date, reason } = req.body;
    const bookingId = req.params.id;
    if (!new_date)
        return res.status(400).json({ error: 'New event date is required' });
    if (!validDate(new_date)) return res.status(400).json({ error: 'Enter a valid date.' });
    try {
      const found = await db.transaction(async (tx) => {
          await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get('booking-schedule');
          const booking = await tx.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
          if (!booking) return false;
          await tx.prepare('UPDATE bookings SET event_date = ? WHERE id = ?').run(new_date, bookingId);
          if (APPROVED_STATUSES.includes(booking.booking_status)) await allocateResourcesForBooking(booking.id, tx);
          await tx.prepare(`
    INSERT INTO booking_status_history (booking_id, status, notes, changed_by_name)
    VALUES (?, ?, ?, ?)
  `).run(bookingId, booking.booking_status, `Rescheduled from ${booking.event_date} to ${new_date}. Reason: ${reason || 'Customer request'}`, req.user.full_name);
          return true;
      });
      if (!found) return res.status(404).json({ error: 'Booking not found' });
    } catch (err) {
      if (err.status === 409) return res.status(409).json({ error: err.message });
      if (err.code === '23P01') return res.status(409).json({ error: 'Rescheduled date and time slot overlaps an existing approved booking.' });
      throw err;
    }
    return res.json({ message: `Event rescheduled to ${new_date}` });
});
// POST /api/admin/bookings/:id/assign-staff - Assign Staff Members to Booking
router.post('/admin/:id/assign-staff', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { staff_id, role_assigned } = req.body;
    const bookingId = req.params.id;
    if (!staff_id || !role_assigned) {
        return res.status(400).json({ error: 'staff_id and role_assigned are required' });
    }
    // Remove existing assignment if any
    await db.prepare('DELETE FROM staff_assignments WHERE booking_id = ? AND staff_id = ?').run(bookingId, staff_id);
    await db.prepare(`
    INSERT INTO staff_assignments (booking_id, staff_id, role_assigned)
    VALUES (?, ?, ?)
  `).run(bookingId, staff_id, role_assigned);
    return res.json({ message: 'Staff member assigned successfully' });
});

// PATCH /api/bookings/admin/:id/payment - Record received payment / mark paid
router.patch('/admin/:id/payment', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid booking ID.' });
    const { payment_status = 'completed', amount } = req.body || {};
    if (!['pending', 'partial', 'completed'].includes(payment_status)) {
        return res.status(400).json({ error: 'Invalid payment status.' });
    }
    const booking = await db.prepare('SELECT * FROM bookings WHERE id = ? AND deleted_at IS NULL').get(id);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });

    const paidAmount = amount !== undefined && Number(amount) > 0
        ? Number(amount)
        : payment_status === 'completed'
            ? Number(booking.total_amount || 0)
            : 0;

    await db.transaction(async (tx) => {
        await tx.prepare('UPDATE bookings SET payment_status = ? WHERE id = ?').run(payment_status, id);
        if (paidAmount > 0 && payment_status === 'completed') {
            const existingPaid = await tx.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE booking_id = ? AND status = 'success'").get(id);
            const alreadyPaid = Number(existingPaid?.total || 0);
            const delta = Math.max(0, paidAmount - alreadyPaid);
            if (delta > 0) {
                await tx.prepare(`
                    INSERT INTO payments (booking_id, amount, payment_type, payment_method, status, transaction_id)
                    VALUES (?, ?, 'final', 'manual', 'success', ?)
                `).run(id, delta, `ADMIN-${Date.now()}`);
            }
        }
        await tx.prepare(`
            INSERT INTO booking_status_history (booking_id, status, notes, changed_by_name)
            VALUES (?, ?, ?, ?)
        `).run(id, booking.booking_status, `Payment status marked as ${payment_status}`, req.user?.full_name || 'Admin');
    });

    return res.json({ message: `Payment updated to ${payment_status}.`, payment_status });
});

// DELETE /api/bookings/admin/:id - Soft delete (move to Recycle Bin, keep history)
router.delete('/admin/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid booking ID.' });

    const moved = await db.transaction(async (tx) => {
        const booking = await tx.prepare('SELECT * FROM bookings WHERE id = ? AND deleted_at IS NULL').get(id);
        if (!booking) return null;
        await releaseBookingResources(booking.id, tx);
        await tx.prepare("UPDATE bookings SET deleted_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') WHERE id = ?").run(id);
        await tx.prepare(`
            INSERT INTO booking_status_history (booking_id, status, notes, changed_by_name)
            VALUES (?, ?, 'Moved to Recycle Bin by admin.', ?)
        `).run(id, booking.booking_status, req.user?.full_name || 'Admin');
        await tx.prepare(`
            INSERT INTO audit_logs (user_name, action, details)
            VALUES (?, 'BOOKING_TRASHED', ?)
        `).run(req.user?.full_name || 'Admin', `Moved booking #${booking.booking_ref} to Recycle Bin`);
        return booking;
    });

    if (!moved) return res.status(404).json({ error: 'Booking not found or already in Recycle Bin.' });
    return res.json({ message: `Booking #${moved.booking_ref} moved to Recycle Bin.` });
});

// POST /api/bookings/admin/:id/restore - Restore booking from Recycle Bin
router.post('/admin/:id/restore', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid booking ID.' });

    const restored = await db.transaction(async (tx) => {
        const booking = await tx.prepare('SELECT * FROM bookings WHERE id = ? AND deleted_at IS NOT NULL').get(id);
        if (!booking) return null;
        await tx.prepare('UPDATE bookings SET deleted_at = NULL WHERE id = ?').run(id);
        await tx.prepare(`
            INSERT INTO booking_status_history (booking_id, status, notes, changed_by_name)
            VALUES (?, ?, 'Restored from Recycle Bin by admin.', ?)
        `).run(id, booking.booking_status, req.user?.full_name || 'Admin');
        await tx.prepare(`
            INSERT INTO audit_logs (user_name, action, details)
            VALUES (?, 'BOOKING_RESTORED', ?)
        `).run(req.user?.full_name || 'Admin', `Restored booking #${booking.booking_ref} from Recycle Bin`);
        return booking;
    });

    if (!restored) return res.status(404).json({ error: 'Booking not found in Recycle Bin.' });
    return res.json({ message: `Booking #${restored.booking_ref} restored.` });
});

// DELETE /api/bookings/admin/:id/permanent - Permanently delete from Recycle Bin
router.delete('/admin/:id/permanent', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid booking ID.' });

    const deleted = await db.transaction(async (tx) => {
        const booking = await tx.prepare('SELECT * FROM bookings WHERE id = ? AND deleted_at IS NOT NULL').get(id);
        if (!booking) return null;
        await tx.prepare('DELETE FROM booking_submissions WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM notifications WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM staff_assignments WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM booking_resource_allocations WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM payments WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM media_deliveries WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM booking_status_history WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM booking_items WHERE booking_id = ?').run(id);
        await tx.prepare('DELETE FROM bookings WHERE id = ?').run(id);
        await tx.prepare(`
            INSERT INTO audit_logs (user_name, action, details)
            VALUES (?, 'BOOKING_DELETED_PERMANENT', ?)
        `).run(req.user?.full_name || 'Admin', `Permanently deleted booking #${booking.booking_ref}`);
        return booking;
    });

    if (!deleted) return res.status(404).json({ error: 'Booking must be in Recycle Bin before permanent deletion.' });
    return res.json({ message: `Booking #${deleted.booking_ref} permanently deleted.` });
});

module.exports = router;
