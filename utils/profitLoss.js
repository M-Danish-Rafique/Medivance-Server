// ─── Profit & Loss ─────────────────────────────────────────────────────────
// One statement for the whole company over a From – To range (PKT dates,
// both days included). Used by routes/reports.js (/profit-loss, its details
// and its PDF). Rules agreed with the owner on 2026-11-13:
//
//   Sales in the period = invoice lines whose INVOICE date is in the range.
//   Their returns and recovery-time discounts count in that same period,
//   whenever they were recorded (same basis as the Profit Report and Sale
//   Summary), so a past period changes when later returns are recorded.
//
//   Gross sales           = line total + trade discount
//   Trade discounts       = qty × sale rate × discount %
//   Sales returns         = SUM(return_items.return_amount) of the line
//   Discounts on recovery = sale_items.recovery_discount (the line's share)
//   Sales tax             = line total × product tax % × units kept ÷ qty
//                           (the product's tax % as set on the product now:
//                           products.sale_tax_pct when tax_applicable, else
//                           0 — the same rule sales.js uses for the Tax
//                           Ledger; tax on returned units is taken back;
//                           recovery discounts do not reduce it)
//   Net sales             = Gross sales − the four deductions
//
//   Cost of goods sold    = qty      × purchase_rate_snapshot
//   Cost of bonus units   = bonus    × purchase_rate_snapshot
//   Cost of goods returned= returned × purchase_rate_snapshot (back in stock)
//   Cost of sales         = sold + bonus − returned
//     The snapshot is the cost frozen when the line was sold: landed
//     purchase rate for traded goods, batch cost per unit for manufactured
//     goods (raw materials, packaging and the batch's misc expense, less
//     by-products), the rate for by-products. Lines with no snapshot (old
//     invoices) cost 0 and are listed in the checks, never guessed.
//
//   Operating expenses    = finance rows, category 'Expense', by entry date,
//                           one line per expense type (salary posted by a
//                           closed Pay Run is one of them).
//   Net profit            = Net sales − Cost of sales − Operating expenses
//
// Not in the statement: payments to suppliers (purchases arrive through
// Cost of sales when sold), payments from customers, raw materials and
// unsold stock, manual stock changes, assets, income tax.
//
// Every figure is worked out per invoice line in whole paisa and rounded
// once, then added up, so the statement always foots exactly.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A 2-decimal amount in whole paisa. */
const toPaisa = (v) => Math.round(parseFloat(v || 0) * 100);
/** Whole paisa back to rupees (2 decimals). */
const rupees = (p) => Math.round(p) / 100;
/** A 4-decimal rate in ten-thousandths. */
const toRate4 = (v) => Math.round(parseFloat(v || 0) * 10000);

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const isRealDate = (d) => DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))
  && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * from_date / to_date of any report, checked (400 on failure): each one
 * given must be a real YYYY-MM-DD date, and From cannot be after To.
 * `required` makes both compulsory. Returns them, undefined when blank.
 * Without this an invalid date reached MySQL (500) or was compared as text
 * (wrong rows), and a reversed range quietly produced an empty or
 * nonsensical report.
 */
function checkDateRange(query, { required = false } = {}) {
  const from = query.from_date ? String(query.from_date) : '';
  const to = query.to_date ? String(query.to_date) : '';
  if (required && (!from || !to)) throw badRequest('Choose both the From and To dates.');
  if ((from && !isRealDate(from)) || (to && !isRealDate(to))) throw badRequest('Enter the dates as real calendar dates.');
  if (from && to && from > to) throw badRequest('The From date cannot be after the To date.');
  return { from_date: from || undefined, to_date: to || undefined };
}

/** from_date / to_date from a query string, checked; both required. */
function parseRange(query) {
  const { from_date: from, to_date: to } = checkDateRange(query, { required: true });
  return { from, to };
}

