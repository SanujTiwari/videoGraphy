const { Router } = require("express");
const { db } = require("../db/database");
const { requireRole, authenticateToken } = require("../middleware/auth");
const { checkAvailability, APPROVED_STATUSES, validDate, validTime } = require("../services/availabilityService");

const router = Router();

// GET /api/availability - Public availability calendar check
router.get('/', async (req, res) => {
    const blockedDates = await db.prepare('SELECT id, date, end_date, block_type, start_time, end_time, reason, is_active FROM availability_blocks WHERE COALESCE(is_active, 1) = 1 ORDER BY date ASC').all();
    const studio = await db.prepare('SELECT daily_booking_capacity FROM studio_settings LIMIT 1').get() || {};
    const maxCapacity = studio.daily_booking_capacity || 3;

    // Both approved and pending bookings for public transparency / capacity calculations
    const approvedMarks = APPROVED_STATUSES.map(() => '?').join(',');
    const bookedEvents = await db.prepare(`
        SELECT event_date, event_start_time, event_end_time
        FROM bookings
        WHERE deleted_at IS NULL AND booking_status IN (${approvedMarks})
        ORDER BY event_date ASC, event_start_time ASC
    `).all(...APPROVED_STATUSES);

    return res.json({
        blocked_dates: blockedDates,
        booked_events: bookedEvents,
        daily_capacity: maxCapacity,
    });
});

// GET /api/availability/check - Real-time slot & resource availability checker
router.get('/check', async (req, res) => {
    try {
        const { date, start_time, end_time, package_id } = req.query;
        if (!date) return res.status(400).json({ error: 'Date is required.' });

        const result = await checkAvailability({
            date,
            startTime: start_time || '10:00',
            endTime: end_time || '22:00',
            packageId: package_id ? Number(package_id) : null,
        });

        return res.json(result);
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }
});

// ---------------- ADMIN ENDPOINTS (Owner / Manager) ----------------

// GET /api/availability/admin/overview - Full admin view with teams, equipment, blocks, and detailed bookings
router.get('/admin/overview', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const teams = await db.prepare('SELECT * FROM studio_teams ORDER BY id ASC').all();
    const equipment = await db.prepare('SELECT * FROM equipment ORDER BY category ASC, id ASC').all();
    const blocks = await db.prepare(`
        SELECT ab.*, 
               st.name as target_team_name, 
               eq.name as target_equipment_name, eq.asset_id as target_equipment_asset
        FROM availability_blocks ab
        LEFT JOIN studio_teams st ON ab.target_team_id = st.id
        LEFT JOIN equipment eq ON ab.target_equipment_id = eq.id
        ORDER BY ab.date ASC, ab.id DESC
    `).all();

    const studio = await db.prepare('SELECT daily_booking_capacity, buffer_hours, studio_timezone FROM studio_settings LIMIT 1').get() || {};

    const bookings = await db.prepare(`
        SELECT b.id, b.booking_ref, b.customer_name, b.customer_mobile, b.event_type, 
               b.package_name, b.event_date, b.event_start_time, b.event_end_time, 
               b.venue, b.total_amount, b.booking_status, b.payment_status,
               COALESCE((
                 SELECT json_agg(json_build_object(
                   'resource_type', bra.resource_type,
                   'resource_id', bra.resource_id,
                   'resource_name', bra.resource_name
                 ))
                 FROM booking_resource_allocations bra
                 WHERE bra.booking_id = b.id AND bra.status = 'allocated'
               ), '[]'::json) as allocated_resources
        FROM bookings b
        WHERE b.deleted_at IS NULL AND b.booking_status != 'cancelled'
        ORDER BY b.event_date ASC, b.event_start_time ASC
    `).all();

    return res.json({
        teams,
        equipment,
        blocks,
        bookings,
        settings: {
            daily_booking_capacity: studio.daily_booking_capacity || 3,
            buffer_hours: studio.buffer_hours || 1.0,
            timezone: studio.studio_timezone || 'Asia/Kolkata',
        },
    });
});

// --- TEAM MANAGEMENT ---

// POST /api/availability/admin/teams - Create new team
router.post('/admin/teams', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { name, team_type, leader_name, leader_mobile, member_count, notes } = req.body;
    if (!name || !team_type) return res.status(400).json({ error: 'Team name and team type are required.' });

    try {
        const stmt = db.prepare(`
            INSERT INTO studio_teams (name, team_type, leader_name, leader_mobile, member_count, status, notes)
            VALUES (?, ?, ?, ?, ?, 'active', ?)
        `);
        const result = await stmt.run(name, team_type, leader_name || null, leader_mobile || null, Number(member_count) || 2, notes || null);
        return res.status(201).json({ message: 'Team created successfully', id: Number(result.lastInsertRowid) });
    } catch (err) {
        return res.status(400).json({ error: err.message.includes('unique') ? 'Team name already exists.' : err.message });
    }
});

