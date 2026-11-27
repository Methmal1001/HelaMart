<script setup lang="ts">
import type { Budget, BudgetLine } from '~/types/finance'
import { accountName, DEPARTMENTS, POSTING_ACCOUNTS } from '~/data/finance/master'
import { balanceAt, CASH_ACCOUNTS, totalsIn } from '~/lib/finance/calc'
import { addMonths, eachMonth, monthEnd, monthKey, today, toDate } from '~/lib/finance/dates'
import { fmonth, money, pct, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Budget & Forecasting' })

const fin = useFinance()
const can = useFinanceAccess().can
const ui = useFinanceUi()
const budgets = computed(() => fin.ds.value.budgets.slice())
const selId = ref(budgets.value[0]!.id)
const b = computed(() => budgets.value.find((x) => x.id === selId.value) ?? budgets.value[0]!)
const fy = computed(() => `${b.value.fy.slice(0, 4)}-04-01`)
const months = computed(() => eachMonth(fy.value, monthEnd(addMonths(fy.value, 11))))
const nowMk = monthKey(today())
const curIdx = computed(() => months.value.indexOf(nowMk))
const elapsed = computed(() => (curIdx.value < 0 ? (months.value[0]! > nowMk ? 0 : 12) : curIdx.value + 1))

/** Actuals per month per account from the posted ledger (revenue shown positive). */
const actuals = computed(() => months.value.map((mk) => {
  const from = `${mk}-01`
  const to = monthEnd(from) > today() ? today() : monthEnd(from)
  return from > today() ? new Map<string, number>() : totalsIn(fin.ledger.value, { from, to })
}))
const isRev = (l: BudgetLine) => l.kind === 'Revenue'
const actual = (l: BudgetLine, i: number) => {
  const v = actuals.value[i]?.get(l.account) ?? 0
  return r2(isRev(l) ? -v : v)
}
// Seasonality from the previous financial year, trend from the last three completed months.
const prevYear = computed(() => months.value.map((mk) => {
  const from = addMonths(`${mk}-01`, -12)
  return totalsIn(fin.ledger.value, { from, to: monthEnd(from) })
}))
function forecast(l: BudgetLine, i: number) {
  if (i < elapsed.value - 1) return actual(l, i)
  const prevVal = (j: number) => {
    const v = prevYear.value[j]?.get(l.account) ?? 0
    return isRev(l) ? -v : v
  }
  const prevAvg = months.value.reduce((s, _, j) => s + prevVal(j), 0) / 12 || 1
  const done = Math.max(0, elapsed.value - 1)
  const recent = [done - 1, done - 2, done - 3].filter((j) => j >= 0).map((j) => actual(l, j) / ((prevVal(j) || prevAvg) / prevAvg))
  const base = recent.length ? recent.reduce((s, v) => s + v, 0) / recent.length : l.months[i]!
  if (i === elapsed.value - 1 && i === curIdx.value) {
    // Current month: scale month-to-date by days, blended with the trend.
    const d = toDate(today()).getDate()
    const dim = Number(monthEnd(today()).slice(8))
    return r2((actual(l, i) / d) * dim * 0.6 + base * ((prevVal(i) || prevAvg) / prevAvg) * 0.4)
  }
  return r2(base * ((prevVal(i) || prevAvg) / prevAvg))
}
const rev = computed(() => b.value.lines.filter(isRev))
const exp = computed(() => b.value.lines.filter((l) => !isRev(l)))
const sumBy = (lines: BudgetLine[], fn: (l: BudgetLine, i: number) => number) => months.value.map((_, i) => r2(lines.reduce((s, l) => s + fn(l, i), 0)))
const budRev = computed(() => sumBy(rev.value, (l, i) => l.months[i]!))
const budExp = computed(() => sumBy(exp.value, (l, i) => l.months[i]!))
const actRev = computed(() => sumBy(rev.value, actual))
const actExp = computed(() => sumBy(exp.value, actual))
const fcRev = computed(() => sumBy(rev.value, forecast))
const fcExp = computed(() => sumBy(exp.value, forecast))
const ytd = (arr: number[]) => r2(arr.slice(0, elapsed.value).reduce((s, v) => s + v, 0))
const total = (arr: number[]) => r2(arr.reduce((s, v) => s + v, 0))
const labels = computed(() => months.value.map((m) => fmonth(m).replace(/ \d{2}(\d{2})$/, " '$1")))
const isActual = (i: number) => i < elapsed.value - (curIdx.value >= 0 ? 1 : 0)
const cashForecast = computed(() => {
  let cash = balanceAt(fin.ledger.value, CASH_ACCOUNTS, today())
  return months.value.map((_, i) => {
    if (isActual(i)) {
      const mk = months.value[i]!
      return balanceAt(fin.ledger.value, CASH_ACCOUNTS, monthEnd(`${mk}-01`))
    }
    // Profit + depreciation (non-cash) − loan principal.
    const dep = exp.value.filter((l) => l.account === '6150').reduce((s, l) => s + forecast(l, i), 0)
    cash = r2(cash + fcRev.value[i]! - fcExp.value[i]! + dep - 250000)
    return cash
  })
})

const departments = computed(() => [...new Set(b.value.lines.map((l) => l.department))].map((dept) => {
  const lines = b.value.lines.filter((l) => l.department === dept)
  const annual = r2(lines.reduce((s, l) => s + l.months.reduce((a, v) => a + v, 0), 0))
  const ytdB = r2(lines.reduce((s, l) => s + l.months.slice(0, elapsed.value).reduce((a, v) => a + v, 0), 0))
  const ytdA = r2(lines.reduce((s, l) => s + months.value.slice(0, elapsed.value).reduce((a, _, i) => a + actual(l, i), 0), 0))
  const revenue = lines.every(isRev)
  const util = ytdB ? (ytdA / ytdB) * 100 : 0
  return { dept, annual, ytdB, ytdA, variance: r2(revenue ? ytdA - ytdB : ytdB - ytdA), util, status: revenue ? (util >= 100 ? 'On Track' : util >= 92 ? 'Near Limit' : 'Under Budget') : util > 100 ? 'Over Budget' : util > 95 ? 'Near Limit' : 'Under Budget', revenue }
}))
const lineRows = computed(() => b.value.lines.map((l) => {
  const annual = r2(l.months.reduce((a, v) => a + v, 0))
  const ytdB = r2(l.months.slice(0, elapsed.value).reduce((a, v) => a + v, 0))
  const ytdA = r2(months.value.slice(0, elapsed.value).reduce((a, _, i) => a + actual(l, i), 0))
  const fy = r2(months.value.reduce((a, _, i) => a + forecast(l, i), 0))
  return { id: l.id, account: `${l.account} · ${accountName(l.account)}`, department: l.department, kind: l.kind, annual, ytdB, ytdA, variance: r2(isRev(l) ? ytdA - ytdB : ytdB - ytdA), util: ytdB ? (ytdA / ytdB) * 100 : 0, forecast: fy, fyVar: r2(isRev(l) ? fy - annual : annual - fy) }
}))

// ---- editor
const editOpen = ref(false)
const draft = ref<Budget | null>(null)
function edit(copy = false) {
  draft.value = JSON.parse(JSON.stringify(b.value))
  if (copy && draft.value) {
    draft.value.id = `BUD-L${Date.now().toString().slice(-5)}`
    draft.value.name = `${b.value.name} (copy)`
    draft.value.status = 'Draft'
  }
  editOpen.value = true
}
const newLine = ref({ department: DEPARTMENTS[0]!, account: '6140' })
function addLine() {
  if (!draft.value) return
  draft.value.lines.push({ id: `BL-N${draft.value.lines.length + 1}`, department: newLine.value.department, account: newLine.value.account, kind: POSTING_ACCOUNTS.find((a) => a.code === newLine.value.account)?.type === 'Revenue' ? 'Revenue' : 'Expense', months: Array(12).fill(0) })
}
function spread(l: BudgetLine) {
  const t = l.months.reduce((a, v) => a + (Number(v) || 0), 0)
  l.months = l.months.map(() => Math.round(t / 12 / 1000) * 1000)
}
function saveDraft(submit: boolean) {
  if (!draft.value) return
  if (draft.value.lines.some((l) => l.months.some((v) => !(Number(v) >= 0)))) return ui.error('Every month needs an amount of zero or more')
  draft.value.lines.forEach((l) => (l.months = l.months.map((v) => Number(v) || 0)))
  fin.saveBudget(draft.value, submit)
  selId.value = draft.value.id
  ui.toast(submit ? `${draft.value.name} submitted for approval` : `${draft.value.name} saved`)
  editOpen.value = false
}
async function decide(ok: boolean) {
  const reason = ok ? '' : await ui.confirm({ title: `Reject ${b.value.name}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'What needs to change?', required: true } })
  if (reason === false) return
  if (fin.decideBudget(b.value.id, ok, reason)) ui.toast(ok ? 'Budget approved' : 'Budget sent back')
  else ui.error('Only the Finance Controller can approve budgets')
}
</script>

<template>
  <div>
    <FinPageHeader title="Budget & Forecasting" description="Annual and monthly budgets by department, actual vs budget, variance and utilisation, with revenue, expense, profit and cash forecasts." icon="target">
      <button v-if="can('fin.budget.manage')" type="button" class="fin-btn-ghost" @click="edit(true)"><FinIcon name="copy" :size="15" />New budget from this</button>
      <button v-if="can('fin.budget.manage')" type="button" class="fin-btn-primary" :disabled="b.status === 'Approved' || b.status === 'Pending Approval'" :title="b.status === 'Approved' ? 'Approved budgets are locked — copy it to revise' : ''" @click="edit()"><FinIcon name="edit" :size="15" />Edit budget</button>
    </FinPageHeader>
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <select v-model="selId" class="fin-field w-auto min-w-[20rem]" aria-label="Budget"><option v-for="x in budgets" :key="x.id" :value="x.id">{{ x.name }} · {{ x.status }}</option></select>
      <FinBadge :status="b.status" size="md" />
      <span class="text-xs text-fin-muted">Owner {{ b.owner }} · FY {{ b.fy }} · {{ elapsed }} of 12 months elapsed</span>
      <template v-if="b.status === 'Pending Approval'">
        <button type="button" class="fin-btn-teal h-8 text-xs" :disabled="fin.role.value !== 'Finance Controller'" @click="decide(true)">Approve</button>
        <button type="button" class="fin-btn-ghost h-8 text-xs" @click="decide(false)">Reject</button>
      </template>
    </div>

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Revenue target (annual)" :value="money(total(budRev))" />
      <FinStat label="Expense budget (annual)" :value="money(total(budExp))" note="Incl. cost of goods sold" />
      <FinStat label="Revenue YTD vs budget" :value="money(ytd(actRev))" :note="`${pct(ytd(budRev) ? (ytd(actRev) / ytd(budRev)) * 100 : 0)} of ${money(ytd(budRev))}`" :tone="ytd(actRev) >= ytd(budRev) ? 'good' : 'warn'" />
      <FinStat label="Budget utilisation YTD" :value="pct(ytd(budExp) ? (ytd(actExp) / ytd(budExp)) * 100 : 0)" :note="`${money(ytd(actExp))} of ${money(ytd(budExp))}`" :tone="ytd(actExp) > ytd(budExp) ? 'bad' : 'good'" />
      <FinStat label="Profit forecast (full year)" :value="money(total(fcRev) - total(fcExp))" :note="`Budget ${money(total(budRev) - total(budExp))}`" />
      <FinStat label="Revenue forecast (full year)" :value="money(total(fcRev))" :note="`${pct(total(budRev) ? (total(fcRev) / total(budRev)) * 100 : 0)} of target`" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <FinChartCard title="Budget vs Actual — expenses" subtitle="Actual for elapsed months" :table="{ columns: ['Month', 'Budget', 'Actual'], rows: labels.map((l, i) => [l, budExp[i]!, i < elapsed ? actExp[i]! : 0]) }">
        <FinChart :labels="labels" :series="[{ name: 'Budget', data: budExp, color: '#94A3B8' }, { name: 'Actual', data: actExp.map((v, i) => (i < elapsed ? v : 0)), color: '#2B5CB8' }]" title="Budget vs actual expenses" />
      </FinChartCard>
      <FinChartCard title="Revenue forecast" subtitle="Actual, forecast (dashed) and target" :table="{ columns: ['Month', 'Target', 'Actual / forecast'], rows: labels.map((l, i) => [l, budRev[i]!, fcRev[i]!]) }">
        <FinChart :labels="labels" :series="[{ name: 'Revenue target', data: budRev, type: 'line', color: '#94A3B8' }, { name: 'Actual', data: fcRev.map((v, i) => (isActual(i) ? v : 0)), color: '#2B5CB8' }, { name: 'Forecast', data: fcRev.map((v, i) => (isActual(i) ? 0 : v)), color: '#8A63C9' }]" title="Revenue forecast" />
      </FinChartCard>
      <FinChartCard title="Expense forecast" :table="{ columns: ['Month', 'Budget', 'Actual / forecast'], rows: labels.map((l, i) => [l, budExp[i]!, fcExp[i]!]) }">
        <FinChart :labels="labels" :series="[{ name: 'Budget', data: budExp, type: 'line', color: '#94A3B8' }, { name: 'Actual', data: fcExp.map((v, i) => (isActual(i) ? v : 0)), color: '#0E9384' }, { name: 'Forecast', data: fcExp.map((v, i) => (isActual(i) ? 0 : v)), color: '#D08A1E' }]" title="Expense forecast" />
      </FinChartCard>
      <FinChartCard title="Monthly profit forecast" :table="{ columns: ['Month', 'Budget profit', 'Actual / forecast profit'], rows: labels.map((l, i) => [l, budRev[i]! - budExp[i]!, fcRev[i]! - fcExp[i]!]) }">
        <FinChart :labels="labels" :series="[{ name: 'Budget profit', data: labels.map((_, i) => r2(budRev[i]! - budExp[i]!)), type: 'line', color: '#94A3B8' }, { name: 'Actual / forecast profit', data: labels.map((_, i) => r2(fcRev[i]! - fcExp[i]!)), color: '#2B5CB8' }]" title="Profit forecast" />
      </FinChartCard>
    </div>
    <FinChartCard class="mt-4" title="Cash flow forecast" subtitle="Month-end cash and bank; future months = current cash + forecast profit + depreciation − loan principal" :table="{ columns: ['Month', 'Cash & bank'], rows: labels.map((l, i) => [l, cashForecast[i]!]) }">
      <FinChart :labels="labels" :series="[{ name: 'Cash & bank', data: cashForecast, type: 'area', color: '#0E9384' }]" :height="200" title="Cash forecast" />
    </FinChartCard>

    <FinCard class="mt-4" title="Department-wise budgets" subtitle="Year to date">
      <FinDataTable :rows="departments" :columns="[{ key: 'dept', label: 'Department' }, { key: 'annual', label: 'Annual budget', format: 'money', total: true }, { key: 'ytdB', label: 'Budget YTD', format: 'money', total: true }, { key: 'ytdA', label: 'Actual YTD', format: 'money', total: true }, { key: 'variance', label: 'Variance (fav. +)', format: 'money', total: true }, { key: 'util', label: 'Utilisation', format: 'percent' }, { key: 'status', label: 'Status', format: 'status' }]" row-key="dept" title="Department budgets" :page-size="10" />
    </FinCard>
    <FinCard class="mt-4" title="Budget variance analysis" subtitle="By account · favourable variances are positive">
      <FinDataTable :rows="lineRows" :columns="[{ key: 'account', label: 'Account' }, { key: 'department', label: 'Department' }, { key: 'kind', label: 'Type' }, { key: 'annual', label: 'Annual', format: 'money', total: true }, { key: 'ytdB', label: 'Budget YTD', format: 'money', total: true }, { key: 'ytdA', label: 'Actual YTD', format: 'money', total: true }, { key: 'variance', label: 'Variance YTD', format: 'money', total: true }, { key: 'util', label: 'Utilisation', format: 'percent' }, { key: 'forecast', label: 'Full-year forecast', format: 'money', total: true }, { key: 'fyVar', label: 'Forecast variance', format: 'money', total: true }]" :filters="[{ key: 'kind', label: 'Type', options: ['Revenue', 'Expense'] }]" row-key="id" title="Budget variance" />
    </FinCard>

    <FinModal v-model="editOpen" :title="draft ? `Edit · ${draft.name}` : ''" subtitle="Monthly amounts in LKR (April → March)" size="xl">
      <template v-if="draft">
        <div class="mb-3 grid gap-3 sm:grid-cols-3">
          <label class="sm:col-span-2"><span class="fin-label">Budget name</span><input v-model="draft.name" type="text" class="fin-field"></label>
          <label><span class="fin-label">Financial year</span><input v-model="draft.fy" type="text" class="fin-field" placeholder="2027/28"></label>
        </div>
        <div class="overflow-x-auto rounded-lg border border-fin-line">
          <table class="w-full min-w-max text-xs">
            <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="sticky left-0 bg-fin-bg px-3 py-2">Line</th><th v-for="(m, i) in months" :key="m" class="px-1 py-2 text-right">{{ labels[i] }}</th><th class="px-3 py-2 text-right">Total</th><th /></tr></thead>
            <tbody>
              <tr v-for="(l, li) in draft.lines" :key="l.id" class="border-t border-fin-line/70">
                <td class="sticky left-0 max-w-[14rem] truncate bg-white px-3 py-1" :title="accountName(l.account)"><span class="font-semibold">{{ l.account }}</span> {{ accountName(l.account) }}<span class="block text-[0.65rem] text-fin-muted">{{ l.department }}</span></td>
                <td v-for="(_, i) in l.months" :key="i" class="px-0.5 py-1"><input v-model.number="l.months[i]" type="number" min="0" step="1000" class="fin-field h-7 w-24 px-1.5 text-right text-xs" :aria-label="`${accountName(l.account)} ${labels[i]}`"></td>
                <td class="px-3 py-1 text-right font-semibold tabular-nums">{{ money(l.months.reduce((a, v) => a + (Number(v) || 0), 0)) }}</td>
                <td class="px-2 py-1 whitespace-nowrap"><button type="button" class="text-[0.68rem] font-semibold text-fin-blue hover:underline" @click="spread(l)">Spread evenly</button><button type="button" class="ml-2 text-fin-muted hover:text-fin-bad" :aria-label="`Remove ${accountName(l.account)}`" @click="draft.lines.splice(li, 1)">×</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-3 flex flex-wrap items-end gap-2">
          <label><span class="fin-label">Department</span><select v-model="newLine.department" class="fin-field w-44"><option v-for="dpt in DEPARTMENTS" :key="dpt">{{ dpt }}</option><option>Sales</option></select></label>
          <label><span class="fin-label">Account</span><select v-model="newLine.account" class="fin-field w-72"><option v-for="a in POSTING_ACCOUNTS.filter((x) => x.type === 'Revenue' || x.type === 'Expense' || x.type === 'COGS')" :key="a.code" :value="a.code">{{ a.code }} · {{ a.name }}</option></select></label>
          <button type="button" class="fin-btn-ghost" @click="addLine"><FinIcon name="plus" :size="15" />Add line</button>
        </div>
      </template>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="editOpen = false">Cancel</button>
        <button type="button" class="fin-btn-ghost" @click="saveDraft(false)">Save draft</button>
        <button type="button" class="fin-btn-primary" @click="saveDraft(true)">Submit for approval</button>
      </template>
    </FinModal>
  </div>
</template>
