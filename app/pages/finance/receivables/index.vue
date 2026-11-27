<script setup lang="ts">
import type { ArInvoice } from '~/lib/finance/receivables'
import type { Column } from '~/lib/finance/table'
import { CUSTOMERS } from '~/data/finance/master'
import { AGING, aging, agingBucket, inRange } from '~/lib/finance/calc'
import { addDays, diffDays, today } from '~/lib/finance/dates'
import { fdate, money, pct, r2 } from '~/lib/finance/format'
import { arInvoices } from '~/lib/finance/receivables'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Accounts Receivable' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const invoices = computed(() => {
  void fin.version.value
  return arInvoices(fin.ds.value, today())
})
const open = computed(() => invoices.value.filter((i) => i.outstanding > 0.01))
const ag = computed(() => aging(open.value, (i) => i.due, (i) => i.outstanding, today()))
const totalOut = computed(() => r2(open.value.reduce((s, i) => s + i.outstanding, 0)))
const overdue = computed(() => r2(open.value.filter((i) => i.due < today()).reduce((s, i) => s + i.outstanding, 0)))
// DSO: receivables / credit sales over the last 90 days × 90.
const dso = computed(() => {
  const sales = invoices.value.filter((i) => i.day >= addDays(today(), -89)).reduce((s, i) => s + i.amount, 0)
  return sales ? (totalOut.value / sales) * 90 : 0
})
const receiptsInPeriod = computed(() => invoices.value.filter((i) => i.paidDay && inRange(i.paidDay, f.range.value)))
const customers = computed(() => CUSTOMERS.filter((c) => c.b2b).map((c) => {
  const mine = open.value.filter((i) => i.customerId === c.id)
  const a = aging(mine, (i) => i.due, (i) => i.outstanding, today())
  const out = r2(mine.reduce((s, i) => s + i.outstanding, 0))
  return { id: c.id, name: c.name, terms: `${c.terms} days`, limit: c.creditLimit, outstanding: out, available: r2(c.creditLimit - out), utilisation: c.creditLimit ? (out / c.creditLimit) * 100 : 0, ...Object.fromEntries(AGING.map((k) => [k, a[k]])) }
}))
const tab = ref('aging')
const invCols: Column<ArInvoice>[] = [
  { key: 'id', label: 'Invoice' }, { key: 'customer', label: 'Customer' }, { key: 'day', label: 'Invoice date', format: 'date' }, { key: 'due', label: 'Due date', format: 'date' },
  { key: 'amount', label: 'Amount', format: 'money', total: true }, { key: 'paid', label: 'Received', format: 'money', total: true }, { key: 'outstanding', label: 'Outstanding', format: 'money', total: true },
  { key: 'age', label: 'Ageing', value: (i) => (i.outstanding > 0.01 ? agingBucket(i.due, today()) : '—') }, { key: 'status', label: 'Status', format: 'status' },
]
const custCols: Column[] = [
  { key: 'name', label: 'Customer' }, { key: 'terms', label: 'Terms' }, { key: 'Current', label: 'Current', format: 'money', total: true }, { key: '1–30 Days', label: '1–30 days', format: 'money', total: true },
  { key: '31–60 Days', label: '31–60 days', format: 'money', total: true }, { key: '61–90 Days', label: '61–90 days', format: 'money', total: true }, { key: 'Over 90 Days', label: 'Over 90 days', format: 'money', total: true },
  { key: 'outstanding', label: 'Total outstanding', format: 'money', total: true }, { key: 'limit', label: 'Credit limit', format: 'money', hidden: true }, { key: 'available', label: 'Credit available', format: 'money' }, { key: 'utilisation', label: 'Utilisation', format: 'percent' },
]

// ---- receipt / adjustment
const target = ref<ArInvoice | null>(null)
const mode = ref<'receipt' | 'adjust'>('receipt')
const amount = ref(0)
const reason = ref('')
const touched = ref(false)
const modalOpen = computed({ get: () => !!target.value, set: (v) => !v && (target.value = null) })
function start(i: ArInvoice, m: 'receipt' | 'adjust') {
  target.value = i
  mode.value = m
  amount.value = m === 'receipt' ? i.outstanding : 0
  reason.value = ''
  touched.value = false
}
const error = computed(() => {
  if (!target.value) return ''
  if (!(amount.value > 0)) return 'Enter an amount above zero.'
  if (amount.value > target.value.outstanding + 0.01) return `Cannot exceed the outstanding ${money(target.value.outstanding)}.`
  if (mode.value === 'adjust' && !reason.value.trim()) return 'Give a reason for the adjustment.'
  return ''
})
function save() {
  touched.value = true
  if (error.value || !target.value) return
  if (mode.value === 'receipt') fin.receiveInvoice(target.value.paymentId, amount.value)
  else fin.arAdjustment(target.value.paymentId, amount.value, reason.value.trim())
  ui.toast(mode.value === 'receipt' ? `Receipt of ${money(amount.value)} recorded for ${target.value.id}` : `Adjustment of ${money(amount.value)} posted`)
  target.value = null
}
</script>

