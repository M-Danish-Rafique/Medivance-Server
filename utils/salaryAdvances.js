const { todayPKT } = require('./dateUtils');
const { monthBounds } = require('./payrollRun');

// ─── Advance salary ────────────────────────────────────────────────────────
// Shared by routes/hrEmployees.js (recording / removing an advance) and
// routes/salarySlips.js (deducting it), so both sides agree on which month an
// advance belongs to and on what a payslip's advance figure is.
//
// An advance is part of a month's salary paid early — not a loan. It is
// recorded against the PAY PERIOD it will be taken from:
//
//   the current PKT month, unless that month's Pay Run is already closed,
//   in which case the next month (product decision 2026-09-30 — runs are
//   often closed a few days before the month ends).
//
// That month's payslip deducts the SUM of its advances, always in full. The
// figure is never taken from a request body and cannot be edited on the
// payslip:
//
//   Net salary  = gross earnings - deductions
//   Net payable = net salary - advance            (salary_slips.net_pay)
//
// Net payable can never go below zero. An advance may be recorded or removed
// only while its month's Pay Run is not closed; when that month already has a
// payslip (run still open) the payslip is updated in the same transaction.
//
// Lock order, shared with the payslip writes so the two can never deadlock:
//   payroll run (shared) -> hr_employees row (exclusive) -> salary slip -> loans
//
// Who sees salary figures (product decision 2026-11-16). Advances are recorded
// from two places: the employee's HR profile, and the Advance Salary screen,
// which an operator without HR access can be given (perm_hr_advances) so they
// can record advances without learning what anyone is paid. Everything here
// that can quote a salary takes `revealSalary`:
//   true  - HR (Employees or Payroll access, or admin). Figures are quoted,
//           and an advance above the monthly NET salary is only warned about:
//           HR can see whether a deduction can be cut to make room.
//   false - the operator. No salary figure is ever quoted, and an advance
//           above the net salary is refused: the operator cannot see the
//           salary, so cannot make that call. HR can still record it.
//
// Every write to salary_advances happens under that employee-row lock, and
// every read of them inside a write transaction is a LOCKING read (`lock`).
// That matters under REPEATABLE READ: a plain SELECT reads the snapshot taken
// at the transaction's first plain read, which may predate the lock wait, and
// would silently miss an advance committed meanwhile (caught in testing: a
// payslip saved in parallel with advances ended out of step with them).

const PAISA = 0.005;

function money(value) {
  return Math.round((parseFloat(value) || 0) * 100) / 100;
}

/** 60000 -> "PKR 60,000.00". Every amount in an operator-facing message uses it. */
function fmtPKR(value) {
  return `PKR ${money(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// mysql2 usually hands back a parsed object for a JSON column, but a string
// slips through on some driver/server combinations — accept both.
function parseJsonColumn(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; }
    catch { return []; }
  }
  return [];
}

function sumLines(lines) {
  return money(lines.reduce((total, line) => total + (parseFloat(line.amount) || 0), 0));
}

/** "2026-09" -> "2026-10", "2026-12" -> "2027-01". Calendar math only. */
function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2026-10" -> "October 2026" — these strings are shown to the operator. */
function monthLabel(month) {
  const [year, mm] = String(month).split('-');
  return `${MONTH_NAMES[Number(mm) - 1] || mm} ${year}`;
}

async function loadRunStatus(conn, month, { lock = false } = {}) {
  const [[run]] = await conn.query(
    `SELECT id, status FROM payroll_runs WHERE month = ?${lock ? ' LOCK IN SHARE MODE' : ''}`,
    [month]
  );
  return run || null;
}

// Which pay period a NEW advance recorded today is deducted from.
// With `lock` the run rows are read with share locks, so this never opens the
// transaction's snapshot ahead of the employee lock (see the header).
// Returns { month, rolledForward, closedMonth } or { error }.
async function resolveAdvanceMonth(conn, { lock = false } = {}) {
  const current = todayPKT().slice(0, 7);
  const currentRun = await loadRunStatus(conn, current, { lock });
  if (!currentRun || currentRun.status !== 'Completed') {
    return { month: current, rolledForward: false, closedMonth: null };
  }

  const next = nextMonth(current);
  const nextRun = await loadRunStatus(conn, next, { lock });
  if (nextRun && nextRun.status === 'Completed') {
    // Not reachable through the UI (a run can only be started for a month
    // that has begun), but refuse rather than record into a frozen month.
    return {
      error: `The Pay Runs for ${monthLabel(current)} and ${monthLabel(next)} are both closed. Advance salary cannot be recorded.`,
    };
  }
  return { month: next, rolledForward: true, closedMonth: current };
}

/**
 * Total advance taken against `month`. Pass `lock` inside a write
 * transaction: the locking read always sees the latest committed rows.
 */
async function sumAdvances(conn, employeeId, month, { lock = false } = {}) {
  const [[row]] = await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM salary_advances
      WHERE employee_id = ? AND month = ?${lock ? ' FOR SHARE' : ''}`,
    [employeeId, month]
  );
  return money(row.total);
}

