<script setup lang="ts">
import type { BankTransfer, BankTxn } from '~/types/finance'
import type { Column, Filter } from '~/lib/finance/table'
import { accountName, BANK_ACCOUNTS, POSTING_ACCOUNTS } from '~/data/finance/master'
import { addDays, today } from '~/lib/finance/dates'
import { fdate, money, r2 } from '~/lib/finance/format'
import { BANK_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Bank & Cash Management' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
const txns = computed(() => fin.ds.value.bankTxns.slice())

function balAt(id: string, day: string) {
  if (id === 'CASH') return calc.balance(['1020'], day)
  const t = txns.value.find((x) => x.accountId === id && x.day <= day)
  return t ? t.balance : BANK_ACCOUNTS.find((b) => b.id === id)!.opening
}
const accounts = computed(() => BANK_ACCOUNTS.map((b) => {
  const inPeriod = txns.value.filter((t) => t.accountId === b.id && t.day >= r.value.from && t.day <= r.value.to)
  const current = balAt(b.id, today())
  const uncleared = txns.value.filter((t) => t.accountId === b.id && !t.reconciled && t.outflow > 0 && t.reference.startsWith('CHQ') && t.day >= addDays(today(), -5)).reduce((s, t) => s + t.outflow, 0)
  return {
    ...b, current, available: r2(current - uncleared + b.overdraft), uncleared: r2(uncleared),
    opening: balAt(b.id, addDays(r.value.from, -1)), deposits: r2(inPeriod.reduce((s, t) => s + t.inflow, 0)), withdrawals: r2(inPeriod.reduce((s, t) => s + t.outflow, 0)), closing: balAt(b.id, r.value.to),
    count: inPeriod.length,
  }
}))
const total = computed(() => r2(accounts.value.reduce((s, a) => s + a.current, 0)))
const periodTxns = computed(() => txns.value.filter((t) => t.day >= r.value.from && t.day <= r.value.to))
const flowSummary = computed(() => {
  const ins = new Map<string, number>()
  const outs = new Map<string, number>()
  for (const t of periodTxns.value) {
    if (t.type === 'Transfer In' || t.type === 'Transfer Out') continue
    if (t.inflow) ins.set(t.type, (ins.get(t.type) ?? 0) + t.inflow)
    if (t.outflow) outs.set(t.type, (outs.get(t.type) ?? 0) + t.outflow)
  }
  const toRows = (m: Map<string, number>) => [...m.entries()].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value)
  const i = toRows(ins)
  const o = toRows(outs)
  return { ins: i, outs: o, totalIn: r2(i.reduce((s, x) => s + x.value, 0)), totalOut: r2(o.reduce((s, x) => s + x.value, 0)) }
})
const transfers = computed(() => fin.ds.value.transfers.slice())
const loan = computed(() => fin.ds.value.loan.slice())

const cols: Column<BankTxn>[] = [
  { key: 'id', label: 'Txn ID', hidden: true }, { key: 'day', label: 'Date', format: 'date' }, { key: 'accountId', label: 'Account', value: (t) => BANK_ACCOUNTS.find((b) => b.id === t.accountId)?.name ?? t.accountId },
  { key: 'type', label: 'Type' }, { key: 'description', label: 'Description' }, { key: 'reference', label: 'Reference' }, { key: 'counterparty', label: 'Counterparty', hidden: true },
  { key: 'inflow', label: 'Deposit', format: 'money', total: true }, { key: 'outflow', label: 'Withdrawal', format: 'money', total: true }, { key: 'balance', label: 'Balance', format: 'money' },
  { key: 'reconciled', label: 'Reconciliation', value: (t) => (t.reconciled ? 'Reconciled' : 'Unreconciled'), format: 'status' },
]
const TYPES = ['Card Settlement', 'Cash Deposit', 'Customer Receipt', 'Supplier Payment', 'Expense Payment', 'Salary', 'Transfer In', 'Transfer Out', 'Bank Charge', 'Interest', 'Loan Repayment', 'Tax Payment', 'Refund Deduction', 'Capital Expenditure', 'Dividend', 'Deposit', 'Withdrawal']
const txnFilters: Filter<BankTxn>[] = [
  { key: 'accountId', label: 'Account', options: BANK_ACCOUNTS.map((a) => a.name), value: (t) => BANK_ACCOUNTS.find((a) => a.id === t.accountId)?.name ?? '' },
  { key: 'type', label: 'Type', options: TYPES },
  { key: 'reconciled', label: 'Reconciliation', options: ['Reconciled', 'Unreconciled'], value: (t) => (t.reconciled ? 'Reconciled' : 'Unreconciled') },
]
const trCols: Column<BankTransfer>[] = [
  { key: 'id', label: 'Reference' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'from', label: 'From', value: (t) => BANK_ACCOUNTS.find((b) => b.id === t.from)?.name }, { key: 'to', label: 'To', value: (t) => BANK_ACCOUNTS.find((b) => b.id === t.to)?.name },
  { key: 'amount', label: 'Amount', format: 'money' }, { key: 'note', label: 'Purpose' }, { key: 'requestedBy', label: 'Requested by' }, { key: 'status', label: 'Status', format: 'status' },
]

