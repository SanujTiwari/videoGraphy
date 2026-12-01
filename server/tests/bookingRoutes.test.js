require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

let state;
let failAudit = false;
let failExclusion = false;
let failNotification = false;
let notificationCount = 0;
let statusEmailCount = 0;
const db = {
    async transaction(callback) {
        const working = structuredClone(state);
        const tx = {
            prepare(sql) {
                return {
                    async get(...args) {
                        if (sql.includes('pg_advisory_xact_lock')) return {};
                        if (sql.includes('FROM booking_submissions')) return working.submissions[args[0]];
                        if (sql.includes('FROM bookings WHERE id')) return working.currentBooking ? { ...working.currentBooking } : undefined;
                        if (sql.includes('FROM packages')) return { id: 1, name: 'Silver', price: 22000 };
                        if (sql.includes('FROM coupons')) return working.coupon;
                        if (sql.includes('advance_percentage')) return { advance_percentage: 30 };
                        throw new Error(`Unexpected get: ${sql}`);
                    },
                    async run(...args) {
                        if (sql.includes('UPDATE coupons')) working.coupon.current_uses++;
                        else if (sql.includes('UPDATE bookings SET booking_status')) {
                            if (failExclusion) throw Object.assign(new Error('exclusion constraint violation'), { code: '23P01' });
                            working.currentBooking.booking_status = args[0];
                        }
                        else if (sql.includes('UPDATE bookings SET event_date')) {
                            if (failExclusion) throw Object.assign(new Error('exclusion constraint violation'), { code: '23P01' });
                            working.currentBooking.event_date = args[0];
                        }
                        else if (sql.includes('INSERT INTO bookings')) {
                            if (failExclusion) throw Object.assign(new Error('exclusion constraint violation'), { code: '23P01' });
                            working.bookings.push(args);
                        }
                        else if (sql.includes('INSERT INTO booking_items')) working.items.push(args);
                        else if (sql.includes('INSERT INTO booking_status_history')) working.history.push(args);
                        else if (sql.includes('INSERT INTO notifications')) working.notifications.push(args);
                        else if (sql.includes('INSERT INTO audit_logs')) {
                            if (failAudit) throw new Error('audit failed');
                        } else if (sql.includes('INSERT INTO booking_submissions')) {
                            working.submissions[args[0]] = { request_hash: args[1], response_json: args[3] };
                        } else throw new Error(`Unexpected run: ${sql}`);
                        return { lastInsertRowid: 1 };
                    },
                };
            },
        };
        const result = await callback(tx);
        state = working;
        return result;
    },
};
require.cache[require.resolve('../src/db/database')] = { exports: { db } };
require.cache[require.resolve('../src/middleware/auth')] = { exports: {
    authenticateToken: (req, _res, next) => { req.user = { id: 1, role: 'owner', full_name: 'Owner' }; next(); },
    requireRole: () => (_req, _res, next) => next(),
} };
require.cache[require.resolve('../src/services/availabilityService')] = { exports: {
    checkAvailability: async () => ({ available: true }), APPROVED_STATUSES: [], validDate: () => true,
    allocateResourcesForBooking: async () => {}, releaseBookingResources: async () => {},
} };
require.cache[require.resolve('../src/services/notificationService')] = { exports: {
    sendBookingStatusEmail: async () => { statusEmailCount++; return 'failed'; },
    async sendInstantBookingNotification() {
        notificationCount++;
        if (failNotification) throw new Error('delivery unavailable');
        return { managerStatus: 'sent', customerStatus: 'sent' };
    },
} };
const app = express();
app.use(express.json());
app.use('/api/bookings', require('../src/routes/bookingRoutes'));

test('booking transaction rolls back, retries are idempotent and notification failures are visible', async () => {
    state = {
        coupon: { id: 1, is_active: 1, discount_type: 'fixed', discount_value: 1000, min_booking_value: 0, current_uses: 0, max_uses: 1 },
        bookings: [], items: [], history: [], submissions: {},
    };
    const server = await new Promise(resolve => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });

    const url = `http://127.0.0.1:${server.address().port}/api/bookings`;
    const body = {
        customer_name: 'Customer', customer_email: 'customer@example.test', customer_mobile: '9876543210',
        event_type: 'Wedding', event_date: '2030-01-01', venue: 'Venue', city: 'City',
        package_id: 1, coupon_code: 'SAVE', add_ons: [],
    };
    const post = (payload, key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') => fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(payload),
    });
    try {
        failAudit = true;
        assert.equal((await post(body)).status, 500);
        assert.equal(state.coupon.current_uses, 0);
        assert.equal(state.bookings.length, 0);
        failAudit = false;
        failNotification = true;
        const first = await post(body);
        assert.equal(first.status, 201);
        const saved = await first.json();
        assert.equal(saved.booking.total_amount, 21000);
        assert.match(saved.notification_warning, /contact the studio/i);
        assert.equal(state.coupon.current_uses, 1);
        const retry = await post(body);
        assert.equal(retry.status, 200);
        assert.equal((await retry.json()).booking.booking_ref, saved.booking.booking_ref);
        assert.equal(state.bookings.length, 1);
        assert.equal(notificationCount, 2, 'an idempotent booking retry rechecks the failed delivery');
        assert.equal((await post({ ...body, venue: 'Other' })).status, 409);
        assert.equal((await post(body, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).status, 400);
        assert.equal(state.bookings.length, 1);
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

test('booking status change is saved and reports customer email failure', async () => {
    state = {
        currentBooking: { id: 1, booking_ref: 'TEST', booking_status: 'pending', customer_email: 'customer@example.test' },
        bookings: [], items: [], history: [], notifications: [], submissions: {},
    };
    const server = await new Promise(resolve => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const url = `http://127.0.0.1:${server.address().port}/api/bookings/admin/1/status`;
    const patch = () => fetch(url, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'under_review' }),
    });
    try {
        const first = await patch();
        assert.equal(first.status, 200);
        assert.match((await first.json()).notification_warning, /contact the customer/i);
        assert.equal(state.currentBooking.booking_status, 'under_review');
        assert.equal(state.notifications.length, 1);
        const second = await patch();
        assert.equal(second.status, 200);
        assert.equal(statusEmailCount, 1);
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});

test('booking routes return 409 with safe message on PostgreSQL 23P01 exclusion violation', async () => {
    state = {
        currentBooking: { id: 1, booking_ref: 'TEST', booking_status: 'pending', customer_email: 'customer@example.test' },
        bookings: [], items: [], history: [], notifications: [], submissions: {},
    };
    const server = await new Promise(resolve => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/bookings`;
    failExclusion = true;
    try {
        const createRes = await fetch(baseUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' },
            body: JSON.stringify({
                customer_name: 'Customer', customer_email: 'customer@example.test', customer_mobile: '9876543210',
                event_type: 'Wedding', event_date: '2030-01-01', venue: 'Venue', city: 'City', package_id: 1,
            }),
        });
        assert.equal(createRes.status, 409);
        assert.match((await createRes.json()).error, /overlaps an existing approved booking/i);

        const statusRes = await fetch(`${baseUrl}/admin/1/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'confirmed' }),
        });
        assert.equal(statusRes.status, 409);
        assert.match((await statusRes.json()).error, /overlaps an existing approved booking/i);

        const rescheduleRes = await fetch(`${baseUrl}/admin/1/reschedule`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ new_date: '2030-01-02' }),
        });
        assert.equal(rescheduleRes.status, 409);
        assert.match((await rescheduleRes.json()).error, /overlaps an existing approved booking/i);
    } finally {
        failExclusion = false;
        await new Promise(resolve => server.close(resolve));
    }
});
