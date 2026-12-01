# Server configuration

Copy `.env.example` to `.env` and set `DATABASE_URL`, a random `JWT_SECRET` of
at least 32 bytes, `RESEND_API_KEY`, and `EMAIL_FROM` from a verified Resend
domain. Set `NODE_ENV=production` and `FRONTEND_URL` to the exact browser
origin in production; multiple origins can be comma-separated. Never commit
these values. Set `VITE_API_URL` in the client to the backend origin when it
is not `http://localhost:5000`.

The server refuses to start without a sufficiently long `JWT_SECRET`. Changing
this secret invalidates existing sessions and outstanding reset tokens.
No reset or confirmation token is logged or returned in API responses. Real delivery
requires a working Resend configuration.

Schema and seed operations are staging-only in this application. Keep the
production `DATABASE_URL` unchanged. Configure a separate `STAGING_DATABASE_URL`
for the intended Neon staging branch and set `STAGING_NEON_EXPECTED_HOST` to
that branch's exact endpoint hostname and `STAGING_NEON_EXPECTED_DATABASE` to
the exact database name shown in Neon Console. The guard rejects the production
hostname even when its database path differs. Schema changes require these
values and the explicit `--confirm-staging` argument. From `server/`, run
`npm run seed -- --confirm-staging` only after verifying the endpoint and a
restorable staging backup. To apply the schema migration without package
seeding, use `npm run migrate:staging -- --confirm-staging`. Both commands use
only `STAGING_DATABASE_URL`; they never fall back to `DATABASE_URL`. Keep the
production `DATABASE_URL` configured so the guard can reject a staging URL on
the production Neon hostname; it is used for comparison only during staging
operations.
For a staging server run or startup schema check, explicitly set
`APP_DATABASE_TARGET=staging`; that target also requires the exact Neon host
match and has no `DATABASE_URL` fallback. Leave it unset (or set it to
`production`) for the application runtime that uses `DATABASE_URL`.
The auto-discovered Prisma config delegates to the guarded staging config, but
there is no Prisma database-changing package script. Prisma does not accept the
custom `--confirm-staging` option, so Prisma database-changing commands are
intentionally disabled until a wrapper can enforce confirmation and invoke the
CLI safely. Use the guarded application migration command.

After initializing a new staging database, set `INITIAL_OWNER_EMAIL` and
`INITIAL_OWNER_NAME` locally and run
`npm run setup-owner -- --confirm-staging`. The command refuses to replace an
existing owner. Existing owner and customer records are never
deleted by initialization. Edit the primary and backup owner addresses in
Settings after signing in; each change requires a code sent to the new address
and invalidates previous sessions.

Startup checks schema readiness but does not run migrations or insert data.
After identifying the staging target and verifying a backup, run the staging
seed command above
explicitly to apply the existing schema changes and create blank studio
settings and Silver, Gold and Diamond packages only when their tables are
empty. The migration now checks for scoped duplicate blocks and applies its
DDL in a transaction before replacing the date-wide constraint with scoped
unique indexes. It still requires a verified backup. It does not create demo
users, bookings, teams or equipment.
Configure contact details and actual resources in the dashboard before accepting bookings.
This version requires the `booking_submissions` table created by that command;
the server will refuse to start if the checked schema is missing. The startup
check is not a complete migration-history or data-integrity verification.

Booking notifications use Resend and the booking notification email in studio
settings. Failed deliveries are recorded as failed, not simulated. Tracking and
invoice downloads require sign-in using the booking email. Online payments are
disabled until orders, amounts, and verified payments can be reconciled on the
server. Do not enable the existing payment endpoints without completing that
work.

Cloudinary environment credentials take precedence over database settings.
Rotate them through the deployment provider when environment values are set;
the dashboard cannot override them. Older credentials may remain in
`studio_settings` as plaintext, so restrict database and backup access and
review and remove obsolete credentials only after an approved backup. Existing
client media links can expose the underlying storage URL; an expired app link
does not revoke a publicly accessible file URL.

For credential cleanup, first take and verify a private staging backup, then
confirm that environment-based uploads work. Review only whether the legacy
Cloudinary columns are populated; do not select or log their values. After
provider-side rotation and a successful upload/gallery check, clear the three
legacy credential columns in a separately reviewed database change. This
repository audit did not inspect those values or rotate provider credentials.

Run `npm test` for isolated tests. They do not connect to PostgreSQL or send
email; integration, concurrency, delivery and deployment checks require a
separate test database and verified provider configuration.

## Backup, migration and recovery

Backups are not scheduled by this application. Before deployment, configure
your PostgreSQL provider's automated daily backups and point-in-time recovery,
or schedule `pg_dump --format=custom` using a restricted database account.
Store encrypted backups in private, access-controlled storage in a separate
location. Retain at least 30 daily backups, or longer where business or legal
requirements require it. Configure monitoring for failed or missing backups.
Keep connection credentials in a protected PostgreSQL service file or
`PGPASSFILE`, not in command lines, logs, or the repository.

Before any migration, confirm the database and environment in the provider
console, take a fresh backup and confirm it is restorable. The current schema
scripts include `DROP CONSTRAINT`, and run as multiple statements; a failed
migration can leave a partially changed schema. Test the migration on a
separate staging copy first. Stop application writes during a production
migration, then run `npm run seed` against the confirmed target. Compare
record counts and check application health afterward.

At least monthly, restore a recent backup into a **separate, empty test
database** using `pg_restore --dbname=<test-service> <backup-file>`, with
credentials supplied securely. Verify key table counts, relationships and
sample application workflows; record the result and restore time. Never use a
production database as the restore target. Provider-managed backups need their
own tested recovery procedure. No backup or restoration has been verified by
these instructions alone.
