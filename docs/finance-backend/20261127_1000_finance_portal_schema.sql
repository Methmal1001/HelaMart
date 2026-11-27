-- HelaMart Finance portal: access, ledger, banking, payables, receivables, expenses, refunds,
-- tax, budgets, reconciliation and approvals. Amounts: LKR DECIMAL(18,2). Days: DATE. Times: UTC.
-- Check before applying: StaffId / BranchId / OrderId columns are NVARCHAR(64) without foreign keys to the
-- existing tables; change the types to match dbo.StaffUsers / dbo.Branches / dbo.Orders and add FKs if possible.
SET XACT_ABORT ON;
GO

-- ================================================================ access
IF OBJECT_ID('dbo.FinancePermissions') IS NULL
CREATE TABLE dbo.FinancePermissions (
    Id           NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinancePermissions PRIMARY KEY,
    GroupId      NVARCHAR(30)  NOT NULL,
    GroupLabel   NVARCHAR(60)  NOT NULL,
    Label        NVARCHAR(120) NOT NULL,
    Description  NVARCHAR(400) NOT NULL,
    IsSensitive  BIT           NOT NULL CONSTRAINT DF_FinancePermissions_Sensitive DEFAULT 0,
    SortOrder    INT           NOT NULL
);
GO
IF OBJECT_ID('dbo.FinanceMembers') IS NULL
CREATE TABLE dbo.FinanceMembers (
    Id               NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceMembers PRIMARY KEY,
    StaffId          NVARCHAR(64)  NOT NULL CONSTRAINT UQ_FinanceMembers_Staff UNIQUE,
    FinanceRole      NVARCHAR(30)  NOT NULL CONSTRAINT CK_FinanceMembers_Role CHECK (FinanceRole IN ('Finance Officer','Finance Manager','Finance Controller')),
    Title            NVARCHAR(120) NULL,
    Status           NVARCHAR(12)  NOT NULL CONSTRAINT CK_FinanceMembers_Status CHECK (Status IN ('active','suspended')) CONSTRAINT DF_FinanceMembers_Status DEFAULT 'active',
    GrantedByStaffId NVARCHAR(64)  NOT NULL,
    GrantedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FinanceMembers_GrantedAt DEFAULT SYSUTCDATETIME(),
    UpdatedByStaffId NVARCHAR(64)  NOT NULL,
    UpdatedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FinanceMembers_UpdatedAt DEFAULT SYSUTCDATETIME(),
    RowVer           ROWVERSION
);
GO
IF OBJECT_ID('dbo.FinanceMemberPermissions') IS NULL
CREATE TABLE dbo.FinanceMemberPermissions (
    MemberId         NVARCHAR(40) NOT NULL CONSTRAINT FK_FMP_Member REFERENCES dbo.FinanceMembers(Id) ON DELETE CASCADE,
    PermissionId     NVARCHAR(40) NOT NULL CONSTRAINT FK_FMP_Permission REFERENCES dbo.FinancePermissions(Id),
    GrantedByStaffId NVARCHAR(64) NOT NULL,
    GrantedAt        DATETIME2(3) NOT NULL CONSTRAINT DF_FMP_GrantedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_FinanceMemberPermissions PRIMARY KEY (MemberId, PermissionId)
);
GO
IF OBJECT_ID('dbo.FinanceAccessLog') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceAccessLog (
        Id            BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_FinanceAccessLog PRIMARY KEY,
        At            DATETIME2(3)  NOT NULL CONSTRAINT DF_FinanceAccessLog_At DEFAULT SYSUTCDATETIME(),
        ActorStaffId  NVARCHAR(64)  NOT NULL,
        ActorName     NVARCHAR(120) NOT NULL,
        Action        NVARCHAR(60)  NOT NULL,
        TargetStaffId NVARCHAR(64)  NULL,
        TargetName    NVARCHAR(120) NOT NULL,
        Detail        NVARCHAR(400) NOT NULL
    );
    CREATE INDEX IX_FinanceAccessLog_At ON dbo.FinanceAccessLog(At DESC);
END
GO

-- ================================================================ settings & periods
IF OBJECT_ID('dbo.FinanceSettings') IS NULL
CREATE TABLE dbo.FinanceSettings (
    Id                   INT           NOT NULL CONSTRAINT PK_FinanceSettings PRIMARY KEY CONSTRAINT CK_FinanceSettings_Single CHECK (Id = 1),
    SettingsJson         NVARCHAR(MAX) NOT NULL,   -- the portal's FinanceSettings object (see composables/useFinance.ts)
    FiscalYearStartMonth TINYINT       NOT NULL CONSTRAINT CK_FinanceSettings_Month CHECK (FiscalYearStartMonth BETWEEN 1 AND 12),
    LockedThrough        DATE          NULL,       -- no postings on or before this day
    RefundOfficerLimit   DECIMAL(18,2) NOT NULL,
    ManagerLimit         DECIMAL(18,2) NOT NULL,
    TransferManagerLimit DECIMAL(18,2) NOT NULL,
    DualControl          BIT           NOT NULL,
    UpdatedAt            DATETIME2(3)  NOT NULL CONSTRAINT DF_FinanceSettings_UpdatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedByStaffId     NVARCHAR(64)  NULL,
    CONSTRAINT CK_FinanceSettings_Limits CHECK (ManagerLimit > RefundOfficerLimit)
);
GO
IF OBJECT_ID('dbo.FinanceFiscalPeriods') IS NULL
CREATE TABLE dbo.FinanceFiscalPeriods (
    PeriodKey   CHAR(7)      NOT NULL CONSTRAINT PK_FinanceFiscalPeriods PRIMARY KEY,   -- 'YYYY-MM'
    FiscalYear  CHAR(7)      NOT NULL,                                                   -- '2026/27'
    StartDate   DATE         NOT NULL,
    EndDate     DATE         NOT NULL,
    Status      NVARCHAR(10) NOT NULL CONSTRAINT CK_FinanceFiscalPeriods_Status CHECK (Status IN ('Open','Closed','Locked')),
    ClosedBy    NVARCHAR(64) NULL,
    ClosedAt    DATETIME2(3) NULL
);
GO

