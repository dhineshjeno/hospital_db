const { Pool } = require('pg');
const { getEnv } = require('../config/env');

const env = getEnv();

const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error);
});

async function query(text, params) {
  return pool.query(text, params);
}

async function checkDatabaseConnection() {
  const result = await query('SELECT current_database() AS database_name, current_user AS user_name, now() AS checked_at');
  return result.rows[0];
}

module.exports = {
  pool,
  query,
  checkDatabaseConnection,
};
