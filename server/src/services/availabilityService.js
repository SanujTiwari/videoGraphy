const { db } = require('../db/database');

const APPROVED_STATUSES = ['confirmed', 'in_progress', 'editing', 'album_production', 'ready_for_delivery', 'completed'];

/**
 * Normalizes time string to HH:MM format
 */
function normalizeTime(t) {
  if (!t) return '10:00';
  const parts = String(t).trim().split(':');
  const h = parts[0].padStart(2, '0');
  const m = (parts[1] || '00').slice(0, 2).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Checks if two time intervals on the same day overlap, accounting for an optional buffer in minutes.
 */
function intervalsOverlap(startA, endA, startB, endB, bufferMinutes = 0) {
  const toMinutes = (timeStr) => {
    const [h, m] = timeStr.split(':').map(Number);
    return h * 60 + m;
  };

  let aStart = toMinutes(normalizeTime(startA));
  let aEnd = toMinutes(normalizeTime(endA));
  let bStart = toMinutes(normalizeTime(startB));
  let bEnd = toMinutes(normalizeTime(endB));

  // If ends cross midnight or end <= start, treat end as next day
  if (aEnd <= aStart) aEnd += 24 * 60;
  if (bEnd <= bStart) bEnd += 24 * 60;

  // Add buffer to existing interval B
  const bufferedBStart = Math.max(0, bStart - bufferMinutes);
  const bufferedBEnd = bEnd + bufferMinutes;

  return aStart < bufferedBEnd && aEnd > bufferedBStart;
}

function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function validTime(time) {
  return typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time);
}

function overlapOnDates(dateA, startA, endA, dateB, startB, endB, bufferMinutes = 0) {
  const minutes = (date, time) => {
    const normalized = normalizeTime(time);
    if (!validDate(date) || !validTime(normalized)) throw new Error('Invalid existing availability date or time.');
    return Date.parse(`${date}T00:00:00Z`) / 60000 +
      Number(normalized.slice(0, 2)) * 60 + Number(normalized.slice(3, 5));
  };
  const aStart = minutes(dateA, startA);
  let aEnd = minutes(dateA, endA);
  const bStart = minutes(dateB, startB);
  let bEnd = minutes(dateB, endB);
  if (aEnd <= aStart) aEnd += 1440;
  if (bEnd <= bStart) bEnd += 1440;
  return aStart < bEnd + bufferMinutes && aEnd > bStart - bufferMinutes;
}

/**
 * Resolves resource requirements for a booking based on package and selected add-ons.
 */
async function getBookingResourceRequirements(packageId, addOns = [], connection = db) {
  let reqs = {
    photo_teams: 1,
    video_teams: 1,
    camera_kits: 2,
    drones: 0,
    drone_operators: 0,
    gimbals: 0,
  };

  if (packageId) {
    const pkg = await connection.prepare('SELECT resource_reqs_json, features_json, name FROM packages WHERE id = ?').get(packageId);
    if (pkg && pkg.resource_reqs_json) {
      try {
        const parsed = JSON.parse(pkg.resource_reqs_json);
        reqs = { ...reqs, ...parsed };
      } catch (e) {}
    } else if (pkg) {
      // Fallback heuristics based on package name
      if (pkg.name === 'Gold') {
        reqs.drones = 1;
        reqs.drone_operators = 1;
        reqs.gimbals = 1;
      } else if (pkg.name === 'Diamond') {
        reqs.photo_teams = 2;
        reqs.camera_kits = 3;
        reqs.drones = 1;
        reqs.drone_operators = 1;
        reqs.gimbals = 1;
      }
    }
  }

  // Check if any add-on demands a drone or additional gear
  if (Array.isArray(addOns)) {
    for (const addon of addOns) {
      const name = (addon.name || '').toLowerCase();
      if (name.includes('drone')) {
        reqs.drones = Math.max(reqs.drones, 1);
        reqs.drone_operators = Math.max(reqs.drone_operators, 1);
      }
      if (name.includes('gimbal')) {
        reqs.gimbals = Math.max(reqs.gimbals, 1);
      }
      if (name.includes('photographer') || name.includes('photo team')) {
        reqs.photo_teams += 1;
        reqs.camera_kits += 1;
      }
      if (name.includes('videographer') || name.includes('video team')) {
        reqs.video_teams += 1;
        reqs.camera_kits += 1;
      }
    }
  }

  return reqs;
}

function datesBetween(startDate, endDate) {
  const result = [];
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return result;
  for (let ms = startMs; ms <= endMs && result.length < 366; ms += 86400000) {
    result.push(new Date(ms).toISOString().slice(0, 10));
  }
  return result;
}