// ── Invoice lines ──────────────────────────────────────────────────────────
// Every invoice line dated in the range, with its returns split into those
// recorded up to the To date and those recorded after it (check 6).
async function loadLines(db, from, to) {
  const [rows] = await db.query(
    `SELECT si.id, si.sale_id, s.invoice_no, DATE_FORMAT(s.date, '%Y-%m-%d') AS sale_date,
            c.name AS customer_name,
            p.company_id, co.name AS company_name, s.salesman_id, e.name AS salesman_name,
            si.qty, si.bonus, si.sale_rate, si.discount_pct, si.tax_pct, si.total,
            CASE WHEN p.tax_applicable <> 0 AND p.sale_tax_pct > 0 THEN p.sale_tax_pct ELSE 0 END AS product_tax_pct,
            si.purchase_rate_snapshot, si.returned_qty, si.recovery_discount,
            COALESCE(ret.ret_amt, 0)  AS return_amount,
            COALESCE(ret.late_amt, 0) AS late_return_amount
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       LEFT JOIN products p ON p.id = si.product_id
       LEFT JOIN companies co ON co.id = p.company_id
       LEFT JOIN employees e ON e.id = s.salesman_id
       LEFT JOIN (
         SELECT ri.sale_item_id,
                SUM(COALESCE(ri.return_amount, 0)) AS ret_amt,
                SUM(CASE WHEN r.date > ? THEN COALESCE(ri.return_amount, 0) ELSE 0 END) AS late_amt
           FROM return_items ri
           JOIN sales s2 ON s2.id = ri.sale_id
           LEFT JOIN recoveries r ON r.id = ri.recovery_id
          WHERE s2.date BETWEEN ? AND ?
          GROUP BY ri.sale_item_id
       ) ret ON ret.sale_item_id = si.id
      WHERE s.date BETWEEN ? AND ?
      ORDER BY s.date, s.id, si.id`,
    [to, from, to, from, to]
  );
  return rows.map(computeLine);
}

/** One invoice line's figures, all in whole paisa. */
function computeLine(r) {
  const qty = parseInt(r.qty || 0, 10) || 0;
  const bonus = parseInt(r.bonus || 0, 10) || 0;
  const returnedQty = parseInt(r.returned_qty || 0, 10) || 0;
  const kept = Math.max(0, qty - returnedQty);
  const totalP = toPaisa(r.total);
  const discPct = parseFloat(r.discount_pct || 0) || 0;
  const taxPct = parseFloat(r.product_tax_pct || 0) || 0;
  const linePct = parseFloat(r.tax_pct || 0) || 0;

  const tradeDiscP = Math.round(qty * toPaisa(r.sale_rate) * discPct / 100);
  const taxOnInvoiceP = Math.round(totalP * taxPct / 100);
  const taxP = qty > 0 ? Math.round(totalP * taxPct * kept / qty / 100) : 0;

  const hasCost = r.purchase_rate_snapshot !== null && r.purchase_rate_snapshot !== undefined;
  const rate4 = hasCost ? toRate4(r.purchase_rate_snapshot) : 0;
  const soldCostP = Math.round(qty * rate4 / 100);
  const bonusCostP = Math.round(bonus * rate4 / 100);
  const returnedCostP = Math.round(returnedQty * rate4 / 100);

  return {
    id: r.id,
    sale_id: r.sale_id,
    invoice_no: r.invoice_no,
    sale_date: r.sale_date,
    customer_name: r.customer_name,
    company_id: r.company_id ?? null,
    company_name: r.company_name ?? null,
    salesman_id: r.salesman_id ?? null,
    salesman_name: r.salesman_name ?? null,
    grossP: totalP + tradeDiscP,
    tradeDiscP,
    returnsP: toPaisa(r.return_amount),
    lateReturnsP: toPaisa(r.late_return_amount),
    recDiscP: toPaisa(r.recovery_discount),
    taxP,
    taxOnInvoiceP,
    soldCostP,
    bonusCostP,
    returnedCostP,
    hasCost,
    // The invoice's own Tax % field (not used by the business): the part of
    // the line total it added.
    lineTaxP: linePct > 0 ? totalP - Math.round(totalP * 100 / (100 + linePct)) : 0,
    totalP,
  };
}

const netSalesP = (x) => x.grossP - x.tradeDiscP - x.returnsP - x.recDiscP - x.taxP;
const costP = (x) => x.soldCostP + x.bonusCostP - x.returnedCostP;