-- ================================================================ chart of accounts & ledger
IF OBJECT_ID('dbo.FinanceAccounts') IS NULL
CREATE TABLE dbo.FinanceAccounts (
    Code          NVARCHAR(10)  NOT NULL CONSTRAINT PK_FinanceAccounts PRIMARY KEY,
    Name          NVARCHAR(120) NOT NULL,
    AccountType   NVARCHAR(10)  NOT NULL CONSTRAINT CK_FinanceAccounts_Type CHECK (AccountType IN ('Asset','Liability','Equity','Revenue','COGS','Expense')),
    AccountGroup  NVARCHAR(40)  NOT NULL,
    ParentCode    NVARCHAR(10)  NULL CONSTRAINT FK_FinanceAccounts_Parent REFERENCES dbo.FinanceAccounts(Code),
    IsHeader      BIT           NOT NULL CONSTRAINT DF_FinanceAccounts_Header DEFAULT 0,
    CashFlowClass NVARCHAR(14)  NOT NULL CONSTRAINT CK_FinanceAccounts_Flow CHECK (CashFlowClass IN ('cash','operating','investing','financing','equity','pnl','depreciation')),
    Status        NVARCHAR(10)  NOT NULL CONSTRAINT CK_FinanceAccounts_Status CHECK (Status IN ('Active','Inactive')) CONSTRAINT DF_FinanceAccounts_Status DEFAULT 'Active',
    CreatedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_FinanceAccounts_CreatedAt DEFAULT SYSUTCDATETIME()
);
GO
IF OBJECT_ID('dbo.FinanceJournals') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceJournals (
        Id                NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceJournals PRIMARY KEY,
        Number            NVARCHAR(40)  NOT NULL,
        EntryDate         DATE          NOT NULL,       -- the business day of the event (never a month-end summary)
        Memo              NVARCHAR(300) NOT NULL,
        Source            NVARCHAR(10)  NOT NULL CONSTRAINT CK_FinanceJournals_Source CHECK (Source IN ('System','Manual')),
        Kind              NVARCHAR(30)  NOT NULL,       -- SALES, COGS, RETURNS, REFUND-PAY, CARD-SETTLE, COD-HANDOVER, CASH-DEPOSIT, PURCHASES, SUP-PAY, EXPENSES, EXP-PAY, VAT, OPENING, MANUAL…
        SourceRef         NVARCHAR(80)  NULL,           -- e.g. order id; makes system postings idempotent
        Status            NVARCHAR(20)  NOT NULL CONSTRAINT CK_FinanceJournals_Status CHECK (Status IN ('Draft','Pending Approval','Posted','Reversed','Rejected')),
        ReversalOf        NVARCHAR(40)  NULL CONSTRAINT FK_FinanceJournals_Reversal REFERENCES dbo.FinanceJournals(Id),
        TotalDebit        DECIMAL(18,2) NOT NULL,
        TotalCredit       DECIMAL(18,2) NOT NULL,
        CreatedByStaffId  NVARCHAR(64)  NOT NULL,
        CreatedByName     NVARCHAR(120) NOT NULL,
        CreatedAt         DATETIME2(3)  NOT NULL CONSTRAINT DF_FinanceJournals_CreatedAt DEFAULT SYSUTCDATETIME(),
        ApprovedByStaffId NVARCHAR(64)  NULL,
        ApprovedByName    NVARCHAR(120) NULL,
        ApprovedAt        DATETIME2(3)  NULL,
        CONSTRAINT CK_FinanceJournals_Balanced CHECK (TotalDebit = TotalCredit AND TotalDebit > 0)
    );
    CREATE INDEX IX_FinanceJournals_Date ON dbo.FinanceJournals(EntryDate, Status);
    CREATE UNIQUE INDEX UX_FinanceJournals_SourceRef ON dbo.FinanceJournals(Kind, SourceRef) WHERE SourceRef IS NOT NULL AND Status <> 'Rejected';
END
GO
IF OBJECT_ID('dbo.FinanceJournalLines') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceJournalLines (
        Id          BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_FinanceJournalLines PRIMARY KEY,
        JournalId   NVARCHAR(40)  NOT NULL CONSTRAINT FK_FJL_Journal REFERENCES dbo.FinanceJournals(Id) ON DELETE CASCADE,
        LineNo      INT           NOT NULL,
        AccountCode NVARCHAR(10)  NOT NULL CONSTRAINT FK_FJL_Account REFERENCES dbo.FinanceAccounts(Code),
        Debit       DECIMAL(18,2) NOT NULL CONSTRAINT DF_FJL_Debit DEFAULT 0,
        Credit      DECIMAL(18,2) NOT NULL CONSTRAINT DF_FJL_Credit DEFAULT 0,
        Memo        NVARCHAR(200) NULL,
        BranchId    NVARCHAR(64)  NULL,
        CONSTRAINT CK_FJL_Amounts CHECK (Debit >= 0 AND Credit >= 0 AND (Debit = 0 OR Credit = 0) AND Debit + Credit > 0),
        CONSTRAINT UQ_FJL_Line UNIQUE (JournalId, LineNo)
    );
    CREATE INDEX IX_FJL_Account ON dbo.FinanceJournalLines(AccountCode) INCLUDE (Debit, Credit, JournalId);
END
GO
CREATE OR ALTER VIEW dbo.vw_FinanceLedger AS
SELECT j.Id AS JournalId, j.EntryDate, j.Memo, j.Kind, j.Source, l.LineNo, l.AccountCode, a.Name AS AccountName,
       a.AccountType, l.Debit, l.Credit, l.Debit - l.Credit AS DebitMinusCredit, l.BranchId
FROM dbo.FinanceJournalLines l
JOIN dbo.FinanceJournals j ON j.Id = l.JournalId
JOIN dbo.FinanceAccounts a ON a.Code = l.AccountCode
WHERE j.Status IN ('Posted','Reversed');
GO

