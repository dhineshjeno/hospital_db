const queueRepository = require('../repositories/queueRepository');
const patientRepository = require('../repositories/patientRepository');
const doctorRepository = require('../repositories/doctorRepository');
const {
  validateCreateQueueEntry,
  validateStatusTransition,
  assertValidTransition,
} = require('../validators/queueValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_CONSULTATION_MINUTES = 15;
const MAX_QUEUE_NUMBER_RETRIES = 3;

function assertValidId(id, label) {
  if (!UUID_REGEX.test(id)) {
    throw ApiError.badRequest(`${label} must be a valid UUID.`);
  }
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

async function createQueueEntry(req, res, next) {
  try {
    validateCreateQueueEntry(req.body);

    const patient = await patientRepository.findPatientById(req.body.patient_id);
    if (!patient) {
      throw ApiError.notFound('Patient not found.');
    }

    const doctor = await doctorRepository.findDoctorById(req.body.doctor_id);
    if (!doctor) {
      throw ApiError.notFound('Doctor not found.');
    }

    let lastError;
    for (let attempt = 0; attempt < MAX_QUEUE_NUMBER_RETRIES; attempt += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const entry = await queueRepository.createQueueEntry(req.body);
        return res.status(201).json({
          status: 'ok',
          data: entry,
        });
      } catch (error) {
        lastError = error;
        // Only retry on the queue_number collision itself. A 23505 on
        // uq_queue_entries_appointment (this appointment already has a
        // queue entry) is a real, non-transient conflict -- retrying would
        // fail identically every time and just burns attempts before
        // returning a misleading "couldn't assign a number" message.
        const isQueueNumberCollision = error.code === '23505'
          && error.constraint === 'uq_queue_entries_doctor_date_number';
        if (!isQueueNumberCollision) {
          throw error;
        }
      }
    }
    throw lastError;
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'uq_queue_entries_doctor_date_number') {
      return next(ApiError.conflict(
        'Could not assign a unique queue number after multiple attempts. Please retry.',
      ));
    }
    if (error.code === '23505' && error.constraint === 'uq_queue_entries_appointment') {
      return next(ApiError.conflict('This appointment has already been checked into a queue.'));
    }
    if (error.code === '23505') {
      return next(ApiError.conflict('A conflicting queue entry already exists.'));
    }
    if (error.code === '23503') {
      return next(ApiError.badRequest(
        'appointment_id does not match the given patient_id/doctor_id, or does not exist.',
      ));
    }
    if (error.code === '23514') {
      return next(ApiError.badRequest('The queue entry violates a database constraint.'));
    }
    return next(error);
  }
}

async function listQueueForDoctor(req, res, next) {
  try {
    assertValidId(req.params.doctorId, 'doctorId');

    const queueDate = req.query.date && DATE_REGEX.test(req.query.date)
      ? req.query.date
      : todayIso();

    const entries = await queueRepository.listQueueForDoctor(
      req.params.doctorId,
      queueDate,
      req.query.status || null,
    );

    res.json({
      status: 'ok',
      data: {
        doctor_id: req.params.doctorId,
        queue_date: queueDate,
        entries,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getQueueEntryById(req, res, next) {
  try {
    assertValidId(req.params.id, 'queue_entry_id');

    const entry = await queueRepository.findQueueEntryById(req.params.id);
    if (!entry) {
      throw ApiError.notFound('Queue entry not found.');
    }

    let estimatedWaitMinutes = null;
    if (entry.status === 'waiting') {
      const aheadCount = await queueRepository.countAheadInQueue(
        entry.doctor_id,
        entry.queue_date,
        entry.priority,
        entry.queue_number,
      );
      const stats = await queueRepository.getQueueStatsForDoctor(entry.doctor_id, entry.queue_date);
      const avgMinutes = stats.avg_total_minutes
        ? Number(stats.avg_total_minutes)
        : DEFAULT_CONSULTATION_MINUTES;
      estimatedWaitMinutes = Math.round(aheadCount * avgMinutes);
    }

    res.json({
      status: 'ok',
      data: {
        ...entry,
        estimated_wait_minutes: estimatedWaitMinutes,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function updateQueueStatus(req, res, next) {
  try {
    assertValidId(req.params.id, 'queue_entry_id');
    validateStatusTransition(req.body);

    const existing = await queueRepository.findQueueEntryById(req.params.id);
    if (!existing) {
      throw ApiError.notFound('Queue entry not found.');
    }

    assertValidTransition(existing.status, req.body.status);

    const entry = await queueRepository.updateQueueStatus(req.params.id, req.body.status);

    res.json({
      status: 'ok',
      data: entry,
    });
  } catch (error) {
    next(error);
  }
}

async function getQueueStats(req, res, next) {
  try {
    assertValidId(req.params.doctorId, 'doctorId');

    const queueDate = req.query.date && DATE_REGEX.test(req.query.date)
      ? req.query.date
      : todayIso();

    const stats = await queueRepository.getQueueStatsForDoctor(req.params.doctorId, queueDate);

    res.json({
      status: 'ok',
      data: {
        doctor_id: req.params.doctorId,
        queue_date: queueDate,
        ...stats,
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createQueueEntry,
  listQueueForDoctor,
  getQueueEntryById,
  updateQueueStatus,
  getQueueStats,
};
