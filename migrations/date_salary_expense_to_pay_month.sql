-- ============================================================================
-- Finance: date each Pay Run's Salary Expense in the month it was earned
-- Run once on existing databases (Railway MySQL console or mysql CLI). There
-- is no migration runner. Safe to re-run: the second run changes no rows.
-- Requires add_finance_payroll_link.sql to have been applied.
--
-- Closing a Pay Run used to date its Salary Expense the day it was closed.
-- Runs are usually closed in the first days of the next month, so an October
-- salary showed up as a November expense in Finance and in the Profit & Loss
-- report. From this release (routes/payrollRuns.js) the expense is dated the
-- LAST DAY OF THE PAY MONTH instead (product decision 2026-11-24).
--
-- This migration moves the Salary Expenses already posted the same way. Only
-- the rows a Pay Run created are touched (finance.payroll_run_id is set);
-- manual Finance entries keep their dates. Amounts, descriptions and expense
-- types do not change, and when each run was closed stays on the run
-- (payroll_runs.completed_at).
--
-- Effect on reports: Profit & Loss for a month whose payroll was closed in the
-- following month gains that salary, and the following month loses it. That
-- is the correction this release exists for.
--
-- Rollback: restore the database dump taken before running it.
-- ============================================================================

-- 1. Preview: every Salary Expense whose date is about to change.
SELECT f.id, r.month AS pay_month,
       DATE_FORMAT(f.date, '%Y-%m-%d') AS current_date_on_finance,
       DATE_FORMAT(LAST_DAY(STR_TO_DATE(CONCAT(r.month, '-01'), '%Y-%m-%d')), '%Y-%m-%d') AS new_date,
       f.amount
  FROM finance f
  JOIN payroll_runs r ON r.id = f.payroll_run_id
 WHERE f.date <> LAST_DAY(STR_TO_DATE(CONCAT(r.month, '-01'), '%Y-%m-%d'))
 ORDER BY r.month;

-- 2. Re-date them.
UPDATE finance f
  JOIN payroll_runs r ON r.id = f.payroll_run_id
   SET f.date = LAST_DAY(STR_TO_DATE(CONCAT(r.month, '-01'), '%Y-%m-%d'))
 WHERE f.date <> LAST_DAY(STR_TO_DATE(CONCAT(r.month, '-01'), '%Y-%m-%d'));

-- Verification (expect 0):
--   SELECT COUNT(*) FROM finance f JOIN payroll_runs r ON r.id = f.payroll_run_id
--    WHERE f.date <> LAST_DAY(STR_TO_DATE(CONCAT(r.month, '-01'), '%Y-%m-%d'));
