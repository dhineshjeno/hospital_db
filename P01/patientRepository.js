const { query } = require('../db/pool');

const PATIENT_COLUMNS = `
  patient_id,
  medical_record_number,
  first_name,
  middle_name,
  last_name,
  date_of_birth,
  gender,
  blood_group,
  phone,
  email,
  address_line1,
  address_line2,
  city,
  state,
  postal_code,
  country,
  emergency_contact_name,
  emergency_contact_phone,
  status,
  created_at,
  updated_at
`;

async function createPatient(data) {
  const result = await query(
    `INSERT INTO patients (
      medical_record_number, first_name, middle_name, last_name,
      date_of_birth, gender, blood_group, phone, email,
      address_line1, address_line2, city, state, postal_code, country,
      emergency_contact_name, emergency_contact_phone, status
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
      COALESCE($15, 'India'), $16, $17, COALESCE($18, 'active')
    )
    RETURNING ${PATIENT_COLUMNS}`,
    [
      data.medical_record_number,
      data.first_name,
      data.middle_name || null,
      data.last_name,
      data.date_of_birth,
      data.gender,
      data.blood_group || null,
      data.phone || null,
      data.email || null,
      data.address_line1 || null,
      data.address_line2 || null,
      data.city || null,
      data.state || null,
      data.postal_code || null,
      data.country || null,
      data.emergency_contact_name || null,
      data.emergency_contact_phone || null,
      data.status || null,
    ],
  );

  return result.rows[0];
}

async function findPatientById(patientId) {
  const result = await query(
    `SELECT ${PATIENT_COLUMNS} FROM patients WHERE patient_id = $1`,
    [patientId],
  );

  return result.rows[0] || null;
}

async function findPatientByMedicalRecordNumber(medicalRecordNumber) {
  const result = await query(
    `SELECT ${PATIENT_COLUMNS} FROM patients WHERE medical_record_number = $1`,
    [medicalRecordNumber],
  );

  return result.rows[0] || null;
}

async function listPatients(filters) {
  const {
    search, status, bloodGroup, gender, page, pageSize,
  } = filters;

  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${search}%`);
    const searchParamIndex = params.length;
    conditions.push(`(
      first_name ILIKE $${searchParamIndex}
      OR last_name ILIKE $${searchParamIndex}
      OR phone ILIKE $${searchParamIndex}
      OR medical_record_number ILIKE $${searchParamIndex}
      OR email ILIKE $${searchParamIndex}
    )`);
  }

  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }

  if (bloodGroup) {
    params.push(bloodGroup);
    conditions.push(`blood_group = $${params.length}`);
  }

  if (gender) {
    params.push(gender);
    conditions.push(`gender = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(
    `SELECT COUNT(*)::int AS total_count FROM patients ${whereClause}`,
    params,
  );

  const limit = pageSize;
  const offset = (page - 1) * pageSize;

  params.push(limit);
  const limitParamIndex = params.length;
  params.push(offset);
  const offsetParamIndex = params.length;

  const rowsResult = await query(
    `SELECT ${PATIENT_COLUMNS} FROM patients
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

async function updatePatient(patientId, data) {
  const fieldMap = {
    first_name: 'first_name',
    middle_name: 'middle_name',
    last_name: 'last_name',
    date_of_birth: 'date_of_birth',
    gender: 'gender',
    blood_group: 'blood_group',
    phone: 'phone',
    email: 'email',
    address_line1: 'address_line1',
    address_line2: 'address_line2',
    city: 'city',
    state: 'state',
    postal_code: 'postal_code',
    country: 'country',
    emergency_contact_name: 'emergency_contact_name',
    emergency_contact_phone: 'emergency_contact_phone',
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
    return findPatientById(patientId);
  }

  setClauses.push('updated_at = now()');
  params.push(patientId);

  const result = await query(
    `UPDATE patients
     SET ${setClauses.join(', ')}
     WHERE patient_id = $${params.length}
     RETURNING ${PATIENT_COLUMNS}`,
    params,
  );

  return result.rows[0] || null;
}

async function setPatientStatus(patientId, status) {
  const result = await query(
    `UPDATE patients
     SET status = $1, updated_at = now()
     WHERE patient_id = $2
     RETURNING ${PATIENT_COLUMNS}`,
    [status, patientId],
  );

  return result.rows[0] || null;
}

module.exports = {
  createPatient,
  findPatientById,
  findPatientByMedicalRecordNumber,
  listPatients,
  updatePatient,
  setPatientStatus,
};
