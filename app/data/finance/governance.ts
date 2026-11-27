import type { Approval, AuditEntry, BankTransfer, BankTxn, Budget, BudgetLine, CashClosing, CodHandover, Expense, FinRole, Journal, Payment, PaymentSchedule, ReconItem, ReconRun, ReconSet, Refund } from '~/types/finance'
import { addDays, addMonths, eachMonth, fyLabel, fyStart, monthKey, toDate } from '~/lib/finance/dates'
import { fmonth, r2 } from '~/lib/finance/format'
import { rng } from '~/lib/finance/rng'
import { agentName, BANK_ACCOUNTS, branchName, EXPENSE_CATEGORIES, FIN_USERS, supplierById } from './master'

// ------------------------------------------------------------------ reconciliation
const item = (id: string, day: string, reference: string, description: string, amount: number, flag: ReconItem['flag'] = null): ReconItem => ({ id, day, reference, description, amount: r2(amount), status: 'Pending Review', matchId: null, flag })

export function generateRecon(end: string, txns: BankTxn[], payments: Payment[], handovers: CodHandover[], closings: CashClosing[]): ReconSet[] {
  const r = rng('recon')
  const sets: ReconSet[] = []

  // 1. Bank statement – main operating account, last 7 days.
  {
    const from = addDays(end, -6)
    const book = txns.filter((t) => t.accountId === 'BA-01' && t.day >= from).slice().reverse()
    const internal: ReconItem[] = []
    const external: ReconItem[] = []
    const outstanding = new Set(book.filter((t) => t.outflow > 0 && (t.type === 'Expense Payment' || t.type === 'Supplier Payment')).slice(-2).map((t) => t.id))
    let diffDone = false
    let dupDone = false
    let n = 0
    for (const t of book) {
      const amt = t.inflow - t.outflow
      internal.push(item(`I-${t.id}`, t.day, t.reference, t.description, amt))
      if (outstanding.has(t.id)) continue
      n++
      const lag = t.type === 'Cash Deposit' && r.chance(0.3) ? 1 : 0
      let a = amt
      let desc = `${t.type.toUpperCase()} ${t.reference}`
      if (!diffDone && t.type === 'Card Settlement' && n > 8) {
        a = amt - 1250
        desc += ' LESS CHARGEBACK ADJ'
        diffDone = true
      }
      const sday = addDays(t.day, lag) > end ? t.day : addDays(t.day, lag)
      external.push(item(`E-HCB${String(880000 + n)}`, sday, `HCB${String(880000 + n)}`, desc, a))
      if (!dupDone && t.type === 'Customer Receipt') {
        external.push(item(`E-HCB${String(880000 + n)}D`, sday, `HCB${String(880000 + n)}`, desc, a))
        dupDone = true
      }
    }
    external.push(item('E-HCB-DD1', addDays(end, -3), 'HCB-DD-77120', 'DIRECT DEBIT – INSURANCE PREMIUM', -18500))
    external.push(item('E-HCB-UD1', addDays(end, -2), 'HCB-CD-55102', 'CASH DEPOSIT – UNIDENTIFIED', 12000))
    external.push(item('E-HCB-SMS', addDays(end, -1), 'HCB-CHG-SMS', 'SMS ALERT CHARGES', -350))
    sets.push({ id: 'REC-BANK', source: 'Bank Statement', title: 'Hela Commercial Bank – Main Operating Account', accountId: 'BA-01', from, to: end, internal, external: external.sort((a, b) => a.day.localeCompare(b.day)) })
  }

  // 2. Payment gateway – CeyPay settlement report, last 3 settled days.
  {
    const from = addDays(end, -5)
    const list = payments.filter((p) => p.gateway === 'CeyPay IPG' && p.capture === 'Captured' && p.day >= from && p.day <= addDays(end, -2) && p.status !== 'Cancelled').slice(0, 60).reverse()
    const internal: ReconItem[] = []
    const external: ReconItem[] = []
    list.forEach((p, i) => {
      const net = r2(p.gross - p.fee)
      internal.push(item(`I-${p.id}`, p.day, p.reference, `${p.orderId} · ${p.customer}`, net))
      if (i === 5) return // missing from the gateway report
      let a = net
      let desc = `SALE ${p.card?.brand ?? ''} ${p.card ? '•••• ' + p.card.last4 : ''}`.trim()
      if (i === 11) {
        a = r2(net - 12.5)
        desc += ' (fee recalculated)'
      }
      external.push(item(`E-CP-${p.reference}`, p.day, p.reference, desc, a))
      if (i === 17) external.push(item(`E-CP-${p.reference}-D`, p.day, p.reference, desc + ' (resubmitted)', a))
    })
    sets.push({ id: 'REC-GATEWAY', source: 'Payment Gateway', title: 'CeyPay IPG – Settlement report', accountId: 'BA-01', from, to: addDays(end, -2), internal, external })
  }

  // 3. COD – expected collections per agent-day vs cash received by store cashiers.
  {
    const from = addDays(end, -9)
    const list = handovers.filter((h) => h.day >= from).slice().reverse()
    const internal: ReconItem[] = []
    const external: ReconItem[] = []
    for (const h of list) {
      internal.push(item(`I-${h.id}`, addDays(h.day, -1), h.id, `${agentName(h.agentId)} · ${h.orders} COD orders`, h.expected))
      if (h.status === 'Pending') continue
      external.push(item(`E-${h.id}`, h.day, h.id, `Cashier receipt – ${branchName(h.branch)}`, h.handed))
    }
    sets.push({ id: 'REC-COD', source: 'COD Collections', title: 'COD collections – delivery agents vs store cashiers', accountId: 'CASH', from, to: end, internal, external })
  }

  // 4. Shop collections – register closings vs bank cash deposits.
  {
    const from = addDays(end, -9)
    const list = closings.filter((c) => c.day >= from && c.deposited > 0 && c.day < end)
    const deposits = new Map(txns.filter((t) => t.type === 'Cash Deposit').map((t) => [t.reference, t]))
    const internal: ReconItem[] = []
    const external: ReconItem[] = []
    list.forEach((c, i) => {
      const ref = `DEP-${c.branch}-${c.day.replace(/-/g, '')}`
      internal.push(item(`I-${c.id}`, c.day, ref, `Register closing – ${branchName(c.branch)}`, c.deposited))
      const t = deposits.get(ref)
      if (!t || i === 3) return // deposit in transit
      external.push(item(`E-${t.id}`, t.day, ref, `CASH DEPOSIT ${branchName(c.branch).toUpperCase()}`, i === 9 ? t.inflow - 1000 : t.inflow))
    })
    sets.push({ id: 'REC-SHOP', source: 'Shop Collections', title: 'Store takings vs bank cash deposits', accountId: 'CASH', from, to: end, internal, external })
  }
  return sets
}

