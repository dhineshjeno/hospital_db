const labRepository = require('../repositories/labRepository');
const patientRepository = require('../repositories/patientRepository');
const doctorRepository = require('../repositories/doctorRepository');
const ehrRepository = require('../repositories/ehrRepository');
const {
  validateCreateLabTest, validateUpdateLabTest,
  validateCreateLabOrder, validateEnterResult, detectAbnormalFlag,
} = require('../validators/labValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function assertValidId(id, label) {
  if (!UUID_REGEX.test(id)) throw ApiError.badRequest(`${label} must be a valid UUID.`);
}
function parsePagination(q, defaultSize = 20) {
  return {
    page: Math.max(1, parseInt(q.page, 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(q.pageSize, 10) || defaultSize)),
  };
}

// ─── Lab Test Catalog ─────────────────────────────────────────────────────────

async function createLabTest(req, res, next) {
  try {
    validateCreateLabTest(req.body);
    const test = await labRepository.createLabTest(req.body);
    res.status(201).json({ status: 'ok', data: test });
  } catch (error) {
    if (error.code === '23505') return next(ApiError.conflict('A lab test with this test_code already exists.'));
    if (error.code === '23503') return next(ApiError.badRequest('department_id does not reference an existing department.'));
    return next(error);
  }
}

async function listLabTests(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);
    let isActive;
    if (req.query.isActive === 'true') isActive = true;
    if (req.query.isActive === 'false') isActive = false;

    const { rows, totalCount } = await labRepository.listLabTests({
      search: req.query.search || null,
      departmentId: req.query.departmentId || null,
      isActive,
      page, pageSize,
    });
    res.json({
      status: 'ok', data: rows,
      pagination: { page, pageSize, totalCount, totalPages: Math.ceil(totalCount / pageSize) || 1 },
    });
  } catch (error) { next(error); }
}

async function getLabTestById(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_test_id');
    const test = await labRepository.findLabTestById(req.params.id);
    if (!test) throw ApiError.notFound('Lab test not found.');
    res.json({ status: 'ok', data: test });
  } catch (error) { next(error); }
}

async function updateLabTest(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_test_id');
    validateUpdateLabTest(req.body);
    const existing = await labRepository.findLabTestById(req.params.id);
    if (!existing) throw ApiError.notFound('Lab test not found.');
    const test = await labRepository.updateLabTest(req.params.id, req.body);
    res.json({ status: 'ok', data: test });
  } catch (error) { next(error); }
}

// ─── Lab Orders ───────────────────────────────────────────────────────────────

async function createLabOrder(req, res, next) {
  try {
    validateCreateLabOrder(req.body);

    const patient = await patientRepository.findPatientById(req.body.patient_id);
    if (!patient) throw ApiError.notFound('Patient not found.');

    const doctor = await doctorRepository.findDoctorById(req.body.doctor_id);
    if (!doctor) throw ApiError.notFound('Doctor not found.');

    if (req.body.consultation_id) {
      const consultation = await ehrRepository.findConsultationById(req.body.consultation_id);
      if (!consultation) throw ApiError.notFound('Consultation not found.');
      if (consultation.patient_id !== req.body.patient_id
        || consultation.doctor_id !== req.body.doctor_id) {
        throw ApiError.badRequest(
          'patient_id and doctor_id must match the referenced consultation.',
        );
      }
    }

    // Validate all test IDs exist before creating the order
    for (const testId of req.body.test_ids) {
      const test = await labRepository.findLabTestById(testId);
      if (!test) throw ApiError.notFound(`Lab test ${testId} not found in catalog.`);
      if (!test.is_active) throw ApiError.badRequest(`Lab test '${test.test_name}' is not active.`);
    }

    const order = await labRepository.createLabOrder(req.body, req.body.test_ids);
    res.status(201).json({ status: 'ok', data: order });
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'uq_lab_order_items_order_test') {
      return next(ApiError.conflict('One or more tests are duplicated in this order.'));
    }
    return next(error);
  }
}

async function listLabOrders(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const { rows, totalCount } = await labRepository.listLabOrders({
      patientId: req.query.patientId || null,
      doctorId: req.query.doctorId || null,
      consultationId: req.query.consultationId || null,
      status: req.query.status || null,
      priority: req.query.priority || null,
      page, pageSize,
    });
    res.json({
      status: 'ok', data: rows,
      pagination: { page, pageSize, totalCount, totalPages: Math.ceil(totalCount / pageSize) || 1 },
    });
  } catch (error) { next(error); }
}

async function getLabOrderById(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_order_id');
    const order = await labRepository.findLabOrderById(req.params.id);
    if (!order) throw ApiError.notFound('Lab order not found.');
    res.json({ status: 'ok', data: order });
  } catch (error) { next(error); }
}

async function cancelLabOrder(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_order_id');
    const existing = await labRepository.findLabOrderById(req.params.id);
    if (!existing) throw ApiError.notFound('Lab order not found.');
    if (existing.status === 'completed') {
      throw ApiError.conflict('Cannot cancel a completed lab order.');
    }
    if (existing.status === 'cancelled') {
      throw ApiError.conflict('Lab order is already cancelled.');
    }
    const order = await labRepository.updateLabOrderStatus(req.params.id, 'cancelled');
    res.json({ status: 'ok', message: 'Lab order cancelled.', data: order });
  } catch (error) { next(error); }
}

