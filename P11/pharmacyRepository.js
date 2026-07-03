const { query } = require('../db/pool');
const { pool } = require('../db/pool');

// ─── Medicines ────────────────────────────────────────────────────────────────

async function createMedicine(data) {
  const result = await query(
    `INSERT INTO medicines (
       medicine_code, medicine_name, generic_name, category, manufacturer,
       dosage_form, strength, unit_of_measure, unit_price, reorder_level,
       requires_prescription
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, 0), COALESCE($10, 0), COALESCE($11, true))
     RETURNING *`,
    [
      data.medicine_code, data.medicine_name, data.generic_name || null,
      data.category, data.manufacturer || null, data.dosage_form,
      data.strength || null, data.unit_of_measure,
      data.unit_price, data.reorder_level, data.requires_prescription,
    ],
  );
  return result.rows[0];
}

async function findMedicineById(medicineId) {
  const result = await query(`SELECT * FROM medicines WHERE medicine_id = $1`, [medicineId]);
  return result.rows[0] || null;
}

async function listMedicines(filters) {
  const { search, category, status, requiresPrescription, page, pageSize } = filters;
  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${search}%`);
    const p = params.length;
    conditions.push(`(medicine_name ILIKE $${p} OR generic_name ILIKE $${p} OR medicine_code ILIKE $${p})`);
  }
  if (category) { params.push(category); conditions.push(`category = $${params.length}`); }
  if (status) { params.push(status); conditions.push(`status = $${params.length}`); }
  if (requiresPrescription !== undefined) {
    params.push(requiresPrescription);
    conditions.push(`requires_prescription = $${params.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await query(`SELECT COUNT(*)::int AS total FROM medicines ${whereClause}`, params);

  const offset = (page - 1) * pageSize;
  params.push(pageSize); const lp = params.length;
  params.push(offset);   const op = params.length;

  const rowsResult = await query(
    `SELECT m.*,
       COALESCE(SUM(mb.quantity_on_hand) FILTER (WHERE mb.status = 'active'), 0)::int AS total_stock
     FROM medicines m
     LEFT JOIN medicine_batches mb ON mb.medicine_id = m.medicine_id
     ${whereClause}
     GROUP BY m.medicine_id
     ORDER BY m.medicine_name
     LIMIT $${lp} OFFSET $${op}`,
    params,
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

async function updateMedicine(medicineId, data) {
  const fieldMap = {
    medicine_name: 'medicine_name', generic_name: 'generic_name', category: 'category',
    manufacturer: 'manufacturer', dosage_form: 'dosage_form', strength: 'strength',
    unit_of_measure: 'unit_of_measure', unit_price: 'unit_price',
    reorder_level: 'reorder_level', requires_prescription: 'requires_prescription',
    status: 'status',
  };
  const setClauses = [];
  const params = [];
  Object.keys(fieldMap).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      params.push(data[key]);
      setClauses.push(`${fieldMap[key]} = $${params.length}`);
    }
  });
  if (!setClauses.length) return findMedicineById(medicineId);
  setClauses.push('updated_at = now()');
  params.push(medicineId);
  const result = await query(
    `UPDATE medicines SET ${setClauses.join(', ')} WHERE medicine_id = $${params.length} RETURNING *`,
    params,
  );
  return result.rows[0] || null;
}

// ─── Batches ──────────────────────────────────────────────────────────────────

