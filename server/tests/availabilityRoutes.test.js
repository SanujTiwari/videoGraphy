require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

test('availability block creation returns 409 with safe message on PostgreSQL 23P01 exclusion violation', async (t) => {
  const dbPath = require.resolve('../src/db/database');
  const authPath = require.resolve('../src/middleware/auth');
  const origDb = require.cache[dbPath];
  const origAuth = require.cache[authPath];

  require.cache[dbPath] = {
    exports: {
      db: {
        prepare() {
          return {
            async run() {
              const err = new Error('conflicting key value violates exclusion constraint "availability_blocks_no_overlapping_team_excl"');
              err.code = '23P01';
              throw err;
            },
          };
        },
      },
    },
  };
  require.cache[authPath] = {
    exports: {
      authenticateToken: (req, _res, next) => { req.user = { id: 1, role: 'owner', full_name: 'Owner' }; next(); },
      requireRole: () => (_req, _res, next) => next(),
    },
  };

  const routesPath = require.resolve('../src/routes/availabilityRoutes');
  delete require.cache[routesPath];
  const app = express();
  app.use(express.json());
  app.use('/api/availability', require('../src/routes/availabilityRoutes'));

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    delete require.cache[routesPath];
    if (origDb) require.cache[dbPath] = origDb;
    else delete require.cache[dbPath];
    if (origAuth) require.cache[authPath] = origAuth;
    else delete require.cache[authPath];
  });

  const url = `http://127.0.0.1:${server.address().port}/api/availability/admin/blocks`;
  const post = (payload) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const timeRes = await post({ date: '2030-05-01', block_type: 'time_slot', start_time: '10:00', end_time: '14:00' });
  assert.equal(timeRes.status, 409);
  const timeBody = await timeRes.json();
  assert.match(timeBody.error, /overlaps an existing blocked time slot/i);
  assert.doesNotMatch(timeBody.error, /exclusion constraint/i);

  const teamRes = await post({ date: '2030-05-01', block_type: 'team', target_team_id: 1, start_time: '10:00', end_time: '14:00' });
  assert.equal(teamRes.status, 409);
  assert.match((await teamRes.json()).error, /team already has an overlapping block/i);

  const eqRes = await post({ date: '2030-05-01', block_type: 'equipment', target_equipment_id: 2, start_time: '10:00', end_time: '14:00' });
  assert.equal(eqRes.status, 409);
  assert.match((await eqRes.json()).error, /equipment already has an overlapping block/i);
});
