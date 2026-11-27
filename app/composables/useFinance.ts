import type { Approval, AuditEntry, BankTxn, Budget, Expense, FinRole, Journal, JournalLine, TaxCategory } from '~/types/finance'
import { buildDataset, type FinanceDataset } from '~/data/finance'
import { fromSnapshot } from '~/data/finance/adapter'
import { command, financeDataMode, getSnapshot, type FinanceDataMode } from '~/services/finance/financeApi'
import { applyRefundToOrder } from '~/data/finance/sales'
import { setInvoiceStatus } from '~/data/finance/purchasing'
import { accountName, BANK_ACCOUNTS, DEFAULT_TAX_CATEGORIES, EXPENSE_CATEGORIES, expenseAccount, supplierById } from '~/data/finance/master'
import { canApprove, requiredRole } from '~/data/finance/governance'
import { APPROVAL_SECTION, type FinPermission } from '~/data/finance/access'
import { countsInLedger, indexLedger, type LedgerIndex } from '~/lib/finance/calc'
import { today } from '~/lib/finance/dates'
import { money, r2 } from '~/lib/finance/format'

/**
 * The finance portal's store.
 *  - Live mode (default with the HelaMart API): the dataset is GET /admin/finance/snapshot; every action applies
 *    its change locally at once, sends the command to the API, then reloads the snapshot (the server is the truth).
 *  - Sample mode: the dataset is generated in the browser and actions only change this tab's copy.
 * Actions bump `version`, which every derived figure depends on.
 */

const dataset = shallowRef<FinanceDataset | null>(null)
const version = ref(0)
const readAlerts = ref<string[]>([])
let liveSeq = 0
const mode = ref<FinanceDataMode>('sample')
const loadError = ref('')
const syncing = ref(0)
let loading: Promise<void> | null = null
/** >0 while an action runs others internally (e.g. a payment run paying its invoices): only the outer command is sent. */
let quiet = 0

export interface FinanceSettings {
  company: { name: string; regNo: string; vatNo: string; address: string; email: string }
  fiscal: { startMonth: number; periods: 'Monthly' | 'Quarterly'; lockedThrough: string }
  currency: { code: string; symbol: string; decimals: number; format: 'LKR 1,234.56' | 'Rs. 1,234.56' }
  taxes: TaxCategory[]
  pricesIncludeTax: boolean
  payments: { id: string; label: string; enabled: boolean; feePct: number; fixed: number; settlementDays: number }[]
  approvals: { refundOfficer: number; managerLimit: number; transferManager: number; dualControl: boolean }
  notifications: Record<string, boolean>
  reports: { defaultFormat: 'PDF' | 'Excel' | 'CSV'; showCents: boolean; logo: boolean; footer: string }
  expenseCategories: { name: string; account: string; department: string; active: boolean; budgetOwner: string }[]
}
const SETTINGS_KEY = 'helamart:finance-settings'
const defaultSettings = (): FinanceSettings => ({
  company: { name: 'HelaMart (Pvt) Ltd', regNo: 'PV 00123456', vatNo: '123456789-7000', address: 'No. 42, Galle Road, Colombo 03, Sri Lanka', email: 'finance@helamart.example' },
  fiscal: { startMonth: 4, periods: 'Monthly', lockedThrough: '' },
  currency: { code: 'LKR', symbol: 'Rs.', decimals: 2, format: 'LKR 1,234.56' },
  taxes: DEFAULT_TAX_CATEGORIES.map((t) => ({ ...t })),
  pricesIncludeTax: false,
  payments: [
    { id: 'cod', label: 'Cash on Delivery', enabled: true, feePct: 0, fixed: 0, settlementDays: 1 },
    { id: 'ceypay', label: 'Online card – CeyPay IPG', enabled: true, feePct: 2.75, fixed: 0, settlementDays: 2 },
    { id: 'islandpay', label: 'Online card – IslandPay Checkout', enabled: true, feePct: 2.5, fixed: 15, settlementDays: 2 },
    { id: 'pos', label: 'Card at shop – HCB POS', enabled: true, feePct: 1.8, fixed: 0, settlementDays: 1 },
    { id: 'shopcash', label: 'Cash at shop', enabled: true, feePct: 0, fixed: 0, settlementDays: 1 },
    { id: 'credit', label: 'Corporate credit account', enabled: true, feePct: 0, fixed: 0, settlementDays: 30 },
  ],
  approvals: { refundOfficer: 10000, managerLimit: 2000000, transferManager: 5000000, dualControl: true },
  notifications: { refunds: true, overdue: true, reconciliation: true, chargebacks: true, cod: true, lowBalance: true, digest: false },
  reports: { defaultFormat: 'PDF', showCents: true, logo: true, footer: 'Prepared from HelaMart Finance (prototype data). Not audited.' },
  expenseCategories: EXPENSE_CATEGORIES.map((c) => ({ name: c.name, account: c.account, department: c.department, active: true, budgetOwner: c.department + ' head' })),
})
const settings = ref<FinanceSettings>(defaultSettings())

