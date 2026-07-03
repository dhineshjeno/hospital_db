const { query } = require('../db/pool');
const { pool } = require('../db/pool');

// ─── Lab Test Catalog ─────────────────────────────────────────────────────────

async function createLabTest(data) {
  const result = await query(
    `INSERT INTO lab_test_catalog (
       test_code, test_name, loinc_code, specimen_type, department_id,
       default_reference_range, default_unit, turnaround_time_hours, price
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, 0))
     RETURNING *`,
    [
      data.test_code,
      data.test_name,
      data.loinc_code || null,
      data.specimen_type,
      data.department_id || null,
      data.default_reference_range || null,
      data.default_unit || null,
      data.turnaround_time_hours || null,
      data.price,
    ],
  );
  return result.rows[0];
}

async function findLabTestById(labTestId) {
  const result = await query(
    `SELECT * FROM lab_test_catalog WHERE lab_test_id = $1`,
    [labTestId],
  );
  return result.rows[0] || null;
}

async function listLabTests(filters) {
  const { search, departmentId, isActive, page, pageSize } = filters;
  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(test_name ILIKE $${params.length} OR test_code ILIKE $${params.length} OR loinc_code ILIKE $${params.length})`);
  }
  if (departmentId) { params.push(departmentId); conditions.push(`department_id = $${params.length}`); }
  if (isActive !== undefined) { params.push(isActive); conditions.push(`is_active = $${params.length}`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await query(`SELECT COUNT(*)::int AS total FROM lab_test_catalog ${whereClause}`, params);

  const offset = (page - 1) * pageSize;
  params.push(pageSize); const lp = params.length;
  params.push(offset);   const op = params.length;

  const rowsResult = await query(
    `SELECT * FROM lab_test_catalog ${whereClause} ORDER BY test_name LIMIT $${lp} OFFSET $${op}`,
    params,
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

async function updateLabTest(labTestId, data) {
  const fieldMap = {
    test_name: 'test_name', loinc_code: 'loinc_code', specimen_type: 'specimen_type',
    department_id: 'department_id', default_reference_range: 'default_reference_range',
    default_unit: 'default_unit', turnaround_time_hours: 'turnaround_time_hours',
    price: 'price', is_active: 'is_active',
  };
  const setClauses = [];
  const params = [];
  Object.keys(fieldMap).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      params.push(data[key]);
      setClauses.push(`${fieldMap[key]} = $${params.length}`);
    }
  });
  if (!setClauses.length) return findLabTestById(labTestId);
  setClauses.push('updated_at = now()');
  params.push(labTestId);
  const result = await query(
    `UPDATE lab_test_catalog SET ${setClauses.join(', ')} WHERE lab_test_id = $${params.length} RETURNING *`,
    params,
  );
  return result.rows[0] || null;
}

// ─── Lab Orders ───────────────────────────────────────────────────────────────

async function createLabOrder(data, testIds) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderResult = await client.query(
      `INSERT INTO lab_orders (
         consultation_id, patient_id, doctor_id, lab_order_number, priority, notes
       )
       SELECT $1, $2, $3,
         'LAB-' || EXTRACT(YEAR FROM now())::text || '-'
           || LPAD(
               COALESCE((
                 SELECT MAX(SUBSTRING(lab_order_number FROM 10)::int) + 1
                 FROM lab_orders
                 WHERE lab_order_number LIKE 'LAB-' || EXTRACT(YEAR FROM now())::text || '-%'
                   AND lab_order_number ~ '^LAB-[0-9]{4}-[0-9]+$'
               ), 1)::text, 6, '0'
             ),
         COALESCE($4, 'routine'), $5
       RETURNING *`,
      [
        data.consultation_id || null,
        data.patient_id,
        data.doctor_id,
        data.priority || null,
        data.notes || null,
      ],
    );
    const order = orderResult.rows[0];

    const items = [];
    for (const testId of testIds) {
      const itemResult = await client.query(
        `INSERT INTO lab_order_items (lab_order_id, lab_test_id)
         VALUES ($1, $2) RETURNING *`,
        [order.lab_order_id, testId],
      );
      items.push(itemResult.rows[0]);
    }

    await client.query('COMMIT');
    return { ...order, items };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function findLabOrderById(labOrderId) {
  const orderResult = await query(
    `SELECT lo.*,
       json_agg(
         json_build_object(
           'lab_order_item_id', loi.lab_order_item_id,
           'lab_test_id', loi.lab_test_id,
           'test_name', ltc.test_name,
           'test_code', ltc.test_code,
           'loinc_code', ltc.loinc_code,
           'specimen_type', ltc.specimen_type,
           'default_reference_range', ltc.default_reference_range,
           'default_unit', ltc.default_unit,
           'status', loi.status,
           'sample_collected_at', loi.sample_collected_at,
           'result', CASE WHEN lr.lab_result_id IS NOT NULL THEN
             json_build_object(
               'lab_result_id', lr.lab_result_id,
               'result_value', lr.result_value,
               'result_unit', lr.result_unit,
               'reference_range', lr.reference_range,
               'abnormal_flag', lr.abnormal_flag,
               'result_status', lr.result_status,
               'performed_at', lr.performed_at,
               'verified_at', lr.verified_at,
               'verified_by_doctor_id', lr.verified_by_doctor_id,
               'notes', lr.notes
             )
           ELSE NULL END
         ) ORDER BY ltc.test_name
       ) AS items
     FROM lab_orders lo
     JOIN lab_order_items loi ON loi.lab_order_id = lo.lab_order_id
     JOIN lab_test_catalog ltc ON ltc.lab_test_id = loi.lab_test_id
     LEFT JOIN lab_results lr ON lr.lab_order_item_id = loi.lab_order_item_id
     WHERE lo.lab_order_id = $1
     GROUP BY lo.lab_order_id`,
    [labOrderId],
  );
  return orderResult.rows[0] || null;
}

async function listLabOrders(filters) {
  const { patientId, doctorId, consultationId, status, priority, page, pageSize } = filters;
  const conditions = [];
  const params = [];

  if (patientId) { params.push(patientId); conditions.push(`lo.patient_id = $${params.length}`); }
  if (doctorId) { params.push(doctorId); conditions.push(`lo.doctor_id = $${params.length}`); }
  if (consultationId) { params.push(consultationId); conditions.push(`lo.consultation_id = $${params.length}`); }
  if (status) { params.push(status); conditions.push(`lo.status = $${params.length}`); }
  if (priority) { params.push(priority); conditions.push(`lo.priority = $${params.length}`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM lab_orders lo ${whereClause}`, params,
  );

  const offset = (page - 1) * pageSize;
  params.push(pageSize); const lp = params.length;
  params.push(offset);   const op = params.length;

  const rowsResult = await query(
    `SELECT lo.*,
       COUNT(loi.lab_order_item_id)::int AS test_count,
       COUNT(lr.lab_result_id)::int AS results_entered
     FROM lab_orders lo
     LEFT JOIN lab_order_items loi ON loi.lab_order_id = lo.lab_order_id
     LEFT JOIN lab_results lr ON lr.lab_order_item_id = loi.lab_order_item_id
     ${whereClause}
     GROUP BY lo.lab_order_id
     ORDER BY lo.ordered_at DESC
     LIMIT $${lp} OFFSET $${op}`,
    params,
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

async function updateLabOrderStatus(labOrderId, status) {
  const result = await query(
    `UPDATE lab_orders SET status = $1, updated_at = now()
     WHERE lab_order_id = $2 RETURNING *`,
    [status, labOrderId],
  );
  return result.rows[0] || null;
}

async function addTestToOrder(labOrderId, labTestId) {
  const result = await query(
    `INSERT INTO lab_order_items (lab_order_id, lab_test_id)
     VALUES ($1, $2) RETURNING *`,
    [labOrderId, labTestId],
  );
  return result.rows[0];
}

async function markSampleCollected(labOrderItemId, labOrderId) {
  const result = await query(
    `UPDATE lab_order_items
     SET status = 'sample_collected', sample_collected_at = now(), updated_at = now()
     WHERE lab_order_item_id = $1 AND lab_order_id = $2
     RETURNING *`,
    [labOrderItemId, labOrderId],
  );
  return result.rows[0] || null;
}

// ─── Lab Results ──────────────────────────────────────────────────────────────

async function enterLabResult(labOrderItemId, data) {
  // Use catalog's default_reference_range if not provided
  const rangeResult = await query(
    `SELECT ltc.default_reference_range, ltc.default_unit
     FROM lab_order_items loi
     JOIN lab_test_catalog ltc ON ltc.lab_test_id = loi.lab_test_id
     WHERE loi.lab_order_item_id = $1`,
    [labOrderItemId],
  );
  const catalog = rangeResult.rows[0] || {};

  const referenceRange = data.reference_range || catalog.default_reference_range || null;
  const resultUnit = data.result_unit || catalog.default_unit || null;

  const result = await query(
    `INSERT INTO lab_results (
       lab_order_item_id, result_value, result_unit, reference_range,
       abnormal_flag, result_status, performed_at, notes
     ) VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'preliminary'), COALESCE($7, now()), $8)
     RETURNING *`,
    [
      labOrderItemId,
      data.result_value || null,
      resultUnit,
      referenceRange,
      data.abnormal_flag || 'normal',
      data.result_status || null,
      data.performed_at || null,
      data.notes || null,
    ],
  );

  // Auto-advance item status to processing
  await query(
    `UPDATE lab_order_items SET status = 'processing', updated_at = now()
     WHERE lab_order_item_id = $1 AND status = 'sample_collected'`,
    [labOrderItemId],
  );

  return result.rows[0];
}

async function updateLabResult(labResultId, data) {
  const fieldMap = {
    result_value: 'result_value', result_unit: 'result_unit',
    reference_range: 'reference_range', abnormal_flag: 'abnormal_flag',
    result_status: 'result_status', performed_at: 'performed_at',
    verified_at: 'verified_at', verified_by_doctor_id: 'verified_by_doctor_id',
    notes: 'notes',
  };
  const setClauses = [];
  const params = [];
  Object.keys(fieldMap).forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      params.push(data[key]);
      setClauses.push(`${fieldMap[key]} = $${params.length}`);
    }
  });
  if (!setClauses.length) {
    const r = await query(`SELECT * FROM lab_results WHERE lab_result_id = $1`, [labResultId]);
    return r.rows[0] || null;
  }
  setClauses.push('updated_at = now()');
  params.push(labResultId);
  const result = await query(
    `UPDATE lab_results SET ${setClauses.join(', ')}
     WHERE lab_result_id = $${params.length} RETURNING *`,
    params,
  );
  return result.rows[0] || null;
}

