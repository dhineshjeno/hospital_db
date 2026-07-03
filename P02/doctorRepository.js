const { query } = require('../db/pool');

const DOCTOR_COLUMNS = `
  doctor_id,
  employee_code,
  registration_number,
  first_name,
  last_name,
  specialization,
  department,
  department_id,
  phone,
  email,
  consultation_fee,
  status,
  created_at,
  updated_at
`;

async function createDoctor(data) {
  const result = await query(
    `INSERT INTO doctors (
      employee_code, registration_number, first_name, last_name,
      specialization, department, department_id, phone, email,
      consultation_fee, status
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 0), COALESCE($11, 'active')
    )
    RETURNING ${DOCTOR_COLUMNS}`,
    [
      data.employee_code,
      data.registration_number,
      data.first_name,
      data.last_name,
      data.specialization,
      data.department || null,
      data.department_id || null,
      data.phone || null,
      data.email || null,
      data.consultation_fee,
      data.status || null,
    ],
  );

  return result.rows[0];
}

async function findDoctorById(doctorId) {
  const result = await query(
    `SELECT ${DOCTOR_COLUMNS} FROM doctors WHERE doctor_id = $1`,
    [doctorId],
  );

  return result.rows[0] || null;
}

async function findDoctorByUniqueFields({ employeeCode, registrationNumber, email }) {
  const result = await query(
    `SELECT ${DOCTOR_COLUMNS} FROM doctors
     WHERE employee_code = $1
        OR registration_number = $2
        OR (email IS NOT NULL AND email = $3)`,
    [employeeCode, registrationNumber, email || null],
  );

  return result.rows[0] || null;
}

async function listDoctors(filters) {
  const {
    search, status, specialization, departmentId, page, pageSize,
  } = filters;

  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${search}%`);
    const searchParamIndex = params.length;
    conditions.push(`(
      first_name ILIKE $${searchParamIndex}
      OR last_name ILIKE $${searchParamIndex}
      OR employee_code ILIKE $${searchParamIndex}
      OR registration_number ILIKE $${searchParamIndex}
      OR email ILIKE $${searchParamIndex}
    )`);
  }

  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }

  if (specialization) {
    params.push(`%${specialization}%`);
    conditions.push(`specialization ILIKE $${params.length}`);
  }

  if (departmentId) {
    params.push(departmentId);
    conditions.push(`department_id = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_count FROM doctors ${whereClause}`,
    params,
  );

  const limit = pageSize;
  const offset = (page - 1) * pageSize;

  params.push(limit);
  const limitParamIndex = params.length;
  params.push(offset);
  const offsetParamIndex = params.length;

  const rowsResult = await query(
    `SELECT ${DOCTOR_COLUMNS} FROM doctors
     ${whereClause}
     ORDER BY last_name, first_name
     LIMIT $${limitParamIndex} OFFSET $${offsetParamIndex}`,
    params,
  );

  return {
    rows: rowsResult.rows,
    totalCount: countResult.rows[0].total_count,
  };
}

async function updateDoctor(doctorId, data) {
  const fieldMap = {
    first_name: 'first_name',
    last_name: 'last_name',
    specialization: 'specialization',
    department: 'department',
    department_id: 'department_id',
    phone: 'phone',
    email: 'email',
    consultation_fee: 'consultation_fee',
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

  if (setClauses.length === 0) {
    return findDoctorById(doctorId);
  }

  setClauses.push('updated_at = now()');
  params.push(doctorId);

  const result = await query(
    `UPDATE doctors
     SET ${setClauses.join(', ')}
     WHERE doctor_id = $${params.length}
     RETURNING ${DOCTOR_COLUMNS}`,
    params,
  );

  return result.rows[0] || null;
}

async function setDoctorStatus(doctorId, status) {
  const result = await query(
    `UPDATE doctors
     SET status = $1, updated_at = now()
     WHERE doctor_id = $2
     RETURNING ${DOCTOR_COLUMNS}`,
    [status, doctorId],
  );

  return result.rows[0] || null;
}

module.exports = {
  createDoctor,
  findDoctorById,
  findDoctorByUniqueFields,
  listDoctors,
  updateDoctor,
  setDoctorStatus,
};