// ---- transfer form
const trOpen = ref(false)
const tr = ref({ from: 'BA-02', to: 'BA-01', amount: 0, note: '' })
const trErrors = computed(() => {
  const e: string[] = []
  if (tr.value.from === tr.value.to) e.push('Choose two different accounts.')
  if (!(tr.value.amount > 0)) e.push('Enter an amount above zero.')
  const avail = accounts.value.find((a) => a.id === tr.value.from)?.available ?? 0
  if (tr.value.amount > avail) e.push(`Amount exceeds the available balance (${money(avail)}).`)
  if (!tr.value.note.trim()) e.push('Add the purpose of the transfer.')
  return e
})
const trTouched = ref(false)
function submitTransfer() {
  trTouched.value = true
  if (trErrors.value.length) return
  const id = fin.requestTransfer(tr.value.from, tr.value.to, tr.value.amount, tr.value.note.trim())
  if (!id) return
  ui.toast(`Transfer ${id} submitted for approval`)
  trOpen.value = false
  tr.value = { from: 'BA-02', to: 'BA-01', amount: 0, note: '' }
  trTouched.value = false
}
async function decide(t: BankTransfer, ok: boolean) {
  const reason = await ui.confirm(ok ? { title: `Approve transfer ${t.id}?`, body: `${money(t.amount)} will move between accounts and post to the ledger.`, confirmLabel: 'Approve' } : { title: `Reject transfer ${t.id}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'Reason', required: true } })
  if (reason === false) return
  if (fin.decideTransfer(t.id, ok, reason)) ui.toast(ok ? `Transfer ${t.id} completed` : `Transfer ${t.id} rejected`)
  else ui.error(`Your role (${fin.role.value}) can't approve this transfer`)
}

// ---- deposit / withdrawal form
const KINDS = ['Deposit', 'Withdrawal'] as const
const dwOpen = ref(false)
const dw = ref({ account: 'BA-01', kind: 'Deposit' as 'Deposit' | 'Withdrawal', amount: 0, counter: '4090', description: '', reference: '' })
const dwTouched = ref(false)
const dwErrors = computed(() => {
  const e: string[] = []
  if (!(dw.value.amount > 0)) e.push('Enter an amount above zero.')
  if (!dw.value.description.trim()) e.push('Describe the entry.')
  if (!dw.value.reference.trim()) e.push('Add a bank or slip reference.')
  return e
})
function submitDw() {
  dwTouched.value = true
  if (dwErrors.value.length) return
  fin.recordBankEntry(dw.value.account, dw.value.kind, dw.value.amount, dw.value.counter, dw.value.description.trim(), dw.value.reference.trim())
  ui.toast(`${dw.value.kind} of ${money(dw.value.amount)} recorded`)
  dwOpen.value = false
  dw.value = { account: 'BA-01', kind: 'Deposit', amount: 0, counter: '4090', description: '', reference: '' }
  dwTouched.value = false
}

// ---- bank feed (not connected in the prototype: shows the error state)
const feed = ref<'idle' | 'loading' | 'error'>('error')
function retryFeed() {
  feed.value = 'loading'
  setTimeout(() => (feed.value = 'error'), 900)
}
</script>

<template>
  <div>
    <FinPageHeader title="Bank & Cash Management" description="Balances, deposits, withdrawals, transfers and the bank transaction history for every HelaMart account. Dummy account details only." icon="landmark">
      <button v-if="can('fin.bank.manage')" type="button" class="fin-btn-ghost" @click="dwOpen = true"><FinIcon name="plus" :size="15" />Deposit / withdrawal</button>
      <button v-if="can('fin.bank.transfer')" type="button" class="fin-btn-primary" data-testid="new-transfer" @click="trOpen = true"><FinIcon name="arrow-left-right" :size="15" />Transfer between accounts</button>
    </FinPageHeader>
    <FinSubnav :links="BANK_LINKS" />
    <FinDateFilter class="mb-5" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <NuxtLink v-for="a in accounts" :key="a.id" :to="`/finance/bank-cash/${a.id}`" class="fin-card group block p-4 transition hover:border-fin-blue/50">
        <div class="flex items-center gap-2">
          <span class="size-2.5 rounded-full" :style="{ background: a.color }" />
          <p class="min-w-0 flex-1 truncate text-xs font-semibold text-fin-muted">{{ a.bank }}</p>
          <FinIcon name="chevron-right" :size="14" class="text-fin-muted group-hover:text-fin-blue" />
        </div>
        <p class="mt-1 truncate text-sm font-bold text-fin-ink">{{ a.name }}</p>
        <p class="text-[0.7rem] text-fin-muted">{{ a.type }} · {{ a.number }}</p>
        <p class="mt-2 text-lg font-bold tabular-nums">{{ money(a.current) }}</p>
        <p class="text-[0.7rem] text-fin-muted">Available {{ money(a.available) }}<span v-if="a.overdraft"> (incl. OD {{ money(a.overdraft) }})</span></p>
        <dl class="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 border-t border-fin-line pt-2 text-[0.7rem]">
          <dt class="text-fin-muted">Opening</dt><dd class="text-right tabular-nums">{{ money(a.opening) }}</dd>
          <dt class="text-fin-muted">Deposits</dt><dd class="text-right text-fin-good tabular-nums">+{{ money(a.deposits) }}</dd>
          <dt class="text-fin-muted">Withdrawals</dt><dd class="text-right tabular-nums">−{{ money(a.withdrawals) }}</dd>
          <dt class="font-semibold text-fin-muted">Closing</dt><dd class="text-right font-semibold tabular-nums">{{ money(a.closing) }}</dd>
        </dl>
      </NuxtLink>
    </div>
    <p class="mt-2 text-xs text-fin-muted">Total cash and bank: <b class="text-fin-ink tabular-nums">{{ money(total) }}</b> · opening/closing for {{ f.rangeText.value }}</p>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinCard title="Cash flow summary" :subtitle="`Net ${money(flowSummary.totalIn - flowSummary.totalOut)} · transfers between own accounts excluded`" class="xl:col-span-2">
        <div class="grid gap-5 md:grid-cols-2">
          <div><p class="mb-2 flex justify-between text-xs font-bold text-fin-muted uppercase"><span>Inflows</span><span class="tabular-nums">{{ money(flowSummary.totalIn) }}</span></p><FinBarList :rows="flowSummary.ins" color="#0E9384" /></div>
          <div><p class="mb-2 flex justify-between text-xs font-bold text-fin-muted uppercase"><span>Outflows</span><span class="tabular-nums">{{ money(flowSummary.totalOut) }}</span></p><FinBarList :rows="flowSummary.outs" /></div>
        </div>
      </FinCard>
      <div class="space-y-4">
        <FinCard title="Live bank feed" subtitle="Automatic statement import">
          <FinEmpty v-if="feed !== 'loading'" tone="error" title="Bank feed not connected" body="This prototype has no live bank connection. Statements are loaded from sample data; import a file in the reconciliation workspace instead.">
            <button type="button" class="fin-btn-ghost" @click="retryFeed"><FinIcon name="refresh" :size="15" />Retry connection</button>
          </FinEmpty>
          <div v-else class="flex items-center justify-center gap-2 py-10 text-sm text-fin-muted" role="status"><span class="size-4 animate-spin rounded-full border-2 border-fin-line border-t-fin-blue" />Connecting to bank…</div>
        </FinCard>
        <FinCard title="Term loan" :subtitle="`Hela Commercial Bank · 11% p.a.`">
          <p class="text-lg font-bold tabular-nums">{{ money(loan[loan.length - 1]?.balance ?? 0) }}</p>
          <p class="text-xs text-fin-muted">Outstanding principal · next instalment {{ money((loan[loan.length - 1]?.principal ?? 0) + (loan[loan.length - 1]?.interest ?? 0)) }} on the 25th</p>
        </FinCard>
      </div>
    </div>

    <FinCard class="mt-4" title="Transfers between accounts" :subtitle="`${transfers.filter((t) => t.status === 'Pending Approval').length} awaiting approval`">
      <FinDataTable :rows="transfers" :columns="trCols" :filters="[{ key: 'status', label: 'Status', options: ['Pending Approval', 'Completed', 'Rejected'] }]" row-key="id" title="Bank transfers" :page-size="5">
        <template #actions="{ row }">
          <template v-if="row.status === 'Pending Approval'">
            <button type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="decide(row, true)">Approve</button>
            <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="decide(row, false)">Reject</button>
          </template>
          <span v-else class="text-xs text-fin-muted">—</span>
        </template>
      </FinDataTable>
    </FinCard>

    <FinCard class="mt-4" title="Bank transaction history" :subtitle="`${periodTxns.length.toLocaleString()} entries in the period`">
      <FinDataTable :rows="periodTxns" :columns="cols" :filters="txnFilters" row-key="id" title="Bank transactions" />
    </FinCard>

    <FinModal v-model="trOpen" title="Transfer between accounts" subtitle="Transfers need approval before money moves.">
      <div class="grid gap-3 sm:grid-cols-2">
        <label><span class="fin-label">From account</span><select v-model="tr.from" class="fin-field"><option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.name }} ({{ money(a.available) }})</option></select></label>
        <label><span class="fin-label">To account</span><select v-model="tr.to" class="fin-field"><option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.name }}</option></select></label>
        <label><span class="fin-label">Amount (LKR)</span><input v-model.number="tr.amount" type="number" min="0" step="0.01" class="fin-field" data-testid="transfer-amount"></label>
        <label><span class="fin-label">Transfer date</span><input :value="today()" type="date" class="fin-field" disabled></label>
        <label class="sm:col-span-2"><span class="fin-label">Purpose</span><input v-model="tr.note" type="text" class="fin-field" placeholder="e.g. Fund supplier payment run" data-testid="transfer-note"></label>
      </div>
      <ul v-if="trTouched && trErrors.length" class="mt-3 space-y-1 rounded-lg bg-[#FDECEA] p-3 text-xs text-fin-bad" role="alert"><li v-for="e in trErrors" :key="e">• {{ e }}</li></ul>
      <p class="mt-3 text-xs text-fin-muted">Approval: up to LKR 5,000,000 by a Finance Manager, above that by the Finance Controller.</p>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="trOpen = false">Cancel</button>
        <button type="button" class="fin-btn-primary" data-testid="transfer-submit" @click="submitTransfer">Submit for approval</button>
      </template>
    </FinModal>

    <FinModal v-model="dwOpen" title="Record deposit or withdrawal" subtitle="Posts to the bank account and the chosen ledger account.">
      <div class="grid gap-3 sm:grid-cols-2">
        <label><span class="fin-label">Account</span><select v-model="dw.account" class="fin-field"><option v-for="a in BANK_ACCOUNTS.filter((b) => b.id !== 'CASH')" :key="a.id" :value="a.id">{{ a.name }}</option></select></label>
        <div><span class="fin-label">Type</span>
          <div class="flex gap-1 rounded-lg border border-fin-line p-1"><button v-for="k in KINDS" :key="k" type="button" class="h-7 flex-1 rounded-md text-xs font-semibold" :class="dw.kind === k ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="dw.kind = k">{{ k }}</button></div>
        </div>
        <label><span class="fin-label">Amount (LKR)</span><input v-model.number="dw.amount" type="number" min="0" step="0.01" class="fin-field"></label>
        <label><span class="fin-label">{{ dw.kind === 'Deposit' ? 'Credit account' : 'Debit account' }}</span><select v-model="dw.counter" class="fin-field"><option v-for="a in POSTING_ACCOUNTS.filter((x) => !['1010', '1011', '1012', '1030'].includes(x.code))" :key="a.code" :value="a.code">{{ a.code }} · {{ a.name }}</option></select></label>
        <label class="sm:col-span-2"><span class="fin-label">Description</span><input v-model="dw.description" type="text" class="fin-field" placeholder="e.g. Insurance claim received"></label>
        <label class="sm:col-span-2"><span class="fin-label">Reference</span><input v-model="dw.reference" type="text" class="fin-field" placeholder="Slip / bank reference"></label>
      </div>
      <p class="mt-3 rounded-lg bg-fin-bg p-2.5 text-xs text-fin-muted">Journal: {{ dw.kind === 'Deposit' ? `Dr bank / Cr ${accountName(dw.counter)}` : `Dr ${accountName(dw.counter)} / Cr bank` }} · {{ money(dw.amount || 0) }} on {{ fdate(today()) }}</p>
      <ul v-if="dwTouched && dwErrors.length" class="mt-3 space-y-1 rounded-lg bg-[#FDECEA] p-3 text-xs text-fin-bad" role="alert"><li v-for="e in dwErrors" :key="e">• {{ e }}</li></ul>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="dwOpen = false">Cancel</button>
        <button type="button" class="fin-btn-primary" @click="submitDw">Record {{ dw.kind.toLowerCase() }}</button>
      </template>
    </FinModal>
  </div>
</template>
