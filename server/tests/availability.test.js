const { test } = require('node:test');
const assert = require('node:assert/strict');

let bookings = [];
let teams = [];
let equipment = [];
let fullBlocks = [];
const db = {
    prepare(sql) {
        return {
            async get() {
                if (sql.includes('FROM studio_settings')) return { daily_booking_capacity: 3, buffer_hours: 1 };
                return undefined;
            },
            async all() {
                if (sql.includes('FROM bookings')) return bookings;
                if (sql.includes("block_type = 'date'")) return fullBlocks;
                if (sql.includes('FROM studio_teams')) return teams;
                if (sql.includes('FROM equipment')) return equipment;
                return [];
            },
        };
    },
};
require.cache[require.resolve('../src/db/database')] = { exports: { db } };
const { checkAvailability, intervalsOverlap } = require('../src/services/availabilityService');

test('approved overlapping bookings block the slot even when capacity remains', async () => {
    bookings = [{ id: 1, booking_ref: 'TEST', event_date: '2030-01-01', event_start_time: '10:00', event_end_time: '12:00' }];
    const result = await checkAvailability({ date: '2030-01-01', startTime: '11:00', endTime: '13:00' });
    assert.equal(result.available, false);
    assert.match(result.reason, /approved booking/i);
});

test('overnight bookings block overlapping slots on the next day', async () => {
    bookings = [{ id: 1, booking_ref: 'TEST', event_date: '2029-12-31', event_start_time: '22:00', event_end_time: '02:00' }];
    const result = await checkAvailability({ date: '2030-01-01', startTime: '01:00', endTime: '03:00' });
    assert.equal(result.available, false);
    assert.match(result.reason, /approved booking/i);
});

test('overnight requests respect a full-day block on the following date', async () => {
    bookings = [];
    fullBlocks = [{ date: '2030-01-02', reason: 'Closed' }];
    const result = await checkAvailability({ date: '2030-01-01', startTime: '23:00', endTime: '01:00' });
    assert.equal(result.available, false);
    assert.equal(result.reason, 'Closed');
    fullBlocks = [];
});

test('invalid dates and times are rejected', async () => {
    assert.equal((await checkAvailability({ date: '2030-02-30', startTime: '10:00', endTime: '12:00' })).available, false);
    assert.equal((await checkAvailability({ date: '2030-01-01', startTime: '25:00', endTime: '12:00' })).available, false);
});

test('one hybrid team cannot be allocated to both photo and video roles', async () => {
    bookings = [];
    teams = [{ id: 1, name: 'Hybrid', team_type: 'hybrid' }];
    equipment = [{ id: 1, category: 'camera' }, { id: 2, category: 'camera' }];
    assert.equal((await checkAvailability({ date: '2030-01-01', startTime: '10:00', endTime: '12:00' })).available, false);
    teams.push({ id: 2, name: 'Photo', team_type: 'photography' });
    const result = await checkAvailability({ date: '2030-01-01', startTime: '10:00', endTime: '12:00' });
    assert.equal(result.available, true);
    assert.equal(result.candidate_resources.photo_teams[0].id, 2);
    assert.equal(result.candidate_resources.video_teams[0].id, 1);
});

test('time overlap includes the configured buffer', () => {
    assert.equal(intervalsOverlap('12:30', '14:00', '10:00', '12:00', 60), true);
    assert.equal(intervalsOverlap('13:00', '14:00', '10:00', '12:00', 60), false);
});
