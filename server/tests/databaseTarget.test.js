const test = require('node:test');
const assert = require('node:assert/strict');

test('database pool targets stay isolated and schema initialization refuses a production pool', async (t) => {
  const pgPath = require.resolve('pg');
  const dbPath = require.resolve('../src/db/database');
  const originalPg = require.cache[pgPath];
  const originalDb = require.cache[dbPath];
  const env = { ...process.env };
  const originalArgv = process.argv;
  const openedUrls = [];
  let queries = 0;
  class FakePool {
    constructor(options) { openedUrls.push(options.connectionString); }
    on() {}
    async query() { queries += 1; return { rows: [], rowCount: 0 }; }
    async connect() { throw new Error('Fake pool must not connect during this test.'); }
  }
  require.cache[pgPath] = { exports: { Pool: FakePool, types: { setTypeParser() {} } } };
  process.env.DATABASE_URL = 'postgresql://fake:secret@ep-production.region.aws.neon.tech/studio';
  process.env.STAGING_DATABASE_URL = 'postgresql://fake:secret@ep-stage.region.aws.neon.tech/studio_stage';
  process.env.STAGING_NEON_EXPECTED_HOST = 'ep-stage.region.aws.neon.tech';
  process.env.STAGING_NEON_EXPECTED_DATABASE = 'studio_stage';
  process.argv = ['node', 'test'];
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
    process.argv = originalArgv;
    if (originalPg) require.cache[pgPath] = originalPg;
    else delete require.cache[pgPath];
    if (originalDb) require.cache[dbPath] = originalDb;
    else delete require.cache[dbPath];
  });

  await t.test('production is the default and staging startup uses only its configured URL', async () => {
    process.env.APP_DATABASE_TARGET = '';
    delete require.cache[dbPath];
    let database = require('../src/db/database');
    await database.db.prepare('SELECT 1').all();
    assert.equal(openedUrls.at(-1), process.env.DATABASE_URL);

    process.env.APP_DATABASE_TARGET = 'staging';
    delete require.cache[dbPath];
    database = require('../src/db/database');
    await database.db.prepare('SELECT 1').all();
    assert.equal(openedUrls.at(-1), process.env.STAGING_DATABASE_URL);
  });

  await t.test('staging schema initialization fails before using an already-open production pool', async () => {
    process.env.APP_DATABASE_TARGET = 'production';
    delete require.cache[dbPath];
    const database = require('../src/db/database');
    await database.db.prepare('SELECT 1').all();
    const before = queries;
    process.argv = ['node', 'seed.js', '--confirm-staging'];
    await assert.rejects(database.connectDB(), /application-target pool is already open/);
    assert.equal(queries, before);
  });
});
