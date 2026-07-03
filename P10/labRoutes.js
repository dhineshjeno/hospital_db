const express = require('express');
const labController = require('../controllers/labController');

const router = express.Router();

// Lab test catalog
router.post('/lab-tests', labController.createLabTest);
router.get('/lab-tests', labController.listLabTests);
router.get('/lab-tests/:id', labController.getLabTestById);
router.put('/lab-tests/:id', labController.updateLabTest);

// Lab orders
router.post('/lab-orders', labController.createLabOrder);
router.get('/lab-orders', labController.listLabOrders);
router.get('/lab-orders/:id', labController.getLabOrderById);
router.post('/lab-orders/:id/cancel', labController.cancelLabOrder);
router.post('/lab-orders/:id/tests', labController.addTestToOrder);
router.patch('/lab-orders/:id/items/:itemId/sample-collected', labController.markSampleCollected);

// Lab results — nested under order + item for clarity
router.post('/lab-orders/:id/items/:itemId/result', labController.enterResult);
router.put('/lab-orders/:id/items/:itemId/result/:resultId', labController.updateResult);
router.post('/lab-results/:resultId/finalize', labController.finalizeResult);

// Patient lab history
router.get('/patients/:patientId/lab-history', labController.getPatientLabHistory);

module.exports = router;
