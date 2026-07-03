const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const { getEnv } = require('./config/env');
const healthRoutes = require('./routes/healthRoutes');
const patientRoutes = require('./routes/patientRoutes');
const doctorRoutes = require('./routes/doctorRoutes');
const scheduleRoutes = require('./routes/scheduleRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const queueRoutes = require('./routes/queueRoutes');
const ehrRoutes = require('./routes/ehrRoutes');
const patientPortalRoutes = require('./routes/patientPortalRoutes');
const searchRoutes = require('./routes/searchRoutes');
const prescriptionRoutes = require('./routes/prescriptionRoutes');
const labRoutes = require('./routes/labRoutes');
const pharmacyRoutes = require('./routes/pharmacyRoutes');
const billingRoutes = require('./routes/billingRoutes');
const wardRoutes = require('./routes/wardRoutes');
const reportsRoutes = require('./routes/reportsRoutes');
const { errorHandler } = require('./middleware/errorHandler');

const env = getEnv();
const app = express();

app.use(helmet());
app.use(cors(buildCorsOptions(env.corsOrigins)));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

app.use('/api', healthRoutes);
app.use(healthRoutes);
app.use('/api', patientRoutes);
app.use('/api', doctorRoutes);
app.use('/api', scheduleRoutes);
app.use('/api', appointmentRoutes);
app.use('/api', queueRoutes);
app.use('/api', ehrRoutes);
app.use('/api', patientPortalRoutes);
app.use('/api', searchRoutes);
app.use('/api', prescriptionRoutes);
app.use('/api', labRoutes);
app.use('/api', pharmacyRoutes);
app.use('/api', billingRoutes);
app.use('/api', wardRoutes);
app.use('/api', reportsRoutes);

app.use((req, res) => {
  res.status(404).json({
    status: 'error',
    message: 'Route not found',
  });
});

app.use(errorHandler);

function buildCorsOptions(corsOrigins) {
  if (corsOrigins.length === 0) {
    return {};
  }

  return {
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error('CORS origin not allowed'));
    },
  };
}

module.exports = app;
