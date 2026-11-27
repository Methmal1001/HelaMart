<script setup lang="ts">
import { BANK_ACCOUNTS, SUPPLIERS } from '~/data/finance/master'
import { buckets } from '~/lib/finance/calc'
import { addDays, addMonths, diffDays, monthStart, today } from '~/lib/finance/dates'
import { exportXlsx } from '~/lib/finance/exporters'
import { fdate, fdatetime, money, pct } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Finance Overview' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()

// Brief loading state when the period changes, so the update is visible.
const busy = ref(false)
let t: ReturnType<typeof setTimeout> | undefined
watch(() => [f.range.value.from, f.range.value.to], () => {
  busy.value = true
  clearTimeout(t)
  t = setTimeout(() => (busy.value = false), 280)
})

const r = computed(() => f.range.value)
const kpis = computed(() => calc.kpis(r.value, f.previous.value))
const chartBuckets = computed(() => (r.value.from === r.value.to ? buckets({ from: addDays(r.value.to, -13), to: r.value.to }, 'day') : buckets(r.value)))
const pnlSeries = computed(() => chartBuckets.value.map((b) => calc.pnl(b)))
const labels = computed(() => chartBuckets.value.map((b) => b.label))

const monthly = computed(() => {
  const spanMonths = diffDays(r.value.from, r.value.to) > 75
  const range = spanMonths ? r.value : { from: addMonths(monthStart(r.value.to), -11), to: r.value.to }
  const bs = buckets(range, 'month')
  const p = bs.map((b) => calc.pnl(b))
  return { labels: bs.map((b) => b.label), netSales: p.map((x) => x.netSales), gross: p.map((x) => x.grossProfit), net: p.map((x) => x.netProfit), note: spanMonths ? 'Selected period' : 'Last 12 months to the selected date' }
})
const methods = computed(() => calc.byMethod(r.value))
const types = computed(() => calc.byOrderType(r.value))
const cats = computed(() => calc.byCategory(r.value))
const cash = computed(() => calc.cashFlow(r.value))
const cod = computed(() => calc.cod(r.value))
const success = computed(() => {
  const s = calc.cardSuccess(r.value)
  return [{ label: 'Successful', value: s.n - s.failed }, { label: 'Failed', value: s.failed }]
})
const successSeries = computed(() => chartBuckets.value.map((b) => calc.cardSuccess(b)))

// ---- sections
// A getter (not a computed) so every read tracks the data version.
const d = { get value() { return fin.ds.value } }
const recentTxns = computed(() => d.value.bankTxns.slice(0, 7))
const latestPayments = computed(() => d.value.payments.slice(0, 7))
const pendingRefunds = computed(() => d.value.refunds.filter((x) => x.approval === 'Pending').slice(0, 6))
const supplierDue = computed(() => d.value.invoices.filter((i) => i.status !== 'Paid').sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6))
const unreconciled = computed(() => d.value.bankTxns.filter((x) => !x.reconciled && x.accountId.startsWith('BA')))
const activities = computed(() => d.value.audit.slice(0, 7))
const upcoming = computed(() => {
  const end = addDays(today(), 21)
  const items: { day: string; title: string; amount: number; kind: string; link: string }[] = []
  for (const i of d.value.invoices) if (i.status !== 'Paid' && i.due >= today() && i.due <= end) items.push({ day: i.due, title: `${SUPPLIERS.find((s) => s.id === i.supplierId)?.name} · ${i.number}`, amount: i.amount - i.credited - i.paid, kind: 'Supplier invoice', link: `/finance/suppliers/${i.supplierId}` })
  const next25 = Number(today().slice(8)) <= 25 ? `${today().slice(0, 7)}-25` : `${addMonths(monthStart(today()), 1).slice(0, 7)}-25`
  const lastLoan = d.value.loan[d.value.loan.length - 1]
  if (lastLoan) items.push({ day: next25, title: 'Term loan instalment – Hela Commercial Bank', amount: lastLoan.principal + lastLoan.interest, kind: 'Loan', link: '/finance/bank-cash' })
  items.push({ day: next25, title: 'Monthly payroll – all branches & head office', amount: d.value.expenses.filter((e) => e.category === 'Employee Salaries').slice(0, 5).reduce((s, e) => s + e.total, 0), kind: 'Payroll', link: '/finance/expenses' })
  const vatDay = Number(today().slice(8)) <= 20 ? `${today().slice(0, 7)}-20` : `${addMonths(monthStart(today()), 1).slice(0, 7)}-20`
  items.push({ day: vatDay, title: 'VAT return & payment', amount: Math.max(0, -calc.balance(['2220'], today())), kind: 'Tax', link: '/finance/tax' })
  return items.sort((a, b) => a.day.localeCompare(b.day)).slice(0, 8)
})
const acctName = (id: string) => BANK_ACCOUNTS.find((b) => b.id === id)?.name ?? id

