# Task: real finance data for the HelaMart Finance portal

You are working in the HelaMart API (ASP.NET Core 8 + EF Core + SQL Server) at
`e:\2026\Mart\Back-end\HelaMart_API`, database `helamart` on `ISDU02\SQLEXPRESS` (see appsettings.Local.json).
The frontend (Nuxt 4) is at `e:\2026\Mart\HelaMart` and runs on http://localhost:3001 (and 3000).

The frontend has a complete Finance portal at `/finance`. It is now wired to call this API for **live data**:
it loads one snapshot, sends commands for every action, and reads finance access from `/admin/auth/me`.
Right now those endpoints don't exist, so the portal shows "Live finance data isn't available". Your job is to
build them so the portal shows **real** orders, payments, COD, refunds, cash and accounting — e.g. a COD or card
order placed in the storefront today must appear in Finance → Sales and Payments.

Do not change existing storefront, admin or ordering behaviour. Do not commit; I'll review first.

## 0. Current state (read this first)

An earlier version of the finance scripts is **already applied** to the local database:
`20261127_1000_finance_portal_schema.sql` and `20261127_1001_finance_portal_sample_data.sql` (39 `Finance*` tables, plus
sample suppliers, invoices, expenses, journals and approvals). The endpoints don't exist yet (`/api/admin/finance/*`
returns 404). The scripts in `docs/finance-backend/` are the **current** version and differ:
no `FinanceCustomerInvoices` (receivables come from credit-account orders + `FinanceCustomerReceipts` /
`FinanceReceivableAdjustments` keyed by `OrderId`), new `FinanceReconSets` / `FinanceReconItems` keyed by set,
`FinanceSettings.SettingsJson`, `FinanceBudgetLines.MonthsJson`, wider id columns, extra name columns, and
reference data only (no fake transactions).

Because the old names are recorded in `dbo.SchemaScripts`, the new files with the same names would be skipped.
These scripts were never committed, so pick one and say which in your report:
- **Preferred:** remove the two old `20261127_*` scripts from `scripts/`, put the current ones there under new names
  that sort after them (e.g. `20261127_1100_finance_schema.sql`, `20261127_1101_finance_reference_data.sql`), and
  add a first script that drops the old `Finance*` tables (or drop the `helamart` database and let the API rebuild it).
- Or keep the old ones and add a new migration script that changes the tables to the current schema and deletes the
  old sample rows (`SAMPLE|…` journals, `OB-20250101`, `MJ-01xx`, `PI-*`, `EXP-SAMPLE-*`, `APR-S*`, `TRF-REQ-01`,
  `BUD-202627`, `FM-SAMPLE-1`, sample suppliers and customer accounts).
Either way the result must equal the current schema plus reference data, with no sample transactions.

## 1. Read first

**The contract (source of truth — match it exactly):**
- `e:\2026\Mart\HelaMart\app\services\finance\contract.ts` — snapshot shape, `FinanceMe`, team DTOs, every endpoint
  and its request body.
- `e:\2026\Mart\HelaMart\app\types\finance.ts` — every record shape and the exact enum strings
  (order/payment/refund statuses, bank transaction types, journal kinds…).
- `e:\2026\Mart\HelaMart\app\data\finance\access.ts` — the 29 permission ids, `FIN_ROUTE_PERMISSION`,
  `APPROVAL_SECTION`, role ranks.
- `e:\2026\Mart\HelaMart\app\composables\useFinance.ts` — what each action does locally (mirror it on the server)
  and the `FinanceSettings` shape. Search for `remote(` to see exactly which command each action sends.
- `e:\2026\Mart\HelaMart\app\data\finance\ledger.ts` and `banking.ts` — the double-entry posting rules.
- `e:\2026\Mart\HelaMart\app\lib\finance\calc.ts` — formulas, trial balance, statements (the frontend computes
  these from your journals, so your postings must be complete and balanced).

**Database scripts to add** (copy into `scripts/`, after checking them — see §2):
- `e:\2026\Mart\HelaMart\docs\finance-backend\20261127_1000_finance_portal_schema.sql`
- `e:\2026\Mart\HelaMart\docs\finance-backend\20261127_1001_finance_reference_data.sql`
  (reference data only — permissions, chart of accounts, tax and expense categories, settings, periods,
  cash accounts. **No fake transactions.**)

