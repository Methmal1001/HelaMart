import type { BankTxn, CashClosing, CodHandover, Expense, JournalLine, Payment, PurchaseInvoice, Refund } from '~/types/finance'
import { addDays, eachDay, monthEnd, monthKey } from '~/lib/finance/dates'
import { r2 } from '~/lib/finance/format'
import { rng } from '~/lib/finance/rng'
import { BANK_ACCOUNTS, BRANCHES, SUPPLIERS } from './master'

/** A dated, balanced set of ledger lines (aggregated into monthly journals later). */
export interface Posting { day: string; kind: string; lines: JournalLine[] }

interface BankEvent {
  day: string
  accountId: string
  type: BankTxn['type']
  description: string
  reference: string
  amount: number
  counterparty: string
  /** The other side of the entry (bank side is added automatically). Null: posted by the paired transfer leg. */
  post: JournalLine[] | null
  kind: string
}

export interface LoanLine { day: string; principal: number; interest: number; balance: number }
export interface BankingData { txns: BankTxn[]; postings: Posting[]; closings: CashClosing[]; loan: LoanLine[]; capex: { day: string; account: string; description: string; amount: number }[]; chargesByMonth: Map<string, Map<string, number>> }

const FLOAT = 25000
const LOAN = { principal: 12000000, rate: 0.11, monthly: 250000 }
const glOf = (id: string) => BANK_ACCOUNTS.find((b) => b.id === id)!.glCode
const dr = (account: string, v: number, memo?: string): JournalLine => ({ account, debit: r2(v), credit: 0, memo })
const cr = (account: string, v: number, memo?: string): JournalLine => ({ account, debit: 0, credit: r2(v), memo })
const isCashRefund = (rf: Refund) => rf.method === 'Cash on Delivery' || rf.method === 'Cash at Shop'
export const isBookedRefund = (rf: Refund) => rf.approval === 'Approved' && (rf.kind === 'Product Return' || rf.kind === 'Customer Request')

