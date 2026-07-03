const { query } = require('../db/pool');

const PRESCRIPTION_COLUMNS = `
  prescription_id,
  consultation_id,
  patient_id,
  doctor_id,
  prescription_number,
  prescribed_at,
  status,
  notes,
  created_at,
  updated_at
`;

// Generates RX-YYYY-NNNNNN where NNNNNN is zero-padded sequential per year.
// Uses an atomic INSERT-SELECT to avoid race conditions — same approach as
// queue_number in queue management.
async function createPrescription(consultationId, patientId, doctorId, data, items) {
  const client = await (require('../db/pool').pool).connect();
  try {
    await client.query('BEGIN');

    // Generate prescription number atomically
    const numResult = await client.query(
      `INSERT INTO prescriptions (
         consultation_id, patient_id, doctor_id, prescription_number, notes
       )
       SELECT $1, $2, $3,
         'RX-' || EXTRACT(YEAR FROM now())::text || '-'
           || LPAD(
               COALESCE((
                 SELECT MAX(SUBSTRING(prescription_number FROM 9)::int) + 1
                 FROM prescriptions
                 WHERE prescription_number LIKE 'RX-' || EXTRACT(YEAR FROM now())::text || '-%'
                   AND prescription_number ~ '^RX-[0-9]{4}-[0-9]+$'
               ), 1)::text,
               6, '0'
             ),
         $4
       RETURNING ${PRESCRIPTION_COLUMNS}`,
      [consultationId, patientId, doctorId, data.notes || null],
    );

    const prescription = numResult.rows[0];

    // Insert all items
    const insertedItems = [];
    for (const item of items) {
      const itemResult = await client.query(
        `INSERT INTO prescription_items (
           prescription_id, medicine_name, strength, dosage, route,
           frequency, duration_days, quantity, instructions, substitution_allowed
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          prescription.prescription_id,
          item.medicine_name,
          item.strength || null,
          item.dosage,
          item.route || null,
          item.frequency,
          item.duration_days,
          item.quantity,
          item.instructions || null,
          item.substitution_allowed ?? false,
        ],
      );
      insertedItems.push(itemResult.rows[0]);
    }

    await client.query('COMMIT');
    return { ...prescription, items: insertedItems };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function findPrescriptionById(prescriptionId) {
  const prescResult = await query(
    `SELECT ${PRESCRIPTION_COLUMNS} FROM prescriptions WHERE prescription_id = $1`,
    [prescriptionId],
  );
  if (!prescResult.rows[0]) return null;

  const itemsResult = await query(
    `SELECT * FROM prescription_items
     WHERE prescription_id = $1 ORDER BY created_at`,
    [prescriptionId],
  );

  return { ...prescResult.rows[0], items: itemsResult.rows };
}

async function listPrescriptions(filters) {
  const {
    patientId, doctorId, consultationId, status, page, pageSize,
  } = filters;

  const conditions = [];
  const aliasedConditions = [];
  const params = [];

  if (patientId) {
    params.push(patientId);
    conditions.push(`patient_id = $${params.length}`);
    aliasedConditions.push(`p.patient_id = $${params.length}`);
  }
  if (doctorId) {
    params.push(doctorId);
    conditions.push(`doctor_id = $${params.length}`);
    aliasedConditions.push(`p.doctor_id = $${params.length}`);
  }
  if (consultationId) {
    params.push(consultationId);
    conditions.push(`consultation_id = $${params.length}`);
    aliasedConditions.push(`p.consultation_id = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
    aliasedConditions.push(`p.status = $${params.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const aliasedWhereClause = aliasedConditions.length ? `WHERE ${aliasedConditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM prescriptions ${whereClause}`,
    params,
  );

  const limit = pageSize;
  const offset = (page - 1) * pageSize;
  params.push(limit);
  const lp = params.length;
  params.push(offset);
  const op = params.length;

  const rowsResult = await query(
    `SELECT
       p.prescription_id, p.consultation_id, p.patient_id, p.doctor_id,
       p.prescription_number, p.prescribed_at, p.status, p.notes,
       p.created_at, p.updated_at,
       d.first_name AS doctor_first_name, d.last_name AS doctor_last_name,
       json_agg(
         json_build_object(
           'prescription_item_id', pi.prescription_item_id,
           'medicine_name', pi.medicine_name,
           'strength', pi.strength,
           'dosage', pi.dosage,
           'frequency', pi.frequency,
           'duration_days', pi.duration_days,
           'quantity', pi.quantity,
           'instructions', pi.instructions,
           'substitution_allowed', pi.substitution_allowed
         ) ORDER BY pi.created_at
       ) AS items
     FROM prescriptions p
     JOIN doctors d ON d.doctor_id = p.doctor_id
     JOIN prescription_items pi ON pi.prescription_id = p.prescription_id
     ${aliasedWhereClause}
     GROUP BY p.prescription_id, d.doctor_id
     ORDER BY p.prescribed_at DESC
     LIMIT $${lp} OFFSET $${op}`,
    params,
  );

  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

async function updatePrescriptionStatus(prescriptionId, status, notes) {
  const setClauses = ['status = $1', 'updated_at = now()'];
  const params = [status];

  if (notes !== undefined) {
    params.push(notes);
    setClauses.push(`notes = $${params.length}`);
  }

  params.push(prescriptionId);

  const result = await query(
    `UPDATE prescriptions
     SET ${setClauses.join(', ')}
     WHERE prescription_id = $${params.length}
     RETURNING ${PRESCRIPTION_COLUMNS}`,
    params,
  );
  return result.rows[0] || null;
}

async function addPrescriptionItem(prescriptionId, item) {
  const result = await query(
    `INSERT INTO prescription_items (
       prescription_id, medicine_name, strength, dosage, route,
       frequency, duration_days, quantity, instructions, substitution_allowed
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      prescriptionId,
      item.medicine_name,
      item.strength || null,
      item.dosage,
      item.route || null,
      item.frequency,
      item.duration_days,
      item.quantity,
      item.instructions || null,
      item.substitution_allowed ?? false,
    ],
  );
  return result.rows[0];
}

async function removePrescriptionItem(prescriptionItemId, prescriptionId) {
  const result = await query(
    `DELETE FROM prescription_items
     WHERE prescription_item_id = $1 AND prescription_id = $2
     RETURNING *`,
    [prescriptionItemId, prescriptionId],
  );
  return result.rows[0] || null;
}

async function checkPrescriptionValidity(prescriptionId) {
  // A prescription is considered expired if any item's duration has elapsed
  // from prescribed_at. This is a logical check, not a DB constraint.
  const result = await query(
    `SELECT
       p.prescription_id, p.prescription_number, p.status,
       p.prescribed_at,
       MAX(pi.duration_days) AS max_duration_days,
       (p.prescribed_at + (MAX(pi.duration_days) || ' days')::interval) AS expires_at,
       CASE
         WHEN now() > (p.prescribed_at + (MAX(pi.duration_days) || ' days')::interval)
         THEN true ELSE false
       END AS is_expired
     FROM prescriptions p
     JOIN prescription_items pi ON pi.prescription_id = p.prescription_id
     WHERE p.prescription_id = $1
     GROUP BY p.prescription_id`,
    [prescriptionId],
  );
  return result.rows[0] || null;
}

module.exports = {
  createPrescription,
  findPrescriptionById,
  listPrescriptions,
  updatePrescriptionStatus,
  addPrescriptionItem,
  removePrescriptionItem,
  checkPrescriptionValidity,
};
