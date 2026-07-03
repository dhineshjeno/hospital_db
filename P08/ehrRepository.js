const { query } = require('../db/pool');

// ─── Consultations ───────────────────────────────────────────────────────────

const CONSULTATION_COLUMNS = `
  c.consultation_id,
  c.appointment_id,
  c.patient_id,
  c.doctor_id,
  c.consultation_started_at,
  c.consultation_ended_at,
  c.chief_complaint,
  c.history_of_present_illness,
  c.examination_notes,
  c.treatment_plan,
  c.follow_up_date,
  c.status,
  c.created_at,
  c.updated_at
`;

async function createConsultation(appointmentId, patientId, doctorId, data) {
  const result = await query(
    `INSERT INTO consultations (
      appointment_id, patient_id, doctor_id,
      chief_complaint, history_of_present_illness,
      examination_notes, treatment_plan, follow_up_date
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING
      consultation_id, appointment_id, patient_id, doctor_id,
      consultation_started_at, consultation_ended_at,
      chief_complaint, history_of_present_illness, examination_notes,
      treatment_plan, follow_up_date, status, created_at, updated_at`,
    [
      appointmentId,
      patientId,
      doctorId,
      data.chief_complaint,
      data.history_of_present_illness || null,
      data.examination_notes || null,
      data.treatment_plan || null,
      data.follow_up_date || null,
    ],
  );
  return result.rows[0];
}

async function findConsultationById(consultationId) {
  const result = await query(
    `SELECT ${CONSULTATION_COLUMNS}
     FROM consultations c
     WHERE c.consultation_id = $1`,
    [consultationId],
  );
  return result.rows[0] || null;
}

async function findConsultationWithDetails(consultationId) {
  const consultation = await findConsultationById(consultationId);
  if (!consultation) return null;

  const [vitalsResult, diagnosesResult, prescCountResult, labCountResult] = await Promise.all([
    query(
      `SELECT * FROM vitals WHERE consultation_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
      [consultationId],
    ),
    query(
      `SELECT * FROM diagnoses WHERE consultation_id = $1 ORDER BY diagnosis_type, created_at`,
      [consultationId],
    ),
    query(
      `SELECT COUNT(*)::int AS count FROM prescriptions WHERE consultation_id = $1`,
      [consultationId],
    ),
    query(
      `SELECT COUNT(*)::int AS count FROM lab_orders WHERE consultation_id = $1`,
      [consultationId],
    ),
  ]);

  return {
    ...consultation,
    latest_vitals: vitalsResult.rows[0] || null,
    diagnoses: diagnosesResult.rows,
    prescription_count: prescCountResult.rows[0].count,
    lab_order_count: labCountResult.rows[0].count,
  };
}

async function listConsultations(filters) {
  const {
    patientId, doctorId, status, page, pageSize,
  } = filters;

  const conditions = [];
  const params = [];

  if (patientId) { params.push(patientId); conditions.push(`c.patient_id = $${params.length}`); }
  if (doctorId) { params.push(doctorId); conditions.push(`c.doctor_id = $${params.length}`); }
  if (status) { params.push(status); conditions.push(`c.status = $${params.length}`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_count FROM consultations c ${whereClause}`,
    params,
  );

  const limit = pageSize;
  const offset = (page - 1) * pageSize;
  params.push(limit);
  const lp = params.length;
  params.push(offset);
  const op = params.length;

  const rowsResult = await query(
    `SELECT ${CONSULTATION_COLUMNS}
     FROM consultations c
     ${whereClause}
     ORDER BY c.consultation_started_at DESC
     LIMIT $${lp} OFFSET $${op}`,
    params,
  );

  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total_count };
}

async function updateConsultation(consultationId, data) {
  const fieldMap = {
    chief_complaint: 'chief_complaint',
    history_of_present_illness: 'history_of_present_illness',
    examination_notes: 'examination_notes',
    treatment_plan: 'treatment_plan',
    follow_up_date: 'follow_up_date',
    consultation_ended_at: 'consultation_ended_at',
    status: 'status',
  };

  const setClauses = [];
  const params = [];

  Object.keys(fieldMap).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      params.push(data[key]);
      setClauses.push(`${fieldMap[key]} = $${params.length}`);
    }
  });

  // Auto-set ended_at server-side when completing, avoids client-clock skew
  if (data.status === 'completed' && !Object.prototype.hasOwnProperty.call(data, 'consultation_ended_at')) {
    setClauses.push('consultation_ended_at = now()');
  }

  if (!setClauses.length) return findConsultationById(consultationId);

  setClauses.push('updated_at = now()');
  params.push(consultationId);

  const result = await query(
    `UPDATE consultations
     SET ${setClauses.join(', ')}
     WHERE consultation_id = $${params.length}
     RETURNING
       consultation_id, appointment_id, patient_id, doctor_id,
       consultation_started_at, consultation_ended_at,
       chief_complaint, history_of_present_illness, examination_notes,
       treatment_plan, follow_up_date, status, created_at, updated_at`,
    params,
  );
  return result.rows[0] || null;
}

