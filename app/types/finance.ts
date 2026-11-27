/**
 * Finance portal (/finance) — shapes of the in-browser sample data.
 * Amounts are LKR rupees with two decimals (not cents), rounded with `r2`.
 * Days are local calendar days as "YYYY-MM-DD".
 */

export type OrderType = 'Home Delivery' | 'Shop Pickup'
export type PayMethod = 'Cash on Delivery' | 'Online Card' | 'Cash at Shop' | 'Card at Shop' | 'Credit Account'

export type OrderStatus = 'Completed' | 'Pending' | 'Cancelled' | 'Partially Returned' | 'Returned to Store' | 'Payment Failed'
export type PaymentStatus = 'Paid' | 'Pending' | 'Failed' | 'Refunded' | 'Partially Refunded' | 'Unpaid' | 'Partially Paid' | 'Overdue' | 'Cancelled'

export interface Branch { id: string; name: string; city: string; weight: number }
export interface Category { id: number; name: string; costRatio: number; vat: 'Standard' | 'Exempt'; min: number; max: number; weight: number }
export interface Product { id: number; cat: number; name: string; price: number }
export interface Customer { id: string; name: string; b2b: boolean; email: string; phone: string; terms: number; creditLimit: number; branch: string }
export interface DeliveryAgent { id: string; name: string; branch: string; phone: string }

export interface SaleLine { cat: number; product: number; qty: number; amount: number; cost: number; vatRate: number }

export interface SaleOrder {
  id: string
  txnId: string
  ts: number
  day: string
  branch: string
  customerId: string
  customer: string
  b2b: boolean
  orderType: OrderType
  method: PayMethod
  lines: SaleLine[]
  /** Sum of line amounts before discount (tax-exclusive). */
  gross: number
  discount: number
  promo: string | null
  tax: number
  deliveryFee: number
  /** What the customer is charged: gross − discount + tax + delivery fee. */
  total: number
  cogs: number
  /** Value of goods returned (tax-exclusive), the tax on them, and their cost (back to stock). */
  returnNet: number
  returnTax: number
  returnCogs: number
  status: OrderStatus
  paymentStatus: PaymentStatus
  /** Revenue recognised (goods delivered / collected). Pending, cancelled and failed orders are not. */
  recognized: boolean
  paymentId: string
  agentId: string | null
}

export interface Payment {
  id: string
  orderId: string
  customer: string
  ts: number
  day: string
  branch: string
  orderType: OrderType
  method: PayMethod
  gateway: string
  gross: number
  fee: number
  refunded: number
  /** Net settlement = gross − fee − refunds. */
  net: number
  reference: string
  status: PaymentStatus
  card: { brand: 'Visa' | 'Mastercard' | 'Amex'; last4: string } | null
  auth: 'Authorized' | 'Declined' | 'Voided' | 'Not applicable'
  capture: 'Captured' | 'Not captured' | 'Released' | 'Not applicable'
  settlement: 'Settled' | 'Pending' | 'Not applicable'
  settleDay: string | null
  failureReason: string | null
  agentId: string | null
  codStatus: 'Collected' | 'Pending' | 'Failed' | 'Short collected' | null
  collected: number
  collectedDay: string | null
  handoverId: string | null
}

export interface CodHandover {
  id: string
  day: string
  agentId: string
  branch: string
  orders: number
  expected: number
  handed: number
  variance: number
  receivedBy: string
  status: 'Settled' | 'Variance' | 'Pending'
}

export interface Refund {
  id: string
  orderId: string
  paymentId: string
  customer: string
  method: PayMethod
  amount: number
  /** Tax-exclusive part (a sales return) and its tax; cancellations / failed payments have no return. */
  net: number
  tax: number
  /** Cost of the returned goods (back to stock); 0 for allowances. */
  cogs: number
  type: 'Full' | 'Partial'
  kind: 'Product Return' | 'Cancelled Order' | 'Failed Payment' | 'Customer Request'
  reason: string
  requestDay: string
  approval: 'Pending' | 'Approved' | 'Rejected'
  status: 'Pending' | 'Processing' | 'Completed' | 'Failed' | 'Cancelled'
  processedDay: string | null
  approvedBy: string | null
  rejectionReason: string | null
}

export interface Chargeback {
  id: string
  paymentId: string
  orderId: string
  customer: string
  card: string
  amount: number
  reasonCode: string
  reason: string
  opened: string
  deadline: string
  status: 'Under Review' | 'Evidence Submitted' | 'Won' | 'Lost'
}

export interface Supplier {
  id: string
  name: string
  category: string
  contact: string
  phone: string
  email: string
  terms: number
  vatNo: string
  vatRegistered: boolean
  bank: string
  rating: number
}

export interface SupplierPaymentLine { id: string; day: string; amount: number; reference: string; method: 'Bank Transfer' | 'Cheque' }
export interface PurchaseInvoice {
  id: string
  supplierId: string
  number: string
  day: string
  due: string
  net: number
  vat: number
  amount: number
  credited: number
  paid: number
  payments: SupplierPaymentLine[]
  status: 'Paid' | 'Partially Paid' | 'Unpaid' | 'Overdue'
  approval: 'Approved' | 'Pending' | 'Rejected'
}
export interface CreditNote { id: string; supplierId: string; invoiceId: string; day: string; net: number; vat: number; amount: number; reason: string }
export interface PaymentSchedule {
  id: string
  supplierId: string
  invoiceIds: string[]
  day: string
  amount: number
  status: 'Pending Approval' | 'Approved' | 'Paid' | 'Rejected'
  requestedBy: string
  note: string
}

