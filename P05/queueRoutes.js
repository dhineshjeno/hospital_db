const express = require('express');
const queueController = require('../controllers/queueController');

const router = express.Router();

router.post('/queue-entries', queueController.createQueueEntry);
router.get('/queue-entries/:id', queueController.getQueueEntryById);
router.patch('/queue-entries/:id/status', queueController.updateQueueStatus);
router.get('/doctors/:doctorId/queue', queueController.listQueueForDoctor);
router.get('/doctors/:doctorId/queue/stats', queueController.getQueueStats);

module.exports = router;
