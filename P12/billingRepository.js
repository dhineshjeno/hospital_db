const { query } = require('../db/pool');
const { pool } = require('../db/pool');

// ─── Invoice number generator ─────────────────────────────────────────────────

async function nextInvoiceNumber(client) {
  const result = await client.query(
    `SELECT 'INV-' || EXTRACT(YEAR FROM now())::text || '-'
       || LPAD(COALESCE((
           SELECT MAX(SUBSTRING(invoice_number FROM 10)::int) + 1
           FROM invoices
           WHERE invoice_number LIKE 'INV-' || EXTRACT(YEAR FROM now())::text || '-%'
             AND invoice_number ~ '^INV-[0-9]{4}-[0-9]+$'
         ), 1)::text, 6, '0') AS invoice_number`,
  );
  return result.rows[0].invoice_number;
}

async function nextPaymentNumber(client) {
  const result = await client.query(
    `SELECT 'PAY-' || EXTRACT(YEAR FROM now())::text || '-'
       || LPAD(COALESCE((
           SELECT MAX(SUBSTRING(payment_number FROM 10)::int) + 1
           FROM payments
           WHERE payment_number LIKE 'PAY-' || EXTRACT(YEAR FROM now())::text || '-%'
             AND payment_number ~ '^PAY-[0-9]{4}-[0-9]+$'
         ), 1)::text, 6, '0') AS payment_number`,
  );
  return result.rows[0].payment_number;
}

// ─── Sync invoice totals from its items ───────────────────────────────────────

async function syncInvoiceTotals(client, invoiceId) {
  await client.query(
    `UPDATE invoices SET
       subtotal_amount = COALESCE((
         SELECT SUM(quantity * unit_price) FROM invoice_items WHERE invoice_id = $1
       ), 0),
       total_amount = COALESCE((
         SELECT SUM(line_total) FROM invoice_items WHERE invoice_id = $1
       ), 0) - discount_amount + tax_amount,
       updated_at = now()
     WHERE invoice_id = $1`,
    [invoiceId],
  );
}

// ─── Invoices ─────────────────────────────────────────────────────────────────

