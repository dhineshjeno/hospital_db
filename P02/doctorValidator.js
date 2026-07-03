const { ApiError } = require('../utils/ApiError');

const STATUS_VALUES = ['active', 'inactive', 'on_leave', 'retired'];
const EMAIL_REGEX = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

function validateCreateDoctor(body) {
  const errors = [];

  if (!isNonEmptyString(body.employee_code)) {
    errors.push('employee_code is required.');
  }
  if (!isNonEmptyString(body.registration_number)) {
    errors.push('registration_number is required.');
  }
  if (!isNonEmptyString(body.first_name)) {
    errors.push('first_name is required.');
  }
  if (!isNonEmptyString(body.last_name)) {
    errors.push('last_name is required.');
  }
  if (!isNonEmptyString(body.specialization)) {
    errors.push('specialization is required.');
  }
  if (body.department_id !== undefined && body.department_id !== null
    && !isValidUuid(body.department_id)) {
    errors.push('department_id must be a valid UUID.');
  }
  if (body.email && !EMAIL_REGEX.test(body.email)) {
    errors.push('email is not a valid email address.');
  }
  if (body.consultation_fee !== undefined) {
    const fee = Number(body.consultation_fee);
    if (Number.isNaN(fee) || fee < 0) {
      errors.push('consultation_fee must be a non-negative number.');
    }
  }
  if (body.status !== undefined && !STATUS_VALUES.includes(body.status)) {
    errors.push(`status must be one of: ${STATUS_VALUES.join(', ')}.`);
  }

  if (errors.length > 0) {
    throw ApiError.badRequest(errors.join(' '));
  }
}

function validateUpdateDoctor(body) {
  const errors = [];

  if (body.first_name !== undefined && !isNonEmptyString(body.first_name)) {
    errors.push('first_name cannot be empty.');
  }
  if (body.last_name !== undefined && !isNonEmptyString(body.last_name)) {
    errors.push('last_name cannot be empty.');
  }
  if (body.specialization !== undefined && !isNonEmptyString(body.specialization)) {
    errors.push('specialization cannot be empty.');
  }
  if (body.department_id !== undefined && body.department_id !== null
    && !isValidUuid(body.department_id)) {
    errors.push('department_id must be a valid UUID.');
  }
  if (body.email && !EMAIL_REGEX.test(body.email)) {
    errors.push('email is not a valid email address.');
  }
  if (body.consultation_fee !== undefined) {
    const fee = Number(body.consultation_fee);
    if (Number.isNaN(fee) || fee < 0) {
      errors.push('consultation_fee must be a non-negative number.');
    }
  }
  if (body.status !== undefined && !STATUS_VALUES.includes(body.status)) {
    errors.push(`status must be one of: ${STATUS_VALUES.join(', ')}.`);
  }

  if (errors.length > 0) {
    throw ApiError.badRequest(errors.join(' '));
  }
}

module.exports = {
  validateCreateDoctor,
  validateUpdateDoctor,
  STATUS_VALUES,
};
