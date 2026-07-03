const appointmentRepository = require('../repositories/appointmentRepository');
const patientRepository = require('../repositories/patientRepository');
const doctorRepository = require('../repositories/doctorRepository');
const {
  validateCreateAppointment,
  validateUpdateAppointment,
  validateCancelAppointment,
} = require('../validators/appointmentValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidId(id, label) {
  if (!UUID_REGEX.test(id)) {
    throw ApiError.badRequest(`${label} must be a valid UUID.`);
  }
}

function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize, 10) || 20));
  return { page, pageSize };
}

function handleAppointmentDbError(error, next) {
  if (error.code === '23P01') {
    const constraintName = error.constraint || '';
    if (constraintName.includes('doctor')) {
      return next(ApiError.conflict(
        'This doctor already has another active appointment overlapping this time range.',
      ));
    }
    if (constraintName.includes('patient')) {
      return next(ApiError.conflict(
        'This patient already has another active appointment overlapping this time range.',
      ));
    }
    return next(ApiError.conflict('This appointment overlaps another active appointment.'));
  }
  if (error.code === '23503') {
    return next(ApiError.badRequest(
      'patient_id, doctor_id, or doctor_schedule_id does not reference an existing record, '
      + 'or doctor_schedule_id does not belong to the given doctor_id.',
    ));
  }
  if (error.code === '23514') {
    return next(ApiError.badRequest('scheduled_start_at must be before scheduled_end_at.'));
  }
  return next(error);
}

async function createAppointment(req, res, next) {
  try {
    validateCreateAppointment(req.body);

    const patient = await patientRepository.findPatientById(req.body.patient_id);
    if (!patient) {
      throw ApiError.notFound('Patient not found.');
    }

    const doctor = await doctorRepository.findDoctorById(req.body.doctor_id);
    if (!doctor) {
      throw ApiError.notFound('Doctor not found.');
    }

    const appointment = await appointmentRepository.createAppointment(req.body);

    res.status(201).json({
      status: 'ok',
      data: appointment,
    });
  } catch (error) {
    handleAppointmentDbError(error, next);
  }
}

async function listAppointments(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);

    const { rows, totalCount } = await appointmentRepository.listAppointments({
      patientId: req.query.patientId || null,
      doctorId: req.query.doctorId || null,
      status: req.query.status || null,
      dateFrom: req.query.dateFrom || null,
      dateTo: req.query.dateTo || null,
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

async function getAppointmentById(req, res, next) {
  try {
    assertValidId(req.params.id, 'appointment_id');

    const appointment = await appointmentRepository.findAppointmentById(req.params.id);
    if (!appointment) {
      throw ApiError.notFound('Appointment not found.');
    }

    res.json({
      status: 'ok',
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
}

async function updateAppointment(req, res, next) {
  try {
    assertValidId(req.params.id, 'appointment_id');
    validateUpdateAppointment(req.body);

    const existing = await appointmentRepository.findAppointmentById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Appointment not found.');
    }
    if (existing.status === 'cancelled') {
      throw ApiError.conflict('Cannot update a cancelled appointment.');
    }

    if ((req.body.date !== undefined) !== (req.body.start_time !== undefined && req.body.end_time !== undefined)
      && (req.body.date !== undefined || req.body.start_time !== undefined || req.body.end_time !== undefined)) {
      throw ApiError.badRequest('To reschedule, provide date, start_time, and end_time together.');
    }

    const appointment = await appointmentRepository.updateAppointment(req.params.id, req.body);

    res.json({
      status: 'ok',
      data: appointment,
    });
  } catch (error) {
    handleAppointmentDbError(error, next);
  }
}

async function cancelAppointment(req, res, next) {
  try {
    assertValidId(req.params.id, 'appointment_id');
    validateCancelAppointment(req.body);

    const existing = await appointmentRepository.findAppointmentById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Appointment not found.');
    }
    if (existing.status === 'cancelled') {
      throw ApiError.conflict('Appointment is already cancelled.');
    }
    if (existing.status === 'completed') {
      throw ApiError.conflict('Cannot cancel a completed appointment.');
    }

    const appointment = await appointmentRepository.cancelAppointment(
      req.params.id,
      req.body.cancellation_reason,
    );

    res.json({
      status: 'ok',
      message: 'Appointment cancelled.',
      data: appointment,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createAppointment,
  listAppointments,
  getAppointmentById,
  updateAppointment,
  cancelAppointment,
};
