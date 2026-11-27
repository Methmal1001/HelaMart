-- Finance portal reference data only — no fake transactions. Everything financial comes from real orders,
-- payments, returns, cash handovers and what the finance team records. Safe to re-run.
SET XACT_ABORT ON;
GO

-- ---------------------------------------------------------------- permissions (ids match app/data/finance/access.ts)
INSERT INTO dbo.FinancePermissions (Id, GroupId, GroupLabel, Label, Description, IsSensitive, SortOrder)
SELECT v.* FROM (VALUES
 ('fin.dashboard.view','overview','Overview','View finance overview','KPIs, charts, alerts and upcoming due dates.',0,10),
 ('fin.approvals.view','overview','Overview','Use the approvals inbox','See items waiting for approval.',0,20),
 ('fin.sales.view','sales','Sales & revenue','View sales & revenue','Sales analysis, transactions and order-level financials.',0,30),
 ('fin.payments.view','payments','Payments','View payments','COD, card and shop pickup payments, fees and settlements.',0,40),
 ('fin.payments.manage','payments','Payments','Receive COD cash & review failures','Record agent cash handovers and close failed-payment investigations.',0,50),
 ('fin.bank.view','bank','Bank & cash','View bank & cash','Balances, bank transactions, statements and cash closings.',0,60),
 ('fin.bank.manage','bank','Bank & cash','Record deposits, withdrawals & register closings','Post bank entries and close store cash registers.',1,70),
 ('fin.bank.transfer','bank','Bank & cash','Request bank transfers','Move money between HelaMart accounts (approval needed).',1,80),
 ('fin.recon.view','recon','Reconciliation','View reconciliation','Status, differences and history.',0,90),
 ('fin.recon.manage','recon','Reconciliation','Reconcile & submit','Match, unmatch, import statements, submit for approval.',0,100),
 ('fin.refunds.view','refunds','Refunds & chargebacks','View refunds & chargebacks','Refund requests, history and card disputes.',0,110),
 ('fin.refunds.manage','refunds','Refunds & chargebacks','Pay refunds & respond to chargebacks','Mark refunds paid; submit or accept chargebacks.',1,120),
 ('fin.ar.view','ar','Accounts receivable','View receivables','Corporate invoices, ageing, limits and statements.',0,130),
 ('fin.ar.manage','ar','Accounts receivable','Record receipts & adjustments','Customer payments and receivable adjustments.',1,140),
 ('fin.ap.view','ap','Payables & suppliers','View payables & suppliers','Supplier invoices, ageing, credit notes and statements.',0,150),
 ('fin.ap.manage','ap','Payables & suppliers','Approve invoices, schedule & pay suppliers','Three-way match, payment runs and payments.',1,160),
 ('fin.expenses.view','expenses','Expenses','View expenses','Expense history, categories and comparisons.',0,170),
 ('fin.expenses.manage','expenses','Expenses','Record & pay expenses','Submit expense claims and pay approved expenses.',0,180),
 ('fin.ledger.view','ledger','Accounting & general ledger','View accounting','Accounts, journals, ledger, trial balance, statements.',0,190),
 ('fin.ledger.manage','ledger','Accounting & general ledger','Prepare journals & manage accounts','Create, submit, reverse journals; manage accounts.',1,200),
 ('fin.tax.view','tax','Tax','View tax','VAT summary, periods and history.',0,210),
 ('fin.tax.manage','tax','Tax','Configure tax & post adjustments','Change tax rates and post VAT adjustments.',1,220),
 ('fin.budget.view','budget','Budget & forecasting','View budgets & forecasts','Budget vs actual, variance and forecasts.',0,230),
 ('fin.budget.manage','budget','Budget & forecasting','Create & edit budgets','Prepare budgets and submit them for approval.',0,240),
 ('fin.reports.view','reports','Reports','View & generate reports','The report centre and previews.',0,250),
 ('fin.reports.export','reports','Reports','Export & print','PDF, Excel and CSV from reports and tables.',1,260),
 ('fin.audit.view','control','Control','View audit trail','Read-only history of every finance action.',0,270),
 ('fin.settings.manage','control','Control','Manage finance settings','Company, fiscal year, currency, payment methods, limits.',1,280),
 ('fin.team.manage','control','Control','Manage finance team & permissions','Grant finance access (only permissions you hold).',1,290)
) v(Id, GroupId, GroupLabel, Label, Description, IsSensitive, SortOrder)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FinancePermissions p WHERE p.Id = v.Id);
GO

