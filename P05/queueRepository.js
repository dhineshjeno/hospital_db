const { query } = require('../db/pool');

const QUEUE_COLUMNS = `
  queue_entry_id,
  appointment_id,
  patient_id,
  doctor_id,
  queue_date,
  queue_number,
  status,
  priority,
  checked_in_at,
  called_at,
  completed_at,
  created_at,
  updated_at
`;

/**
 * Inserts a queue entry with an atomically-assigned queue_number, computed
 * as MAX(queue_number)+1 for the same doctor_id/queue_date within the same
 * INSERT statement. This avoids a separate SELECT-then-INSERT race: under
 * Postgres's default READ COMMITTED isolation, two concurrent inserts could
 * both read the same MAX() and try to insert the same number, but the table's
 * uq_queue_entries_doctor_date_number unique constraint guarantees the second
 * one fails with 23505 rather than silently corrupting queue order. The
 * caller (controller) retries once on that specific conflict.
 */
async function createQueueEntry(data) {
  const result = await query(
    `INSERT INTO queue_entries (
      appointment_id, patient_id, doctor_id, queue_date, queue_number, priority
    )
    SELECT
      $1, $2, $3, COALESCE($4, CURRENT_DATE),
      COALESCE((
        SELECT MAX(queue_number) + 1 FROM queue_entries
        WHERE doctor_id = $3 AND queue_date = COALESCE($4, CURRENT_DATE)
      ), 1),
      COALESCE($5, 0)
    RETURNING ${QUEUE_COLUMNS}`,
    [
      data.appointment_id || null,
      data.patient_id,
      data.doctor_id,
      data.queue_date || null,
      data.priority,
    ],
  );

  return result.rows[0];
}

async function findQueueEntryById(queueEntryId) {
  const result = await query(
    `SELECT ${QUEUE_COLUMNS} FROM queue_entries WHERE queue_entry_id = $1`,
    [queueEntryId],
  );

  return result.rows[0] || null;
}

async function listQueueForDoctor(doctorId, queueDate, statusFilter) {
  const conditions = ['doctor_id = $1', 'queue_date = $2'];
  const params = [doctorId, queueDate];

  if (statusFilter) {
    params.push(statusFilter);
    conditions.push(`status = $${params.length}`);
  }

  const result = await query(
    `SELECT ${QUEUE_COLUMNS} FROM queue_entries
     WHERE ${conditions.join(' AND ')}
     ORDER BY priority DESC, queue_number ASC`,
    params,
  );

  return result.rows;
}

async function countAheadInQueue(doctorId, queueDate, priority, queueNumber) {
  // "Ahead" means: higher priority, or same priority with a lower queue_number,
  // and still actively waiting (not yet called/serviced/resolved).
  const result = await query(
    `SELECT COUNT(*)::int AS ahead_count FROM queue_entries
     WHERE doctor_id = $1
       AND queue_date = $2
       AND status = 'waiting'
       AND (priority > $3 OR (priority = $3 AND queue_number < $4))`,
    [doctorId, queueDate, priority, queueNumber],
  );

  return result.rows[0].ahead_count;
}

async function updateQueueStatus(queueEntryId, status) {
  const timestampClauses = {
    called: 'called_at = now()',
    in_service: 'called_at = COALESCE(called_at, now())',
    completed: 'completed_at = now()',
  };

  const extraSet = timestampClauses[status] ? `, ${timestampClauses[status]}` : '';

  const result = await query(
    `UPDATE queue_entries
     SET status = $1, updated_at = now()${extraSet}
     WHERE queue_entry_id = $2
     RETURNING ${QUEUE_COLUMNS}`,
    [status, queueEntryId],
  );

  return result.rows[0] || null;
}

async function getQueueStatsForDoctor(doctorId, queueDate) {
  const result = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'waiting')::int AS waiting_count,
       COUNT(*) FILTER (WHERE status = 'in_service')::int AS in_service_count,
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count,
       COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
       COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped_count,
       AVG(EXTRACT(EPOCH FROM (completed_at - checked_in_at)) / 60)
         FILTER (WHERE status = 'completed')::numeric(10,1) AS avg_total_minutes,
       AVG(EXTRACT(EPOCH FROM (called_at - checked_in_at)) / 60)
         FILTER (WHERE called_at IS NOT NULL)::numeric(10,1) AS avg_wait_minutes
     FROM queue_entries
     WHERE doctor_id = $1 AND queue_date = $2`,
    [doctorId, queueDate],
  );

  return result.rows[0];
}

module.exports = {
  createQueueEntry,
  findQueueEntryById,
  listQueueForDoctor,
  countAheadInQueue,
  updateQueueStatus,
  getQueueStatsForDoctor,
};
