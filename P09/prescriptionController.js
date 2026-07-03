const prescriptionRepository = require('../repositories/prescriptionRepository');
const ehrRepository = require('../repositories/ehrRepository');
const {
  validateCreatePrescription,
  validateAddItem,
  validateStatusUpdate,
} = require('../validators/prescriptionValidator');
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

// ─── Create prescription ──────────────────────────────────────────────────────

async function createPrescription(req, res, next) {
  try {
    validateCreatePrescription(req.body);

    // Verify the consultation exists and get patient_id/doctor_id from it
    const consultation = await ehrRepository.findConsultationById(req.body.consultation_id);
    if (!consultation) throw ApiError.notFound('Consultation not found.');
    if (consultation.status === 'cancelled') {
      throw ApiError.conflict('Cannot create a prescription for a cancelled consultation.');
    }

    const prescription = await prescriptionRepository.createPrescription(
      consultation.consultation_id,
      consultation.patient_id,
      consultation.doctor_id,
      req.body,
      req.body.items,
    );

    res.status(201).json({ status: 'ok', data: prescription });
  } catch (error) {
    if (error.code === '23505') {
      return next(ApiError.conflict('Prescription number collision — please retry.'));
    }
    if (error.code === '23503') {
      return next(ApiError.badRequest(
        'consultation_id does not reference a valid consultation, '
        + 'or patient_id/doctor_id mismatch.',
      ));
    }
    if (error.code === '23514') {
      return next(ApiError.badRequest(
        'One or more items have invalid values: duration_days must be > 0, quantity must be > 0.',
      ));
    }
    return next(error);
  }
}

// ─── List prescriptions ───────────────────────────────────────────────────────

async function listPrescriptions(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);

    const { rows, totalCount } = await prescriptionRepository.listPrescriptions({
      patientId: req.query.patientId || null,
      doctorId: req.query.doctorId || null,
      consultationId: req.query.consultationId || null,
      status: req.query.status || null,
      page,
      pageSize,
    });

    res.json({
      status: 'ok',
      data: rows,
      pagination: {
        page, pageSize, totalCount,
        totalPages: Math.ceil(totalCount / pageSize) || 1,
      },
    });
  } catch (error) {
    next(error);
  }
}

// ─── Get one prescription ─────────────────────────────────────────────────────

async function getPrescriptionById(req, res, next) {
  try {
    assertValidId(req.params.id, 'prescription_id');

    const prescription = await prescriptionRepository.findPrescriptionById(req.params.id);
    if (!prescription) throw ApiError.notFound('Prescription not found.');

    res.json({ status: 'ok', data: prescription });
  } catch (error) {
    next(error);
  }
}

// ─── Update status ────────────────────────────────────────────────────────────

async function updateStatus(req, res, next) {
  try {
    assertValidId(req.params.id, 'prescription_id');

    const existing = await prescriptionRepository.findPrescriptionById(req.params.id);
    if (!existing) throw ApiError.notFound('Prescription not found.');

    validateStatusUpdate(req.body, existing.status);

    const prescription = await prescriptionRepository.updatePrescriptionStatus(
      req.params.id,
      req.body.status,
      req.body.notes,
    );

    res.json({ status: 'ok', data: prescription });
  } catch (error) {
    next(error);
  }
}

// ─── Add item to existing prescription ───────────────────────────────────────

async function addItem(req, res, next) {
  try {
    assertValidId(req.params.id, 'prescription_id');
    validateAddItem(req.body);

    const existing = await prescriptionRepository.findPrescriptionById(req.params.id);
    if (!existing) throw ApiError.notFound('Prescription not found.');
    if (['dispensed', 'cancelled', 'expired'].includes(existing.status)) {
      throw ApiError.conflict(
        `Cannot add items to a prescription with status '${existing.status}'.`,
      );
    }

    const item = await prescriptionRepository.addPrescriptionItem(req.params.id, req.body);
    res.status(201).json({ status: 'ok', data: item });
  } catch (error) {
    if (error.code === '23514') {
      return next(ApiError.badRequest('duration_days must be > 0 and quantity must be > 0.'));
    }
    return next(error);
  }
}

// ─── Remove item from prescription ───────────────────────────────────────────

async function removeItem(req, res, next) {
  try {
    assertValidId(req.params.id, 'prescription_id');
    assertValidId(req.params.itemId, 'prescription_item_id');

    const existing = await prescriptionRepository.findPrescriptionById(req.params.id);
    if (!existing) throw ApiError.notFound('Prescription not found.');
    if (['dispensed', 'cancelled', 'expired'].includes(existing.status)) {
      throw ApiError.conflict(
        `Cannot remove items from a prescription with status '${existing.status}'.`,
      );
    }
    if (existing.items.length <= 1) {
      throw ApiError.conflict(
        'Cannot remove the last item from a prescription. Cancel the prescription instead.',
      );
    }

    const removed = await prescriptionRepository.removePrescriptionItem(
      req.params.itemId, req.params.id,
    );
    if (!removed) throw ApiError.notFound('Item not found on this prescription.');

    res.json({ status: 'ok', message: 'Item removed.', data: removed });
  } catch (error) {
    next(error);
  }
}

// ─── Check validity ───────────────────────────────────────────────────────────

async function checkValidity(req, res, next) {
  try {
    assertValidId(req.params.id, 'prescription_id');

    const validity = await prescriptionRepository.checkPrescriptionValidity(req.params.id);
    if (!validity) throw ApiError.notFound('Prescription not found.');

    // Auto-mark expired if status is still active but logically expired
    if (validity.is_expired && validity.status === 'active') {
      await prescriptionRepository.updatePrescriptionStatus(req.params.id, 'expired');
      validity.status = 'expired';
    }

    res.json({ status: 'ok', data: validity });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createPrescription,
  listPrescriptions,
  getPrescriptionById,
  updateStatus,
  addItem,
  removeItem,
  checkValidity,
};