-- ---------------------------------------------------------------- settings (tax rates are settings — confirm before filing)
IF NOT EXISTS (SELECT 1 FROM dbo.FinanceSettings)
INSERT INTO dbo.FinanceSettings (Id, SettingsJson, FiscalYearStartMonth, LockedThrough, RefundOfficerLimit, ManagerLimit, TransferManagerLimit, DualControl)
VALUES (1, N'{}', 4, NULL, 10000, 2000000, 5000000, 1);
GO

-- ---------------------------------------------------------------- fiscal periods: Jan of last year → Mar of next year
DECLARE @d DATE = DATEFROMPARTS(YEAR(GETDATE()) - 1, 1, 1);
DECLARE @end DATE = DATEFROMPARTS(YEAR(GETDATE()) + 1, 4, 1);
WHILE @d < @end
BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.FinanceFiscalPeriods WHERE PeriodKey = FORMAT(@d, 'yyyy-MM'))
        INSERT INTO dbo.FinanceFiscalPeriods (PeriodKey, FiscalYear, StartDate, EndDate, Status)
        VALUES (FORMAT(@d, 'yyyy-MM'),
                CASE WHEN MONTH(@d) >= 4 THEN CONCAT(YEAR(@d), '/', RIGHT(YEAR(@d) + 1, 2)) ELSE CONCAT(YEAR(@d) - 1, '/', RIGHT(YEAR(@d), 2)) END,
                @d, EOMONTH(@d), 'Open');
    SET @d = DATEADD(MONTH, 1, @d);
END
GO

-- ---------------------------------------------------------------- chart of accounts (codes the posting rules use)
INSERT INTO dbo.FinanceAccounts (Code, Name, AccountType, AccountGroup, ParentCode, IsHeader, CashFlowClass)
SELECT v.* FROM (VALUES
 ('1000','Current Assets','Asset','Current Assets',NULL,1,'operating'),
 ('1500','Non-current Assets','Asset','Non-current Assets',NULL,1,'investing'),
 ('2000','Current Liabilities','Liability','Current Liabilities',NULL,1,'operating'),
 ('2500','Non-current Liabilities','Liability','Non-current Liabilities',NULL,1,'financing'),
 ('3000','Equity','Equity','Equity',NULL,1,'equity'),
 ('4000','Revenue','Revenue','Revenue',NULL,1,'pnl'),
 ('5000','Cost of Sales','COGS','Cost of Sales',NULL,1,'pnl'),
 ('6000','Operating Expenses','Expense','Operating Expenses',NULL,1,'pnl')
) v(Code, Name, AccountType, AccountGroup, ParentCode, IsHeader, CashFlowClass)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FinanceAccounts a WHERE a.Code = v.Code);

