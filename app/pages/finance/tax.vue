<script setup lang="ts">
import type { TaxCategory } from '~/types/finance'
import { CATEGORIES, supplierById } from '~/data/finance/master'
import { isBookedRefund } from '~/data/finance/banking'
import { returnDay } from '~/data/finance/ledger'
import { inRange } from '~/lib/finance/calc'
import { addMonths, eachMonth, monthEnd, today } from '~/lib/finance/dates'
import { fdate, fmonth, money, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Tax Management' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
// A getter (not a computed) so every read tracks the data version.
const d = { get value() { return fin.ds.value } }

function vatFor(from: string, to: string) {
  const rr = { from, to }
  const output = d.value.orders.filter((o) => o.recognized && inRange(o.day, rr)).reduce((s, o) => s + o.tax, 0)
  const outReturns = d.value.refunds.filter((x) => isBookedRefund(x) && inRange(returnDay(x), rr)).reduce((s, x) => s + x.tax, 0)
  const inPurch = d.value.invoices.filter((i) => inRange(i.day, rr)).reduce((s, i) => s + i.vat, 0)
  const inCn = d.value.creditNotes.filter((c) => inRange(c.day, rr)).reduce((s, c) => s + c.vat, 0)
  const inExp = d.value.expenses.filter((e) => !e.system && (e.status === 'Paid' || e.status === 'Approved') && inRange(e.day, rr)).reduce((s, e) => s + e.tax, 0)
  const taxable = d.value.orders.filter((o) => o.recognized && inRange(o.day, rr)).reduce((s, o) => s + o.lines.filter((l) => l.vatRate).reduce((t, l) => t + l.amount * (o.gross ? 1 - o.discount / o.gross : 1), 0), 0)
  const exempt = d.value.orders.filter((o) => o.recognized && inRange(o.day, rr)).reduce((s, o) => s + o.lines.filter((l) => !l.vatRate).reduce((t, l) => t + l.amount * (o.gross ? 1 - o.discount / o.gross : 1), 0), 0)
  const outputNet = r2(output - outReturns)
  const input = r2(inPurch - inCn + inExp)
  return { output: r2(output), outReturns: r2(outReturns), outputNet, inPurch: r2(inPurch), inCn: r2(inCn), inExp: r2(inExp), input, net: r2(outputNet - input), taxable: r2(taxable), exempt: r2(exempt) }
}
const vat = computed(() => vatFor(r.value.from, r.value.to))
const periods = computed(() => eachMonth(addMonths(`${today().slice(0, 7)}-01`, -11), today()).reverse().map((mk) => {
  const from = `${mk}-01`
  const to = monthEnd(from)
  const v = vatFor(from, to > today() ? today() : to)
  const paid = d.value.bankTxns.find((t) => t.type === 'Tax Payment' && t.reference === `VAT-${mk}`)
  const due = `${addMonths(from, 1).slice(0, 7)}-20`
  return { mk, period: fmonth(mk), ...v, due, paid: paid?.outflow ?? 0, paidDay: paid?.day ?? null, status: to >= today() ? 'Open' : paid ? 'Paid' : v.net <= 0 ? 'Completed' : due < today() ? 'Overdue' : 'Pending' }
}))
const history = computed(() => {
  const rows: { day: string; type: string; ref: string; party: string; base: number; tax: number; direction: 'Output' | 'Input' }[] = []
  const byDay = new Map<string, { base: number; tax: number }>()
  for (const o of d.value.orders) {
    if (!o.recognized || !inRange(o.day, r.value) || !o.tax) continue
    const e = byDay.get(o.day) ?? { base: 0, tax: 0 }
    e.tax += o.tax
    e.base += o.lines.filter((l) => l.vatRate).reduce((t, l) => t + l.amount * (o.gross ? 1 - o.discount / o.gross : 1), 0)
    byDay.set(o.day, e)
  }
  for (const [day, e] of byDay) rows.push({ day, type: 'Sales (daily total)', ref: `SALES-${day}`, party: 'Customers', base: r2(e.base), tax: r2(e.tax), direction: 'Output' })
  for (const x of d.value.refunds) if (isBookedRefund(x) && x.tax && inRange(returnDay(x), r.value)) rows.push({ day: returnDay(x), type: 'Sales return', ref: x.id, party: x.customer, base: -x.net, tax: -x.tax, direction: 'Output' })
  for (const i of d.value.invoices) if (i.vat && inRange(i.day, r.value)) rows.push({ day: i.day, type: 'Purchase invoice', ref: i.number, party: supplierById(i.supplierId)?.name ?? '', base: i.net, tax: i.vat, direction: 'Input' })
  for (const c of d.value.creditNotes) if (c.vat && inRange(c.day, r.value)) rows.push({ day: c.day, type: 'Supplier credit note', ref: c.id, party: supplierById(c.supplierId)?.name ?? '', base: -c.net, tax: -c.vat, direction: 'Input' })
  for (const e of d.value.expenses) if (!e.system && e.tax && (e.status === 'Paid' || e.status === 'Approved') && inRange(e.day, r.value)) rows.push({ day: e.day, type: 'Expense', ref: e.id, party: e.vendor, base: e.amount, tax: e.tax, direction: 'Input' })
  return rows.sort((a, b) => b.day.localeCompare(a.day))
})

// ---- configuration (rates are settings, not constants)
const taxes = ref<TaxCategory[]>([])
watchEffect(() => (taxes.value = fin.settings.value.taxes.map((t) => ({ ...t }))))
const dirty = computed(() => JSON.stringify(taxes.value) !== JSON.stringify(fin.settings.value.taxes))
async function saveTaxes() {
  if (!can('fin.tax.manage')) return
  if (taxes.value.some((t) => !(t.rate >= 0 && t.rate <= 100))) return ui.error('Rates must be between 0 and 100%')
  const ok = await ui.confirm({ title: 'Save tax configuration?', body: 'New rates apply to new transactions and the calculator. Posted transactions keep the rate charged at the time.', confirmLabel: 'Save' })
  if (ok === false) return
  fin.saveSettings({ ...fin.settings.value, taxes: taxes.value }, 'taxes')
  ui.toast('Tax configuration saved')
}

// ---- calculator
const calcAmount = ref(10000)
const calcRate = ref(fin.settings.value.taxes.find((t) => t.kind === 'Standard')?.rate ?? 0)
const calcMode = ref<'exclusive' | 'inclusive'>('exclusive')
const calcOut = computed(() => {
  const a = calcAmount.value || 0
  const rate = (calcRate.value || 0) / 100
  if (calcMode.value === 'exclusive') return { net: r2(a), tax: r2(a * rate), gross: r2(a * (1 + rate)) }
  const net = a / (1 + rate)
  return { net: r2(net), tax: r2(a - net), gross: r2(a) }
})

// ---- adjustment
const adjOpen = ref(false)
const adj = ref({ amount: 0, direction: 'increase' as 'increase' | 'decrease', reason: '' })
function saveAdj() {
  if (!(adj.value.amount > 0) || !adj.value.reason.trim()) return ui.error('Enter an amount and a reason')
  fin.taxAdjustment(adj.value.amount, adj.value.direction, adj.value.reason.trim())
  ui.toast(`VAT adjustment of ${money(adj.value.amount)} posted`)
  adjOpen.value = false
  adj.value = { amount: 0, direction: 'increase', reason: '' }
}
const tab = ref('periods')
</script>

<template>
  <div>
    <FinPageHeader title="Tax Management" description="VAT on sales and purchases for a Sri Lankan supermarket. Rates are configurable — confirm them against current regulations before filing." icon="percent">
      <button v-if="can('fin.tax.manage')" type="button" class="fin-btn-ghost" @click="adjOpen = true"><FinIcon name="sliders" :size="15" />Tax adjustment</button>
      <NuxtLink :to="{ path: '/finance/reports', query: { report: 'vat-summary' } }" class="fin-btn-primary"><FinIcon name="file-text" :size="15" />Generate VAT report</NuxtLink>
    </FinPageHeader>
    <FinDateFilter class="mb-5" />

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Taxable sales" :value="money(vat.taxable)" note="Standard-rated, net of discounts" />
      <FinStat label="Exempt sales" :value="money(vat.exempt)" note="Fresh food, rice, dairy…" />
      <FinStat label="Output VAT (net)" :value="money(vat.outputNet)" :note="`${money(vat.output)} less ${money(vat.outReturns)} on returns`" />
      <FinStat label="Input VAT" :value="money(vat.input)" :note="`Purchases ${money(vat.inPurch - vat.inCn)} · expenses ${money(vat.inExp)}`" />
      <FinStat label="Net VAT for period" :value="money(vat.net)" :note="vat.net >= 0 ? 'Payable to tax authority' : 'Refundable / carried forward'" :tone="vat.net >= 0 ? 'warn' : 'good'" />
      <FinStat label="Next VAT due" :value="fdate(periods.find((p) => p.status === 'Pending')?.due ?? periods[0]?.due)" :note="money(periods.find((p) => p.status === 'Pending')?.net ?? 0)" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinCard class="xl:col-span-2" title="VAT liability summary" :subtitle="f.rangeText.value">
        <dl class="space-y-1.5 text-sm tabular-nums">
          <div class="flex justify-between"><dt>Output tax collected on sales</dt><dd>{{ money(vat.output) }}</dd></div>
          <div class="flex justify-between text-fin-muted"><dt class="pl-4">Less: output tax reversed on returns</dt><dd>({{ money(vat.outReturns) }})</dd></div>
          <div class="flex justify-between border-t border-fin-line pt-1.5 font-semibold"><dt>Net output tax</dt><dd>{{ money(vat.outputNet) }}</dd></div>
          <div class="flex justify-between"><dt>Input tax paid on stock purchases</dt><dd>{{ money(vat.inPurch) }}</dd></div>
          <div class="flex justify-between text-fin-muted"><dt class="pl-4">Less: input tax on supplier credit notes</dt><dd>({{ money(vat.inCn) }})</dd></div>
          <div class="flex justify-between"><dt>Input tax on operating expenses</dt><dd>{{ money(vat.inExp) }}</dd></div>
          <div class="flex justify-between border-t border-fin-line pt-1.5 font-semibold"><dt>Total input tax</dt><dd>{{ money(vat.input) }}</dd></div>
          <div class="flex justify-between border-t-2 border-fin-ink pt-2 text-base font-bold"><dt>Net VAT {{ vat.net >= 0 ? 'payable' : 'refundable' }}</dt><dd>{{ money(Math.abs(vat.net)) }}</dd></div>
        </dl>
      </FinCard>
      <FinCard title="VAT calculator" subtitle="Tax-exclusive and tax-inclusive">
        <div class="flex gap-1 rounded-lg border border-fin-line p-1 text-xs font-semibold">
          <button type="button" class="h-7 flex-1 rounded-md" :class="calcMode === 'exclusive' ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="calcMode = 'exclusive'">Price excludes VAT</button>
          <button type="button" class="h-7 flex-1 rounded-md" :class="calcMode === 'inclusive' ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="calcMode = 'inclusive'">Price includes VAT</button>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-2">
          <label><span class="fin-label">Amount (LKR)</span><input v-model.number="calcAmount" type="number" min="0" class="fin-field" data-testid="vat-calc-amount"></label>
          <label><span class="fin-label">Rate (%)</span><input v-model.number="calcRate" type="number" min="0" max="100" step="0.5" class="fin-field"></label>
        </div>
        <dl class="mt-3 space-y-1 rounded-lg bg-fin-bg p-3 text-sm tabular-nums">
          <div class="flex justify-between"><dt>Net (excl. VAT)</dt><dd>{{ money(calcOut.net) }}</dd></div>
          <div class="flex justify-between"><dt>VAT</dt><dd>{{ money(calcOut.tax) }}</dd></div>
          <div class="flex justify-between border-t border-fin-line pt-1 font-bold"><dt>Gross (incl. VAT)</dt><dd data-testid="vat-calc-gross">{{ money(calcOut.gross) }}</dd></div>
        </dl>
        <p class="mt-2 text-[0.7rem] text-fin-muted">{{ calcMode === 'inclusive' ? 'VAT = gross × rate ÷ (100 + rate)' : 'VAT = net × rate ÷ 100' }}</p>
      </FinCard>
    </div>

    <FinCard class="mt-4" title="Tax configuration" subtitle="Applicable tax categories and rates">
      <template #actions><button v-if="can('fin.tax.manage')" type="button" class="fin-btn-primary h-8 text-xs" :disabled="!dirty" @click="saveTaxes">Save changes</button></template>
      <div class="overflow-x-auto">
        <table class="w-full min-w-max text-sm">
          <thead class="text-left text-xs text-fin-muted"><tr><th class="pb-2">Code</th><th class="pb-2">Tax category</th><th class="pb-2">Type</th><th class="pb-2">Rate (%)</th><th class="pb-2">Applies to</th></tr></thead>
          <tbody>
            <tr v-for="t in taxes" :key="t.id" class="border-t border-fin-line/70">
              <td class="py-2 pr-3 font-semibold">{{ t.id }}</td>
              <td class="py-2 pr-3"><input v-model="t.name" type="text" class="fin-field h-8 min-w-[12rem]"></td>
              <td class="py-2 pr-3">{{ t.kind }}</td>
              <td class="py-2 pr-3"><input v-model.number="t.rate" type="number" min="0" max="100" step="0.5" class="fin-field h-8 w-24 text-right" :disabled="t.kind !== 'Standard'" :aria-label="`${t.name} rate`"></td>
              <td class="py-2 text-xs text-fin-muted">{{ t.appliesTo }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-xs text-fin-muted">Category mapping: {{ CATEGORIES.filter((c) => c.vat === 'Standard').length }} product categories standard-rated, {{ CATEGORIES.filter((c) => c.vat === 'Exempt').length }} exempt. Sample data was generated at the standard rate in force when each sale was made.</p>
    </FinCard>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'periods', label: 'Tax period reports', count: periods.length }, { id: 'history', label: 'Tax transaction history', count: history.length }]" />
      <FinDataTable v-if="tab === 'periods'" :rows="periods" :columns="[{ key: 'period', label: 'VAT period' }, { key: 'taxable', label: 'Taxable sales', format: 'money', total: true }, { key: 'outputNet', label: 'Output tax', format: 'money', total: true }, { key: 'input', label: 'Input tax', format: 'money', total: true }, { key: 'net', label: 'Net VAT', format: 'money', total: true }, { key: 'due', label: 'Due date', format: 'date' }, { key: 'paid', label: 'Paid', format: 'money', total: true }, { key: 'paidDay', label: 'Paid on', format: 'date' }, { key: 'status', label: 'Status', format: 'status' }]" row-key="mk" title="VAT period reports" />
      <FinDataTable v-else :rows="history" :columns="[{ key: 'day', label: 'Date', format: 'date' }, { key: 'direction', label: 'Output / input' }, { key: 'type', label: 'Transaction' }, { key: 'ref', label: 'Reference' }, { key: 'party', label: 'Counterparty' }, { key: 'base', label: 'Taxable amount', format: 'money', total: true }, { key: 'tax', label: 'VAT', format: 'money', total: true }]" :filters="[{ key: 'direction', label: 'Direction', options: ['Output', 'Input'] }, { key: 'type', label: 'Type', options: ['Sales (daily total)', 'Sales return', 'Purchase invoice', 'Supplier credit note', 'Expense'] }]" row-key="ref" title="Tax transaction history" />
    </FinCard>

    <FinModal v-model="adjOpen" title="VAT adjustment" subtitle="Posts to VAT payable (2220) against other operational expenses" size="sm">
      <div class="grid gap-3">
        <div class="flex gap-1 rounded-lg border border-fin-line p-1 text-xs font-semibold">
          <button type="button" class="h-7 flex-1 rounded-md" :class="adj.direction === 'increase' ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="adj.direction = 'increase'">Increase liability</button>
          <button type="button" class="h-7 flex-1 rounded-md" :class="adj.direction === 'decrease' ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="adj.direction = 'decrease'">Decrease liability</button>
        </div>
        <label><span class="fin-label">Amount (LKR)</span><input v-model.number="adj.amount" type="number" min="0" step="0.01" class="fin-field"></label>
        <label><span class="fin-label">Reason</span><input v-model="adj.reason" type="text" class="fin-field" placeholder="e.g. Prior-period input tax disallowed"></label>
      </div>
      <template #footer><button type="button" class="fin-btn-ghost" @click="adjOpen = false">Cancel</button><button type="button" class="fin-btn-primary" @click="saveAdj">Post adjustment</button></template>
    </FinModal>
  </div>
</template>
