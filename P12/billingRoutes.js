const express = require('express');
const billingController = require('../controllers/billingController');

const router = express.Router();

// Invoices
router.post('/invoices', billingController.createInvoice);
router.get('/invoices', billingController.listInvoices);
router.get('/invoices/:id', billingController.getInvoiceById);
router.patch('/invoices/:id/status', billingController.updateInvoiceStatus);

// Invoice items
router.post('/invoices/:id/items', billingController.addItem);
router.delete('/invoices/:id/items/:itemId', billingController.removeItem);

// Payments
router.post('/invoices/:id/payments', billingController.recordPayment);

// Financial summary
router.get('/billing/summary', billingController.getFinancialSummary);

module.exports = router;
