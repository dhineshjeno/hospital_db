const { ApiError } = require('../utils/ApiError');

const CONSULTATION_STATUS = ['in_progress', 'completed', 'cancelled'];
const DIAGNOSIS_TYPES = ['primary', 'secondary', 'provisional', 'final'];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidUuid(v) { return typeof v === 'string' && UUID_REGEX.test(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isValidDate(v) { return typeof v === 'string' && DATE_REGEX.test(v) && !Number.isNaN(new Date(v).getTime()); }

// ─── Consultation ───────────────────────────────────────────────────────────

function validateCreateConsultation(body) {
  const errors = [];
  if (!isValidUuid(body.appointment_id)) errors.push('appointment_id is required and must be a valid UUID.');
  if (!isNonEmptyString(body.chief_complaint)) errors.push('chief_complaint is required.');
  if (body.follow_up_date !== undefined && body.follow_up_date !== null && !isValidDate(body.follow_up_date)) {
    errors.push('follow_up_date must be a valid date (YYYY-MM-DD).');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateUpdateConsultation(body) {
  const errors = [];
  if (body.chief_complaint !== undefined && !isNonEmptyString(body.chief_complaint)) {
    errors.push('chief_complaint cannot be empty.');
  }
  if (body.status !== undefined && !CONSULTATION_STATUS.includes(body.status)) {
    errors.push(`status must be one of: ${CONSULTATION_STATUS.join(', ')}.`);
  }
  if (body.follow_up_date !== undefined && body.follow_up_date !== null && !isValidDate(body.follow_up_date)) {
    errors.push('follow_up_date must be a valid date (YYYY-MM-DD).');
  }
  if (body.consultation_ended_at !== undefined && body.consultation_ended_at !== null) {
    if (Number.isNaN(new Date(body.consultation_ended_at).getTime())) {
      errors.push('consultation_ended_at must be a valid ISO timestamp.');
    }
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Vitals ─────────────────────────────────────────────────────────────────

function validateCreateVitals(body) {
  const errors = [];

  const checks = [
    [body.temperature_celsius, 30, 45, 'temperature_celsius'],
    [body.systolic_bp, 40, 300, 'systolic_bp'],
    [body.diastolic_bp, 20, 200, 'diastolic_bp'],
    [body.pulse_rate, 20, 250, 'pulse_rate'],
    [body.respiratory_rate, 5, 80, 'respiratory_rate'],
    [body.oxygen_saturation, 0, 100, 'oxygen_saturation'],
    [body.height_cm, 20, 250, 'height_cm'],
    [body.weight_kg, 0.5, 500, 'weight_kg'],
  ];

  checks.forEach(([value, min, max, field]) => {
    if (value !== undefined && value !== null) {
      const n = Number(value);
      if (Number.isNaN(n) || n < min || n > max) {
        errors.push(`${field} must be between ${min} and ${max}.`);
      }
    }
  });

  if (
    body.systolic_bp !== undefined && body.diastolic_bp !== undefined
    && body.systolic_bp !== null && body.diastolic_bp !== null
    && Number(body.systolic_bp) <= Number(body.diastolic_bp)
  ) {
    errors.push('systolic_bp must be greater than diastolic_bp.');
  }

  const hasAtLeastOneReading = checks.some(([v]) => v !== undefined && v !== null);
  if (!hasAtLeastOneReading) {
    errors.push('At least one vital sign reading is required.');
  }

  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Diagnosis ──────────────────────────────────────────────────────────────

function validateCreateDiagnosis(body) {
  const errors = [];
  if (!isNonEmptyString(body.diagnosis_description)) {
    errors.push('diagnosis_description is required.');
  }
  if (body.diagnosis_type !== undefined && !DIAGNOSIS_TYPES.includes(body.diagnosis_type)) {
    errors.push(`diagnosis_type must be one of: ${DIAGNOSIS_TYPES.join(', ')}.`);
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

module.exports = {
  validateCreateConsultation,
  validateUpdateConsultation,
  validateCreateVitals,
  validateCreateDiagnosis,
  CONSULTATION_STATUS,
  DIAGNOSIS_TYPES,
};