export function generateBanking(input: {
  start: string
  end: string
  payments: Payment[]
  refunds: Refund[]
  handovers: CodHandover[]
  invoices: PurchaseInvoice[]
  expenses: Expense[]
  vatPayable: Map<string, number>
  orderBranch: Map<string, string>
}): BankingData {
  const { start, end } = input
  const events: BankEvent[] = []
  const postings: Posting[] = []
  const add = (e: BankEvent) => e.amount !== 0 && e.day >= start && e.day <= end && events.push(e)

  // ---- card settlements (online gateways T+2, POS T+1), one batch per gateway per day
  const batches = new Map<string, { gross: number; fee: number; n: number; gateway: string; day: string; pos: boolean }>()
  for (const p of input.payments) {
    if (!p.settleDay || p.settlement !== 'Settled') continue
    const k = `${p.settleDay}|${p.gateway}`
    const b = batches.get(k) ?? { gross: 0, fee: 0, n: 0, gateway: p.gateway, day: p.settleDay, pos: p.method === 'Card at Shop' }
    b.gross += p.gross
    b.fee += p.fee
    b.n++
    batches.set(k, b)
  }
  const chargesByMonth = new Map<string, Map<string, number>>()
  const addCharge = (day: string, who: string, v: number) => {
    const m = chargesByMonth.get(monthKey(day)) ?? new Map<string, number>()
    m.set(who, (m.get(who) ?? 0) + v)
    chargesByMonth.set(monthKey(day), m)
  }
  for (const b of batches.values()) {
    add({
      day: b.day, accountId: 'BA-01', type: 'Card Settlement', description: `${b.gateway} settlement – ${b.n} transactions`, reference: `STL-${b.day.replace(/-/g, '')}-${b.gateway.slice(0, 2).toUpperCase()}`,
      amount: r2(b.gross - b.fee), counterparty: b.gateway, post: [dr('6110', b.fee), cr(b.pos ? '1131' : '1130', b.gross)], kind: 'CARD-SETTLE',
    })
    if (b.day <= end) addCharge(b.day, b.gateway, b.fee)
  }

  // ---- card refunds deducted by the gateway when processed
  for (const rf of input.refunds) {
    if (!isBookedRefund(rf) || rf.status !== 'Completed' || !rf.processedDay || isCashRefund(rf)) continue
    add({ day: rf.processedDay, accountId: 'BA-01', type: 'Refund Deduction', description: `Card refund ${rf.id} – ${rf.orderId}`, reference: rf.id, amount: -rf.amount, counterparty: rf.customer, post: [dr('2040', rf.amount)], kind: 'REFUND-PAY' })
  }

  // ---- corporate customer receipts
  for (const p of input.payments) {
    if (p.method !== 'Credit Account' || !p.collectedDay || !p.collected) continue
    add({ day: p.collectedDay, accountId: 'BA-01', type: 'Customer Receipt', description: `Receipt – ${p.customer}`, reference: p.reference, amount: p.collected, counterparty: p.customer, post: [cr('1110', p.collected)], kind: 'AR-RECEIPTS' })
  }

  // ---- store cash: daily closing per branch, deposited the next morning
  const closings: CashClosing[] = []
  const cashSales = new Map<string, number>()
  const handed = new Map<string, number>()
  const cashRefunds = new Map<string, number>()
  const bump = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v)
  for (const p of input.payments) if (p.method === 'Cash at Shop' && p.collectedDay) bump(cashSales, `${p.collectedDay}|${p.branch}`, p.collected)
  for (const h of input.handovers) if (h.status !== 'Pending') bump(handed, `${h.day}|${h.branch}`, h.handed)
  for (const rf of input.refunds) {
    if (!isBookedRefund(rf) || rf.status !== 'Completed' || !rf.processedDay || !isCashRefund(rf)) continue
    bump(cashRefunds, `${rf.processedDay}|${input.orderBranch.get(rf.orderId) ?? 'COL'}`, rf.amount)
  }
  const cr0 = rng('closings')
  let cseq = 0
  for (const day of eachDay(start, end)) {
    for (const b of BRANCHES) {
      const k = `${day}|${b.id}`
      const sales = r2(cashSales.get(k) ?? 0)
      const ho = r2(handed.get(k) ?? 0)
      const refunds = r2(cashRefunds.get(k) ?? 0)
      const expected = r2(FLOAT + sales + ho - refunds)
      const open = day === end
      const variance = !open && cr0.chance(0.03) ? r2((cr0.chance(0.75) ? -1 : 1) * cr0.int(1, 8) * 100) : 0
      const counted = open ? 0 : r2(expected + variance)
      const deposited = open ? 0 : r2(counted - FLOAT)
      cseq++
      closings.push({
        id: `CC-${b.id}-${day.replace(/-/g, '')}`, day, branch: b.id, float: FLOAT, cashSales: sales, codHandovers: ho, cashRefunds: refunds, expected, counted, variance, deposited,
        closedBy: open ? '—' : `${b.city} shift supervisor`, status: open ? 'Open' : variance ? 'Variance' : 'Closed',
      })
      if (variance) postings.push({ day, kind: 'CASH-VARIANCE', lines: variance < 0 ? [dr('6190', -variance), cr('1020', -variance)] : [dr('1020', variance), cr('6190', variance)] })
      if (!open && deposited > 0) {
        add({ day: addDays(day, 1), accountId: 'BA-01', type: 'Cash Deposit', description: `Cash deposit – ${b.name} (takings of ${day})`, reference: `DEP-${b.id}-${day.replace(/-/g, '')}`, amount: deposited, counterparty: b.name, post: [cr('1020', deposited)], kind: 'CASH-DEPOSIT' })
      }
    }
  }

  // ---- supplier payments (from the supplier payments account)
  for (const inv of input.invoices) {
    const sup = SUPPLIERS.find((s) => s.id === inv.supplierId)!
    for (const p of inv.payments) add({ day: p.day, accountId: 'BA-03', type: 'Supplier Payment', description: `${sup.name} – ${inv.number}`, reference: p.reference, amount: -p.amount, counterparty: sup.name, post: [dr('2010', p.amount)], kind: 'SUP-PAY' })
  }

  // ---- expense payments (bank, card and cheques from the operating account; petty cash from the imprest)
  for (const e of input.expenses) {
    if (e.system || !e.paidDay || e.status !== 'Paid') continue
    add({
      day: e.paidDay, accountId: e.method === 'Petty Cash' ? 'PETTY' : 'BA-01', type: e.category === 'Employee Salaries' ? 'Salary' : 'Expense Payment',
      description: `${e.vendor} – ${e.description}`, reference: e.id, amount: -e.total, counterparty: e.vendor, post: [dr('2030', e.total)], kind: 'EXP-PAY',
    })
  }

  // ---- term loan (EMI on the 25th), VAT on the 20th, capex and dividends
  const loan: LoanLine[] = []
  let loanBal = LOAN.principal
  const vr = rng('bank-misc')
  for (let m = `${start.slice(0, 7)}-25`; m <= end && loanBal > 0; m = `${monthKey(addDays(monthEnd(m), 1))}-25`) {
    const interest = r2((loanBal * LOAN.rate) / 12)
    const principal = Math.min(LOAN.monthly, loanBal)
    loanBal = r2(loanBal - principal)
    loan.push({ day: m, principal, interest, balance: loanBal })
    add({ day: m, accountId: 'BA-01', type: 'Loan Repayment', description: `Term loan instalment (principal ${principal.toLocaleString('en-LK')} + interest)`, reference: `LN-${m.slice(0, 7)}`, amount: -r2(principal + interest), counterparty: 'Hela Commercial Bank', post: [dr('2510', principal), dr('6170', interest)], kind: 'LOAN' })
  }
  for (const [mk, v] of input.vatPayable) {
    if (v <= 0) continue
    const payDay = `${monthKey(addDays(monthEnd(`${mk}-01`), 1))}-20`
    add({ day: payDay, accountId: 'BA-01', type: 'Tax Payment', description: `VAT return payment – ${mk}`, reference: `VAT-${mk}`, amount: -v, counterparty: 'Inland Revenue (VAT)', post: [dr('2220', v)], kind: 'VAT-PAY' })
  }
  const capex = [
    { offset: 200, account: '1510', description: 'Display chillers – Kandy branch', amount: 1850000 },
    { offset: 400, account: '1520', description: 'Refrigerated delivery van', amount: 4200000 },
    { offset: 610, account: '1510', description: 'Self-checkout POS hardware', amount: 650000 },
  ].map((c) => ({ day: addDays(start, c.offset), account: c.account, description: c.description, amount: c.amount })).filter((c) => c.day <= end)
  for (const c of capex) add({ day: c.day, accountId: 'BA-01', type: 'Capital Expenditure', description: c.description, reference: `CAPEX-${c.day.replace(/-/g, '')}`, amount: -c.amount, counterparty: 'Equipment supplier', post: [dr(c.account, c.amount)], kind: 'CAPEX' })
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    const day = `${y}-09-30`
    const amount = y === Number(start.slice(0, 4)) ? 2000000 : 2500000
    add({ day, accountId: 'BA-02', type: 'Dividend', description: `Final dividend to shareholders – FY ${y - 1}/${String(y % 100).padStart(2, '0')}`, reference: `DIV-${y}`, amount: -amount, counterparty: 'Shareholders', post: [dr('3300', amount)], kind: 'DIVIDEND' })
  }

  // ---- chronological simulation: treasury transfers, monthly interest and bank charges
  const bal: Record<string, number> = Object.fromEntries(BANK_ACCOUNTS.filter((b) => b.type !== 'Cash' || b.id === 'PETTY').map((b) => [b.id, b.opening]))
  const byDay = new Map<string, BankEvent[]>()
  for (const e of events) {
    const l = byDay.get(e.day)
    if (l) l.push(e)
    else byDay.set(e.day, [e])
  }
  const txns: BankTxn[] = []
  let tseq = 0
  const monthCount: Record<string, number> = {}
  const pushTxn = (e: BankEvent) => {
    bal[e.accountId] = r2(bal[e.accountId]! + e.amount)
    tseq++
    monthCount[e.accountId] = (monthCount[e.accountId] ?? 0) + 1
    txns.push({
      id: `BT-${String(100000 + tseq)}`, accountId: e.accountId, day: e.day, type: e.type, description: e.description, reference: e.reference,
      inflow: e.amount > 0 ? e.amount : 0, outflow: e.amount < 0 ? -e.amount : 0, balance: bal[e.accountId]!, counterparty: e.counterparty, reconciled: false,
    })
    if (e.post) {
      const gl = glOf(e.accountId)
      postings.push({ day: e.day, kind: e.kind, lines: [e.amount > 0 ? dr(gl, e.amount) : cr(gl, -e.amount), ...e.post] })
    }
  }
  let trSeq = 0
  const transfer = (day: string, from: string, to: string, amount: number, why: string) => {
    trSeq++
    const ref = `TRF-${String(4000 + trSeq)}`
    const fromAcc = BANK_ACCOUNTS.find((b) => b.id === from)!
    const toAcc = BANK_ACCOUNTS.find((b) => b.id === to)!
    pushTxn({ day, accountId: from, type: 'Transfer Out', description: `Transfer to ${toAcc.name} – ${why}`, reference: ref, amount: -amount, counterparty: toAcc.bank, post: [dr(toAcc.glCode, amount)], kind: 'TRANSFER' })
    pushTxn({ day, accountId: to, type: 'Transfer In', description: `Transfer from ${fromAcc.name} – ${why}`, reference: ref, amount, counterparty: fromAcc.bank, post: null, kind: 'TRANSFER' })
  }

  for (const day of eachDay(start, end)) {
    const list = (byDay.get(day) ?? []).sort((a, b) => b.amount - a.amount)
    const net: Record<string, number> = {}
    for (const e of list) net[e.accountId] = (net[e.accountId] ?? 0) + e.amount
    const proj = (id: string) => bal[id]! + (net[id] ?? 0)
    // Petty cash imprest top-up on the 1st.
    if (day.endsWith('-01') && bal.PETTY! < 50000) transfer(day, 'BA-01', 'PETTY', r2(50000 - bal.PETTY!), 'petty cash imprest top-up')
    if (proj('BA-03') < 1500000) transfer(day, 'BA-01', 'BA-03', Math.ceil((3500000 - proj('BA-03')) / 500000) * 500000, 'supplier payment funding')
    if (proj('BA-01') < 1500000 && bal['BA-02']! > 6000000) transfer(day, 'BA-02', 'BA-01', Math.ceil((5000000 - proj('BA-01')) / 1000000) * 1000000, 'working capital')
    if (proj('BA-01') > 16000000) transfer(day, 'BA-01', 'BA-02', Math.floor((proj('BA-01') - 9000000) / 1000000) * 1000000, 'surplus sweep to reserve')
    for (const e of list) pushTxn(e)
    if (day === monthEnd(day) && day < end) {
      const interest = r2((bal['BA-02']! * 0.065) / 12)
      pushTxn({ day, accountId: 'BA-02', type: 'Interest', description: 'Savings interest credited', reference: `INT-${day.slice(0, 7)}`, amount: interest, counterparty: 'Lotus Savings Bank', post: [cr('4090', interest)], kind: 'BANK' })
      for (const [id, base, per] of [['BA-01', 2500, 12], ['BA-02', 300, 0], ['BA-03', 1500, 25]] as const) {
        const fee = r2(Math.min(base + per * (monthCount[id] ?? 0), base + 9000) + vr.int(0, 4) * 50)
        pushTxn({ day, accountId: id, type: 'Bank Charge', description: 'Monthly account & transaction charges', reference: `CHG-${id}-${day.slice(0, 7)}`, amount: -fee, counterparty: BANK_ACCOUNTS.find((b) => b.id === id)!.bank, post: [dr('6120', fee)], kind: 'BANK' })
        addCharge(day, BANK_ACCOUNTS.find((b) => b.id === id)!.bank, fee)
      }
      for (const k of Object.keys(monthCount)) monthCount[k] = 0
    }
  }

  // Cash book entries are reconciled with the bank up to two weeks ago.
  const cutoff = addDays(end, -14)
  for (const t of txns) t.reconciled = t.day < cutoff
  txns.reverse()
  return { txns, postings, closings, loan, capex, chargesByMonth }
}
