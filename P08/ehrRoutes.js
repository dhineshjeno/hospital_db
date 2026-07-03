const express = require('express');
const ehrController = require('../controllers/ehrController');

const router = express.Router();

// Consultations
router.post('/consultations', ehrController.createConsultation);
router.get('/consultations', ehrController.listConsultations);
router.get('/consultations/:id', ehrController.getConsultationById);
router.put('/consultations/:id', ehrController.updateConsultation);

// Vitals
router.post('/consultations/:consultationId/vitals', ehrController.createVitals);
router.get('/consultations/:consultationId/vitals', ehrController.listVitals);
router.get('/patients/:patientId/vitals-history', ehrController.getPatientVitalsHistory);

// Diagnoses
router.post('/consultations/:consultationId/diagnoses', ehrController.createDiagnosis);
router.get('/consultations/:consultationId/diagnoses', ehrController.listDiagnoses);
router.delete('/consultations/:consultationId/diagnoses/:diagnosisId', ehrController.deleteDiagnosis);

// EHR Timeline
router.get('/patients/:patientId/ehr-timeline', ehrController.getEhrTimeline);

module.exports = router;
