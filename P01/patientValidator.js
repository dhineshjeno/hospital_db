const { ApiError } = require('../utils/ApiError');

const GENDER_VALUES = ['male', 'female', 'other', 'unknown'];
const BLOOD_GROUP_VALUES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const STATUS_VALUES = ['active', 'inactive', 'deceased'];
const EMAIL_REGEX = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidDate(value) {
  if (!isNonEmptyString(value)) {
    return false;
  }
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}

function validateCreatePatient(body) {
  const errors = [];

  if (!isNonEmptyString(body.medical_record_number)) {
    errors.push('medical_record_number is required.');
  }
  if (!isNonEmptyString(body.first_name)) {
    errors.push('first_name is required.');
  }
  if (!isNonEmptyString(body.last_name)) {
    errors.push('last_name is required.');
  }
  if (!isValidDate(body.date_of_birth)) {
    errors.push('date_of_birth is required and must be a valid date.');
  } else if (new Date(body.date_of_birth) > new Date()) {
    errors.push('date_of_birth cannot be in the future.');
  }
  if (!isNonEmptyString(body.gender) || !GENDER_VALUES.includes(body.gender)) {
    errors.push(`gender is required and must be one of: ${GENDER_VALUES.join(', ')}.`);
  }
  if (body.blood_group !== undefined && body.blood_group !== null
    && !BLOOD_GROUP_VALUES.includes(body.blood_group)) {
    errors.push(`blood_group must be one of: ${BLOOD_GROUP_VALUES.join(', ')}.`);
  }
  if (body.email && !EMAIL_REGEX.test(body.email)) {
    errors.push('email is not a valid email address.');
  }
  if (body.status !== undefined && !STATUS_VALUES.includes(body.status)) {
    errors.push(`status must be one of: ${STATUS_VALUES.join(', ')}.`);
  }

  if (errors.length > 0) {
    throw ApiError.badRequest(errors.join(' '));
  }
}

function validateUpdatePatient(body) {
  const errors = [];

  if (body.first_name !== undefined && !isNonEmptyString(body.first_name)) {
    errors.push('first_name cannot be empty.');
  }
  if (body.last_name !== undefined && !isNonEmptyString(body.last_name)) {
    errors.push('last_name cannot be empty.');
  }
  if (body.date_of_birth !== undefined) {
    if (!isValidDate(body.date_of_birth)) {
      errors.push('date_of_birth must be a valid date.');
    } else if (new Date(body.date_of_birth) > new Date()) {
      errors.push('date_of_birth cannot be in the future.');
    }
  }
  if (body.gender !== undefined && !GENDER_VALUES.includes(body.gender)) {
    errors.push(`gender must be one of: ${GENDER_VALUES.join(', ')}.`);
  }
  if (body.blood_group !== undefined && body.blood_group !== null
    && !BLOOD_GROUP_VALUES.includes(body.blood_group)) {
    errors.push(`blood_group must be one of: ${BLOOD_GROUP_VALUES.join(', ')}.`);
  }
  if (body.email && !EMAIL_REGEX.test(body.email)) {
    errors.push('email is not a valid email address.');
  }
  if (body.status !== undefined && !STATUS_VALUES.includes(body.status)) {
    errors.push(`status must be one of: ${STATUS_VALUES.join(', ')}.`);
  }

  if (errors.length > 0) {
    throw ApiError.badRequest(errors.join(' '));
  }
}

module.exports = {
  validateCreatePatient,
  validateUpdatePatient,
  GENDER_VALUES,
  BLOOD_GROUP_VALUES,
  STATUS_VALUES,
};
