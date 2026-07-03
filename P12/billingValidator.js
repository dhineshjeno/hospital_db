const { ApiError } = require('../utils/ApiError');

const INVOICE_STATUSES = ['draft', 'issued', 'partially_paid', 'paid', 'void', 'refunded'];
const ITEM_TYPES = ['consultation', 'lab', 'pharmacy', 'bed', 'procedure', 'admission', 'other'];
const PAYMENT_METHODS = ['cash', 'card', 'upi', 'bank_transfer', 'insurance', 'wallet', 'other'];
const PAYMENT_STATUSES = ['completed', 'pending', 'failed', 'refunded'];

const ALLOWED_STATUS_TRANSITIONS = {
  draft: ['issued', 'void'],
  issued: ['partially_paid', 'paid', 'void'],
  partially_paid: ['paid', 'void', 'refunded'],
  paid: ['refunded'],
  void: [],
  refunded: [],
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidUuid(v) { return typeof v === 'string' && UUID_REGEX.test(v); }
function isNonEmptyString(v) { return typeof v === 'string' && v.trim().length > 0; }
function isNonNegative(v) { return Number(v) >= 0 && !Number.isNaN(Number(v)); }
function isPositive(v) { return Number(v) > 0 && !Number.isNaN(Number(v)); }

function validateCreateInvoice(body) {
  const errors = [];
  if (!isValidUuid(body.patient_id)) errors.push('patient_id is required and must be a valid UUID.');
  if (body.appointment_id !== undefined && body.appointment_id !== null
    && !isValidUuid(body.appointment_id)) {
    errors.push('appointment_id must be a valid UUID.');
  }
  if (body.due_date !== undefined && body.due_date !== null
    && !DATE_REGEX.test(body.due_date)) {
    errors.push('due_date must be a valid date (YYYY-MM-DD).');
  }
  if (body.discount_amount !== undefined && !isNonNegative(body.discount_amount)) {
    errors.push('discount_amount must be a non-negative number.');
  }
  if (body.tax_amount !== undefined && !isNonNegative(body.tax_amount)) {
    errors.push('tax_amount must be a non-negative number.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateAddItem(body) {
  const errors = [];
  if (!ITEM_TYPES.includes(body.item_type)) {
    errors.push(`item_type must be one of: ${ITEM_TYPES.join(', ')}.`);
  }
  if (!isNonEmptyString(body.description)) errors.push('description is required.');
  if (!isPositive(body.unit_price)) errors.push('unit_price must be a positive number.');
  if (body.quantity !== undefined && !isPositive(body.quantity)) {
    errors.push('quantity must be a positive number.');
  }
  if (body.discount_amount !== undefined && !isNonNegative(body.discount_amount)) {
    errors.push('discount_amount must be a non-negative number.');
  }
  if (body.tax_amount !== undefined && !isNonNegative(body.tax_amount)) {
    errors.push('tax_amount must be a non-negative number.');
  }
  if (body.reference_id !== undefined && body.reference_id !== null
    && !isValidUuid(body.reference_id)) {
    errors.push('reference_id must be a valid UUID.');
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateRecordPayment(body) {
  const errors = [];
  if (!isPositive(body.amount)) errors.push('amount must be a positive number.');
  if (!PAYMENT_METHODS.includes(body.payment_method)) {
    errors.push(`payment_method must be one of: ${PAYMENT_METHODS.join(', ')}.`);
  }
  if (errors.length) throw ApiError.badRequest(errors.join(' '));
}

function validateStatusTransition(currentStatus, nextStatus) {
  if (!INVOICE_STATUSES.includes(nextStatus)) {
    throw ApiError.badRequest(`status must be one of: ${INVOICE_STATUSES.join(', ')}.`);
  }
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw ApiError.conflict(
      `Cannot transition invoice from '${currentStatus}' to '${nextStatus}'. `
      + `Allowed: ${allowed.length ? allowed.join(', ') : 'none (terminal state)'}.`,
    );
  }
}

module.exports = {
  validateCreateInvoice, validateAddItem, validateRecordPayment,
  validateStatusTransition, ALLOWED_STATUS_TRANSITIONS,
  INVOICE_STATUSES, ITEM_TYPES, PAYMENT_METHODS, PAYMENT_STATUSES,
};