// ─── Vitals ──────────────────────────────────────────────────────────────────

async function createVitals(consultationId, patientId, data) {
  const result = await query(
    `INSERT INTO vitals (
      consultation_id, patient_id,
      temperature_celsius, systolic_bp, diastolic_bp,
      pulse_rate, respiratory_rate, oxygen_saturation,
      height_cm, weight_kg, notes
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    RETURNING *`,
    [
      consultationId, patientId,
      data.temperature_celsius ?? null,
      data.systolic_bp ?? null,
      data.diastolic_bp ?? null,
      data.pulse_rate ?? null,
      data.respiratory_rate ?? null,
      data.oxygen_saturation ?? null,
      data.height_cm ?? null,
      data.weight_kg ?? null,
      data.notes || null,
    ],
  );
  return result.rows[0];
}

async function listVitalsForConsultation(consultationId) {
  const result = await query(
    `SELECT * FROM vitals WHERE consultation_id = $1 ORDER BY recorded_at DESC`,
    [consultationId],
  );
  return result.rows;
}

async function listVitalsHistoryForPatient(patientId, limit) {
  const result = await query(
    `SELECT v.*, c.consultation_started_at, c.doctor_id
     FROM vitals v
     JOIN consultations c ON c.consultation_id = v.consultation_id
     WHERE v.patient_id = $1
     ORDER BY v.recorded_at DESC
     LIMIT $2`,
    [patientId, limit || 20],
  );
  return result.rows;
}

// ─── Diagnoses ───────────────────────────────────────────────────────────────

async function createDiagnosis(consultationId, data) {
  const result = await query(
    `INSERT INTO diagnoses (
      consultation_id, diagnosis_code, diagnosis_description,
      diagnosis_type, notes
    ) VALUES ($1, $2, $3, COALESCE($4, 'primary'), $5)
    RETURNING *`,
    [
      consultationId,
      data.diagnosis_code || null,
      data.diagnosis_description,
      data.diagnosis_type,
      data.notes || null,
    ],
  );
  return result.rows[0];
}

async function listDiagnosesForConsultation(consultationId) {
  const result = await query(
    `SELECT * FROM diagnoses WHERE consultation_id = $1
     ORDER BY diagnosis_type, created_at`,
    [consultationId],
  );
  return result.rows;
}

async function deleteDiagnosis(diagnosisId, consultationId) {
  const result = await query(
    `DELETE FROM diagnoses
     WHERE diagnosis_id = $1 AND consultation_id = $2
     RETURNING *`,
    [diagnosisId, consultationId],
  );
  return result.rows[0] || null;
}

// ─── EHR Timeline ────────────────────────────────────────────────────────────

