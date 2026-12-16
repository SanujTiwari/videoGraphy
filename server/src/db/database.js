const { types, Pool } = require("pg");
const dotenv = require("dotenv");
const path = require("path");
const { assertStagingMigrationConfirmed, validateStagingDatabaseTarget } = require('./stagingSafety');
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
// Return BIGINT (COUNT/SUM) and NUMERIC as JS numbers instead of strings
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => parseFloat(v));
let pool = null;
let poolTarget = null;
const requestedTarget = process.env.APP_DATABASE_TARGET;
if (requestedTarget && !['staging', 'production'].includes(requestedTarget)) {
    throw new Error('APP_DATABASE_TARGET must be either staging or production');
}
let databaseTarget = requestedTarget || 'production';
function getPool() {
    if (pool && poolTarget !== databaseTarget) {
        throw new Error('Refusing to reuse a database pool created for a different target.');
    }
    if (!pool) {
        if (databaseTarget === 'staging') validateStagingDatabaseTarget();
        const url = databaseTarget === 'staging' ? process.env.STAGING_DATABASE_URL : process.env.DATABASE_URL;
        if (!url) {
            throw new Error(databaseTarget === 'staging'
                ? 'STAGING_DATABASE_URL is not configured'
                : 'DATABASE_URL is not configured');
        }
        pool = new Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 15000 });
        poolTarget = databaseTarget;
        pool.on('error', () => console.error('Unexpected PostgreSQL pool error.'));
    }
    return pool;
}
// Translate the SQLite-style SQL used by the routes into PostgreSQL
function toPg(sql) {
    let i = 0;
    return sql
        .replace(/"([^"]*)"/g, "'$1'")
        .replace(/\bLIKE\b/gi, 'ILIKE')
        .replace(/\?/g, () => `$${++i}`);
}
const clean = (params) => params.map((p) => (p === undefined ? null : p));
function prepareWith(query, sql) {
        const text = toPg(sql);
        return {
            async get(...params) {
                const r = await query(text, clean(params));
                return r.rows[0];
            },
            async all(...params) {
                const r = await query(text, clean(params));
                return r.rows;
            },
            async run(...params) {
                const isInsert = /^\s*INSERT/i.test(text) && !/\bRETURNING\b/i.test(text);
                const r = await query(isInsert ? `${text} RETURNING id` : text, clean(params));
                return { lastInsertRowid: r.rows[0]?.id, changes: r.rowCount ?? 0 };
            },
        };
}
const db = {
    prepare(sql) {
        return prepareWith((text, params) => getPool().query(text, params), sql);
    },
    async transaction(callback) {
        const client = await getPool().connect();
        try {
            await client.query('BEGIN');
            const result = await callback({ prepare: (sql) => prepareWith((text, params) => client.query(text, params), sql) });
            await client.query('COMMIT');
            return result;
        } catch (err) {
            try { await client.query('ROLLBACK'); } catch { /* preserve the original transaction failure */ }
            throw err;
        } finally {
            client.release();
        }
    },
};
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  permissions TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS studio_settings (
  id SERIAL PRIMARY KEY,
  name TEXT DEFAULT 'Anmol VideoGraphy',
  tagline TEXT DEFAULT 'Capturing Eternal Memories with Cinematic Elegance',
  email TEXT,
  mobile TEXT,
  whatsapp_number TEXT,
  address TEXT,
  cancellation_policy TEXT,
  tax_rate DOUBLE PRECISION DEFAULT 18,
  advance_percentage DOUBLE PRECISION DEFAULT 30,
  manager_email TEXT
);
ALTER TABLE studio_settings ALTER COLUMN email DROP DEFAULT;
ALTER TABLE studio_settings ALTER COLUMN mobile DROP DEFAULT;
ALTER TABLE studio_settings ALTER COLUMN whatsapp_number DROP DEFAULT;
ALTER TABLE studio_settings ALTER COLUMN address DROP DEFAULT;
ALTER TABLE studio_settings ALTER COLUMN manager_email DROP DEFAULT;

