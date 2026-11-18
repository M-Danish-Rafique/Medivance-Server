-- ----------------------------------------------------------------------------
-- MySQL Workbench Migration
-- Migrated Schemata: medivance
-- Source Schemata: medivance
-- Created: Sat Nov 14 05:12:15 2026
-- Workbench Version: 8.0.36
-- ----------------------------------------------------------------------------

SET FOREIGN_KEY_CHECKS = 0;

-- ----------------------------------------------------------------------------
-- Schema medivance
-- ----------------------------------------------------------------------------
DROP SCHEMA IF EXISTS `medivance` ;
CREATE SCHEMA IF NOT EXISTS `medivance` ;

-- ----------------------------------------------------------------------------
-- Table medivance.areas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`areas` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `city_id` INT NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_area_city` (`city_id` ASC) VISIBLE,
  CONSTRAINT `fk_area_city`
    FOREIGN KEY (`city_id`)
    REFERENCES `medivance`.`cities` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 31
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.asset_code_counter
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`asset_code_counter` (
  `id` TINYINT NOT NULL,
  `last_no` INT NOT NULL,
  PRIMARY KEY (`id`))
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.asset_owners
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`asset_owners` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(60) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_asset_owners_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.asset_reasons
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`asset_reasons` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(40) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_asset_reasons_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 9
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.asset_types
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`asset_types` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(40) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_asset_types_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.asset_value_log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`asset_value_log` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `asset_id` INT NOT NULL,
  `kind` ENUM('added', 'edited', 'revalued', 'split') NOT NULL,
  `valued_on` DATE NOT NULL,
  `qty` INT NOT NULL,
  `total_value` DECIMAL(14,2) NOT NULL,
  `previous_total` DECIMAL(14,2) NULL DEFAULT NULL,
  `note` VARCHAR(200) NULL DEFAULT NULL,
  `created_by` INT NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `idx_asset_value_log_asset` (`asset_id` ASC, `valued_on` ASC, `id` ASC) VISIBLE,
  INDEX `fk_asset_value_log_user` (`created_by` ASC) VISIBLE,
  CONSTRAINT `fk_asset_value_log_asset`
    FOREIGN KEY (`asset_id`)
    REFERENCES `medivance`.`assets` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_asset_value_log_user`
    FOREIGN KEY (`created_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.assets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`assets` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(12) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `serial_no` VARCHAR(60) NULL DEFAULT NULL,
  `asset_type_id` INT NOT NULL,
  `owner_id` INT NOT NULL,
  `qty` INT NOT NULL,
  `unit_value` DECIMAL(14,2) NOT NULL,
  `total_value` DECIMAL(14,2) NOT NULL,
  `value_as_of` DATE NOT NULL,
  `purchase_date` DATE NULL DEFAULT NULL,
  `description` VARCHAR(500) NULL DEFAULT NULL,
  `status` ENUM('active', 'retired') NOT NULL DEFAULT 'active',
  `reason_id` INT NULL DEFAULT NULL,
  `retired_on` DATE NULL DEFAULT NULL,
  `retirement_note` VARCHAR(200) NULL DEFAULT NULL,
  `split_from_id` INT NULL DEFAULT NULL,
  `created_by` INT NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_by` INT NULL DEFAULT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_assets_code` (`code` ASC) VISIBLE,
  INDEX `idx_assets_type` (`asset_type_id` ASC) VISIBLE,
  INDEX `idx_assets_owner` (`owner_id` ASC) VISIBLE,
  INDEX `idx_assets_split_from` (`split_from_id` ASC) VISIBLE,
  INDEX `fk_assets_created_by` (`created_by` ASC) VISIBLE,
  INDEX `fk_assets_updated_by` (`updated_by` ASC) VISIBLE,
  INDEX `idx_assets_reason` (`reason_id` ASC) VISIBLE,
  CONSTRAINT `fk_assets_created_by`
    FOREIGN KEY (`created_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_assets_owner`
    FOREIGN KEY (`owner_id`)
    REFERENCES `medivance`.`asset_owners` (`id`)
    ON DELETE RESTRICT,
  CONSTRAINT `fk_assets_reason`
    FOREIGN KEY (`reason_id`)
    REFERENCES `medivance`.`asset_reasons` (`id`)
    ON DELETE RESTRICT,
  CONSTRAINT `fk_assets_split_from`
    FOREIGN KEY (`split_from_id`)
    REFERENCES `medivance`.`assets` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_assets_type`
    FOREIGN KEY (`asset_type_id`)
    REFERENCES `medivance`.`asset_types` (`id`)
    ON DELETE RESTRICT,
  CONSTRAINT `fk_assets_updated_by`
    FOREIGN KEY (`updated_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.attendance_areas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`attendance_areas` (
  `attendance_id` INT NOT NULL,
  `area_id` INT NOT NULL,
  PRIMARY KEY (`attendance_id`, `area_id`),
  INDEX `fk_aa_area` (`area_id` ASC) VISIBLE,
  CONSTRAINT `fk_aa_area`
    FOREIGN KEY (`area_id`)
    REFERENCES `medivance`.`areas` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_aa_attendance`
    FOREIGN KEY (`attendance_id`)
    REFERENCES `medivance`.`attendance_records` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.attendance_records
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`attendance_records` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `employee_id` INT NOT NULL,
  `date` DATE NOT NULL,
  `status` ENUM('P', 'A') NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_employee_date` (`employee_id` ASC, `date` ASC) VISIBLE,
  INDEX `idx_attendance_date` (`date` ASC) VISIBLE,
  CONSTRAINT `fk_att_employee`
    FOREIGN KEY (`employee_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 296
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.audit_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`audit_logs` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `user_id` INT NULL DEFAULT NULL,
  `username` VARCHAR(100) NULL DEFAULT NULL,
  `action` VARCHAR(100) NOT NULL,
  `module` VARCHAR(100) NOT NULL,
  `record_id` VARCHAR(100) NULL DEFAULT NULL,
  `description` TEXT NULL DEFAULT NULL,
  `ip_address` VARCHAR(50) NULL DEFAULT NULL,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_al_user` (`user_id` ASC) VISIBLE,
  INDEX `idx_al_module` (`module` ASC) VISIBLE,
  INDEX `idx_al_created` (`created_at` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 8801
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.cities
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`cities` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_city_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 7
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.companies
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`companies` (
  `id` VARCHAR(20) NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `address` TEXT NULL DEFAULT NULL,
  `phone` VARCHAR(50) NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`))
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.company_settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`company_settings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(300) NOT NULL DEFAULT 'NUVE Care',
  `address` TEXT NULL DEFAULT NULL,
  `phone` VARCHAR(100) NULL DEFAULT NULL,
  `email` VARCHAR(200) NULL DEFAULT NULL,
  `logo_url` VARCHAR(500) NULL DEFAULT NULL,
  `signature_url` LONGTEXT NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 2
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.customer_ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`customer_ledger` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `customer_id` INT NOT NULL,
  `date` DATE NOT NULL,
  `invoice_no` VARCHAR(100) NULL DEFAULT NULL,
  `description` VARCHAR(500) NULL DEFAULT NULL,
  `dr` DECIMAL(12,2) NULL DEFAULT '0.00',
  `cr` DECIMAL(12,2) NULL DEFAULT '0.00',
  `balance` DECIMAL(12,2) NULL DEFAULT '0.00',
  `reference_type` ENUM('sale', 'payment', 'adjustment') NULL DEFAULT 'sale',
  `reference_id` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_cl_customer` (`customer_id` ASC) VISIBLE,
  CONSTRAINT `fk_cl_customer`
    FOREIGN KEY (`customer_id`)
    REFERENCES `medivance`.`customers` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 4804
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.customers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`customers` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `address` TEXT NULL DEFAULT NULL,
  `phone` VARCHAR(50) NULL DEFAULT NULL,
  `license_no` VARCHAR(100) NULL DEFAULT NULL,
  `license_expiry` DATE NULL DEFAULT NULL,
  `is_licensed` TINYINT(1) NOT NULL DEFAULT '0' COMMENT '1 = Licensed (Pharmacy / Medical Store), 0 = Non-Licensed (Mart / General Store / Grocery Store)',
  `ntn` VARCHAR(20) NULL DEFAULT NULL,
  `strn` VARCHAR(20) NULL DEFAULT NULL,
  `city_id` INT NULL DEFAULT NULL,
  `area_id` INT NULL DEFAULT NULL,
  `territory_id` INT NULL DEFAULT NULL,
  `balance` DECIMAL(12,2) NULL DEFAULT '0.00',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uniq_customer_name_location` (`name` ASC, `city_id` ASC, `area_id` ASC, `territory_id` ASC) VISIBLE,
  INDEX `fk_cust_city` (`city_id` ASC) VISIBLE,
  INDEX `fk_cust_area` (`area_id` ASC) VISIBLE,
  INDEX `fk_cust_territory` (`territory_id` ASC) VISIBLE,
  CONSTRAINT `fk_cust_area`
    FOREIGN KEY (`area_id`)
    REFERENCES `medivance`.`areas` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_cust_city`
    FOREIGN KEY (`city_id`)
    REFERENCES `medivance`.`cities` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_cust_territory`
    FOREIGN KEY (`territory_id`)
    REFERENCES `medivance`.`territories` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 567
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.departments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`departments` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_department_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 6
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.designations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`designations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_designation_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 6
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.employees
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`employees` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `cnic` VARCHAR(20) NULL DEFAULT NULL,
  `phone` VARCHAR(50) NULL DEFAULT NULL,
  `role` ENUM('Salesman', 'Supplier') NOT NULL,
  `status` ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  `deactivated_at` DATETIME NULL DEFAULT NULL,
  `deactivated_by` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_employees_status` (`status` ASC) VISIBLE,
  INDEX `fk_employees_deactivated_by` (`deactivated_by` ASC) VISIBLE,
  CONSTRAINT `fk_employees_deactivated_by`
    FOREIGN KEY (`deactivated_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 14
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.expense_types
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`expense_types` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_expense_type_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 7
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.finance
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`finance` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `date` DATE NOT NULL,
  `category` ENUM('Expense', 'Payment to Supplier', 'Payment from Customer') NOT NULL,
  `description` TEXT NULL DEFAULT NULL,
  `expense_type_id` INT NULL DEFAULT NULL,
  `supplier_id` INT NULL DEFAULT NULL,
  `customer_id` INT NULL DEFAULT NULL,
  `amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `payment_type` VARCHAR(50) NULL DEFAULT NULL,
  `payroll_run_id` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_finance_payroll_run` (`payroll_run_id` ASC) VISIBLE,
  INDEX `fk_fin_expense_type` (`expense_type_id` ASC) VISIBLE,
  INDEX `fk_fin_supplier` (`supplier_id` ASC) VISIBLE,
  INDEX `fk_fin_customer` (`customer_id` ASC) VISIBLE,
  INDEX `idx_finance_category_date` (`category` ASC, `date` ASC) VISIBLE,
  CONSTRAINT `fk_fin_customer`
    FOREIGN KEY (`customer_id`)
    REFERENCES `medivance`.`customers` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_fin_expense_type`
    FOREIGN KEY (`expense_type_id`)
    REFERENCES `medivance`.`expense_types` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_fin_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_finance_payroll_run`
    FOREIGN KEY (`payroll_run_id`)
    REFERENCES `medivance`.`payroll_runs` (`id`)
    ON DELETE RESTRICT)