export interface Expense {
  id: string
  day: string
  category: string
  vendor: string
  description: string
  department: string
  branch: string
  amount: number
  tax: number
  total: number
  method: 'Bank Transfer' | 'Petty Cash' | 'Cheque' | 'Card'
  status: 'Paid' | 'Approved' | 'Pending' | 'Rejected'
  paidDay: string | null
  recurring: boolean
  attachments: string[]
  submittedBy: string
  approvedBy: string | null
  rejectionReason: string | null
  /** Generated from payments / bank data (gateway & bank charges); read-only. */
  system: boolean
}

export interface BankAccount {
  id: string
  bank: string
  name: string
  number: string
  type: 'Current' | 'Savings' | 'Cash'
  branch: string
  glCode: string
  opening: number
  overdraft: number
  color: string
}

export interface BankTxn {
  id: string
  accountId: string
  day: string
  type: 'Card Settlement' | 'Cash Deposit' | 'Customer Receipt' | 'Supplier Payment' | 'Expense Payment' | 'Salary' | 'Transfer In' | 'Transfer Out' | 'Bank Charge' | 'Interest' | 'Loan Repayment' | 'Tax Payment' | 'Withdrawal' | 'Deposit' | 'Refund Deduction' | 'Capital Expenditure' | 'Dividend'
  description: string
  reference: string
  inflow: number
  outflow: number
  balance: number
  counterparty: string
  reconciled: boolean
}

export interface CashClosing {
  id: string
  day: string
  branch: string
  float: number
  cashSales: number
  codHandovers: number
  cashRefunds: number
  expected: number
  counted: number
  variance: number
  deposited: number
  closedBy: string
  status: 'Closed' | 'Variance' | 'Open'
}

export type AccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'COGS' | 'Expense'
export interface Account {
  code: string
  name: string
  type: AccountType
  group: string
  parent: string | null
  opening: number
  status: 'Active' | 'Inactive'
  /** How a change in this account appears in the cash flow statement. */
  flow: 'cash' | 'operating' | 'investing' | 'financing' | 'equity' | 'pnl' | 'depreciation'
  /** Grouping account (no postings); its balance is the sum of the accounts under it. */
  header?: boolean
}

export interface JournalLine { account: string; debit: number; credit: number; memo?: string }
export interface Journal {
  id: string
  number: string
  day: string
  memo: string
  source: 'System' | 'Manual'
  kind: string
  status: 'Draft' | 'Pending Approval' | 'Posted' | 'Reversed' | 'Rejected'
  lines: JournalLine[]
  createdBy: string
  approvedBy: string | null
  reversalOf: string | null
}

export type ReconStatus = 'Matched' | 'Partially Matched' | 'Unmatched' | 'Pending Review' | 'Discrepancy Detected'
export interface ReconItem { id: string; day: string; reference: string; description: string; amount: number; status: ReconStatus; matchId: string | null; flag?: 'Duplicate' | 'Missing Settlement' | 'Amount Difference' | null }
export interface ReconSet {
  id: string
  source: 'Bank Statement' | 'Payment Gateway' | 'COD Collections' | 'Shop Collections'
  title: string
  accountId: string
  from: string
  to: string
  internal: ReconItem[]
  external: ReconItem[]
}
export interface ReconRun {
  id: string
  source: ReconSet['source']
  account: string
  period: string
  matched: number
  unmatched: number
  difference: number
  preparedBy: string
  approvedBy: string | null
  status: 'Approved' | 'Pending Approval' | 'In Progress' | 'Rejected'
  day: string
}

export interface BudgetLine { id: string; department: string; account: string; kind: 'Revenue' | 'Expense'; months: number[] }
export interface Budget { id: string; fy: string; name: string; status: 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected'; lines: BudgetLine[]; updated: string; owner: string }

export type FinRole = 'Finance Officer' | 'Finance Manager' | 'Finance Controller'
export type ApprovalKind = 'Expense' | 'Refund' | 'Supplier Payment' | 'Journal Entry' | 'Bank Transfer' | 'Budget' | 'Reconciliation'
export interface ApprovalStep { ts: number; user: string; role: FinRole | 'System'; action: 'Submitted' | 'Approved' | 'Rejected' | 'Escalated'; note: string }
export interface Approval {
  id: string
  kind: ApprovalKind
  ref: string
  title: string
  amount: number
  requestedBy: string
  requestedAt: number
  /** Lowest role that may approve it (by amount and kind). */
  requiredRole: FinRole
  status: 'Pending' | 'Approved' | 'Rejected'
  history: ApprovalStep[]
}

export interface BankTransfer { id: string; from: string; to: string; amount: number; day: string; reference: string; note: string; status: 'Pending Approval' | 'Completed' | 'Rejected'; requestedBy: string }

export interface AuditEntry {
  id: string
  ts: number
  user: string
  role: string
  action: string
  module: string
  ref: string
  prev: string
  next: string
  ip: string
  status: 'Success' | 'Failed'
}

export interface FinNotification { id: string; ts: number; title: string; body: string; tone: 'info' | 'warn' | 'bad' | 'good'; link: string; read: boolean }

export interface TaxCategory { id: string; name: string; rate: number; kind: 'Standard' | 'Exempt' | 'Zero-rated'; appliesTo: string }