// ── Expenses ───────────────────────────────────────────────────────────────
async function loadExpenses(db, from, to) {
  const [rows] = await db.query(
    `SELECT f.expense_type_id, et.name, COUNT(*) AS entries, SUM(COALESCE(f.amount, 0)) AS amount
       FROM finance f
       LEFT JOIN expense_types et ON et.id = f.expense_type_id
      WHERE f.category = 'Expense' AND f.date BETWEEN ? AND ?
      GROUP BY f.expense_type_id, et.name`,
    [from, to]
  );
  // A type deleted after use leaves its entries without one (ON DELETE SET NULL).
  const typed = rows.filter(r => r.expense_type_id !== null && r.name !== null)
    .map(r => ({ expense_type_id: r.expense_type_id, name: r.name, entries: Number(r.entries), amountP: toPaisa(r.amount) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  const untyped = rows.filter(r => r.expense_type_id === null || r.name === null);
  const lines = [...typed];
  if (untyped.length) {
    lines.push({
      expense_type_id: null,
      name: 'Expenses with no type',
      entries: untyped.reduce((s, r) => s + Number(r.entries), 0),
      amountP: untyped.reduce((s, r) => s + toPaisa(r.amount), 0),
    });
  }
  return lines;
}

// ── Invoices whose own records disagree ────────────────────────────────────
// The statement is built from invoice lines and returned items. An invoice
// whose header totals disagree with those (legacy data, or a recovery saved
// half-way) shows different figures in the Sales Report, Recovery Report and
// customer ledger, so it is listed for correction. Rules, per invoice:
//   lines     SUM(sale_items.total)            = sales.total_amount
//   returns   SUM(return_items.return_amount)  = sales.total_return_amount
//   balance   total − discount − returns       = sales.net_collectible
//   overpaid  sales.total_recovered            ≤ sales.net_collectible
async function loadRecordProblems(db, from, to) {
  const [rows] = await db.query(
    `SELECT s.id AS sale_id, s.total_amount, s.total_discount, s.total_return_amount,
            s.net_collectible, s.total_recovered,
            COALESCE(li.lines_total, 0) AS lines_total, COALESCE(ri.items_return, 0) AS items_return
       FROM sales s
       LEFT JOIN (SELECT sale_id, SUM(total) AS lines_total FROM sale_items GROUP BY sale_id) li ON li.sale_id = s.id
       LEFT JOIN (SELECT sale_id, SUM(COALESCE(return_amount, 0)) AS items_return FROM return_items GROUP BY sale_id) ri
              ON ri.sale_id = s.id
      WHERE s.date BETWEEN ? AND ?
        AND (ABS(COALESCE(li.lines_total, 0) - s.total_amount) > 0.005
          OR ABS(COALESCE(ri.items_return, 0) - s.total_return_amount) > 0.005
          OR ABS(s.total_amount - s.total_discount - s.total_return_amount - s.net_collectible) > 0.005
          OR s.total_recovered - s.net_collectible > 0.005)`,
    [from, to]
  );
  return rows.map(r => {
    const P = (v) => toPaisa(v);
    const problems = [];
    if (P(r.lines_total) !== P(r.total_amount)) {
      problems.push(`lines add up to ${fmt(r.lines_total)} but the invoice total is ${fmt(r.total_amount)}`);
    }
    if (P(r.items_return) !== P(r.total_return_amount)) {
      problems.push(`returned items are worth ${fmt(r.items_return)} but its recoveries record returns of ${fmt(r.total_return_amount)}`);
    }
    if (P(r.total_amount) - P(r.total_discount) - P(r.total_return_amount) !== P(r.net_collectible)) {
      problems.push(`collectible is ${fmt(r.net_collectible)} but total − discount − returns is ${fmt(rupees(P(r.total_amount) - P(r.total_discount) - P(r.total_return_amount)))}`);
    }
    if (P(r.total_recovered) > P(r.net_collectible)) {
      problems.push(`${fmt(r.total_recovered)} was collected against ${fmt(r.net_collectible)} owed`);
    }
    return { sale_id: r.sale_id, problems };
  });
}

// ── Independent cross-checks ───────────────────────────────────────────────
// Worked out in SQL the way the Profit Report and the Tax Ledger do, NOT from
// the per-line figures above, so a mistake in either path shows up.
async function loadCrossChecks(db, from, to) {
  const [[report]] = await db.query(
    `SELECT COALESCE(SUM(si.total - si.recovery_discount - COALESCE(ret.ret_amt, 0)), 0) AS revenue,
            COALESCE(SUM((COALESCE(si.qty, 0) + COALESCE(si.bonus, 0) - COALESCE(si.returned_qty, 0))
                         * COALESCE(si.purchase_rate_snapshot, 0)), 0) AS cogs
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       LEFT JOIN (
         SELECT sale_item_id, SUM(COALESCE(return_amount, 0)) AS ret_amt
           FROM return_items GROUP BY sale_item_id
       ) ret ON ret.sale_item_id = si.id
      WHERE s.date BETWEEN ? AND ?`,
    [from, to]
  );
  const [[ledger]] = await db.query(
    `SELECT COALESCE(SUM(tl.tax_amount), 0) AS tax, COUNT(*) AS entries
       FROM tax_ledger tl JOIN sales s ON s.id = tl.sale_id
      WHERE s.date BETWEEN ? AND ?`,
    [from, to]
  );
  const [[lateDisc]] = await db.query(
    `SELECT COALESCE(SUM(r.total_discount), 0) AS amount
       FROM recoveries r JOIN sales s ON s.id = r.sale_id
      WHERE s.date BETWEEN ? AND ? AND r.date > ?`,
    [from, to, to]
  );
  return {
    reportRevenueP: toPaisa(report.revenue),
    reportCogsP: toPaisa(report.cogs),
    ledgerTaxP: toPaisa(ledger.tax),
    ledgerEntries: Number(ledger.entries),
    lateDiscP: toPaisa(lateDisc.amount),
  };
}

const sum = (rows, fn) => rows.reduce((s, x) => s + fn(x), 0);
const pctOf = (p, baseP) => (baseP > 0 ? Math.round((p / baseP) * 1000) / 10 : null);

// ── The statement ──────────────────────────────────────────────────────────
async function buildProfitLoss(db, { from, to }) {
  const [lines, expenses, cross, recordProblems] = await Promise.all([
    loadLines(db, from, to), loadExpenses(db, from, to), loadCrossChecks(db, from, to), loadRecordProblems(db, from, to),
  ]);

  const grossP = sum(lines, x => x.grossP);
  const tradeDiscP = sum(lines, x => x.tradeDiscP);
  const returnsP = sum(lines, x => x.returnsP);
  const recDiscP = sum(lines, x => x.recDiscP);
  const taxP = sum(lines, x => x.taxP);
  const netP = grossP - tradeDiscP - returnsP - recDiscP - taxP;

  const soldCostP = sum(lines, x => x.soldCostP);
  const bonusCostP = sum(lines, x => x.bonusCostP);
  const returnedCostP = sum(lines, x => x.returnedCostP);
  const cosP = soldCostP + bonusCostP - returnedCostP;
  const gpP = netP - cosP;

  const expensesP = sum(expenses, x => x.amountP);
  const netProfitP = gpP - expensesP;

  // ── Checks ──
  const n = lines.length;
  const missing = lines.filter(x => !x.hasCost);
  const lineTax = lines.filter(x => x.lineTaxP !== 0);
  const lateP = sum(lines, x => x.lateReturnsP) + cross.lateDiscP;
  const untyped = expenses.find(x => x.expense_type_id === null);
  const taxOnInvoicesP = sum(lines, x => x.taxOnInvoiceP);

  const revenueDiffP = (netP + taxP) - cross.reportRevenueP;
  // Each line rounds three cost figures, so the per-line total may differ
  // from the one-step SQL figure by up to 1.5 paisa per line.
  const costDiffP = cosP - cross.reportCogsP;
  const costTolP = Math.ceil(n * 1.5);
  const taxDiffP = taxOnInvoicesP - cross.ledgerTaxP;
  const taxTolP = n;

  const checks = [
    {
      key: 'revenue',
      topic: 'Agreement with the Profit Report',
      ok: revenueDiffP === 0,
      title: 'Net sales + sales tax agree with the Profit Report and Sale Summary',
      detail: revenueDiffP === 0
        ? `Both PKR ${fmt(rupees(netP + taxP))}.`
        : `This statement: PKR ${fmt(rupees(netP + taxP))}. Profit Report: PKR ${fmt(rupees(cross.reportRevenueP))}. Difference PKR ${fmt(rupees(revenueDiffP))}.`,
    },
    {
      key: 'cost',
      topic: 'Cost of sales vs the Profit Report',
      ok: Math.abs(costDiffP) <= costTolP,
      title: 'Cost of sales agrees with the Profit Report',
      detail: Math.abs(costDiffP) <= costTolP
        ? (costDiffP === 0 ? `Both PKR ${fmt(rupees(cosP))}.` : `Within rounding (PKR ${fmt(rupees(costDiffP))} over ${n} lines).`)
        : `This statement: PKR ${fmt(rupees(cosP))}. Profit Report: PKR ${fmt(rupees(cross.reportCogsP))}. Difference PKR ${fmt(rupees(costDiffP))}.`,
    },
    {
      key: 'tax_ledger',
      topic: 'Sales tax vs the Tax Ledger',
      ok: Math.abs(taxDiffP) <= taxTolP,
      title: 'Sales tax before returns agrees with the Tax Ledger',
      detail: Math.abs(taxDiffP) <= taxTolP
        ? `PKR ${fmt(rupees(taxOnInvoicesP))}${taxDiffP === 0 ? ' in both.' : ' (within rounding).'}`
        : `This statement: PKR ${fmt(rupees(taxOnInvoicesP))}. Tax Ledger: PKR ${fmt(rupees(cross.ledgerTaxP))}. Difference PKR ${fmt(rupees(taxDiffP))}. This usually means a product's tax % was changed after these sales; the statement uses the current tax %.`,
    },
    {
      key: 'missing_cost',
      topic: 'Lines without a cost',
      ok: missing.length === 0,
      title: 'Every invoice line has a cost',
      detail: missing.length === 0 ? 'No line is missing its cost.'
        : `${count(missing.length, 'line')} (sales of PKR ${fmt(rupees(sum(missing, x => x.totalP)))}) ${missing.length === 1 ? 'has' : 'have'} no recorded cost, so ${missing.length === 1 ? 'its' : 'their'} cost counts as 0 and gross profit is overstated.`,
      details: missing.length ? 'missing_cost' : null,
    },
    {
      key: 'line_tax',
      topic: 'Invoice Tax % field',
      ok: lineTax.length === 0,
      title: "No invoice line uses the invoice's own Tax % field",
      detail: lineTax.length === 0 ? 'None does.'
        : `${count(lineTax.length, 'line')} ${lineTax.length === 1 ? 'adds' : 'add'} PKR ${fmt(rupees(sum(lineTax, x => x.lineTaxP)))} through the invoice Tax % field. That amount sits inside Gross sales.`,
      details: lineTax.length ? 'line_tax' : null,
    },
    {
      key: 'late',
      topic: 'Recorded after the period',
      ok: lateP === 0,
      title: 'Returns and recovery discounts recorded after the To date',
      detail: lateP === 0 ? 'None. These figures will not change unless more are recorded.'
        : `PKR ${fmt(rupees(lateP))} was recorded after ${dmy(to)} against invoices in this period. It is included above, so this period's figures changed after it ended.`,
      details: lateP ? 'late' : null,
    },
    {
      key: 'records',
      topic: 'Invoices whose records disagree',
      ok: recordProblems.length === 0,
      title: "Every invoice's recovery records agree with its lines and returned items",
      detail: recordProblems.length === 0 ? 'They all do.'
        : `${count(recordProblems.length, 'invoice')} ${recordProblems.length === 1 ? 'has' : 'have'} totals that disagree (for example returned items that their recoveries do not record, or more collected than owed). This statement and the Sales Report follow the invoice lines and returned items; the Recovery Report and customer ledger may show ${recordProblems.length === 1 ? 'it' : 'them'} differently until ${recordProblems.length === 1 ? 'it is' : 'they are'} corrected.`,
      details: recordProblems.length ? 'records' : null,
    },
    {
      key: 'untyped',
      topic: 'Expenses without a type',
      ok: !untyped,
      title: 'Every expense has an expense type',
      detail: !untyped ? 'All do.'
        : `${count(untyped.entries, 'entry', 'entries')} (PKR ${fmt(rupees(untyped.amountP))}) ${untyped.entries === 1 ? 'has' : 'have'} no expense type.`,
      details: untyped ? 'untyped' : null,
    },
  ];

  const pct = (p) => pctOf(p, netP);
  return {
    from_date: from,
    to_date: to,
    generated_at: new Date().toISOString(),
    invoices: new Set(lines.map(x => x.sale_id)).size,
    invoice_lines: n,
    revenue: {
      gross_sales: rupees(grossP),
      trade_discounts: rupees(tradeDiscP),
      sales_returns: rupees(returnsP),
      recovery_discounts: rupees(recDiscP),
      sales_tax: rupees(taxP),
      net_sales: rupees(netP),
    },
    cost_of_sales: {
      goods_sold: rupees(soldCostP),
      bonus_units: rupees(bonusCostP),
      goods_returned: rupees(returnedCostP),
      total: rupees(cosP),
    },
    gross_profit: rupees(gpP),
    expenses: {
      lines: expenses.map(x => ({ expense_type_id: x.expense_type_id, name: x.name, entries: x.entries, amount: rupees(x.amountP) })),
      total: rupees(expensesP),
    },
    net_profit: rupees(netProfitP),
    percent_of_net_sales: {
      net_sales: netP > 0 ? 100 : null,
      cost_of_sales: pct(cosP),
      gross_profit: pct(gpP),
      expenses: pct(expensesP),
      net_profit: pct(netProfitP),
    },
    checks,
  };
}

// ── Details: the invoices behind the sales and cost lines ──────────────────
// `only`: missing_cost | line_tax | late | records — the invoices a check
// points at.
async function profitLossInvoices(db, { from, to }, only) {
  const lines = await loadLines(db, from, to);
  const [lateDisc] = await db.query(
    `SELECT r.sale_id, SUM(r.total_discount) AS amount
       FROM recoveries r JOIN sales s ON s.id = r.sale_id
      WHERE s.date BETWEEN ? AND ? AND r.date > ?
      GROUP BY r.sale_id`,
    [from, to, to]
  );
  const lateDiscBySale = new Map(lateDisc.map(r => [r.sale_id, toPaisa(r.amount)]));

  const bySale = new Map();
  for (const x of lines) {
    if (!bySale.has(x.sale_id)) {
      bySale.set(x.sale_id, {
        sale_id: x.sale_id, invoice_no: x.invoice_no, date: x.sale_date, customer_name: x.customer_name,
        grossP: 0, tradeDiscP: 0, returnsP: 0, recDiscP: 0, taxP: 0, cosP: 0,
        missingCostLines: 0, lineTaxP: 0, lateP: lateDiscBySale.get(x.sale_id) || 0,
      });
    }
    const inv = bySale.get(x.sale_id);
    inv.grossP += x.grossP;
    inv.tradeDiscP += x.tradeDiscP;
    inv.returnsP += x.returnsP;
    inv.recDiscP += x.recDiscP;
    inv.taxP += x.taxP;
    inv.cosP += costP(x);
    inv.lineTaxP += x.lineTaxP;
    inv.lateP += x.lateReturnsP;
    if (!x.hasCost) inv.missingCostLines += 1;
  }

  let rows = [...bySale.values()];
  if (only === 'records') {
    const problems = new Map((await loadRecordProblems(db, from, to)).map(p => [p.sale_id, p.problems]));
    rows = rows.filter(r => problems.has(r.sale_id)).map(r => ({ ...r, problem: problems.get(r.sale_id).join('; ') }));
  } else if (only === 'missing_cost') rows = rows.filter(r => r.missingCostLines > 0);
  else if (only === 'line_tax') rows = rows.filter(r => r.lineTaxP !== 0);
  else if (only === 'late') rows = rows.filter(r => r.lateP !== 0);
  else if (only) throw badRequest('Unknown details filter.');

  return rows.map(r => {
    const netP = r.grossP - r.tradeDiscP - r.returnsP - r.recDiscP - r.taxP;
    return {
      sale_id: r.sale_id,
      invoice_no: r.invoice_no,
      date: r.date,
      customer_name: r.customer_name,
      gross_sales: rupees(r.grossP),
      trade_discounts: rupees(r.tradeDiscP),
      sales_returns: rupees(r.returnsP),
      recovery_discounts: rupees(r.recDiscP),
      sales_tax: rupees(r.taxP),
      net_sales: rupees(netP),
      cost_of_sales: rupees(r.cosP),
      gross_profit: rupees(netP - r.cosP),
      missing_cost_lines: r.missingCostLines,
      line_tax: rupees(r.lineTaxP),
      late_activity: rupees(r.lateP),
      ...(r.problem ? { problem: r.problem } : {}),
    };
  });
}

// ── Gross profit by company or by salesman ─────────────────────────────────
// The statement's Net sales, Cost of sales and Gross profit split by the
// product's company or the invoice's salesman, from the same per-line
// figures, so the groups always add up to the statement exactly. Operating
// expenses are not spread over groups, so this view stops at gross profit.
// `entityIds` narrows the rows; share_pct is always of the whole company's
// net sales for the range.
async function profitLossSegments(db, { from, to }, groupBy, entityIds = []) {
  if (!['company', 'salesman'].includes(groupBy)) throw badRequest('Group by company or salesman.');
  const lines = await loadLines(db, from, to);
  const keep = new Set(entityIds.map(String));
  const allNetP = sum(lines, netSalesP);

  const groups = new Map();
  const shownSales = new Set();
  for (const x of lines) {
    const id = groupBy === 'company' ? x.company_id : x.salesman_id;
    if (keep.size && !keep.has(String(id))) continue;
    shownSales.add(x.sale_id);
    const key = id === null ? '' : String(id);
    if (!groups.has(key)) {
      groups.set(key, {
        id, name: groupBy === 'company' ? x.company_name : x.salesman_name,
        sales: new Set(), netP: 0, cosP: 0, missing: 0,
      });
    }
    const g = groups.get(key);
    g.sales.add(x.sale_id);
    g.netP += netSalesP(x);
    g.cosP += costP(x);
    if (!x.hasCost) g.missing += 1;
  }

  const none = groupBy === 'company' ? 'No company' : 'No salesman';
  const rows = [...groups.values()]
    .sort((a, b) => (a.name === null) - (b.name === null)
      || String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }))
    .map(g => ({
      group_id: g.id,
      group_name: g.name || none,
      invoices: g.sales.size,
      net_sales: rupees(g.netP),
      cost_of_sales: rupees(g.cosP),
      gross_profit: rupees(g.netP - g.cosP),
      margin_pct: pctOf(g.netP - g.cosP, g.netP),
      share_pct: pctOf(g.netP, allNetP),
      missing_cost_lines: g.missing,
    }));
  const netP = sum([...groups.values()], g => g.netP);
  const cosP = sum([...groups.values()], g => g.cosP);
  return {
    from_date: from,
    to_date: to,
    group_by: groupBy,
    generated_at: new Date().toISOString(),
    rows,
    totals: {
      invoices: shownSales.size,
      net_sales: rupees(netP),
      cost_of_sales: rupees(cosP),
      gross_profit: rupees(netP - cosP),
      margin_pct: pctOf(netP - cosP, netP),
      share_pct: pctOf(netP, allNetP),
      missing_cost_lines: sum([...groups.values()], g => g.missing),
    },
  };
}

// ── Details: the entries behind one expense line ───────────────────────────
// typeId: an expense type id, or 'none' for entries with no type.
async function profitLossExpenses(db, { from, to }, typeId) {
  const none = typeId === 'none' || typeId === '' || typeId === undefined || typeId === null;
  if (!none && !/^\d+$/.test(String(typeId))) throw badRequest('Unknown expense type.');
  const [rows] = await db.query(
    `SELECT f.id, DATE_FORMAT(f.date, '%Y-%m-%d') AS date, f.description, f.amount,
            et.name AS expense_type_name, f.payroll_run_id
       FROM finance f
       LEFT JOIN expense_types et ON et.id = f.expense_type_id
      WHERE f.category = 'Expense' AND f.date BETWEEN ? AND ?
        AND ${none ? '(f.expense_type_id IS NULL OR et.id IS NULL)' : 'f.expense_type_id = ?'}
      ORDER BY f.date, f.id`,
    none ? [from, to] : [from, to, Number(typeId)]
  );
  return rows.map(r => ({
    id: r.id,
    date: r.date,
    description: r.description,
    expense_type_name: r.expense_type_name,
    from_pay_run: r.payroll_run_id !== null && r.payroll_run_id !== undefined,
    amount: rupees(toPaisa(r.amount)),
  }));
}

// ── Formatting shared with the PDF ─────────────────────────────────────────
function fmt(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
/** 'YYYY-MM-DD' → 'DD/MM/YYYY' (the app's date format). */
function dmy(d) {
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
}
function count(n, one, many = `${one}s`) {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

module.exports = {
  checkDateRange,
  parseRange,
  buildProfitLoss,
  profitLossInvoices,
  profitLossExpenses,
  profitLossSegments,
  fmt,
  // exported for tests
  computeLine,
};