// PATCH /api/availability/admin/teams/:id - Update team
router.patch('/admin/teams/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { name, team_type, leader_name, leader_mobile, member_count, status, notes } = req.body;
    await db.prepare(`
        UPDATE studio_teams SET
            name = COALESCE(?, name),
            team_type = COALESCE(?, team_type),
            leader_name = COALESCE(?, leader_name),
            leader_mobile = COALESCE(?, leader_mobile),
            member_count = COALESCE(?, member_count),
            status = COALESCE(?, status),
            notes = COALESCE(?, notes)
        WHERE id = ?
    `).run(name, team_type, leader_name, leader_mobile, member_count ? Number(member_count) : null, status, notes, req.params.id);

    return res.json({ message: 'Team updated successfully' });
});

// DELETE /api/availability/admin/teams/:id - Delete team
router.delete('/admin/teams/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    try {
        await db.prepare("DELETE FROM studio_teams WHERE id = ?").run(req.params.id);
        return res.json({ message: 'Team deleted successfully' });
    } catch (err) {
        // If referenced by past allocation, mark inactive safely
        await db.prepare("UPDATE studio_teams SET status = 'inactive' WHERE id = ?").run(req.params.id);
        return res.json({ message: 'Team marked inactive' });
    }
});

// --- EQUIPMENT MANAGEMENT ---

