const express = require('express');
const doctorController = require('../controllers/doctorController');

const router = express.Router();

router.post('/doctors', doctorController.createDoctor);
router.get('/doctors', doctorController.listDoctors);
router.get('/doctors/:id', doctorController.getDoctorById);
router.put('/doctors/:id', doctorController.updateDoctor);
router.delete('/doctors/:id', doctorController.softDeleteDoctor);

module.exports = router;
