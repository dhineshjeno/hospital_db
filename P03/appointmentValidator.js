const { ApiError } = require('../utils/ApiError');

const APPOINTMENT_TYPES = ['consultation', 'follow_up', 'emergency', 'lab_review', 'procedure'];
const STATUS_VALUES = ['booked', 'confirmed', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'no_show'];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateCreateAppointment(body) {
  const errors = [];

  if (!isValidUuid(body.patient_id)) {
    errors.push('patient_id is required and must be a valid UUID.');
  }
  if (!isValidUuid(body.doctor_id)) {
    errors.push('doctor_id is required and must be a valid UUID.');
  }
  if (!isNonEmptyString(body.date) || !DATE_REGEX.test(body.date)) {
    errors.push('date is required and must be in YYYY-MM-DD format.');
  }
  if (!isNonEmptyString(body.start_time) || !TIME_REGEX.test(body.start_time)) {
    errors.push('start_time is required and must be in HH:MM or HH:MM:SS format.');
  }
  if (!isNonEmptyString(body.end_time) || !TIME_REGEX.test(body.end_time)) {
    errors.push('end_time is required and must be in HH:MM or HH:MM:SS format.');
  }
  if (
    isNonEmptyString(body.start_time) && isNonEmptyString(body.end_time)
    && TIME_REGEX.test(body.start_time) && TIME_REGEX.test(body.end_time)
    && body.start_time >= body.end_time
  ) {
    errors.push('start_time must be before end_time.');
  }
  if (body.appointment_type !== undefined && !APPOINTMENT_TYPES.includes(body.appointment_type)) {
    errors.push(`appointment_type must be one of: ${APPOINTMENT_TYPES.join(', ')}.`);
  }
  if (body.doctor_schedule_id !== undefined && body.doctor_schedule_id !== null
    && !isValidUuid(body.doctor_schedule_id)) {
    errors.push('doctor_schedule_id must be a valid UUID.');
  }

  if (errors.length > 0) {
    throw ApiError.badRequest(errors.join(' '));
  }
}

function validateUpdateAppointment(body) {
  const errors = [];

  if (body.date !== undefined && !DATE_REGEX.test(body.date)) {
    errors.push('date must be in YYYY-MM-DD format.');
  }
  if (body.start_time !== undefined && !TIME_REGEX.test(body.start_time)) {
    errors.push('start_time must be in HH:MM or HH:MM:SS format.');
  }
  if (body.end_time !== undefined && !TIME_REGEX.test(body.end_time)) {
    errors.push('end_time must be in HH:MM or HH:MM:SS format.');
  }
  if (body.appointment_type !== undefined && !APPOINTMENT_TYPES.includes(body.appointment_type)) {
    errors.push(`appointment_type must be one of: ${APPOINTMENT_TYPES.join(', ')}.`);
  }
  if (body.status !== undefined && !STATUS_VALUES.includes(body.status)) {
    errors.push(`status must be one of: ${STATUS_VALUES.join(', ')}.`);
  }

  if (errors.length > 0) {
    throw ApiError.badRequest(errors.join(' '));
  }
}

function validateCancelAppointment(body) {
  if (!isNonEmptyString(body.cancellation_reason)) {
    throw ApiError.badRequest('cancellation_reason is required to cancel an appointment.');
  }
}

module.exports = {
  validateCreateAppointment,
  validateUpdateAppointment,
  validateCancelAppointment,
  APPOINTMENT_TYPES,
  STATUS_VALUES,
};
