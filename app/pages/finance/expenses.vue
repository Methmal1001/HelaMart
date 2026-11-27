<script setup lang="ts">
import type { Expense } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { BRANCHES, DEPARTMENTS, EXPENSE_CATEGORIES } from '~/data/finance/master'
import { buckets, inRange } from '~/lib/finance/calc'
import { addMonths, today } from '~/lib/finance/dates'
import { change, changePct, fdate, money, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Expenses Management' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const route = useRoute()
const r = computed(() => f.range.value)
const all = computed(() => fin.ds.value.expenses.slice())
const inPeriod = computed(() => all.value.filter((e) => inRange(e.day, r.value)))
const booked = (l: Expense[]) => l.filter((e) => e.status === 'Paid' || e.status === 'Approved')
const sum = (l: Expense[], k: 'amount' | 'total' = 'amount') => r2(l.reduce((s, e) => s + e[k], 0))
const prevPeriod = computed(() => all.value.filter((e) => inRange(e.day, f.previous.value)))
const purchases = computed(() => r2(fin.ds.value.invoices.filter((i) => inRange(i.day, r.value)).reduce((s, i) => s + i.net, 0)))

const categoryReport = computed(() => EXPENSE_CATEGORIES.map((c) => {
  if (c.name === 'Product Purchasing') return { name: c.name, account: c.account, current: purchases.value, previous: r2(fin.ds.value.invoices.filter((i) => inRange(i.day, f.previous.value)).reduce((s, i) => s + i.net, 0)), count: fin.ds.value.invoices.filter((i) => inRange(i.day, r.value)).length, note: 'Inventory — via Accounts Payable' }
  const cur = booked(inPeriod.value.filter((e) => e.category === c.name))
  const prev = booked(prevPeriod.value.filter((e) => e.category === c.name))
  return { name: c.name, account: c.account, current: sum(cur), previous: sum(prev), count: cur.length, note: c.note ? 'System generated' : '' }
}).map((x) => ({ ...x, change: changePct(x.current, x.previous) })))
const opexTotal = computed(() => r2(categoryReport.value.filter((c) => c.name !== 'Product Purchasing').reduce((s, c) => s + c.current, 0)))

// Monthly comparison — last 6 months, top 4 categories + other.
const monthly = computed(() => {
  const bs = buckets({ from: addMonths(`${today().slice(0, 7)}-01`, -5), to: today() }, 'month')
  const top = [...categoryReport.value].filter((c) => c.name !== 'Product Purchasing').sort((a, b) => b.current - a.current).slice(0, 4).map((c) => c.name)
  const series = top.map((name) => ({ name, data: bs.map((b) => sum(booked(all.value.filter((e) => e.category === name && e.day >= b.from && e.day <= b.to)))) }))
  series.push({ name: 'Other', data: bs.map((b) => sum(booked(all.value.filter((e) => !top.includes(e.category) && e.day >= b.from && e.day <= b.to)))) })
  return { labels: bs.map((b) => b.label), series }
})
const vendors = computed(() => {
  const m = new Map<string, number>()
  for (const e of booked(inPeriod.value)) m.set(e.vendor, (m.get(e.vendor) ?? 0) + e.total)
  return [...m.entries()].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value)
})
const pending = computed(() => all.value.filter((e) => e.status === 'Pending'))
const unpaid = computed(() => all.value.filter((e) => e.status === 'Approved'))
const recurring = computed(() => {
  const seen = new Map<string, Expense>()
  for (const e of all.value) if (e.recurring && !seen.has(`${e.vendor}|${e.description}`)) seen.set(`${e.vendor}|${e.description}`, e)
  return [...seen.values()]
})
const tab = ref('all')
const cols: Column<Expense>[] = [
  { key: 'id', label: 'Expense ID' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'category', label: 'Category' }, { key: 'vendor', label: 'Vendor' }, { key: 'description', label: 'Description', hidden: true },
  { key: 'department', label: 'Department' }, { key: 'branch', label: 'Branch', value: (e) => (e.branch === 'HO' ? 'Head office' : BRANCHES.find((b) => b.id === e.branch)?.name ?? e.branch), hidden: true },
  { key: 'amount', label: 'Amount', format: 'money', total: true }, { key: 'tax', label: 'VAT', format: 'money', total: true }, { key: 'total', label: 'Total', format: 'money', total: true },
  { key: 'method', label: 'Method', hidden: true }, { key: 'recurring', label: 'Recurring', value: (e) => (e.recurring ? 'Recurring' : 'One-off'), hidden: true }, { key: 'status', label: 'Status', format: 'status' },
]
const filters = [
  { key: 'category', label: 'Category', options: EXPENSE_CATEGORIES.filter((c) => c.name !== 'Product Purchasing').map((c) => c.name) },
  { key: 'status', label: 'Status', options: ['Pending', 'Approved', 'Paid', 'Rejected'] },
  { key: 'department', label: 'Department', options: DEPARTMENTS },
]

