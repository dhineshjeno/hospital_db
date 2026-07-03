const express = require('express');
const patientController = require('../controllers/patientController');

const router = express.Router();

router.post('/patients', patientController.createPatient);
router.get('/patients', patientController.listPatients);
router.get('/patients/:id', patientController.getPatientById);
router.put('/patients/:id', patientController.updatePatient);
router.delete('/patients/:id', patientController.softDeletePatient);

module.exports = router;