/** The month's advances as individual entries, oldest first. `lock` as above. */
async function listAdvances(conn, employeeId, month, { lock = false } = {}) {
  const [rows] = await conn.query(`
    SELECT id, amount, note, DATE_FORMAT(date_given, '%Y-%m-%d') AS date_given
      FROM salary_advances
     WHERE employee_id = ? AND month = ?
     ORDER BY date_given, id${lock ? ' FOR SHARE' : ''}
  `, [employeeId, month]);
  return rows.map(row => ({ ...row, amount: money(row.amount) }));
}

/** Live salary structure totals — the "by default" figures an advance is judged against. */
async function loadStructureTotals(conn, employeeId) {
  const [[row]] = await conn.query(`
    SELECT COALESCE(SUM(CASE WHEN type = 'Earning'   THEN amount ELSE 0 END), 0) AS gross,
           COALESCE(SUM(CASE WHEN type = 'Deduction' THEN amount ELSE 0 END), 0) AS deductions
      FROM salary_components
     WHERE employee_id = ?
  `, [employeeId]);
  const gross = money(row.gross);
  const deductions = money(row.deductions);
  return { gross, deductions, net: money(gross - deductions) };
}

/** A saved payslip's figures, recomputed from its own JSON snapshot. */
function slipTotals(slip, advanceAmount = slip.advance_amount) {
  const earnings   = sumLines(parseJsonColumn(slip.earnings_json));
  const deductions = sumLines(parseJsonColumn(slip.deductions_json));
  const netSalary  = money(earnings - deductions);
  const advance    = money(advanceAmount);
  return {
    total_earnings:   earnings,
    total_deductions: deductions,
    net_salary:       netSalary,
    advance_amount:   advance,
    net_pay:          money(netSalary - advance),
  };
}

// Whether an advance can be taken by this employee against `month`, as a
// sentence the UI can show, or null.
function advanceEligibilityError(employee, month) {
  if (employee.status !== 'Active') {
    return `${employee.name} is inactive. Advance salary can be recorded only for active employees.`;
  }
  const { last } = monthBounds(month);
  if (employee.date_of_joining && employee.date_of_joining > last) {
    return `${employee.name} joins on ${employee.date_of_joining}. There is no ${monthLabel(month)} salary to advance.`;
  }
  return null;
}

