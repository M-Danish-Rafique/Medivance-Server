-- ============================================================================
-- Advance Salary screen: a permission of its own
-- Run once, BEFORE deploying the server code that mounts /api/hr/advances
-- (routes/advanceSalary.js) and reads the column in routes/admin.js. There is
-- no migration runner. Requires add_salary_advances.sql to have been applied.
-- Not safe to re-run: a second run stops at the ALTER (duplicate column).
--
-- perm_hr_advances lets a user record advance salary from the Advance Salary
-- screen WITHOUT Employees (HR) access, so they never see what anyone is
-- paid: the screen shows names, job titles and the advances themselves, and
-- the server leaves every salary figure out of what it sends them. Such a
-- user is held to the employee's net salary for the month (HR is only warned
-- above it) and may remove only advances they recorded themselves.
--
-- Users who already have Employees (HR) access reach the screen without this
-- flag. Nobody is granted it here: an administrator ticks "Advance Salary"
-- under Workforce for each user who should have it, and that user signs out
-- and back in for the menu item to appear.
-- ============================================================================

ALTER TABLE `user_permissions`
  ADD COLUMN `perm_hr_advances` TINYINT(1) NOT NULL DEFAULT 0 AFTER `perm_hr_payroll`;

-- Verification:
--   SHOW COLUMNS FROM user_permissions LIKE 'perm_hr_advances';
