import type { ApprovalKind, FinRole } from '~/types/finance'

/**
 * Finance portal permissions: one "view" permission per section and separate permissions for
 * the actions inside it. The HelaMart Super Admin holds them all; everyone else gets exactly the
 * permissions granted to them in Finance → Team & Access.
 */
export type FinPermission =
  | 'fin.dashboard.view' | 'fin.approvals.view'
  | 'fin.sales.view'
  | 'fin.payments.view' | 'fin.payments.manage'
  | 'fin.bank.view' | 'fin.bank.manage' | 'fin.bank.transfer'
  | 'fin.recon.view' | 'fin.recon.manage'
  | 'fin.refunds.view' | 'fin.refunds.manage'
  | 'fin.ar.view' | 'fin.ar.manage'
  | 'fin.ap.view' | 'fin.ap.manage'
  | 'fin.expenses.view' | 'fin.expenses.manage'
  | 'fin.ledger.view' | 'fin.ledger.manage'
  | 'fin.tax.view' | 'fin.tax.manage'
  | 'fin.budget.view' | 'fin.budget.manage'
  | 'fin.reports.view' | 'fin.reports.export'
  | 'fin.audit.view' | 'fin.settings.manage' | 'fin.team.manage'

export interface FinPermissionDef { id: FinPermission; label: string; description: string; sensitive?: boolean }
export const FIN_PERMISSION_GROUPS: { id: string; label: string; permissions: FinPermissionDef[] }[] = [
  { id: 'overview', label: 'Overview', permissions: [
    { id: 'fin.dashboard.view', label: 'View finance overview', description: 'KPIs, charts, alerts and upcoming due dates.' },
    { id: 'fin.approvals.view', label: 'Use the approvals inbox', description: 'See items waiting for approval. Approving still needs the finance role limit and the section permission.' },
  ] },
  { id: 'sales', label: 'Sales & revenue', permissions: [
    { id: 'fin.sales.view', label: 'View sales & revenue', description: 'Sales analysis, transactions and order-level financials.' },
  ] },
  { id: 'payments', label: 'Payments', permissions: [
    { id: 'fin.payments.view', label: 'View payments', description: 'COD, card and shop pickup payments, gateway fees and settlements.' },
    { id: 'fin.payments.manage', label: 'Receive COD cash & review failures', description: 'Record agent cash handovers and close failed-payment investigations.' },
  ] },
  { id: 'bank', label: 'Bank & cash', permissions: [
    { id: 'fin.bank.view', label: 'View bank & cash', description: 'Account balances, bank transactions, statements and cash closings.' },
    { id: 'fin.bank.manage', label: 'Record deposits, withdrawals & register closings', description: 'Post bank entries and close store cash registers.', sensitive: true },
    { id: 'fin.bank.transfer', label: 'Request bank transfers', description: 'Ask to move money between HelaMart accounts (approval needed).', sensitive: true },
  ] },
  { id: 'recon', label: 'Reconciliation', permissions: [
    { id: 'fin.recon.view', label: 'View reconciliation', description: 'Reconciliation status, differences and history.' },
    { id: 'fin.recon.manage', label: 'Reconcile & submit', description: 'Auto-match, match and unmatch lines, import statements, submit for approval.' },
  ] },
  { id: 'refunds', label: 'Refunds & chargebacks', permissions: [
    { id: 'fin.refunds.view', label: 'View refunds & chargebacks', description: 'Refund requests, history, reasons and card disputes.' },
    { id: 'fin.refunds.manage', label: 'Pay refunds & respond to chargebacks', description: 'Mark approved refunds paid; submit evidence or accept chargebacks.', sensitive: true },
  ] },
  { id: 'ar', label: 'Accounts receivable', permissions: [
    { id: 'fin.ar.view', label: 'View receivables', description: 'Corporate invoices, ageing, credit limits and statements.' },
    { id: 'fin.ar.manage', label: 'Record receipts & adjustments', description: 'Record customer payments and post receivable adjustments.', sensitive: true },
  ] },
  { id: 'ap', label: 'Payables & suppliers', permissions: [
    { id: 'fin.ap.view', label: 'View payables & suppliers', description: 'Supplier invoices, ageing, credit notes, statements and payment history.' },
    { id: 'fin.ap.manage', label: 'Approve invoices, schedule & pay suppliers', description: 'Three-way-match approval, payment runs and supplier payments.', sensitive: true },
  ] },
  { id: 'expenses', label: 'Expenses', permissions: [
    { id: 'fin.expenses.view', label: 'View expenses', description: 'Expense history, categories, vendors and monthly comparison.' },
    { id: 'fin.expenses.manage', label: 'Record & pay expenses', description: 'Submit expense claims and pay approved expenses.' },
  ] },
  { id: 'ledger', label: 'Accounting & general ledger', permissions: [
    { id: 'fin.ledger.view', label: 'View accounting', description: 'Chart of accounts, journals, ledger, trial balance and financial statements.' },
    { id: 'fin.ledger.manage', label: 'Prepare journals & manage accounts', description: 'Create, submit and reverse manual journals; add or deactivate accounts.', sensitive: true },
  ] },
  { id: 'tax', label: 'Tax', permissions: [
    { id: 'fin.tax.view', label: 'View tax', description: 'VAT summary, periods and tax transaction history.' },
    { id: 'fin.tax.manage', label: 'Configure tax & post adjustments', description: 'Change tax rates and post VAT adjustments.', sensitive: true },
  ] },
  { id: 'budget', label: 'Budget & forecasting', permissions: [
    { id: 'fin.budget.view', label: 'View budgets & forecasts', description: 'Budget vs actual, variance and forecasts.' },
    { id: 'fin.budget.manage', label: 'Create & edit budgets', description: 'Prepare budgets and submit them for approval.' },
  ] },
  { id: 'reports', label: 'Reports', permissions: [
    { id: 'fin.reports.view', label: 'View & generate reports', description: 'The report centre and report previews.' },
    { id: 'fin.reports.export', label: 'Export & print', description: 'Download PDF, Excel and CSV from reports and tables.', sensitive: true },
  ] },
  { id: 'control', label: 'Control', permissions: [
    { id: 'fin.audit.view', label: 'View audit trail', description: 'Read-only history of every finance action.' },
    { id: 'fin.settings.manage', label: 'Manage finance settings', description: 'Company, fiscal year, currency, payment methods, approval limits.', sensitive: true },
    { id: 'fin.team.manage', label: 'Manage finance team & permissions', description: 'Grant finance access to colleagues and choose what each can do (only permissions you hold yourself).', sensitive: true },
  ] },
]
export const FIN_PERMISSIONS: FinPermission[] = FIN_PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.id))
export const finPermissionLabel = (id: string) => FIN_PERMISSION_GROUPS.flatMap((g) => g.permissions).find((p) => p.id === id)?.label ?? id

