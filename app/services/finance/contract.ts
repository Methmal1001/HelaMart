/**
 * HelaMart Finance ⇄ HelaMart API contract — the single source of truth for both sides.
 *
 * Base path: `${apiBase}/admin/finance` (e.g. http://localhost:5206/api/admin/finance), staff JWT
 * (`Authorization: Bearer …`, same session as /admin). Errors use the API's usual
 * `{ status, message, code }`. JSON property names are camelCase exactly as below.
 *
 * Conventions
 *  - Money: LKR rupees as JSON numbers with up to 2 decimals (never cents).
 *  - Days: "YYYY-MM-DD" (Sri Lanka local day). Timestamps (`ts`, `requestedAt`, history `ts`): epoch milliseconds.
 *  - Ids are strings. Enum-like strings must use exactly the values in ~/types/finance.ts.
 *  - Every list is complete for the requested period (no paging yet); newest first unless noted.
 */
import type {
  Approval, AuditEntry, BankTransfer, BankTxn, Budget, CashClosing, Chargeback, CodHandover, CreditNote, Expense,
  FinRole, Journal, JournalLine, Payment, PaymentSchedule, PurchaseInvoice, ReconRun, ReconSet, Refund, SaleOrder, Supplier, TaxCategory,
} from '~/types/finance'
import type { FinPermission } from '~/data/finance/access'

// ================================================================== GET /snapshot?from=YYYY-MM-DD&to=YYYY-MM-DD
// One call loads everything the portal shows. The portal asks for 1 January of last year → today
// (needed for year-on-year comparisons). Required permission: any finance permission; the server
// may leave out lists the caller can't view (send [] for them).

export interface ApiSaleLine {
  categoryId: string
  productId: string
  qty: number
  /** Line amount before discount, excl. VAT. */
  amount: number
  /** Cost of the goods on this line (for COGS / margin). */
  cost: number
  /** VAT % charged on this line (0 when exempt). */
  vatRate: number
}
/** A storefront order as finance sees it. `branch` = branch id. Same fields as SaleOrder except `lines`. */
export type ApiOrder = Omit<SaleOrder, 'lines'> & { lines: ApiSaleLine[] }

export interface FinanceSnapshot {
  from: string
  to: string
  generatedAt: number
  master: {
    branches: { id: string; name: string; city: string }[]
    categories: { id: string; name: string; vat: 'Standard' | 'Exempt' }[]
    products: { id: string; name: string; categoryId: string }[]
    /** Delivery agents / riders who collect COD. */
    agents: { id: string; name: string; branchId: string; phone: string }[]
    /** Corporate credit-account customers (Accounts Receivable). */
    customers: { id: string; name: string; email: string; phone: string; terms: number; creditLimit: number; branchId: string }[]
    suppliers: Supplier[]
    /**
     * Chart of accounts. `opening` must be 0 — opening balances are a posted journal (Kind 'OPENING'),
     * so balances are always Σ posted journal lines.
     */
    accounts: { code: string; name: string; type: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'COGS' | 'Expense'; group: string; parent: string | null; header: boolean; status: 'Active' | 'Inactive'; flow: 'cash' | 'operating' | 'investing' | 'financing' | 'equity' | 'pnl' | 'depreciation' }[]
    /** `opening` = balance at `from` minus 1 day (used only before an account's first transaction). */
    bankAccounts: { id: string; bank: string; name: string; number: string; type: 'Current' | 'Savings' | 'Cash'; branch: string; glCode: string; opening: number; overdraft: number; color: string }[]
    expenseCategories: { name: string; account: string; department: string; note?: string; system: boolean }[]
    taxCategories: TaxCategory[]
  }
  /** dbo.FinanceSettings in the frontend's FinanceSettings shape (see composables/useFinance.ts); null = defaults. */
  settings: Record<string, unknown> | null
  orders: ApiOrder[]
  payments: Payment[]
  refunds: Refund[]
  chargebacks: Chargeback[]
  handovers: CodHandover[]
  invoices: PurchaseInvoice[]
  creditNotes: CreditNote[]
  schedules: PaymentSchedule[]
  expenses: Expense[]
  /** Newest first, with `balance` = running balance of that account after the transaction. */
  bankTxns: BankTxn[]
  closings: CashClosing[]
  loan: { day: string; principal: number; interest: number; balance: number }[]
  transfers: BankTransfer[]
  /**
   * Every journal (system and manual, all statuses) with its lines. System journals MUST be dated on the day of
   * the business event (one per event or one per day and kind) — never month-end summaries — because the dashboard
   * reads daily figures from the ledger. Opening balances: one Posted journal, Kind 'OPENING'.
   */
  journals: Journal[]
  /** Open reconciliation workspaces (book vs statement lines). */
  recon: ReconSet[]
  reconRuns: ReconRun[]
  budgets: Budget[]
  approvals: Approval[]
  /** Finance audit trail for the period (from dbo.AuditLog), newest first. */
  audit: AuditEntry[]
}