-- ================================================================ bank & cash
IF OBJECT_ID('dbo.FinanceBankAccounts') IS NULL
CREATE TABLE dbo.FinanceBankAccounts (
    Id             NVARCHAR(20)  NOT NULL CONSTRAINT PK_FinanceBankAccounts PRIMARY KEY,
    BankName       NVARCHAR(100) NOT NULL,
    AccountName    NVARCHAR(100) NOT NULL,
    MaskedNumber   NVARCHAR(40)  NOT NULL,     -- never the full number
    AccountType    NVARCHAR(10)  NOT NULL CONSTRAINT CK_FBA_Type CHECK (AccountType IN ('Current','Savings','Cash')),
    BranchName     NVARCHAR(60)  NULL,
    GlCode         NVARCHAR(10)  NOT NULL CONSTRAINT FK_FBA_Gl REFERENCES dbo.FinanceAccounts(Code),
    OverdraftLimit DECIMAL(18,2) NOT NULL CONSTRAINT DF_FBA_OD DEFAULT 0,
    Color          CHAR(7)       NULL,
    IsActive       BIT           NOT NULL CONSTRAINT DF_FBA_Active DEFAULT 1
);
GO
IF OBJECT_ID('dbo.FinanceBankTransactions') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceBankTransactions (
        Id               NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceBankTransactions PRIMARY KEY,
        BankAccountId    NVARCHAR(20)  NOT NULL CONSTRAINT FK_FBT_Account REFERENCES dbo.FinanceBankAccounts(Id),
        TxnDate          DATE          NOT NULL,
        TxnType          NVARCHAR(30)  NOT NULL,     -- values of BankTxn['type'] in the frontend
        Description      NVARCHAR(300) NOT NULL,
        Reference        NVARCHAR(80)  NOT NULL,
        Counterparty     NVARCHAR(150) NULL,
        Inflow           DECIMAL(18,2) NOT NULL CONSTRAINT DF_FBT_In DEFAULT 0,
        Outflow          DECIMAL(18,2) NOT NULL CONSTRAINT DF_FBT_Out DEFAULT 0,
        JournalId        NVARCHAR(40)  NULL CONSTRAINT FK_FBT_Journal REFERENCES dbo.FinanceJournals(Id),
        IsReconciled     BIT           NOT NULL CONSTRAINT DF_FBT_Rec DEFAULT 0,
        CreatedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FBT_CreatedAt DEFAULT SYSUTCDATETIME(),
        CreatedByStaffId NVARCHAR(64)  NULL,
        CONSTRAINT CK_FBT_OneSide CHECK (Inflow >= 0 AND Outflow >= 0 AND (Inflow = 0 OR Outflow = 0) AND Inflow + Outflow > 0)
    );
    CREATE INDEX IX_FBT_AccountDate ON dbo.FinanceBankTransactions(BankAccountId, TxnDate);
END
GO
IF OBJECT_ID('dbo.FinanceBankTransfers') IS NULL
CREATE TABLE dbo.FinanceBankTransfers (
    Id                 NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceBankTransfers PRIMARY KEY,
    FromAccountId      NVARCHAR(20)  NOT NULL CONSTRAINT FK_FBTr_From REFERENCES dbo.FinanceBankAccounts(Id),
    ToAccountId        NVARCHAR(20)  NOT NULL CONSTRAINT FK_FBTr_To REFERENCES dbo.FinanceBankAccounts(Id),
    Amount             DECIMAL(18,2) NOT NULL CONSTRAINT CK_FBTr_Amount CHECK (Amount > 0),
    TransferDate       DATE          NOT NULL,
    Purpose            NVARCHAR(200) NOT NULL,
    Status             NVARCHAR(20)  NOT NULL CONSTRAINT CK_FBTr_Status CHECK (Status IN ('Pending Approval','Completed','Rejected')),
    RequestedByStaffId NVARCHAR(64)  NOT NULL,
    RequestedByName    NVARCHAR(120) NOT NULL,
    RequestedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FBTr_At DEFAULT SYSUTCDATETIME(),
    DecidedByStaffId   NVARCHAR(64)  NULL,
    DecidedAt          DATETIME2(3)  NULL,
    RejectionReason    NVARCHAR(300) NULL,
    JournalId          NVARCHAR(40)  NULL CONSTRAINT FK_FBTr_Journal REFERENCES dbo.FinanceJournals(Id),
    CONSTRAINT CK_FBTr_Different CHECK (FromAccountId <> ToAccountId)
);
GO
IF OBJECT_ID('dbo.FinanceCashClosings') IS NULL
CREATE TABLE dbo.FinanceCashClosings (
    Id              NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceCashClosings PRIMARY KEY,
    BranchId        NVARCHAR(64)  NOT NULL,
    ClosingDate     DATE          NOT NULL,
    FloatAmount     DECIMAL(18,2) NOT NULL,
    CashSales       DECIMAL(18,2) NOT NULL,
    CodHandovers    DECIMAL(18,2) NOT NULL,
    CashRefunds     DECIMAL(18,2) NOT NULL,
    Expected        DECIMAL(18,2) NOT NULL,
    Counted         DECIMAL(18,2) NULL,
    Variance        DECIMAL(18,2) NOT NULL CONSTRAINT DF_FCC_Var DEFAULT 0,
    Deposited       DECIMAL(18,2) NOT NULL CONSTRAINT DF_FCC_Dep DEFAULT 0,
    Status          NVARCHAR(10)  NOT NULL CONSTRAINT CK_FCC_Status CHECK (Status IN ('Open','Closed','Variance')),
    ClosedByStaffId NVARCHAR(64)  NULL,
    ClosedByName    NVARCHAR(120) NULL,
    ClosedAt        DATETIME2(3)  NULL,
    CONSTRAINT UQ_FCC_BranchDay UNIQUE (BranchId, ClosingDate)
);
GO
IF OBJECT_ID('dbo.FinanceGatewaySettlements') IS NULL
CREATE TABLE dbo.FinanceGatewaySettlements (
    Id                NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceGatewaySettlements PRIMARY KEY,
    Gateway           NVARCHAR(60)  NOT NULL,
    SettlementDate    DATE          NOT NULL,
    TransactionCount  INT           NOT NULL,
    GrossAmount       DECIMAL(18,2) NOT NULL,
    FeeAmount         DECIMAL(18,2) NOT NULL,
    RefundDeductions  DECIMAL(18,2) NOT NULL CONSTRAINT DF_FGS_Ref DEFAULT 0,
    NetAmount         AS (GrossAmount - FeeAmount - RefundDeductions) PERSISTED,
    BankTransactionId NVARCHAR(40)  NULL CONSTRAINT FK_FGS_Bank REFERENCES dbo.FinanceBankTransactions(Id),
    Status            NVARCHAR(12)  NOT NULL CONSTRAINT CK_FGS_Status CHECK (Status IN ('Pending','Settled','Missing')),
    CONSTRAINT UQ_FGS UNIQUE (Gateway, SettlementDate)
);
GO

