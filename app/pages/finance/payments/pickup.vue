<script setup lang="ts">
import type { SaleOrder } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { branchName, BRANCHES } from '~/data/finance/master'
import { money, r2 } from '~/lib/finance/format'
import { PAYMENT_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Shop Pickup Payments' })

const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const pickups = computed(() => calc.ordersIn(f.range.value).filter((o) => o.orderType === 'Shop Pickup'))
const label = (o: SaleOrder) => (o.method === 'Online Card' ? 'Prepaid online' : o.method)
const groups = computed(() => ['Prepaid online', 'Cash at Shop', 'Card at Shop'].map((g) => {
  const list = pickups.value.filter((o) => label(o) === g)
  const paid = list.filter((o) => o.paymentStatus === 'Paid' || o.paymentStatus === 'Partially Refunded')
  return { g, n: list.length, value: r2(list.filter((o) => o.status !== 'Cancelled' && o.status !== 'Payment Failed').reduce((s, o) => s + o.total, 0)), paid: r2(paid.reduce((s, o) => s + o.total, 0)), pending: list.filter((o) => o.paymentStatus === 'Pending').length }
}))
const pendingList = computed(() => pickups.value.filter((o) => o.paymentStatus === 'Pending'))
const byBranch = computed(() => BRANCHES.map((b) => {
  const list = pickups.value.filter((o) => o.branch === b.id && o.recognized)
  return { id: b.id, branch: b.name, orders: list.length, prepaid: r2(list.filter((o) => o.method === 'Online Card').reduce((s, o) => s + o.total, 0)), cash: r2(list.filter((o) => o.method === 'Cash at Shop').reduce((s, o) => s + o.total, 0)), card: r2(list.filter((o) => o.method === 'Card at Shop').reduce((s, o) => s + o.total, 0)), net: r2(list.reduce((s, o) => s + o.gross - o.discount, 0)), tax: r2(list.reduce((s, o) => s + o.tax, 0)) }
}))
const tab = ref('orders')
const cols: Column<SaleOrder>[] = [
  { key: 'id', label: 'Order' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'customer', label: 'Customer' }, { key: 'branch', label: 'Pickup branch', value: (o) => branchName(o.branch) },
  { key: 'pay', label: 'Payment', value: label }, { key: 'gross', label: 'Gross', format: 'money', total: true }, { key: 'discount', label: 'Discount', format: 'money', total: true }, { key: 'tax', label: 'Tax', format: 'money', total: true },
  { key: 'total', label: 'Amount', format: 'money', total: true }, { key: 'paymentStatus', label: 'Payment status', format: 'status' }, { key: 'status', label: 'Order status', format: 'status' },
]
</script>

<template>
  <div>
    <FinPageHeader title="Shop Pickup Payments" description="Pickup orders paid online in advance, or paid at the shop by cash or card when collected." icon="store" />
    <FinSubnav :links="PAYMENT_LINKS" />
    <FinDateFilter class="mb-5" />
    <div class="grid gap-3 sm:grid-cols-3">
      <FinCard v-for="g in groups" :key="g.g">
        <p class="text-xs font-semibold text-fin-muted">{{ g.g }}</p>
        <p class="mt-1 text-lg font-bold tabular-nums">{{ money(g.value) }}</p>
        <p class="mt-1 text-xs text-fin-muted">{{ g.n }} orders · paid {{ money(g.paid) }} · <span :class="g.pending ? 'font-semibold text-fin-warn' : ''">{{ g.pending }} pending</span></p>
      </FinCard>
    </div>
    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'orders', label: 'Pickup orders', count: pickups.length }, { id: 'pending', label: 'Pending pickup payments', count: pendingList.length }, { id: 'summary', label: 'Financial summary by branch' }]" />
      <FinDataTable v-if="tab === 'orders'" :rows="pickups" :columns="cols" :filters="[{ key: 'pay', label: 'Payment', options: ['Prepaid online', 'Cash at Shop', 'Card at Shop'], value: label }, { key: 'paymentStatus', label: 'Payment status', options: ['Paid', 'Pending', 'Failed', 'Refunded', 'Partially Refunded', 'Cancelled'] }]" row-key="id" title="Pickup orders" clickable @row-click="(o) => ui.openOrder(o.id)" />
      <FinDataTable v-else-if="tab === 'pending'" :rows="pendingList" :columns="cols" row-key="id" title="Pending pickup payments" empty-text="No pickup orders are waiting for payment." clickable @row-click="(o) => ui.openOrder(o.id)" />
      <FinDataTable v-else :rows="byBranch" :columns="[{ key: 'branch', label: 'Branch' }, { key: 'orders', label: 'Collected orders', format: 'number', total: true }, { key: 'prepaid', label: 'Prepaid online', format: 'money', total: true }, { key: 'cash', label: 'Cash at shop', format: 'money', total: true }, { key: 'card', label: 'Card at shop', format: 'money', total: true }, { key: 'net', label: 'Net sales', format: 'money', total: true }, { key: 'tax', label: 'VAT', format: 'money', total: true }]" row-key="id" title="Pickup financial summary" />
    </FinCard>
  </div>
</template>
