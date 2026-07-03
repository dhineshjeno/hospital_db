const patientRepository = require('../repositories/patientRepository');
const { validateCreatePatient, validateUpdatePatient } = require('../validators/patientValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidId(patientId) {
  if (!UUID_REGEX.test(patientId)) {
    throw ApiError.badRequest('patient_id must be a valid UUID.');
  }
}

function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize, 10) || 20));
  return { page, pageSize };
}

async function createPatient(req, res, next) {
  try {
    validateCreatePatient(req.body);

    const existing = await patientRepository.findPatientByMedicalRecordNumber(
      req.body.medical_record_number,
    );
    if (existing) {
      throw ApiError.conflict('A patient with this medical_record_number already exists.');
    }

    const patient = await patientRepository.createPatient(req.body);

    res.status(201).json({
      status: 'ok',
      data: patient,
    });
  } catch (error) {
    if (error.code === '23505') {
      return next(ApiError.conflict('A patient with this medical_record_number already exists.'));
    }
    return next(error);
  }
}

async function listPatients(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);

    const { rows, totalCount } = await patientRepository.listPatients({
      search: req.query.search || null,
      status: req.query.status || null,
      bloodGroup: req.query.bloodGroup || null,
      gender: req.query.gender || null,
      page,
      pageSize,
    });

    res.json({
      status: 'ok',
      data: rows,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.ceil(totalCount / pageSize) || 1,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getPatientById(req, res, next) {
  try {
    assertValidId(req.params.id);

    const patient = await patientRepository.findPatientById(req.params.id);
    if (!patient) {
      throw ApiError.notFound('Patient not found.');
    }

    res.json({
      status: 'ok',
      data: patient,
    });
  } catch (error) {
    next(error);
  }
}

async function updatePatient(req, res, next) {
  try {
    assertValidId(req.params.id);
    validateUpdatePatient(req.body);

    const existing = await patientRepository.findPatientById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Patient not found.');
    }

    const patient = await patientRepository.updatePatient(req.params.id, req.body);

    res.json({
      status: 'ok',
      data: patient,
    });
  } catch (error) {
    next(error);
  }
}

async function softDeletePatient(req, res, next) {
  try {
    assertValidId(req.params.id);

    const existing = await patientRepository.findPatientById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Patient not found.');
    }

    const patient = await patientRepository.setPatientStatus(req.params.id, 'inactive');

    res.json({
      status: 'ok',
      message: 'Patient marked as inactive.',
      data: patient,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createPatient,
  listPatients,
  getPatientById,
  updatePatient,
  softDeletePatient,
};