-- ================================================================ suppliers & payables
IF OBJECT_ID('dbo.FinanceSuppliers') IS NULL
CREATE TABLE dbo.FinanceSuppliers (
    Id               NVARCHAR(20)  NOT NULL CONSTRAINT PK_FinanceSuppliers PRIMARY KEY,
    Name             NVARCHAR(150) NOT NULL,
    Category         NVARCHAR(60)  NOT NULL,
    ContactName      NVARCHAR(100) NULL,
    Phone            NVARCHAR(30)  NULL,
    Email            NVARCHAR(200) NULL,
    PaymentTermsDays INT           NOT NULL CONSTRAINT CK_FS_Terms CHECK (PaymentTermsDays BETWEEN 0 AND 180),
    VatNumber        NVARCHAR(40)  NULL,
    IsVatRegistered  BIT           NOT NULL,
    BankMasked       NVARCHAR(80)  NULL,
    Rating           TINYINT       NULL CONSTRAINT CK_FS_Rating CHECK (Rating BETWEEN 1 AND 5),
    Status           NVARCHAR(10)  NOT NULL CONSTRAINT DF_FS_Status DEFAULT 'Active'
);
GO
IF OBJECT_ID('dbo.FinancePurchaseInvoices') IS NULL
BEGIN
    CREATE TABLE dbo.FinancePurchaseInvoices (
        Id                NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinancePurchaseInvoices PRIMARY KEY,
        SupplierId        NVARCHAR(20)  NOT NULL CONSTRAINT FK_FPI_Supplier REFERENCES dbo.FinanceSuppliers(Id),
        InvoiceNumber     NVARCHAR(40)  NOT NULL,
        InvoiceDate       DATE          NOT NULL,
        DueDate           DATE          NOT NULL,
        NetAmount         DECIMAL(18,2) NOT NULL,
        VatAmount         DECIMAL(18,2) NOT NULL CONSTRAINT DF_FPI_Vat DEFAULT 0,
        TotalAmount       AS (NetAmount + VatAmount) PERSISTED,
        CreditedAmount    DECIMAL(18,2) NOT NULL CONSTRAINT DF_FPI_Cred DEFAULT 0,
        PaidAmount        DECIMAL(18,2) NOT NULL CONSTRAINT DF_FPI_Paid DEFAULT 0,
        Outstanding       AS (NetAmount + VatAmount - CreditedAmount - PaidAmount) PERSISTED,
        Status            NVARCHAR(16)  NOT NULL CONSTRAINT CK_FPI_Status CHECK (Status IN ('Unpaid','Partially Paid','Paid','Overdue')),
        ApprovalStatus    NVARCHAR(10)  NOT NULL CONSTRAINT CK_FPI_Approval CHECK (ApprovalStatus IN ('Pending','Approved','Rejected')),
        ApprovedByStaffId NVARCHAR(64)  NULL,
        ApprovedAt        DATETIME2(3)  NULL,
        JournalId         NVARCHAR(40)  NULL CONSTRAINT FK_FPI_Journal REFERENCES dbo.FinanceJournals(Id),
        CONSTRAINT UQ_FPI_Number UNIQUE (SupplierId, InvoiceNumber),
        CONSTRAINT CK_FPI_Amounts CHECK (NetAmount > 0 AND VatAmount >= 0 AND CreditedAmount >= 0 AND PaidAmount >= 0 AND DueDate >= InvoiceDate)
    );
    CREATE INDEX IX_FPI_Due ON dbo.FinancePurchaseInvoices(Status, DueDate);
