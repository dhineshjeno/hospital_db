const { ApiError } = require('../utils/ApiError');

const LAB_ORDER_PRIORITIES = ['routine', 'urgent', 'stat'];
const LAB_ORDER_STATUSES = ['ordered', 'sample_collected', 'processing', 'completed', 'cancelled'];
const LAB_ORDER_ITEM_STATUSES = ['ordered', 'sample_collected', 'processing', 'completed', 'cancelled'];
const RESULT_STATUSES = ['preliminary', 'final', 'corrected', 'cancelled'];
const ABNORMAL_FLAGS = ['normal', 'low', 'high', 'critical', 'abnormal'];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(v) { return typeof v === 'string' && UUID_REGEX.test(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isPositiveNumber(v) { return v !== undefined && v !== null && Number(v) >= 0 && !Number.isNaN(Number(v)); }

// ─── Lab Test Catalog ─────────────────────────────────────────────────────────

function validateCreateLabTest(body) {
  const errors = [];
  if (!isNonEmptyString(body.test_code)) errors.push('test_code is required.');
  if (!isNonEmptyString(body.test_name)) errors.push('test_name is required.');
  if (!isNonEmptyString(body.specimen_type)) errors.push('specimen_type is required.');
  if (body.price !== undefined && !isPositiveNumber(body.price)) {
    errors.push('price must be a non-negative number.');
  }
  if (body.turnaround_time_hours !== undefined && body.turnaround_time_hours !== null) {
    const t = Number(body.turnaround_time_hours);
    if (Number.isNaN(t) || t <= 0 || !Number.isInteger(t)) {
      errors.push('turnaround_time_hours must be a positive integer.');
    }
  }
  if (body.department_id !== undefined && body.department_id !== null
    && !isValidUuid(body.department_id)) {
    errors.push('department_id must be a valid UUID.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateUpdateLabTest(body) {
  const errors = [];
  if (body.test_name !== undefined && !isNonEmptyString(body.test_name)) {
    errors.push('test_name cannot be empty.');
  }
  if (body.price !== undefined && !isPositiveNumber(body.price)) {
    errors.push('price must be a non-negative number.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Lab Orders ───────────────────────────────────────────────────────────────

function validateCreateLabOrder(body) {
  const errors = [];
  if (!isValidUuid(body.patient_id)) errors.push('patient_id is required and must be a valid UUID.');
  if (!isValidUuid(body.doctor_id)) errors.push('doctor_id is required and must be a valid UUID.');
  if (body.consultation_id !== undefined && body.consultation_id !== null
    && !isValidUuid(body.consultation_id)) {
    errors.push('consultation_id must be a valid UUID.');
  }
  if (body.priority !== undefined && !LAB_ORDER_PRIORITIES.includes(body.priority)) {
    errors.push(`priority must be one of: ${LAB_ORDER_PRIORITIES.join(', ')}.`);
  }
  if (!Array.isArray(body.test_ids) || body.test_ids.length === 0) {
    errors.push('test_ids is required and must be a non-empty array of lab_test_id UUIDs.');
  } else {
    body.test_ids.forEach((id, i) => {
      if (!isValidUuid(id)) errors.push(`test_ids[${i}] must be a valid UUID.`);
    });
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Lab Results ──────────────────────────────────────────────────────────────

function validateEnterResult(body) {
  const errors = [];
  if (body.result_value !== undefined && !isNonEmptyString(body.result_value)) {
    errors.push('result_value cannot be empty when provided.');
  }
  if (body.abnormal_flag !== undefined && !ABNORMAL_FLAGS.includes(body.abnormal_flag)) {
    errors.push(`abnormal_flag must be one of: ${ABNORMAL_FLAGS.join(', ')}.`);
  }
  if (body.result_status !== undefined && !RESULT_STATUSES.includes(body.result_status)) {
    errors.push(`result_status must be one of: ${RESULT_STATUSES.join(', ')}.`);
  }
  if (body.verified_by_doctor_id !== undefined && body.verified_by_doctor_id !== null
    && !isValidUuid(body.verified_by_doctor_id)) {
    errors.push('verified_by_doctor_id must be a valid UUID.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

// ─── Abnormal flag auto-detection ────────────────────────────────────────────
// Parses reference ranges like "13.0-17.0" or "< 5.0" or "> 50" to auto-flag.
// Returns 'normal' if it can't parse, leaving it to the caller to override.

function detectAbnormalFlag(resultValue, referenceRange) {
  if (!resultValue || !referenceRange) return 'normal';

  const value = parseFloat(resultValue);
  if (Number.isNaN(value)) return 'normal'; // non-numeric result, can't auto-flag

  // Range like "13.0-17.0"
  const rangeMatch = referenceRange.match(/^([\d.]+)\s*[-–]\s*([\d.]+)$/);
  if (rangeMatch) {
    const low = parseFloat(rangeMatch[1]);
    const high = parseFloat(rangeMatch[2]);
    if (value < low) return 'low';
    if (value > high) return 'high';
    return 'normal';
  }

  // Range like "< 5.0" or "<5"
  const ltMatch = referenceRange.match(/^<\s*([\d.]+)$/);
  if (ltMatch && value >= parseFloat(ltMatch[1])) return 'high';

  // Range like "> 50" or ">=50"
  const gtMatch = referenceRange.match(/^>=?\s*([\d.]+)$/);
  if (gtMatch && value < parseFloat(gtMatch[1])) return 'low';

  return 'normal';
}

module.exports = {
  validateCreateLabTest,
  validateUpdateLabTest,
  validateCreateLabOrder,
  validateEnterResult,
  detectAbnormalFlag,
  LAB_ORDER_PRIORITIES,
  LAB_ORDER_STATUSES,
  LAB_ORDER_ITEM_STATUSES,
  RESULT_STATUSES,
};