ENGINE = InnoDB
AUTO_INCREMENT = 31
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.hr_employees
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`hr_employees` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `employee_id` VARCHAR(20) NOT NULL,
  `master_employee_id` INT NULL DEFAULT NULL,
  `name` VARCHAR(200) NOT NULL,
  `father_name` VARCHAR(200) NULL DEFAULT NULL,
  `cnic` VARCHAR(20) NULL DEFAULT NULL,
  `date_of_birth` DATE NULL DEFAULT NULL,
  `gender` ENUM('Male', 'Female', 'Other') NULL DEFAULT NULL,
  `email` VARCHAR(200) NULL DEFAULT NULL,
  `mobile` VARCHAR(50) NOT NULL,
  `alternate_mobile` VARCHAR(50) NULL DEFAULT NULL,
  `address` TEXT NULL DEFAULT NULL,
  `city_id` INT NULL DEFAULT NULL,
  `date_of_joining` DATE NOT NULL,
  `department_id` INT NOT NULL,
  `designation_id` INT NOT NULL,
  `status` ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  `reporting_manager_id` INT NULL DEFAULT NULL,
  `date_of_leaving` DATE NULL DEFAULT NULL,
  `reason_for_leaving` TEXT NULL DEFAULT NULL,
  `is_field_employee` TINYINT(1) NOT NULL DEFAULT '0',
  `bank_name` VARCHAR(200) NULL DEFAULT NULL,
  `account_title` VARCHAR(200) NULL DEFAULT NULL,
  `account_number` VARCHAR(100) NULL DEFAULT NULL,
  `iban` VARCHAR(50) NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_hr_employee_id` (`employee_id` ASC) VISIBLE,
  INDEX `idx_hr_status` (`status` ASC) VISIBLE,
  INDEX `fk_hr_master` (`master_employee_id` ASC) VISIBLE,
  INDEX `fk_hr_city` (`city_id` ASC) VISIBLE,
  INDEX `fk_hr_dept` (`department_id` ASC) VISIBLE,
  INDEX `fk_hr_desig` (`designation_id` ASC) VISIBLE,
  INDEX `fk_hr_manager` (`reporting_manager_id` ASC) VISIBLE,
  CONSTRAINT `fk_hr_city`
    FOREIGN KEY (`city_id`)
    REFERENCES `medivance`.`cities` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_hr_dept`
    FOREIGN KEY (`department_id`)
    REFERENCES `medivance`.`departments` (`id`),
  CONSTRAINT `fk_hr_desig`
    FOREIGN KEY (`designation_id`)
    REFERENCES `medivance`.`designations` (`id`),
  CONSTRAINT `fk_hr_manager`
    FOREIGN KEY (`reporting_manager_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_hr_master`
    FOREIGN KEY (`master_employee_id`)
    REFERENCES `medivance`.`employees` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 12
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.inventory
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`inventory` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `product_id` INT NOT NULL,
  `batch_no` VARCHAR(100) NOT NULL,
  `qty` INT NULL DEFAULT '0',
  `purchase_rate` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `sale_rate` DECIMAL(12,2) NULL DEFAULT '0.00',
  `retail_price` DECIMAL(12,2) NULL DEFAULT '0.00',
  `exp_date` DATE NULL DEFAULT NULL,
  `low_stock_threshold` INT NULL DEFAULT '10',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_product_batch` (`product_id` ASC, `batch_no` ASC) VISIBLE,
  CONSTRAINT `fk_inv_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 294
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.inventory_movements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`inventory_movements` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `product_id` INT NOT NULL,
  `batch_no` VARCHAR(100) NOT NULL,
  `movement_date` DATE NOT NULL,
  `ref_type` ENUM('purchase', 'sale', 'return', 'inventory_manual', 'manufacturing', 'adjustment') NOT NULL,
  `ref_id` INT NULL DEFAULT NULL,
  `qty_in` INT NOT NULL DEFAULT '0',
  `qty_out` INT NOT NULL DEFAULT '0',
  `rate_at_movement` DECIMAL(12,4) NULL DEFAULT NULL,
  `note` VARCHAR(300) NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_im_product_batch_date` (`product_id` ASC, `batch_no` ASC, `movement_date` ASC) VISIBLE,
  INDEX `idx_im_ref` (`ref_type` ASC, `ref_id` ASC) VISIBLE,
  CONSTRAINT `fk_im_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 6767
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.loan_repayments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`loan_repayments` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `loan_id` INT NOT NULL,
  `salary_slip_id` INT NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `fk_lr_loan` (`loan_id` ASC) VISIBLE,
  INDEX `fk_lr_slip` (`salary_slip_id` ASC) VISIBLE,
  CONSTRAINT `fk_lr_loan`
    FOREIGN KEY (`loan_id`)
    REFERENCES `medivance`.`loans` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_lr_slip`
    FOREIGN KEY (`salary_slip_id`)
    REFERENCES `medivance`.`salary_slips` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 9
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.loans
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`loans` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `employee_id` INT NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `principal_amount` DECIMAL(12,2) NOT NULL,
  `date_issued` DATE NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_loan_employee` (`employee_id` ASC) VISIBLE,
  CONSTRAINT `fk_loan_employee`
    FOREIGN KEY (`employee_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 4
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.log_rotation_policy
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`log_rotation_policy` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `logging_enabled` TINYINT(1) NOT NULL DEFAULT '1',
  `retention_days` INT NOT NULL DEFAULT '90',
  `auto_rotate_enabled` TINYINT(1) NOT NULL DEFAULT '1',
  `last_rotated_at` TIMESTAMP NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`))
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_batch_byproducts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_batch_byproducts` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `batch_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `qty` INT NOT NULL,
  `unit_cost` DECIMAL(12,4) NOT NULL DEFAULT '0.0000',
  `total_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `sale_rate` DECIMAL(12,2) NULL DEFAULT NULL,
  `batch_no` VARCHAR(100) NOT NULL,
  `exp_date` DATE NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mbb_batch_product` (`batch_id` ASC, `product_id` ASC) VISIBLE,
  INDEX `fk_mbb_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_mbb_batch`
    FOREIGN KEY (`batch_id`)
    REFERENCES `medivance`.`mfg_batches` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_mbb_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 5
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_batch_materials
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_batch_materials` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `batch_id` INT NOT NULL,
  `raw_material_id` INT NOT NULL,
  `qty` DECIMAL(14,4) NOT NULL,
  `uom_id` INT NULL DEFAULT NULL,
  `unit_cost` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `total_cost` DECIMAL(12,2) NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  INDEX `fk_mbm_batch` (`batch_id` ASC) VISIBLE,
  INDEX `fk_mbm_rm` (`raw_material_id` ASC) VISIBLE,
  INDEX `fk_mbm_uom` (`uom_id` ASC) VISIBLE,
  CONSTRAINT `fk_mbm_batch`
    FOREIGN KEY (`batch_id`)
    REFERENCES `medivance`.`mfg_batches` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_mbm_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`),
  CONSTRAINT `fk_mbm_uom`
    FOREIGN KEY (`uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 19
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_batch_pack_materials
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_batch_pack_materials` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `pack_id` INT NOT NULL,
  `raw_material_id` INT NOT NULL,
  `qty` DECIMAL(14,4) NOT NULL,
  `unit_cost` DECIMAL(12,4) NOT NULL DEFAULT '0.0000',
  `total_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mbpm_pack_material` (`pack_id` ASC, `raw_material_id` ASC) VISIBLE,
  INDEX `fk_mbpm_rm` (`raw_material_id` ASC) VISIBLE,
  CONSTRAINT `fk_mbpm_pack`
    FOREIGN KEY (`pack_id`)
    REFERENCES `medivance`.`mfg_batch_packs` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_mbpm_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 54
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_batch_packs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_batch_packs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `batch_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `units` INT NOT NULL,
  `pack_volume` DECIMAL(12,4) NOT NULL,
  `pack_volume_uom_id` INT NULL DEFAULT NULL,
  `packed_volume_base` DECIMAL(18,4) NOT NULL,
  `shared_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `packaging_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `total_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `cost_per_unit` DECIMAL(12,4) NOT NULL DEFAULT '0.0000',
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mbp_batch_product` (`batch_id` ASC, `product_id` ASC) VISIBLE,
  INDEX `fk_mbp_product` (`product_id` ASC) VISIBLE,
  INDEX `fk_mbp_uom` (`pack_volume_uom_id` ASC) VISIBLE,
  CONSTRAINT `fk_mbp_batch`
    FOREIGN KEY (`batch_id`)
    REFERENCES `medivance`.`mfg_batches` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_mbp_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`),
  CONSTRAINT `fk_mbp_uom`
    FOREIGN KEY (`pack_volume_uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 23
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_batches
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_batches` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `batch_code` VARCHAR(50) NULL DEFAULT NULL,
  `product_name` VARCHAR(200) NOT NULL DEFAULT '',
  `category_id` INT NULL DEFAULT NULL,
  `batch_date` DATE NULL DEFAULT NULL,
  `expiry_date` DATE NULL DEFAULT NULL,
  `total_volume` DECIMAL(14,4) NULL DEFAULT NULL,
  `volume_uom_id` INT NULL DEFAULT NULL,
  `packed_volume` DECIMAL(14,4) NOT NULL DEFAULT '0.0000',
  `loss_volume` DECIMAL(14,4) NOT NULL DEFAULT '0.0000',
  `misc_expense` DECIMAL(12,2) NULL DEFAULT '0.00',
  `misc_note` VARCHAR(200) NULL DEFAULT NULL,
  `raw_material_cost` DECIMAL(12,2) NULL DEFAULT '0.00',
  `packaging_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `byproduct_value` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `shared_cost` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `total_cost` DECIMAL(12,2) NULL DEFAULT '0.00',
  `cost_per_base_unit` DECIMAL(14,8) NULL DEFAULT '0.00000000',
  `status` ENUM('draft', 'ready', 'in_inventory') NOT NULL DEFAULT 'ready',
  `notes` TEXT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `created_by` INT NULL DEFAULT NULL,
  `sent_at` DATETIME NULL DEFAULT NULL,
  `sent_by` INT NULL DEFAULT NULL,
  `draft_json` JSON NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_batch_code` (`batch_code` ASC) VISIBLE,
  INDEX `fk_mb_category` (`category_id` ASC) VISIBLE,
  INDEX `fk_mb_vol_uom` (`volume_uom_id` ASC) VISIBLE,
  INDEX `idx_mb_status` (`status` ASC) VISIBLE,
  INDEX `fk_mb_created_by` (`created_by` ASC) VISIBLE,
  INDEX `fk_mb_sent_by` (`sent_by` ASC) VISIBLE,
  CONSTRAINT `fk_mb_category`
    FOREIGN KEY (`category_id`)
    REFERENCES `medivance`.`product_categories` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_mb_created_by`
    FOREIGN KEY (`created_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_mb_sent_by`
    FOREIGN KEY (`sent_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_mb_vol_uom`
    FOREIGN KEY (`volume_uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 19
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_formula_materials
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_formula_materials` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `formula_id` INT NOT NULL,
  `raw_material_id` INT NOT NULL,
  `qty` DECIMAL(14,4) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mfm_formula_material` (`formula_id` ASC, `raw_material_id` ASC) VISIBLE,
  INDEX `fk_mfm_rm` (`raw_material_id` ASC) VISIBLE,
  CONSTRAINT `fk_mfm_formula`
    FOREIGN KEY (`formula_id`)
    REFERENCES `medivance`.`mfg_formulas` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_mfm_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 17
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_formulas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_formulas` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `product_name` VARCHAR(200) NOT NULL,
  `product_key` VARCHAR(200) NOT NULL,
  `category_id` INT NULL DEFAULT NULL,
  `category_key` INT GENERATED ALWAYS AS (coalesce(`category_id`,0)) STORED,
  `ref_qty` DECIMAL(14,4) NOT NULL,
  `ref_uom_id` INT NOT NULL,
  `created_by` INT NULL DEFAULT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_by` INT NULL DEFAULT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mfg_formulas_group` (`product_key` ASC, `category_key` ASC) VISIBLE,
  INDEX `fk_mfg_formulas_category` (`category_id` ASC) VISIBLE,
  INDEX `fk_mfg_formulas_uom` (`ref_uom_id` ASC) VISIBLE,
  INDEX `fk_mfg_formulas_created_by` (`created_by` ASC) VISIBLE,
  INDEX `fk_mfg_formulas_updated_by` (`updated_by` ASC) VISIBLE,
  CONSTRAINT `fk_mfg_formulas_category`
    FOREIGN KEY (`category_id`)
    REFERENCES `medivance`.`product_categories` (`id`),
  CONSTRAINT `fk_mfg_formulas_created_by`
    FOREIGN KEY (`created_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_mfg_formulas_uom`
    FOREIGN KEY (`ref_uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`),
  CONSTRAINT `fk_mfg_formulas_updated_by`
    FOREIGN KEY (`updated_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 10
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_pack_packaging
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_pack_packaging` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `product_id` INT NOT NULL,
  `raw_material_id` INT NOT NULL,
  `qty` INT NOT NULL,
  `per_units` INT NOT NULL DEFAULT '1',
  `sort_order` INT NOT NULL DEFAULT '0',
  `updated_by` INT NULL DEFAULT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mpp_product_material` (`product_id` ASC, `raw_material_id` ASC) VISIBLE,
  INDEX `fk_mpp_rm` (`raw_material_id` ASC) VISIBLE,
  INDEX `fk_mpp_updated_by` (`updated_by` ASC) VISIBLE,
  CONSTRAINT `fk_mpp_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_mpp_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`),
  CONSTRAINT `fk_mpp_updated_by`
    FOREIGN KEY (`updated_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 47
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_pack_types
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_pack_types` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(40) NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_mfg_pack_types_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 2
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_yield_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_yield_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `yield_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `units_manufactured` INT NOT NULL,
  `pack_volume` DECIMAL(12,4) NOT NULL,
  `pack_volume_uom_id` INT NULL DEFAULT NULL,
  `total_volume_used` DECIMAL(14,4) NOT NULL,
  `packaging_material_id` INT NULL DEFAULT NULL,
  `packaging_qty` INT NULL DEFAULT '1',
  `packaging_cost_per_unit` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `batch_cost_per_unit` DECIMAL(14,8) NULL DEFAULT '0.00000000',
  `total_unit_cost` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `unit_cost_with_tax` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `added_to_inventory` TINYINT(1) NULL DEFAULT '0',
  `batch_no` VARCHAR(100) NULL DEFAULT NULL,
  `exp_date` DATE NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  INDEX `fk_myi_yield` (`yield_id` ASC) VISIBLE,
  INDEX `fk_myi_product` (`product_id` ASC) VISIBLE,
  INDEX `fk_myi_pv_uom` (`pack_volume_uom_id` ASC) VISIBLE,
  INDEX `fk_myi_pkg_mat` (`packaging_material_id` ASC) VISIBLE,
  CONSTRAINT `fk_myi_pkg_mat`
    FOREIGN KEY (`packaging_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_myi_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`),
  CONSTRAINT `fk_myi_pv_uom`
    FOREIGN KEY (`pack_volume_uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_myi_yield`
    FOREIGN KEY (`yield_id`)
    REFERENCES `medivance`.`mfg_yields` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 27
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.mfg_yields
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`mfg_yields` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `yield_code` VARCHAR(50) NOT NULL,
  `batch_id` INT NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_yield_code` (`yield_code` ASC) VISIBLE,
  INDEX `fk_my_batch` (`batch_id` ASC) VISIBLE,
  CONSTRAINT `fk_my_batch`
    FOREIGN KEY (`batch_id`)
    REFERENCES `medivance`.`mfg_batches` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 16
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.payroll_runs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`payroll_runs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `month` VARCHAR(7) NOT NULL,
  `status` ENUM('Open', 'Completed') NOT NULL DEFAULT 'Open',
  `opened_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `opened_by` INT NULL DEFAULT NULL,
  `completed_at` DATETIME NULL DEFAULT NULL,
  `completed_by` INT NULL DEFAULT NULL,
  `cost_to_company` DECIMAL(14,2) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_payroll_month` (`month` ASC) VISIBLE,
  INDEX `fk_run_opened_by` (`opened_by` ASC) VISIBLE,
  INDEX `fk_run_completed_by` (`completed_by` ASC) VISIBLE,
  CONSTRAINT `fk_run_completed_by`
    FOREIGN KEY (`completed_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_run_opened_by`
    FOREIGN KEY (`opened_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 4
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.product_categories
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`product_categories` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_cat_name` (`name` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 3
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.products
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`products` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `pack_size` VARCHAR(100) NOT NULL DEFAULT '',
  `pack_type` VARCHAR(40) NULL DEFAULT NULL,
  `pack_type_id` INT NULL DEFAULT NULL,
  `volume` DECIMAL(12,4) NULL DEFAULT NULL,
  `volume_uom_id` INT NULL DEFAULT NULL,
  `purchase_rate` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `show_purchase_rate` TINYINT(1) NOT NULL DEFAULT '1',
  `sale_rate` DECIMAL(12,2) NULL DEFAULT '0.00',
  `retail_price` DECIMAL(12,2) NULL DEFAULT '0.00',
  `company_id` VARCHAR(20) NULL DEFAULT NULL,
  `category_id` INT NULL DEFAULT NULL,
  `is_manufactured` TINYINT(1) NULL DEFAULT '0',
  `is_by_product` TINYINT(1) NOT NULL DEFAULT '0',
  `tax_applicable` TINYINT(1) NULL DEFAULT '0',
  `sale_tax_pct` DECIMAL(5,2) NULL DEFAULT '0.00',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uniq_products_name_pack` (`name` ASC, `pack_size` ASC) VISIBLE,
  INDEX `fk_prod_company` (`company_id` ASC) VISIBLE,
  INDEX `fk_prod_category` (`category_id` ASC) VISIBLE,
  INDEX `fk_prod_vol_uom` (`volume_uom_id` ASC) VISIBLE,
  INDEX `idx_products_pack_type` (`pack_type_id` ASC) VISIBLE,
  CONSTRAINT `fk_prod_category`
    FOREIGN KEY (`category_id`)
    REFERENCES `medivance`.`product_categories` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_prod_company`
    FOREIGN KEY (`company_id`)
    REFERENCES `medivance`.`companies` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_prod_vol_uom`
    FOREIGN KEY (`volume_uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_products_pack_type`
    FOREIGN KEY (`pack_type_id`)
    REFERENCES `medivance`.`mfg_pack_types` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 141
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.purchase_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`purchase_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `purchase_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_no` VARCHAR(100) NULL DEFAULT NULL,
  `pack_size` VARCHAR(100) NULL DEFAULT NULL,
  `purchase_rate` DECIMAL(12,2) NULL DEFAULT '0.00',
  `qty` INT NULL DEFAULT '0',
  `bonus` INT NULL DEFAULT '0',
  `discount_pct` DECIMAL(5,2) NULL DEFAULT '0.00',
  `tax_pct` DECIMAL(5,2) NULL DEFAULT '0.00',
  `sale_tax_pct` DECIMAL(5,2) NULL DEFAULT '0.00',
  `exp_date` DATE NULL DEFAULT NULL,
  `retail_price` DECIMAL(12,2) NULL DEFAULT '0.00',
  `total` DECIMAL(12,2) NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  INDEX `fk_pi_purchase` (`purchase_id` ASC) VISIBLE,
  INDEX `fk_pi_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_pi_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`),
  CONSTRAINT `fk_pi_purchase`
    FOREIGN KEY (`purchase_id`)
    REFERENCES `medivance`.`purchases` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 306
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.purchases
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`purchases` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `purchase_id` VARCHAR(30) NOT NULL,
  `supplier_id` INT NOT NULL,
  `invoice_no` VARCHAR(100) NULL DEFAULT NULL,
  `date` DATE NOT NULL,
  `total_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_purchase_id` (`purchase_id` ASC) VISIBLE,
  INDEX `fk_pur_supplier` (`supplier_id` ASC) VISIBLE,
  CONSTRAINT `fk_pur_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 30
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.raw_materials
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`raw_materials` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `material_type` ENUM('raw_material', 'packaging_material') NOT NULL,
  `uom_id` INT NULL DEFAULT NULL,
  `volume` DECIMAL(12,4) NULL DEFAULT NULL,
  `volume_uom_id` INT NULL DEFAULT NULL,
  `cost_per_unit` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `stock_qty` DECIMAL(14,4) NULL DEFAULT '0.0000',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_rm_name` (`name` ASC) VISIBLE,
  INDEX `fk_rm_uom` (`uom_id` ASC) VISIBLE,
  INDEX `fk_rm_vol_uom` (`volume_uom_id` ASC) VISIBLE,
  CONSTRAINT `fk_rm_uom`
    FOREIGN KEY (`uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_rm_vol_uom`
    FOREIGN KEY (`volume_uom_id`)
    REFERENCES `medivance`.`units_of_measurement` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 61
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.recoveries
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`recoveries` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `sale_id` INT NOT NULL,
  `salesman_id` INT NULL DEFAULT NULL,
  `date` DATE NOT NULL,
  `notes` TEXT NULL DEFAULT NULL,
  `total_discount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `total_return_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `net_collectible` DECIMAL(12,2) NULL DEFAULT '0.00',
  `net_collected` DECIMAL(12,2) NULL DEFAULT '0.00',
  `pending_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_rec_sale` (`sale_id` ASC) VISIBLE,
  INDEX `fk_rec_salesman` (`salesman_id` ASC) VISIBLE,
  CONSTRAINT `fk_rec_sale`
    FOREIGN KEY (`sale_id`)
    REFERENCES `medivance`.`sales` (`id`),
  CONSTRAINT `fk_rec_salesman`
    FOREIGN KEY (`salesman_id`)
    REFERENCES `medivance`.`employees` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 2136
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.recovery_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`recovery_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `recovery_id` INT NOT NULL,
  `sale_item_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_no` VARCHAR(100) NULL DEFAULT NULL,
  `original_total` DECIMAL(12,2) NULL DEFAULT '0.00',
  `discount_given` DECIMAL(12,2) NULL DEFAULT '0.00',
  `final_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  INDEX `fk_ri_recovery` (`recovery_id` ASC) VISIBLE,
  INDEX `fk_ri_sale_item` (`sale_item_id` ASC) VISIBLE,
  INDEX `fk_ri_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_ri_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`),
  CONSTRAINT `fk_ri_recovery`
    FOREIGN KEY (`recovery_id`)
    REFERENCES `medivance`.`recoveries` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_ri_sale_item`
    FOREIGN KEY (`sale_item_id`)
    REFERENCES `medivance`.`sale_items` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 170
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.return_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`return_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `recovery_id` INT NOT NULL,
  `sale_id` INT NOT NULL,
  `sale_item_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_no` VARCHAR(100) NULL DEFAULT NULL,
  `qty_returned` INT NULL DEFAULT '0',
  `return_rate` DECIMAL(12,2) NULL DEFAULT '0.00',
  `return_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  INDEX `fk_ret_recovery` (`recovery_id` ASC) VISIBLE,
  INDEX `fk_ret_sale` (`sale_id` ASC) VISIBLE,
  INDEX `fk_ret_sale_item` (`sale_item_id` ASC) VISIBLE,
  INDEX `fk_ret_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_ret_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`),
  CONSTRAINT `fk_ret_recovery`
    FOREIGN KEY (`recovery_id`)
    REFERENCES `medivance`.`recoveries` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_ret_sale`
    FOREIGN KEY (`sale_id`)
    REFERENCES `medivance`.`sales` (`id`),
  CONSTRAINT `fk_ret_sale_item`
    FOREIGN KEY (`sale_item_id`)
    REFERENCES `medivance`.`sale_items` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 504
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.rm_ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`rm_ledger` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `raw_material_id` INT NOT NULL,
  `date` DATE NOT NULL,
  `reference_type` ENUM('purchase', 'batch_usage', 'adjustment', 'rm_purchase', 'mfg_batch') NOT NULL,
  `reference_id` INT NULL DEFAULT NULL,
  `description` VARCHAR(300) NULL DEFAULT NULL,
  `qty_in` DECIMAL(14,4) NULL DEFAULT '0.0000',
  `qty_out` DECIMAL(14,4) NULL DEFAULT '0.0000',
  `balance_qty` DECIMAL(14,4) NULL DEFAULT '0.0000',
  `unit_cost` DECIMAL(12,4) NULL DEFAULT '0.0000',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_rml_rm` (`raw_material_id` ASC) VISIBLE,
  CONSTRAINT `fk_rml_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 132
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.rm_purchase_headers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`rm_purchase_headers` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `purchase_no` VARCHAR(20) NOT NULL,
  `supplier_id` INT NOT NULL,
  `date` DATE NOT NULL,
  `invoice_no` VARCHAR(100) NULL DEFAULT NULL,
  `items_total` DECIMAL(14,2) NOT NULL DEFAULT '0.00',
  `other_charges` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `charges_note` VARCHAR(150) NULL DEFAULT NULL,
  `created_by` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_rmph_purchase_no` (`purchase_no` ASC) VISIBLE,
  INDEX `fk_rmph_supplier` (`supplier_id` ASC) VISIBLE,
  INDEX `fk_rmph_created_by` (`created_by` ASC) VISIBLE,
  CONSTRAINT `fk_rmph_created_by`
    FOREIGN KEY (`created_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_rmph_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 25
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.rm_purchase_lines
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`rm_purchase_lines` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `header_id` INT NOT NULL,
  `raw_material_id` INT NOT NULL,
  `qty` DECIMAL(14,4) NOT NULL,
  `rate` DECIMAL(12,4) NOT NULL,
  `line_total` DECIMAL(14,2) NOT NULL,
  `charges_share` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `landed_rate` DECIMAL(12,4) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_rmpl_header_material` (`header_id` ASC, `raw_material_id` ASC) VISIBLE,
  INDEX `fk_rmpl_rm` (`raw_material_id` ASC) VISIBLE,
  CONSTRAINT `fk_rmpl_header`
    FOREIGN KEY (`header_id`)
    REFERENCES `medivance`.`rm_purchase_headers` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_rmpl_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 73
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.rm_purchases
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`rm_purchases` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `raw_material_id` INT NOT NULL,
  `supplier_id` INT NULL DEFAULT NULL,
  `date` DATE NOT NULL,
  `invoice_no` VARCHAR(100) NULL DEFAULT NULL,
  `qty` DECIMAL(14,4) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `unit_cost` DECIMAL(12,4) NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_rmp_rm` (`raw_material_id` ASC) VISIBLE,
  INDEX `fk_rmp_supplier` (`supplier_id` ASC) VISIBLE,
  CONSTRAINT `fk_rmp_rm`
    FOREIGN KEY (`raw_material_id`)
    REFERENCES `medivance`.`raw_materials` (`id`),
  CONSTRAINT `fk_rmp_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 3
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.salary_advances
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`salary_advances` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `employee_id` INT NOT NULL,
  `month` VARCHAR(7) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `date_given` DATE NOT NULL,
  `note` VARCHAR(200) NULL DEFAULT NULL,
  `created_by` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_advance_employee_month` (`employee_id` ASC, `month` ASC) VISIBLE,
  INDEX `fk_advance_created_by` (`created_by` ASC) VISIBLE,
  CONSTRAINT `fk_advance_created_by`
    FOREIGN KEY (`created_by`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_advance_employee`
    FOREIGN KEY (`employee_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 5
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.salary_components
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`salary_components` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `employee_id` INT NOT NULL,
  `type` ENUM('Earning', 'Deduction') NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  INDEX `fk_sc_employee` (`employee_id` ASC) VISIBLE,
  CONSTRAINT `fk_sc_employee`
    FOREIGN KEY (`employee_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 59
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.salary_slips
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`salary_slips` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `employee_id` INT NOT NULL,
  `month` VARCHAR(7) NOT NULL,
  `earnings_json` JSON NOT NULL,
  `deductions_json` JSON NOT NULL,
  `target_amount` DECIMAL(12,2) NULL DEFAULT NULL,
  `target_achieved` DECIMAL(12,2) NULL DEFAULT NULL,
  `advance_amount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `loan_balance` DECIMAL(12,2) NULL DEFAULT NULL,
  `net_pay` DECIMAL(12,2) NOT NULL,
  `generated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_employee_month` (`employee_id` ASC, `month` ASC) VISIBLE,
  INDEX `idx_slip_month` (`month` ASC) VISIBLE,
  CONSTRAINT `fk_slip_employee`
    FOREIGN KEY (`employee_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_slip_run`
    FOREIGN KEY (`month`)
    REFERENCES `medivance`.`payroll_runs` (`month`))
ENGINE = InnoDB
AUTO_INCREMENT = 24
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.sale_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`sale_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `sale_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_no` VARCHAR(100) NULL DEFAULT NULL,
  `pack_size` VARCHAR(100) NULL DEFAULT NULL,
  `sale_rate` DECIMAL(12,2) NULL DEFAULT '0.00',
  `purchase_rate_snapshot` DECIMAL(12,4) NULL DEFAULT NULL,
  `qty` INT NULL DEFAULT '0',
  `bonus` INT NULL DEFAULT '0',
  `discount_pct` DECIMAL(5,2) NULL DEFAULT '0.00',
  `tax_pct` DECIMAL(5,2) NULL DEFAULT '0.00',
  `total` DECIMAL(12,2) NULL DEFAULT '0.00',
  `returned_qty` INT NOT NULL DEFAULT '0',
  `recovery_discount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `recovered_amount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  PRIMARY KEY (`id`),
  INDEX `fk_si_sale` (`sale_id` ASC) VISIBLE,
  INDEX `fk_si_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_si_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`),
  CONSTRAINT `fk_si_sale`
    FOREIGN KEY (`sale_id`)
    REFERENCES `medivance`.`sales` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 5093
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.sales
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`sales` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `invoice_no` VARCHAR(30) NOT NULL,
  `customer_id` INT NOT NULL,
  `salesman_id` INT NULL DEFAULT NULL,
  `delivery_by` INT NULL DEFAULT NULL,
  `date` DATE NOT NULL,
  `total_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `is_locked` TINYINT(1) NULL DEFAULT '0',
  `total_discount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `total_return_amount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `net_collectible` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `total_recovered` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `pending_amount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `recovery_status` ENUM('pending', 'completed') NOT NULL DEFAULT 'pending',
  `printed_at` DATETIME NULL DEFAULT NULL,
  `last_printed_type` ENUM('warranty', 'warranty10', 'non-warranty') NULL DEFAULT NULL,
  `last_printed_by` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_invoice_no` (`invoice_no` ASC) VISIBLE,
  INDEX `fk_sale_customer` (`customer_id` ASC) VISIBLE,
  INDEX `fk_sale_salesman` (`salesman_id` ASC) VISIBLE,
  INDEX `fk_sale_delivery` (`delivery_by` ASC) VISIBLE,
  INDEX `idx_sales_printed_at` (`printed_at` ASC) VISIBLE,
  INDEX `idx_sales_date` (`date` ASC) VISIBLE,
  CONSTRAINT `fk_sale_customer`
    FOREIGN KEY (`customer_id`)
    REFERENCES `medivance`.`customers` (`id`),
  CONSTRAINT `fk_sale_delivery`
    FOREIGN KEY (`delivery_by`)
    REFERENCES `medivance`.`employees` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_sale_salesman`
    FOREIGN KEY (`salesman_id`)
    REFERENCES `medivance`.`employees` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
AUTO_INCREMENT = 2199
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.sales_targets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`sales_targets` (
  `employee_id` INT NOT NULL,
  `target_amount` DECIMAL(12,2) NOT NULL DEFAULT '0.00',
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`employee_id`),
  CONSTRAINT `fk_st_employee`
    FOREIGN KEY (`employee_id`)
    REFERENCES `medivance`.`hr_employees` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.supplier_companies
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`supplier_companies` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `supplier_id` INT NOT NULL,
  `company_id` VARCHAR(20) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_supplier_company` (`supplier_id` ASC, `company_id` ASC) VISIBLE,
  INDEX `fk_sc_company` (`company_id` ASC) VISIBLE,
  CONSTRAINT `fk_sc_company`
    FOREIGN KEY (`company_id`)
    REFERENCES `medivance`.`companies` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_sc_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.supplier_ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`supplier_ledger` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `supplier_id` INT NOT NULL,
  `date` DATE NOT NULL,
  `invoice_no` VARCHAR(100) NULL DEFAULT NULL,
  `description` VARCHAR(500) NULL DEFAULT NULL,
  `dr` DECIMAL(12,2) NULL DEFAULT '0.00',
  `cr` DECIMAL(12,2) NULL DEFAULT '0.00',
  `balance` DECIMAL(12,2) NULL DEFAULT '0.00',
  `reference_type` ENUM('purchase', 'payment', 'adjustment', 'rm_purchase') NULL DEFAULT 'purchase',
  `reference_id` INT NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_sl_supplier` (`supplier_id` ASC) VISIBLE,
  CONSTRAINT `fk_sl_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 92
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.supplier_products
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`supplier_products` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `supplier_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_supplier_product` (`supplier_id` ASC, `product_id` ASC) VISIBLE,
  INDEX `fk_sp_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_sp_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_sp_supplier`
    FOREIGN KEY (`supplier_id`)
    REFERENCES `medivance`.`suppliers` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.suppliers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`suppliers` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `address` TEXT NULL DEFAULT NULL,
  `phone` VARCHAR(50) NULL DEFAULT NULL,
  `supplier_type` ENUM('product', 'raw_material', 'both') NULL DEFAULT 'product',
  `balance` DECIMAL(12,2) NULL DEFAULT '0.00',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`))