END
GO
IF OBJECT_ID('dbo.FinanceSupplierCreditNotes') IS NULL
CREATE TABLE dbo.FinanceSupplierCreditNotes (
    Id          NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceSupplierCreditNotes PRIMARY KEY,
    SupplierId  NVARCHAR(20)  NOT NULL CONSTRAINT FK_FSCN_Supplier REFERENCES dbo.FinanceSuppliers(Id),
    InvoiceId   NVARCHAR(40)  NOT NULL CONSTRAINT FK_FSCN_Invoice REFERENCES dbo.FinancePurchaseInvoices(Id),
    NoteDate    DATE          NOT NULL,
    NetAmount   DECIMAL(18,2) NOT NULL,
    VatAmount   DECIMAL(18,2) NOT NULL,
    TotalAmount AS (NetAmount + VatAmount) PERSISTED,
    Reason      NVARCHAR(200) NOT NULL,
    JournalId   NVARCHAR(40)  NULL CONSTRAINT FK_FSCN_Journal REFERENCES dbo.FinanceJournals(Id)
);
GO
IF OBJECT_ID('dbo.FinancePaymentRuns') IS NULL
CREATE TABLE dbo.FinancePaymentRuns (
    Id                 NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinancePaymentRuns PRIMARY KEY,
    SupplierId         NVARCHAR(20)  NOT NULL CONSTRAINT FK_FPR_Supplier REFERENCES dbo.FinanceSuppliers(Id),
    ScheduledDate      DATE          NOT NULL,
    Amount             DECIMAL(18,2) NOT NULL CONSTRAINT CK_FPR_Amount CHECK (Amount > 0),
    Note               NVARCHAR(200) NULL,
    Status             NVARCHAR(20)  NOT NULL CONSTRAINT CK_FPR_Status CHECK (Status IN ('Pending Approval','Approved','Paid','Rejected')),
    RequestedByStaffId NVARCHAR(64)  NOT NULL,
    RequestedByName    NVARCHAR(120) NOT NULL,
    RequestedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FPR_At DEFAULT SYSUTCDATETIME(),
    DecidedByStaffId   NVARCHAR(64)  NULL,
    DecidedAt          DATETIME2(3)  NULL,
    RejectionReason    NVARCHAR(300) NULL
);
GO
IF OBJECT_ID('dbo.FinancePaymentRunInvoices') IS NULL
CREATE TABLE dbo.FinancePaymentRunInvoices (
    RunId     NVARCHAR(40) NOT NULL CONSTRAINT FK_FPRI_Run REFERENCES dbo.FinancePaymentRuns(Id) ON DELETE CASCADE,
    InvoiceId NVARCHAR(40) NOT NULL CONSTRAINT FK_FPRI_Invoice REFERENCES dbo.FinancePurchaseInvoices(Id),
    CONSTRAINT PK_FinancePaymentRunInvoices PRIMARY KEY (RunId, InvoiceId)
);
GO
IF OBJECT_ID('dbo.FinanceSupplierPayments') IS NULL
CREATE TABLE dbo.FinanceSupplierPayments (
    Id                NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceSupplierPayments PRIMARY KEY,
    InvoiceId         NVARCHAR(40)  NOT NULL CONSTRAINT FK_FSP_Invoice REFERENCES dbo.FinancePurchaseInvoices(Id),
    RunId             NVARCHAR(40)  NULL CONSTRAINT FK_FSP_Run REFERENCES dbo.FinancePaymentRuns(Id),
    PaymentDate       DATE          NOT NULL,
    Amount            DECIMAL(18,2) NOT NULL CONSTRAINT CK_FSP_Amount CHECK (Amount > 0),
    Method            NVARCHAR(16)  NOT NULL CONSTRAINT CK_FSP_Method CHECK (Method IN ('Bank Transfer','Cheque')),
    Reference         NVARCHAR(60)  NOT NULL,
    BankTransactionId NVARCHAR(40)  NULL CONSTRAINT FK_FSP_Bank REFERENCES dbo.FinanceBankTransactions(Id),
    JournalId         NVARCHAR(40)  NULL CONSTRAINT FK_FSP_Journal REFERENCES dbo.FinanceJournals(Id),
    CreatedByStaffId  NVARCHAR(64)  NOT NULL
);
GO

-- ================================================================ corporate receivables
IF OBJECT_ID('dbo.FinanceCustomerAccounts') IS NULL
CREATE TABLE dbo.FinanceCustomerAccounts (
    Id          NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceCustomerAccounts PRIMARY KEY,
    Name        NVARCHAR(150) NOT NULL,
    Email       NVARCHAR(200) NULL,
    Phone       NVARCHAR(30)  NULL,
    TermsDays   INT           NOT NULL,
    CreditLimit DECIMAL(18,2) NOT NULL,
    BranchId    NVARCHAR(64)  NULL,
    CustomerId  NVARCHAR(64)  NULL,      -- link to the existing storefront customer, when there is one
    Status      NVARCHAR(10)  NOT NULL CONSTRAINT DF_FCA_Status DEFAULT 'Active'
);
GO
IF OBJECT_ID('dbo.FinanceReceivableAdjustments') IS NULL
CREATE TABLE dbo.FinanceReceivableAdjustments (
    Id               NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceReceivableAdjustments PRIMARY KEY,
    OrderId          NVARCHAR(64)  NOT NULL,   -- the credit-account order (invoice)
    AdjustmentDate   DATE          NOT NULL,
    Amount           DECIMAL(18,2) NOT NULL CONSTRAINT CK_FRA_Amount CHECK (Amount > 0),
    Reason           NVARCHAR(200) NOT NULL,
    JournalId        NVARCHAR(40)  NULL CONSTRAINT FK_FRA_Journal REFERENCES dbo.FinanceJournals(Id),
    CreatedByStaffId NVARCHAR(64)  NOT NULL
);
GO
IF OBJECT_ID('dbo.FinanceCustomerReceipts') IS NULL
CREATE TABLE dbo.FinanceCustomerReceipts (
    Id                NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceCustomerReceipts PRIMARY KEY,
    OrderId           NVARCHAR(64)  NOT NULL,
    ReceiptDate       DATE          NOT NULL,
    Amount            DECIMAL(18,2) NOT NULL CONSTRAINT CK_FCR_Amount CHECK (Amount > 0),
    Method            NVARCHAR(20)  NOT NULL,
    Reference         NVARCHAR(60)  NOT NULL,
    BankTransactionId NVARCHAR(40)  NULL CONSTRAINT FK_FCR_Bank REFERENCES dbo.FinanceBankTransactions(Id),
    JournalId         NVARCHAR(40)  NULL CONSTRAINT FK_FCR_Journal REFERENCES dbo.FinanceJournals(Id),
    CreatedByStaffId  NVARCHAR(64)  NOT NULL
);
GO

