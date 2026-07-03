const ehrRepository = require('../repositories/ehrRepository');
const appointmentRepository = require('../repositories/appointmentRepository');
const patientRepository = require('../repositories/patientRepository');
const {
  validateCreateConsultation,
  validateUpdateConsultation,
  validateCreateVitals,
  validateCreateDiagnosis,
} = require('../validators/ehrValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function assertValidId(id, label) {
  if (!UUID_REGEX.test(id)) throw ApiError.badRequest(`${label} must be a valid UUID.`);
}

function parsePagination(q) {
  return {
    page: Math.max(1, parseInt(q.page, 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(q.pageSize, 10) || 20)),
  };
}

// ─── Consultations ────────────────────────────────────────────────────────────

async function createConsultation(req, res, next) {
  try {
    validateCreateConsultation(req.body);

    const appointment = await appointmentRepository.findAppointmentById(req.body.appointment_id);
    if (!appointment) throw ApiError.notFound('Appointment not found.');
    if (appointment.status === 'cancelled') {
      throw ApiError.conflict('Cannot create a consultation for a cancelled appointment.');
    }

    const consultation = await ehrRepository.createConsultation(
      appointment.appointment_id,
      appointment.patient_id,
      appointment.doctor_id,
      req.body,
    );

    res.status(201).json({ status: 'ok', data: consultation });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'uq_consultations_appointment') {
      return next(ApiError.conflict('A consultation already exists for this appointment.'));
    }
    return next(error);
  }
}

async function getConsultationById(req, res, next) {
  try {
    assertValidId(req.params.id, 'consultation_id');

    const consultation = await ehrRepository.findConsultationWithDetails(req.params.id);
    if (!consultation) throw ApiError.notFound('Consultation not found.');

    // Audit log: who viewed this consultation
    await ehrRepository.logEhrAccess(
      'consultations',
      req.params.id,
      req.headers['x-actor-doctor-id'] || null,
      req.ip,
    );

    res.json({ status: 'ok', data: consultation });
  } catch (error) {
    next(error);
  }
}