CREATE TABLE IF NOT EXISTS services (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  starting_price DOUBLE PRECISION NOT NULL,
  duration_hours DOUBLE PRECISION DEFAULT 6,
  image_url TEXT NOT NULL,
  features_json TEXT,
  available_add_ons_json TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS packages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  badge TEXT,
  price DOUBLE PRECISION NOT NULL,
  original_price DOUBLE PRECISION,
  description TEXT NOT NULL,
  coverage_hours DOUBLE PRECISION NOT NULL,
  included_services_json TEXT,
  features_json TEXT,
  is_customizable INTEGER DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

ALTER TABLE packages ADD COLUMN IF NOT EXISTS price_max DOUBLE PRECISION;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_amount DOUBLE PRECISION;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_percent DOUBLE PRECISION;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS details_json TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS pricing_mode TEXT DEFAULT 'auto';
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_type TEXT DEFAULT 'percentage';
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_value DOUBLE PRECISION DEFAULT 0;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_enabled INTEGER DEFAULT 1;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_start_date TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS discount_end_date TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS display_order INTEGER DEFAULT 1;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS travel_policy TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS extra_travel_charge TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS advance_percentage DOUBLE PRECISION DEFAULT 30;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS terms TEXT;
ALTER TABLE packages ADD COLUMN IF NOT EXISTS updated_at TEXT;

CREATE TABLE IF NOT EXISTS add_ons (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL,
  unit_name TEXT DEFAULT 'per session',
  description TEXT
);

CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  booking_ref TEXT NOT NULL UNIQUE,
  customer_id INTEGER,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_mobile TEXT NOT NULL,
  event_type TEXT NOT NULL,
  package_id INTEGER,
  package_name TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_start_time TEXT DEFAULT '10:00',
  event_end_time TEXT DEFAULT '22:00',
  venue TEXT NOT NULL,
  city TEXT NOT NULL,
  guest_count INTEGER,
  special_requirements TEXT,
  total_amount DOUBLE PRECISION NOT NULL,
  advance_amount DOUBLE PRECISION NOT NULL,
  remaining_amount DOUBLE PRECISION NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'pending',
  booking_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS booking_items (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  item_name TEXT NOT NULL,
  quantity INTEGER DEFAULT 1,
  unit_price DOUBLE PRECISION NOT NULL,
  total_price DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS booking_submissions (
  id SERIAL PRIMARY KEY,
  request_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  response_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS booking_status_history (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  notes TEXT,
  changed_by_name TEXT DEFAULT 'System',
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_email_change_requests (
  id SERIAL PRIMARY KEY,
  admin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  old_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  approve_token_hash TEXT NOT NULL UNIQUE,
  reject_token_hash TEXT NOT NULL UNIQUE,
  verify_new_token_hash TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending_old_approval',
  expires_at BIGINT NOT NULL,
  old_decided_at BIGINT,
  completed_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_photos (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'Wedding',
  image_url TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);
ALTER TABLE gallery_photos ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE gallery_photos ADD COLUMN IF NOT EXISTS is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE gallery_photos ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gallery_photos ADD COLUMN IF NOT EXISTS published_at TEXT;

ALTER TABLE users ADD COLUMN IF NOT EXISTS backup_email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ALTER COLUMN mobile DROP NOT NULL;

CREATE TABLE IF NOT EXISTS availability_blocks (
  id SERIAL PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  reason TEXT DEFAULT 'Fully Booked / Studio Closed',
  created_by TEXT DEFAULT 'Manager'
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  payment_ref TEXT NOT NULL UNIQUE,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  amount DOUBLE PRECISION NOT NULL,
  payment_method TEXT NOT NULL,
  payment_type TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  razorpay_signature TEXT,
  status TEXT NOT NULL DEFAULT 'success',
  notes TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_mobile TEXT NOT NULL,
  total_amount DOUBLE PRECISION NOT NULL,
  advance_paid DOUBLE PRECISION NOT NULL,
  balance_due DOUBLE PRECISION NOT NULL,
  tax_amount DOUBLE PRECISION DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued',
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  mobile TEXT NOT NULL,
  role TEXT NOT NULL,
  skills_json TEXT,
  status TEXT DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS staff_assignments (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  role_assigned TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS equipment (
  id SERIAL PRIMARY KEY,
  asset_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER DEFAULT 1,
  condition TEXT DEFAULT 'excellent',
  availability TEXT DEFAULT 'available',
  purchase_date TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS inventory (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  stock INTEGER DEFAULT 0,
  price DOUBLE PRECISION NOT NULL,
  supplier TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT DEFAULT 'new_booking',
  is_read INTEGER DEFAULT 0,
  payload_json TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id SERIAL PRIMARY KEY,
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  recipient TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'legacy',
  status TEXT DEFAULT 'pending',
  attempt_count INTEGER DEFAULT 1,
  last_error TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);
ALTER TABLE notification_deliveries ALTER COLUMN status SET DEFAULT 'pending';

CREATE TABLE IF NOT EXISTS inquiries (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  email TEXT NOT NULL,
  event_type TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER,
  customer_name TEXT NOT NULL,
  event_type TEXT NOT NULL,
  rating INTEGER NOT NULL,
  title TEXT NOT NULL,
  comment TEXT NOT NULL,
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  is_featured INTEGER DEFAULT 0,
  reply TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS coupons (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL,
  discount_value DOUBLE PRECISION NOT NULL,
  min_booking_value DOUBLE PRECISION DEFAULT 0,
  start_date TEXT,
  expiry_date TEXT,
  max_uses INTEGER DEFAULT 100,
  current_uses INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS media_deliveries (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  media_type TEXT NOT NULL,
  file_url TEXT NOT NULL,
  thumbnail_url TEXT,
  access_token TEXT NOT NULL UNIQUE,
  expires_at TEXT,
  download_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS albums (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  cover_image_url TEXT,
  cover_public_id TEXT,
  external_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT
);
ALTER TABLE albums ADD COLUMN IF NOT EXISTS published_at TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS approved_at TEXT;
UPDATE gallery_photos SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE albums SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE reviews SET approved_at = created_at WHERE approved_at IS NULL AND status = 'approved';

CREATE TABLE IF NOT EXISTS album_images (
  id SERIAL PRIMARY KEY,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  public_id TEXT,
  caption TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS hero_slides (
  id SERIAL PRIMARY KEY,
  title TEXT,
  subtitle TEXT,
  image_url TEXT NOT NULL,
  public_id TEXT,
  crop_json TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT
);
ALTER TABLE albums ADD COLUMN IF NOT EXISTS published_at TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS approved_at TEXT;
UPDATE gallery_photos SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE albums SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE reviews SET approved_at = created_at WHERE approved_at IS NULL AND status = 'approved';

ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS end_date TEXT;
ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS updated_at TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS event_types_json TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deleted_at TEXT;
ALTER TABLE albums ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Wedding';
ALTER TABLE albums ADD COLUMN IF NOT EXISTS event_date TEXT;

CREATE TABLE IF NOT EXISTS social_media_links (
  id SERIAL PRIMARY KEY,
  platform TEXT NOT NULL,
  label TEXT,
  profile_url TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT
);
ALTER TABLE albums ADD COLUMN IF NOT EXISTS published_at TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS approved_at TEXT;
UPDATE gallery_photos SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE albums SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE reviews SET approved_at = created_at WHERE approved_at IS NULL AND status = 'approved';

CREATE TABLE IF NOT EXISTS social_posts (
  id SERIAL PRIMARY KEY,
  platform TEXT NOT NULL,
  post_url TEXT NOT NULL,
  embed_type TEXT NOT NULL DEFAULT 'post',
  caption TEXT NOT NULL,
  description TEXT,
  thumbnail_url TEXT,
  thumbnail_public_id TEXT,
  status TEXT NOT NULL DEFAULT 'published',
  is_featured INTEGER NOT NULL DEFAULT 0,
  comments_enabled INTEGER NOT NULL DEFAULT 1,
  display_order INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT
);
ALTER TABLE albums ADD COLUMN IF NOT EXISTS published_at TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS approved_at TEXT;
UPDATE gallery_photos SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE albums SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE reviews SET approved_at = created_at WHERE approved_at IS NULL AND status = 'approved';

CREATE TABLE IF NOT EXISTS social_post_likes (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest_identifier TEXT,
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE UNIQUE INDEX IF NOT EXISTS social_post_likes_user_uq
  ON social_post_likes (post_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS social_post_likes_guest_uq
  ON social_post_likes (post_id, guest_identifier) WHERE guest_identifier IS NOT NULL;

CREATE TABLE IF NOT EXISTS social_post_comments (
  id SERIAL PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  guest_name TEXT NOT NULL,
  comment_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved',
  created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at TEXT
);
ALTER TABLE albums ADD COLUMN IF NOT EXISTS published_at TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS approved_at TEXT;
UPDATE gallery_photos SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE albums SET published_at = created_at WHERE published_at IS NULL AND is_active = 1;
UPDATE reviews SET approved_at = created_at WHERE approved_at IS NULL AND status = 'approved';
`;
async function connectDB() {
    // connectDB applies the base schema; require explicit staging confirmation.
    assertStagingMigrationConfirmed();
    if (pool && poolTarget !== 'staging') {
        throw new Error('Refusing schema initialization because an application-target pool is already open.');
    }
    databaseTarget = 'staging';
    const maxRetries = 3;
    let lastErrorCode = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        let client;
        try {
            client = await getPool().connect();
            await client.query('BEGIN');
            await client.query(SCHEMA);
            await client.query('COMMIT');
            console.log('✅ Connected to Neon PostgreSQL and verified schema');
            return;
        }
        catch (err) {
            lastErrorCode = typeof err.code === 'string' && /^[A-Z0-9]{5}$/.test(err.code) ? err.code : null;
            try { if (client) await client.query('ROLLBACK'); } catch { /* preserve the original failure */ }
            console.error(`PostgreSQL schema initialization failed (attempt ${attempt}/${maxRetries}${lastErrorCode ? `, error code ${lastErrorCode}` : ''}).`);
            if (attempt < maxRetries) await new Promise((resolve) => setTimeout(resolve, 2000));
        } finally {
            client?.release();
        }
    }
    const error = new Error('Could not initialize the confirmed staging database after 3 attempts.');
    if (lastErrorCode) error.code = lastErrorCode;
    throw error;
}
async function checkSchemaReady() {
    const missing = await db.prepare(`
      SELECT required.table_name, required.column_name
      FROM (VALUES
        ('users', 'session_version'), ('users', 'backup_email'),
        ('password_reset_tokens', 'token_hash'), ('admin_email_change_requests', 'status'),
        ('packages', 'resource_reqs_json'),
        ('studio_settings', 'daily_booking_capacity'), ('studio_settings', 'cloudinary_api_secret'),
        ('availability_blocks', 'block_type'), ('availability_blocks', 'end_date'), ('availability_blocks', 'is_active'),
        ('studio_teams', 'team_type'),
        ('booking_resource_allocations', 'resource_id'), ('gallery_photos', 'media_type'), ('gallery_photos', 'is_active'), ('gallery_photos', 'published_at'),
        ('albums', 'title'), ('albums', 'category'), ('albums', 'event_date'), ('albums', 'published_at'), ('album_images', 'image_url'), ('hero_slides', 'image_url'),
        ('reviews', 'approved_at'),
        ('social_media_links', 'profile_url'), ('social_posts', 'post_url'), ('social_post_likes', 'post_id'), ('social_post_comments', 'comment_text'),
        ('bookings', 'event_start_time'), ('bookings', 'event_types_json'), ('bookings', 'deleted_at'), ('booking_items', 'booking_id'), ('booking_submissions', 'request_hash'),
        ('booking_status_history', 'booking_id'), ('payments', 'booking_id'),
        ('notifications', 'payload_json'), ('notification_deliveries', 'status'), ('notification_deliveries', 'purpose')
      ) AS required(table_name, column_name)
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns c
        WHERE c.table_schema = current_schema()
          AND c.table_name = required.table_name AND c.column_name = required.column_name
      )
    `).all();
    if (missing.length) {
        const error = new Error('Database schema is not ready; required columns are missing.');
        error.safeDetails = missing
            .map(({ table_name, column_name }) => `${table_name}.${column_name}`)
            .filter((name) => /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(name));
        throw error;
    }
    const missingIndexes = await db.prepare(`
      SELECT required.index_name
      FROM (VALUES
        ('availability_blocks_one_full_date_uq'),
        ('availability_blocks_one_capacity_uq'),
        ('availability_blocks_one_timeslot_uq'),
        ('availability_blocks_one_team_block_uq'),
        ('availability_blocks_one_equipment_block_uq'),
        ('notifications_one_booking_request_uq'),
        ('notification_deliveries_once_per_purpose_uq'),
        ('admin_email_change_one_active_uq')
      ) AS required(index_name)
      WHERE NOT EXISTS (
        SELECT 1 FROM pg_indexes i
        WHERE i.schemaname = current_schema()
          AND i.indexname = required.index_name
          AND i.indexdef ILIKE 'CREATE UNIQUE INDEX%'
      )
    `).all();
    if (missingIndexes.length) {
        const error = new Error('Database safety indexes are missing.');
        error.safeDetails = missingIndexes
            .map(({ index_name }) => index_name)
            .filter((name) => /^[a-z_][a-z0-9_]*$/.test(name));
        throw error;
    }
}
// Alias for backward compatibility

module.exports = { connectDB, initDatabase: connectDB, checkSchemaReady, db };