ENGINE = InnoDB
AUTO_INCREMENT = 18
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.tax_ledger
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`tax_ledger` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `sale_id` INT NULL DEFAULT NULL,
  `sale_item_id` INT NULL DEFAULT NULL,
  `product_id` INT NULL DEFAULT NULL,
  `sale_date` DATE NOT NULL,
  `invoice_no` VARCHAR(100) NULL DEFAULT NULL,
  `taxable_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `tax_rate` DECIMAL(5,2) NULL DEFAULT '0.00',
  `tax_amount` DECIMAL(12,2) NULL DEFAULT '0.00',
  `submitted_to_fbr` TINYINT(1) NULL DEFAULT '0',
  `fbr_submission_date` DATE NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_tl_sale` (`sale_id` ASC) VISIBLE,
  INDEX `fk_tl_product` (`product_id` ASC) VISIBLE,
  CONSTRAINT `fk_tl_product`
    FOREIGN KEY (`product_id`)
    REFERENCES `medivance`.`products` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tl_sale`
    FOREIGN KEY (`sale_id`)
    REFERENCES `medivance`.`sales` (`id`)
    ON DELETE SET NULL)
ENGINE = InnoDB
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.territories
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`territories` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `area_id` INT NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `fk_terr_area` (`area_id` ASC) VISIBLE,
  CONSTRAINT `fk_terr_area`
    FOREIGN KEY (`area_id`)
    REFERENCES `medivance`.`areas` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 133
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.units_of_measurement
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`units_of_measurement` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(100) NOT NULL,
  `symbol` VARCHAR(20) NOT NULL,
  `base_type` ENUM('count', 'weight', 'volume') NOT NULL,
  `to_base_factor` DECIMAL(18,8) NOT NULL DEFAULT '1.00000000',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_uom_name` (`name` ASC) VISIBLE,
  UNIQUE INDEX `uq_uom_symbol` (`symbol` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 9
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.user_permissions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`user_permissions` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `perm_companies` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_products` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_employees` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_geography` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_customers` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_suppliers` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_purchase` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_view_purchase_rate` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_sale` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_inventory` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_recovery` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_mfg_products` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_mfg_raw_materials` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_mfg_batches` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_mfg_yields` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_finance` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_assets` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_reports` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_tax_ledger` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_hr_employees` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_hr_attendance` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_hr_payroll` TINYINT(1) NOT NULL DEFAULT '0',
  `perm_hr_advances` TINYINT(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_user_permissions` (`user_id` ASC) VISIBLE,
  CONSTRAINT `fk_up_user`
    FOREIGN KEY (`user_id`)
    REFERENCES `medivance`.`users` (`id`)
    ON DELETE CASCADE)
ENGINE = InnoDB
AUTO_INCREMENT = 8
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;

-- ----------------------------------------------------------------------------
-- Table medivance.users
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `medivance`.`users` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(100) NOT NULL,
  `password` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(200) NOT NULL,
  `role` ENUM('admin', 'user') NULL DEFAULT 'admin',
  `is_active` TINYINT(1) NULL DEFAULT '1',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `uq_username` (`username` ASC) VISIBLE)
ENGINE = InnoDB
AUTO_INCREMENT = 5
DEFAULT CHARACTER SET = utf8mb4
COLLATE = utf8mb4_0900_ai_ci;
SET FOREIGN_KEY_CHECKS = 1;
