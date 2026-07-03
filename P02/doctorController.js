const doctorRepository = require('../repositories/doctorRepository');
const { validateCreateDoctor, validateUpdateDoctor } = require('../validators/doctorValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidId(doctorId) {
  if (!UUID_REGEX.test(doctorId)) {
    throw ApiError.badRequest('doctor_id must be a valid UUID.');
  }
}

function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize, 10) || 20));
  return { page, pageSize };
}

function describeConflict(existing, body) {
  if (existing.employee_code === body.employee_code) {
    return 'A doctor with this employee_code already exists.';
  }
  if (existing.registration_number === body.registration_number) {
    return 'A doctor with this registration_number already exists.';
  }
  if (body.email && existing.email === body.email) {
    return 'A doctor with this email already exists.';
  }
  return 'A doctor with conflicting unique fields already exists.';
}

async function createDoctor(req, res, next) {
  try {
    validateCreateDoctor(req.body);

    const existing = await doctorRepository.findDoctorByUniqueFields({
      employeeCode: req.body.employee_code,
      registrationNumber: req.body.registration_number,
      email: req.body.email,
    });
    if (existing) {
      throw ApiError.conflict(describeConflict(existing, req.body));
    }

    const doctor = await doctorRepository.createDoctor(req.body);

    res.status(201).json({
      status: 'ok',
      data: doctor,
    });
  } catch (error) {
    if (error.code === '23505') {
      return next(ApiError.conflict('A doctor with conflicting unique fields already exists.'));
    }
    if (error.code === '23503') {
      return next(ApiError.badRequest('department_id does not reference an existing department.'));
    }
    return next(error);
  }
}

async function listDoctors(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);

    const { rows, totalCount } = await doctorRepository.listDoctors({
      search: req.query.search || null,
      status: req.query.status || null,
      specialization: req.query.specialization || null,
      departmentId: req.query.departmentId || null,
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

async function getDoctorById(req, res, next) {
  try {
    assertValidId(req.params.id);

    const doctor = await doctorRepository.findDoctorById(req.params.id);
    if (!doctor) {
      throw ApiError.notFound('Doctor not found.');
    }

    res.json({
      status: 'ok',
      data: doctor,
    });
  } catch (error) {
    next(error);
  }
}

async function updateDoctor(req, res, next) {
  try {
    assertValidId(req.params.id);
    validateUpdateDoctor(req.body);

    const existing = await doctorRepository.findDoctorById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Doctor not found.');
    }

    const doctor = await doctorRepository.updateDoctor(req.params.id, req.body);

    res.json({
      status: 'ok',
      data: doctor,
    });
  } catch (error) {
    if (error.code === '23505') {
      return next(ApiError.conflict('Another doctor already has one of these unique field values.'));
    }
    if (error.code === '23503') {
      return next(ApiError.badRequest('department_id does not reference an existing department.'));
    }
    return next(error);
  }
}

async function softDeleteDoctor(req, res, next) {
  try {
    assertValidId(req.params.id);

    const existing = await doctorRepository.findDoctorById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Doctor not found.');
    }

    const doctor = await doctorRepository.setDoctorStatus(req.params.id, 'inactive');

    res.json({
      status: 'ok',
      message: 'Doctor marked as inactive.',
      data: doctor,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createDoctor,
  listDoctors,
  getDoctorById,
  updateDoctor,
  softDeleteDoctor,
};