export function generateReconRuns(end: string): ReconRun[] {
  const r = rng('recon-runs')
  const runs: ReconRun[] = []
  let seq = 0
  const sources: [ReconRun['source'], string][] = [['Bank Statement', 'Hela Commercial Bank •••• 4821'], ['Bank Statement', 'Lotus Savings Bank •••• 7730'], ['Bank Statement', 'Island Merchant Bank •••• 1290'], ['Payment Gateway', 'CeyPay IPG'], ['Payment Gateway', 'IslandPay Checkout'], ['COD Collections', 'All agents'], ['Shop Collections', 'All branches']]
  for (let i = 12; i >= 0; i--) {
    const mk = monthKey(addMonths(`${end.slice(0, 7)}-01`, -i))
    for (const [source, account] of sources) {
      seq++
      const current = i === 0
      const prev = i === 1 && account.includes('1290')
      runs.push({
        id: `RR-${String(3000 + seq)}`, source, account, period: fmonth(mk), matched: r.int(60, 420), unmatched: current ? r.int(3, 14) : prev ? 2 : 0,
        difference: current ? r2(r.int(1, 40) * 50) : 0, preparedBy: r.pick(FIN_USERS.slice(0, 2)).name,
        approvedBy: current || prev ? null : r.pick(FIN_USERS.slice(2)).name, status: current ? 'In Progress' : prev ? 'Pending Approval' : 'Approved',
        day: current ? end : addDays(addMonths(`${mk}-01`, 1), r.int(2, 6)),
      })
    }
  }
  return runs.reverse()
}