// POST /api/availability/admin/equipment - Add equipment asset
router.post('/admin/equipment', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { asset_id, name, category, quantity, condition, availability, assigned_team_id, notes } = req.body;
    if (!asset_id || !name || !category) return res.status(400).json({ error: 'Asset ID, name, and category are required.' });

    try {
        const stmt = db.prepare(`
            INSERT INTO equipment (asset_id, name, category, quantity, condition, availability, assigned_team_id, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const result = await stmt.run(
            asset_id,
            name,
            category,
            Number(quantity) || 1,
            condition || 'excellent',
            availability || 'available',
            assigned_team_id ? Number(assigned_team_id) : null,
            notes || null
        );
        return res.status(201).json({ message: 'Equipment added successfully', id: Number(result.lastInsertRowid) });
    } catch (err) {
        return res.status(400).json({ error: err.message.includes('unique') ? 'Asset ID already exists.' : err.message });
    }
});

// PATCH /api/availability/admin/equipment/:id - Update equipment asset
router.patch('/admin/equipment/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { name, category, quantity, condition, availability, assigned_team_id, notes } = req.body;
    await db.prepare(`
        UPDATE equipment SET
            name = COALESCE(?, name),
            category = COALESCE(?, category),
            quantity = COALESCE(?, quantity),
            condition = COALESCE(?, condition),
            availability = COALESCE(?, availability),
            assigned_team_id = ?,
            notes = COALESCE(?, notes)
        WHERE id = ?
    `).run(
        name,
        category,
        quantity ? Number(quantity) : null,
        condition,
        availability,
        assigned_team_id !== undefined ? (assigned_team_id ? Number(assigned_team_id) : null) : null,
        notes,
        req.params.id
    );

    return res.json({ message: 'Equipment updated successfully' });
});

// DELETE /api/availability/admin/equipment/:id - Delete equipment asset
router.delete('/admin/equipment/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    try {
        await db.prepare("DELETE FROM equipment WHERE id = ?").run(req.params.id);
        return res.json({ message: 'Equipment kit deleted successfully' });
    } catch (err) {
        // If referenced by past allocation, mark retired
        await db.prepare("UPDATE equipment SET availability = 'maintenance' WHERE id = ?").run(req.params.id);
        return res.json({ message: 'Equipment kit marked in maintenance' });
    }
});

// --- MANUAL BLOCKS (Date, Time Slot, Team, Equipment, Capacity) ---

async function validateBlockChange({ id = 0, date, end_date, type, start_time, end_time, target_team_id, target_equipment_id, max_capacity, is_active }) {
    if (!validDate(date)) return { status: 400, error: 'Enter a valid start date (YYYY-MM-DD).' };
    const effectiveEndDate = end_date && String(end_date).trim() ? String(end_date).trim() : date;
    if (!validDate(effectiveEndDate)) return { status: 400, error: 'Enter a valid end date (YYYY-MM-DD).' };
    if (effectiveEndDate < date) return { status: 400, error: 'End date cannot be earlier than start date.' };
    const rangeDays = Math.round((Date.parse(`${effectiveEndDate}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000);
    if (rangeDays > 365) return { status: 400, error: 'Date range block cannot exceed 365 days.' };

    if (!['date', 'time_slot', 'team', 'equipment', 'capacity'].includes(type)) {
        return { status: 400, error: 'Invalid block type.' };
    }
    if ((type === 'time_slot' || start_time || end_time) && (!validTime(start_time) || !validTime(end_time))) {
        return { status: 400, error: 'Enter a valid start and end time.' };
    }
    if (type === 'team' && (!Number.isInteger(Number(target_team_id)) || Number(target_team_id) < 1)) {
        return { status: 400, error: 'Choose a valid team for this block.' };
    }
    if (type === 'equipment' && (!Number.isInteger(Number(target_equipment_id)) || Number(target_equipment_id) < 1)) {
        return { status: 400, error: 'Choose valid equipment for this block.' };
    }
    if (type === 'capacity' && (!Number.isInteger(Number(max_capacity)) || Number(max_capacity) < 0)) {
        return { status: 400, error: 'Capacity blocks require a whole-number limit of zero or more.' };
    }

    if (is_active) {
        // Check overlapping active blocks of the same scope
        const overlapStmt = db.prepare(`
            SELECT id, date, end_date, block_type, start_time, end_time, target_team_id, target_equipment_id
            FROM availability_blocks
            WHERE id != ?
              AND COALESCE(is_active, 1) = 1
              AND date <= ?
              AND COALESCE(end_date, date) >= ?
        `);
        const overlapCandidates = typeof overlapStmt.all === 'function'
            ? await overlapStmt.all(id || 0, effectiveEndDate, date)
            : [];

        for (const existing of overlapCandidates) {
            const existingType = existing.block_type || 'date';
            if (existingType !== type) continue;
            if (type === 'date' || type === 'capacity') {
                return { status: 409, error: `This date range overlaps an existing ${type === 'date' ? 'full-day' : 'capacity'} block (${existing.date}${existing.end_date && existing.end_date !== existing.date ? ` to ${existing.end_date}` : ''}).` };
            }
            if (type === 'team' && Number(existing.target_team_id) !== Number(target_team_id)) continue;
            if (type === 'equipment' && Number(existing.target_equipment_id) !== Number(target_equipment_id)) continue;
            if ((existing.start_time || '00:00') === (start_time || '00:00') && (existing.end_time || '00:00') === (end_time || '00:00')) {
                return { status: 409, error: 'An overlapping block already exists for this schedule.' };
            }
        }

        // Check existing confirmed/approved bookings in the range
        if (type === 'date') {
            const approvedMarks = APPROVED_STATUSES.map(() => '?').join(',');
            const conflictStmt = db.prepare(`
                SELECT booking_ref, event_date, customer_name
                FROM bookings
                WHERE deleted_at IS NULL AND event_date BETWEEN ? AND ?
                  AND booking_status IN (${approvedMarks})
                ORDER BY event_date ASC
                LIMIT 3
            `);
            const conflictingBookings = typeof conflictStmt.all === 'function'
                ? await conflictStmt.all(date, effectiveEndDate, ...APPROVED_STATUSES)
                : [];

            if (conflictingBookings.length > 0) {
                const refs = conflictingBookings.map(b => `${b.booking_ref} (${b.event_date})`).join(', ');
                return { status: 409, error: `Cannot block dates with existing confirmed bookings: ${refs}.` };
            }
        }
    }

    return { effectiveEndDate };
}

// POST /api/availability/admin/blocks - Create manual block
router.post('/admin/blocks', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const { date, end_date, block_type, start_time, end_time, target_team_id, target_equipment_id, max_capacity, reason, is_active = 1 } = req.body;
    const type = block_type || 'date';
    const activeFlag = is_active === 0 || is_active === false ? 0 : 1;

    const check = await validateBlockChange({
        date,
        end_date,
        type,
        start_time,
        end_time,
        target_team_id,
        target_equipment_id,
        max_capacity,
        is_active: activeFlag,
    });
    if (check.error) return res.status(check.status).json({ error: check.error });

    try {
        const stmt = db.prepare(`
            INSERT INTO availability_blocks (
                date, end_date, reason, created_by, block_type, start_time, end_time,
                target_team_id, target_equipment_id, max_capacity, is_active
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const result = await stmt.run(
            date,
            check.effectiveEndDate,
            reason || 'Studio Block',
            req.user?.full_name || 'Manager',
            type,
            start_time || null,
            end_time || null,
            target_team_id ? Number(target_team_id) : null,
            target_equipment_id ? Number(target_equipment_id) : null,
            max_capacity !== undefined && max_capacity !== '' ? Number(max_capacity) : null,
            activeFlag
        );

        const label = check.effectiveEndDate !== date ? `${date} to ${check.effectiveEndDate}` : date;
        return res.status(201).json({ id: Number(result.lastInsertRowid), message: `Manual block created successfully (${label}).` });
    } catch (err) {
        if (err.code === '23P01' || err.code === '23505') {
            const messages = {
                time_slot: 'This time slot overlaps an existing blocked time slot.',
                team: 'This team already has an overlapping block during the selected time.',
                equipment: 'This equipment already has an overlapping block during the selected time.',
            };
            return res.status(409).json({ error: messages[type] || 'A conflicting availability block already exists for the selected schedule.' });
        }
        return res.status(400).json({ error: err.message });
    }
});

// PATCH /api/availability/admin/blocks/:id - Edit or toggle manual block
router.patch('/admin/blocks/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid block ID.' });
    const existing = await db.prepare('SELECT * FROM availability_blocks WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Manual block not found.' });

    const nextDate = req.body.date !== undefined ? req.body.date : existing.date;
    const nextEndDate = req.body.end_date !== undefined ? (req.body.end_date || nextDate) : (existing.end_date || nextDate);
    const nextType = req.body.block_type !== undefined ? req.body.block_type : (existing.block_type || 'date');
    const nextStartTime = req.body.start_time !== undefined ? req.body.start_time : existing.start_time;
    const nextEndTime = req.body.end_time !== undefined ? req.body.end_time : existing.end_time;
    const nextTeamId = req.body.target_team_id !== undefined ? req.body.target_team_id : existing.target_team_id;
    const nextEquipId = req.body.target_equipment_id !== undefined ? req.body.target_equipment_id : existing.target_equipment_id;
    const nextMaxCap = req.body.max_capacity !== undefined ? req.body.max_capacity : existing.max_capacity;
    const nextReason = req.body.reason !== undefined ? req.body.reason : existing.reason;
    const nextActive = req.body.is_active !== undefined
        ? (req.body.is_active === 0 || req.body.is_active === false ? 0 : 1)
        : (existing.is_active ?? 1);

    const check = await validateBlockChange({
        id: existing.id,
        date: nextDate,
        end_date: nextEndDate,
        type: nextType,
        start_time: nextStartTime,
        end_time: nextEndTime,
        target_team_id: nextTeamId,
        target_equipment_id: nextEquipId,
        max_capacity: nextMaxCap,
        is_active: nextActive,
    });
    if (check.error) return res.status(check.status).json({ error: check.error });

    try {
        await db.prepare(`
            UPDATE availability_blocks
            SET date = ?,
                end_date = ?,
                block_type = ?,
                start_time = ?,
                end_time = ?,
                target_team_id = ?,
                target_equipment_id = ?,
                max_capacity = ?,
                reason = ?,
                is_active = ?,
                updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
            WHERE id = ?
        `).run(
            nextDate,
            check.effectiveEndDate,
            nextType,
            nextStartTime || null,
            nextEndTime || null,
            nextTeamId ? Number(nextTeamId) : null,
            nextEquipId ? Number(nextEquipId) : null,
            nextMaxCap !== undefined && nextMaxCap !== '' && nextMaxCap !== null ? Number(nextMaxCap) : null,
            nextReason || 'Studio Block',
            nextActive,
            existing.id
        );
        return res.json({ message: 'Manual block updated successfully.' });
    } catch (err) {
        if (err.code === '23P01' || err.code === '23505') {
            return res.status(409).json({ error: 'This block conflicts with an existing availability block.' });
        }
        return res.status(400).json({ error: err.message });
    }
});

// DELETE /api/availability/admin/blocks/:id - Delete manual block
router.delete('/admin/blocks/:id', authenticateToken, requireRole(['owner', 'manager']), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid block ID.' });
    await db.prepare('DELETE FROM availability_blocks WHERE id = ?').run(id);
    return res.json({ message: 'Manual block removed successfully.' });
});

// PATCH /api/availability/admin/settings - Update capacity and buffer settings
router.patch('/admin/settings', authenticateToken, requireRole(['owner']), async (req, res) => {
    const { daily_booking_capacity, buffer_hours, studio_timezone } = req.body;
    await db.prepare(`
        UPDATE studio_settings SET
            daily_booking_capacity = COALESCE(?, daily_booking_capacity),
            buffer_hours = COALESCE(?, buffer_hours),
            studio_timezone = COALESCE(?, studio_timezone)
        WHERE id = (SELECT id FROM studio_settings ORDER BY id LIMIT 1)
    `).run(
        daily_booking_capacity ? Number(daily_booking_capacity) : null,
        buffer_hours ? Number(buffer_hours) : null,
        studio_timezone || null
    );

    return res.json({ message: 'Studio scheduling settings updated successfully.' });
});

module.exports = router;
