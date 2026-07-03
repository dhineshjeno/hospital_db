const express = require('express');
const appointmentController = require('../controllers/appointmentController');

const router = express.Router();

router.post('/appointments', appointmentController.createAppointment);
router.get('/appointments', appointmentController.listAppointments);
router.get('/appointments/:id', appointmentController.getAppointmentById);
router.put('/appointments/:id', appointmentController.updateAppointment);
router.post('/appointments/:id/cancel', appointmentController.cancelAppointment);

module.exports = router;
