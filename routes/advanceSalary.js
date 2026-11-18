const express = require('express');
const router  = express.Router();
const db      = require('../config/db');
const auth    = require('../middleware/auth');
const { logAudit } = require('../middleware/auditLog');
const requirePermission = require('../middleware/requirePermission');
const { todayPKT } = require('../utils/dateUtils');
const {
  resolveAdvanceMonth, loadAdvanceContext, advanceEligibilityError, advanceContextFor,
  advanceLimitError, recordAdvance, findAdvance, removeAdvance,
} = require('../utils/salaryAdvances');

// ─── Advance Salary screen ─────────────────────────────────────────────────
// One place to record and review advance salary for every employee, for the
// operator who hands it out (usually whoever marks attendance) without giving
// them the HR profile, which carries salaries, CNICs and bank details.
//
// The rules are the HR profile's own (utils/salaryAdvances.js); this router
// only decides who sees what:
//
//   Screen access     perm_hr_advances, or perm_hr_employees (HR already
//                     records advances on the profile). Admin always.
//   Salary figures    never, for anyone, admin included (product decision
//                     2026-11-16/17: whoever records an advance does not see
//                     the salary). Every user here is held to the employee's
//                     net salary for the month and told only "exceeds the
//                     advance limit". HR who must go above it uses the
//                     employee's HR profile, which shows the figures.
//   Removing          any advance with perm_hr_employees (or admin); without
//                     it, only the advances the user recorded themselves.
//                     Either way only while the month's Pay Run is open.
//
// Denials answer 400 + code, never 403: the client logs out on any 403
// (middleware/requirePermission.js).

const perm = requirePermission.any(['perm_hr_advances', 'perm_hr_employees'], 'Advance Salary');

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
// How many past pay periods the period picker offers.
const MONTHS_LISTED = 36;

function money(value) {
  return Math.round((parseFloat(value) || 0) * 100) / 100;
}

function parseId(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 && String(n) === String(value).trim() ? n : null;
}

// What this user may do beyond recording: requirePermission has already let
// them in. Only HR (and admin) may remove an advance someone else recorded.
async function loadAccess(req) {
  if (req.user.role === 'admin') return { removeAny: true };
  const [[row]] = await db.query(
    'SELECT perm_hr_employees FROM user_permissions WHERE user_id = ?',
    [req.user.id]
  );
  return { removeAny: !!(row && row.perm_hr_employees) };
}

