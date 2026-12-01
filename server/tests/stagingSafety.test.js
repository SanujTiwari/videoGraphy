const test = require('node:test');
const assert = require('node:assert/strict');
const { assertStagingMigrationConfirmed, validateStagingDatabaseTarget } = require('../src/db/stagingSafety');

test('staging database target validation fails closed without connecting', async (t) => {
  const original = {
    stagingUrl: process.env.STAGING_DATABASE_URL,
    expectedHost: process.env.STAGING_NEON_EXPECTED_HOST,
    expectedDatabase: process.env.STAGING_NEON_EXPECTED_DATABASE,
    productionUrl: process.env.DATABASE_URL,
    argv: process.argv,
  };
  const goodStage = 'postgresql://user:secret@ep-stage.region.aws.neon.tech/studio_stage';
  const goodProduction = 'postgresql://user:secret@ep-production.region.aws.neon.tech/studio';
  function configure({ stagingUrl = goodStage, expectedHost = 'ep-stage.region.aws.neon.tech', expectedDatabase = 'studio_stage', productionUrl = goodProduction } = {}) {
    process.env.STAGING_DATABASE_URL = stagingUrl;
    process.env.STAGING_NEON_EXPECTED_HOST = expectedHost;
    process.env.STAGING_NEON_EXPECTED_DATABASE = expectedDatabase;
    process.env.DATABASE_URL = productionUrl;
  }
  t.after(() => {
    for (const [name, value] of Object.entries({
      STAGING_DATABASE_URL: original.stagingUrl,
      STAGING_NEON_EXPECTED_HOST: original.expectedHost,
      STAGING_NEON_EXPECTED_DATABASE: original.expectedDatabase,
      DATABASE_URL: original.productionUrl,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    process.argv = original.argv;
  });

  await t.test('accepts only the exact staging host and database', () => {
    configure();
    assert.doesNotThrow(validateStagingDatabaseTarget);
  });
  await t.test('rejects missing staging identity values', () => {
    configure({ expectedHost: '' });
    assert.throws(validateStagingDatabaseTarget, /must be configured/);
    configure({ expectedDatabase: '' });
    assert.throws(validateStagingDatabaseTarget, /must be configured/);
  });
  await t.test('rejects malformed URLs, non-Neon hosts, and host/database mismatches', () => {
    configure({ stagingUrl: 'not a URL' });
    assert.throws(validateStagingDatabaseTarget, /valid PostgreSQL URL/);
    configure({ stagingUrl: 'postgresql://user:secret@db.example.com/studio_stage', expectedHost: 'db.example.com' });
    assert.throws(validateStagingDatabaseTarget, /Neon PostgreSQL endpoint/);
    configure({ expectedHost: 'ep-other.region.aws.neon.tech' });
    assert.throws(validateStagingDatabaseTarget, /does not match STAGING_NEON_EXPECTED_HOST/);
    configure({ expectedDatabase: 'other_database' });
    assert.throws(validateStagingDatabaseTarget, /does not match STAGING_NEON_EXPECTED_DATABASE/);
  });
  await t.test('rejects any production-host match, regardless of database path', () => {
    configure({
      stagingUrl: 'postgresql://user:secret@ep-production.region.aws.neon.tech/other_db',
      expectedHost: 'ep-production.region.aws.neon.tech',
      expectedDatabase: 'other_db',
    });
    assert.throws(validateStagingDatabaseTarget, /matches the production endpoint/);
  });
  await t.test('requires the explicit CLI confirmation flag for migrations', () => {
    configure();
    process.argv = ['node', 'seed.js'];
    assert.throws(assertStagingMigrationConfirmed, /--confirm-staging/);
    process.argv = ['node', 'seed.js', '--confirm-staging'];
    assert.doesNotThrow(assertStagingMigrationConfirmed);
  });
});
