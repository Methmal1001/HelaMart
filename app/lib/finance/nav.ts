import type { FinPermission } from '~/data/finance/access'

/** Finance portal navigation: sidebar groups, and labels for breadcrumbs. */
export interface FinNavItem { to: string; label: string; icon: string; perm?: FinPermission; children?: { to: string; label: string }[] }

export const FIN_NAV: { label: string; items: FinNavItem[] }[] = [
  {
    label: 'Overview',
    items: [
      { perm: 'fin.dashboard.view', to: '/finance', label: 'Finance Overview', icon: 'dashboard' },
      { perm: 'fin.approvals.view', to: '/finance/approvals', label: 'Approvals', icon: 'check-circle' },
    ],
  },
  {
    label: 'Revenue & Cash',
    items: [
      { perm: 'fin.sales.view', to: '/finance/sales', label: 'Sales & Revenue', icon: 'trending-up' },
      { perm: 'fin.payments.view', to: '/finance/payments', label: 'Payment Management', icon: 'card', children: [{ to: '/finance/payments', label: 'All payments' }, { to: '/finance/payments/cod', label: 'Cash on Delivery' }, { to: '/finance/payments/card', label: 'Card payments' }, { to: '/finance/payments/pickup', label: 'Shop pickup' }] },
      { perm: 'fin.bank.view', to: '/finance/bank-cash', label: 'Bank & Cash Management', icon: 'landmark', children: [{ to: '/finance/bank-cash', label: 'Bank accounts' }, { to: '/finance/bank-cash/cash', label: 'Cash management' }] },
      { perm: 'fin.recon.view', to: '/finance/reconciliation', label: 'Reconciliation', icon: 'scale', children: [{ to: '/finance/reconciliation', label: 'Overview' }, { to: '/finance/reconciliation/workspace', label: 'Workspace' }] },
      { perm: 'fin.refunds.view', to: '/finance/refunds', label: 'Refunds & Chargebacks', icon: 'undo' },
    ],
  },
  {
    label: 'Receivables & Payables',
    items: [
      { perm: 'fin.ar.view', to: '/finance/receivables', label: 'Accounts Receivable', icon: 'hand-coins' },
      { perm: 'fin.ap.view', to: '/finance/payables', label: 'Accounts Payable', icon: 'file-text' },
      { perm: 'fin.ap.view', to: '/finance/suppliers', label: 'Supplier Payments', icon: 'truck' },
      { perm: 'fin.expenses.view', to: '/finance/expenses', label: 'Expenses Management', icon: 'receipt' },
    ],
  },
  {
    label: 'Accounting',
    items: [
      {
        perm: 'fin.ledger.view', to: '/finance/accounting', label: 'Accounting & General Ledger', icon: 'book',
        children: [
          { to: '/finance/accounting/chart-of-accounts', label: 'Chart of accounts' },
          { to: '/finance/accounting/journal-entries', label: 'Journal entries' },
          { to: '/finance/accounting/general-ledger', label: 'General ledger' },
          { to: '/finance/accounting/trial-balance', label: 'Trial balance' },
          { to: '/finance/accounting/financial-statements', label: 'Financial statements' },
        ],
      },
      { perm: 'fin.tax.view', to: '/finance/tax', label: 'Tax Management', icon: 'percent' },
      { perm: 'fin.budget.view', to: '/finance/budgeting', label: 'Budget & Forecasting', icon: 'target' },
    ],
  },
  {
    label: 'Insight & Control',
    items: [
      { perm: 'fin.reports.view', to: '/finance/reports', label: 'Financial Reports', icon: 'chart' },
      { perm: 'fin.audit.view', to: '/finance/audit', label: 'Audit & Compliance', icon: 'shield-check' },
      { perm: 'fin.team.manage', to: '/finance/team', label: 'Team & Access', icon: 'users' },
      { perm: 'fin.settings.manage', to: '/finance/settings', label: 'Finance Settings', icon: 'settings' },
    ],
  },
]

export const PAYMENT_LINKS = [
  { to: '/finance/payments', label: 'All payments', icon: 'list' },
  { to: '/finance/payments/cod', label: 'Cash on Delivery', icon: 'banknote' },
  { to: '/finance/payments/card', label: 'Card payments', icon: 'card' },
  { to: '/finance/payments/pickup', label: 'Shop pickup', icon: 'store' },
]
export const BANK_LINKS = [
  { to: '/finance/bank-cash', label: 'Bank accounts', icon: 'landmark' },
  { to: '/finance/bank-cash/cash', label: 'Cash management', icon: 'banknote' },
]
export const RECON_LINKS = [
  { to: '/finance/reconciliation', label: 'Overview & history', icon: 'history' },
  { to: '/finance/reconciliation/workspace', label: 'Reconciliation workspace', icon: 'scale' },
]
export const ACCOUNTING_LINKS = [
  { to: '/finance/accounting', label: 'Overview', icon: 'book' },
  { to: '/finance/accounting/chart-of-accounts', label: 'Chart of accounts', icon: 'layers' },
  { to: '/finance/accounting/journal-entries', label: 'Journal entries', icon: 'edit' },
  { to: '/finance/accounting/general-ledger', label: 'General ledger', icon: 'list' },
  { to: '/finance/accounting/trial-balance', label: 'Trial balance', icon: 'scale' },
  { to: '/finance/accounting/financial-statements', label: 'Financial statements', icon: 'file-text' },
]

export const CRUMBS: Record<string, string> = {
  finance: 'Finance',
  approvals: 'Approvals',
  sales: 'Sales & Revenue',
  payments: 'Payment Management',
  cod: 'Cash on Delivery',
  card: 'Card Payments',
  pickup: 'Shop Pickup Payments',
  'bank-cash': 'Bank & Cash',
  cash: 'Cash Management',
  reconciliation: 'Reconciliation',
  workspace: 'Workspace',
  refunds: 'Refunds & Chargebacks',
  receivables: 'Accounts Receivable',
  payables: 'Accounts Payable',
  suppliers: 'Supplier Payments',
  expenses: 'Expenses',
  accounting: 'Accounting & GL',
  'chart-of-accounts': 'Chart of Accounts',
  'journal-entries': 'Journal Entries',
  'general-ledger': 'General Ledger',
  'trial-balance': 'Trial Balance',
  'financial-statements': 'Financial Statements',
  tax: 'Tax Management',
  budgeting: 'Budget & Forecasting',
  reports: 'Financial Reports',
  audit: 'Audit & Compliance',
  settings: 'Finance Settings',
  team: 'Team & Access',
  forbidden: 'No access',
}
