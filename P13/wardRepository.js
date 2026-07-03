const { query } = require('../db/pool');
const { pool } = require('../db/pool');

// ─── Admission number generator ───────────────────────────────────────────────

async function nextAdmissionNumber(client) {
  const result = await client.query(
    `SELECT 'ADM-' || EXTRACT(YEAR FROM now())::text || '-'
       || LPAD(COALESCE((
           SELECT MAX(SUBSTRING(admission_number FROM 10)::int) + 1
           FROM admissions
           WHERE admission_number LIKE 'ADM-' || EXTRACT(YEAR FROM now())::text || '-%'
             AND admission_number ~ '^ADM-[0-9]{4}-[0-9]+$'
         ), 1)::text, 6, '0') AS admission_number`,
  );
  return result.rows[0].admission_number;
}

// ─── Wards ────────────────────────────────────────────────────────────────────

async function createWard(data) {
  const result = await query(
    `INSERT INTO wards (ward_code, ward_name, ward_type, floor, capacity)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [data.ward_code, data.ward_name, data.ward_type, data.floor || null, data.capacity],
  );
  return result.rows[0];
}

async function findWardById(wardId) {
  const result = await query(
    `SELECT w.*,
       COUNT(b.bed_id)::int AS total_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'available')::int AS available_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'occupied')::int AS occupied_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'maintenance')::int AS maintenance_beds
     FROM wards w
     LEFT JOIN beds b ON b.ward_id = w.ward_id
     WHERE w.ward_id = $1
     GROUP BY w.ward_id`,
    [wardId],
  );
  return result.rows[0] || null;
}

async function listWards(filters) {
  const { wardType, isActive } = filters;
  const conditions = [];
  const params = [];
  if (wardType) { params.push(wardType); conditions.push(`w.ward_type = $${params.length}`); }
  if (isActive !== undefined) { params.push(isActive); conditions.push(`w.is_active = $${params.length}`); }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await query(
    `SELECT w.*,
       COUNT(b.bed_id)::int AS total_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'available')::int AS available_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'occupied')::int AS occupied_beds
     FROM wards w
     LEFT JOIN beds b ON b.ward_id = w.ward_id
     ${whereClause}
     GROUP BY w.ward_id
     ORDER BY w.ward_name`,
    params,
  );
  return result.rows;
}

async function updateWard(wardId, data) {
  const fieldMap = {
    ward_name: 'ward_name', ward_type: 'ward_type',
    floor: 'floor', capacity: 'capacity', is_active: 'is_active',
  };
  const setClauses = [];
  const params = [];
  Object.keys(fieldMap).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      params.push(data[key]);
      setClauses.push(`${fieldMap[key]} = $${params.length}`);
    }
  });
  if (!setClauses.length) return findWardById(wardId);
  setClauses.push('updated_at = now()');
  params.push(wardId);
  const result = await query(
    `UPDATE wards SET ${setClauses.join(', ')} WHERE ward_id = $${params.length} RETURNING *`,
    params,
  );
  return result.rows[0] || null;
}

// ─── Beds ─────────────────────────────────────────────────────────────────────

async function createBed(wardId, data) {
  const result = await query(
    `INSERT INTO beds (ward_id, bed_number, bed_type)
     VALUES ($1, $2, COALESCE($3, 'standard')) RETURNING *`,
    [wardId, data.bed_number, data.bed_type || null],
  );
  return result.rows[0];
}

async function findBedById(bedId, wardId) {
  const result = await query(
    `SELECT * FROM beds WHERE bed_id = $1 AND ward_id = $2`,
    [bedId, wardId],
  );
  return result.rows[0] || null;
}

async function findBedByIdOnly(bedId) {
  const result = await query(`SELECT * FROM beds WHERE bed_id = $1`, [bedId]);
  return result.rows[0] || null;
}

async function listBeds(wardId, statusFilter) {
  const conditions = ['ward_id = $1'];
  const params = [wardId];
  if (statusFilter) { params.push(statusFilter); conditions.push(`status = $${params.length}`); }
  const result = await query(
    `SELECT * FROM beds WHERE ${conditions.join(' AND ')} ORDER BY bed_number`,
    params,
  );
  return result.rows;
}

async function updateBedStatus(bedId, status) {
  const result = await query(
    `UPDATE beds SET status = $1, updated_at = now() WHERE bed_id = $2 RETURNING *`,
    [status, bedId],
  );
  return result.rows[0] || null;
}

// ─── Admissions ───────────────────────────────────────────────────────────────

async function createAdmission(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock bed to prevent race — one active admission per bed is a DB constraint
    const bedCheck = await client.query(
      `SELECT status FROM beds WHERE bed_id = $1 FOR UPDATE`,
      [data.bed_id],
    );
    const bed = bedCheck.rows[0];
    if (!bed) throw Object.assign(new Error('Bed not found'), { code: 'BED_NOT_FOUND' });
    if (bed.status !== 'available') {
      throw Object.assign(
        new Error(`Bed is '${bed.status}', not available for admission`),
        { code: 'BED_UNAVAILABLE' },
      );
    }

    const admNum = await nextAdmissionNumber(client);
    const admResult = await client.query(
      `INSERT INTO admissions (
         patient_id, admitting_doctor_id, appointment_id,
         initial_ward_id, initial_bed_id,
         current_ward_id, current_bed_id,
         admission_number, admission_reason
       ) VALUES ($1, $2, $3, $4, $5, $4, $5, $6, $7)
       RETURNING *`,
      [
        data.patient_id, data.admitting_doctor_id, data.appointment_id || null,
        data.ward_id, data.bed_id, admNum, data.admission_reason,
      ],
    );

    await client.query(
      `UPDATE beds SET status = 'occupied', updated_at = now() WHERE bed_id = $1`,
      [data.bed_id],
    );

    await client.query('COMMIT');
    return admResult.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function findAdmissionById(admissionId) {
  const result = await query(
    `SELECT a.*,
       p.first_name AS patient_first_name, p.last_name AS patient_last_name,
       p.medical_record_number,
       d.first_name AS doctor_first_name, d.last_name AS doctor_last_name,
       d.specialization,
       cw.ward_name AS current_ward_name, cw.ward_type AS current_ward_type,
       cb.bed_number AS current_bed_number
     FROM admissions a
     JOIN patients p ON p.patient_id = a.patient_id
     JOIN doctors d ON d.doctor_id = a.admitting_doctor_id
     JOIN wards cw ON cw.ward_id = a.current_ward_id
     JOIN beds cb ON cb.bed_id = a.current_bed_id
     WHERE a.admission_id = $1`,
    [admissionId],
  );
  if (!result.rows[0]) return null;

  const [transfersResult, dischargeResult] = await Promise.all([
    query(
      `SELECT t.*,
         fw.ward_name AS from_ward_name, fb.bed_number AS from_bed_number,
         tw.ward_name AS to_ward_name, tb.bed_number AS to_bed_number
       FROM transfers t
       JOIN wards fw ON fw.ward_id = t.from_ward_id
       JOIN beds fb ON fb.bed_id = t.from_bed_id
       JOIN wards tw ON tw.ward_id = t.to_ward_id
       JOIN beds tb ON tb.bed_id = t.to_bed_id
       WHERE t.admission_id = $1
       ORDER BY t.transferred_at`,
      [admissionId],
    ),
    query(
      `SELECT * FROM discharges WHERE admission_id = $1`,
      [admissionId],
    ),
  ]);

  return {
    ...result.rows[0],
    transfers: transfersResult.rows,
    discharge: dischargeResult.rows[0] || null,
  };
}

async function listAdmissions(filters) {
  const { patientId, wardId, status, page, pageSize } = filters;
  const conditions = [];
  const params = [];
  if (patientId) { params.push(patientId); conditions.push(`a.patient_id = $${params.length}`); }
  if (wardId) { params.push(wardId); conditions.push(`a.current_ward_id = $${params.length}`); }
  if (status) { params.push(status); conditions.push(`a.status = $${params.length}`); }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM admissions a ${whereClause}`, params,
  );
  const offset = (page - 1) * pageSize;
  params.push(pageSize); const lp = params.length;
  params.push(offset); const op = params.length;

  const rowsResult = await query(
    `SELECT a.*, p.first_name AS patient_first_name, p.last_name AS patient_last_name,
       p.medical_record_number,
       d.first_name AS doctor_first_name, d.last_name AS doctor_last_name,
       cw.ward_name AS current_ward_name, cb.bed_number AS current_bed_number,
       EXTRACT(DAY FROM now() - a.admitted_at)::int AS length_of_stay_days
     FROM admissions a
     JOIN patients p ON p.patient_id = a.patient_id
     JOIN doctors d ON d.doctor_id = a.admitting_doctor_id
     JOIN wards cw ON cw.ward_id = a.current_ward_id
     JOIN beds cb ON cb.bed_id = a.current_bed_id
     ${whereClause}
     ORDER BY a.admitted_at DESC
     LIMIT $${lp} OFFSET $${op}`,
    params,
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

// ─── Transfer ─────────────────────────────────────────────────────────────────

async function transferPatient(admissionId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const admResult = await client.query(
      `SELECT * FROM admissions WHERE admission_id = $1 FOR UPDATE`,
      [admissionId],
    );
    const admission = admResult.rows[0];
    if (!admission) throw Object.assign(new Error('Admission not found'), { code: 'ADM_NOT_FOUND' });
    if (admission.status !== 'active') {
      throw Object.assign(
        new Error(`Cannot transfer a '${admission.status}' admission`),
        { code: 'ADM_NOT_ACTIVE' },
      );
    }
    if (data.to_bed_id === admission.current_bed_id) {
      throw Object.assign(new Error('Cannot transfer to the same bed'), { code: 'SAME_BED' });
    }

    const newBedResult = await client.query(
      `SELECT * FROM beds WHERE bed_id = $1 FOR UPDATE`, [data.to_bed_id],
    );
    const newBed = newBedResult.rows[0];
    if (!newBed) throw Object.assign(new Error('Target bed not found'), { code: 'BED_NOT_FOUND' });
    if (newBed.status !== 'available') {
      throw Object.assign(
        new Error(`Target bed is '${newBed.status}', not available`),
        { code: 'BED_UNAVAILABLE' },
      );
    }
    if (newBed.ward_id !== data.to_ward_id) {
      throw Object.assign(
        new Error('bed_id does not belong to the specified to_ward_id'),
        { code: 'BED_WARD_MISMATCH' },
      );
    }

    // Record transfer
    const transferResult = await client.query(
      `INSERT INTO transfers (
         admission_id, from_ward_id, from_bed_id, to_ward_id, to_bed_id,
         requested_by_doctor_id, transfer_reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        admissionId,
        admission.current_ward_id, admission.current_bed_id,
        data.to_ward_id, data.to_bed_id,
        data.requested_by_doctor_id || null, data.transfer_reason,
      ],
    );

    // Update admission's current location
    await client.query(
      `UPDATE admissions SET current_ward_id = $1, current_bed_id = $2, updated_at = now()
       WHERE admission_id = $3`,
      [data.to_ward_id, data.to_bed_id, admissionId],
    );

    // Old bed → cleaning, new bed → occupied
    await client.query(
      `UPDATE beds SET status = 'cleaning', updated_at = now() WHERE bed_id = $1`,
      [admission.current_bed_id],
    );
    await client.query(
      `UPDATE beds SET status = 'occupied', updated_at = now() WHERE bed_id = $1`,
      [data.to_bed_id],
    );

    await client.query('COMMIT');
    return transferResult.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ─── Discharge ────────────────────────────────────────────────────────────────

async function dischargePatient(admissionId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const admResult = await client.query(
      `SELECT * FROM admissions WHERE admission_id = $1 FOR UPDATE`,
      [admissionId],
    );
    const admission = admResult.rows[0];
    if (!admission) throw Object.assign(new Error('Admission not found'), { code: 'ADM_NOT_FOUND' });
    if (admission.status !== 'active') {
      throw Object.assign(
        new Error(`Cannot discharge a '${admission.status}' admission`),
        { code: 'ADM_NOT_ACTIVE' },
      );
    }

    const dischargeResult = await client.query(
      `INSERT INTO discharges (
         admission_id, discharged_by_doctor_id, discharge_type,
         discharge_summary, discharge_instructions, follow_up_date
       ) VALUES ($1, $2, COALESCE($3, 'regular'), $4, $5, $6)
       RETURNING *`,
      [
        admissionId, data.discharged_by_doctor_id,
        data.discharge_type || null, data.discharge_summary,
        data.discharge_instructions || null, data.follow_up_date || null,
      ],
    );

    await client.query(
      `UPDATE admissions SET status = 'discharged', updated_at = now() WHERE admission_id = $1`,
      [admissionId],
    );

    // Free the bed
    await client.query(
      `UPDATE beds SET status = 'cleaning', updated_at = now() WHERE bed_id = $1`,
      [admission.current_bed_id],
    );

    await client.query('COMMIT');
    return dischargeResult.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ─── Ward occupancy report ────────────────────────────────────────────────────

async function getWardOccupancyReport() {
  const result = await query(
    `SELECT w.ward_id, w.ward_code, w.ward_name, w.ward_type, w.capacity,
       COUNT(b.bed_id)::int AS total_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'available')::int AS available_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'occupied')::int AS occupied_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'maintenance')::int AS maintenance_beds,
       COUNT(b.bed_id) FILTER (WHERE b.status = 'cleaning')::int AS cleaning_beds,
       CASE WHEN COUNT(b.bed_id) > 0
         THEN ROUND(COUNT(b.bed_id) FILTER (WHERE b.status = 'occupied')::numeric
              / COUNT(b.bed_id) * 100, 1)
         ELSE 0
       END AS occupancy_rate_pct,
       COUNT(a.admission_id) FILTER (WHERE a.status = 'active')::int AS active_admissions,
       AVG(EXTRACT(DAY FROM now() - a.admitted_at))
         FILTER (WHERE a.status = 'active')::numeric(10,1) AS avg_length_of_stay_days
     FROM wards w
     LEFT JOIN beds b ON b.ward_id = w.ward_id
     LEFT JOIN admissions a ON a.current_ward_id = w.ward_id
     WHERE w.is_active = true
     GROUP BY w.ward_id
     ORDER BY w.ward_name`,
    [],
  );
  return result.rows;
}

module.exports = {
  createWard, findWardById, listWards, updateWard,
  createBed, findBedById, findBedByIdOnly, listBeds, updateBedStatus,
  createAdmission, findAdmissionById, listAdmissions,
  transferPatient, dischargePatient,
  getWardOccupancyReport,
};