-- ================================================================ expenses
IF OBJECT_ID('dbo.FinanceExpenseCategories') IS NULL
CREATE TABLE dbo.FinanceExpenseCategories (
    Id          NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceExpenseCategories PRIMARY KEY,
    Name        NVARCHAR(80)  NOT NULL CONSTRAINT UQ_FEC_Name UNIQUE,
    AccountCode NVARCHAR(10)  NOT NULL CONSTRAINT FK_FEC_Account REFERENCES dbo.FinanceAccounts(Code),
    Department  NVARCHAR(60)  NOT NULL,
    BudgetOwner NVARCHAR(100) NULL,
    IsSystem    BIT           NOT NULL CONSTRAINT DF_FEC_System DEFAULT 0,
    IsActive    BIT           NOT NULL CONSTRAINT DF_FEC_Active DEFAULT 1,
    Note        NVARCHAR(300) NULL
);
GO
IF OBJECT_ID('dbo.FinanceExpenses') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceExpenses (
        Id                 NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceExpenses PRIMARY KEY,
        ExpenseDate        DATE          NOT NULL,
        CategoryId         NVARCHAR(40)  NOT NULL CONSTRAINT FK_FE_Category REFERENCES dbo.FinanceExpenseCategories(Id),
        Vendor             NVARCHAR(150) NOT NULL,
        Description        NVARCHAR(300) NOT NULL,
        Department         NVARCHAR(60)  NOT NULL,
        BranchId           NVARCHAR(64)  NULL,           -- NULL = head office ('HO' in the API)
        Amount             DECIMAL(18,2) NOT NULL CONSTRAINT CK_FE_Amount CHECK (Amount > 0),
        TaxAmount          DECIMAL(18,2) NOT NULL CONSTRAINT DF_FE_Tax DEFAULT 0,
        Total              AS (Amount + TaxAmount) PERSISTED,
        Method             NVARCHAR(16)  NOT NULL CONSTRAINT CK_FE_Method CHECK (Method IN ('Bank Transfer','Petty Cash','Cheque','Card')),
        Status             NVARCHAR(10)  NOT NULL CONSTRAINT CK_FE_Status CHECK (Status IN ('Pending','Approved','Paid','Rejected')),
        IsRecurring        BIT           NOT NULL CONSTRAINT DF_FE_Rec DEFAULT 0,
        IsSystem           BIT           NOT NULL CONSTRAINT DF_FE_Sys DEFAULT 0,
        SubmittedByStaffId NVARCHAR(64)  NOT NULL,
        SubmittedByName    NVARCHAR(120) NOT NULL,
        SubmittedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FE_At DEFAULT SYSUTCDATETIME(),
        DecidedByStaffId   NVARCHAR(64)  NULL,
        DecidedByName      NVARCHAR(120) NULL,
        DecidedAt          DATETIME2(3)  NULL,
        RejectionReason    NVARCHAR(300) NULL,
        PaidDate           DATE          NULL,
        AccrualJournalId   NVARCHAR(40)  NULL CONSTRAINT FK_FE_AccJ REFERENCES dbo.FinanceJournals(Id),
        PaymentJournalId   NVARCHAR(40)  NULL CONSTRAINT FK_FE_PayJ REFERENCES dbo.FinanceJournals(Id),
        CONSTRAINT CK_FE_PettyLimit CHECK (Method <> 'Petty Cash' OR Amount + TaxAmount <= 25000)
    );
    CREATE INDEX IX_FE_DateStatus ON dbo.FinanceExpenses(ExpenseDate, Status);
END
GO
IF OBJECT_ID('dbo.FinanceExpenseAttachments') IS NULL
CREATE TABLE dbo.FinanceExpenseAttachments (
    Id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_FinanceExpenseAttachments PRIMARY KEY,
    ExpenseId   NVARCHAR(40)  NOT NULL CONSTRAINT FK_FEA_Expense REFERENCES dbo.FinanceExpenses(Id) ON DELETE CASCADE,
    MediaFileId NVARCHAR(64)  NULL,            -- existing dbo.MediaFiles, once uploads are wired
    FileName    NVARCHAR(200) NOT NULL,
    UploadedAt  DATETIME2(3)  NOT NULL CONSTRAINT DF_FEA_At DEFAULT SYSUTCDATETIME()
);
GO

-- ================================================================ refunds & chargebacks (finance view of existing returns / credit notes)
IF OBJECT_ID('dbo.FinanceRefunds') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceRefunds (
        Id               NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceRefunds PRIMARY KEY,
        OrderId          NVARCHAR(64)  NOT NULL,
        ReturnId         NVARCHAR(64)  NULL,       -- the existing return / credit note it comes from
        PaymentRef       NVARCHAR(64)  NULL,
        CustomerName     NVARCHAR(150) NOT NULL,
        Method           NVARCHAR(20)  NOT NULL,
        Kind             NVARCHAR(20)  NOT NULL CONSTRAINT CK_FR_Kind CHECK (Kind IN ('Product Return','Customer Request','Cancelled Order','Failed Payment')),
        RefundType       NVARCHAR(8)   NOT NULL CONSTRAINT CK_FR_Type CHECK (RefundType IN ('Full','Partial')),
        NetAmount        DECIMAL(18,2) NOT NULL CONSTRAINT DF_FR_Net DEFAULT 0,
        TaxAmount        DECIMAL(18,2) NOT NULL CONSTRAINT DF_FR_Tax DEFAULT 0,
        CostAmount       DECIMAL(18,2) NOT NULL CONSTRAINT DF_FR_Cost DEFAULT 0,
        Amount           DECIMAL(18,2) NOT NULL CONSTRAINT CK_FR_Amount CHECK (Amount > 0),
        Reason           NVARCHAR(200) NOT NULL,
        RequestDate      DATE          NOT NULL,
        ApprovalStatus   NVARCHAR(10)  NOT NULL CONSTRAINT CK_FR_Approval CHECK (ApprovalStatus IN ('Pending','Approved','Rejected')),
        RefundStatus     NVARCHAR(12)  NOT NULL CONSTRAINT CK_FR_Status CHECK (RefundStatus IN ('Pending','Processing','Completed','Cancelled')),
        DecidedByStaffId NVARCHAR(64)  NULL,
        DecidedByName    NVARCHAR(120) NULL,
        DecidedAt        DATETIME2(3)  NULL,
        RejectionReason  NVARCHAR(300) NULL,
        ProcessedDate    DATE          NULL,
        ReturnJournalId  NVARCHAR(40)  NULL CONSTRAINT FK_FR_RetJ REFERENCES dbo.FinanceJournals(Id),
        PaymentJournalId NVARCHAR(40)  NULL CONSTRAINT FK_FR_PayJ REFERENCES dbo.FinanceJournals(Id),
        CONSTRAINT CK_FR_Split CHECK (NetAmount = 0 OR NetAmount + TaxAmount = Amount)
    );
    CREATE INDEX IX_FR_Status ON dbo.FinanceRefunds(ApprovalStatus, RefundStatus, RequestDate);
