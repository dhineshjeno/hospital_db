const { query } = require('../db/pool');

const HOSPITAL_TIMEZONE = 'Asia/Kolkata';

const APPOINTMENT_COLUMNS = `
  appointment_id,
  patient_id,
  doctor_id,
  doctor_schedule_id,
  scheduled_start_at,
  scheduled_end_at,
  appointment_type,
  status,
  reason,
  cancellation_reason,
  created_at,
  updated_at
`;

async function createAppointment(data) {
  const result = await query(
    `INSERT INTO appointments (
      patient_id, doctor_id, doctor_schedule_id,
      scheduled_start_at, scheduled_end_at, appointment_type, reason
    ) VALUES (
      $1, $2, $3,
      ($4::date + $5::time) AT TIME ZONE $8,
      ($4::date + $6::time) AT TIME ZONE $8,
      COALESCE($7, 'consultation'), $9
    )
    RETURNING ${APPOINTMENT_COLUMNS}`,
    [
      data.patient_id,
      data.doctor_id,
      data.doctor_schedule_id || null,
      data.date,
      data.start_time,
      data.end_time,
      data.appointment_type,
      HOSPITAL_TIMEZONE,
      data.reason || null,
    ],
  );

  return result.rows[0];
}

async function findAppointmentById(appointmentId) {
  const result = await query(
    `SELECT ${APPOINTMENT_COLUMNS} FROM appointments WHERE appointment_id = $1`,
    [appointmentId],
  );

  return result.rows[0] || null;
}

async function listAppointments(filters) {
  const {
    patientId, doctorId, status, dateFrom, dateTo, page, pageSize,
  } = filters;

  const conditions = [];
  const params = [];

  if (patientId) {
    params.push(patientId);
    conditions.push(`patient_id = $${params.length}`);
  }
  if (doctorId) {
    params.push(doctorId);
    conditions.push(`doctor_id = $${params.length}`);
  }
  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }
  if (dateFrom) {
    params.push(dateFrom);
    conditions.push(`(scheduled_start_at AT TIME ZONE '${HOSPITAL_TIMEZONE}')::date >= $${params.length}`);
  }
  if (dateTo) {
    params.push(dateTo);
    conditions.push(`(scheduled_start_at AT TIME ZONE '${HOSPITAL_TIMEZONE}')::date <= $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_count FROM appointments ${whereClause}`,
    params,
  );

  const limit = pageSize;
  const offset = (page - 1) * pageSize;

  params.push(limit);
  const limitParamIndex = params.length;
  params.push(offset);
  const offsetParamIndex = params.length;

  const rowsResult = await query(
    `SELECT ${APPOINTMENT_COLUMNS} FROM appointments
     ${whereClause}
     ORDER BY scheduled_start_at
     LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}`,
    params,
  );

  return {
    rows: rowsResult.rows,
    totalCount: countResult.rows[0].total_count,
  };
}

async function updateAppointment(appointmentId, data) {
  const setClauses = [];
  const params = [];

  if (data.date !== undefined && data.start_time !== undefined) {
    params.push(data.date);
    const dateIndex = params.length;
    params.push(data.start_time);
    const startIndex = params.length;
    params.push(HOSPITAL_TIMEZONE);
    const tzIndex = params.length;
    setClauses.push(`scheduled_start_at = ($${dateIndex}::date + $${startIndex}::time) AT TIME ZONE $${tzIndex}`);
  }

  if (data.date !== undefined && data.end_time !== undefined) {
    params.push(data.date);
    const dateIndex = params.length;
    params.push(data.end_time);
    const endIndex = params.length;
    params.push(HOSPITAL_TIMEZONE);
    const tzIndex = params.length;
    setClauses.push(`scheduled_end_at = ($${dateIndex}::date + $${endIndex}::time) AT TIME ZONE $${tzIndex}`);
  }

  if (data.appointment_type !== undefined) {
    params.push(data.appointment_type);
    setClauses.push(`appointment_type = $${params.length}`);
  }
  if (data.status !== undefined) {
    params.push(data.status);
    setClauses.push(`status = $${params.length}`);
  }
  if (data.reason !== undefined) {
    params.push(data.reason);
    setClauses.push(`reason = $${params.length}`);
  }

  if (setClauses.length === 0) {
    return findAppointmentById(appointmentId);
  }

  setClauses.push('updated_at = now()');
  params.push(appointmentId);

  const result = await query(
    `UPDATE appointments
     SET ${setClauses.join(', ')}
     WHERE appointment_id = $${params.length}
     RETURNING ${APPOINTMENT_COLUMNS}`,
    params,
  );

  return result.rows[0] || null;
}

async function cancelAppointment(appointmentId, cancellationReason) {
  const result = await query(
    `UPDATE appointments
     SET status = 'cancelled', cancellation_reason = $1, updated_at = now()
     WHERE appointment_id = $2
     RETURNING ${APPOINTMENT_COLUMNS}`,
    [cancellationReason, appointmentId],
  );

  return result.rows[0] || null;
}

module.exports = {
  createAppointment,
  findAppointmentById,
  listAppointments,
  updateAppointment,
  cancelAppointment,
  HOSPITAL_TIMEZONE,
};