function blockOverlapsWindow(block, date, startTime, endTime, firstDate, lastDate) {
  const rangeStart = block.date;
  const rangeEnd = block.end_date || block.date;
  if (rangeStart > lastDate || rangeEnd < firstDate) return false;
  const checkStart = rangeStart > firstDate ? rangeStart : firstDate;
  const checkEnd = rangeEnd < lastDate ? rangeEnd : lastDate;
  for (const d of datesBetween(checkStart, checkEnd)) {
    if (overlapOnDates(date, startTime, endTime, d, block.start_time || '00:00', block.end_time || '00:00')) {
      return true;
    }
  }
  return false;
}

/**
 * Checks resource and capacity availability for a given date, time window, and requirements.
 */
async function checkAvailability({
  date,
  startTime = '10:00',
  endTime = '22:00',
  packageId = null,
  addOns = [],
  ignoreBookingId = 0,
}, connection = db) {
  if (!validDate(date) || !validTime(startTime) || !validTime(endTime)) {
    return { available: false, reason: 'Enter a valid date and time.' };
  }
  const studio = await connection.prepare('SELECT daily_booking_capacity, buffer_hours FROM studio_settings LIMIT 1').get() || {};
  const maxCapacity = studio.daily_booking_capacity || 3;
  const bufferMinutes = Math.max(0, Math.round((studio.buffer_hours ?? 1.0) * 60));
  const daysToCheck = Math.ceil(bufferMinutes / 1440) + 1;
  const day = Date.parse(`${date}T00:00:00Z`);
  const firstDate = new Date(day - daysToCheck * 86400000).toISOString().slice(0, 10);
  const lastDate = new Date(day + daysToCheck * 86400000).toISOString().slice(0, 10);

  // 1. Check Full Day & Date-Range Blocks (active only)
  const fullDayBlocks = await connection.prepare(`
    SELECT * FROM availability_blocks 
    WHERE date <= ? AND COALESCE(end_date, date) >= ?
      AND (block_type = 'date' OR block_type IS NULL)
      AND COALESCE(is_active, 1) = 1
  `).all(lastDate, firstDate);
  const fullDayBlock = fullDayBlocks.find(block =>
    (date >= block.date && date <= (block.end_date || block.date)) ||
    blockOverlapsWindow({ ...block, start_time: '00:00', end_time: '00:00' }, date, startTime, endTime, firstDate, lastDate));

  if (fullDayBlock) {
    const rangeLabel = fullDayBlock.end_date && fullDayBlock.end_date !== fullDayBlock.date
      ? `${fullDayBlock.date} to ${fullDayBlock.end_date}`
      : fullDayBlock.date;
    return {
      available: false,
      reason: fullDayBlock.reason || `Studio is closed or blocked (${rangeLabel}).`,
      block_type: 'date',
    };
  }

  // 2. Check Specific Time Range Blocks (active only)
  const timeBlocks = await connection.prepare(`
    SELECT * FROM availability_blocks 
    WHERE date <= ? AND COALESCE(end_date, date) >= ?
      AND block_type = 'time_slot'
      AND COALESCE(is_active, 1) = 1
  `).all(lastDate, firstDate);

  for (const tb of timeBlocks) {
    if (blockOverlapsWindow(tb, date, startTime, endTime, firstDate, lastDate)) {
      return {
        available: false,
        reason: tb.reason || `Time slot ${tb.start_time} - ${tb.end_time} is blocked on ${date}.`,
        block_type: 'time_slot',
      };
    }
  }

  // 3. Check Daily Booking Capacity
  const approvedMarks = APPROVED_STATUSES.map(() => '?').join(',');
  const approvedBookingsOnDate = await connection.prepare(`
    SELECT id, booking_ref, event_date, event_start_time, event_end_time, package_name, booking_status
    FROM bookings 
    WHERE deleted_at IS NULL AND event_date BETWEEN ? AND ? AND booking_status IN (${approvedMarks}) AND id != ?
  `).all(firstDate, lastDate, ...APPROVED_STATUSES, ignoreBookingId || 0);
  const sameDateBookings = approvedBookingsOnDate.filter(b => b.event_date === date);

  // Manual custom capacity limit for that date if set
  const capBlock = await connection.prepare(`
    SELECT max_capacity FROM availability_blocks
    WHERE date <= ? AND COALESCE(end_date, date) >= ?
      AND block_type = 'capacity' AND COALESCE(is_active, 1) = 1
    ORDER BY id DESC LIMIT 1
  `).get(date, date);
  const effectiveMaxCap = capBlock?.max_capacity !== undefined && capBlock?.max_capacity !== null ? capBlock.max_capacity : maxCapacity;

  if (sameDateBookings.length >= effectiveMaxCap) {
    return {
      available: false,
      reason: `Maximum daily booking capacity of ${effectiveMaxCap} has been reached for ${date}.`,
      block_type: 'capacity',
      current_bookings: sameDateBookings.length,
      max_capacity: effectiveMaxCap,
    };
  }

  // 4. Resolve Required Resources
  const reqs = await getBookingResourceRequirements(packageId, addOns, connection);

  // 5. Query active Studio Resources
  const allTeams = await connection.prepare("SELECT * FROM studio_teams WHERE status = 'active'").all();
  const allEquipment = await connection.prepare("SELECT * FROM equipment WHERE availability = 'available'").all();

  // 6. Find overlapping approved bookings on the same date/time
  const overlappingApprovedBookings = approvedBookingsOnDate.filter((b) =>
    overlapOnDates(date, startTime, endTime, b.event_date, b.event_start_time, b.event_end_time, bufferMinutes)
  );
  if (overlappingApprovedBookings.length) {
    return { available: false, reason: 'An approved booking already overlaps this time slot.' };
  }

  // 7. Find allocations consumed by overlapping approved bookings
  const overlappingBookingIds = overlappingApprovedBookings.map((b) => b.id);
  let occupiedTeamIds = new Set();
  let occupiedEquipIds = new Set();

  if (overlappingBookingIds.length > 0) {
    const allocMarks = overlappingBookingIds.map(() => '?').join(',');
    const occupiedAllocations = await connection.prepare(`
      SELECT resource_type, resource_id FROM booking_resource_allocations
      WHERE booking_id IN (${allocMarks}) AND status = 'allocated'
    `).all(...overlappingBookingIds);

    for (const alloc of occupiedAllocations) {
      if (alloc.resource_type === 'team') occupiedTeamIds.add(alloc.resource_id);
      if (alloc.resource_type === 'equipment') occupiedEquipIds.add(alloc.resource_id);
    }
  }

  // Also include manual team and equipment blocks on this date/time (active only)
  const manualTeamBlocks = await connection.prepare(`
    SELECT date, end_date, target_team_id, start_time, end_time, reason FROM availability_blocks
    WHERE date <= ? AND COALESCE(end_date, date) >= ?
      AND block_type = 'team' AND target_team_id IS NOT NULL
      AND COALESCE(is_active, 1) = 1
  `).all(lastDate, firstDate);
  for (const mtb of manualTeamBlocks) {
    if (blockOverlapsWindow(mtb, date, startTime, endTime, firstDate, lastDate)) {
      occupiedTeamIds.add(mtb.target_team_id);
    }
  }

  const manualEqBlocks = await connection.prepare(`
    SELECT date, end_date, target_equipment_id, start_time, end_time, reason FROM availability_blocks
    WHERE date <= ? AND COALESCE(end_date, date) >= ?
      AND block_type = 'equipment' AND target_equipment_id IS NOT NULL
      AND COALESCE(is_active, 1) = 1
  `).all(lastDate, firstDate);
  for (const meb of manualEqBlocks) {
    if (blockOverlapsWindow(meb, date, startTime, endTime, firstDate, lastDate)) {
      occupiedEquipIds.add(meb.target_equipment_id);
    }
  }

  // 8. Compute Available Resources
  const availablePhotoTeams = allTeams.filter(
    (t) => (t.team_type === 'photography' || t.team_type === 'hybrid') && !occupiedTeamIds.has(t.id)
  ).sort((a, b) => Number(a.team_type === 'hybrid') - Number(b.team_type === 'hybrid'));
  const chosenPhotoTeams = availablePhotoTeams.slice(0, reqs.photo_teams);
  const chosenPhotoIds = new Set(chosenPhotoTeams.map(t => t.id));
  const availableVideoTeams = allTeams.filter(
    (t) => (t.team_type === 'videography' || t.team_type === 'hybrid') && !occupiedTeamIds.has(t.id) && !chosenPhotoIds.has(t.id)
  );
  const availableDroneUnits = allTeams.filter(
    (t) => t.team_type === 'drone' && !occupiedTeamIds.has(t.id)
  );

  const availableCameraKits = allEquipment.filter(
    (e) => e.category === 'camera' && !occupiedEquipIds.has(e.id)
  );
  const availableDrones = allEquipment.filter(
    (e) => e.category === 'drone' && !occupiedEquipIds.has(e.id)
  );
  const availableGimbals = allEquipment.filter(
    (e) => e.category === 'gimbal' && !occupiedEquipIds.has(e.id)
  );

  // 9. Compare Available vs Required
  const missing = [];
  if (reqs.photo_teams > 0 && availablePhotoTeams.length < reqs.photo_teams) {
    missing.push(`Photography teams (needed: ${reqs.photo_teams}, available: ${availablePhotoTeams.length})`);
  }
  if (reqs.video_teams > 0 && availableVideoTeams.length < reqs.video_teams) {
    missing.push(`Videography teams (needed: ${reqs.video_teams}, available: ${availableVideoTeams.length})`);
  }
  if (reqs.camera_kits > 0 && availableCameraKits.length < reqs.camera_kits) {
    missing.push(`Camera kits (needed: ${reqs.camera_kits}, available: ${availableCameraKits.length})`);
  }
  if (reqs.drones > 0 && availableDrones.length < reqs.drones) {
    missing.push(`Drones (needed: ${reqs.drones}, available: ${availableDrones.length})`);
  }
  if (reqs.drone_operators > 0 && availableDroneUnits.length < reqs.drone_operators) {
    missing.push(`Drone pilot/operator (needed: ${reqs.drone_operators}, available: ${availableDroneUnits.length})`);
  }
  if (reqs.gimbals > 0 && availableGimbals.length < reqs.gimbals) {
    missing.push(`Gimbals (needed: ${reqs.gimbals}, available: ${availableGimbals.length})`);
  }

  if (missing.length > 0) {
    return {
      available: false,
      reason: `Required resources are not available for this time slot: ${missing.join('; ')}.`,
      missing_resources: missing,
      required: reqs,
      occupied_teams_count: occupiedTeamIds.size,
      occupied_equipment_count: occupiedEquipIds.size,
      overlapping_bookings: overlappingApprovedBookings.map((b) => b.booking_ref),
    };
  }

  // Provide candidates that can be assigned upon approval
  return {
    available: true,
    required: reqs,
    candidate_resources: {
      photo_teams: chosenPhotoTeams,
      video_teams: availableVideoTeams.slice(0, reqs.video_teams),
      drone_units: availableDroneUnits.slice(0, reqs.drone_operators),
      cameras: availableCameraKits.slice(0, reqs.camera_kits),
      drones: availableDrones.slice(0, reqs.drones),
      gimbals: availableGimbals.slice(0, reqs.gimbals),
    },
    total_approved_on_date: sameDateBookings.length,
    remaining_daily_capacity: effectiveMaxCap - sameDateBookings.length,
  };
}