<template>
  <div>
    <FinPageHeader title="Accounts Receivable" description="Corporate customers on credit terms: invoices, collections, ageing, credit limits and statements. Shoppers pay at checkout and are not on receivables." icon="hand-coins" />
    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Outstanding receivables" :value="money(totalOut)" :note="`${open.length} open invoices`" />
      <FinStat label="Overdue" :value="money(overdue)" :note="pct(totalOut ? (overdue / totalOut) * 100 : 0) + ' of outstanding'" tone="bad" />
      <FinStat label="Current (not yet due)" :value="money(ag.Current)" tone="good" />
      <FinStat label="Over 90 days" :value="money(ag['Over 90 Days'])" tone="bad" />
      <FinStat label="Days sales outstanding" :value="`${dso.toFixed(0)} days`" note="Last 90 days" />
      <FinStat label="Collected in period" :value="money(receiptsInPeriod.reduce((s, i) => s + i.paid, 0))" :note="f.rangeText.value" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinChartCard title="Invoice ageing" subtitle="Outstanding by days past due" :table="{ columns: ['Bucket', 'Outstanding'], rows: AGING.map((k) => [k, ag[k]]) }">
        <FinChart :labels="[...AGING]" :series="[{ name: 'Outstanding', data: AGING.map((k) => ag[k]), color: '#2B5CB8' }]" :height="220" title="Receivables ageing" />
      </FinChartCard>
      <FinCard class="xl:col-span-2" title="Customer credit balances" subtitle="Credit limit utilisation" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="c in [...customers].sort((a, b) => b.utilisation - a.utilisation).slice(0, 6)" :key="c.id">
            <NuxtLink :to="`/finance/receivables/${c.id}`" class="flex items-center gap-3 px-4 py-2.5 hover:bg-fin-bg sm:px-5">
              <div class="min-w-0 flex-1"><p class="truncate text-sm font-semibold">{{ c.name }}</p><div class="mt-1 h-1.5 rounded-full bg-[#EEF1F5]"><div class="h-full rounded-full" :class="c.utilisation > 90 ? 'bg-fin-bad' : c.utilisation > 70 ? 'bg-[#D08A1E]' : 'bg-fin-teal'" :style="{ width: `${Math.min(100, c.utilisation)}%` }" /></div></div>
              <div class="w-40 text-right text-xs"><p class="font-semibold tabular-nums">{{ money(c.outstanding) }}</p><p class="text-fin-muted">{{ pct(c.utilisation) }} of {{ money(c.limit) }}</p></div>
            </NuxtLink>
          </li>
        </ul>
      </FinCard>
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'aging', label: 'Ageing by customer', count: customers.length }, { id: 'open', label: 'Unpaid & partially paid', count: open.length }, { id: 'overdue', label: 'Overdue', count: open.filter((i) => i.due < today()).length }, { id: 'all', label: 'All invoices', count: invoices.length }, { id: 'receipts', label: 'Payment collection', count: receiptsInPeriod.length }]" />
      <FinDataTable v-if="tab === 'aging'" :rows="customers" :columns="custCols" row-key="id" title="Receivables ageing by customer" clickable @row-click="(c) => navigateTo(`/finance/receivables/${c.id}`)" />
      <FinDataTable v-else-if="tab === 'receipts'" :rows="receiptsInPeriod" :columns="[{ key: 'paidDay', label: 'Received', format: 'date' }, { key: 'customer', label: 'Customer' }, { key: 'id', label: 'Invoice' }, { key: 'amount', label: 'Invoice amount', format: 'money', total: true }, { key: 'paid', label: 'Received', format: 'money', total: true }, { key: 'days', label: 'Days to pay', value: (i: ArInvoice) => (i.paidDay ? diffDays(i.day, i.paidDay) : ''), format: 'number' }, { key: 'status', label: 'Status', format: 'status' }]" row-key="id" title="Payment collection" />
      <FinDataTable v-else :rows="tab === 'open' ? open : tab === 'overdue' ? open.filter((i) => i.due < today()) : invoices" :columns="invCols" :filters="[{ key: 'status', label: 'Status', options: ['Paid', 'Partially Paid', 'Unpaid', 'Overdue'] }, { key: 'customer', label: 'Customer', options: CUSTOMERS.filter((c) => c.b2b).map((c) => c.name) }]" row-key="id" title="Customer invoices" clickable @row-click="(i) => ui.openOrder(i.orderId)">
        <template #actions="{ row }">
          <template v-if="row.outstanding > 0.01 && can('fin.ar.manage')">
            <button type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="start(row, 'receipt')">Record receipt</button>
            <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="start(row, 'adjust')">Adjust</button>
          </template>
          <span v-else class="text-xs text-fin-muted">Paid {{ fdate(row.paidDay) }}</span>
        </template>
      </FinDataTable>
    </FinCard>

    <FinModal v-model="modalOpen" :title="mode === 'receipt' ? 'Record customer receipt' : 'Receivable adjustment'" :subtitle="target ? `${target.id} · ${target.customer} · outstanding ${money(target.outstanding)}` : ''" size="sm">
      <label class="block"><span class="fin-label">Amount (LKR)</span><input v-model.number="amount" type="number" min="0" step="0.01" class="fin-field"></label>
      <label v-if="mode === 'adjust'" class="mt-3 block"><span class="fin-label">Reason</span><select v-model="reason" class="fin-field"><option value="">Choose…</option><option>Early settlement discount</option><option>Short payment written off</option><option>Pricing dispute settled</option><option>Bad debt write-off</option></select></label>
      <p class="mt-3 rounded-lg bg-fin-bg p-2.5 text-xs text-fin-muted">{{ mode === 'receipt' ? 'Dr Hela Commercial Bank / Cr Trade Receivables' : 'Dr Other Operational Expenses / Cr Trade Receivables' }}</p>
      <p v-if="touched && error" class="mt-2 text-xs text-fin-bad" role="alert">{{ error }}</p>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="target = null">Cancel</button>
        <button type="button" class="fin-btn-primary" @click="save">{{ mode === 'receipt' ? 'Record receipt' : 'Post adjustment' }}</button>
      </template>
    </FinModal>
  </div>
</template>