// ── GET / ?month=YYYY-MM — the register for one pay period ────────────────
// `open_period` is where an advance recorded NOW goes (the current month, or
// the next once the current month's Pay Run is closed); `month` is the period
// being viewed, the open one by default. For the open period every active
// employee is listed, so anyone can be given an advance; for any other period
// only the employees who took one.
router.get('/', auth, perm, async (req, res) => {
  try {
    const access = await loadAccess(req);

    const resolved = await resolveAdvanceMonth(db);
    const openMonth = resolved.error ? null : resolved.month;
    const requested = String(req.query.month || '');
    const month = MONTH_PATTERN.test(requested) ? requested : (openMonth || todayPKT().slice(0, 7));

    const [monthRows] = await db.query(`
      SELECT month, COUNT(*) AS entries, COALESCE(SUM(amount), 0) AS total
        FROM salary_advances
       GROUP BY month
       ORDER BY month DESC
       LIMIT ?
    `, [MONTHS_LISTED]);

    // The open and the viewed period are always offered, even with nothing
    // recorded in them yet.
    const months = monthRows.map(row => ({ month: row.month, entries: Number(row.entries), total: money(row.total) }));
    for (const extra of [openMonth, month]) {
      if (extra && !months.some(m => m.month === extra)) months.push({ month: extra, entries: 0, total: 0 });
    }
    months.sort((a, b) => b.month.localeCompare(a.month));

    const [runRows] = await db.query(
      'SELECT month, status FROM payroll_runs WHERE month IN (?)',
      [months.map(m => m.month)]
    );
    const runStatus = new Map(runRows.map(row => [row.month, row.status]));
    for (const m of months) m.run_status = runStatus.get(m.month) || null;
    const locked = runStatus.get(month) === 'Completed';

    const [entryRows] = await db.query(`
      SELECT a.id, a.employee_id, a.amount, a.note, a.created_by, a.created_at,
             DATE_FORMAT(a.date_given, '%Y-%m-%d') AS date_given,
             e.employee_id AS employee_code, e.name AS employee_name, e.status AS employee_status,
             dep.name AS department_name,
             des.name AS designation_name,
             u.full_name AS created_by_name,
             s.id AS slip_id
        FROM salary_advances a
        JOIN hr_employees e   ON e.id   = a.employee_id
        JOIN departments  dep ON dep.id = e.department_id
        JOIN designations des ON des.id = e.designation_id
        LEFT JOIN users        u ON u.id = a.created_by
        LEFT JOIN salary_slips s ON s.employee_id = a.employee_id AND s.month = a.month
       WHERE a.month = ?
       ORDER BY a.date_given DESC, a.id DESC
    `, [month]);

    const entries = entryRows.map(row => {
      const own = row.created_by !== null && Number(row.created_by) === Number(req.user.id);
      return {
        ...row,
        amount: money(row.amount),
        locked,
        // Why the remove action is unavailable, or null when it is available.
        remove_blocked: locked
          ? 'Part of a closed Pay Run'
          : (access.removeAny || own ? null : 'Recorded by someone else. Ask them or HR to remove it.'),
      };
    });

    const isOpenPeriod = month === openMonth;
    // has_salary says only whether a salary is set up (or a payslip already
    // exists for the month), never what it is.
    const [employeeRows] = await db.query(`
      SELECT e.id, e.employee_id AS employee_code, e.name, e.status,
             DATE_FORMAT(e.date_of_joining, '%Y-%m-%d') AS date_of_joining,
             dep.name AS department_name,
             des.name AS designation_name,
             (COALESCE(sc.earnings, 0) > 0 OR s.id IS NOT NULL) AS has_salary
        FROM hr_employees e
        JOIN departments  dep ON dep.id = e.department_id
        JOIN designations des ON des.id = e.designation_id
        LEFT JOIN (
          SELECT employee_id, SUM(CASE WHEN type = 'Earning' THEN amount ELSE 0 END) AS earnings
            FROM salary_components
           GROUP BY employee_id
        ) sc ON sc.employee_id = e.id
        LEFT JOIN salary_slips s ON s.employee_id = e.id AND s.month = ?
       WHERE ${isOpenPeriod ? "e.status = 'Active' OR " : ''}e.id IN (SELECT employee_id FROM salary_advances WHERE month = ?)
       ORDER BY e.name
    `, [month, month]);

    const byEmployee = new Map();
    for (const entry of entries) {
      const sum = byEmployee.get(entry.employee_id) || { total: 0, entries: 0, last_given: null };
      sum.total = money(sum.total + entry.amount);
      sum.entries += 1;
      if (!sum.last_given || entry.date_given > sum.last_given) sum.last_given = entry.date_given;
      byEmployee.set(entry.employee_id, sum);
    }

    // Why no advance can be recorded for them now ({ blocked, blocked_code }),
    // or nulls. Only the open period takes new advances. How much more can be
    // advanced is salary-dependent, so it is judged when the form opens
    // (GET /employees/:id/context), not here.
    const blockFor = (row) => {
      if (!isOpenPeriod) return { blocked: null, blocked_code: null };
      const eligibility = advanceEligibilityError(row, month);
      if (eligibility) {
        return { blocked: eligibility, blocked_code: row.status !== 'Active' ? 'inactive' : 'not_joined' };
      }
      if (!row.has_salary) {
        return {
          blocked: `${row.name} has no salary set up yet. Ask HR to set it up before recording advance salary.`,
          blocked_code: 'no_salary',
        };
      }
      return { blocked: null, blocked_code: null };
    };

    const employees = employeeRows.map(({ has_salary: hasSalary, ...row }) => ({
      ...row,
      ...(byEmployee.get(row.id) || { total: 0, entries: 0, last_given: null }),
      ...blockFor({ ...row, has_salary: !!Number(hasSalary) }),
    }));

    res.json({
      open_period: resolved.error ? null : {
        month: resolved.month,
        rolled_forward: resolved.rolledForward,
        closed_month: resolved.closedMonth,
      },
      open_period_error: resolved.error || null,
      month,
      run_status: runStatus.get(month) || null,
      locked,
      months,
      employees,
      entries,
      totals: {
        amount: money(entries.reduce((s, e) => s + e.amount, 0)),
        entries: entries.length,
        employees: byEmployee.size,
      },
      access: { remove_any: access.removeAny },
    });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// ── GET /employees/:id/context — what the "Record advance" form needs ──────
// The pay period, what is already advanced in it, and whether anything more
// can be: with salary figures for HR, without them for an operator.
router.get('/employees/:id/context', auth, perm, async (req, res) => {
  try {
    const employeeId = parseId(req.params.id);
    if (!employeeId) return res.status(404).json({ message: 'Employee not found' });

    const context = await loadAdvanceContext(db, employeeId);
    if (context.error) return res.status(context.error.status).json(context.error.body);
    res.json(advanceContextFor(context, { revealSalary: false }));
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// ── GET /employees/:id/check?amount= — does this amount fit? ───────────────
// Lets the form say "exceeds the advance limit" while the amount is typed
// instead of after Save. Read-only and advisory: POST re-checks under lock.
router.get('/employees/:id/check', auth, perm, async (req, res) => {
  try {
    const employeeId = parseId(req.params.id);
    if (!employeeId) return res.status(404).json({ message: 'Employee not found' });
    const amount = money(req.query.amount);
    if (!(amount > 0)) return res.json({ ok: false, message: null });

    const context = await loadAdvanceContext(db, employeeId);
    if (context.error) return res.status(context.error.status).json(context.error.body);
    const message = context.blocked || advanceLimitError(context, amount);
    res.json({ ok: !message, message });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// ── POST / {employee_id, amount, date_given?, note?} — record an advance ───
router.post('/', auth, perm, async (req, res) => {
  const employeeId = parseId(req.body.employee_id);
  if (!employeeId) {
    return res.status(400).json({ field: 'employee_id', message: 'Select an employee.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const recorded = await recordAdvance(conn, employeeId, req.body, {
      userId: req.user.id,
      revealSalary: false,
    });
    if (recorded.error) {
      await conn.rollback();
      return res.status(recorded.error.status).json(recorded.error.body);
    }

    await conn.commit();
    // Same module and record as the HR profile's entries, so an employee's
    // advance history reads as one trail in the audit log.
    await logAudit(req, 'CREATE', 'hr/employees', recorded.employee.id, `${recorded.audit} (Advance Salary screen)`);

    res.status(201).json({
      ...recorded.response,
      employee: { id: recorded.employee.id, employee_code: recorded.employee.employee_id, name: recorded.employee.name },
    });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: err.message });
  } finally {
    conn.release();
  }
});

// ── DELETE /:id — remove an advance recorded in error ──────────────────────
router.delete('/:id', auth, perm, async (req, res) => {
  const advanceId = parseId(req.params.id);
  if (!advanceId) return res.status(404).json({ message: 'This advance salary record was not found.' });

  const conn = await db.getConnection();
  try {
    const access = await loadAccess(req);

    // Read before the transaction starts (see findAdvance).
    const advance = await findAdvance(conn, advanceId);
    if (!advance) {
      return res.status(404).json({ message: 'This advance salary record was not found.' });
    }
    // Earlier months are view only on this screen (product decision
    // 2026-11-17); HR corrects them, if ever needed, from the HR profile.
    const resolved = await resolveAdvanceMonth(conn);
    if (resolved.error || advance.month !== resolved.month) {
      return res.status(400).json({
        code: 'ADVANCE_MONTH_VIEW_ONLY',
        message: 'Advances from earlier months are view only and cannot be removed here.',
      });
    }
    if (!access.removeAny && Number(advance.created_by) !== Number(req.user.id)) {
      return res.status(400).json({
        code: 'NOT_OWN_ADVANCE',
        message: 'This advance was recorded by someone else. Only they or HR can remove it.',
      });
    }

    await conn.beginTransaction();

    const removed = await removeAdvance(conn, advance);
    if (removed.error) {
      await conn.rollback();
      return res.status(removed.error.status).json(removed.error.body);
    }

    await conn.commit();
    await logAudit(req, 'DELETE', 'hr/employees', advance.employee_id, `${removed.audit} (Advance Salary screen)`);

    res.json({
      message: 'Advance salary removed.',
      month: advance.month,
      // Only that a processed payslip was updated, never its figures.
      slip_updated: removed.slip ? { id: removed.slip.id } : null,
    });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: err.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