// Everything the "Record advance" form needs, and everything POST validates
// against. With `lock`, the run row is share-locked and the employee and slip
// rows are locked for update, in the module's lock order.
//
// Returns { error } or {
//   month, rolled_forward, closed_month, blocked,
//   structure: { gross, deductions, net },
//   month_total, advances[],
//   slip: null | { id, total_earnings, total_deductions, net_salary, advance_amount, net_pay }
// }
async function loadAdvanceContext(conn, employeeId, { lock = false } = {}) {
  const resolved = await resolveAdvanceMonth(conn, { lock });
  if (resolved.error) return { error: { status: 409, body: { message: resolved.error } } };
  const { month } = resolved;

  if (lock) {
    const run = await loadRunStatus(conn, month, { lock: true });
    if (run && run.status === 'Completed') {
      return {
        error: {
          status: 409,
          body: {
            code: 'PAYROLL_RUN_COMPLETED',
            message: `The ${monthLabel(month)} Pay Run was closed while this form was open. Open the form again to record the advance against the next month.`,
          },
        },
      };
    }
  }

  const [[employee]] = await conn.query(`
    SELECT id, employee_id, name, status,
           DATE_FORMAT(date_of_joining, '%Y-%m-%d') AS date_of_joining
      FROM hr_employees WHERE id = ?${lock ? ' FOR UPDATE' : ''}
  `, [employeeId]);
  if (!employee) return { error: { status: 404, body: { message: 'Employee not found' } } };

  const [[slip]] = await conn.query(
    `SELECT id, earnings_json, deductions_json, advance_amount
       FROM salary_slips WHERE employee_id = ? AND month = ?${lock ? ' FOR UPDATE' : ''}`,
    [employeeId, month]
  );

  const [structure, advances] = await Promise.all([
    loadStructureTotals(conn, employeeId),
    listAdvances(conn, employeeId, month, { lock }),
  ]);

  return {
    employee,
    month,
    rolled_forward: resolved.rolledForward,
    closed_month: resolved.closedMonth,
    blocked: advanceEligibilityError(employee, month),
    structure,
    month_total: sumLines(advances),
    advances,
    slip: slip ? { id: slip.id, ...slipTotals(slip) } : null,
  };
}

// Re-derive a payslip's advance after an advance was recorded or removed.
// The caller holds the run (shared) and employee locks. Refuses — without
// writing — when the payslip's net payable would go below zero.
//
// Returns { slip: null } | { slip: { id, before, after } } | { error }.
async function syncSlipAdvance(conn, employeeId, month, { revealSalary = true } = {}) {
  const [[slip]] = await conn.query(
    `SELECT id, earnings_json, deductions_json, advance_amount, net_pay
       FROM salary_slips WHERE employee_id = ? AND month = ? FOR UPDATE`,
    [employeeId, month]
  );
  if (!slip) return { slip: null };

  const advance = await sumAdvances(conn, employeeId, month, { lock: true });
  const after = slipTotals(slip, advance);
  if (after.net_pay < -PAISA) {
    return {
      error: {
        status: 400,
        body: {
          field: 'amount',
          code: 'NET_PAYABLE_NEGATIVE',
          message: revealSalary
            ? `The ${monthLabel(month)} payslip is already processed with a net salary of ${fmtPKR(after.net_salary)}. `
              + `Total advances of ${fmtPKR(advance)} would leave a negative net payable. Reduce a deduction on the payslip or record a smaller amount.`
            : `This amount exceeds the employee's advance limit for ${monthLabel(month)}. Record a smaller amount, or ask HR.`,
        },
      },
    };
  }

  await conn.query(
    'UPDATE salary_slips SET advance_amount = ?, net_pay = ? WHERE id = ?',
    [after.advance_amount, after.net_pay, slip.id]
  );
  return {
    slip: {
      id: slip.id,
      before: { advance_amount: money(slip.advance_amount), net_pay: money(slip.net_pay) },
      after:  { advance_amount: after.advance_amount, net_pay: after.net_pay },
    },
  };
}

// ── Recording and removing ────────────────────────────────────────────────
// Shared by routes/hrEmployees.js (the HR profile) and routes/advanceSalary.js
// (the Advance Salary screen), so both apply exactly the same rules. Each runs
// inside the caller's transaction and never commits or rolls back itself:
// on { error } the caller rolls back and answers with error.status/body.

const MAX_AMOUNT = 9999999999.99;

function failure(status, body) {
  return { error: { status, body } };
}