**This API:** README.md, scripts/README.md, Data/DatabaseInitializer.cs, Data/Entities.cs,
Data/HelaMartDbContext.cs, Admin/AdminSecurity.cs, Controllers/Admin/*, Services/CommissionLedger.cs,
Services/PaymentGateway.cs, Services/OrderFlow.cs, Domain/OrderFinance.cs, and the scripts for VAT, cash
handovers, commission payments, returns, credit notes and store credit.

## 2. Database

1. Check the scripts against the real schema: `StaffId`, `BranchId`, `OrderId` are NVARCHAR(64) without FKs —
   change to the real key types of `dbo.StaffUsers`, `dbo.Branches`, `dbo.Orders` and add FKs where possible.
2. **Reuse, don't duplicate.** Orders, payments, COD collections, cash handovers, returns, credit notes, store credit,
   VAT and commission already exist. Finance reads them; finance tables only hold what's new (ledger, bank, expenses,
   payables, budgets, approvals, recon, access). `FinanceRefunds` should be filled from existing returns/credit
   notes/cancellations (or drop it and map directly — your call, report it).
3. File names must sort after the latest existing script. Never edit committed scripts.
4. Map every new table in Entities.cs / HelaMartDbContext.cs.

## 3. Business-model decision (ask me if unsure)

HelaMart is a marketplace: storefront orders belong to supermarkets (tenants) and HelaMart earns commission.
The finance portal was designed as **one consolidated set of books for all storefront trade** (orders = sales,
COGS from product cost prices, VAT, delivery fees, COD and card collections), which is what the screens show.
Implement that view. Also post HelaMart's commission (accounts 4040 Commission Income / 2060 Commission Payable are
seeded) so a HelaMart-only view can be added later, and keep `branch` = branch id on every order so the portal's
branch filters work. Put your interpretation in your report.

## 4. Access control

- Identity = the existing back-office JWT. Only HelaMart platform staff (TenantId null). Supermarket staff → 403.
- Super Admin (`role_super_admin`) = every finance permission, Finance Controller authority, no membership needed.
- Everyone else needs an **active** `FinanceMembers` row; permissions = `FinanceMemberPermissions`.
- Add `finance: FinanceMe` to the existing **GET /api/admin/auth/me** response (and to the login/refresh responses
  if they return the same StaffView) — the portal reads it to decide what to show.
- Every `/api/admin/finance/*` endpoint checks its permission with a reusable policy/attribute, e.g.
  `[FinancePermission("fin.ap.manage")]`. Snapshot: any finance permission; omit lists the caller can't view.
- Team rules: grant only permissions you hold, only roles strictly below your own; can't change yourself or anyone at
  or above your role; Super Admin does anything. When editing, permissions the editor doesn't hold stay unchanged.
  Write every change to `FinanceAccessLog` and `dbo.AuditLog`.
- Error codes: `FINANCE_NO_ACCESS`, `FINANCE_ACCESS_SUSPENDED`, `FINANCE_PERMISSION_REQUIRED`,
  `FINANCE_APPROVAL_LIMIT`, `FINANCE_DUAL_CONTROL`, `FINANCE_PERIOD_LOCKED`, `FINANCE_UNBALANCED`.

## 5. Posting service (the heart of it)

All balances, the trial balance and the statements are computed by the frontend **from your journals**, so:
- Every journal balances (debits = credits) — enforced in code and by the CHECK constraint.
- **System journals are dated on the business day of the event** (one per event, or one per day and kind). Never
  month-end summaries — the dashboard reads daily figures from them.
- Idempotent: unique `(Kind, SourceRef)`. Run on events (order delivered, payment captured, return approved, handover
  received…) **and** as a backfill job over all existing data (an admin endpoint or start-up option), so today's
  storefront orders and all historical ones appear.
- Opening balances: one Posted journal, Kind `OPENING` (amounts entered by the Finance Controller via a manual journal
  — don't invent them).

Posting rules (account codes are seeded):
- Sale recognised when delivered / collected (never pending, cancelled or failed): Dr clearing (1130 online card,
  1131 card at shop, 1021 COD in transit, 1020 cash at shop, 1110 credit account) = total; Dr 4015 discount;
  Cr 4010 gross; Cr 4030 delivery fee; Cr 2210 VAT. Plus Dr 5010 / Cr 1210 at cost.
- Approved return/allowance: Dr 4020 net, Dr 2210 VAT, Cr 2040; returned stock Dr 1210 / Cr 5010. Refund paid:
  Dr 2040 / Cr 1020 (cash) or Cr bank (card deduction). Cancellations reversed before settlement post nothing.
  Store-credit refunds: Cr 2050 instead of cash.
- Card settlement: Dr bank (gross − fee), Dr 6110 fee, Cr 1130/1131 gross. COD handover: Dr 1020 handed,
  Dr 6190 shortage, Cr 1021 expected. Cash deposit: Dr bank / Cr 1020.
- Supplier invoice: Dr 1210 net, Dr 1150 VAT, Cr 2010; credit note reverses; payment Dr 2010 / Cr bank.
- Expense approved: Dr expense account, Dr 1150, Cr 2030; paid: Dr 2030 / Cr bank or 1030.
- Month end: depreciation Dr 6150 / Cr 1590; VAT settlement Dr 2210, Cr 1150, Cr/Dr 2220; VAT paid Dr 2220 / Cr bank.
- Transfers Dr to-bank / Cr from-bank. Manual journals: Draft → Pending Approval → Posted; reverse = new posted
  journal with sides swapped. Refuse postings on/before `LockedThrough`.

Formulas (must agree with calc.ts): Net Sales = Gross − Discounts − Returns; Total Revenue = Net Sales + Delivery +
Other income; Gross Profit = Net Sales − COGS; Total Expenses = COGS + Opex; Net Profit = Revenue − Expenses;
Net Settlement = Gross − Fees − Refunds. VAT is a liability, never revenue. Money: LKR rupees with 2 decimals — if
existing tables store cents, convert exactly once, here.

## 6. Snapshot mapping notes

- `orders`: every storefront order in the period, with `lines` (categoryId, productId, qty, amount, cost from the
  product cost price, vatRate), `recognized`, `status`/`paymentStatus` mapped onto the frontend's enum values,
  `method` mapped to `'Cash on Delivery' | 'Online Card' | 'Cash at Shop' | 'Card at Shop' | 'Credit Account'`.
- `payments`: one per order; `card` only as `{ brand, last4 }` — never full numbers; `settlement` and `settleDay`
  from the gateway; `codStatus`, `collected`, `agentId`, `handoverId` from the COD/cash-handover data.
- `handovers`, `closings`: from the existing cash-handover data (closings may be built per branch per day).
- `bankTxns`: newest first with running `balance`. Card settlements, cash deposits, supplier/expense payments,
  transfers, entries.
- `master.accounts[].opening` = 0 (openings are the OPENING journal). `master.bankAccounts[].opening` = balance at
  `from − 1 day`.
- `recon`: open reconciliation sets (book lines vs statement lines) for the bank, gateway, COD and shop cash.
- `audit`: finance actions from `dbo.AuditLog`, epoch-ms `ts`.
- Empty lists are fine (`[]`) — e.g. no suppliers yet.

## 7. Approvals

Kinds: Expense, Refund, Supplier Payment, Journal Entry, Bank Transfer, Budget, Reconciliation. Required role from
`FinanceSettings` limits: Refund ≤ RefundOfficerLimit → Officer, ≤ 250,000 → Manager, else Controller;
Journal Entry & Reconciliation → Manager; Bank Transfer ≤ TransferManagerLimit → Manager, else Controller;
Budget → Controller; others ≤ ManagerLimit → Manager, else Controller. Approve **and** reject need that authority
plus the section's view permission; rejection needs a reason; with DualControl the preparer can't approve their own
journal. A decision updates its source record and posts its journals in one transaction.

## 8. Done means

1. Both scripts apply on a fresh database (drop `helamart`, run the API) and on the existing one.
2. Backfill posts all existing orders; trial balance debits = credits; balance sheet balances; cash-flow opening +
   net change = closing — add automated tests for these.
3. Place a COD order and a card order in the storefront, mark them delivered/collected in the admin order desk,
   and show they appear in `GET /api/admin/finance/snapshot` with correct journals.
4. 403s verified: supermarket staff, no membership, suspended member, missing permission, granting above own role or
   permissions, approving above limit, dual control.
5. README section listing every endpoint with its permission.
6. Report: what you assumed about existing tables, the business-model choice, anything not implemented.

Then I'll open http://localhost:3001/finance — it shows a green **Live** badge when the snapshot loads.