const formOpen = ref(false)
const current = ref<Expense | null>(null)
const detailOpen = computed({ get: () => !!current.value, set: (v) => !v && (current.value = null) })
onMounted(() => {
  const id = route.query.open
  if (id) current.value = all.value.find((e) => e.id === id) ?? null
})
async function decide(ok: boolean) {
  const e = current.value
  if (!e) return
  const reason = ok ? '' : await ui.confirm({ title: `Reject ${e.id}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'Reason', required: true, placeholder: 'e.g. No supporting invoice attached' } })
  if (reason === false) return
  if (fin.decideExpense(e.id, ok, reason)) ui.toast(ok ? `Expense ${e.id} approved` : `Expense ${e.id} rejected`)
  else ui.error(`Your role (${fin.role.value}) can't approve expenses of this size`)
}
function pay() {
  if (!current.value) return
  fin.payExpense(current.value.id)
  ui.toast(`Expense ${current.value.id} paid`)
}
</script>

<template>
  <div>
    <FinPageHeader title="Expenses Management" description="Operating expenses by category, vendor and department — recorded, approved, paid and compared month on month." icon="receipt">
      <button v-if="can('fin.expenses.manage')" type="button" class="fin-btn-primary" data-testid="new-expense" @click="formOpen = true"><FinIcon name="plus" :size="15" />Record expense</button>
    </FinPageHeader>
    <FinDateFilter class="mb-5" />
    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Operating expenses" :value="money(opexTotal)" :note="`${change(changePct(opexTotal, sum(booked(prevPeriod))))} vs previous`" />
      <FinStat label="Pending approval" :value="money(sum(pending, 'total'))" :note="`${pending.length} claims`" tone="warn" />
      <FinStat label="Approved, unpaid" :value="money(sum(unpaid, 'total'))" :note="`${unpaid.length} to pay`" />
      <FinStat label="Paid in period" :value="money(sum(inPeriod.filter((e) => e.status === 'Paid'), 'total'))" tone="good" />
      <FinStat label="Recurring commitments" :value="money(recurring.reduce((s, e) => s + e.total, 0))" :note="`${recurring.length} monthly items`" />
      <FinStat label="Stock purchases (AP)" :value="money(purchases)" note="Inventory, not expense" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinChartCard class="xl:col-span-2" title="Monthly expense comparison" subtitle="Last six months · top categories" :table="{ columns: ['Month', ...monthly.series.map((s) => s.name)], rows: monthly.labels.map((l, i) => [l, ...monthly.series.map((s) => s.data[i]!)]) }">
        <FinChart stacked :labels="monthly.labels" :series="monthly.series" title="Monthly expenses by category" />
      </FinChartCard>
      <FinCard title="Top vendors" subtitle="Approved and paid in the period"><FinBarList :rows="vendors" :limit="8" color="#0E9384" /></FinCard>
    </div>

    <FinCard class="mt-4" title="Expense category report" :subtitle="`${f.rangeText.value} vs ${f.previousText.value}`" :pad="false">
      <div class="overflow-x-auto">
        <table class="w-full min-w-max text-xs">
          <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="px-4 py-2">Category</th><th class="px-3 py-2">Account</th><th class="px-3 py-2 text-right">Entries</th><th class="px-3 py-2 text-right">This period</th><th class="px-3 py-2 text-right">Previous</th><th class="px-4 py-2 text-right">Change</th></tr></thead>
          <tbody>
            <tr v-for="c in categoryReport" :key="c.name" class="border-t border-fin-line/70" :class="c.name === 'Product Purchasing' ? 'bg-fin-bg/50 text-fin-muted' : ''">
              <td class="px-4 py-2"><span class="font-semibold" :class="c.name === 'Product Purchasing' ? '' : 'text-fin-ink'">{{ c.name }}</span><span v-if="c.note" class="ml-2 text-[0.68rem] text-fin-muted">{{ c.note }}</span></td>
              <td class="px-3 py-2">{{ c.account }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ c.count }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ money(c.current) }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ money(c.previous) }}</td>
              <td class="px-4 py-2 text-right tabular-nums" :class="(c.change ?? 0) > 10 ? 'text-fin-bad' : (c.change ?? 0) < -5 ? 'text-fin-good' : ''">{{ change(c.change) }}</td>
            </tr>
            <tr class="border-t-2 border-fin-line font-bold"><td class="px-4 py-2" colspan="3">Operating expenses (excl. stock purchases)</td><td class="px-3 py-2 text-right tabular-nums">{{ money(opexTotal) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ money(categoryReport.filter((c) => c.name !== 'Product Purchasing').reduce((s, c) => s + c.previous, 0)) }}</td><td /></tr>
          </tbody>
        </table>
      </div>
    </FinCard>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'all', label: 'Expense history', count: inPeriod.length }, { id: 'pending', label: 'Pending approval', count: pending.length }, { id: 'unpaid', label: 'Approved – to pay', count: unpaid.length }, { id: 'recurring', label: 'Recurring', count: recurring.length }]" />
      <FinDataTable :rows="tab === 'all' ? inPeriod : tab === 'pending' ? pending : tab === 'unpaid' ? unpaid : recurring" :columns="cols" :filters="filters" row-key="id" title="Expenses" clickable @row-click="(e) => (current = e)">
        <template #cell-attachments="{ row }">{{ row.attachments.length }}</template>
        <template #actions="{ row }"><button type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="current = row">{{ row.status === 'Pending' ? 'Review' : row.status === 'Approved' ? 'Pay' : 'View' }}</button></template>
      </FinDataTable>
    </FinCard>

    <FinExpenseForm v-model="formOpen" @saved="(e) => (current = e)" />

    <FinModal v-model="detailOpen" :title="current ? `Expense ${current.id}` : ''" :subtitle="current ? `${current.category} · ${fdate(current.day)}` : ''">
      <template v-if="current">
        <div class="mb-3 flex flex-wrap gap-2"><FinBadge :status="current.status" size="md" /><span v-if="current.recurring" class="chip bg-fin-teal-50 text-fin-teal">Recurring</span><span v-if="current.system" class="chip bg-fin-bg text-fin-muted">System generated</span></div>
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div><dt class="text-xs text-fin-muted">Vendor</dt><dd class="font-semibold">{{ current.vendor }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Department</dt><dd class="font-semibold">{{ current.department }}</dd></div>
          <div class="col-span-2"><dt class="text-xs text-fin-muted">Description</dt><dd>{{ current.description }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Amount / VAT</dt><dd class="font-semibold tabular-nums">{{ money(current.amount) }} + {{ money(current.tax) }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Total</dt><dd class="font-bold tabular-nums">{{ money(current.total) }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Method</dt><dd>{{ current.method }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Paid</dt><dd>{{ fdate(current.paidDay) }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Submitted by</dt><dd>{{ current.submittedBy }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Decided by</dt><dd>{{ current.approvedBy ?? '—' }}</dd></div>
          <div v-if="current.rejectionReason" class="col-span-2"><dt class="text-xs text-fin-muted">Rejection reason</dt><dd class="text-fin-bad">{{ current.rejectionReason }}</dd></div>
        </dl>
        <p class="mt-4 mb-1 text-xs font-bold text-fin-muted uppercase">Attachments</p>
        <ul class="flex flex-wrap gap-1.5"><li v-for="a in current.attachments" :key="a" class="chip bg-fin-bg text-fin-ink"><FinIcon name="paperclip" :size="12" />{{ a }}</li><li v-if="!current.attachments.length" class="text-xs text-fin-muted">None</li></ul>
      </template>
      <template #footer>
        <template v-if="current?.status === 'Pending'">
          <button type="button" class="fin-btn-ghost text-fin-bad" :disabled="!fin.mayApprove('Expense', current.id, current.total)" @click="decide(false)">Reject</button>
          <button type="button" class="fin-btn-teal" :disabled="!fin.mayApprove('Expense', current.id, current.total)" data-testid="expense-approve" @click="decide(true)">Approve</button>
        </template>
        <button v-else-if="current?.status === 'Approved' && can('fin.expenses.manage')" type="button" class="fin-btn-primary" @click="pay">Pay now</button>
        <button v-else type="button" class="fin-btn-ghost" @click="current = null">Close</button>
      </template>
    </FinModal>
  </div>
</template>
