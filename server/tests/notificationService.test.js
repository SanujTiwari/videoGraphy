const test = require('node:test');
const assert = require('node:assert/strict');

test('booking email deliveries retry with stable idempotency keys and suppress duplicate sends', async () => {
  const original = {
    resend: require.cache[require.resolve('resend')],
    database: require.cache[require.resolve('../src/db/database')],
    apiKey: process.env.RESEND_API_KEY,
    emailFrom: process.env.EMAIL_FROM,
  };
  const state = { notifications: [], deliveries: [], providerCalls: new Map(), idempotencyKeys: [] };
  class FakeResend {
    constructor() {
      this.emails = { send: async (message, options) => {
        const recipient = message.to[0];
        const count = (state.providerCalls.get(recipient) || 0) + 1;
        state.providerCalls.set(recipient, count);
        state.idempotencyKeys.push(`${recipient}:${options.idempotencyKey}`);
        if (recipient === 'manager@example.test' && count < 3) return { error: new Error('provider unavailable') };
        return { data: { id: `mail-${count}` }, error: null };
      } };
    }
  }
  const fakeDb = {
    async transaction(callback) {
      const tx = { prepare(sql) {
        return {
          async get(...args) {
            if (sql.includes('FROM notifications')) return state.notifications.find((row) => row.booking_id === args[0] && row.type === 'new_booking');
            if (sql.includes('FROM notification_deliveries') && sql.includes('WHERE id = ?')) return state.deliveries.find((row) => row.id === args[0]);
            if (sql.includes('FROM notification_deliveries')) return state.deliveries.find((row) => row.notification_id === args[0] && row.purpose === args[1]);
            if (sql.includes('manager_email')) return { manager_email: 'manager@example.test' };
            return undefined;
          },
          async run(...args) {
            if (sql.includes('INSERT INTO notifications')) {
              const row = { id: state.notifications.length + 1, booking_id: args[0], type: 'new_booking', payload_json: args[3] };
              state.notifications.push(row);
              return { lastInsertRowid: row.id };
            }
            if (sql.includes('INSERT INTO notification_deliveries')) {
              const row = { id: state.deliveries.length + 1, notification_id: args[0], recipient: args[1], purpose: args[2], status: 'pending', attempt_count: 0 };
              state.deliveries.push(row);
              return { lastInsertRowid: row.id };
            }
            if (sql.includes('UPDATE notification_deliveries')) {
              const row = state.deliveries.find((item) => item.id === args.at(-1));
              if (sql.includes('attempt_count = ?')) { row.attempt_count = args[0]; row.status = 'pending'; row.last_error = null; }
              else if (sql.includes("status = 'sent'")) { row.status = 'sent'; row.last_error = null; }
              else { row.status = 'failed'; row.last_error = args[0]; }
              return { changes: 1 };
            }
            return { lastInsertRowid: 0, changes: 1 };
          },
        };
      } };
      return callback(tx);
    },
  };
  require.cache[require.resolve('resend')] = { exports: { Resend: FakeResend } };
  require.cache[require.resolve('../src/db/database')] = { exports: { db: fakeDb } };
  process.env.RESEND_API_KEY = 'test-only-key';
  process.env.EMAIL_FROM = 'Studio <studio@example.test>';
  delete require.cache[require.resolve('../src/services/resendClient')];
  delete require.cache[require.resolve('../src/services/notificationService')];
  const service = require('../src/services/notificationService');
  try {
    const payload = {
      booking_id: 42, booking_ref: 'AV-TEST', customer_name: 'Test Customer', customer_email: 'customer@example.test',
      customer_mobile: '0000000000', event_type: 'Wedding', package_name: 'Silver', event_date: '2030-01-01',
      event_time: '10:00', venue: 'Test Venue', total_amount: 1,
    };
    const first = await service.sendInstantBookingNotification(payload);
    assert.equal(first.managerStatus, 'sent');
    assert.equal(first.customerStatus, 'sent');
    assert.equal(state.notifications.length, 1);
    assert.equal(state.providerCalls.get('manager@example.test'), 3);
    assert.equal(state.providerCalls.get('customer@example.test'), 1);
    const managerKeys = state.idempotencyKeys.filter((entry) => entry.startsWith('manager@example.test:')).map((entry) => entry.split(':')[1]);
    assert.equal(new Set(managerKeys).size, 1);
    await service.sendInstantBookingNotification(payload);
    assert.equal(state.providerCalls.get('manager@example.test'), 3);
    assert.equal(state.providerCalls.get('customer@example.test'), 1);
    assert.deepEqual(state.deliveries.map((row) => row.status), ['sent', 'sent']);
  } finally {
    if (original.resend) require.cache[require.resolve('resend')] = original.resend;
    else delete require.cache[require.resolve('resend')];
    if (original.database) require.cache[require.resolve('../src/db/database')] = original.database;
    else delete require.cache[require.resolve('../src/db/database')];
    delete require.cache[require.resolve('../src/services/resendClient')];
    delete require.cache[require.resolve('../src/services/notificationService')];
    if (original.apiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = original.apiKey;
    if (original.emailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = original.emailFrom;
  }
});
