<script setup lang="ts">
import type { CashClosing } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { branchName, BRANCHES } from '~/data/finance/master'
import { inRange } from '~/lib/finance/calc'
import { today } from '~/lib/finance/dates'
import { fdate, money, r2 } from '~/lib/finance/format'
import { BANK_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Cash Management' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
const registers = computed(() => calc.balance(['1020'], today()))
const petty = computed(() => fin.ds.value.bankTxns.find((t) => t.accountId === 'PETTY')?.balance ?? 50000)
const inTransit = computed(() => calc.balance(['1021'], today()))
const todayClosings = computed(() => fin.ds.value.closings.filter((c) => c.day === today()))
const closings = computed(() => fin.ds.value.closings.filter((c) => inRange(c.day, r.value)).slice().reverse())
const deposits = computed(() => fin.ds.value.bankTxns.filter((t) => t.type === 'Cash Deposit' && inRange(t.day, r.value)))
const pettyTxns = computed(() => fin.ds.value.bankTxns.filter((t) => t.accountId === 'PETTY' && inRange(t.day, r.value)))
const summary = computed(() => ({
  sales: r2(closings.value.reduce((s, c) => s + c.cashSales, 0)),
  cod: r2(closings.value.reduce((s, c) => s + c.codHandovers, 0)),
  refunds: r2(closings.value.reduce((s, c) => s + c.cashRefunds, 0)),
  deposited: r2(closings.value.reduce((s, c) => s + c.deposited, 0)),
  variance: r2(closings.value.reduce((s, c) => s + c.variance, 0)),
}))
const tab = ref('closings')
const cols: Column<CashClosing>[] = [
  { key: 'day', label: 'Date', format: 'date' }, { key: 'branch', label: 'Branch', value: (c) => branchName(c.branch) }, { key: 'float', label: 'Float', format: 'money' },
  { key: 'cashSales', label: 'Cash sales', format: 'money', total: true }, { key: 'codHandovers', label: 'COD handovers', format: 'money', total: true }, { key: 'cashRefunds', label: 'Cash refunds', format: 'money', total: true },
  { key: 'expected', label: 'Expected', format: 'money', total: true }, { key: 'counted', label: 'Counted', format: 'money', total: true }, { key: 'variance', label: 'Over / short', format: 'money', total: true },
  { key: 'deposited', label: 'Deposited', format: 'money', total: true }, { key: 'closedBy', label: 'Closed by', hidden: true }, { key: 'status', label: 'Status', format: 'status' },
]

const closing = ref<CashClosing | null>(null)
const counted = ref(0)
const closeOpen = computed({ get: () => !!closing.value, set: (v) => !v && (closing.value = null) })
function startClose(c: CashClosing) {
  closing.value = c
  counted.value = c.expected
}
function confirmClose() {
  if (!closing.value) return
  fin.closeRegister(closing.value.id, counted.value)
  ui.toast(`${branchName(closing.value.branch)} register closed · deposit ${money(counted.value - closing.value.float)} tomorrow`)
  closing.value = null
}
</script>

<template>
  <div>
    <FinPageHeader title="Cash Management" description="Cash in hand at the stores, daily register closing, COD cash in transit, bank deposits and petty cash." icon="banknote" />
    <FinSubnav :links="BANK_LINKS" />
    <FinDateFilter class="mb-5" />
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <FinStat label="Cash in store registers" :value="money(registers)" note="Ledger 1020 · incl. floats" />
      <FinStat label="COD cash with agents" :value="money(inTransit)" note="Collected, not yet handed over" tone="warn" />
      <FinStat label="Petty cash" :value="money(petty)" note="Imprest LKR 50,000" />
      <FinStat label="Total cash in hand" :value="money(registers + inTransit + petty)" />
    </div>

    <FinCard class="mt-4" title="Today's registers" :subtitle="`${fdate(today())} · close each register to record the count and tomorrow's deposit`">
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div v-for="c in todayClosings" :key="c.id" class="rounded-lg border border-fin-line p-3.5">
          <div class="flex items-center gap-2"><FinIcon name="store" :size="15" class="text-fin-muted" /><p class="min-w-0 flex-1 truncate text-sm font-semibold">{{ branchName(c.branch) }}</p><FinBadge :status="c.status" /></div>
          <dl class="mt-2 space-y-0.5 text-xs">
            <div class="flex justify-between"><dt class="text-fin-muted">Float</dt><dd class="tabular-nums">{{ money(c.float) }}</dd></div>
            <div class="flex justify-between"><dt class="text-fin-muted">Cash sales</dt><dd class="tabular-nums">{{ money(c.cashSales) }}</dd></div>
            <div class="flex justify-between"><dt class="text-fin-muted">COD handovers</dt><dd class="tabular-nums">{{ money(c.codHandovers) }}</dd></div>
            <div class="flex justify-between"><dt class="text-fin-muted">Cash refunds</dt><dd class="tabular-nums">−{{ money(c.cashRefunds) }}</dd></div>
            <div class="flex justify-between border-t border-fin-line pt-1 font-semibold"><dt>Expected</dt><dd class="tabular-nums">{{ money(c.expected) }}</dd></div>
            <div v-if="c.status !== 'Open'" class="flex justify-between"><dt class="text-fin-muted">Counted</dt><dd class="tabular-nums">{{ money(c.counted) }} <span :class="c.variance < 0 ? 'text-fin-bad' : ''">({{ money(c.variance) }})</span></dd></div>
          </dl>
          <button v-if="c.status === 'Open' && can('fin.bank.manage')" type="button" class="fin-btn-primary mt-3 h-8 w-full text-xs" :data-testid="`close-${c.branch}`" @click="startClose(c)">Close register</button>
        </div>
      </div>
    </FinCard>

    <div class="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Cash sales (period)" :value="money(summary.sales)" />
      <FinStat label="COD handed over" :value="money(summary.cod)" />
      <FinStat label="Cash refunds" :value="money(summary.refunds)" />
      <FinStat label="Deposited to bank" :value="money(summary.deposited)" tone="good" />
      <FinStat label="Over / short" :value="money(summary.variance)" :tone="summary.variance < 0 ? 'bad' : undefined" />
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'closings', label: 'Daily cash closing', count: closings.length }, { id: 'deposits', label: 'Cash deposits', count: deposits.length }, { id: 'petty', label: 'Petty cash', count: pettyTxns.length }]" />
      <FinDataTable v-if="tab === 'closings'" :rows="closings" :columns="cols" :filters="[{ key: 'branch', label: 'Branch', options: BRANCHES.map((b) => b.name), value: (c: CashClosing) => branchName(c.branch) }, { key: 'status', label: 'Status', options: ['Closed', 'Variance', 'Open'] }]" row-key="id" title="Daily cash closing report" />
      <FinDataTable v-else-if="tab === 'deposits'" :rows="deposits" :columns="[{ key: 'day', label: 'Deposit date', format: 'date' }, { key: 'description', label: 'Description' }, { key: 'reference', label: 'Slip reference' }, { key: 'inflow', label: 'Amount', format: 'money', total: true }, { key: 'reconciled', label: 'Bank', value: (t: any) => (t.reconciled ? 'Reconciled' : 'Unreconciled'), format: 'status' }]" row-key="id" title="Cash deposits" />
      <FinDataTable v-else :rows="pettyTxns" :columns="[{ key: 'day', label: 'Date', format: 'date' }, { key: 'type', label: 'Type' }, { key: 'description', label: 'Description' }, { key: 'inflow', label: 'Top-up', format: 'money', total: true }, { key: 'outflow', label: 'Spent', format: 'money', total: true }, { key: 'balance', label: 'Balance', format: 'money' }]" row-key="id" title="Petty cash book" />
    </FinCard>

    <FinModal v-model="closeOpen" title="Close cash register" :subtitle="closing ? `${branchName(closing.branch)} · ${fdate(closing.day)}` : ''" size="sm">
      <template v-if="closing">
        <p class="text-sm">Expected in drawer: <b class="tabular-nums">{{ money(closing.expected) }}</b> (float {{ money(closing.float) }})</p>
        <label class="mt-3 block"><span class="fin-label">Cash counted (LKR)</span><input v-model.number="counted" type="number" min="0" step="0.01" class="fin-field" data-testid="counted-amount"></label>
        <p class="mt-2 text-xs" :class="Math.abs(counted - closing.expected) < 0.01 ? 'text-fin-good' : 'text-fin-bad'">Over / short: {{ money(counted - closing.expected) }} · to deposit tomorrow: {{ money(Math.max(0, counted - closing.float)) }}</p>
      </template>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="closing = null">Cancel</button>
        <button type="button" class="fin-btn-primary" :disabled="counted < 0" @click="confirmClose">Close register</button>
      </template>
    </FinModal>
  </div>
</template>