const views = FIN_PERMISSIONS.filter((p) => p.endsWith('.view'))
/** Starting points when granting access; every permission can still be ticked individually. */
export const FIN_PRESETS: { id: string; label: string; role: FinRole; description: string; permissions: FinPermission[] }[] = [
  { id: 'controller', label: 'Finance Controller', role: 'Finance Controller', description: 'Everything, including settings and the team.', permissions: [...FIN_PERMISSIONS] },
  { id: 'manager', label: 'Finance Manager', role: 'Finance Manager', description: 'All sections and actions, manages the finance team; no finance settings.', permissions: FIN_PERMISSIONS.filter((p) => p !== 'fin.settings.manage') },
  { id: 'officer', label: 'Finance Officer', role: 'Finance Officer', description: 'Day-to-day processing in every section; no audit, settings or team.', permissions: FIN_PERMISSIONS.filter((p) => !['fin.audit.view', 'fin.settings.manage', 'fin.team.manage', 'fin.tax.manage', 'fin.budget.manage', 'fin.bank.transfer'].includes(p)) },
  { id: 'ap-clerk', label: 'Accounts Payable Clerk', role: 'Finance Officer', description: 'Supplier invoices, payments and expenses.', permissions: ['fin.dashboard.view', 'fin.approvals.view', 'fin.ap.view', 'fin.ap.manage', 'fin.expenses.view', 'fin.expenses.manage', 'fin.reports.view'] },
  { id: 'treasury', label: 'Cashier / Treasury', role: 'Finance Officer', description: 'COD cash, bank, registers and reconciliation.', permissions: ['fin.dashboard.view', 'fin.payments.view', 'fin.payments.manage', 'fin.bank.view', 'fin.bank.manage', 'fin.recon.view', 'fin.recon.manage', 'fin.reports.view'] },
  { id: 'auditor', label: 'Auditor (read-only)', role: 'Finance Officer', description: 'Every section read-only, the audit trail and exports.', permissions: [...views, 'fin.reports.export'] },
]

/** The permission a page needs, by the first path segment after /finance. */
export const FIN_ROUTE_PERMISSION: Record<string, FinPermission> = {
  '': 'fin.dashboard.view', approvals: 'fin.approvals.view', sales: 'fin.sales.view', payments: 'fin.payments.view', 'bank-cash': 'fin.bank.view',
  reconciliation: 'fin.recon.view', refunds: 'fin.refunds.view', receivables: 'fin.ar.view', payables: 'fin.ap.view', suppliers: 'fin.ap.view',
  expenses: 'fin.expenses.view', accounting: 'fin.ledger.view', tax: 'fin.tax.view', budgeting: 'fin.budget.view', reports: 'fin.reports.view',
  audit: 'fin.audit.view', settings: 'fin.settings.manage', team: 'fin.team.manage',
}
export const routePermission = (path: string) => FIN_ROUTE_PERMISSION[path.replace(/^\/finance\/?/, '').split('/')[0] ?? ''] ?? null

/** To decide an approval you must also be allowed into the section it belongs to. */
export const APPROVAL_SECTION: Record<ApprovalKind, FinPermission> = {
  Expense: 'fin.expenses.view', Refund: 'fin.refunds.view', 'Supplier Payment': 'fin.ap.view', 'Journal Entry': 'fin.ledger.view',
  'Bank Transfer': 'fin.bank.view', Budget: 'fin.budget.view', Reconciliation: 'fin.recon.view',
}

export const ROLE_RANK: Record<FinRole, number> = { 'Finance Officer': 1, 'Finance Manager': 2, 'Finance Controller': 3 }
export const FIN_ROLES: FinRole[] = ['Finance Officer', 'Finance Manager', 'Finance Controller']
