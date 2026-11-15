-- ============================================================================
-- Profit & Loss report: indexes for date-range reports.
-- The P&L filters invoices by sales.date and expenses by finance.category +
-- finance.date. Neither is indexed today, so over a long range MySQL reads
-- every row. These indexes only speed up reading; no data changes.
--
-- Safe to run before or after deploying the P&L code (the report works
-- without them, just slower). Not re-runnable: the second run fails with
-- "Duplicate key name", which is harmless.
-- ============================================================================

ALTER TABLE `sales`
  ADD INDEX `idx_sales_date` (`date`);

ALTER TABLE `finance`
  ADD INDEX `idx_finance_category_date` (`category`, `date`);

-- ── Verification (run by hand; each should list the new index) ──
-- SHOW INDEX FROM `sales`   WHERE Key_name = 'idx_sales_date';
-- SHOW INDEX FROM `finance` WHERE Key_name = 'idx_finance_category_date';
