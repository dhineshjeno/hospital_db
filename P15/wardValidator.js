const { ApiError } = require('../utils/ApiError');

const WARD_TYPES = ['general', 'private', 'semi_private', 'icu', 'nicu', 'emergency', 'maternity'];
const BED_TYPES = ['standard', 'icu', 'ventilator', 'isolation'];
const BED_STATUSES = ['available', 'occupied', 'reserved', 'maintenance', 'cleaning'];
const DISCHARGE_TYPES = ['regular', 'against_medical_advice', 'referred', 'death'];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidUuid(v) { return typeof v === 'string' && UUID_REGEX.test(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isPositiveInt(v) { return Number.isInteger(Number(v)) && Number(v) > 0; }

// ─── Ward ─────────────────────────────────────────────────────────────────────

function validateCreateWard(body) {
  const errors = [];
  if (!isNonEmptyString(body.ward_code)) errors.push('ward_code is required.');
  if (!isNonEmptyString(body.ward_name)) errors.push('ward_name is required.');
  if (!WARD_TYPES.includes(body.ward_type)) {
    errors.push(`ward_type must be one of: ${WARD_TYPES.join(', ')}.`);
  }
  if (!isPositiveInt(body.capacity)) errors.push('capacity must be a positive integer.');
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateUpdateWard(body) {
  const errors = [];
  if (body.ward_name !== undefined && !isNonEmptyString(body.ward_name)) {
    errors.push('ward_name cannot be empty.');
  }
  if (body.ward_type !== undefined && !WARD_TYPES.includes(body.ward_type)) {
    errors.push(`ward_type must be one of: ${WARD_TYPES.join(', ')}.`);
  }
  if (body.capacity !== undefined && !isPositiveInt(body.capacity)) {
    errors.push('capacity must be a positive integer.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Bed ─────────────────────────────────────────────────────────────────────

function validateCreateBed(body) {
  const errors = [];
  if (!isNonEmptyString(body.bed_number)) errors.push('bed_number is required.');
  if (body.bed_type !== undefined && !BED_TYPES.includes(body.bed_type)) {
    errors.push(`bed_type must be one of: ${BED_TYPES.join(', ')}.`);
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateUpdateBedStatus(body) {
  if (!BED_STATUSES.includes(body.status)) {
    throw ApiError.badRequest(`status must be one of: ${BED_STATUSES.join(', ')}.`);
  }
}

// ─── Admission ────────────────────────────────────────────────────────────────

function validateCreateAdmission(body) {
  const errors = [];
  if (!isValidUuid(body.patient_id)) errors.push('patient_id is required and must be a valid UUID.');
  if (!isValidUuid(body.admitting_doctor_id)) errors.push('admitting_doctor_id is required and must be a valid UUID.');
  if (!isValidUuid(body.ward_id)) errors.push('ward_id is required and must be a valid UUID.');
  if (!isValidUuid(body.bed_id)) errors.push('bed_id is required and must be a valid UUID.');
  if (!isNonEmptyString(body.admission_reason)) errors.push('admission_reason is required.');
  if (body.appointment_id !== undefined && body.appointment_id !== null
    && !isValidUuid(body.appointment_id)) {
    errors.push('appointment_id must be a valid UUID.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Transfer ─────────────────────────────────────────────────────────────────

function validateTransfer(body) {
  const errors = [];
  if (!isValidUuid(body.to_ward_id)) errors.push('to_ward_id is required and must be a valid UUID.');
  if (!isValidUuid(body.to_bed_id)) errors.push('to_bed_id is required and must be a valid UUID.');
  if (!isNonEmptyString(body.transfer_reason)) errors.push('transfer_reason is required.');
  if (body.requested_by_doctor_id !== undefined && body.requested_by_doctor_id !== null
    && !isValidUuid(body.requested_by_doctor_id)) {
    errors.push('requested_by_doctor_id must be a valid UUID.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Discharge ────────────────────────────────────────────────────────────────

function validateDischarge(body) {
  const errors = [];
  if (!isValidUuid(body.discharged_by_doctor_id)) {
    errors.push('discharged_by_doctor_id is required and must be a valid UUID.');
  }
  if (!isNonEmptyString(body.discharge_summary)) errors.push('discharge_summary is required.');
  if (!DISCHARGE_TYPES.includes(body.discharge_type || 'regular')) {
    errors.push(`discharge_type must be one of: ${DISCHARGE_TYPES.join(', ')}.`);
  }
  if (body.follow_up_date !== undefined && body.follow_up_date !== null
    && !DATE_REGEX.test(body.follow_up_date)) {
    errors.push('follow_up_date must be a valid date (YYYY-MM-DD).');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

module.exports = {
  validateCreateWard, validateUpdateWard,
  validateCreateBed, validateUpdateBedStatus,
  validateCreateAdmission, validateTransfer, validateDischarge,
  WARD_TYPES, BED_TYPES, BED_STATUSES, DISCHARGE_TYPES,
};