// ================================================================== who am I (finance)
/** Added to the existing GET /admin/auth/me response as `finance` (null/absent for supermarket staff). */
export interface FinanceMe {
  hasAccess: boolean
  isSuperAdmin: boolean
  role: FinRole
  permissions: FinPermission[]
  memberId: string | null
  memberStatus: 'active' | 'suspended' | null
}

// ================================================================== team & access (fin.team.manage)
export interface ApiFinanceMember {
  id: string
  staffId: string
  name: string
  email: string
  title: string
  role: FinRole
  permissions: FinPermission[]
  status: 'active' | 'suspended'
  grantedBy: string
  grantedAt: number
  updatedBy: string
  updatedAt: number
}
export interface ApiAccessLogEntry { id: string; ts: number; actor: string; action: string; target: string; detail: string }
export interface ApiDirectoryPerson { id: string; name: string; email: string; title: string; roleName: string }

/**
 * Commands. Every command returns 200/201 (body optional) and the portal then reloads /snapshot.
 * The server enforces permissions, approval limits, dual control, no-escalation and balancing — the UI checks
 * are for convenience only. `:x` = path parameter.
 */
export const FINANCE_ENDPOINTS = {
  snapshot: 'GET /snapshot?from&to',
  // team & access
  teamMembers: 'GET /team/members',
  teamDirectory: 'GET /team/directory', // head-office staff who could be granted access
  teamLog: 'GET /team/access-log',
  teamGrant: 'POST /team/members', // { staffId, role, title, permissions[] }
  teamUpdate: 'PUT /team/members/:id', // { role, permissions[] }
  teamStatus: 'POST /team/members/:id/status', // { status: 'active' | 'suspended' }
  teamRemove: 'POST /team/members/:id/delete', // soft delete: the member row is kept with IsActive = 0
  // refunds & chargebacks
  refundDecision: 'POST /refunds/:id/decision', // { approve, reason? }
  refundComplete: 'POST /refunds/:id/complete',
  chargebackRespond: 'POST /chargebacks/:id/respond', // { accept }
  // expenses
  expenseCreate: 'POST /expenses', // ExpenseInput
  expenseDecision: 'POST /expenses/:id/decision', // { approve, reason? }
  expensePay: 'POST /expenses/:id/pay',
  // payables
  invoiceApprove: 'POST /purchase-invoices/:id/approve',
  invoicePay: 'POST /purchase-invoices/:id/payments', // { amount, method, reference }
  runCreate: 'POST /payment-runs', // { supplierId, invoiceIds[], day, note }
  runDecision: 'POST /payment-runs/:id/decision', // { approve, reason? }
  runRelease: 'POST /payment-runs/:id/release',
  // receivables
  arReceipt: 'POST /receivables/:paymentId/receipts', // { amount }
  arAdjustment: 'POST /receivables/:paymentId/adjustments', // { amount, reason }
  // ledger
  journalCreate: 'POST /journals', // { day, memo, lines: JournalLine[], submit }
  journalSubmit: 'POST /journals/:id/submit',
  journalDecision: 'POST /journals/:id/decision', // { approve, reason? }
  journalReverse: 'POST /journals/:id/reverse',
  journalDelete: 'POST /journals/:id/delete', // drafts only; soft delete (IsActive = 0)
  accountCreate: 'POST /accounts', // { code, name, type, parent }
  accountStatus: 'PUT /accounts/:code/status', // { status }
  // bank & cash
  transferCreate: 'POST /bank/transfers', // { from, to, amount, note }
  transferDecision: 'POST /bank/transfers/:id/decision', // { approve, reason? }
  bankEntry: 'POST /bank/entries', // { accountId, kind: 'Deposit'|'Withdrawal', amount, counterAccount, description, reference }
  closingClose: 'POST /cash-closings/:id/close', // { counted }
  handoverReceive: 'POST /cod-handovers/:id/receive', // { handed }
  // reconciliation
  reconItems: 'PUT /recon-sets/:id/items', // { items: { id, status, matchId, flag }[] }
  reconSubmit: 'POST /recon-runs', // { setId, matched, unmatched, difference }
  reconDecision: 'POST /recon-runs/:id/decision', // { approve, reason? }
  // tax, budgets, settings, reports
  taxAdjustment: 'POST /tax/adjustments', // { amount, direction, reason }
  budgetSave: 'PUT /budgets/:id', // { budget: Budget, submit } (creates when new)
  budgetDecision: 'POST /budgets/:id/decision', // { approve, reason? }
  settingsSave: 'PUT /settings', // FinanceSettings
  exportLog: 'POST /reports/exports', // { report, format } — audit only
} as const

export interface ExpenseInput {
  day: string
  category: string
  vendor: string
  description: string
  department: string
  /** 'HO' = head office, otherwise a branch id. */
  branch: string
  amount: number
  tax: number
  method: Expense['method']
  recurring: boolean
  attachments: string[]
}
export type { JournalLine }