function exportSummary() {
  exportXlsx({
    title: 'Finance overview',
    subtitle: `${f.rangeText.value} compared with ${f.previousText.value}`,
    columns: [{ key: 'label', label: 'KPI' }, { key: 'value', label: 'Current', kind: 'money' }, { key: 'prev', label: 'Previous', kind: 'money' }, { key: 'change', label: 'Change %', kind: 'number' }],
    rows: kpis.value.map((k) => ({ label: k.label + (k.format === 'percent' ? ' (%)' : ''), value: k.value, prev: k.prev, change: k.change === null ? '' : Number(k.change.toFixed(1)) })),
  })
  fin.logExport('Finance overview', 'Excel')
  ui.toast('Overview exported to Excel')
}
function refresh() {
  busy.value = true
  setTimeout(() => {
    busy.value = false
    ui.info(`Figures refreshed · ${fdatetime(Date.now())}`)
  }, 500)
}
</script>

<template>
  <div>
    <FinPageHeader title="Finance Overview" description="Revenue, profit, cash and obligations across all HelaMart branches. Every figure follows the period you choose." icon="dashboard">
      <button type="button" class="fin-btn-ghost" @click="refresh"><FinIcon name="refresh" :size="15" />Refresh</button>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="exportSummary"><FinIcon name="download" :size="15" />Export summary</button>
    </FinPageHeader>
    <FinDateFilter class="mb-5" />

    <section class="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5" aria-label="Key figures">
      <FinKpiCard v-for="k in kpis" :key="k.id" :kpi="k" :loading="busy" />
    </section>

    <div class="mt-5 grid gap-4 xl:grid-cols-3">
      <FinChartCard class="xl:col-span-2" title="Revenue vs Expenses" subtitle="Total revenue against COGS plus operating expenses" :table="{ columns: ['Period', 'Revenue', 'Expenses', 'Net profit'], rows: labels.map((l, i) => [l, pnlSeries[i]!.totalRevenue, pnlSeries[i]!.totalExpenses, pnlSeries[i]!.netProfit]) }">
        <FinChart :labels="labels" :series="[{ name: 'Total revenue', data: pnlSeries.map((p) => p.totalRevenue) }, { name: 'Total expenses', data: pnlSeries.map((p) => p.totalExpenses) }]" title="Revenue vs expenses" />
      </FinChartCard>
      <FinChartCard title="Revenue by Payment Method" subtitle="Net sales of fulfilled orders" :table="{ columns: ['Method', 'Net sales'], rows: methods.map((m) => [m.label, m.value]) }">
        <FinDonut :segments="methods" center-label="Net sales" />
      </FinChartCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinChartCard class="xl:col-span-2" title="Monthly Sales and Profit Trends" :subtitle="monthly.note" :table="{ columns: ['Month', 'Net sales', 'Gross profit', 'Net profit'], rows: monthly.labels.map((l, i) => [l, monthly.netSales[i]!, monthly.gross[i]!, monthly.net[i]!]) }">
        <FinChart :labels="monthly.labels" :series="[{ name: 'Net sales', data: monthly.netSales, type: 'area' }, { name: 'Gross profit', data: monthly.gross, type: 'line' }, { name: 'Net profit', data: monthly.net, type: 'line', dashed: true }]" title="Monthly sales and profit" />
      </FinChartCard>
      <FinChartCard title="Revenue by Delivery Method" subtitle="Net sales + delivery income" :table="{ columns: ['Order type', 'Revenue'], rows: types.map((m) => [m.label, m.value]) }">
        <FinDonut :segments="types" center-label="Revenue" />
        <p class="mt-3 text-xs text-fin-muted">Delivery income of {{ money(calc.pnl(r).delivery) }} is earned on home deliveries below the free-delivery threshold.</p>
      </FinChartCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <FinChartCard title="Gross Profit vs Net Profit" subtitle="Gross profit after COGS; net profit after all expenses" :table="{ columns: ['Period', 'Gross profit', 'Net profit'], rows: labels.map((l, i) => [l, pnlSeries[i]!.grossProfit, pnlSeries[i]!.netProfit]) }">
        <FinChart :labels="labels" :series="[{ name: 'Gross profit', data: pnlSeries.map((p) => p.grossProfit), color: '#0E9384' }, { name: 'Net profit', data: pnlSeries.map((p) => p.netProfit), color: '#2B5CB8' }]" title="Gross vs net profit" />
      </FinChartCard>
      <FinChartCard title="Daily Cash Flow" subtitle="Bank & petty-cash inflows and outflows (own-account transfers excluded)" :table="{ columns: ['Day', 'Inflow', 'Outflow', 'Net'], rows: cash.labels.map((l, i) => [l, cash.inflow[i]!, cash.outflow[i]!, cash.net[i]!]) }">
        <FinChart :labels="cash.labels" :series="[{ name: 'Inflow', data: cash.inflow, color: '#0E9384' }, { name: 'Outflow', data: cash.outflow, color: '#2B5CB8' }, { name: 'Net cash flow', data: cash.net, type: 'line', color: '#8A63C9' }]" title="Daily cash flow" />
      </FinChartCard>
    </div>

    <div class="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <FinChartCard title="Top Product Categories by Revenue" subtitle="Net sales and gross margin" :table="{ columns: ['Category', 'Net sales', 'Cost'], rows: cats.map((c) => [c.label, c.value, c.cost]) }">
        <FinBarList :rows="cats.map((c) => ({ label: c.label, value: c.value, note: `${c.margin.toFixed(1)}% margin` }))" :limit="8" />
      </FinChartCard>
      <FinChartCard title="Payment Success vs Failure" subtitle="Card payments (online and at shop)" :table="{ columns: ['Period', 'Successful', 'Failed'], rows: labels.map((l, i) => [l, successSeries[i]!.n - successSeries[i]!.failed, successSeries[i]!.failed]), money: false }">
        <FinDonut :segments="success" format="number" center-label="Attempts" :size="140" />
        <FinChart class="mt-3" :height="120" format="number" stacked :labels="labels" :series="[{ name: 'Successful', data: successSeries.map((s) => s.n - s.failed), color: '#0E9384' }, { name: 'Failed', data: successSeries.map((s) => s.failed), color: '#C2507A' }]" title="Payment outcomes over time" />
      </FinChartCard>
      <FinCard title="COD Collection Performance" subtitle="Expected vs collected cash on delivery">
        <div class="grid grid-cols-2 gap-2">
          <FinStat label="Expected COD" :value="money(cod.expected)" :note="`${cod.n} orders`" />
          <FinStat label="Collected" :value="money(cod.collected)" :note="`${pct(cod.rate)} collection rate`" tone="good" />
          <FinStat label="Pending collection" :value="money(cod.pending)" note="Out for delivery" tone="warn" />
          <FinStat label="Failed / refused" :value="money(cod.failed)" note="Returned to store" tone="bad" />
        </div>
        <div class="mt-4">
          <div class="mb-1 flex justify-between text-xs"><span class="text-fin-muted">Collection rate</span><span class="font-bold tabular-nums">{{ pct(cod.rate) }}</span></div>
          <div class="flex h-2.5 overflow-hidden rounded-full bg-[#EEF1F5]">
            <div class="h-full bg-fin-teal" :style="{ width: `${cod.expected ? (cod.collected / cod.expected) * 100 : 0}%` }" />
            <div class="h-full border-l-2 border-white bg-[#D08A1E]" :style="{ width: `${cod.expected ? (cod.pending / cod.expected) * 100 : 0}%` }" />
            <div class="h-full border-l-2 border-white bg-[#C2507A]" :style="{ width: `${cod.expected ? (cod.failed / cod.expected) * 100 : 0}%` }" />
          </div>
          <p class="mt-2 text-xs text-fin-muted">COD outstanding = expected − collected − failed = <b class="text-fin-ink">{{ money(cod.outstanding) }}</b>. Handovers in period {{ money(cod.handed) }} (variance {{ money(cod.variance) }}).</p>
        </div>
        <template #footer><NuxtLink to="/finance/payments/cod" class="font-semibold text-fin-blue hover:underline">Open COD management →</NuxtLink></template>
      </FinCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <FinCard title="Recent Financial Transactions" subtitle="Latest bank and cash book entries" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="tx in recentTxns" :key="tx.id" class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <span class="grid size-8 shrink-0 place-items-center rounded-lg" :class="tx.inflow ? 'bg-fin-teal-50 text-fin-teal' : 'bg-fin-blue-50 text-fin-blue'"><FinIcon :name="tx.inflow ? 'arrow-down-right' : 'arrow-up-right'" :size="15" /></span>
            <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium text-fin-ink">{{ tx.description }}</p><p class="truncate text-xs text-fin-muted">{{ tx.type }} · {{ acctName(tx.accountId) }} · {{ fdate(tx.day) }}</p></div>
            <span class="text-sm font-semibold tabular-nums" :class="tx.inflow ? 'text-fin-good' : 'text-fin-ink'">{{ tx.inflow ? '+' : '−' }}{{ money(tx.inflow || tx.outflow) }}</span>
          </li>
        </ul>
        <template #footer><NuxtLink to="/finance/bank-cash" class="font-semibold text-fin-blue hover:underline">All bank transactions →</NuxtLink></template>
      </FinCard>
      <FinCard title="Latest Payments" subtitle="Customer payments across all channels" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="p in latestPayments" :key="p.id">
            <button type="button" class="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-fin-bg sm:px-5" @click="ui.openOrder(p.orderId)">
              <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-fin-bg text-fin-muted"><FinIcon :name="p.method.includes('Card') ? 'card' : p.method === 'Credit Account' ? 'building' : 'banknote'" :size="15" /></span>
              <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium text-fin-ink">{{ p.customer }}</p><p class="truncate text-xs text-fin-muted">{{ p.id }} · {{ p.method }}{{ p.card ? ` · ${p.card.brand} •••• ${p.card.last4}` : '' }} · {{ fdatetime(p.ts) }}</p></div>
              <div class="text-right"><p class="text-sm font-semibold tabular-nums">{{ money(p.gross) }}</p><FinBadge :status="p.status" /></div>
            </button>
          </li>
        </ul>
        <template #footer><NuxtLink to="/finance/payments" class="font-semibold text-fin-blue hover:underline">Payment management →</NuxtLink></template>
      </FinCard>
    </div>

    <div class="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <FinCard title="Pending Refund Approvals" :subtitle="`${d.value.refunds.filter((x) => x.approval === 'Pending').length} requests waiting`" :pad="false">
        <FinEmpty v-if="!pendingRefunds.length" title="No refunds waiting" icon="check-circle" />
        <ul v-else class="divide-y divide-fin-line/70">
          <li v-for="x in pendingRefunds" :key="x.id" class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium">{{ x.customer }}</p><p class="truncate text-xs text-fin-muted">{{ x.id }} · {{ x.reason }}</p></div>
            <span class="text-sm font-semibold tabular-nums">{{ money(x.amount) }}</span>
          </li>
        </ul>
        <template #footer><NuxtLink to="/finance/refunds" class="font-semibold text-fin-blue hover:underline">Review refunds →</NuxtLink></template>
      </FinCard>
      <FinCard title="Outstanding Supplier Payments" subtitle="Earliest due first" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="i in supplierDue" :key="i.id" class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium">{{ SUPPLIERS.find((s) => s.id === i.supplierId)?.name }}</p><p class="truncate text-xs text-fin-muted">{{ i.number }} · due {{ fdate(i.due) }}</p></div>
            <div class="text-right"><p class="text-sm font-semibold tabular-nums">{{ money(i.amount - i.credited - i.paid) }}</p><FinBadge :status="i.status" /></div>
          </li>
        </ul>
        <template #footer><NuxtLink to="/finance/payables" class="font-semibold text-fin-blue hover:underline">Accounts payable →</NuxtLink></template>
      </FinCard>
      <FinCard title="Unreconciled Transactions" :subtitle="`${unreconciled.length} bank entries · ${money(unreconciled.reduce((s, x) => s + x.inflow - x.outflow, 0))} net`" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="x in unreconciled.slice(0, 6)" :key="x.id" class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium">{{ x.description }}</p><p class="truncate text-xs text-fin-muted">{{ x.reference }} · {{ fdate(x.day) }}</p></div>
            <span class="text-sm font-semibold tabular-nums">{{ money(x.inflow - x.outflow) }}</span>
          </li>
        </ul>
        <template #footer><NuxtLink to="/finance/reconciliation/workspace" class="font-semibold text-fin-blue hover:underline">Open reconciliation workspace →</NuxtLink></template>
      </FinCard>
      <FinCard title="Recent Finance Activities" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="a in activities" :key="a.id" class="flex items-start gap-3 px-4 py-2.5 sm:px-5">
            <span class="mt-1 size-2 shrink-0 rounded-full" :class="a.status === 'Failed' ? 'bg-fin-bad' : 'bg-fin-teal'" />
            <div class="min-w-0 flex-1"><p class="truncate text-sm"><b>{{ a.user }}</b> {{ a.action.toLowerCase() }} <span class="text-fin-muted">{{ a.ref }}</span></p><p class="truncate text-xs text-fin-muted">{{ a.module }} · {{ fdatetime(a.ts) }}</p></div>
          </li>
        </ul>
        <template #footer><NuxtLink to="/finance/audit" class="font-semibold text-fin-blue hover:underline">Audit trail →</NuxtLink></template>
      </FinCard>
      <FinCard title="Upcoming Payment Due Dates" subtitle="Next three weeks" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="(u, i) in upcoming" :key="i">
            <NuxtLink :to="u.link" class="flex items-center gap-3 px-4 py-2.5 hover:bg-fin-bg sm:px-5">
              <span class="w-12 shrink-0 rounded-md bg-fin-bg py-1 text-center leading-tight"><span class="block text-[0.6rem] font-bold text-fin-muted uppercase">{{ fdate(u.day).split(' ')[1] }}</span><span class="block text-sm font-bold">{{ fdate(u.day).split(' ')[0] }}</span></span>
              <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium">{{ u.title }}</p><p class="text-xs text-fin-muted">{{ u.kind }}</p></div>
              <span class="text-sm font-semibold tabular-nums">{{ money(u.amount) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </FinCard>
      <FinCard title="Financial Alerts" :subtitle="`${calc.alerts.value.length} active`" :pad="false">
        <ul class="divide-y divide-fin-line/70">
          <li v-for="a in calc.alerts.value" :key="a.id">
            <NuxtLink :to="a.link" class="flex items-start gap-3 px-4 py-2.5 hover:bg-fin-bg sm:px-5">
              <FinIcon :name="a.tone === 'bad' ? 'alert' : a.tone === 'warn' ? 'clock' : 'info'" :size="16" class="mt-0.5" :class="a.tone === 'bad' ? 'text-fin-bad' : a.tone === 'warn' ? 'text-fin-warn' : 'text-fin-blue'" />
              <div class="min-w-0"><p class="text-sm font-medium">{{ a.title }}</p><p class="text-xs text-fin-muted">{{ a.body }}</p></div>
            </NuxtLink>
          </li>
        </ul>
      </FinCard>
    </div>
  </div>
</template>
