require('dotenv').config();
const bcrypt = require('bcryptjs');
const { connectDB, db } = require('./database');

async function setupOwner() {
    const email = String(process.env.INITIAL_OWNER_EMAIL || '').trim().toLowerCase();
    const name = String(process.env.INITIAL_OWNER_NAME || '').trim();
    const initialPassword = String(process.env.INITIAL_OWNER_PASSWORD || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
        throw new Error('Set INITIAL_OWNER_EMAIL and INITIAL_OWNER_NAME before running setup.');
    }
    const passwordHash = initialPassword ? await bcrypt.hash(initialPassword, 12) : '';
    await connectDB();
    await db.transaction(async (tx) => {
        await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get('owner-setup');
        await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(`user-email:${email}`);
        if (await tx.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get('owner')) {
            throw new Error('An owner already exists. Use admin settings to change the email.');
        }
        if (await tx.prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(backup_email) = ? LIMIT 1').get(email, email)) {
            throw new Error('The email is already in use.');
        }
        await tx.prepare('INSERT INTO users (email, password_hash, full_name, mobile, role, permissions) VALUES (?, ?, ?, ?, ?, ?)')
            .run(email, passwordHash, name, '', 'owner', JSON.stringify(['all']));
    });
    console.log(passwordHash
        ? 'Owner configured. Sign in with your registered email and password.'
        : 'Owner configured without a password. Use Forgot Password on the login page to set your password.');
}

setupOwner().then(() => process.exit(0)).catch(() => {
    console.error('Owner setup failed. Connection details were not logged.');
    process.exit(1);
});
