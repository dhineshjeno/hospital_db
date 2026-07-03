const express = require('express');
const prescriptionController = require('../controllers/prescriptionController');

const router = express.Router();

router.post('/prescriptions', prescriptionController.createPrescription);
router.get('/prescriptions', prescriptionController.listPrescriptions);
router.get('/prescriptions/:id', prescriptionController.getPrescriptionById);
router.patch('/prescriptions/:id/status', prescriptionController.updateStatus);
router.get('/prescriptions/:id/validity', prescriptionController.checkValidity);
router.post('/prescriptions/:id/items', prescriptionController.addItem);
router.delete('/prescriptions/:id/items/:itemId', prescriptionController.removeItem);

module.exports = router;