async function finalizeResult(labResultId, doctorId) {
  const result = await query(
    `UPDATE lab_results
     SET result_status = 'final', verified_at = now(),
         verified_by_doctor_id = $1, updated_at = now()
     WHERE lab_result_id = $2
     RETURNING *`,
    [doctorId || null, labResultId],
  );
  const updated = result.rows[0];
  if (!updated) return null;

  // Auto-advance item + order status when result is finalized
  await query(
    `UPDATE lab_order_items SET status = 'completed', updated_at = now()
     WHERE lab_order_item_id = $1`,
    [updated.lab_order_item_id],
  );
  await query(
    `UPDATE lab_orders lo
     SET status = 'completed', updated_at = now()
     WHERE lo.lab_order_id = (
       SELECT lab_order_id FROM lab_order_items WHERE lab_order_item_id = $1
     )
     AND NOT EXISTS (
       SELECT 1 FROM lab_order_items
       WHERE lab_order_id = lo.lab_order_id AND status != 'completed'
     )`,
    [updated.lab_order_item_id],
  );

  return updated;
}

async function getPatientLabHistory(patientId, page, pageSize) {
  const offset = (page - 1) * pageSize;
  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM lab_orders WHERE patient_id = $1`, [patientId],
  );
  const rowsResult = await query(
    `SELECT lo.lab_order_id, lo.lab_order_number, lo.priority, lo.status,
       lo.ordered_at, lo.notes,
       json_agg(
         json_build_object(
           'lab_order_item_id', loi.lab_order_item_id,
           'test_name', ltc.test_name,
           'test_code', ltc.test_code,
           'item_status', loi.status,
           'abnormal_flag', lr.abnormal_flag,
           'result_status', lr.result_status,
           'result_value', lr.result_value,
           'result_unit', lr.result_unit
         ) ORDER BY ltc.test_name
       ) AS tests
     FROM lab_orders lo
     JOIN lab_order_items loi ON loi.lab_order_id = lo.lab_order_id
     JOIN lab_test_catalog ltc ON ltc.lab_test_id = loi.lab_test_id
     LEFT JOIN lab_results lr ON lr.lab_order_item_id = loi.lab_order_item_id
     WHERE lo.patient_id = $1
     GROUP BY lo.lab_order_id
     ORDER BY lo.ordered_at DESC
     LIMIT $2 OFFSET $3`,
    [patientId, pageSize, offset],
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

module.exports = {
  createLabTest, findLabTestById, listLabTests, updateLabTest,
  createLabOrder, findLabOrderById, listLabOrders, updateLabOrderStatus,
  addTestToOrder, markSampleCollected,
  enterLabResult, updateLabResult, finalizeResult,
  getPatientLabHistory,
};
