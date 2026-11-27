<script setup lang="ts">
import type { PurchaseInvoice } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { supplierById } from '~/data/finance/master'
import { invoiceOutstanding } from '~/data/finance/purchasing'
import { AGING, aging, buckets } from '~/lib/finance/calc'
import { addMonths, today } from '~/lib/finance/dates'
import { printArea } from '~/lib/finance/exporters'
import { fdate, money, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
const route = useRoute()
const fin = useFinance()
const can = useFinanceAccess().can
const ui = useFinanceUi()
const s = computed(() => supplierById(String(route.params.id)))
useHead({ title: () => s.value?.name ?? 'Supplier' })
watchEffect(() => (ui.crumb.value = s.value?.name ?? 'Supplier'))

const inv = computed(() => fin.ds.value.invoices.filter((i) => i.supplierId === s.value?.id))
const open = computed(() => inv.value.filter((i) => i.status !== 'Paid'))
const balance = computed(() => r2(open.value.reduce((t, i) => t + invoiceOutstanding(i), 0)))
const ag = computed(() => aging(open.value, (i) => i.due, invoiceOutstanding, today()))
const payments = computed(() => inv.value.flatMap((i) => i.payments.map((p) => ({ ...p, invoice: i.number }))).sort((a, b) => b.day.localeCompare(a.day)))
const cns = computed(() => fin.ds.value.creditNotes.filter((c) => c.supplierId === s.value?.id))
const monthly = computed(() => {
  const bs = buckets({ from: addMonths(`${today().slice(0, 7)}-01`, -11), to: today() }, 'month')
  return { labels: bs.map((b) => b.label), purchases: bs.map((b) => r2(inv.value.filter((i) => i.day >= b.from && i.day <= b.to).reduce((t, i) => t + i.amount, 0))), paid: bs.map((b) => r2(payments.value.filter((p) => p.day >= b.from && p.day <= b.to).reduce((t, p) => t + p.amount, 0))) }
})
const statement = computed(() => {
  const ev = [
    ...inv.value.map((i) => ({ day: i.day, doc: i.number, text: 'Purchase invoice', debit: 0, credit: i.amount })),
    ...cns.value.map((c) => ({ day: c.day, doc: c.id, text: `Credit note – ${c.reason}`, debit: c.amount, credit: 0 })),
    ...payments.value.map((p) => ({ day: p.day, doc: p.reference, text: `Payment – ${p.invoice}`, debit: p.amount, credit: 0 })),
  ].sort((a, b) => a.day.localeCompare(b.day))
  let bal = 0
  return ev.map((e) => ({ ...e, balance: (bal = r2(bal + e.credit - e.debit)) })).reverse()
})
const paying = ref<PurchaseInvoice | null>(null)
const tab = ref('invoices')
const printing = ref(false)
function print() {
  printing.value = true
  tab.value = 'statement'
  nextTick(() => {
    printArea(`Supplier statement ${s.value?.name}`)
    printing.value = false
  })
}
const cols: Column<PurchaseInvoice>[] = [
  { key: 'number', label: 'Invoice' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'due', label: 'Due', format: 'date' }, { key: 'amount', label: 'Amount', format: 'money', total: true },
  { key: 'credited', label: 'Credited', format: 'money', total: true }, { key: 'paid', label: 'Paid', format: 'money', total: true }, { key: 'outstanding', label: 'Outstanding', value: invoiceOutstanding, format: 'money', total: true },
  { key: 'approval', label: 'Approval', format: 'status' }, { key: 'status', label: 'Status', format: 'status' },
]
</script>

<template>
  <div v-if="s">
    <FinPageHeader :title="s.name" :description="`${s.id} · ${s.category} · ${s.terms}-day terms · VAT ${s.vatNo}`" icon="truck">
      <NuxtLink to="/finance/suppliers" class="fin-btn-ghost"><FinIcon name="arrow-left" :size="15" />Suppliers</NuxtLink>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="print"><FinIcon name="printer" :size="15" />Print statement</button>
    </FinPageHeader>
    <div class="grid gap-4 xl:grid-cols-3">
      <FinCard title="Supplier details">
        <dl class="space-y-2 text-sm">
          <div class="flex gap-2"><FinIcon name="user" :size="15" class="mt-0.5 text-fin-muted" /><div><dt class="text-xs text-fin-muted">Contact</dt><dd>{{ s.contact }}</dd></div></div>
          <div class="flex gap-2"><FinIcon name="phone" :size="15" class="mt-0.5 text-fin-muted" /><div><dt class="text-xs text-fin-muted">Phone</dt><dd>{{ s.phone }}</dd></div></div>
          <div class="flex gap-2"><FinIcon name="mail" :size="15" class="mt-0.5 text-fin-muted" /><div><dt class="text-xs text-fin-muted">Email</dt><dd>{{ s.email }}</dd></div></div>
          <div class="flex gap-2"><FinIcon name="landmark" :size="15" class="mt-0.5 text-fin-muted" /><div><dt class="text-xs text-fin-muted">Bank (masked)</dt><dd>{{ s.bank }}</dd></div></div>
          <div class="flex gap-2"><FinIcon name="sparkles" :size="15" class="mt-0.5 text-fin-muted" /><div><dt class="text-xs text-fin-muted">Rating</dt><dd>{{ '★'.repeat(s.rating) }}{{ '☆'.repeat(5 - s.rating) }}</dd></div></div>
        </dl>
      </FinCard>
      <div class="space-y-4 xl:col-span-2">
        <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <FinStat label="Account balance" :value="money(balance)" :note="`${open.length} open invoices`" />
          <FinStat label="Overdue" :value="money(open.filter((i) => i.due < today()).reduce((t, i) => t + invoiceOutstanding(i), 0))" tone="bad" />
          <FinStat label="Purchases (12 mo)" :value="money(monthly.purchases.reduce((a, b) => a + b, 0))" />
          <FinStat label="Credit notes" :value="money(cns.reduce((t, c) => t + c.amount, 0))" :note="`${cns.length} notes`" />
        </div>
        <div class="grid grid-cols-5 gap-2">
          <div v-for="k in AGING" :key="k" class="rounded-lg border border-fin-line bg-white p-2.5"><p class="text-[0.65rem] font-semibold text-fin-muted">{{ k }}</p><p class="text-sm font-bold tabular-nums">{{ money(ag[k]) }}</p></div>
        </div>
      </div>
    </div>
    <FinChartCard class="mt-4" title="Purchases and payments" subtitle="Last 12 months" :table="{ columns: ['Month', 'Purchases', 'Payments'], rows: monthly.labels.map((l, i) => [l, monthly.purchases[i]!, monthly.paid[i]!]) }">
      <FinChart :labels="monthly.labels" :series="[{ name: 'Purchases invoiced', data: monthly.purchases, color: '#8A63C9' }, { name: 'Payments made', data: monthly.paid, color: '#0E9384' }]" :height="220" title="Purchases and payments" />
    </FinChartCard>
    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'invoices', label: 'Invoices', count: inv.length }, { id: 'payments', label: 'Payment history', count: payments.length }, { id: 'credit', label: 'Credit notes', count: cns.length }, { id: 'statement', label: 'Supplier statement' }]" />
      <FinDataTable v-if="tab === 'invoices'" :rows="inv" :columns="cols" row-key="id" :title="`${s.name} invoices`">
        <template #actions="{ row }"><button v-if="can('fin.ap.manage') && row.status !== 'Paid' && row.approval === 'Approved'" type="button" class="fin-btn-primary h-7 px-2 text-xs" @click="paying = row">Pay</button><span v-else class="text-xs text-fin-muted">—</span></template>
      </FinDataTable>
      <FinDataTable v-else-if="tab === 'payments'" :rows="payments" :columns="[{ key: 'day', label: 'Date', format: 'date' }, { key: 'id', label: 'Payment' }, { key: 'invoice', label: 'Invoice' }, { key: 'method', label: 'Method' }, { key: 'reference', label: 'Reference' }, { key: 'amount', label: 'Amount', format: 'money', total: true }]" row-key="id" :title="`${s.name} payment history`" />
      <FinDataTable v-else-if="tab === 'credit'" :rows="cns" :columns="[{ key: 'id', label: 'Credit note' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'reason', label: 'Reason' }, { key: 'net', label: 'Net', format: 'money', total: true }, { key: 'vat', label: 'VAT', format: 'money', total: true }, { key: 'amount', label: 'Amount', format: 'money', total: true }]" row-key="id" title="Credit notes" />
      <div v-else :class="{ 'print-area': printing }" class="overflow-x-auto">
        <div v-if="printing" class="mb-3"><p class="text-lg font-bold">Supplier statement – {{ s.name }}</p><p class="text-sm">HelaMart (Pvt) Ltd · as at {{ fdate(today()) }} · balance {{ money(balance) }}</p></div>
        <table class="w-full text-xs">
          <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="px-3 py-2">Date</th><th class="px-3 py-2">Document</th><th class="px-3 py-2">Details</th><th class="px-3 py-2 text-right">Debit</th><th class="px-3 py-2 text-right">Credit</th><th class="px-3 py-2 text-right">Balance owed</th></tr></thead>
          <tbody>
            <tr v-for="(l, i) in (printing ? statement : statement.slice(0, 80))" :key="i" class="border-t border-fin-line/70">
              <td class="px-3 py-1.5">{{ fdate(l.day) }}</td><td class="px-3 py-1.5">{{ l.doc }}</td><td class="px-3 py-1.5 text-fin-muted">{{ l.text }}</td>
              <td class="px-3 py-1.5 text-right tabular-nums">{{ l.debit ? money(l.debit) : '' }}</td><td class="px-3 py-1.5 text-right tabular-nums">{{ l.credit ? money(l.credit) : '' }}</td><td class="px-3 py-1.5 text-right font-semibold tabular-nums">{{ money(l.balance) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </FinCard>
    <FinPayInvoiceModal v-model="paying" />
  </div>
  <FinEmpty v-else title="Supplier not found"><NuxtLink to="/finance/suppliers" class="fin-btn-primary">Back to suppliers</NuxtLink></FinEmpty>
</template>