// ------------------------------------------------------------------ budgets
export function generateBudgets(end: string, actualByMonthAccount: (mk: string, account: string) => number): Budget[] {
  const fy = fyStart(end)
  const lastFy = addMonths(fy, -12)
  const months = eachMonth(fy, addDays(addMonths(fy, 12), -1))
  const prevMonths = eachMonth(lastFy, addDays(fy, -1))
  const r = rng('budget')
  let seq = 0
  const line = (department: string, account: string, kind: BudgetLine['kind'], growth: number, fallback: number): BudgetLine => {
    seq++
    return {
      id: `BL-${seq}`, department, account, kind,
      months: prevMonths.map((pm) => {
        const a = Math.abs(actualByMonthAccount(pm, account))
        return Math.round(((a || fallback) * growth * r.range(0.98, 1.03)) / 1000) * 1000
      }),
    }
  }
  const lines: BudgetLine[] = [
    line('Sales', '4010', 'Revenue', 1.12, 14000000),
    line('Sales', '4030', 'Revenue', 1.05, 120000),
    line('Procurement', '5010', 'Expense', 1.1, 10500000),
    ...EXPENSE_CATEGORIES.filter((c) => c.account.startsWith('6')).map((c) => line(c.department, c.account, 'Expense', c.name === 'Marketing and Advertising' ? 1.15 : 1.06, 50000)),
    line('Administration', '6150', 'Expense', 1.02, 260000),
    line('Finance', '6170', 'Expense', 0.9, 100000),
  ]
  const next: BudgetLine[] = lines.map((l) => ({ ...l, id: `${l.id}-N`, months: l.months.map((v) => Math.round((v * (l.kind === 'Revenue' ? 1.1 : 1.05)) / 1000) * 1000) }))
  return [
    { id: `BUD-${fyLabel(end).replace('/', '')}`, fy: fyLabel(end), name: `Annual operating budget FY ${fyLabel(end)}`, status: 'Approved', lines, updated: addDays(fy, -12), owner: FIN_USERS[3]!.name },
    { id: 'BUD-MKT-REV', fy: fyLabel(end), name: `Marketing uplift – Avurudu campaign (revision)`, status: 'Pending Approval', lines: [{ id: 'BL-MKT-1', department: 'Marketing', account: '6070', kind: 'Expense', months: months.map((m) => (m.endsWith('-03') || m.endsWith('-04') ? 120000 : 0)) }], updated: addDays(end, -2), owner: FIN_USERS[2]!.name },
    { id: `BUD-${fyLabel(addMonths(fy, 12)).replace('/', '')}`, fy: fyLabel(addMonths(fy, 12)), name: `Annual operating budget FY ${fyLabel(addMonths(fy, 12))} (draft)`, status: 'Draft', lines: next, updated: addDays(end, -5), owner: FIN_USERS[2]!.name },
  ]
}

// ------------------------------------------------------------------ approvals
export const APPROVAL_LIMITS: Record<FinRole, string> = {
  'Finance Officer': 'Refunds up to LKR 10,000',
  'Finance Manager': 'Up to LKR 2,000,000 (refunds up to LKR 250,000); journals, reconciliations, transfers up to LKR 5,000,000',
  'Finance Controller': 'No limit; budgets',
}
export interface ApprovalLimits { refundOfficer: number; managerLimit: number; transferManager: number }
export const DEFAULT_LIMITS: ApprovalLimits = { refundOfficer: 10000, managerLimit: 2000000, transferManager: 5000000 }
/** Lowest role allowed to approve, from the delegation-of-authority limits (Finance Settings → Approval workflow). */
export function requiredRole(kind: Approval['kind'], amount: number, limits: ApprovalLimits = DEFAULT_LIMITS): FinRole {
  if (kind === 'Budget') return 'Finance Controller'
  if (kind === 'Refund') return amount <= limits.refundOfficer ? 'Finance Officer' : amount <= Math.min(250000, limits.managerLimit) ? 'Finance Manager' : 'Finance Controller'
  if (kind === 'Journal Entry' || kind === 'Reconciliation') return 'Finance Manager'
  if (kind === 'Bank Transfer') return amount <= limits.transferManager ? 'Finance Manager' : 'Finance Controller'
  return amount <= limits.managerLimit ? 'Finance Manager' : 'Finance Controller'
}
const ROLE_RANK: Record<FinRole, number> = { 'Finance Officer': 1, 'Finance Manager': 2, 'Finance Controller': 3 }
export const canApprove = (role: FinRole, a: Pick<Approval, 'kind' | 'amount'>, limits: ApprovalLimits = DEFAULT_LIMITS) => ROLE_RANK[role] >= ROLE_RANK[requiredRole(a.kind, a.amount, limits)]