async function getEhrTimeline(patientId, filters) {
  const { dateFrom, dateTo, limit } = filters;
  const params = [patientId];
  const conditions = ['c.patient_id = $1'];

  if (dateFrom) { params.push(dateFrom); conditions.push(`c.consultation_started_at::date >= $${params.length}`); }
  if (dateTo) { params.push(dateTo); conditions.push(`c.consultation_started_at::date <= $${params.length}`); }

  params.push(limit || 50);
  const limitParam = params.length;

  // Each consultation row is enriched with its vitals, diagnoses,
  // prescription count, lab order count, and attachment count.
  // This is intentionally a single query per concern then assembled in JS
  // rather than one mega-JOIN, to keep the result set predictable.
  const consultationsResult = await query(
    `SELECT ${CONSULTATION_COLUMNS}
     FROM consultations c
     WHERE ${conditions.join(' AND ')}
     ORDER BY c.consultation_started_at DESC
     LIMIT $${limitParam}`,
    params,
  );

  if (!consultationsResult.rows.length) return [];

  const consultationIds = consultationsResult.rows.map((r) => r.consultation_id);

  const [vitalsResult, diagnosesResult, prescResult, labResult, attachResult] = await Promise.all([
    query(
      `SELECT * FROM vitals WHERE consultation_id = ANY($1) ORDER BY recorded_at DESC`,
      [consultationIds],
    ),
    query(
      `SELECT * FROM diagnoses WHERE consultation_id = ANY($1) ORDER BY diagnosis_type, created_at`,
      [consultationIds],
    ),
    query(
      `SELECT consultation_id, COUNT(*)::int AS count FROM prescriptions
       WHERE consultation_id = ANY($1) GROUP BY consultation_id`,
      [consultationIds],
    ),
    query(
      `SELECT consultation_id, COUNT(*)::int AS count FROM lab_orders
       WHERE consultation_id = ANY($1) GROUP BY consultation_id`,
      [consultationIds],
    ),
    query(
      `SELECT owner_id, COUNT(*)::int AS count FROM attachments
       WHERE owner_table = 'consultations' AND owner_id = ANY($1)
       GROUP BY owner_id`,
      [consultationIds],
    ),
  ]);

  const vitalsMap = {};
  vitalsResult.rows.forEach((v) => {
    if (!vitalsMap[v.consultation_id]) vitalsMap[v.consultation_id] = [];
    vitalsMap[v.consultation_id].push(v);
  });

  const diagnosesMap = {};
  diagnosesResult.rows.forEach((d) => {
    if (!diagnosesMap[d.consultation_id]) diagnosesMap[d.consultation_id] = [];
    diagnosesMap[d.consultation_id].push(d);
  });

  const prescMap = {};
  prescResult.rows.forEach((p) => { prescMap[p.consultation_id] = p.count; });

  const labMap = {};
  labResult.rows.forEach((l) => { labMap[l.consultation_id] = l.count; });

  const attachMap = {};
  attachResult.rows.forEach((a) => { attachMap[a.owner_id] = a.count; });

  return consultationsResult.rows.map((c) => ({
    ...c,
    vitals: vitalsMap[c.consultation_id] || [],
    diagnoses: diagnosesMap[c.consultation_id] || [],
    prescription_count: prescMap[c.consultation_id] || 0,
    lab_order_count: labMap[c.consultation_id] || 0,
    attachment_count: attachMap[c.consultation_id] || 0,
  }));
}

// ─── Audit log helper ─────────────────────────────────────────────────────────

async function logEhrAccess(tableName, recordId, actorDoctorId, ipAddress) {
  await query(
    `INSERT INTO audit_logs (table_name, record_id, action, actor_doctor_id, ip_address)
     VALUES ($1, $2, 'view', $3, $4)`,
    [tableName, recordId, actorDoctorId || null, ipAddress || null],
  );
}

module.exports = {
  createConsultation,
  findConsultationById,
  findConsultationWithDetails,
  listConsultations,
  updateConsultation,
  createVitals,
  listVitalsForConsultation,
  listVitalsHistoryForPatient,
  createDiagnosis,
  listDiagnosesForConsultation,
  deleteDiagnosis,
  getEhrTimeline,
  logEhrAccess,
};
