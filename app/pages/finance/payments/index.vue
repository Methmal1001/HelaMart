<script setup lang="ts">
import type { Payment } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { buckets } from '~/lib/finance/calc'
import { addDays } from '~/lib/finance/dates'
import { money, pct, r2 } from '~/lib/finance/format'
import { PAYMENT_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Payment Management' })

const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
const pays = computed(() => calc.paymentsIn(r.value))

const METHODS = ['Cash on Delivery', 'Online Card', 'Cash at Shop', 'Card at Shop', 'Credit Account'] as const
const byMethod = computed(() => METHODS.map((m) => {
  const list = pays.value.filter((p) => p.method === m)
  const ok = list.filter((p) => p.status !== 'Failed' && p.status !== 'Cancelled')
  return { method: m, n: list.length, gross: r2(ok.reduce((s, p) => s + p.gross, 0)), fee: r2(ok.reduce((s, p) => s + p.fee, 0)), net: r2(ok.reduce((s, p) => s + p.net, 0)), failed: list.filter((p) => p.status === 'Failed').length, pending: list.filter((p) => p.status === 'Pending' || p.status === 'Unpaid' || p.status === 'Overdue').length }
}))
const totals = computed(() => ({
  gross: r2(byMethod.value.reduce((s, m) => s + m.gross, 0)),
  fee: r2(byMethod.value.reduce((s, m) => s + m.fee, 0)),
  net: r2(byMethod.value.reduce((s, m) => s + m.net, 0)),
  failed: pays.value.filter((p) => p.status === 'Failed').length,
  pending: pays.value.filter((p) => p.status === 'Pending').length,
  refunded: r2(pays.value.reduce((s, p) => s + p.refunded, 0)),
}))
const bs = computed(() => (r.value.from === r.value.to ? buckets({ from: addDays(r.value.to, -13), to: r.value.to }, 'day') : buckets(r.value)))
const trend = computed(() => bs.value.map((b) => {
  const list = calc.paymentsIn(b).filter((p) => p.status !== 'Failed' && p.status !== 'Cancelled')
  return { label: b.label, cod: list.filter((p) => p.method === 'Cash on Delivery').reduce((s, p) => s + p.gross, 0), card: list.filter((p) => p.method === 'Online Card' || p.method === 'Card at Shop').reduce((s, p) => s + p.gross, 0), cash: list.filter((p) => p.method === 'Cash at Shop').reduce((s, p) => s + p.gross, 0), credit: list.filter((p) => p.method === 'Credit Account').reduce((s, p) => s + p.gross, 0) }
}))

// Advanced search: amount range.
const minAmt = ref<number | null>(null)
const maxAmt = ref<number | null>(null)
const rows = computed(() => pays.value.filter((p) => (minAmt.value === null || p.gross >= minAmt.value) && (maxAmt.value === null || p.gross <= maxAmt.value)))
const cols: Column<Payment>[] = [
  { key: 'id', label: 'Payment ID' },
  { key: 'orderId', label: 'Order ID' },
  { key: 'customer', label: 'Customer' },
  { key: 'day', label: 'Payment date', format: 'date' },
  { key: 'method', label: 'Payment method' },
  { key: 'gateway', label: 'Payment gateway' },
  { key: 'card', label: 'Card', value: (p) => (p.card ? `${p.card.brand} •••• ${p.card.last4}` : '—'), hidden: true },
  { key: 'gross', label: 'Gross amount', format: 'money', total: true },
  { key: 'fee', label: 'Transaction fee', format: 'money', total: true },
  { key: 'refunded', label: 'Refunded', format: 'money', total: true, hidden: true },
  { key: 'net', label: 'Net settlement', format: 'money', total: true },
  { key: 'reference', label: 'Payment reference' },
  { key: 'settlement', label: 'Settlement', format: 'status', hidden: true },
  { key: 'status', label: 'Status', format: 'status' },
]
const filters = [
  { key: 'method', label: 'Method', options: [...METHODS] },
  { key: 'gateway', label: 'Gateway', options: ['CeyPay IPG', 'IslandPay Checkout', 'HCB POS Terminal', 'COD – Delivery agent', 'Store cash register', 'Bank Transfer'] },
  { key: 'status', label: 'Status', options: ['Paid', 'Pending', 'Failed', 'Refunded', 'Partially Refunded', 'Cancelled', 'Unpaid', 'Partially Paid', 'Overdue'] },
  { key: 'settlement', label: 'Settlement', options: ['Settled', 'Pending', 'Not applicable'] },
]
</script>

<template>
  <div>
    <FinPageHeader title="Payment Management" description="Every customer payment across cash on delivery, online cards, shop pickup and corporate credit — with gateway fees and net settlement." icon="card" />
    <FinSubnav :links="PAYMENT_LINKS" />
    <FinDateFilter class="mb-5" />

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Payments received (gross)" :value="money(totals.gross)" :note="`${pays.length.toLocaleString()} payment records`" />
      <FinStat label="Gateway & POS fees" :value="money(totals.fee)" :note="`${pct(totals.gross ? (totals.fee / totals.gross) * 100 : 0, 2)} of gross`" />
      <FinStat label="Net settlement" :value="money(totals.net)" note="Gross − fees − refunds" tone="good" />
      <FinStat label="Refunded" :value="money(totals.refunded)" note="Against these payments" />
      <FinStat label="Pending" :value="totals.pending.toLocaleString()" note="Awaiting capture / collection" tone="warn" />
      <FinStat label="Failed" :value="totals.failed.toLocaleString()" note="Declined or not collected" tone="bad" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinCard title="By payment method" class="xl:col-span-1" :pad="false">
        <table class="w-full text-xs">
          <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="px-4 py-2">Method</th><th class="px-2 py-2 text-right">Gross</th><th class="px-2 py-2 text-right">Fees</th><th class="px-4 py-2 text-right">Net</th></tr></thead>
          <tbody>
            <tr v-for="m in byMethod" :key="m.method" class="border-t border-fin-line/70">
              <td class="px-4 py-2.5"><p class="font-semibold text-fin-ink">{{ m.method }}</p><p class="text-fin-muted">{{ m.n }} payments · {{ m.failed }} failed · {{ m.pending }} pending</p></td>
              <td class="px-2 py-2.5 text-right tabular-nums">{{ money(m.gross) }}</td>
              <td class="px-2 py-2.5 text-right tabular-nums">{{ money(m.fee) }}</td>
              <td class="px-4 py-2.5 text-right font-semibold tabular-nums">{{ money(m.net) }}</td>
            </tr>
          </tbody>
        </table>
      </FinCard>
      <FinChartCard class="xl:col-span-2" title="Collections by channel" subtitle="Successful payments (gross)" :table="{ columns: ['Period', 'COD', 'Card', 'Shop cash', 'Corporate credit'], rows: trend.map((t) => [t.label, t.cod, t.card, t.cash, t.credit]) }">
        <FinChart stacked :labels="trend.map((t) => t.label)" :series="[{ name: 'Cash on Delivery', data: trend.map((t) => t.cod) }, { name: 'Card (online & shop)', data: trend.map((t) => t.card) }, { name: 'Cash at shop', data: trend.map((t) => t.cash) }, { name: 'Corporate credit', data: trend.map((t) => t.credit) }]" title="Collections by channel" />
      </FinChartCard>
    </div>

    <FinCard class="mt-4" title="Payment transactions" subtitle="Card references are masked; no card numbers or security codes are stored.">
      <FinDataTable :rows="rows" :columns="cols" :filters="filters" row-key="id" title="Payment transactions" clickable search-placeholder="Search payment, order, customer or reference…" @row-click="(p) => ui.openOrder(p.orderId)">
        <template #toolbar>
          <input v-model.number="minAmt" type="number" min="0" class="fin-field w-28" placeholder="Min LKR" aria-label="Minimum amount">
          <input v-model.number="maxAmt" type="number" min="0" class="fin-field w-28" placeholder="Max LKR" aria-label="Maximum amount">
        </template>
        <template #actions="{ row }">
          <button type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="ui.openOrder(row.orderId)"><FinIcon name="eye" :size="14" />Details</button>
        </template>
      </FinDataTable>
    </FinCard>
  </div>
</template>
