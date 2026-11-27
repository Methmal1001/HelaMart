import type { CodHandover, CreditNote, Expense, Journal, JournalLine, PayMethod, PurchaseInvoice, Refund, SaleOrder } from '~/types/finance'
import { addDays, eachMonth, monthEnd, monthKey } from '~/lib/finance/dates'
import { fmonth, r2 } from '~/lib/finance/format'
import { expenseAccount, FIN_USERS } from './master'
import { isBookedRefund, type Posting } from './banking'

/**
 * Double-entry postings for everything that is not a bank movement, and the journals built from them.
 * System journals summarise one kind of posting per month (dated at month end; month-to-date for the
 * current month). Every posting is balanced, so every journal and the trial balance are too.
 */

const dr = (account: string, v: number): JournalLine => ({ account, debit: r2(v), credit: 0 })
const cr = (account: string, v: number): JournalLine => ({ account, debit: 0, credit: r2(v) })

export const CLEARING: Record<PayMethod, string> = {
  'Online Card': '1130',
  'Card at Shop': '1131',
  'Cash on Delivery': '1021',
  'Cash at Shop': '1020',
  'Credit Account': '1110',
}
export const returnDay = (rf: Refund) => addDays(rf.requestDay, 1)

/** Net VAT for each month (output on sales less returns, minus input on purchases and expenses). */
export function vatByMonth(orders: SaleOrder[], refunds: Refund[], invoices: PurchaseInvoice[], creditNotes: CreditNote[], expenses: Expense[]) {
  const out = new Map<string, { output: number; input: number }>()
  const at = (mk: string) => out.get(mk) ?? (out.set(mk, { output: 0, input: 0 }), out.get(mk)!)
  for (const o of orders) if (o.recognized) at(monthKey(o.day)).output += o.tax
  for (const rf of refunds) if (isBookedRefund(rf) && rf.tax) at(monthKey(returnDay(rf))).output -= rf.tax
  for (const i of invoices) at(monthKey(i.day)).input += i.vat
  for (const c of creditNotes) at(monthKey(c.day)).input -= c.vat
  for (const e of expenses) if (!e.system && (e.status === 'Paid' || e.status === 'Approved')) at(monthKey(e.day)).input += e.tax
  for (const v of out.values()) {
    v.output = r2(v.output)
    v.input = r2(v.input)
  }
  return out
}

