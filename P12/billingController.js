const billingRepository = require('../repositories/billingRepository');
const patientRepository = require('../repositories/patientRepository');
const {
  validateCreateInvoice, validateAddItem, validateRecordPayment,
  validateStatusTransition,
} = require('../validators/billingValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function assertValidId(id, label) {
  if (!UUID_REGEX.test(id)) throw ApiError.badRequest(`${label} must be a valid UUID.`);
}
function parsePagination(q, defaultSize = 20) {
  return {
    page: Math.max(1, parseInt(q.page, 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(q.pageSize, 10) || defaultSize)),
  };
}

// ─── Invoices ─────────────────────────────────────────────────────────────────

async function createInvoice(req, res, next) {
  try {
    validateCreateInvoice(req.body);
    const patient = await patientRepository.findPatientById(req.body.patient_id);
    if (!patient) throw ApiError.notFound('Patient not found.');
    const invoice = await billingRepository.createInvoice(req.body);
    res.status(201).json({ status: 'ok', data: invoice });
  } catch (error) {
    if (error.code === '23503') return next(ApiError.badRequest('appointment_id does not belong to this patient.'));
    return next(error);
  }
}

async function listInvoices(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const { rows, totalCount } = await billingRepository.listInvoices({
      patientId: req.query.patientId || null,
      status: req.query.status || null,
      dateFrom: req.query.dateFrom || null,
      dateTo: req.query.dateTo || null,
      page, pageSize,
    });
    res.json({
      status: 'ok', data: rows,
      pagination: { page, pageSize, totalCount, totalPages: Math.ceil(totalCount / pageSize) || 1 },
    });
  } catch (error) { next(error); }
}

async function getInvoiceById(req, res, next) {
  try {
    assertValidId(req.params.id, 'invoice_id');
    const invoice = await billingRepository.findInvoiceById(req.params.id);
    if (!invoice) throw ApiError.notFound('Invoice not found.');
    res.json({ status: 'ok', data: invoice });
  } catch (error) { next(error); }
}

async function updateInvoiceStatus(req, res, next) {
  try {
    assertValidId(req.params.id, 'invoice_id');
    const existing = await billingRepository.findInvoiceById(req.params.id);
    if (!existing) throw ApiError.notFound('Invoice not found.');
    validateStatusTransition(existing.status, req.body.status);
    const invoice = await billingRepository.updateInvoiceStatus(req.params.id, req.body.status);
    res.json({ status: 'ok', data: invoice });
  } catch (error) { next(error); }
}

// ─── Invoice items ────────────────────────────────────────────────────────────

async function addItem(req, res, next) {
  try {
    assertValidId(req.params.id, 'invoice_id');
    validateAddItem(req.body);
    const existing = await billingRepository.findInvoiceById(req.params.id);
    if (!existing) throw ApiError.notFound('Invoice not found.');
    if (['paid', 'void', 'refunded'].includes(existing.status)) {
      throw ApiError.conflict(`Cannot add items to a '${existing.status}' invoice.`);
    }
    const item = await billingRepository.addInvoiceItem(req.params.id, req.body);
    res.status(201).json({ status: 'ok', data: item });
  } catch (error) {
    if (error.code === '23514') return next(ApiError.badRequest('Item amounts are invalid (check quantity/unit_price/discount).'));
    return next(error);
  }
}

async function removeItem(req, res, next) {
  try {
    assertValidId(req.params.id, 'invoice_id');
    assertValidId(req.params.itemId, 'invoice_item_id');
    const existing = await billingRepository.findInvoiceById(req.params.id);
    if (!existing) throw ApiError.notFound('Invoice not found.');
    if (['paid', 'void', 'refunded', 'issued'].includes(existing.status)) {
      throw ApiError.conflict(`Cannot remove items from a '${existing.status}' invoice.`);
    }
    const deleted = await billingRepository.removeInvoiceItem(req.params.itemId, req.params.id);
    if (!deleted) throw ApiError.notFound('Item not found on this invoice.');
    res.json({ status: 'ok', message: 'Item removed.', data: deleted });
  } catch (error) { next(error); }
}

// ─── Payments ─────────────────────────────────────────────────────────────────

async function recordPayment(req, res, next) {
  try {
    assertValidId(req.params.id, 'invoice_id');
    validateRecordPayment(req.body);
    const result = await billingRepository.recordPayment(req.params.id, req.body);
    res.status(201).json({ status: 'ok', data: result });
  } catch (error) {
    if (error.code === 'INV_NOT_FOUND') return next(ApiError.notFound('Invoice not found.'));
    if (error.code === 'INV_TERMINAL') return next(ApiError.conflict(error.message));
    if (error.code === 'OVERPAYMENT') return next(ApiError.conflict(error.message));
    if (error.code === '23505') return next(ApiError.conflict('A payment with this transaction_reference already exists.'));
    return next(error);
  }
}

// ─── Financial summary ────────────────────────────────────────────────────────

async function getFinancialSummary(req, res, next) {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const dateFrom = (DATE_REGEX.test(req.query.dateFrom) ? req.query.dateFrom : today.slice(0, 8) + '01');
    const dateTo = (DATE_REGEX.test(req.query.dateTo) ? req.query.dateTo : today);
    const summary = await billingRepository.getFinancialSummary(dateFrom, dateTo);
    res.json({ status: 'ok', data: { date_from: dateFrom, date_to: dateTo, ...summary } });
  } catch (error) { next(error); }
}

module.exports = {
  createInvoice, listInvoices, getInvoiceById, updateInvoiceStatus,
  addItem, removeItem,
  recordPayment,
  getFinancialSummary,
};
