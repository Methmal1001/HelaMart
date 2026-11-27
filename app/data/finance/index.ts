import type { Approval, AuditEntry, BankTransfer, BankTxn, Budget, CashClosing, Chargeback, CodHandover, CreditNote, Expense, Journal, Payment, PaymentSchedule, PurchaseInvoice, ReconRun, ReconSet, Refund, SaleOrder } from '~/types/finance'
import { monthEnd, monthKey, today } from '~/lib/finance/dates'
import { r2 } from '~/lib/finance/format'
import { generateBanking, type LoanLine, type Posting } from './banking'
import { generateExpenses } from './expenses'
import { generateApprovals, generateAudit, generateBudgets, generateRecon, generateReconRuns, generateTransfers } from './governance'
import { buildJournals, manualJournals, operatingPostings, vatByMonth } from './ledger'
import { EXPENSE_CATEGORIES, GATEWAYS, POS_GATEWAY } from './master'
import { generatePurchasing } from './purchasing'
import { generateSales } from './sales'

/**
 * The finance portal's whole sample dataset, generated in the browser from fixed seeds.
 * It covers 1 January of last year to today, and every figure comes from the same orders,
 * invoices, expenses and bank movements, so dashboards, ledgers and statements agree.
 */
export interface FinanceDataset {
  start: string
  end: string
  vatRate: number
  orders: SaleOrder[]
  payments: Payment[]
  refunds: Refund[]
  chargebacks: Chargeback[]
  handovers: CodHandover[]
  invoices: PurchaseInvoice[]
  creditNotes: CreditNote[]
  schedules: PaymentSchedule[]
  expenses: Expense[]
  bankTxns: BankTxn[]
  closings: CashClosing[]
  loan: LoanLine[]
  transfers: BankTransfer[]
  /** Daily postings (system) — the dashboard reads these; journals summarise them by month. */
  postings: Posting[]
  journals: Journal[]
  recon: ReconSet[]
  reconRuns: ReconRun[]
  budgets: Budget[]
  approvals: Approval[]
  audit: AuditEntry[]
}

export function buildDataset(): FinanceDataset {
  const end = today()
  const start = `${Number(end.slice(0, 4)) - 1}-01-01`
  const vatRate = 18
  const sales = generateSales(start, end, vatRate, new Date().getHours())
  const purchasing = generatePurchasing(sales.orders, start, end, vatRate)
  const expenses = generateExpenses(start, end, vatRate)
  const vat = vatByMonth(sales.orders, sales.refunds, purchasing.invoices, purchasing.creditNotes, expenses)
  const vatPayable = new Map<string, number>()
  for (const [mk, v] of vat) if (monthEnd(`${mk}-01`) < end) vatPayable.set(mk, r2(v.output - v.input))
  const orderBranch = new Map(sales.orders.map((o) => [o.id, o.branch]))

  const bank = generateBanking({ start, end, payments: sales.payments, refunds: sales.refunds, handovers: sales.handovers, invoices: purchasing.invoices, expenses, vatPayable, orderBranch })

  // Gateway and bank charges appear in Expenses as read-only system entries (posted with settlements / statements).
  let sseq = 0
  const gatewayIds = new Set([...GATEWAYS.map((g) => g.id), POS_GATEWAY.id])
  for (const [mk, m] of [...bank.chargesByMonth.entries()].sort()) {
    for (const [who, v] of m) {
      sseq++
      const gw = gatewayIds.has(who)
      const me = monthEnd(`${mk}-01`)
      const day = me > end ? end : me
      const category = gw ? 'Payment Gateway Charges' : 'Bank Charges'
      expenses.push({
        id: `SYS-${String(5000 + sseq)}`, day, category, vendor: who, description: gw ? `Gateway fees deducted at settlement – ${mk}` : `Bank charges per statement – ${mk}`,
        department: EXPENSE_CATEGORIES.find((c) => c.name === category)!.department, branch: 'HO', amount: r2(v), tax: 0, total: r2(v), method: 'Bank Transfer',
        status: 'Paid', paidDay: day, recurring: true, attachments: [], submittedBy: 'System', approvedBy: 'Auto-posted', rejectionReason: null, system: true,
      })
    }
  }
  expenses.sort((a, b) => b.day.localeCompare(a.day))

  const postings = [...operatingPostings({ start, end, orders: sales.orders, refunds: sales.refunds, handovers: sales.handovers, invoices: purchasing.invoices, creditNotes: purchasing.creditNotes, expenses, vat, capex: bank.capex }), ...bank.postings]
  const journals = [...buildJournals(postings, end), ...manualJournals(end)].sort((a, b) => b.day.localeCompare(a.day) || b.number.localeCompare(a.number))

  // Actuals by month and account, for the budget baseline.
  const actual = new Map<string, number>()
  for (const p of postings) for (const l of p.lines) actual.set(`${monthKey(p.day)}|${l.account}`, (actual.get(`${monthKey(p.day)}|${l.account}`) ?? 0) + l.debit - l.credit)
  const budgets = generateBudgets(end, (mk, acc) => actual.get(`${mk}|${acc}`) ?? 0)

  const transfers = generateTransfers(end, bank.txns)
  const reconRuns = generateReconRuns(end)
  const approvals = generateApprovals(end, { refunds: sales.refunds, expenses, schedules: purchasing.schedules, journals, transfers, budgets, runs: reconRuns })
  return {
    start, end, vatRate,
    ...sales,
    ...purchasing,
    expenses,
    bankTxns: bank.txns,
    closings: bank.closings,
    loan: bank.loan,
    transfers,
    postings,
    journals,
    recon: generateRecon(end, bank.txns, sales.payments, sales.handovers, bank.closings),
    reconRuns,
    budgets,
    approvals,
    audit: generateAudit(end, approvals),
  }
}