INSERT INTO dbo.FinanceAccounts (Code, Name, AccountType, AccountGroup, ParentCode, IsHeader, CashFlowClass)
SELECT v.* FROM (VALUES
 ('1010','Main Bank – Current A/C','Asset','Current Assets','1000',0,'cash'),
 ('1011','Reserve Bank – Savings A/C','Asset','Current Assets','1000',0,'cash'),
 ('1012','Supplier Payments Bank A/C','Asset','Current Assets','1000',0,'cash'),
 ('1020','Cash in Hand – Store Registers','Asset','Current Assets','1000',0,'cash'),
 ('1030','Petty Cash','Asset','Current Assets','1000',0,'cash'),
 ('1021','COD Collections in Transit','Asset','Current Assets','1000',0,'operating'),
 ('1110','Trade Receivables – Corporate','Asset','Current Assets','1000',0,'operating'),
 ('1130','Card Settlements Receivable – Online','Asset','Current Assets','1000',0,'operating'),
 ('1131','Card Settlements Receivable – POS','Asset','Current Assets','1000',0,'operating'),
 ('1150','VAT Input Tax Recoverable','Asset','Current Assets','1000',0,'operating'),
 ('1210','Inventory – Merchandise','Asset','Current Assets','1000',0,'operating'),
 ('1510','Store Equipment & Refrigeration','Asset','Non-current Assets','1500',0,'investing'),
 ('1520','Delivery Vehicles','Asset','Non-current Assets','1500',0,'investing'),
 ('1530','Furniture & Fittings','Asset','Non-current Assets','1500',0,'investing'),
 ('1590','Accumulated Depreciation','Asset','Non-current Assets','1500',0,'depreciation'),
 ('1610','Rental Deposits','Asset','Non-current Assets','1500',0,'investing'),
 ('2010','Trade Payables – Suppliers','Liability','Current Liabilities','2000',0,'operating'),
 ('2030','Accrued Expenses','Liability','Current Liabilities','2000',0,'operating'),
 ('2040','Customer Refunds Payable','Liability','Current Liabilities','2000',0,'operating'),
 ('2050','Customer Store Credit','Liability','Current Liabilities','2000',0,'operating'),
 ('2060','Commission Payable to HelaMart','Liability','Current Liabilities','2000',0,'operating'),
 ('2210','VAT Output Tax','Liability','Current Liabilities','2000',0,'operating'),
 ('2220','VAT Payable','Liability','Current Liabilities','2000',0,'operating'),
 ('2510','Term Loan','Liability','Non-current Liabilities','2500',0,'financing'),
 ('3100','Share Capital','Equity','Equity','3000',0,'financing'),
 ('3200','Retained Earnings','Equity','Equity','3000',0,'equity'),
 ('3300','Dividends Paid','Equity','Equity','3000',0,'financing'),
 ('4010','Sales – Merchandise (Gross)','Revenue','Revenue','4000',0,'pnl'),
 ('4015','Sales Discounts','Revenue','Revenue','4000',0,'pnl'),
 ('4020','Sales Returns','Revenue','Revenue','4000',0,'pnl'),
 ('4030','Delivery Income','Revenue','Revenue','4000',0,'pnl'),
 ('4040','Commission Income','Revenue','Revenue','4000',0,'pnl'),
 ('4090','Interest & Other Income','Revenue','Other Income','4000',0,'pnl'),
 ('5010','Cost of Goods Sold','COGS','Cost of Sales','5000',0,'pnl'),
 ('6010','Employee Salaries','Expense','Operating Expenses','6000',0,'pnl'),
 ('6020','Delivery & Transportation','Expense','Operating Expenses','6000',0,'pnl'),
 ('6030','Warehouse Expenses','Expense','Operating Expenses','6000',0,'pnl'),
 ('6040','Electricity & Water','Expense','Operating Expenses','6000',0,'pnl'),
 ('6050','Internet & Communication','Expense','Operating Expenses','6000',0,'pnl'),
 ('6060','Rent','Expense','Operating Expenses','6000',0,'pnl'),
 ('6070','Marketing & Advertising','Expense','Operating Expenses','6000',0,'pnl'),
 ('6080','Packaging','Expense','Operating Expenses','6000',0,'pnl'),
 ('6090','Maintenance','Expense','Operating Expenses','6000',0,'pnl'),
 ('6110','Payment Gateway Charges','Expense','Operating Expenses','6000',0,'pnl'),
 ('6120','Bank Charges','Expense','Operating Expenses','6000',0,'pnl'),
 ('6130','Administrative Expenses','Expense','Operating Expenses','6000',0,'pnl'),
 ('6140','Other Operational Expenses','Expense','Operating Expenses','6000',0,'pnl'),
 ('6150','Depreciation','Expense','Operating Expenses','6000',0,'pnl'),
 ('6170','Interest Expense','Expense','Finance Costs','6000',0,'pnl'),
 ('6190','Cash Shortages','Expense','Operating Expenses','6000',0,'pnl')
) v(Code, Name, AccountType, AccountGroup, ParentCode, IsHeader, CashFlowClass)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FinanceAccounts a WHERE a.Code = v.Code);
GO

