<script setup lang="ts">
import type { PurchaseInvoice } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { SUPPLIERS, supplierById } from '~/data/finance/master'
import { invoiceOutstanding } from '~/data/finance/purchasing'
import { inRange } from '~/lib/finance/calc'
import { today } from '~/lib/finance/dates'
import { money, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Supplier Payments' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const inv = computed(() => fin.ds.value.invoices.slice())
const suppliers = computed(() => SUPPLIERS.map((s) => {
  const mine = inv.value.filter((i) => i.supplierId === s.id)
  const open = mine.filter((i) => i.status !== 'Paid')
  const paidPeriod = mine.flatMap((i) => i.payments).filter((p) => inRange(p.day, f.range.value))
  return { ...s, balance: r2(open.reduce((t, i) => t + invoiceOutstanding(i), 0)), overdue: r2(open.filter((i) => i.due < today()).reduce((t, i) => t + invoiceOutstanding(i), 0)), openCount: open.length, paidPeriod: r2(paidPeriod.reduce((t, p) => t + p.amount, 0)) }
}))
const payments = computed(() => inv.value.flatMap((i) => i.payments.map((p) => ({ ...p, invoice: i.number, supplierId: i.supplierId, supplier: supplierById(i.supplierId)?.name ?? '' }))).filter((p) => inRange(p.day, f.range.value)).sort((a, b) => b.day.localeCompare(a.day)))
const pendingRuns = computed(() => fin.ds.value.schedules.filter((s) => s.status === 'Pending Approval'))
const tab = ref('invoices')
const cols: Column<PurchaseInvoice>[] = [
  { key: 'supplierId', label: 'Supplier ID' }, { key: 'supplier', label: 'Supplier name', value: (i) => supplierById(i.supplierId)?.name }, { key: 'number', label: 'Invoice number' },
  { key: 'day', label: 'Invoice date', format: 'date' }, { key: 'due', label: 'Due date', format: 'date' }, { key: 'amount', label: 'Invoice amount', format: 'money', total: true },
  { key: 'paid', label: 'Paid amount', format: 'money', total: true }, { key: 'outstanding', label: 'Outstanding amount', value: invoiceOutstanding, format: 'money', total: true }, { key: 'status', label: 'Payment status', format: 'status' },
]
const paying = ref<PurchaseInvoice | null>(null)
async function decide(id: string, ok: boolean) {
  const reason = await ui.confirm(ok ? { title: `Approve payment run ${id}?`, confirmLabel: 'Approve' } : { title: `Reject payment run ${id}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'Reason', required: true } })
  if (reason === false) return
  if (fin.decideSchedule(id, ok, reason)) ui.toast(ok ? `Payment run ${id} approved` : `Payment run ${id} rejected`)
  else ui.error(`Above your approval limit as ${fin.role.value}`)
}
</script>

<template>
  <div>
    <FinPageHeader title="Supplier Payments" description="Supplier balances, invoice-level payment status, payment history and payment-run approvals." icon="truck">
      <NuxtLink to="/finance/payables" class="fin-btn-ghost"><FinIcon name="file-text" :size="15" />Accounts payable</NuxtLink>
    </FinPageHeader>
    <FinDateFilter class="mb-5" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <NuxtLink v-for="s in [...suppliers].sort((a, b) => b.balance - a.balance).slice(0, 8)" :key="s.id" :to="`/finance/suppliers/${s.id}`" class="fin-card block p-4 transition hover:border-fin-blue/50">
        <p class="truncate text-sm font-bold">{{ s.name }}</p>
        <p class="text-[0.7rem] text-fin-muted">{{ s.id }} · {{ s.category }} · {{ s.terms }}-day terms</p>
        <p class="mt-2 text-lg font-bold tabular-nums">{{ money(s.balance) }}</p>
        <p class="text-xs text-fin-muted">{{ s.openCount }} open · <span :class="s.overdue ? 'font-semibold text-fin-bad' : ''">{{ money(s.overdue) }} overdue</span></p>
      </NuxtLink>
    </div>

    <div v-if="pendingRuns.length" class="mt-4 fin-card p-4">
      <p class="mb-2 text-sm font-bold">Supplier payment approval <span class="font-normal text-fin-muted">· {{ pendingRuns.length }} runs waiting</span></p>
      <ul class="grid gap-2 md:grid-cols-2">
        <li v-for="s in pendingRuns" :key="s.id" class="flex items-center gap-2 rounded-lg border border-fin-line px-3 py-2 text-sm">
          <div class="min-w-0 flex-1"><p class="truncate font-semibold">{{ supplierById(s.supplierId)?.name }}</p><p class="text-xs text-fin-muted">{{ s.id }} · {{ s.note }} · by {{ s.requestedBy }}</p></div>
          <span class="font-semibold tabular-nums">{{ money(s.amount) }}</span>
          <button type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="decide(s.id, true)">Approve</button>
          <button type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="decide(s.id, false)">Reject</button>
        </li>
      </ul>
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'invoices', label: 'Supplier invoices', count: inv.length }, { id: 'history', label: 'Payment history', count: payments.length }, { id: 'balances', label: 'Supplier balances', count: suppliers.length }]" />
      <FinDataTable v-if="tab === 'invoices'" :rows="inv" :columns="cols" :filters="[{ key: 'status', label: 'Status', options: ['Paid', 'Partially Paid', 'Unpaid', 'Overdue'] }, { key: 'supplier', label: 'Supplier', options: SUPPLIERS.map((s) => s.name), value: (i: PurchaseInvoice) => supplierById(i.supplierId)?.name ?? '' }]" row-key="id" title="Supplier payments">
        <template #actions="{ row }">
          <button v-if="can('fin.ap.manage') && row.status !== 'Paid' && row.approval === 'Approved'" type="button" class="fin-btn-primary h-7 px-2 text-xs" @click="paying = row">Pay</button>
          <NuxtLink :to="`/finance/suppliers/${row.supplierId}`" class="fin-btn-ghost ml-1 h-7 px-2 text-xs">Supplier</NuxtLink>
        </template>
      </FinDataTable>
      <FinDataTable v-else-if="tab === 'history'" :rows="payments" :columns="[{ key: 'day', label: 'Paid on', format: 'date' }, { key: 'id', label: 'Payment' }, { key: 'supplier', label: 'Supplier' }, { key: 'invoice', label: 'Invoice' }, { key: 'method', label: 'Method' }, { key: 'reference', label: 'Reference' }, { key: 'amount', label: 'Amount', format: 'money', total: true }]" row-key="id" title="Supplier payment history" />
      <FinDataTable v-else :rows="suppliers" :columns="[{ key: 'id', label: 'Supplier ID' }, { key: 'name', label: 'Supplier' }, { key: 'category', label: 'Category' }, { key: 'terms', label: 'Terms (days)', format: 'number' }, { key: 'openCount', label: 'Open invoices', format: 'number' }, { key: 'balance', label: 'Balance', format: 'money', total: true }, { key: 'overdue', label: 'Overdue', format: 'money', total: true }, { key: 'paidPeriod', label: 'Paid in period', format: 'money', total: true }]" row-key="id" title="Supplier balances" clickable @row-click="(s) => navigateTo(`/finance/suppliers/${s.id}`)" />
    </FinCard>
    <FinPayInvoiceModal v-model="paying" />
  </div>
</template>