export function operatingPostings(input: {
  start: string
  end: string
  orders: SaleOrder[]
  refunds: Refund[]
  handovers: CodHandover[]
  invoices: PurchaseInvoice[]
  creditNotes: CreditNote[]
  expenses: Expense[]
  vat: Map<string, { output: number; input: number }>
  capex: { day: string; account: string; amount: number }[]
}): Posting[] {
  const { end } = input
  // Aggregate by day and kind so the ledger stays small.
  const agg = new Map<string, Map<string, number>>()
  const post = (day: string, kind: string, lines: JournalLine[]) => {
    const k = `${day}|${kind}`
    const m = agg.get(k) ?? (agg.set(k, new Map()), agg.get(k)!)
    for (const l of lines) m.set(l.account, (m.get(l.account) ?? 0) + l.debit - l.credit)
  }

  for (const o of input.orders) {
    if (!o.recognized) continue
    const lines = [dr(CLEARING[o.method], o.total), cr('4010', o.gross), cr('2210', o.tax)]
    if (o.discount) lines.push(dr('4015', o.discount))
    if (o.deliveryFee) lines.push(cr('4030', o.deliveryFee))
    post(o.day, 'SALES', lines)
    post(o.day, 'COGS', [dr('5010', o.cogs), cr('1210', o.cogs)])
  }
  for (const rf of input.refunds) {
    if (!isBookedRefund(rf)) continue
    const day = returnDay(rf)
    if (day > end) continue
    post(day, 'RETURNS', [dr('4020', rf.net), dr('2210', rf.tax), cr('2040', rf.amount)])
    if (rf.cogs) post(day, 'RETURNS', [dr('1210', rf.cogs), cr('5010', rf.cogs)])
    // Cash refunds are paid from the store till; card refunds are deducted by the gateway (see banking).
    if (rf.status === 'Completed' && rf.processedDay && (rf.method === 'Cash on Delivery' || rf.method === 'Cash at Shop')) post(rf.processedDay, 'REFUND-PAY', [dr('2040', rf.amount), cr('1020', rf.amount)])
  }
  for (const h of input.handovers) {
    if (h.status === 'Pending') continue
    const lines = [dr('1020', h.handed), cr('1021', h.expected)]
    if (h.variance) lines.push(dr('6190', -h.variance))
    post(h.day, 'COD-HANDOVER', lines)
  }
  for (const i of input.invoices) post(i.day, 'PURCHASES', [dr('1210', i.net), dr('1150', i.vat), cr('2010', i.amount)])
  for (const c of input.creditNotes) post(c.day, 'CREDIT-NOTES', [dr('2010', c.amount), cr('1210', c.net), cr('1150', c.vat)])
  for (const e of input.expenses) {
    if (e.system || (e.status !== 'Paid' && e.status !== 'Approved')) continue
    post(e.day, 'EXPENSES', [dr(expenseAccount(e.category), e.amount), dr('1150', e.tax), cr('2030', e.total)])
  }

  // Month-end: depreciation (straight line on cost) and the VAT settlement, for completed months only.
  const cost: Record<string, number> = { '1510': 14000000, '1520': 9800000, '1530': 4200000 }
  const rate: Record<string, number> = { '1510': 0.1, '1520': 0.125, '1530': 0.1 }
  for (const mk of eachMonth(input.start, end)) {
    const me = monthEnd(`${mk}-01`)
    for (const c of input.capex) if (monthKey(c.day) === mk) cost[c.account] = (cost[c.account] ?? 0) + c.amount
    if (me >= end) continue
    const dep = r2(Object.keys(cost).reduce((s, k) => s + (cost[k]! * rate[k]!) / 12, 0))
    post(me, 'DEPRECIATION', [dr('6150', dep), cr('1590', dep)])
    const v = input.vat.get(mk)
    if (v) {
      const net = r2(v.output - v.input)
      post(me, 'VAT', [dr('2210', v.output), cr('1150', v.input), net >= 0 ? cr('2220', net) : dr('2220', -net)])
    }
  }

  const out: Posting[] = []
  for (const [k, m] of agg) {
    const [day, kind] = k.split('|') as [string, string]
    const lines: JournalLine[] = []
    for (const [account, v] of m) {
      const n = r2(v)
      if (n > 0) lines.push({ account, debit: n, credit: 0 })
      else if (n < 0) lines.push({ account, debit: 0, credit: -n })
    }
    if (lines.length) out.push({ day, kind, lines })
  }
  return out
}

const MEMO: Record<string, string> = {
  SALES: 'Sales recognised (delivered & collected orders)',
  COGS: 'Cost of goods sold',
  RETURNS: 'Sales returns & allowances (approved refunds)',
  'REFUND-PAY': 'Customer refunds paid',
  'CARD-SETTLE': 'Card settlements received (net of gateway fees)',
  'COD-HANDOVER': 'COD cash handed over by delivery agents',
  'CASH-DEPOSIT': 'Store cash deposited to bank',
  'CASH-VARIANCE': 'Cash register over / short',
  'AR-RECEIPTS': 'Corporate customer receipts',
  PURCHASES: 'Supplier invoices (stock purchases)',
  'CREDIT-NOTES': 'Supplier credit notes',
  'SUP-PAY': 'Supplier payments',
  EXPENSES: 'Operating expenses accrued',
  'EXP-PAY': 'Operating expenses paid',
  LOAN: 'Term loan instalment',
  BANK: 'Bank charges & interest',
  'VAT-PAY': 'VAT paid to the tax authority',
  VAT: 'VAT settlement (output less input)',
  DEPRECIATION: 'Depreciation – straight line',
  TRANSFER: 'Inter-account transfers',
  CAPEX: 'Capital expenditure',
  DIVIDEND: 'Dividend paid',
}
export const kindMemo = (k: string) => MEMO[k] ?? k