END
GO
IF OBJECT_ID('dbo.FinanceChargebacks') IS NULL
CREATE TABLE dbo.FinanceChargebacks (
    Id                 NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceChargebacks PRIMARY KEY,
    PaymentRef         NVARCHAR(64)  NOT NULL,
    OrderId            NVARCHAR(64)  NOT NULL,
    CustomerName       NVARCHAR(150) NOT NULL,
    CardMasked         NVARCHAR(40)  NOT NULL,      -- e.g. 'Visa •••• 4242' — never a full card number
    Amount             DECIMAL(18,2) NOT NULL,
    ReasonCode         NVARCHAR(10)  NOT NULL,
    Reason             NVARCHAR(150) NOT NULL,
    OpenedDate         DATE          NOT NULL,
    RespondBy          DATE          NOT NULL,
    Status             NVARCHAR(20)  NOT NULL CONSTRAINT CK_FCB_Status CHECK (Status IN ('Under Review','Evidence Submitted','Won','Lost')),
    RespondedByStaffId NVARCHAR(64)  NULL,
    RespondedAt        DATETIME2(3)  NULL
);
GO

-- ================================================================ tax
IF OBJECT_ID('dbo.FinanceTaxCategories') IS NULL
CREATE TABLE dbo.FinanceTaxCategories (
    Id            NVARCHAR(20)  NOT NULL CONSTRAINT PK_FinanceTaxCategories PRIMARY KEY,
    Name          NVARCHAR(80)  NOT NULL,
    Kind          NVARCHAR(12)  NOT NULL CONSTRAINT CK_FTC_Kind CHECK (Kind IN ('Standard','Exempt','Zero-rated')),
    Rate          DECIMAL(5,2)  NOT NULL CONSTRAINT CK_FTC_Rate CHECK (Rate BETWEEN 0 AND 100),
    AppliesTo     NVARCHAR(300) NULL,
    EffectiveFrom DATE          NOT NULL,
    IsActive      BIT           NOT NULL CONSTRAINT DF_FTC_Active DEFAULT 1
);
GO
IF OBJECT_ID('dbo.FinanceVatReturns') IS NULL
CREATE TABLE dbo.FinanceVatReturns (
    PeriodKey           CHAR(7)       NOT NULL CONSTRAINT PK_FinanceVatReturns PRIMARY KEY CONSTRAINT FK_FVR_Period REFERENCES dbo.FinanceFiscalPeriods(PeriodKey),
    OutputTax           DECIMAL(18,2) NOT NULL,
    InputTax            DECIMAL(18,2) NOT NULL,
    NetVat              AS (OutputTax - InputTax) PERSISTED,
    DueDate             DATE          NOT NULL,
    PaidAmount          DECIMAL(18,2) NOT NULL CONSTRAINT DF_FVR_Paid DEFAULT 0,
    PaidDate            DATE          NULL,
    Status              NVARCHAR(10)  NOT NULL CONSTRAINT CK_FVR_Status CHECK (Status IN ('Open','Pending','Paid','Overdue','Completed')),
    SettlementJournalId NVARCHAR(40)  NULL CONSTRAINT FK_FVR_SetJ REFERENCES dbo.FinanceJournals(Id),
    PaymentJournalId    NVARCHAR(40)  NULL CONSTRAINT FK_FVR_PayJ REFERENCES dbo.FinanceJournals(Id)
);
GO
IF OBJECT_ID('dbo.FinanceTaxAdjustments') IS NULL
CREATE TABLE dbo.FinanceTaxAdjustments (
    Id               NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceTaxAdjustments PRIMARY KEY,
    AdjustmentDate   DATE          NOT NULL,
    Direction        NVARCHAR(10)  NOT NULL CONSTRAINT CK_FTA_Dir CHECK (Direction IN ('increase','decrease')),
    Amount           DECIMAL(18,2) NOT NULL CONSTRAINT CK_FTA_Amount CHECK (Amount > 0),
    Reason           NVARCHAR(200) NOT NULL,
    JournalId        NVARCHAR(40)  NULL CONSTRAINT FK_FTA_Journal REFERENCES dbo.FinanceJournals(Id),
    CreatedByStaffId NVARCHAR(64)  NOT NULL
);
GO

-- ================================================================ budgets
IF OBJECT_ID('dbo.FinanceBudgets') IS NULL
CREATE TABLE dbo.FinanceBudgets (
    Id               NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceBudgets PRIMARY KEY,
    FiscalYear       CHAR(7)       NOT NULL,
    Name             NVARCHAR(150) NOT NULL,
    Status           NVARCHAR(20)  NOT NULL CONSTRAINT CK_FB_Status CHECK (Status IN ('Draft','Pending Approval','Approved','Rejected')),
    OwnerStaffId     NVARCHAR(64)  NULL,
    OwnerName        NVARCHAR(120) NOT NULL,
    UpdatedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FB_Upd DEFAULT SYSUTCDATETIME(),
    DecidedByStaffId NVARCHAR(64)  NULL,
    DecidedAt        DATETIME2(3)  NULL,
    RejectionReason  NVARCHAR(300) NULL
);
GO
IF OBJECT_ID('dbo.FinanceBudgetLines') IS NULL
CREATE TABLE dbo.FinanceBudgetLines (
    Id          NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceBudgetLines PRIMARY KEY,
    BudgetId    NVARCHAR(40)  NOT NULL CONSTRAINT FK_FBL_Budget REFERENCES dbo.FinanceBudgets(Id) ON DELETE CASCADE,
    Department  NVARCHAR(60)  NOT NULL,
    AccountCode NVARCHAR(10)  NOT NULL CONSTRAINT FK_FBL_Account REFERENCES dbo.FinanceAccounts(Code),
    Kind        NVARCHAR(8)   NOT NULL CONSTRAINT CK_FBL_Kind CHECK (Kind IN ('Revenue','Expense')),
    MonthsJson  NVARCHAR(400) NOT NULL       -- JSON array of 12 amounts, April → March
);
GO