function textOrNull(value) {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

// PKT 'YYYY-MM-DD' strings only; rejects calendar days that do not exist.
function isDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// The most the month's advances may total for an operator who cannot see the
// salary: the processed payslip's net salary, else the structure's net.
// null when there is no salary to judge against at all.
function operatorLimit(context) {
  if (context.slip) return context.slip.net_salary;
  if (context.structure.gross <= 0) return null;
  return context.structure.net;
}

// Why the operator cannot record anything more for this month, or null.
// Shown before they type an amount, so they are not left guessing.
function operatorBlock(context) {
  const { employee, month } = context;
  const limit = operatorLimit(context);
  if (limit === null) {
    return `${employee.name} has no salary set up yet. Ask HR to set it up before recording advance salary.`;
  }
  if (context.month_total - limit > -PAISA) {
    return `${employee.name} has reached the advance limit for ${monthLabel(month)}. Ask HR if more is needed.`;
  }
  return null;
}

/**
 * Whether `amount` more fits the operator's limit for the month, as a short
 * sentence fit to sit under the Amount field, or null. Names no figure: the
 * limit is the salary. Shared by POST and the screen's live check.
 */
function advanceLimitError(context, amount) {
  const blocked = operatorBlock(context);
  if (blocked) return blocked;
  if (money(context.month_total + amount) - operatorLimit(context) > PAISA) {
    return `Exceeds ${context.employee.name}'s advance limit for ${monthLabel(context.month)}.`;
  }
  return null;
}

/**
 * The "Record advance" context as a caller may see it. HR gets the whole
 * context (as GET /hr/employees/:id/advances/context always has). An operator
 * gets no salary figure: no structure, no payslip totals, and the salary-based
 * refusals folded into `blocked`.
 */
function advanceContextFor(context, { revealSalary }) {
  const { employee, structure, slip, ...rest } = context;
  const base = {
    ...rest,
    employee: {
      id: employee.id,
      employee_code: employee.employee_id,
      name: employee.name,
      date_of_joining: employee.date_of_joining,
    },
    slip_processed: !!slip,
  };
  if (revealSalary) return { ...base, structure, slip };
  return { ...base, blocked: context.blocked || operatorBlock(context) };
}

/**
 * Record one advance. Validates `input` ({ amount, date_given?, note? })
 * against the context loaded under lock, inserts, and brings an already
 * processed payslip in step.
 *
 * Returns { error } or { employee, month, amount, audit, response }.
 */
async function recordAdvance(conn, employeeId, input, { userId, revealSalary }) {
  const context = await loadAdvanceContext(conn, employeeId, { lock: true });
  if (context.error) return { error: context.error };
  const { employee, month } = context;
  if (context.blocked) return failure(400, { field: 'amount', message: context.blocked });

  const amount = money(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return failure(400, { field: 'amount', message: 'Enter an amount greater than zero.' });
  }
  if (amount > MAX_AMOUNT) {
    return failure(400, { field: 'amount', message: 'The amount is too large.' });
  }

  const today = todayPKT();
  const rawDate = textOrNull(input.date_given);
  const dateGiven = rawDate ? rawDate.slice(0, 10) : today;
  if (!isDateString(dateGiven)) {
    return failure(400, { field: 'date_given', message: 'Enter a valid date.' });
  }
  if (dateGiven > today) {
    return failure(400, { field: 'date_given', message: 'The date cannot be in the future.' });
  }
  // Only this month's advances are recorded (product decision 2026-11-17):
  // an earlier month is history, viewed but never added to.
  if (dateGiven < `${today.slice(0, 7)}-01`) {
    return failure(400, {
      field: 'date_given',
      message: 'The date must be in this month. Earlier months cannot take new advances.',
    });
  }
  if (employee.date_of_joining && dateGiven < employee.date_of_joining) {
    return failure(400, {
      field: 'date_given',
      message: `The date cannot be before ${employee.name} joined (${employee.date_of_joining}).`,
    });
  }

  const note = textOrNull(input.note);
  if (note && note.length > 200) {
    return failure(400, { field: 'note', message: 'The note must be 200 characters or fewer.' });
  }

  const monthTotal = money(context.month_total + amount);

  if (revealSalary) {
    // Without a payslip yet, the live structure is the only yardstick. Above
    // its gross the advance could never be taken from one payslip, and the
    // month's Pay Run could then never close. (With a payslip, the stricter
    // net-payable check in syncSlipAdvance applies instead.)
    if (!context.slip) {
      if (context.structure.gross <= 0) {
        return failure(400, {
          field: 'amount',
          message: `${employee.name} has no salary structure. Set up their earnings under Compensation before recording advance salary.`,
        });
      }
      if (monthTotal - context.structure.gross > PAISA) {
        return failure(400, {
          field: 'amount',
          message: `Total advances for ${monthLabel(month)} would be ${fmtPKR(monthTotal)}, which exceeds the gross monthly salary of ${fmtPKR(context.structure.gross)}. Reduce the amount or record the balance as a loan.`,
        });
      }
    }
  } else {
    // The operator is held to the net salary (see the header), and told so
    // without the figure. Their own month total is not a secret: they see
    // every advance on the screen.
    const overLimit = advanceLimitError(context, amount);
    if (overLimit) return failure(400, { field: 'amount', code: 'ADVANCE_OVER_LIMIT', message: overLimit });
  }

  const [result] = await conn.query(
    'INSERT INTO salary_advances (employee_id, month, amount, date_given, note, created_by) VALUES (?,?,?,?,?,?)',
    [employee.id, month, amount, dateGiven, note, userId || null]
  );

  const sync = await syncSlipAdvance(conn, employee.id, month, { revealSalary });
  if (sync.error) return { error: sync.error };

  return {
    employee,
    month,
    amount,
    audit: `Advance of ${amount} for ${monthLabel(month)} recorded for ${employee.employee_id} (${employee.name})`
      + (sync.slip ? ` — payslip net payable ${sync.slip.before.net_pay} -> ${sync.slip.after.net_pay}` : ''),
    response: {
      id: result.insertId,
      month,
      amount,
      date_given: dateGiven,
      note,
      month_total: monthTotal,
      // Informational only — the save went through. Never sent to an
      // operator: it would say where the net salary lies.
      exceeds_net_salary: revealSalary
        ? !context.slip && monthTotal - context.structure.net > PAISA
        : undefined,
      slip_updated: revealSalary
        ? sync.slip
        : (sync.slip ? { id: sync.slip.id } : null),
    },
  };
}

/**
 * Read an advance BEFORE the removing transaction starts, so no plain read
 * fixes the snapshot ahead of the lock waits (see the header). The row is not
 * locked here — locking it ahead of the employee row would invert the lock
 * order — so removeAdvance re-checks that it still exists. With `employeeId`
 * the advance must belong to that employee.
 */
async function findAdvance(conn, advanceId, employeeId = null) {
  const [[advance]] = await conn.query(
    `SELECT id, employee_id, month, amount, created_by FROM salary_advances WHERE id = ?${employeeId === null ? '' : ' AND employee_id = ?'}`,
    employeeId === null ? [advanceId] : [advanceId, employeeId]
  );
  return advance || null;
}

/**
 * Remove an advance read by findAdvance, inside the caller's transaction.
 * Allowed only while its month's Pay Run is not closed; a processed payslip is
 * brought in step. Removing only ever raises net payable, so the payslip's own
 * check cannot fail here.
 *
 * Returns { error } or { employee, slip, audit }.
 */
async function removeAdvance(conn, advance) {
  const run = await loadRunStatus(conn, advance.month, { lock: true });
  if (run && run.status === 'Completed') {
    return failure(409, {
      code: 'PAYROLL_RUN_COMPLETED',
      message: `The ${monthLabel(advance.month)} Pay Run is closed. This advance salary is part of a final payslip and cannot be removed.`,
    });
  }

  const [[employee]] = await conn.query(
    'SELECT id, employee_id, name FROM hr_employees WHERE id = ? FOR UPDATE',
    [advance.employee_id]
  );

  const [deleted] = await conn.query('DELETE FROM salary_advances WHERE id = ?', [advance.id]);
  if (deleted.affectedRows === 0) {
    return failure(404, { message: 'This advance salary has already been removed.' });
  }

  const sync = await syncSlipAdvance(conn, advance.employee_id, advance.month);
  if (sync.error) return { error: sync.error };

  return {
    employee,
    slip: sync.slip,
    audit: `Removed advance of ${money(advance.amount)} for ${monthLabel(advance.month)} from ${employee.employee_id} (${employee.name})`
      + (sync.slip ? ` — payslip net payable ${sync.slip.before.net_pay} -> ${sync.slip.after.net_pay}` : ''),
  };
}

module.exports = {
  PAISA,
  fmtPKR,
  nextMonth,
  monthLabel,
  resolveAdvanceMonth,
  sumAdvances,
  listAdvances,
  loadStructureTotals,
  loadAdvanceContext,
  syncSlipAdvance,
  advanceEligibilityError,
  advanceContextFor,
  advanceLimitError,
  recordAdvance,
  findAdvance,
  removeAdvance,
};