async function receiveBatch(medicineId, data) {
  // Receiving a batch is also a stock_in transaction — both happen atomically
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const batchResult = await client.query(
      `INSERT INTO medicine_batches (
         medicine_id, batch_number, purchase_price, selling_price,
         quantity_received, quantity_on_hand, manufactured_date, expiry_date
       ) VALUES ($1, $2, $3, $4, $5, $5, $6, $7)
       RETURNING *`,
      [
        medicineId, data.batch_number, data.purchase_price, data.selling_price,
        data.quantity_received, data.manufactured_date || null, data.expiry_date,
      ],
    );
    const batch = batchResult.rows[0];

    await client.query(
      `INSERT INTO pharmacy_stock_transactions
         (medicine_batch_id, medicine_id, transaction_type, quantity, reference_note)
       VALUES ($1, $2, 'stock_in', $3, $4)`,
      [batch.medicine_batch_id, medicineId, data.quantity_received,
        `Initial stock receive: batch ${data.batch_number}`],
    );

    await client.query('COMMIT');
    return batch;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function listBatches(medicineId, includeAll) {
  const result = await query(
    `SELECT *,
       CASE WHEN expiry_date <= CURRENT_DATE THEN true ELSE false END AS is_expired,
       (expiry_date - CURRENT_DATE)::int AS days_until_expiry
     FROM medicine_batches
     WHERE medicine_id = $1
     ${includeAll ? '' : "AND status = 'active'"}
     ORDER BY expiry_date ASC`,
    [medicineId],
  );
  return result.rows;
}

async function findBatchById(batchId, medicineId) {
  const result = await query(
    `SELECT *,
       (expiry_date - CURRENT_DATE)::int AS days_until_expiry
     FROM medicine_batches
     WHERE medicine_batch_id = $1 AND medicine_id = $2`,
    [batchId, medicineId],
  );
  return result.rows[0] || null;
}

async function findBatchByIdOnly(batchId) {
  const result = await query(
    `SELECT * FROM medicine_batches WHERE medicine_batch_id = $1`,
    [batchId],
  );
  return result.rows[0] || null;
}

async function updateBatchStatus(batchId, status) {
  const result = await query(
    `UPDATE medicine_batches SET status = $1, updated_at = now()
     WHERE medicine_batch_id = $2 RETURNING *`,
    [status, batchId],
  );
  return result.rows[0] || null;
}

// ─── Stock transactions (all atomic: ledger + quantity_on_hand together) ──────

async function recordTransaction(client, batchId, medicineId, type, qty, extras = {}) {
  await client.query(
    `INSERT INTO pharmacy_stock_transactions
       (medicine_batch_id, medicine_id, transaction_type, quantity,
        patient_id, prescription_item_id, invoice_item_id, reference_note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      batchId, medicineId, type, qty,
      extras.patient_id || null,
      extras.prescription_item_id || null,
      extras.invoice_item_id || null,
      extras.reference_note || null,
    ],
  );
}

async function dispense(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const batch = await client.query(
      `SELECT * FROM medicine_batches WHERE medicine_batch_id = $1 FOR UPDATE`,
      [data.medicine_batch_id],
    );
    const b = batch.rows[0];
    if (!b) throw Object.assign(new Error('Batch not found'), { code: 'BATCH_NOT_FOUND' });
    if (b.status !== 'active') throw Object.assign(new Error(`Batch status is '${b.status}', cannot dispense`), { code: 'BATCH_INACTIVE' });
    if (b.quantity_on_hand < data.quantity) {
      throw Object.assign(
        new Error(`Insufficient stock. Requested: ${data.quantity}, available: ${b.quantity_on_hand}`),
        { code: 'INSUFFICIENT_STOCK' },
      );
    }

    const newQty = b.quantity_on_hand - data.quantity;
    await client.query(
      `UPDATE medicine_batches SET quantity_on_hand = $1,
         status = CASE WHEN $1 = 0 THEN 'depleted' ELSE status END,
         updated_at = now()
       WHERE medicine_batch_id = $2`,
      [newQty, data.medicine_batch_id],
    );

    await recordTransaction(client, data.medicine_batch_id, b.medicine_id, 'dispense',
      -data.quantity, {
        patient_id: data.patient_id,
        prescription_item_id: data.prescription_item_id || null,
        reference_note: data.reference_note || `Dispensed to patient`,
      });

    await client.query('COMMIT');
    return {
      medicine_batch_id: data.medicine_batch_id,
      medicine_id: b.medicine_id,
      quantity_dispensed: data.quantity,
      quantity_remaining: newQty,
      batch_status: newQty === 0 ? 'depleted' : 'active',
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function stockIn(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const batch = await client.query(
      `SELECT * FROM medicine_batches WHERE medicine_batch_id = $1 FOR UPDATE`,
      [data.medicine_batch_id],
    );
    const b = batch.rows[0];
    if (!b) throw Object.assign(new Error('Batch not found'), { code: 'BATCH_NOT_FOUND' });

    const newQty = b.quantity_on_hand + data.quantity;
    // quantity_on_hand cannot exceed quantity_received per DB constraint — update both
    await client.query(
      `UPDATE medicine_batches
       SET quantity_on_hand = $1, quantity_received = GREATEST(quantity_received, $1),
           status = 'active', updated_at = now()
       WHERE medicine_batch_id = $2`,
      [newQty, data.medicine_batch_id],
    );
    await recordTransaction(client, data.medicine_batch_id, b.medicine_id, 'stock_in',
      data.quantity, { reference_note: data.reference_note || 'Stock in' });

    await client.query('COMMIT');
    return { medicine_batch_id: data.medicine_batch_id, medicine_id: b.medicine_id, quantity_added: data.quantity, quantity_on_hand: newQty };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function adjustment(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const batch = await client.query(
      `SELECT * FROM medicine_batches WHERE medicine_batch_id = $1 FOR UPDATE`,
      [data.medicine_batch_id],
    );
    const b = batch.rows[0];
    if (!b) throw Object.assign(new Error('Batch not found'), { code: 'BATCH_NOT_FOUND' });

    const newQty = b.quantity_on_hand + Number(data.quantity);
    if (newQty < 0) throw Object.assign(
      new Error(`Adjustment would result in negative stock (${newQty}). Current: ${b.quantity_on_hand}`),
      { code: 'NEGATIVE_STOCK' },
    );

    await client.query(
      `UPDATE medicine_batches
       SET quantity_on_hand = $1,
           quantity_received = GREATEST(quantity_received, $1),
           status = CASE WHEN $1 = 0 THEN 'depleted' ELSE status END,
           updated_at = now()
       WHERE medicine_batch_id = $2`,
      [newQty, data.medicine_batch_id],
    );
    await recordTransaction(client, data.medicine_batch_id, b.medicine_id, 'adjustment',
      Number(data.quantity), { reference_note: data.reference_note });

    await client.query('COMMIT');
    return { medicine_batch_id: data.medicine_batch_id, medicine_id: b.medicine_id, adjustment: Number(data.quantity), quantity_on_hand: newQty };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ─── Alerts ───────────────────────────────────────────────────────────────────

async function getLowStockAlerts() {
  const result = await query(
    `SELECT m.medicine_id, m.medicine_code, m.medicine_name, m.category,
       m.reorder_level, m.unit_of_measure,
       COALESCE(SUM(mb.quantity_on_hand) FILTER (WHERE mb.status = 'active'), 0)::int AS total_stock,
       m.reorder_level - COALESCE(SUM(mb.quantity_on_hand) FILTER (WHERE mb.status = 'active'), 0)::int AS deficit
     FROM medicines m
     LEFT JOIN medicine_batches mb ON mb.medicine_id = m.medicine_id
     WHERE m.status = 'active' AND m.reorder_level > 0
     GROUP BY m.medicine_id
     HAVING COALESCE(SUM(mb.quantity_on_hand) FILTER (WHERE mb.status = 'active'), 0) <= m.reorder_level
     ORDER BY deficit DESC, m.medicine_name`,
    [],
  );
  return result.rows;
}

async function getExpiryAlerts(withinDays = 30) {
  const result = await query(
    `SELECT mb.medicine_batch_id, mb.batch_number, mb.expiry_date,
       mb.quantity_on_hand, mb.status,
       (mb.expiry_date - CURRENT_DATE)::int AS days_until_expiry,
       m.medicine_id, m.medicine_code, m.medicine_name, m.category
     FROM medicine_batches mb
     JOIN medicines m ON m.medicine_id = mb.medicine_id
     WHERE mb.status = 'active'
       AND mb.expiry_date <= CURRENT_DATE + ($1 || ' days')::interval
       AND mb.quantity_on_hand > 0
     ORDER BY mb.expiry_date ASC`,
    [withinDays],
  );
  return result.rows;
}

async function getStockSummary(medicineId) {
  const result = await query(
    `SELECT
       m.medicine_id, m.medicine_code, m.medicine_name, m.reorder_level,
       m.unit_of_measure, m.unit_price, m.status,
       COUNT(mb.medicine_batch_id) FILTER (WHERE mb.status = 'active')::int AS active_batches,
       COALESCE(SUM(mb.quantity_on_hand) FILTER (WHERE mb.status = 'active'), 0)::int AS total_stock,
       MIN(mb.expiry_date) FILTER (WHERE mb.status = 'active') AS earliest_expiry,
       MAX(mb.expiry_date) FILTER (WHERE mb.status = 'active') AS latest_expiry
     FROM medicines m
     LEFT JOIN medicine_batches mb ON mb.medicine_id = m.medicine_id
     WHERE m.medicine_id = $1
     GROUP BY m.medicine_id`,
    [medicineId],
  );
  return result.rows[0] || null;
}

async function listTransactions(filters) {
  const { medicineId, batchId, transactionType, page, pageSize } = filters;
  const conditions = [];
  const params = [];

  if (medicineId) { params.push(medicineId); conditions.push(`medicine_id = $${params.length}`); }
  if (batchId) { params.push(batchId); conditions.push(`medicine_batch_id = $${params.length}`); }
  if (transactionType) { params.push(transactionType); conditions.push(`transaction_type = $${params.length}`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await query(`SELECT COUNT(*)::int AS total FROM pharmacy_stock_transactions ${whereClause}`, params);

  const offset = (page - 1) * pageSize;
  params.push(pageSize); const lp = params.length;
  params.push(offset); const op = params.length;

  const rowsResult = await query(
    `SELECT * FROM pharmacy_stock_transactions ${whereClause}
     ORDER BY performed_at DESC LIMIT $${lp} OFFSET $${op}`,
    params,
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

module.exports = {
  createMedicine, findMedicineById, listMedicines, updateMedicine,
  receiveBatch, listBatches, findBatchById, findBatchByIdOnly, updateBatchStatus,
  dispense, stockIn, adjustment,
  getLowStockAlerts, getExpiryAlerts, getStockSummary, listTransactions,
};