/**
 * Assigns resources safely upon approval within an isolated check.
 */
async function allocateResourcesForBooking(bookingId, connection = db) {
  const booking = await connection.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!booking) throw new Error('Booking not found');
  const addOns = await connection.prepare('SELECT item_name AS name, quantity FROM booking_items WHERE booking_id = ? AND item_type = ?')
    .all(bookingId, 'addon');

  // Verify availability right now
  const check = await checkAvailability({
    date: booking.event_date,
    startTime: booking.event_start_time,
    endTime: booking.event_end_time,
    packageId: booking.package_id,
    addOns,
    ignoreBookingId: booking.id,
  }, connection);

  if (!check.available) {
    const error = new Error(`Cannot approve booking: ${check.reason}`);
    error.status = 409;
    throw error;
  }

  // Clear any existing allocations for this booking
  await connection.prepare('DELETE FROM booking_resource_allocations WHERE booking_id = ?').run(booking.id);

  const insertAlloc = connection.prepare(`
    INSERT INTO booking_resource_allocations (booking_id, resource_type, resource_id, resource_name, allocated_start_time, allocated_end_time, status)
    VALUES (?, ?, ?, ?, ?, ?, 'allocated')
  `);

  const { candidate_resources } = check;

  for (const t of candidate_resources.photo_teams || []) {
    await insertAlloc.run(booking.id, 'team', t.id, t.name, booking.event_start_time, booking.event_end_time);
  }
  for (const t of candidate_resources.video_teams || []) {
    await insertAlloc.run(booking.id, 'team', t.id, t.name, booking.event_start_time, booking.event_end_time);
  }
  for (const t of candidate_resources.drone_units || []) {
    await insertAlloc.run(booking.id, 'team', t.id, t.name, booking.event_start_time, booking.event_end_time);
  }
  for (const e of candidate_resources.cameras || []) {
    await insertAlloc.run(booking.id, 'equipment', e.id, e.name, booking.event_start_time, booking.event_end_time);
  }
  for (const e of candidate_resources.drones || []) {
    await insertAlloc.run(booking.id, 'equipment', e.id, e.name, booking.event_start_time, booking.event_end_time);
  }
  for (const e of candidate_resources.gimbals || []) {
    await insertAlloc.run(booking.id, 'equipment', e.id, e.name, booking.event_start_time, booking.event_end_time);
  }

  return check;
}

/**
 * Releases resources when a booking is cancelled or rejected.
 */
async function releaseBookingResources(bookingId, connection = db) {
  await connection.prepare("UPDATE booking_resource_allocations SET status = 'released' WHERE booking_id = ?").run(bookingId);
}

module.exports = {
  APPROVED_STATUSES,
  validDate,
  validTime,
  normalizeTime,
  intervalsOverlap,
  getBookingResourceRequirements,
  checkAvailability,
  allocateResourcesForBooking,
  releaseBookingResources,
};
