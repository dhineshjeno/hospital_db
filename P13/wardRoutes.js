const express = require('express');
const wardController = require('../controllers/wardController');

const router = express.Router();

// Occupancy report FIRST — before /:id to prevent param conflict
router.get('/wards/reports/occupancy', wardController.getOccupancyReport);

// Wards
router.post('/wards', wardController.createWard);
router.get('/wards', wardController.listWards);
router.get('/wards/:id', wardController.getWardById);
router.put('/wards/:id', wardController.updateWard);

// Beds
router.post('/wards/:wardId/beds', wardController.createBed);
router.get('/wards/:wardId/beds', wardController.listBeds);
router.patch('/wards/:wardId/beds/:bedId/status', wardController.updateBedStatus);

// Admissions (P3-15)
router.post('/admissions', wardController.createAdmission);
router.get('/admissions', wardController.listAdmissions);
router.get('/admissions/:id', wardController.getAdmissionById);
router.post('/admissions/:id/transfer', wardController.transferPatient);
router.post('/admissions/:id/discharge', wardController.dischargePatient);

module.exports = router;
