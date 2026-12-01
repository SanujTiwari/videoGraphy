const path = require('path');
const dotenv = require('dotenv');

// Resolve configuration relative to the server, not the shell's current directory.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function validateStagingDatabaseTarget() {
  const stagingUrl = process.env.STAGING_DATABASE_URL;
  const expectedHost = process.env.STAGING_NEON_EXPECTED_HOST?.trim().toLowerCase();
  const expectedDatabase = process.env.STAGING_NEON_EXPECTED_DATABASE?.trim();
  if (!stagingUrl || !expectedHost || !expectedDatabase) {
    throw new Error('Refusing staging database use. STAGING_DATABASE_URL, STAGING_NEON_EXPECTED_HOST, and STAGING_NEON_EXPECTED_DATABASE must be configured.');
  }

  let staging;
  try {
    staging = new URL(stagingUrl);
  } catch {
    throw new Error('Refusing staging database use. STAGING_DATABASE_URL is not a valid PostgreSQL URL.');
  }

  const host = staging.hostname.toLowerCase();
  if (!['postgres:', 'postgresql:'].includes(staging.protocol) || !host.endsWith('.neon.tech')) {
    throw new Error('Refusing staging database use. The staging target must be a Neon PostgreSQL endpoint.');
  }
  if (host !== expectedHost) {
    throw new Error('Refusing staging database use. The staging endpoint does not match STAGING_NEON_EXPECTED_HOST.');
  }
  let databaseName;
  try {
    databaseName = decodeURIComponent(staging.pathname.replace(/^\//, ''));
  } catch {
    throw new Error('Refusing staging database use. The database name is malformed.');
  }
  if (!databaseName || databaseName !== expectedDatabase) {
    throw new Error('Refusing staging database use. The database name does not match STAGING_NEON_EXPECTED_DATABASE.');
  }

  // Never allow a production endpoint even if it hosts a different database.
  const productionUrl = process.env.DATABASE_URL;
  if (!productionUrl) {
    throw new Error('Refusing staging database use. DATABASE_URL is required to exclude the production endpoint.');
  }
  try {
    const production = new URL(productionUrl);
    if (!['postgres:', 'postgresql:'].includes(production.protocol) || !production.hostname) {
      throw new Error('invalid production target');
    }
    if (production.hostname.toLowerCase() === host) {
      throw new Error('Refusing staging database use. The staging endpoint matches the production endpoint.');
    }
  } catch (err) {
    if (err.message.startsWith('Refusing staging database use.')) throw err;
    throw new Error('Refusing staging database use. DATABASE_URL could not be safely compared with the staging endpoint.');
  }
}

function assertStagingMigrationConfirmed() {
  if (!process.argv.slice(2).includes('--confirm-staging')) {
    throw new Error('Refusing database schema changes. Re-run with --confirm-staging after verifying the staging Neon endpoint.');
  }
  validateStagingDatabaseTarget();
}

module.exports = { assertStagingMigrationConfirmed, validateStagingDatabaseTarget };