/** Monthly system journals from daily postings. */
export function buildJournals(postings: Posting[], end: string): Journal[] {
  const groups = new Map<string, Map<string, number>>()
  for (const p of postings) {
    const k = `${monthKey(p.day)}|${p.kind}`
    const m = groups.get(k) ?? (groups.set(k, new Map()), groups.get(k)!)
    for (const l of p.lines) m.set(l.account, (m.get(l.account) ?? 0) + l.debit - l.credit)
  }
  const keys = [...groups.keys()].sort()
  const perMonth: Record<string, number> = {}
  const journals: Journal[] = []
  for (const k of keys) {
    const [mk, kind] = k.split('|') as [string, string]
    const lines: JournalLine[] = []
    for (const [account, v] of [...groups.get(k)!.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const n = r2(v)
      if (n > 0) lines.push({ account, debit: n, credit: 0 })
      else if (n < 0) lines.push({ account, debit: 0, credit: -n })
    }
    if (!lines.length) continue
    // Rounding: put any residual cent on the largest line so the journal balances exactly.
    const diff = r2(lines.reduce((s, l) => s + l.debit - l.credit, 0))
    if (diff) {
      const big = lines.reduce((a, b) => (Math.max(a.debit, a.credit) >= Math.max(b.debit, b.credit) ? a : b))
      if (big.debit) big.debit = r2(big.debit - diff)
      else big.credit = r2(big.credit + diff)
    }
    perMonth[mk] = (perMonth[mk] ?? 0) + 1
    const me = monthEnd(`${mk}-01`)
    const day = me > end ? end : me
    journals.push({
      id: `JE-${mk.replace('-', '')}-${String(perMonth[mk]).padStart(2, '0')}`,
      number: `JE-${mk.replace('-', '')}-${String(perMonth[mk]).padStart(2, '0')}`,
      day, memo: `${kindMemo(kind)} – ${fmonth(mk)}${me > end ? ' (month to date)' : ''}`, source: 'System', kind,
      status: 'Posted', lines, createdBy: 'Auto-posting', approvedBy: 'Auto-posting', reversalOf: null,
    })
  }
  return journals
}

/** Sample manual journals: posted adjustments, a reversed accrual, drafts and one awaiting approval. */
export function manualJournals(end: string): Journal[] {
  const [officer, officer2, manager, controller] = [FIN_USERS[0]!.name, FIN_USERS[1]!.name, FIN_USERS[2]!.name, FIN_USERS[3]!.name]
  const m = (offset: number) => monthEnd(addDays(`${end.slice(0, 7)}-01`, -1 - 30 * offset))
  const prev = m(0)
  const list: Journal[] = [
    { id: 'MJ-0101', number: 'MJ-0101', day: m(3), memo: 'Stock count adjustment – Kandy (shrinkage)', source: 'Manual', kind: 'ADJ', status: 'Posted', lines: [dr('5010', 48650), cr('1210', 48650)], createdBy: officer, approvedBy: manager, reversalOf: null },
    { id: 'MJ-0102', number: 'MJ-0102', day: m(2), memo: 'Accrual – statutory audit fee', source: 'Manual', kind: 'ACCRUAL', status: 'Reversed', lines: [dr('6130', 120000), cr('2030', 120000)], createdBy: officer2, approvedBy: manager, reversalOf: null },
    { id: 'MJ-0103', number: 'MJ-0103', day: addDays(m(2), 1), memo: 'Reversal of MJ-0102 (invoice received)', source: 'Manual', kind: 'ACCRUAL', status: 'Posted', lines: [dr('2030', 120000), cr('6130', 120000)], createdBy: officer2, approvedBy: manager, reversalOf: 'MJ-0102' },
    { id: 'MJ-0104', number: 'MJ-0104', day: m(1), memo: 'Reclassify packaging bought for marketing event', source: 'Manual', kind: 'RECLASS', status: 'Posted', lines: [dr('6070', 18400), cr('6080', 18400)], createdBy: officer, approvedBy: controller, reversalOf: null },
    { id: 'MJ-0105', number: 'MJ-0105', day: prev, memo: 'Stock count adjustment – Negombo (expired dairy)', source: 'Manual', kind: 'ADJ', status: 'Posted', lines: [dr('5010', 21780), cr('1210', 21780)], createdBy: officer2, approvedBy: manager, reversalOf: null },
    { id: 'MJ-0106', number: 'MJ-0106', day: end, memo: 'Accrue electricity – Negombo (bill not yet received)', source: 'Manual', kind: 'ACCRUAL', status: 'Pending Approval', lines: [dr('6040', 47500), cr('2030', 47500)], createdBy: officer, approvedBy: null, reversalOf: null },
    { id: 'MJ-0107', number: 'MJ-0107', day: end, memo: 'Write-off – irrecoverable COD shortage DA-07', source: 'Manual', kind: 'ADJ', status: 'Pending Approval', lines: [dr('6190', 3600), cr('1021', 3600)], createdBy: officer2, approvedBy: null, reversalOf: null },
    { id: 'MJ-0108', number: 'MJ-0108', day: end, memo: 'Prepaid insurance – draft allocation', source: 'Manual', kind: 'DRAFT', status: 'Draft', lines: [dr('6140', 15000), cr('2030', 15000)], createdBy: officer, approvedBy: null, reversalOf: null },
  ]
  return list
}
