const { ApiError } = require('../utils/ApiError');

const PRESCRIPTION_STATUSES = ['active', 'dispensed', 'partially_dispensed', 'cancelled', 'expired'];
const ALLOWED_TRANSITIONS = {
  active: ['dispensed', 'partially_dispensed', 'cancelled', 'expired'],
  partially_dispensed: ['dispensed', 'cancelled', 'expired'],
  dispensed: [],
  cancelled: [],
  expired: [],
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(v) { return typeof v === 'string' && UUID_REGEX.test(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isPositiveNumber(v) { return v !== undefined && v !== null && Number(v) > 0 && !Number.isNaN(Number(v)); }

function validateItem(item, index) {
  const errors = [];
  const prefix = `items[${index}]`;

  if (!isNonEmptyString(item.medicine_name)) errors.push(`${prefix}.medicine_name is required.`);
  if (!isNonEmptyString(item.dosage)) errors.push(`${prefix}.dosage is required.`);
  if (!isNonEmptyString(item.frequency)) errors.push(`${prefix}.frequency is required.`);
  if (!isPositiveNumber(item.duration_days) || !Number.isInteger(Number(item.duration_days))) {
    errors.push(`${prefix}.duration_days must be a positive integer.`);
  }
  if (!isPositiveNumber(item.quantity)) {
    errors.push(`${prefix}.quantity must be a positive number.`);
  }
  return errors;
}

function validateCreatePrescription(body) {
  const errors = [];

  if (!isValidUuid(body.consultation_id)) {
    errors.push('consultation_id is required and must be a valid UUID.');
  }
  if (!Array.isArray(body.items) || body.items.length === 0) {
    errors.push('items is required and must be a non-empty array of medicines.');
  } else {
    body.items.forEach((item, i) => errors.push(...validateItem(item, i)));
  }

  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateAddItem(body) {
  const errors = validateItem(body, 0);
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateStatusUpdate(body, currentStatus) {
  if (!body.status || !PRESCRIPTION_STATUSES.includes(body.status)) {
    throw ApiError.badRequest(
      `status must be one of: ${PRESCRIPTION_STATUSES.join(', ')}.`,
    );
  }
  const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(body.status)) {
    throw ApiError.conflict(
      `Cannot transition prescription from '${currentStatus}' to '${body.status}'. `
      + `Allowed: ${allowed.length ? allowed.join(', ') : 'none (terminal state)'}.`,
    );
  }
}

module.exports = {
  validateCreatePrescription,
  validateAddItem,
  validateStatusUpdate,
  PRESCRIPTION_STATUSES,
  ALLOWED_TRANSITIONS,
};
