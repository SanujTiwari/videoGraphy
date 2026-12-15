const { db, connectDB } = require('./database');
const { assertStagingMigrationConfirmed } = require('./stagingSafety');

async function migrateAvailabilitySchema() {
  assertStagingMigrationConfirmed();
  await connectDB();
  await db.transaction(async (tx) => {
  // All migration DDL is transactional; errors roll back the complete migration.
  await tx.prepare("ALTER TABLE studio_settings ADD COLUMN IF NOT EXISTS daily_booking_capacity INTEGER DEFAULT 3").run();
  await tx.prepare("ALTER TABLE studio_settings ADD COLUMN IF NOT EXISTS buffer_hours DOUBLE PRECISION DEFAULT 1.0").run();
  await tx.prepare("ALTER TABLE studio_settings ADD COLUMN IF NOT EXISTS studio_timezone TEXT DEFAULT 'Asia/Kolkata'").run();

  // 2. Package resource requirements
  await tx.prepare("ALTER TABLE packages ADD COLUMN IF NOT EXISTS resource_reqs_json TEXT").run();

  // 3. Studio Teams table
  await tx.prepare(`
    CREATE TABLE IF NOT EXISTS studio_teams (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      team_type TEXT NOT NULL,
      leader_name TEXT,
      leader_mobile TEXT,
      member_count INTEGER DEFAULT 2,
      status TEXT NOT NULL DEFAULT 'active',
      notes TEXT,
      created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
    )
  `).run();

  // 4. Equipment enhancement
  await tx.prepare("ALTER TABLE equipment ADD COLUMN IF NOT EXISTS assigned_team_id INTEGER REFERENCES studio_teams(id) ON DELETE SET NULL").run();
  await tx.prepare("ALTER TABLE equipment ADD COLUMN IF NOT EXISTS serial_number TEXT").run();

  // 5. Booking Resource Allocations
  await tx.prepare(`
    CREATE TABLE IF NOT EXISTS booking_resource_allocations (
      id SERIAL PRIMARY KEY,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      resource_type TEXT NOT NULL,
      resource_id INTEGER NOT NULL,
      resource_name TEXT NOT NULL,
      allocated_start_time TEXT,
      allocated_end_time TEXT,
      status TEXT NOT NULL DEFAULT 'allocated',
      created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
    )
  `).run();

  // 6. Upgraded Availability Blocks
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS block_type TEXT DEFAULT 'date'").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS start_time TEXT").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS end_time TEXT").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS target_team_id INTEGER REFERENCES studio_teams(id) ON DELETE CASCADE").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS target_equipment_id INTEGER REFERENCES equipment(id) ON DELETE CASCADE").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS max_capacity INTEGER").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS end_date TEXT").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS is_active INTEGER NOT NULL DEFAULT 1").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS updated_at TEXT").run();
  await tx.prepare("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS event_types_json TEXT").run();
  await tx.prepare("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deleted_at TEXT").run();
  await tx.prepare("ALTER TABLE albums ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Wedding'").run();
  await tx.prepare("ALTER TABLE albums ADD COLUMN IF NOT EXISTS event_date TEXT").run();
  await tx.prepare("ALTER TABLE availability_blocks ADD COLUMN IF NOT EXISTS created_at TEXT DEFAULT to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')").run();

  const duplicates = await tx.prepare(`
    SELECT date FROM availability_blocks
    WHERE block_type = 'date' OR block_type IS NULL
    GROUP BY date HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  const duplicateCapacity = await tx.prepare(`
    SELECT date FROM availability_blocks WHERE block_type = 'capacity'
    GROUP BY date HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  const duplicateTime = await tx.prepare(`
    SELECT date FROM availability_blocks WHERE block_type = 'time_slot'
    GROUP BY date, COALESCE(start_time, ''), COALESCE(end_time, '') HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  const duplicateTeam = await tx.prepare(`
    SELECT date FROM availability_blocks WHERE block_type = 'team' AND target_team_id IS NOT NULL
    GROUP BY date, target_team_id, COALESCE(start_time, ''), COALESCE(end_time, '') HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  const duplicateEquipment = await tx.prepare(`
    SELECT date FROM availability_blocks WHERE block_type = 'equipment' AND target_equipment_id IS NOT NULL
    GROUP BY date, target_equipment_id, COALESCE(start_time, ''), COALESCE(end_time, '') HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  if (duplicates || duplicateCapacity || duplicateTime || duplicateTeam || duplicateEquipment) {
    throw new Error('Duplicate availability blocks prevent safe scoped-constraint migration.');
  }

  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS availability_blocks_one_full_date_uq
    ON availability_blocks (date) WHERE block_type = 'date' OR block_type IS NULL`).run();
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS availability_blocks_one_capacity_uq
    ON availability_blocks (date) WHERE block_type = 'capacity'`).run();
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS availability_blocks_one_timeslot_uq
    ON availability_blocks (date, (COALESCE(start_time, '')), (COALESCE(end_time, '')))
    WHERE block_type = 'time_slot'`).run();
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS availability_blocks_one_team_block_uq
    ON availability_blocks (date, target_team_id, (COALESCE(start_time, '')), (COALESCE(end_time, '')))
    WHERE block_type = 'team' AND target_team_id IS NOT NULL`).run();
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS availability_blocks_one_equipment_block_uq
    ON availability_blocks (date, target_equipment_id, (COALESCE(start_time, '')), (COALESCE(end_time, '')))
    WHERE block_type = 'equipment' AND target_equipment_id IS NOT NULL`).run();
  await tx.prepare("ALTER TABLE availability_blocks DROP CONSTRAINT IF EXISTS availability_blocks_date_key").run();

  // 9. Gallery photos media support & Cloudinary settings
  await tx.prepare("ALTER TABLE gallery_photos ADD COLUMN IF NOT EXISTS media_type TEXT DEFAULT 'image'").run();
  await tx.prepare("ALTER TABLE gallery_photos ADD COLUMN IF NOT EXISTS public_id TEXT").run();
  await tx.prepare("ALTER TABLE studio_settings ADD COLUMN IF NOT EXISTS cloudinary_cloud_name TEXT").run();
  await tx.prepare("ALTER TABLE studio_settings ADD COLUMN IF NOT EXISTS cloudinary_api_key TEXT").run();
  await tx.prepare("ALTER TABLE studio_settings ADD COLUMN IF NOT EXISTS cloudinary_api_secret TEXT").run();
  await tx.prepare("ALTER TABLE notification_deliveries ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'legacy'").run();

  // Classify existing email delivery rows without changing their send state or recipient.
  await tx.prepare(`WITH ranked AS (
    SELECT d.id, n.type,
           LOWER(COALESCE(d.recipient, '')) AS recipient,
           LOWER(COALESCE(n.payload_json::jsonb ->> 'customer_email', '')) AS customer_email,
           ROW_NUMBER() OVER (PARTITION BY d.notification_id, LOWER(COALESCE(d.recipient, '')) ORDER BY d.id) AS recipient_position,
           COUNT(*) OVER (PARTITION BY d.notification_id, LOWER(COALESCE(d.recipient, ''))) AS recipient_count
    FROM notification_deliveries d
    JOIN notifications n ON n.id = d.notification_id
    WHERE d.purpose = 'legacy' AND d.channel = 'email'
  )
  UPDATE notification_deliveries d SET purpose = CASE
    WHEN ranked.type = 'status_update' THEN 'booking_status'
    WHEN ranked.type = 'new_booking' AND ranked.recipient = ranked.customer_email
      AND ranked.recipient_count > 1 AND ranked.recipient_position = 1 THEN 'booking_manager'
    WHEN ranked.type = 'new_booking' AND ranked.recipient = ranked.customer_email THEN 'booking_customer'
    WHEN ranked.type = 'new_booking' THEN 'booking_manager'
    ELSE 'legacy'
  END
  FROM ranked WHERE d.id = ranked.id`).run();

  const duplicateBookingNotifications = await tx.prepare(`
    SELECT booking_id FROM notifications WHERE type = 'new_booking' AND booking_id IS NOT NULL
    GROUP BY booking_id HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  const duplicateDeliveries = await tx.prepare(`
    SELECT notification_id FROM notification_deliveries
    WHERE purpose <> 'legacy'
    GROUP BY notification_id, purpose HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  if (duplicateBookingNotifications || duplicateDeliveries) {
    throw new Error('Duplicate notification records prevent safe deduplication indexes.');
  }
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS notifications_one_booking_request_uq
    ON notifications (booking_id) WHERE type = 'new_booking' AND booking_id IS NOT NULL`).run();
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS notification_deliveries_once_per_purpose_uq
    ON notification_deliveries (notification_id, purpose) WHERE purpose <> 'legacy'`).run();
  await tx.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS admin_email_change_one_active_uq
    ON admin_email_change_requests (admin_user_id) WHERE status IN ('pending_old_approval', 'approved_pending_new_verify')`).run();
  });

  console.log('✅ Availability, Resource, and Cloudinary Media Schema migration completed successfully!');
}

if (require.main === module) {
  migrateAvailabilitySchema()
    .then(() => process.exit(0))
    .catch(() => {
      console.error('Database migration failed. Connection details were not logged.');
      process.exit(1);
    });
}

module.exports = { migrateAvailabilitySchema };