async function listConsultations(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const { rows, totalCount } = await ehrRepository.listConsultations({
      patientId: req.query.patientId || null,
      doctorId: req.query.doctorId || null,
      status: req.query.status || null,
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

async function updateConsultation(req, res, next) {
  try {
    assertValidId(req.params.id, 'consultation_id');
    validateUpdateConsultation(req.body);

    const existing = await ehrRepository.findConsultationById(req.params.id);
    if (!existing) throw ApiError.notFound('Consultation not found.');
    if (existing.status === 'cancelled') {
      throw ApiError.conflict('Cannot update a cancelled consultation.');
    }

    const consultation = await ehrRepository.updateConsultation(req.params.id, req.body);
    res.json({ status: 'ok', data: consultation });
  } catch (error) {
    if (error.code === '23514') {
      return next(ApiError.badRequest(
        'consultation_ended_at must be on or after consultation_started_at, '
        + 'and follow_up_date must be on or after the consultation date.',
      ));
    }
    return next(error);
  }
}

// ─── Vitals ───────────────────────────────────────────────────────────────────

async function createVitals(req, res, next) {
  try {
    assertValidId(req.params.consultationId, 'consultation_id');
    validateCreateVitals(req.body);

    const consultation = await ehrRepository.findConsultationById(req.params.consultationId);
    if (!consultation) throw ApiError.notFound('Consultation not found.');
    if (consultation.status === 'cancelled') {
      throw ApiError.conflict('Cannot record vitals for a cancelled consultation.');
    }

    const vitals = await ehrRepository.createVitals(
      req.params.consultationId,
      consultation.patient_id,
      req.body,
    );
    res.status(201).json({ status: 'ok', data: vitals });
  } catch (error) {
    if (error.code === '23514') {
      return next(ApiError.badRequest(
        'One or more vital sign values are outside the accepted physiological range. '
        + 'Check temperature (30-45°C), BP (systolic 40-300, diastolic 20-200), '
        + 'pulse (20-250), respiratory rate (5-80), O2 saturation (0-100), '
        + 'height (20-250 cm), weight (0.5-500 kg).',
      ));
    }
    return next(error);
  }
}

async function listVitals(req, res, next) {
  try {
    assertValidId(req.params.consultationId, 'consultation_id');

    const consultation = await ehrRepository.findConsultationById(req.params.consultationId);
    if (!consultation) throw ApiError.notFound('Consultation not found.');

    const vitals = await ehrRepository.listVitalsForConsultation(req.params.consultationId);
    res.json({ status: 'ok', data: vitals });
  } catch (error) {
    next(error);
  }
}

async function getPatientVitalsHistory(req, res, next) {
  try {
    assertValidId(req.params.patientId, 'patient_id');

    const patient = await patientRepository.findPatientById(req.params.patientId);
    if (!patient) throw ApiError.notFound('Patient not found.');

    const limit = Math.min(100, parseInt(req.query.limit, 10) || 20);
    const vitals = await ehrRepository.listVitalsHistoryForPatient(req.params.patientId, limit);

    await ehrRepository.logEhrAccess(
      'vitals',
      req.params.patientId,
      req.headers['x-actor-doctor-id'] || null,
      req.ip,
    );

    res.json({ status: 'ok', data: vitals });
  } catch (error) {
    next(error);
  }
}

// ─── Diagnoses ────────────────────────────────────────────────────────────────

async function createDiagnosis(req, res, next) {
  try {
    assertValidId(req.params.consultationId, 'consultation_id');
    validateCreateDiagnosis(req.body);

    const consultation = await ehrRepository.findConsultationById(req.params.consultationId);
    if (!consultation) throw ApiError.notFound('Consultation not found.');
    if (consultation.status === 'cancelled') {
      throw ApiError.conflict('Cannot add a diagnosis to a cancelled consultation.');
    }

    const diagnosis = await ehrRepository.createDiagnosis(req.params.consultationId, req.body);
    res.status(201).json({ status: 'ok', data: diagnosis });
  } catch (error) {
    if (error.code === '23505') {
      return next(ApiError.conflict(
        'A diagnosis with this code and type already exists for this consultation.',
      ));
    }
    return next(error);
  }
}

async function listDiagnoses(req, res, next) {
  try {
    assertValidId(req.params.consultationId, 'consultation_id');

    const consultation = await ehrRepository.findConsultationById(req.params.consultationId);
    if (!consultation) throw ApiError.notFound('Consultation not found.');

    const diagnoses = await ehrRepository.listDiagnosesForConsultation(req.params.consultationId);
    res.json({ status: 'ok', data: diagnoses });
  } catch (error) {
    next(error);
  }
}

async function deleteDiagnosis(req, res, next) {
  try {
    assertValidId(req.params.consultationId, 'consultation_id');
    assertValidId(req.params.diagnosisId, 'diagnosis_id');

    const consultation = await ehrRepository.findConsultationById(req.params.consultationId);
    if (!consultation) throw ApiError.notFound('Consultation not found.');
    if (consultation.status === 'completed') {
      throw ApiError.conflict('Cannot delete a diagnosis from a completed consultation.');
    }

    const deleted = await ehrRepository.deleteDiagnosis(
      req.params.diagnosisId,
      req.params.consultationId,
    );
    if (!deleted) throw ApiError.notFound('Diagnosis not found for this consultation.');

    res.json({ status: 'ok', message: 'Diagnosis removed.', data: deleted });
  } catch (error) {
    next(error);
  }
}

// ─── EHR Timeline ─────────────────────────────────────────────────────────────

async function getEhrTimeline(req, res, next) {
  try {
    assertValidId(req.params.patientId, 'patient_id');

    const patient = await patientRepository.findPatientById(req.params.patientId);
    if (!patient) throw ApiError.notFound('Patient not found.');

    const dateFrom = req.query.dateFrom && DATE_REGEX.test(req.query.dateFrom)
      ? req.query.dateFrom : null;
    const dateTo = req.query.dateTo && DATE_REGEX.test(req.query.dateTo)
      ? req.query.dateTo : null;
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 50);

    const timeline = await ehrRepository.getEhrTimeline(req.params.patientId, {
      dateFrom, dateTo, limit,
    });

    await ehrRepository.logEhrAccess(
      'patients',
      req.params.patientId,
      req.headers['x-actor-doctor-id'] || null,
      req.ip,
    );

    res.json({
      status: 'ok',
      data: {
        patient_id: req.params.patientId,
        total_events: timeline.length,
        timeline,
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createConsultation,
  getConsultationById,
  listConsultations,
  updateConsultation,
  createVitals,
  listVitals,
  getPatientVitalsHistory,
  createDiagnosis,
  listDiagnoses,
  deleteDiagnosis,
  getEhrTimeline,
};