async function createInvoice(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invNum = await nextInvoiceNumber(client);
    const result = await client.query(
      `INSERT INTO invoices (
         patient_id, appointment_id, invoice_number, due_date,
         discount_amount, tax_amount, notes
       ) VALUES ($1, $2, $3, $4, COALESCE($5, 0), COALESCE($6, 0), $7)
       RETURNING *`,
      [
        data.patient_id,
        data.appointment_id || null,
        invNum,
        data.due_date || null,
        data.discount_amount,
        data.tax_amount,
        data.notes || null,
      ],
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function findInvoiceById(invoiceId) {
  const invResult = await query(
    `SELECT i.*,
       COALESCE((SELECT SUM(amount) FROM payments WHERE invoice_id = i.invoice_id AND payment_status = 'completed'), 0) AS amount_paid,
       i.total_amount - COALESCE((SELECT SUM(amount) FROM payments WHERE invoice_id = i.invoice_id AND payment_status = 'completed'), 0) AS balance_due
     FROM invoices i WHERE i.invoice_id = $1`,
    [invoiceId],
  );
  if (!invResult.rows[0]) return null;

  const [itemsResult, paymentsResult, claimResult] = await Promise.all([
    query(`SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY created_at`, [invoiceId]),
    query(`SELECT * FROM payments WHERE invoice_id = $1 ORDER BY paid_at DESC`, [invoiceId]),
    query(
      `SELECT ic.*, ip.policy_number, ip.policy_holder_name,
         ins.provider_name
       FROM insurance_claims ic
       JOIN patient_insurance_policies ip ON ip.patient_insurance_policy_id = ic.patient_insurance_policy_id
       JOIN insurance_providers ins ON ins.insurance_provider_id = ip.insurance_provider_id
       WHERE ic.invoice_id = $1`,
      [invoiceId],
    ),
  ]);

  return {
    ...invResult.rows[0],
    items: itemsResult.rows,
    payments: paymentsResult.rows,
    insurance_claim: claimResult.rows[0] || null,
  };
}

async function listInvoices(filters) {
  const { patientId, status, dateFrom, dateTo, page, pageSize } = filters;
  const conditions = [];
  const params = [];

  if (patientId) { params.push(patientId); conditions.push(`i.patient_id = $${params.length}`); }
  if (status) { params.push(status); conditions.push(`i.status = $${params.length}`); }
  if (dateFrom) { params.push(dateFrom); conditions.push(`i.invoice_date >= $${params.length}`); }
  if (dateTo) { params.push(dateTo); conditions.push(`i.invoice_date <= $${params.length}`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await query(
    `SELECT COUNT(*)::int AS total FROM invoices i ${whereClause}`, params,
  );

  const offset = (page - 1) * pageSize;
  params.push(pageSize); const lp = params.length;
  params.push(offset); const op = params.length;

  const rowsResult = await query(
    `SELECT i.*,
       COALESCE((SELECT SUM(amount) FROM payments WHERE invoice_id = i.invoice_id AND payment_status = 'completed'), 0) AS amount_paid,
       i.total_amount - COALESCE((SELECT SUM(amount) FROM payments WHERE invoice_id = i.invoice_id AND payment_status = 'completed'), 0) AS balance_due
     FROM invoices i
     ${whereClause}
     ORDER BY i.invoice_date DESC, i.created_at DESC
     LIMIT $${lp} OFFSET $${op}`,
    params,
  );
  return { rows: rowsResult.rows, totalCount: countResult.rows[0].total };
}

async function updateInvoiceStatus(invoiceId, status) {
  const result = await query(
    `UPDATE invoices SET status = $1, updated_at = now()
     WHERE invoice_id = $2 RETURNING *`,
    [status, invoiceId],
  );
  return result.rows[0] || null;
}

// ─── Invoice items ────────────────────────────────────────────────────────────

async function addInvoiceItem(invoiceId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO invoice_items (
         invoice_id, item_type, reference_id, description,
         quantity, unit_price, discount_amount, tax_amount
       ) VALUES ($1, $2, $3, $4, COALESCE($5, 1), $6, COALESCE($7, 0), COALESCE($8, 0))
       RETURNING *`,
      [
        invoiceId, data.item_type, data.reference_id || null,
        data.description, data.quantity, data.unit_price,
        data.discount_amount, data.tax_amount,
      ],
    );
    const item = result.rows[0];
    await syncInvoiceTotals(client, invoiceId);
    await client.query('COMMIT');
    return item;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function removeInvoiceItem(invoiceItemId, invoiceId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `DELETE FROM invoice_items WHERE invoice_item_id = $1 AND invoice_id = $2 RETURNING *`,
      [invoiceItemId, invoiceId],
    );
    const deleted = result.rows[0];
    if (deleted) await syncInvoiceTotals(client, invoiceId);
    await client.query('COMMIT');
    return deleted || null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ─── Payments ─────────────────────────────────────────────────────────────────

async function recordPayment(invoiceId, data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const invResult = await client.query(
      `SELECT i.*,
         COALESCE((SELECT SUM(amount) FROM payments WHERE invoice_id = i.invoice_id AND payment_status = 'completed'), 0) AS amount_paid
       FROM invoices i WHERE invoice_id = $1 FOR UPDATE`,
      [invoiceId],
    );
    const invoice = invResult.rows[0];
    if (!invoice) throw Object.assign(new Error('Invoice not found'), { code: 'INV_NOT_FOUND' });
    if (['void', 'refunded', 'paid'].includes(invoice.status)) {
      throw Object.assign(
        new Error(`Cannot record payment on a '${invoice.status}' invoice`),
        { code: 'INV_TERMINAL' },
      );
    }

    const amountPaidSoFar = parseFloat(invoice.amount_paid);
    const totalAmount = parseFloat(invoice.total_amount);
    const newPayment = parseFloat(data.amount);
    const newTotal = amountPaidSoFar + newPayment;

    if (newTotal > totalAmount + 0.01) {
      throw Object.assign(
        new Error(`Payment of ${newPayment} would exceed invoice total of ${totalAmount}. Outstanding: ${(totalAmount - amountPaidSoFar).toFixed(2)}`),
        { code: 'OVERPAYMENT' },
      );
    }

    const payNum = await nextPaymentNumber(client);
    const payResult = await client.query(
      `INSERT INTO payments (
         invoice_id, payment_number, amount, payment_method,
         payment_status, transaction_reference, notes
       ) VALUES ($1, $2, $3, $4, 'completed', $5, $6)
       RETURNING *`,
      [
        invoiceId, payNum, data.amount, data.payment_method,
        data.transaction_reference || null,
        data.notes || null,
      ],
    );

    // Auto-advance invoice status
    const newStatus = newTotal >= totalAmount - 0.01 ? 'paid' : 'partially_paid';
    await client.query(
      `UPDATE invoices SET status = $1, updated_at = now() WHERE invoice_id = $2`,
      [newStatus, invoiceId],
    );

    await client.query('COMMIT');
    return { ...payResult.rows[0], invoice_status: newStatus };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ─── Financial summary ────────────────────────────────────────────────────────

async function getFinancialSummary(dateFrom, dateTo) {
  const result = await query(
    `SELECT
       COUNT(*)::int AS total_invoices,
       COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_invoices,
       COUNT(*) FILTER (WHERE status = 'partially_paid')::int AS partial_invoices,
       COUNT(*) FILTER (WHERE status IN ('draft', 'issued'))::int AS outstanding_invoices,
       COUNT(*) FILTER (WHERE status = 'void')::int AS void_invoices,
       COALESCE(SUM(total_amount), 0)::numeric(14,2) AS total_billed,
       COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid'), 0)::numeric(14,2) AS total_collected,
       COALESCE(SUM(total_amount) FILTER (WHERE status IN ('draft','issued','partially_paid')), 0)::numeric(14,2) AS total_outstanding
     FROM invoices
     WHERE invoice_date >= $1 AND invoice_date <= $2`,
    [dateFrom, dateTo],
  );
  return result.rows[0];
}

module.exports = {
  createInvoice, findInvoiceById, listInvoices, updateInvoiceStatus,
  addInvoiceItem, removeInvoiceItem,
  recordPayment,
  getFinancialSummary,
};
