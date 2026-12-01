const { db } = require('./database');
const { migrateAvailabilitySchema } = require('./migrateAvailability');

const packages = [
    {
        name: 'Silver', badge: 'Entry Package', price: 22000,
        description: 'Traditional wedding coverage with a printed album.',
        note: 'More than 30 km from our studio may incur additional charges.',
        services: ['Traditional Video', 'Traditional Photo'],
        details: { tier: 'Basic wedding coverage', days: '4 Days Coverage', album: '20 Pages Album, 12×36 (120–130 photos)', pendrive: '1 Pendrive, 32 GB', drone: 'Not included' },
        features: ['Traditional Video', 'Traditional Photo', '1 Reel Video / Highlight Video', '20 Pages Album, Size 12×36', '120–130 Photos in Album', 'Full HD Video', '1 Pendrive, 32 GB', '4 Days Coverage'],
    },
    {
        name: 'Gold', badge: 'Most Popular', price: 28000, price_max: 30000,
        description: 'Cinematic storytelling with gimbal, baraat drone and a larger album.',
        note: 'More than 30 km from our studio may incur additional charges.',
        services: ['Traditional Video', 'Traditional Photo', 'Cinematic Teaser'],
        details: { tier: 'Cinematic content, gimbal, drone and a larger album', days: '4 Days Coverage', album: '30 Pages Album, 14×40 (180–200 photos)', pendrive: '1 Pendrive, 64 GB', drone: '1 Day Drone Shoot (Baraat)' },
        features: ['Traditional Video', 'Traditional Photo', '1 Haldi Reel Video', '1 Mehndi Reel Video', '1 Cinematic Wedding Teaser', '30 Pages Album, Size 14×40', '180–200 Photos in Album', 'Video with Gimbal Shoot', '1 Day Drone Shoot (Baraat)', '4 Days Coverage', '1 Pendrive, 64 GB'],
    },
    {
        name: 'Diamond', badge: 'Ultimate Package', price: 40000,
        description: 'Cinematic and candid photography, frames and a wedding highlight film.',
        services: ['Traditional Video', 'Cinematic Photo', 'Candid Photography', 'Wedding Highlight Video'],
        details: { tier: 'Cinematic and candid photography, frames, reels and a highlight film', days: '4 Days Coverage', album: '35 Pages Album, 14×40 (220–230 photos)', pendrive: '1 Pendrive, 64 GB', drone: '1 Day Drone Shoot (Baraat)' },
        features: ['Traditional Video', 'Cinematic Photo', 'Candid Photography', '35 Pages Album, Size 14×40', '220–230 Photos in Album', 'Cinematic Haldi Reel', 'Cinematic Mehndi Reel', 'Cinematic Wedding Teaser', '4 Reel Videos', 'Wedding Highlight Video', 'Gimbal Shoot Video', '1 Day Drone Shoot (Baraat)', '10 Photo Frames, 2×3 Feet', '1 Pendrive, 64 GB', '4 Days Coverage'],
    },
];

async function seedDatabase() {
    await migrateAvailabilitySchema();
    await db.transaction(async (tx) => {
        await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get('studio-initialization');
        const settings = await tx.prepare('SELECT id FROM studio_settings LIMIT 1').get();
        if (!settings) {
            await tx.prepare(`INSERT INTO studio_settings (name, tagline, email, mobile, whatsapp_number, address, manager_email)
                VALUES (?, ?, ?, ?, ?, ?, ?)`).run('Anmol VideoGraphy', '', '', '', '', '', '');
        }
        const existing = await tx.prepare('SELECT id FROM packages LIMIT 1').get();
        if (existing) return;
        const insert = tx.prepare(`INSERT INTO packages (name, badge, price, price_max, description, coverage_hours, note, included_services_json, features_json, details_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const p of packages) {
            await insert.run(p.name, p.badge, p.price, p.price_max || null, p.description, 96, p.note || null,
                JSON.stringify(p.services), JSON.stringify(p.features), JSON.stringify(p.details));
        }
    });
}

if (require.main === module) {
    seedDatabase().then(() => process.exit(0)).catch(() => {
        console.error('Database initialization failed. Connection details were not logged.');
        process.exit(1);
    });
}

module.exports = { seedDatabase };
