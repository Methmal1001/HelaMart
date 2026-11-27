<script setup lang="ts">
import type { ArInvoice } from '~/lib/finance/receivables'
import type { Column } from '~/lib/finance/table'
import { branchName, customerById } from '~/data/finance/master'
import { AGING, aging } from '~/lib/finance/calc'
import { today } from '~/lib/finance/dates'
import { printArea } from '~/lib/finance/exporters'
import { fdate, money, r2 } from '~/lib/finance/format'
import { arInvoices } from '~/lib/finance/receivables'

definePageMeta({ layout: 'finance' })
const route = useRoute()
const fin = useFinance()
const can = useFinanceAccess().can
const ui = useFinanceUi()
const c = computed(() => customerById(String(route.params.id)))
useHead({ title: () => c.value?.name ?? 'Customer' })
watchEffect(() => (ui.crumb.value = c.value?.name ?? 'Customer'))

const inv = computed(() => {
  void fin.version.value
  return arInvoices(fin.ds.value, today()).filter((i) => i.customerId === c.value?.id)
})
const open = computed(() => inv.value.filter((i) => i.outstanding > 0.01))
const ag = computed(() => aging(open.value, (i) => i.due, (i) => i.outstanding, today()))
const out = computed(() => r2(open.value.reduce((s, i) => s + i.outstanding, 0)))
/** Account statement: invoices (debits) and receipts (credits) with a running balance. */
const statement = computed(() => {
  const lines: { day: string; doc: string; text: string; debit: number; credit: number; balance: number }[] = []
  const ev = [...inv.value.map((i) => ({ day: i.day, doc: i.id, text: `Invoice – order ${i.orderId}`, debit: i.amount, credit: 0 })), ...inv.value.filter((i) => i.paid > 0).map((i) => ({ day: i.paidDay ?? i.due, doc: `RCPT-${i.id.slice(4)}`, text: `Receipt against ${i.id}`, debit: 0, credit: i.paid }))].sort((a, b) => a.day.localeCompare(b.day))
  let bal = 0
  for (const e of ev) {
    bal = r2(bal + e.debit - e.credit)
    lines.push({ ...e, balance: bal })
  }
  return lines.reverse()
})
const printing = ref(false)
function print() {
  printing.value = true
  nextTick(() => {
    printArea(`Statement ${c.value?.name}`)
    printing.value = false
  })
}
const cols: Column<ArInvoice>[] = [
  { key: 'id', label: 'Invoice' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'due', label: 'Due', format: 'date' }, { key: 'amount', label: 'Amount', format: 'money', total: true },
  { key: 'paid', label: 'Received', format: 'money', total: true }, { key: 'outstanding', label: 'Outstanding', format: 'money', total: true }, { key: 'paidDay', label: 'Paid on', format: 'date' }, { key: 'status', label: 'Status', format: 'status' },
]
</script>

<template>
  <div v-if="c">
    <FinPageHeader :title="c.name" :description="`${c.id} · ${c.terms}-day credit terms · ${branchName(c.branch)} · ${c.email} · ${c.phone}`" icon="building">
      <NuxtLink to="/finance/receivables" class="fin-btn-ghost"><FinIcon name="arrow-left" :size="15" />Receivables</NuxtLink>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="print"><FinIcon name="printer" :size="15" />Print statement</button>
    </FinPageHeader>
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Outstanding" :value="money(out)" :note="`${open.length} open invoices`" />
      <FinStat label="Credit limit" :value="money(c.creditLimit)" />
      <FinStat label="Credit available" :value="money(c.creditLimit - out)" :tone="c.creditLimit - out < 0 ? 'bad' : 'good'" />
      <FinStat label="Lifetime invoiced" :value="money(inv.reduce((s, i) => s + i.amount, 0))" :note="`${inv.length} invoices`" />
      <FinStat label="Overdue" :value="money(open.filter((i) => i.due < today()).reduce((s, i) => s + i.outstanding, 0))" tone="bad" />
    </div>
    <FinCard class="mt-4" title="Ageing">
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div v-for="k in AGING" :key="k" class="rounded-lg bg-fin-bg p-3"><p class="text-[0.7rem] font-semibold text-fin-muted">{{ k }}</p><p class="font-bold tabular-nums">{{ money(ag[k]) }}</p></div>
      </div>
    </FinCard>
    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <FinCard title="Invoices & payment history"><FinDataTable :rows="inv" :columns="cols" row-key="id" :title="`${c.name} invoices`" clickable @row-click="(i) => ui.openOrder(i.orderId)" /></FinCard>
      <FinCard title="Account statement" subtitle="Running balance (most recent first)" :pad="false">
        <div :class="{ 'print-area': printing }" class="max-h-[40rem] overflow-auto">
          <div v-if="printing" class="p-4"><p class="text-lg font-bold">Statement of account – {{ c.name }}</p><p class="text-sm">HelaMart (Pvt) Ltd · as at {{ fdate(today()) }} · balance due {{ money(out) }}</p></div>
          <table class="w-full text-xs">
            <thead class="sticky top-0 bg-fin-bg text-left text-fin-muted"><tr><th class="px-4 py-2">Date</th><th class="px-2 py-2">Document</th><th class="px-2 py-2">Details</th><th class="px-2 py-2 text-right">Debit</th><th class="px-2 py-2 text-right">Credit</th><th class="px-4 py-2 text-right">Balance</th></tr></thead>
            <tbody>
              <tr v-for="(l, i) in (printing ? statement : statement.slice(0, 60))" :key="i" class="border-t border-fin-line/70">
                <td class="px-4 py-1.5">{{ fdate(l.day) }}</td><td class="px-2 py-1.5">{{ l.doc }}</td><td class="px-2 py-1.5 text-fin-muted">{{ l.text }}</td>
                <td class="px-2 py-1.5 text-right tabular-nums">{{ l.debit ? money(l.debit) : '' }}</td><td class="px-2 py-1.5 text-right tabular-nums">{{ l.credit ? money(l.credit) : '' }}</td><td class="px-4 py-1.5 text-right font-semibold tabular-nums">{{ money(l.balance) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </FinCard>
    </div>
  </div>
  <FinEmpty v-else title="Customer not found" body="Only corporate customers on credit terms have receivable accounts."><NuxtLink to="/finance/receivables" class="fin-btn-primary">Back to receivables</NuxtLink></FinEmpty>
</template>