export function useFinance() {
  const ready = computed(() => !!dataset.value)
  // A getter, not a computed: the dataset object never changes identity, so every read must
  // track `version` itself for views to refresh after an action.
  const ds = {
    get value(): FinanceDataset {
      void version.value
      return dataset.value!
    },
  }
  // The signed-in back-office account and the finance role it was given (Super Admin: Controller).
  const access = useFinanceAccess()
  const role = computed<FinRole>(() => access.role.value)
  const user = computed(() => {
    const s = access.staff.value
    const name = s?.name ?? 'Unknown user'
    return { name: access.isSuperAdmin.value ? `${name} (Super Admin)` : name, email: s?.email ?? '', role: role.value, initials: name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?' }
  })

  const auth = useAdminAuth()
  /** Loads the dataset (once; `force` reloads the live snapshot). Errors are kept in `loadError`. */
  function load(force = false): Promise<void> {
    if (dataset.value && !force) return Promise.resolve()
    if (loading) return loading
    loading = (async () => {
      mode.value = financeDataMode()
      loadError.value = ''
      if (mode.value === 'sample') {
        if (!dataset.value) dataset.value = markRaw(buildDataset())
        try {
          const saved = localStorage.getItem(SETTINGS_KEY)
          if (saved) settings.value = { ...defaultSettings(), ...JSON.parse(saved) }
        } catch {
          /* private mode */
        }
        return
      }
      try {
        const end = today()
        const snap = await auth.call((t) => getSnapshot(t, `${Number(end.slice(0, 4)) - 1}-01-01`, end))
        dataset.value = markRaw(fromSnapshot(snap))
        settings.value = { ...defaultSettings(), ...((snap.settings ?? {}) as Partial<FinanceSettings>) }
        version.value++
      } catch (e) {
        const status = (e as { status?: number }).status
        loadError.value =
          status === 404 ? 'The HelaMart API doesn’t have the finance features yet (GET /api/admin/finance/snapshot was not found).'
          : status === 403 ? 'The API refused: your account has no finance access on the server.'
          : status === 0 ? 'The HelaMart API can’t be reached. Is it running?'
          : e instanceof Error ? e.message : String(e)
      }
    })().finally(() => (loading = null))
    return loading
  }
  /** Reload the live figures from the API. */
  const refresh = () => load(true)
  /** Live mode: send a command, then reload the server's figures (on error: say so and reload). */
  function remote(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) {
    if (mode.value !== 'api' || quiet) return
    syncing.value++
    void auth
      .call((t) => command(t, method, path, body))
      .then(() => load(true))
      .catch((e: unknown) => {
        useToasts().show(e instanceof Error ? e.message : 'The server refused this change.', 'error', 6000)
        return load(true)
      })
      .finally(() => syncing.value--)
  }
  const enc = encodeURIComponent
  const touch = () => version.value++

  /** Journals as posted to the general ledger (accounting pages). */
  const ledger = computed<LedgerIndex>(() => indexLedger(ds.value.journals.filter(countsInLedger)))
  /** Daily postings plus manual and live journals (dashboard and date-range figures). */
  const daily = computed<LedgerIndex>(() => (ds.value.postings.length ? indexLedger([...ds.value.postings, ...ds.value.journals.filter((j) => j.createdBy !== 'Auto-posting' && countsInLedger(j))]) : indexLedger(ds.value.journals.filter(countsInLedger))))

  function audit(action: string, module: string, ref: string, prev: string, next: string, status: AuditEntry['status'] = 'Success') {
    const d = dataset.value!
    d.audit.unshift({ id: `AUD-L${String(++liveSeq).padStart(5, '0')}`, ts: Date.now(), user: user.value.name, role: role.value, action, module, ref, prev, next, ip: '10.20.4.17', status })
  }
  function liveJournal(memo: string, kind: string, lines: JournalLine[], status: Journal['status'] = 'Posted'): Journal {
    const d = dataset.value!
    const n = d.journals.filter((j) => j.id.startsWith('JE-L')).length + 1
    const j: Journal = { id: `JE-L${String(n).padStart(4, '0')}`, number: `JE-L${String(n).padStart(4, '0')}`, day: today(), memo, source: 'System', kind, status, lines: lines.map((l) => ({ ...l, debit: r2(l.debit), credit: r2(l.credit) })), createdBy: user.value.name, approvedBy: status === 'Posted' ? user.value.name : null, reversalOf: null }
    d.journals.unshift(j)
    return j
  }
  function bankMove(accountId: string, type: BankTxn['type'], amount: number, description: string, reference: string, counterparty: string) {
    const d = dataset.value!
    const last = d.bankTxns.find((t) => t.accountId === accountId)
    const opening = BANK_ACCOUNTS.find((b) => b.id === accountId)!.opening
    const balance = r2((last?.balance ?? opening) + amount)
    d.bankTxns.unshift({ id: `BT-L${String(++liveSeq).padStart(5, '0')}`, accountId, day: today(), type, description, reference, inflow: amount > 0 ? r2(amount) : 0, outflow: amount < 0 ? r2(-amount) : 0, balance, counterparty, reconciled: false })
  }
  const gl = (accountId: string) => BANK_ACCOUNTS.find((b) => b.id === accountId)!.glCode
  const dr = (account: string, v: number): JournalLine => ({ account, debit: v, credit: 0 })
  const cr = (account: string, v: number): JournalLine => ({ account, debit: 0, credit: v })

  // ---------------------------------------------------------------- approvals
  function findApproval(kind: Approval['kind'], ref: string) {
    return ds.value.approvals.find((a) => a.kind === kind && a.ref === ref && a.status === 'Pending')
  }
  function closeApproval(kind: Approval['kind'], ref: string, ok: boolean, note: string) {
    const a = findApproval(kind, ref)
    if (!a) return
    a.status = ok ? 'Approved' : 'Rejected'
    a.history.push({ ts: Date.now(), user: user.value.name, role: role.value, action: ok ? 'Approved' : 'Rejected', note })
  }
  function openApproval(kind: Approval['kind'], ref: string, title: string, amount: number) {
    ds.value.approvals.unshift({ id: `APR-L${String(++liveSeq).padStart(4, '0')}`, kind, ref, title, amount, requestedBy: user.value.name, requestedAt: Date.now(), requiredRole: requiredRole(kind, amount, settings.value.approvals), status: 'Pending', history: [{ ts: Date.now(), user: user.value.name, role: role.value, action: 'Submitted', note: '' }] })
  }
  /** Whether the current role may decide this approval (simulated delegation of authority). */
  function mayApprove(kind: Approval['kind'], ref: string, amount: number) {
    return access.can(APPROVAL_SECTION[kind]) && canApprove(role.value, { kind, amount: findApproval(kind, ref)?.amount ?? amount }, settings.value.approvals)
  }
  /** Every action re-checks the permission (buttons are hidden too, but the store is the last line). */
  function need(perm: FinPermission) {
    if (access.can(perm)) return true
    audit('Action blocked — missing permission', 'Security', perm, '—', 'Blocked', 'Failed')
    useToasts().show("You don't have permission to do that.", 'error', 4200)
    touch()
    return false
  }
  function guard(kind: Approval['kind'], ref: string, amount: number) {
    if (mayApprove(kind, ref, amount)) return true
    audit(`Attempted to approve ${kind.toLowerCase()} above authority`, 'Approvals', ref, 'Pending', 'Blocked', 'Failed')
    touch()
    return false
  }

  // ---------------------------------------------------------------- refunds
  function decideRefund(id: string, ok: boolean, reason = '') {
    const d = ds.value
    const rf = d.refunds.find((x) => x.id === id)
    if (!rf || rf.approval !== 'Pending') return false
    if (!guard('Refund', id, rf.amount)) return false
    rf.approval = ok ? 'Approved' : 'Rejected'
    rf.approvedBy = user.value.name
    if (ok) {
      rf.status = 'Processing'
      const order = d.orders.find((o) => o.id === rf.orderId)
      const pay = d.payments.find((p) => p.id === rf.paymentId)
      if (order && pay) applyRefundToOrder(order, pay, rf)
      const lines = [dr('4020', rf.net), dr('2210', rf.tax), cr('2040', rf.amount)]
      if (rf.cogs) lines.push(dr('1210', rf.cogs), cr('5010', rf.cogs))
      liveJournal(`Sales return approved – ${rf.id} (${rf.orderId})`, 'RETURNS', lines)
    } else {
      rf.status = 'Cancelled'
      rf.rejectionReason = reason
    }
    closeApproval('Refund', id, ok, reason)
    audit(ok ? 'Approved refund' : 'Rejected refund', 'Refunds', id, 'Pending', ok ? `Approved · ${money(rf.amount)}` : `Rejected · ${reason}`)
    remote('POST', `/refunds/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function completeRefund(id: string) {
    if (!need('fin.refunds.manage')) return undefined
    const d = ds.value
    const rf = d.refunds.find((x) => x.id === id)
    if (!rf || rf.status !== 'Processing') return
    rf.status = 'Completed'
    rf.processedDay = today()
    const cash = rf.method === 'Cash on Delivery' || rf.method === 'Cash at Shop'
    if (cash) liveJournal(`Cash refund paid – ${rf.id}`, 'REFUND-PAY', [dr('2040', rf.amount), cr('1020', rf.amount)])
    else {
      bankMove('BA-01', 'Refund Deduction', -rf.amount, `Card refund ${rf.id} – ${rf.orderId}`, rf.id, rf.customer)
      liveJournal(`Card refund deducted – ${rf.id}`, 'REFUND-PAY', [dr('2040', rf.amount), cr('1010', rf.amount)])
    }
    audit('Completed refund', 'Refunds', id, 'Processing', 'Completed')
    remote('POST', `/refunds/${enc(id)}/complete`)
    touch()
  }

  // ---------------------------------------------------------------- expenses
  function addExpense(e: Omit<Expense, 'id' | 'status' | 'paidDay' | 'submittedBy' | 'approvedBy' | 'rejectionReason' | 'system'>) {
    if (!need('fin.expenses.manage')) return undefined
    const d = ds.value
    const id = `EXP-${String(20000 + d.expenses.filter((x) => x.id.startsWith('EXP-2')).length + 1)}`
    const exp: Expense = { ...e, id, status: 'Pending', paidDay: null, submittedBy: user.value.name, approvedBy: null, rejectionReason: null, system: false }
    d.expenses.unshift(exp)
    openApproval('Expense', id, `${exp.category} – ${exp.vendor}`, exp.total)
    audit('Submitted expense', 'Expenses', id, '—', money(exp.total))
    remote('POST', '/expenses', { day: e.day, category: e.category, vendor: e.vendor, description: e.description, department: e.department, branch: e.branch, amount: e.amount, tax: e.tax, method: e.method, recurring: e.recurring, attachments: e.attachments })
    touch()
    return exp
  }
  function decideExpense(id: string, ok: boolean, reason = '') {
    const exp = ds.value.expenses.find((x) => x.id === id)
    if (!exp || exp.status !== 'Pending') return false
    if (!guard('Expense', id, exp.total)) return false
    exp.status = ok ? 'Approved' : 'Rejected'
    exp.approvedBy = user.value.name
    if (ok) liveJournal(`Expense accrued – ${exp.id} ${exp.vendor}`, 'EXPENSES', [dr(expenseAccount(exp.category), exp.amount), ...(exp.tax ? [dr('1150', exp.tax)] : []), cr('2030', exp.total)])
    else exp.rejectionReason = reason
    closeApproval('Expense', id, ok, reason)
    audit(ok ? 'Approved expense' : 'Rejected expense', 'Expenses', id, 'Pending', ok ? 'Approved' : `Rejected · ${reason}`)
    remote('POST', `/expenses/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function payExpense(id: string) {
    if (!need('fin.expenses.manage')) return undefined
    const exp = ds.value.expenses.find((x) => x.id === id)
    if (!exp || exp.status !== 'Approved') return
    exp.status = 'Paid'
    exp.paidDay = today()
    const acc = exp.method === 'Petty Cash' ? 'PETTY' : 'BA-01'
    bankMove(acc, exp.category === 'Employee Salaries' ? 'Salary' : 'Expense Payment', -exp.total, `${exp.vendor} – ${exp.description}`, exp.id, exp.vendor)
    liveJournal(`Expense paid – ${exp.id}`, 'EXP-PAY', [dr('2030', exp.total), cr(gl(acc), exp.total)])
    audit('Paid expense', 'Expenses', id, 'Approved', 'Paid')
    remote('POST', `/expenses/${enc(id)}/pay`)
    touch()
  }

  // ---------------------------------------------------------------- suppliers
  function decideSchedule(id: string, ok: boolean, reason = '') {
    const s = ds.value.schedules.find((x) => x.id === id)
    if (!s || s.status !== 'Pending Approval') return false
    if (!guard('Supplier Payment', id, s.amount)) return false
    s.status = ok ? 'Approved' : 'Rejected'
    closeApproval('Supplier Payment', id, ok, reason)
    audit(ok ? 'Approved supplier payment run' : 'Rejected supplier payment run', 'Supplier Payments', id, 'Pending Approval', ok ? 'Approved' : `Rejected · ${reason}`)
    remote('POST', `/payment-runs/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function payInvoice(invoiceId: string, amount: number, method: 'Bank Transfer' | 'Cheque', reference: string) {
    if (!need('fin.ap.manage')) return undefined
    const d = ds.value
    const inv = d.invoices.find((i) => i.id === invoiceId)
    if (!inv || amount <= 0) return
    const sup = supplierById(inv.supplierId)!
    inv.payments.push({ id: `SP-L${String(++liveSeq).padStart(4, '0')}`, day: today(), amount: r2(amount), reference, method })
    inv.paid = r2(inv.paid + amount)
    setInvoiceStatus(inv, today())
    bankMove('BA-03', 'Supplier Payment', -amount, `${sup.name} – ${inv.number}`, reference, sup.name)
    liveJournal(`Supplier payment – ${sup.name} ${inv.number}`, 'SUP-PAY', [dr('2010', amount), cr('1012', amount)])
    audit('Paid supplier invoice', 'Supplier Payments', inv.number, money(inv.amount - inv.credited - inv.paid + amount), money(inv.amount - inv.credited - inv.paid))
    remote('POST', `/purchase-invoices/${enc(invoiceId)}/payments`, { amount: r2(amount), method, reference })
    touch()
  }
  function executeSchedule(id: string) {
    if (!need('fin.ap.manage')) return undefined
    const d = ds.value
    const s = d.schedules.find((x) => x.id === id)
    if (!s || s.status !== 'Approved') return
    quiet++
    try {
      for (const invId of s.invoiceIds) {
        const inv = d.invoices.find((i) => i.id === invId)
        if (!inv) continue
        const out = r2(inv.amount - inv.credited - inv.paid)
        if (out > 0) payInvoice(invId, out, 'Bank Transfer', `IMB-TRF-${Math.floor(100000 + Math.random() * 899999)}`)
      }
    } finally {
      quiet--
    }
    s.status = 'Paid'
    remote('POST', `/payment-runs/${enc(id)}/release`)
    touch()
  }
  function approveInvoice(id: string) {
    if (!need('fin.ap.manage')) return undefined
    const inv = ds.value.invoices.find((i) => i.id === id)
    if (!inv || inv.approval !== 'Pending') return
    inv.approval = 'Approved'
    audit('Approved supplier invoice (3-way match)', 'Accounts Payable', inv.number, 'Pending', 'Approved')
    remote('POST', `/purchase-invoices/${enc(id)}/approve`)
    touch()
  }

  // ---------------------------------------------------------------- journals
  function saveJournal(j: { day: string; memo: string; lines: JournalLine[] }, submit: boolean) {
    if (!need('fin.ledger.manage')) return undefined
    const d = ds.value
    const n = d.journals.filter((x) => x.source === 'Manual').length + 101
    const entry: Journal = { id: `MJ-0${n}`, number: `MJ-0${n}`, day: j.day, memo: j.memo, source: 'Manual', kind: 'MANUAL', status: submit ? 'Pending Approval' : 'Draft', lines: j.lines.map((l) => ({ ...l, debit: r2(l.debit), credit: r2(l.credit) })), createdBy: user.value.name, approvedBy: null, reversalOf: null }
    d.journals.unshift(entry)
    if (submit) openApproval('Journal Entry', entry.id, entry.memo, entry.lines.reduce((s, l) => s + l.debit, 0))
    audit(submit ? 'Submitted journal for approval' : 'Saved draft journal', 'General Ledger', entry.id, '—', entry.status)
    remote('POST', '/journals', { day: j.day, memo: j.memo, lines: entry.lines, submit })
    touch()
    return entry
  }
  function submitJournal(id: string) {
    if (!need('fin.ledger.manage')) return undefined
    const j = ds.value.journals.find((x) => x.id === id)
    if (!j || j.status !== 'Draft') return
    j.status = 'Pending Approval'
    openApproval('Journal Entry', j.id, j.memo, j.lines.reduce((s, l) => s + l.debit, 0))
    audit('Submitted journal for approval', 'General Ledger', id, 'Draft', 'Pending Approval')
    remote('POST', `/journals/${enc(id)}/submit`)
    touch()
  }
  function decideJournal(id: string, ok: boolean, reason = '') {
    const j = ds.value.journals.find((x) => x.id === id)
    if (!j || j.status !== 'Pending Approval') return false
    const amount = j.lines.reduce((s, l) => s + l.debit, 0)
    if (!guard('Journal Entry', id, amount)) return false
    if (ok && j.createdBy === user.value.name && settings.value.approvals.dualControl) {
      audit('Attempted to approve own journal', 'General Ledger', id, 'Pending Approval', 'Blocked (dual control)', 'Failed')
      touch()
      return false
    }
    j.status = ok ? 'Posted' : 'Rejected'
    j.approvedBy = user.value.name
    closeApproval('Journal Entry', id, ok, reason)
    audit(ok ? 'Posted journal entry' : 'Rejected journal entry', 'General Ledger', id, 'Pending Approval', ok ? 'Posted' : `Rejected · ${reason}`)
    remote('POST', `/journals/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function reverseJournal(id: string) {
    if (!need('fin.ledger.manage')) return undefined
    const d = ds.value
    const j = d.journals.find((x) => x.id === id)
    if (!j || j.status !== 'Posted') return
    j.status = 'Reversed'
    quiet++
    const rev = (() => {
      try {
        return saveJournal({ day: today(), memo: `Reversal of ${j.number} – ${j.memo}`, lines: j.lines.map((l) => ({ account: l.account, debit: l.credit, credit: l.debit, memo: l.memo })) }, false)
      } finally {
        quiet--
      }
    })()
    if (!rev) return
    rev.status = 'Posted'
    rev.approvedBy = user.value.name
    rev.reversalOf = j.id
    audit('Reversed journal entry', 'General Ledger', id, 'Posted', `Reversed by ${rev.number}`)
    remote('POST', `/journals/${enc(id)}/reverse`)
    touch()
  }
  function deleteDraft(id: string) {
    if (!need('fin.ledger.manage')) return undefined
    const d = ds.value
    const i = d.journals.findIndex((x) => x.id === id && x.status === 'Draft')
    if (i < 0) return
    d.journals.splice(i, 1)
    audit('Deleted draft journal', 'General Ledger', id, 'Draft', '—')
    remote('DELETE', `/journals/${enc(id)}`)
    touch()
  }

  // ---------------------------------------------------------------- bank & cash
  function requestTransfer(from: string, to: string, amount: number, note: string) {
    if (!need('fin.bank.transfer')) return undefined
    const d = ds.value
    const id = `TRF-REQ-${String(d.transfers.filter((t) => t.id.startsWith('TRF-REQ')).length + 1).padStart(2, '0')}`
    d.transfers.unshift({ id, from, to, amount: r2(amount), day: today(), reference: id, note, status: 'Pending Approval', requestedBy: user.value.name })
    openApproval('Bank Transfer', id, `Transfer ${BANK_ACCOUNTS.find((b) => b.id === from)!.name} → ${BANK_ACCOUNTS.find((b) => b.id === to)!.name}`, amount)
    audit('Requested bank transfer', 'Bank & Cash', id, '—', money(amount))
    remote('POST', '/bank/transfers', { from, to, amount: r2(amount), note })
    touch()
    return id
  }
  function decideTransfer(id: string, ok: boolean, reason = '') {
    const t = ds.value.transfers.find((x) => x.id === id)
    if (!t || t.status !== 'Pending Approval') return false
    if (!guard('Bank Transfer', id, t.amount)) return false
    t.status = ok ? 'Completed' : 'Rejected'
    if (ok) {
      const from = BANK_ACCOUNTS.find((b) => b.id === t.from)!
      const to = BANK_ACCOUNTS.find((b) => b.id === t.to)!
      bankMove(t.from, 'Transfer Out', -t.amount, `Transfer to ${to.name} – ${t.note}`, t.reference, to.bank)
      bankMove(t.to, 'Transfer In', t.amount, `Transfer from ${from.name} – ${t.note}`, t.reference, from.bank)
      liveJournal(`Inter-account transfer ${t.reference}`, 'TRANSFER', [dr(to.glCode, t.amount), cr(from.glCode, t.amount)])
    }
    closeApproval('Bank Transfer', id, ok, reason)
    audit(ok ? 'Approved bank transfer' : 'Rejected bank transfer', 'Bank & Cash', id, 'Pending Approval', ok ? 'Completed' : `Rejected · ${reason}`)
    remote('POST', `/bank/transfers/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function recordBankEntry(accountId: string, kind: 'Deposit' | 'Withdrawal', amount: number, counterAccount: string, description: string, reference: string) {
    if (!need('fin.bank.manage')) return undefined
    const signed = kind === 'Deposit' ? amount : -amount
    bankMove(accountId, kind, signed, description, reference, accountName(counterAccount))
    const g = gl(accountId)
    liveJournal(`${kind} – ${description}`, 'BANK', kind === 'Deposit' ? [dr(g, amount), cr(counterAccount, amount)] : [dr(counterAccount, amount), cr(g, amount)])
    audit(`Recorded ${kind.toLowerCase()}`, 'Bank & Cash', reference, '—', money(amount))
    remote('POST', '/bank/entries', { accountId, kind, amount: r2(amount), counterAccount, description, reference })
    touch()
  }

  // ---------------------------------------------------------------- budgets & reconciliation
  function saveBudget(b: Budget, submit: boolean) {
    if (!need('fin.budget.manage')) return undefined
    const d = ds.value
    const i = d.budgets.findIndex((x) => x.id === b.id)
    b.updated = today()
    if (submit) b.status = 'Pending Approval'
    if (i >= 0) d.budgets[i] = b
    else d.budgets.unshift(b)
    if (submit) openApproval('Budget', b.id, b.name, b.lines.reduce((s, l) => s + l.months.reduce((x, y) => x + y, 0), 0))
    audit(submit ? 'Submitted budget for approval' : 'Saved budget', 'Budget & Forecasting', b.id, '—', b.status)
    remote('PUT', `/budgets/${enc(b.id)}`, { budget: b, submit })
    touch()
  }
  function decideBudget(id: string, ok: boolean, reason = '') {
    const b = ds.value.budgets.find((x) => x.id === id)
    if (!b || b.status !== 'Pending Approval') return false
    if (!guard('Budget', id, 0)) return false
    b.status = ok ? 'Approved' : 'Rejected'
    closeApproval('Budget', id, ok, reason)
    audit(ok ? 'Approved budget' : 'Rejected budget', 'Budget & Forecasting', id, 'Pending Approval', b.status)
    remote('POST', `/budgets/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function decideReconRun(id: string, ok: boolean, reason = '') {
    const run = ds.value.reconRuns.find((x) => x.id === id)
    if (!run || run.status !== 'Pending Approval') return false
    if (!guard('Reconciliation', id, run.difference)) return false
    run.status = ok ? 'Approved' : 'Rejected'
    run.approvedBy = ok ? user.value.name : null
    closeApproval('Reconciliation', id, ok, reason)
    audit(ok ? 'Approved reconciliation' : 'Rejected reconciliation', 'Reconciliation', id, 'Pending Approval', run.status)
    remote('POST', `/recon-runs/${enc(id)}/decision`, { approve: ok, reason })
    touch()
    return true
  }
  function submitReconRun(setId: string, matched: number, unmatched: number, difference: number) {
    if (!need('fin.recon.manage')) return undefined
    const d = ds.value
    const set = d.recon.find((s) => s.id === setId)!
    const id = `RR-L${String(++liveSeq).padStart(3, '0')}`
    d.reconRuns.unshift({ id, source: set.source, account: set.title, period: `${set.from} – ${set.to}`, matched, unmatched, difference: r2(difference), preparedBy: user.value.name, approvedBy: null, status: 'Pending Approval', day: today() })
    openApproval('Reconciliation', id, `${set.source} – ${set.title}`, difference)
    audit('Submitted reconciliation for approval', 'Reconciliation', id, 'In Progress', 'Pending Approval')
    remote('POST', '/recon-runs', { setId, matched, unmatched, difference: r2(difference) })
    touch()
    return id
  }

  // ---------------------------------------------------------------- COD, registers, receivables, misc
  function receiveHandover(id: string, handed: number) {
    if (!need('fin.payments.manage')) return undefined
    const h = ds.value.handovers.find((x) => x.id === id)
    if (!h || h.status !== 'Pending') return
    h.handed = r2(handed)
    h.variance = r2(handed - h.expected)
    h.status = Math.abs(h.variance) < 0.01 ? 'Settled' : 'Variance'
    h.day = today()
    h.receivedBy = user.value.name
    for (const p of ds.value.payments) if (p.agentId === h.agentId && p.codStatus === 'Collected' && !p.handoverId) p.handoverId = h.id
    liveJournal(`COD handover ${h.id}`, 'COD-HANDOVER', [dr('1020', h.handed), ...(h.variance < 0 ? [dr('6190', -h.variance)] : []), cr('1021', h.expected), ...(h.variance > 0 ? [cr('6190', h.variance)] : [])])
    audit('Received COD handover', 'Payments', id, money(h.expected), money(h.handed))
    remote('POST', `/cod-handovers/${enc(id)}/receive`, { handed: r2(handed) })
    touch()
  }
  function closeRegister(id: string, counted: number) {
    if (!need('fin.bank.manage')) return undefined
    const c = ds.value.closings.find((x) => x.id === id)
    if (!c || c.status !== 'Open') return
    c.counted = r2(counted)
    c.variance = r2(counted - c.expected)
    c.deposited = r2(counted - c.float)
    c.status = Math.abs(c.variance) < 0.01 ? 'Closed' : 'Variance'
    c.closedBy = user.value.name
    if (c.variance) liveJournal(`Register over/short – ${c.id}`, 'CASH-VARIANCE', c.variance < 0 ? [dr('6190', -c.variance), cr('1020', -c.variance)] : [dr('1020', c.variance), cr('6190', c.variance)])
    audit('Closed cash register', 'Bank & Cash', id, money(c.expected), money(c.counted))
    remote('POST', `/cash-closings/${enc(id)}/close`, { counted: r2(counted) })
    touch()
  }
  function receiveInvoice(paymentId: string, amount: number) {
    if (!need('fin.ar.manage')) return undefined
    const p = ds.value.payments.find((x) => x.id === paymentId)
    const o = p && ds.value.orders.find((x) => x.id === p.orderId)
    if (!p || !o || amount <= 0) return
    p.collected = r2(p.collected + amount)
    p.collectedDay = today()
    p.status = p.collected >= p.gross - 0.01 ? 'Paid' : 'Partially Paid'
    o.paymentStatus = p.status
    bankMove('BA-01', 'Customer Receipt', amount, `Receipt – ${p.customer}`, p.reference, p.customer)
    liveJournal(`Customer receipt – ${p.customer} ${p.reference}`, 'AR-RECEIPTS', [dr('1010', amount), cr('1110', amount)])
    audit('Recorded customer receipt', 'Accounts Receivable', p.reference, '—', money(amount))
    remote('POST', `/receivables/${enc(paymentId)}/receipts`, { amount: r2(amount) })
    touch()
  }
  function arAdjustment(paymentId: string, amount: number, reason: string) {
    if (!need('fin.ar.manage')) return undefined
    const p = ds.value.payments.find((x) => x.id === paymentId)
    if (!p || amount <= 0) return
    p.collected = r2(p.collected + amount)
    p.status = p.collected >= p.gross - 0.01 ? 'Paid' : 'Partially Paid'
    const o = ds.value.orders.find((x) => x.id === p.orderId)
    if (o) o.paymentStatus = p.status
    liveJournal(`Receivable adjustment – ${p.reference}: ${reason}`, 'ADJ', [dr('6140', amount), cr('1110', amount)])
    audit('Posted receivable adjustment', 'Accounts Receivable', p.reference, '—', `${money(amount)} · ${reason}`)
    remote('POST', `/receivables/${enc(paymentId)}/adjustments`, { amount: r2(amount), reason })
    touch()
  }
  function createSchedule(supplierId: string, invoiceIds: string[], day: string, note: string) {
    if (!need('fin.ap.manage')) return undefined
    const d = ds.value
    const amount = r2(invoiceIds.reduce((s, id) => {
      const i = d.invoices.find((x) => x.id === id)
      return s + (i ? i.amount - i.credited - i.paid : 0)
    }, 0))
    const id = `PR-L${String(++liveSeq).padStart(3, '0')}`
    d.schedules.unshift({ id, supplierId, invoiceIds, day, amount, status: 'Pending Approval', requestedBy: user.value.name, note: note || `${invoiceIds.length} invoice(s)` })
    openApproval('Supplier Payment', id, `Payment run – ${supplierById(supplierId)?.name ?? supplierId}`, amount)
    audit('Scheduled supplier payment', 'Supplier Payments', id, '—', `${money(amount)} on ${day}`)
    remote('POST', '/payment-runs', { supplierId, invoiceIds, day, note })
    touch()
    return id
  }
  function taxAdjustment(amount: number, direction: 'increase' | 'decrease', reason: string) {
    if (!need('fin.tax.manage')) return undefined
    liveJournal(`VAT adjustment – ${reason}`, 'VAT', direction === 'increase' ? [dr('6140', amount), cr('2220', amount)] : [dr('2220', amount), cr('6140', amount)])
    audit('Posted VAT adjustment', 'Tax Management', '2220', '—', `${direction} ${money(amount)} · ${reason}`)
    remote('POST', '/tax/adjustments', { amount: r2(amount), direction, reason })
    touch()
  }
  function respondChargeback(id: string, accept: boolean) {
    if (!need('fin.refunds.manage')) return undefined
    const c = ds.value.chargebacks.find((x) => x.id === id)
    if (!c) return
    c.status = accept ? 'Lost' : 'Evidence Submitted'
    audit(accept ? 'Accepted chargeback' : 'Submitted chargeback evidence', 'Refunds & Chargebacks', id, 'Under Review', c.status)
    remote('POST', `/chargebacks/${enc(id)}/respond`, { accept })
    touch()
  }

  /** Reconciliation workspace: persist matching (auto-match, match, unmatch, flags). */
  function saveReconItems(setId: string) {
    const set = ds.value.recon.find((x) => x.id === setId)
    if (!set) return
    remote('PUT', `/recon-sets/${enc(setId)}/items`, { items: [...set.internal, ...set.external].map((i) => ({ id: i.id, status: i.status, matchId: i.matchId, flag: i.flag ?? null })) })
  }
  function syncAccountCreated(a: { code: string; name: string; type: string; parent: string | null }) {
    remote('POST', '/accounts', a)
  }
  function syncAccountStatus(code: string, status: 'Active' | 'Inactive') {
    remote('PUT', `/accounts/${enc(code)}/status`, { status })
  }

  /** Approve / reject anything from the approvals inbox. */
  function decide(a: Approval, ok: boolean, reason = '') {
    switch (a.kind) {
      case 'Refund': return decideRefund(a.ref, ok, reason)
      case 'Expense': return decideExpense(a.ref, ok, reason)
      case 'Supplier Payment': return decideSchedule(a.ref, ok, reason)
      case 'Journal Entry': return decideJournal(a.ref, ok, reason)
      case 'Bank Transfer': return decideTransfer(a.ref, ok, reason)
      case 'Budget': return decideBudget(a.ref, ok, reason)
      case 'Reconciliation': return decideReconRun(a.ref, ok, reason)
    }
  }

  function saveSettings(next: FinanceSettings, only: 'all' | 'taxes' = 'all') {
    if (!need(only === 'taxes' ? 'fin.tax.manage' : 'fin.settings.manage')) return undefined
    settings.value = JSON.parse(JSON.stringify(next))
    // New limits re-route pending approvals.
    for (const a of dataset.value!.approvals) if (a.status === 'Pending') a.requiredRole = requiredRole(a.kind, a.amount, settings.value.approvals)
    if (mode.value === 'api') remote('PUT', '/settings', next)
    else
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
    audit('Updated finance settings', 'Finance Settings', '—', '—', 'Saved')
    touch()
  }
  function resetSettings() {
    saveSettings(defaultSettings())
  }
  function logExport(report: string, format: string) {
    audit('Exported report', 'Reports', report, '—', format)
    remote('POST', '/reports/exports', { report, format })
    touch()
  }

  return {
    mode, loadError, syncing, refresh, saveReconItems, syncAccountCreated, syncAccountStatus,
    ready, ds, version, load, touch, ledger, daily, role, user, settings, readAlerts,
    access, audit, mayApprove, canApprove: (a: Approval) => access.can(APPROVAL_SECTION[a.kind]) && canApprove(role.value, a, settings.value.approvals), decide,
    decideRefund, completeRefund, addExpense, decideExpense, payExpense, decideSchedule, executeSchedule, payInvoice, approveInvoice,
    saveJournal, submitJournal, decideJournal, reverseJournal, deleteDraft, requestTransfer, decideTransfer, recordBankEntry,
    saveBudget, decideBudget, decideReconRun, submitReconRun, saveSettings, resetSettings, logExport,
    receiveHandover, closeRegister, receiveInvoice, arAdjustment, createSchedule, taxAdjustment, respondChargeback,
  }
}