export function generateApprovals(end: string, data: { refunds: Refund[]; expenses: Expense[]; schedules: PaymentSchedule[]; journals: Journal[]; transfers: BankTransfer[]; budgets: Budget[]; runs: ReconRun[] }): Approval[] {
  const r = rng('approvals')
  const out: Approval[] = []
  let seq = 0
  const ts = (day: string) => toDate(day).getTime() + r.int(8, 17) * 3600000 + r.int(0, 59) * 60000
  const add = (kind: Approval['kind'], ref: string, title: string, amount: number, requestedBy: string, day: string, status: Approval['status'] = 'Pending', decidedBy?: string | null, note = '') => {
    seq++
    const a: Approval = { id: `APR-${String(5000 + seq)}`, kind, ref, title, amount, requestedBy, requestedAt: ts(day), requiredRole: requiredRole(kind, amount), status, history: [{ ts: ts(day), user: requestedBy, role: requestedBy === 'System' ? 'System' : 'Finance Officer', action: 'Submitted', note: '' }] }
    if (status !== 'Pending') {
      const who = FIN_USERS.find((u) => u.name === decidedBy) ?? FIN_USERS[2]!
      a.history.push({ ts: a.requestedAt + r.int(1, 30) * 3600000, user: who.name, role: who.role, action: status === 'Approved' ? 'Approved' : 'Rejected', note })
    }
    out.push(a)
  }
  const since = addDays(end, -21)
  for (const rf of data.refunds) {
    if (rf.requestDay < since) continue
    add('Refund', rf.id, `${rf.kind} – ${rf.customer} (${rf.orderId})`, rf.amount, 'System', rf.requestDay, rf.approval, rf.approvedBy, rf.rejectionReason ?? '')
  }
  for (const e of data.expenses) {
    if (e.system || e.day < since) continue
    const st = e.status === 'Pending' ? 'Pending' : e.status === 'Rejected' ? 'Rejected' : 'Approved'
    add('Expense', e.id, `${e.category} – ${e.vendor}`, e.total, e.submittedBy, e.day, st, e.approvedBy, e.rejectionReason ?? '')
  }
  for (const s of data.schedules) add('Supplier Payment', s.id, `Payment run – ${supplierById(s.supplierId)?.name ?? s.supplierId} (${s.note})`, s.amount, s.requestedBy, addDays(end, -1), s.status === 'Pending Approval' ? 'Pending' : 'Approved', FIN_USERS[2]!.name)
  for (const j of data.journals) if (j.status === 'Pending Approval') add('Journal Entry', j.id, j.memo, j.lines.reduce((s, l) => s + l.debit, 0), j.createdBy, j.day)
  for (const t of data.transfers) if (t.status === 'Pending Approval') add('Bank Transfer', t.id, `Transfer ${BANK_ACCOUNTS.find((b) => b.id === t.from)?.name} → ${BANK_ACCOUNTS.find((b) => b.id === t.to)?.name}`, t.amount, t.requestedBy, t.day)
  for (const b of data.budgets) if (b.status === 'Pending Approval') add('Budget', b.id, b.name, b.lines.reduce((s, l) => s + l.months.reduce((x, y) => x + y, 0), 0), b.owner, b.updated)
  for (const run of data.runs) if (run.status === 'Pending Approval') add('Reconciliation', run.id, `${run.source} – ${run.account} – ${run.period}`, run.difference, run.preparedBy, run.day)
  return out.sort((a, b) => b.requestedAt - a.requestedAt)
}