-- ================================================================ reconciliation
IF OBJECT_ID('dbo.FinanceReconSets') IS NULL
CREATE TABLE dbo.FinanceReconSets (
    Id            NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceReconSets PRIMARY KEY,
    Source        NVARCHAR(20)  NOT NULL CONSTRAINT CK_FRS_Source CHECK (Source IN ('Bank Statement','Payment Gateway','COD Collections','Shop Collections')),
    Title         NVARCHAR(150) NOT NULL,
    BankAccountId NVARCHAR(20)  NULL,
    PeriodFrom    DATE          NOT NULL,
    PeriodTo      DATE          NOT NULL,
    IsOpen        BIT           NOT NULL CONSTRAINT DF_FRS_Open DEFAULT 1
);
GO
IF OBJECT_ID('dbo.FinanceReconItems') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceReconItems (
        Id          NVARCHAR(60)  NOT NULL CONSTRAINT PK_FinanceReconItems PRIMARY KEY,
        SetId       NVARCHAR(40)  NOT NULL CONSTRAINT FK_FRI_Set REFERENCES dbo.FinanceReconSets(Id) ON DELETE CASCADE,
        Side        NVARCHAR(10)  NOT NULL CONSTRAINT CK_FRI_Side CHECK (Side IN ('Book','Statement')),
        ItemDate    DATE          NOT NULL,
        Reference   NVARCHAR(80)  NOT NULL,
        Description NVARCHAR(300) NOT NULL,
        Amount      DECIMAL(18,2) NOT NULL,
        Status      NVARCHAR(22)  NOT NULL CONSTRAINT CK_FRI_Status CHECK (Status IN ('Matched','Partially Matched','Unmatched','Pending Review','Discrepancy Detected')),
        MatchId     NVARCHAR(20)  NULL,
        Flag        NVARCHAR(20)  NULL CONSTRAINT CK_FRI_Flag CHECK (Flag IS NULL OR Flag IN ('Duplicate','Missing Settlement','Amount Difference')),
        SourceRef   NVARCHAR(64)  NULL
    );
    CREATE INDEX IX_FRI_Set ON dbo.FinanceReconItems(SetId, Side, Status);
END
GO
IF OBJECT_ID('dbo.FinanceReconRuns') IS NULL
CREATE TABLE dbo.FinanceReconRuns (
    Id                NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceReconRuns PRIMARY KEY,
    SetId             NVARCHAR(40)  NULL CONSTRAINT FK_FRR_Set REFERENCES dbo.FinanceReconSets(Id),
    Source            NVARCHAR(20)  NOT NULL,
    AccountLabel      NVARCHAR(150) NOT NULL,
    PeriodLabel       NVARCHAR(60)  NOT NULL,
    MatchedCount      INT           NOT NULL CONSTRAINT DF_FRR_M DEFAULT 0,
    UnmatchedCount    INT           NOT NULL CONSTRAINT DF_FRR_U DEFAULT 0,
    Difference        DECIMAL(18,2) NOT NULL CONSTRAINT DF_FRR_D DEFAULT 0,
    Status            NVARCHAR(20)  NOT NULL CONSTRAINT CK_FRR_Status CHECK (Status IN ('In Progress','Pending Approval','Approved','Rejected')),
    PreparedByStaffId NVARCHAR(64)  NOT NULL,
    PreparedByName    NVARCHAR(120) NOT NULL,
    PreparedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FRR_At DEFAULT SYSUTCDATETIME(),
    DecidedByStaffId  NVARCHAR(64)  NULL,
    DecidedByName     NVARCHAR(120) NULL,
    DecidedAt         DATETIME2(3)  NULL,
    RejectionReason   NVARCHAR(300) NULL
);
GO

-- ================================================================ approvals
IF OBJECT_ID('dbo.FinanceApprovals') IS NULL
BEGIN
    CREATE TABLE dbo.FinanceApprovals (
        Id                 NVARCHAR(40)  NOT NULL CONSTRAINT PK_FinanceApprovals PRIMARY KEY,
        Kind               NVARCHAR(20)  NOT NULL CONSTRAINT CK_FA_Kind CHECK (Kind IN ('Expense','Refund','Supplier Payment','Journal Entry','Bank Transfer','Budget','Reconciliation')),
        Ref                NVARCHAR(40)  NOT NULL,
        Title              NVARCHAR(300) NOT NULL,
        Amount             DECIMAL(18,2) NOT NULL,
        RequiredRole       NVARCHAR(30)  NOT NULL CONSTRAINT CK_FA_Role CHECK (RequiredRole IN ('Finance Officer','Finance Manager','Finance Controller')),
        Status             NVARCHAR(10)  NOT NULL CONSTRAINT CK_FA_Status CHECK (Status IN ('Pending','Approved','Rejected')),
        RequestedByStaffId NVARCHAR(64)  NULL,       -- NULL = raised by the system
        RequestedByName    NVARCHAR(120) NOT NULL,
        RequestedAt        DATETIME2(3)  NOT NULL CONSTRAINT DF_FA_At DEFAULT SYSUTCDATETIME(),
        DecidedByStaffId   NVARCHAR(64)  NULL,
        DecidedAt          DATETIME2(3)  NULL,
        Note               NVARCHAR(300) NULL
    );
    CREATE UNIQUE INDEX UX_FA_OnePending ON dbo.FinanceApprovals(Kind, Ref) WHERE Status = 'Pending';
    CREATE INDEX IX_FA_Status ON dbo.FinanceApprovals(Status, RequiredRole);
END
GO
IF OBJECT_ID('dbo.FinanceApprovalSteps') IS NULL
CREATE TABLE dbo.FinanceApprovalSteps (
    Id         BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_FinanceApprovalSteps PRIMARY KEY,
    ApprovalId NVARCHAR(40)  NOT NULL CONSTRAINT FK_FAS_Approval REFERENCES dbo.FinanceApprovals(Id) ON DELETE CASCADE,
    At         DATETIME2(3)  NOT NULL CONSTRAINT DF_FAS_At DEFAULT SYSUTCDATETIME(),
    StaffId    NVARCHAR(64)  NULL,
    StaffName  NVARCHAR(120) NOT NULL,
    StaffRole  NVARCHAR(30)  NOT NULL,
    Action     NVARCHAR(12)  NOT NULL CONSTRAINT CK_FAS_Action CHECK (Action IN ('Submitted','Approved','Rejected','Escalated')),
    Note       NVARCHAR(300) NULL
);
GO
