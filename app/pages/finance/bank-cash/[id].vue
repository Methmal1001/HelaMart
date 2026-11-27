<script setup lang="ts">
import type { BankTxn } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { BANK_ACCOUNTS } from '~/data/finance/master'
import { buckets } from '~/lib/finance/calc'
import { addDays, addMonths, eachMonth, monthEnd, today } from '~/lib/finance/dates'
import { exportCsv } from '~/lib/finance/exporters'
import { fdate, fmonth, money, r2 } from '~/lib/finance/format'
import { BANK_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
const route = useRoute()
const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const acc = computed(() => BANK_ACCOUNTS.find((b) => b.id === String(route.params.id)))
useHead({ title: () => acc.value?.name ?? 'Bank account' })
watchEffect(() => (ui.crumb.value = acc.value?.name ?? 'Account'))

const isCash = computed(() => acc.value?.id === 'CASH')
const txns = computed(() => fin.ds.value.bankTxns.filter((t) => t.accountId === acc.value?.id))
const balAt = (day: string) => {
  if (isCash.value) return calc.balance(['1020'], day)
  const t = txns.value.find((x) => x.day <= day)
  return t ? t.balance : acc.value?.opening ?? 0
}
const r = computed(() => f.range.value)
const inPeriod = computed(() => txns.value.filter((t) => t.day >= r.value.from && t.day <= r.value.to))
const series = computed(() => {
  const bs = r.value.from === r.value.to ? buckets({ from: addDays(r.value.to, -29), to: r.value.to }, 'day') : buckets(r.value)
  return { labels: bs.map((b) => b.label), data: bs.map((b) => balAt(b.to)) }
})
const statements = computed(() => eachMonth(addMonths(`${today().slice(0, 7)}-01`, -11), today()).reverse().map((mk) => {
  const from = `${mk}-01`
  const to = monthEnd(from) > today() ? today() : monthEnd(from)
  const list = txns.value.filter((t) => t.day >= from && t.day <= to)
  return { mk, period: fmonth(mk), opening: balAt(addDays(from, -1)), credits: r2(list.reduce((s, t) => s + t.inflow, 0)), debits: r2(list.reduce((s, t) => s + t.outflow, 0)), closing: balAt(to), count: list.length, from, to }
}))
function downloadStatement(s: (typeof statements.value)[number]) {
  const list = txns.value.filter((t) => t.day >= s.from && t.day <= s.to).slice().reverse()
  exportCsv({
    title: `${acc.value!.name} statement ${s.period}`,
    columns: [{ key: 'day', label: 'Date' }, { key: 'description', label: 'Description' }, { key: 'reference', label: 'Reference' }, { key: 'inflow', label: 'Credit', kind: 'money' }, { key: 'outflow', label: 'Debit', kind: 'money' }, { key: 'balance', label: 'Balance', kind: 'money' }],
    rows: [{ day: s.from, description: 'Opening balance', reference: '', inflow: '', outflow: '', balance: s.opening }, ...list.map((t) => ({ ...t, day: fdate(t.day) }))],
  })
  fin.logExport(`${acc.value!.name} statement ${s.period}`, 'CSV')
  ui.toast(`Statement for ${s.period} downloaded`)
}
const cols: Column<BankTxn>[] = [
  { key: 'day', label: 'Date', format: 'date' }, { key: 'type', label: 'Type' }, { key: 'description', label: 'Description' }, { key: 'reference', label: 'Reference' },
  { key: 'counterparty', label: 'Counterparty' }, { key: 'inflow', label: 'Credit', format: 'money', total: true }, { key: 'outflow', label: 'Debit', format: 'money', total: true }, { key: 'balance', label: 'Running balance', format: 'money' },
  { key: 'reconciled', label: 'Reconciliation', value: (t) => (t.reconciled ? 'Reconciled' : 'Unreconciled'), format: 'status' },
]
</script>

<template>
  <div v-if="acc">
    <FinPageHeader :title="acc.name" :description="`${acc.bank} · ${acc.type} account ${acc.number} · ${acc.branch} · ledger account ${acc.glCode}`" icon="landmark">
      <NuxtLink to="/finance/bank-cash" class="fin-btn-ghost"><FinIcon name="arrow-left" :size="15" />All accounts</NuxtLink>
    </FinPageHeader>
    <FinSubnav :links="BANK_LINKS" />
    <FinDateFilter class="mb-5" />
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Current balance" :value="money(balAt(today()))" :note="`as at ${fdate(today())}`" />
      <FinStat label="Opening (period)" :value="money(balAt(addDays(r.from, -1)))" />
      <FinStat label="Deposits" :value="money(inPeriod.reduce((s, t) => s + t.inflow, 0))" tone="good" />
      <FinStat label="Withdrawals" :value="money(inPeriod.reduce((s, t) => s + t.outflow, 0))" />
      <FinStat label="Closing (period)" :value="money(balAt(r.to))" :note="acc.overdraft ? `Overdraft limit ${money(acc.overdraft)}` : undefined" />
    </div>
    <p v-if="isCash" class="mt-3 rounded-lg bg-fin-blue-50 p-3 text-xs text-fin-blue">Store register balances are tracked in the ledger (account 1020) and by daily cash closings. See <NuxtLink to="/finance/bank-cash/cash" class="font-semibold underline">Cash management</NuxtLink>.</p>

    <FinChartCard class="mt-4" title="Balance trend" :subtitle="f.rangeText.value" :table="{ columns: ['Period', 'Closing balance'], rows: series.labels.map((l, i) => [l, series.data[i]!]) }">
      <FinChart :labels="series.labels" :series="[{ name: 'Balance', data: series.data, type: 'area', color: acc.color }]" title="Account balance" />
    </FinChartCard>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinCard class="xl:col-span-2" title="Transactions" :subtitle="`${inPeriod.length} entries in the period`">
        <FinEmpty v-if="isCash" title="Register movements are summarised in daily closings" body="Open Cash management for per-branch takings, handovers, refunds and deposits." />
        <FinDataTable v-else :rows="inPeriod" :columns="cols" :filters="[{ key: 'type', label: 'Type', options: [...new Set(txns.map((t) => t.type))] }]" row-key="id" :title="`${acc.name} transactions`" />
      </FinCard>
      <FinCard title="Bank statements" subtitle="Monthly statement records" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="s in statements" :key="s.mk" class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-semibold">{{ s.period }}</p>
              <p class="text-[0.7rem] text-fin-muted tabular-nums">Open {{ money(s.opening) }} · in {{ money(s.credits) }} · out {{ money(s.debits) }}</p>
            </div>
            <div class="text-right"><p class="text-sm font-semibold tabular-nums">{{ money(s.closing) }}</p><p class="text-[0.7rem] text-fin-muted">{{ s.count }} entries</p></div>
            <button v-if="!isCash && can('fin.reports.export')" type="button" class="grid size-8 place-items-center rounded-lg text-fin-muted hover:bg-fin-bg hover:text-fin-blue" :aria-label="`Download ${s.period} statement`" @click="downloadStatement(s)"><FinIcon name="download" :size="15" /></button>
          </li>
        </ul>
      </FinCard>
    </div>
  </div>
  <FinEmpty v-else title="Account not found" body="This bank account doesn't exist."><NuxtLink to="/finance/bank-cash" class="fin-btn-primary">Back to accounts</NuxtLink></FinEmpty>
</template>