-- ---------------------------------------------------------------- tax & expense categories
INSERT INTO dbo.FinanceTaxCategories (Id, Name, Kind, Rate, AppliesTo, EffectiveFrom)
SELECT v.* FROM (VALUES
 ('VAT-STD','VAT – Standard rate','Standard',18.00,'Standard-rated goods (set per category on the API side)','2024-01-01'),
 ('VAT-EX','VAT – Exempt supplies','Exempt',0.00,'Exempt essentials','2024-01-01'),
 ('VAT-ZR','VAT – Zero-rated','Zero-rated',0.00,'Not used (no exports)','2024-01-01')
) v(Id, Name, Kind, Rate, AppliesTo, EffectiveFrom)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FinanceTaxCategories t WHERE t.Id = v.Id);

INSERT INTO dbo.FinanceExpenseCategories (Id, Name, AccountCode, Department, BudgetOwner, IsSystem, Note)
SELECT v.* FROM (VALUES
 ('product-purchasing','Product Purchasing','1210','Procurement','Procurement head',1,'Inventory through Accounts Payable; expensed as COGS when sold.'),
 ('salaries','Employee Salaries','6010','Human Resources','HR head',0,NULL),
 ('delivery','Delivery and Transportation','6020','Logistics','Logistics head',0,NULL),
 ('warehouse','Warehouse Expenses','6030','Logistics','Logistics head',0,NULL),
 ('utilities','Electricity and Water','6040','Store Operations','Operations head',0,NULL),
 ('internet','Internet and Communication','6050','IT','IT head',0,NULL),
 ('rent','Rent','6060','Administration','Admin head',0,NULL),
 ('marketing','Marketing and Advertising','6070','Marketing','Marketing head',0,NULL),
 ('packaging','Packaging','6080','Store Operations','Operations head',0,NULL),
 ('maintenance','Maintenance','6090','Store Operations','Operations head',0,NULL),
 ('gateway','Payment Gateway Charges','6110','Finance','Finance Manager',1,'Generated from card settlements.'),
 ('bank-charges','Bank Charges','6120','Finance','Finance Manager',1,'Generated from bank statements.'),
 ('admin','Administrative Expenses','6130','Administration','Admin head',0,NULL),
 ('other','Other Operational Expenses','6140','Store Operations','Operations head',0,NULL)
) v(Id, Name, AccountCode, Department, BudgetOwner, IsSystem, Note)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FinanceExpenseCategories c WHERE c.Id = v.Id);
GO

-- ---------------------------------------------------------------- cash accounts every store has (bank accounts are added with real, masked details)
INSERT INTO dbo.FinanceBankAccounts (Id, BankName, AccountName, MaskedNumber, AccountType, BranchName, GlCode, OverdraftLimit, Color)
SELECT v.* FROM (VALUES
 ('CASH','Store cash registers','Cash in Hand – Stores','All registers','Cash','All branches','1020',0,'#D08A1E'),
 ('PETTY','Head office','Petty Cash','Imprest','Cash','Head office','1030',0,'#C2507A')
) v(Id, BankName, AccountName, MaskedNumber, AccountType, BranchName, GlCode, OverdraftLimit, Color)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FinanceBankAccounts b WHERE b.Id = v.Id);
GO
