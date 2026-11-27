<script setup lang="ts">
import type { SaleOrder } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { branchName, BRANCHES, CATEGORIES, PRODUCTS } from '~/data/finance/master'
import { buckets } from '~/lib/finance/calc'
import { addDays } from '~/lib/finance/dates'
import { money, pct, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Sales & Revenue' })

const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
const orders = computed(() => calc.ordersIn(r.value))
const fulfilled = computed(() => orders.value.filter((o) => o.recognized))
const s = computed(() => calc.salesSummary(r.value))
const promo = computed(() => r2(fulfilled.value.filter((o) => o.promo && o.promo !== 'TRADE3').reduce((t, o) => t + o.discount, 0)))
const trade = computed(() => r2(s.value.discounts - promo.value))

const tab = ref('category')
const TABS = [
  { id: 'category', label: 'By category' }, { id: 'product', label: 'By product' }, { id: 'branch', label: 'By branch' }, { id: 'customer', label: 'By customer' },
  { id: 'date', label: 'By date' }, { id: 'type', label: 'By order type' }, { id: 'profit', label: 'Profitability' },
]

interface Agg { key: string; label: string; orders: number; gross: number; discount: number; net: number; cogs: number; gp: number; margin: number; qty?: number; note?: string }
function group(keyOf: (o: SaleOrder) => string[], labelOf: (k: string) => string, lineLevel = false): Agg[] {
  const m = new Map<string, Agg>()
  for (const o of fulfilled.value) {
    const keep = o.gross ? 1 - o.discount / o.gross : 1
    if (lineLevel) {
      for (const l of o.lines) {
        const k = keyOf({ ...o, lines: [l] })[0]!
        const a = m.get(k) ?? { key: k, label: labelOf(k), orders: 0, gross: 0, discount: 0, net: 0, cogs: 0, gp: 0, margin: 0, qty: 0 }
        a.orders++
        a.qty! += l.qty
        a.gross += l.amount
        a.discount += l.amount * (1 - keep)
        a.net += l.amount * keep
        a.cogs += l.cost
        m.set(k, a)
      }
    } else {
      for (const k of keyOf(o)) {
        const a = m.get(k) ?? { key: k, label: labelOf(k), orders: 0, gross: 0, discount: 0, net: 0, cogs: 0, gp: 0, margin: 0 }
        a.orders++
        a.gross += o.gross
        a.discount += o.discount
        a.net += o.gross - o.discount
        a.cogs += o.cogs
        m.set(k, a)
      }
    }
  }
  return [...m.values()].map((a) => ({ ...a, gross: r2(a.gross), discount: r2(a.discount), net: r2(a.net), cogs: r2(a.cogs), gp: r2(a.net - a.cogs), margin: a.net ? ((a.net - a.cogs) / a.net) * 100 : 0 })).sort((x, y) => y.net - x.net)
}
const byCategory = computed(() => group((o) => [String(o.lines[0]!.cat)], (k) => CATEGORIES[Number(k)]!.name, true))
const byProduct = computed(() => group((o) => [String(o.lines[0]!.product)], (k) => PRODUCTS[Number(k)]!.name, true).map((a) => ({ ...a, note: CATEGORIES[PRODUCTS[Number(a.key)]!.cat]!.name })))
const byBranch = computed(() => group((o) => [o.branch], branchName))
const byCustomer = computed(() => group((o) => [o.customer], (k) => k).slice(0, 200))
const byType = computed(() => group((o) => [o.orderType], (k) => k))
const dateBuckets = computed(() => (r.value.from === r.value.to ? buckets({ from: addDays(r.value.to, -13), to: r.value.to }, 'day') : buckets(r.value)))
const byDate = computed(() => dateBuckets.value.map((b) => {
  const p = calc.salesSummary(b)
  return { key: b.key, label: b.label, orders: p.recognized, gross: p.grossSales, discount: p.discounts, returns: p.returns, net: p.netSales, delivery: p.delivery, tax: p.tax, cogs: p.cogs, gp: p.grossProfit, margin: p.netSales ? (p.grossProfit / p.netSales) * 100 : 0 }
}))

const aggCols = (first: string, extra: Column[] = []): Column[] => [
  { key: 'label', label: first },
  ...extra,
  { key: 'orders', label: 'Orders / lines', format: 'number', total: true },
  { key: 'gross', label: 'Gross sales', format: 'money', total: true },
  { key: 'discount', label: 'Discounts', format: 'money', total: true },
  { key: 'net', label: 'Net sales', format: 'money', total: true },
  { key: 'cogs', label: 'COGS', format: 'money', total: true, hidden: true },
  { key: 'gp', label: 'Gross profit', format: 'money', total: true },
  { key: 'margin', label: 'Margin', format: 'percent' },
]
const dateCols: Column[] = [
  { key: 'label', label: 'Period' }, { key: 'orders', label: 'Fulfilled orders', format: 'number', total: true }, { key: 'gross', label: 'Gross sales', format: 'money', total: true },
  { key: 'discount', label: 'Discounts', format: 'money', total: true }, { key: 'returns', label: 'Returns', format: 'money', total: true }, { key: 'net', label: 'Net sales', format: 'money', total: true },
  { key: 'delivery', label: 'Delivery fees', format: 'money', total: true }, { key: 'tax', label: 'VAT collected', format: 'money', total: true }, { key: 'gp', label: 'Gross profit', format: 'money', total: true }, { key: 'margin', label: 'Margin', format: 'percent' },
]

const txCols: Column<SaleOrder>[] = [
  { key: 'txnId', label: 'Transaction ID' },
  { key: 'id', label: 'Order ID' },
  { key: 'day', label: 'Order date', format: 'date' },
  { key: 'customer', label: 'Customer' },
  { key: 'branch', label: 'Branch', value: (o) => branchName(o.branch), hidden: true },
  { key: 'orderType', label: 'Order type' },
  { key: 'method', label: 'Payment method' },
  { key: 'gross', label: 'Gross amount', format: 'money', total: true },
  { key: 'discount', label: 'Discount', format: 'money', total: true },
  { key: 'tax', label: 'Tax', format: 'money', total: true },
  { key: 'deliveryFee', label: 'Delivery fee', format: 'money', total: true },
  { key: 'total', label: 'Net amount', format: 'money', total: true },
  { key: 'paymentStatus', label: 'Payment status', format: 'status' },
  { key: 'status', label: 'Transaction status', format: 'status' },
]
const txFilters = [
  { key: 'orderType', label: 'Order type', options: ['Home Delivery', 'Shop Pickup'] },
  { key: 'method', label: 'Payment', options: ['Cash on Delivery', 'Online Card', 'Cash at Shop', 'Card at Shop', 'Credit Account'] },
  { key: 'paymentStatus', label: 'Payment status', options: ['Paid', 'Pending', 'Failed', 'Refunded', 'Partially Refunded', 'Unpaid', 'Partially Paid', 'Overdue', 'Cancelled'] },
  { key: 'status', label: 'Status', options: ['Completed', 'Pending', 'Partially Returned', 'Cancelled', 'Payment Failed', 'Returned to Store'] },
  { key: 'branch', label: 'Branch', options: BRANCHES.map((b) => b.name), value: (o: SaleOrder) => branchName(o.branch) },
]
</script>

<template>
  <div>
    <FinPageHeader title="Sales & Revenue" description="Recognised sales of delivered and collected orders, with discounts, returns, delivery charges and VAT shown separately." icon="trending-up" />
    <FinDateFilter class="mb-5" />

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Gross sales" :value="money(s.grossSales)" :note="`${s.recognized.toLocaleString()} fulfilled orders`" />
      <FinStat label="Discounts" :value="money(s.discounts)" :note="`Promotions ${money(promo)} · trade ${money(trade)}`" />
      <FinStat label="Sales returns" :value="money(s.returns)" note="Approved returns & allowances" />
      <FinStat label="Net sales" :value="money(s.netSales)" note="Gross − discounts − returns" tone="good" />
      <FinStat label="Delivery charges" :value="money(s.delivery)" note="Delivery income" />
      <FinStat label="VAT collected" :value="money(s.tax)" note="Liability — not revenue" />
      <FinStat label="Order value placed" :value="money(s.orderValue)" :note="`${s.placed.toLocaleString()} orders incl. pending`" />
      <FinStat label="Pending (not yet revenue)" :value="s.pending.toLocaleString()" note="Awaiting delivery / pickup" tone="warn" />
      <FinStat label="Cancelled / failed" :value="s.cancelled.toLocaleString()" note="No revenue recognised" tone="bad" />
      <FinStat label="Cost of goods sold" :value="money(s.cogs)" note="Net of returned stock" />
      <FinStat label="Gross profit" :value="money(s.grossProfit)" :note="`${pct(s.netSales ? (s.grossProfit / s.netSales) * 100 : 0)} margin`" tone="good" />
      <FinStat label="Average order value" :value="money(s.aov)" note="Net of discounts" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinCard title="Revenue breakdown" subtitle="How gross sales become revenue (VAT excluded)">
        <dl class="space-y-2 text-sm">
          <div class="flex justify-between"><dt>Gross sales</dt><dd class="font-semibold tabular-nums">{{ money(s.grossSales) }}</dd></div>
          <div class="flex justify-between text-fin-muted"><dt>Less: promotional discounts</dt><dd class="tabular-nums">({{ money(promo) }})</dd></div>
          <div class="flex justify-between text-fin-muted"><dt>Less: trade discounts</dt><dd class="tabular-nums">({{ money(trade) }})</dd></div>
          <div class="flex justify-between text-fin-muted"><dt>Less: sales returns & refunds</dt><dd class="tabular-nums">({{ money(s.returns) }})</dd></div>
          <div class="flex justify-between border-t border-fin-line pt-2 font-bold"><dt>Net sales</dt><dd class="tabular-nums">{{ money(s.netSales) }}</dd></div>
          <div class="flex justify-between text-fin-muted"><dt>Add: delivery income</dt><dd class="tabular-nums">{{ money(s.delivery) }}</dd></div>
          <div class="flex justify-between text-fin-muted"><dt>Add: other income</dt><dd class="tabular-nums">{{ money(s.otherIncome) }}</dd></div>
          <div class="flex justify-between border-t border-fin-line pt-2 font-bold text-fin-blue"><dt>Total revenue</dt><dd class="tabular-nums">{{ money(s.totalRevenue) }}</dd></div>
          <div class="flex justify-between pt-1 text-fin-muted"><dt>Memo: VAT collected (payable)</dt><dd class="tabular-nums">{{ money(s.tax) }}</dd></div>
        </dl>
        <p class="mt-3 rounded-lg bg-fin-bg p-2.5 text-[0.7rem] text-fin-muted">Refunds are deducted once, as sales returns. Delivery fees and VAT are kept out of net sales to avoid double counting.</p>
      </FinCard>
      <FinChartCard class="xl:col-span-2" title="Net sales and gross profit" subtitle="By period" :table="{ columns: ['Period', 'Net sales', 'Gross profit'], rows: byDate.map((d) => [d.label, d.net, d.gp]) }">
        <FinChart :labels="byDate.map((d) => d.label)" :series="[{ name: 'Net sales', data: byDate.map((d) => d.net) }, { name: 'Gross profit', data: byDate.map((d) => d.gp) }]" title="Net sales and gross profit" />
      </FinChartCard>
    </div>

    <FinCard class="mt-4" title="Sales analysis">
      <FinTabs v-model="tab" :tabs="TABS" />
      <FinDataTable v-if="tab === 'category'" :rows="byCategory" :columns="aggCols('Category')" row-key="key" title="Sales by category" />
      <FinDataTable v-else-if="tab === 'product'" :rows="byProduct" :columns="aggCols('Product', [{ key: 'note', label: 'Category' }, { key: 'qty', label: 'Units', format: 'number', total: true }])" row-key="key" title="Sales by product" />
      <FinDataTable v-else-if="tab === 'branch'" :rows="byBranch" :columns="aggCols('Branch')" row-key="key" title="Sales by branch" />
      <FinDataTable v-else-if="tab === 'customer'" :rows="byCustomer" :columns="aggCols('Customer')" row-key="key" title="Sales by customer" />
      <FinDataTable v-else-if="tab === 'date'" :rows="byDate" :columns="dateCols" row-key="key" title="Sales by date" />
      <FinDataTable v-else-if="tab === 'type'" :rows="byType" :columns="aggCols('Order type')" row-key="key" title="Sales by order type" />
      <div v-else class="grid gap-4 lg:grid-cols-2">
        <div>
          <p class="mb-2 text-xs font-bold text-fin-muted uppercase">Gross margin by category</p>
          <FinBarList :rows="[...byCategory].sort((a, b) => b.margin - a.margin).map((c) => ({ label: c.label, value: c.margin, note: money(c.gp) }))" format="percent" color="#0E9384" :limit="12" />
        </div>
        <div>
          <p class="mb-2 text-xs font-bold text-fin-muted uppercase">Gross profit by branch</p>
          <FinBarList :rows="byBranch.map((b) => ({ label: b.label, value: b.gp, note: pct(b.margin) }))" :limit="12" />
          <p class="mt-4 mb-2 text-xs font-bold text-fin-muted uppercase">Gross profit by order type</p>
          <FinBarList :rows="byType.map((b) => ({ label: b.label, value: b.gp, note: pct(b.margin) }))" />
        </div>
      </div>
    </FinCard>

    <FinCard class="mt-4" title="Sales transactions" :subtitle="`${orders.length.toLocaleString()} orders placed in the period — click a row for order-level financial details`">
      <FinDataTable :rows="orders" :columns="txCols" :filters="txFilters" row-key="id" title="Sales transactions" clickable search-placeholder="Search transaction, order or customer…" @row-click="(o) => ui.openOrder(o.id)">
        <template #actions="{ row }">
          <button type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="ui.openOrder(row.id)"><FinIcon name="eye" :size="14" />View</button>
        </template>
      </FinDataTable>
    </FinCard>
  </div>
</template>