async function addTestToOrder(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_order_id');
    if (!UUID_REGEX.test(req.body.lab_test_id)) {
      throw ApiError.badRequest('lab_test_id must be a valid UUID.');
    }
    const order = await labRepository.findLabOrderById(req.params.id);
    if (!order) throw ApiError.notFound('Lab order not found.');
    if (!['ordered'].includes(order.status)) {
      throw ApiError.conflict('Tests can only be added to orders with status "ordered".');
    }
    const test = await labRepository.findLabTestById(req.body.lab_test_id);
    if (!test || !test.is_active) throw ApiError.notFound('Active lab test not found.');

    const item = await labRepository.addTestToOrder(req.params.id, req.body.lab_test_id);
    res.status(201).json({ status: 'ok', data: item });
  } catch (error) {
    if (error.code === '23505') return next(ApiError.conflict('This test is already on this order.'));
    return next(error);
  }
}

async function markSampleCollected(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_order_id');
    assertValidId(req.params.itemId, 'lab_order_item_id');
    const item = await labRepository.markSampleCollected(req.params.itemId, req.params.id);
    if (!item) throw ApiError.notFound('Lab order item not found.');

    // Auto-advance order status to sample_collected if all items collected
    await labRepository.updateLabOrderStatus(req.params.id, 'sample_collected');
    res.json({ status: 'ok', data: item });
  } catch (error) { next(error); }
}

// ─── Lab Results ──────────────────────────────────────────────────────────────

async function enterResult(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_order_id');
    assertValidId(req.params.itemId, 'lab_order_item_id');
    validateEnterResult(req.body);

    const order = await labRepository.findLabOrderById(req.params.id);
    if (!order) throw ApiError.notFound('Lab order not found.');
    if (order.status === 'cancelled') throw ApiError.conflict('Cannot enter results for a cancelled order.');

    const item = order.items.find((i) => i.lab_order_item_id === req.params.itemId);
    if (!item) throw ApiError.notFound('Lab order item not found on this order.');
    if (item.result) throw ApiError.conflict('A result already exists for this test. Use PUT to update it.');

    // Auto-detect abnormal flag if not provided
    let { abnormal_flag } = req.body;
    if (!abnormal_flag && req.body.result_value) {
      const refRange = req.body.reference_range || item.default_reference_range;
      abnormal_flag = detectAbnormalFlag(req.body.result_value, refRange);
    }

    const result = await labRepository.enterLabResult(req.params.itemId, {
      ...req.body,
      abnormal_flag: abnormal_flag || 'normal',
    });
    res.status(201).json({ status: 'ok', data: result });
  } catch (error) {
    if (error.code === '23505') return next(ApiError.conflict('A result already exists for this item.'));
    return next(error);
  }
}

async function updateResult(req, res, next) {
  try {
    assertValidId(req.params.id, 'lab_order_id');
    assertValidId(req.params.itemId, 'lab_order_item_id');
    assertValidId(req.params.resultId, 'lab_result_id');
    validateEnterResult(req.body);

    // Auto-detect abnormal flag if result_value changed and flag not explicitly set
    let updateData = { ...req.body };
    if (req.body.result_value && !req.body.abnormal_flag) {
      const order = await labRepository.findLabOrderById(req.params.id);
      const item = order && order.items.find((i) => i.lab_order_item_id === req.params.itemId);
      const refRange = req.body.reference_range || (item && item.default_reference_range);
      updateData.abnormal_flag = detectAbnormalFlag(req.body.result_value, refRange);
    }

    const result = await labRepository.updateLabResult(req.params.resultId, updateData);
    if (!result) throw ApiError.notFound('Lab result not found.');
    res.json({ status: 'ok', data: result });
  } catch (error) { next(error); }
}

async function finalizeResult(req, res, next) {
  try {
    assertValidId(req.params.resultId, 'lab_result_id');
    const doctorId = req.body.verified_by_doctor_id || null;
    if (doctorId) assertValidId(doctorId, 'verified_by_doctor_id');

    const result = await labRepository.finalizeResult(req.params.resultId, doctorId);
    if (!result) throw ApiError.notFound('Lab result not found.');
    res.json({ status: 'ok', data: result });
  } catch (error) { next(error); }
}

async function getPatientLabHistory(req, res, next) {
  try {
    assertValidId(req.params.patientId, 'patient_id');
    const patient = await patientRepository.findPatientById(req.params.patientId);
    if (!patient) throw ApiError.notFound('Patient not found.');

    const { page, pageSize } = parsePagination(req.query, 10);
    const { rows, totalCount } = await labRepository.getPatientLabHistory(
      req.params.patientId, page, pageSize,
    );
    res.json({
      status: 'ok', data: rows,
      pagination: { page, pageSize, totalCount, totalPages: Math.ceil(totalCount / pageSize) || 1 },
    });
  } catch (error) { next(error); }
}

module.exports = {
  createLabTest, listLabTests, getLabTestById, updateLabTest,
  createLabOrder, listLabOrders, getLabOrderById, cancelLabOrder,
  addTestToOrder, markSampleCollected,
  enterResult, updateResult, finalizeResult,
  getPatientLabHistory,
};