// ------------------------------------------------------------------ audit
export function generateAudit(end: string, approvals: Approval[]): AuditEntry[] {
  const r = rng('audit')
  const out: AuditEntry[] = []
  let seq = 0
  const ip = () => `10.20.${r.int(1, 40)}.${r.int(2, 250)}`
  const push = (e: Omit<AuditEntry, 'id' | 'ip'> & { ip?: string }) => {
    seq++
    out.push({ ...e, id: `AUD-${String(100000 + seq)}`, ip: e.ip ?? ip() })
  }
  for (const a of approvals) {
    for (const h of a.history) {
      if (h.action === 'Submitted') continue
      push({ ts: h.ts, user: h.user, role: h.role, action: `${h.action} ${a.kind.toLowerCase()}`, module: a.kind === 'Refund' ? 'Refunds' : a.kind === 'Expense' ? 'Expenses' : a.kind === 'Supplier Payment' ? 'Supplier Payments' : 'Approvals', ref: a.ref, prev: 'Pending', next: h.action === 'Approved' ? 'Approved' : 'Rejected', status: 'Success' })
    }
  }
  const templates: [string, string, () => [string, string, string]][] = [
    ['Signed in', 'Security', () => ['—', '—', 'Session started']],
    ['Exported report', 'Reports', () => [r.pick(['Daily Sales Report', 'VAT Summary', 'Trial Balance', 'COD Collection Report', 'Accounts Payable Aging']), '—', r.pick(['PDF', 'Excel', 'CSV'])]],
    ['Edited expense', 'Expenses', () => [`EXP-${r.int(10010, 10600)}`, `Amount LKR ${r.int(10, 90)},${r.int(100, 999)}.00`, `Amount LKR ${r.int(10, 90)},${r.int(100, 999)}.00`]],
    ['Changed payment date', 'Supplier Payments', () => [`PR-${r.int(901, 912)}`, 'Due in 3 days', 'Due in 7 days']],
    ['Matched transactions', 'Reconciliation', () => ['REC-BANK', 'Unmatched', 'Matched']],
    ['Posted journal entry', 'General Ledger', () => [`MJ-0${r.int(101, 105)}`, 'Pending Approval', 'Posted']],
    ['Updated customer credit limit', 'Accounts Receivable', () => [`CRP-${r.int(201, 210)}`, 'LKR 750,000.00', 'LKR 1,000,000.00']],
    ['Recorded cash closing', 'Bank & Cash', () => [`CC-${r.pick(['COL', 'NUG', 'KAN', 'NEG'])}`, 'Open', 'Closed']],
  ]
  for (let i = 0; i < 260; i++) {
    const day = addDays(end, -r.int(0, 45))
    const u = r.pick(FIN_USERS)
    const [action, module, f] = r.pick(templates)
    const [ref, prev, next] = f()
    const failed = action === 'Signed in' && r.chance(0.08)
    push({ ts: toDate(day).getTime() + r.int(7, 19) * 3600000 + r.int(0, 3599) * 1000, user: u.name, role: u.role, action: failed ? 'Failed sign-in (wrong password)' : action, module, ref, prev, next: failed ? '—' : next, status: failed ? 'Failed' : 'Success' })
  }
  for (let i = 0; i < 6; i++) {
    const day = addDays(end, -r.int(0, 30))
    push({ ts: toDate(day).getTime() + r.int(7, 19) * 3600000, user: r.pick(FIN_USERS.slice(0, 2)).name, role: 'Finance Officer', action: r.pick(['Approve refund above limit', 'Post journal without approval', 'Delete posted expense']), module: r.pick(['Refunds', 'General Ledger', 'Expenses']), ref: '—', prev: '—', next: 'Blocked by approval policy', status: 'Failed' })
  }
  return out.sort((a, b) => b.ts - a.ts)
}

export function generateTransfers(end: string, txns: BankTxn[]): BankTransfer[] {
  const out: BankTransfer[] = txns
    .filter((t) => t.type === 'Transfer Out')
    .slice(0, 40)
    .map((t) => {
      const pair = txns.find((x) => x.type === 'Transfer In' && x.reference === t.reference)
      return { id: t.reference, from: t.accountId, to: pair?.accountId ?? 'BA-02', amount: t.outflow, day: t.day, reference: t.reference, note: t.description.split(' – ')[1] ?? '', status: 'Completed', requestedBy: 'Treasury rule' }
    })
  out.unshift(
    { id: 'TRF-REQ-02', from: 'BA-02', to: 'BA-03', amount: 6500000, day: end, reference: 'TRF-REQ-02', note: 'Fund December supplier payment run', status: 'Pending Approval', requestedBy: FIN_USERS[1]!.name },
    { id: 'TRF-REQ-01', from: 'BA-01', to: 'BA-02', amount: 3000000, day: end, reference: 'TRF-REQ-01', note: 'Move surplus to reserve', status: 'Pending Approval', requestedBy: FIN_USERS[0]!.name },
  )
  return out
}

