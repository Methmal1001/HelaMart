<script setup lang="ts">
import { balanceSheet, cashFlowStatement, equityStatement, pnlFrom, totalsIn } from '~/lib/finance/calc'
import { addDays, fyStart } from '~/lib/finance/dates'
import { exportXlsx, printArea, type ExportRow } from '~/lib/finance/exporters'
import { acct, fdate, pct } from '~/lib/finance/format'
import { ACCOUNTING_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Financial Statements' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const tab = ref('pl')
const r = computed(() => f.range.value)
const prev = computed(() => f.previous.value)
const idx = computed(() => fin.ledger.value)
const pl = computed(() => pnlFrom(totalsIn(idx.value, r.value)))
const plPrev = computed(() => pnlFrom(totalsIn(idx.value, prev.value)))
const compareDay = computed(() => addDays(fyStart(r.value.to), -1))
const bs = computed(() => balanceSheet(idx.value, r.value.to))
const bsPrev = computed(() => balanceSheet(idx.value, compareDay.value))
const cf = computed(() => cashFlowStatement(idx.value, r.value))
const eq = computed(() => equityStatement(idx.value, r.value))
const bsAmt = (list: { code: string; amount: number }[], code: string) => list.find((x) => x.code === code)?.amount ?? 0
const margin = (v: number, base: number) => (base ? pct((v / base) * 100) : '–')
const opex = computed(() => pl.value.opexByAccount.filter((a) => a.code !== '6170'))
const opexPrev = (code: string) => plPrev.value.opexByAccount.find((a) => a.code === code)?.amount ?? 0
const balanced = computed(() => Math.abs(bs.value.totalAssets - bs.value.totalLiabilities - bs.value.totalEquity) < 0.01)

const printing = ref(false)
const TITLES: Record<string, string> = { pl: 'Income Statement (Profit & Loss)', bs: 'Balance Sheet', cf: 'Cash Flow Statement', eq: 'Statement of Changes in Equity' }
function print() {
  printing.value = true
  nextTick(() => {
    printArea(`${TITLES[tab.value]} ${r.value.to}`)
    printing.value = false
  })
}
function excel() {
  let rows: ExportRow[] = []
  const p = pl.value
  if (tab.value === 'pl') rows = [['Gross sales', p.grossSales], ['Less: discounts', -p.discounts], ['Less: sales returns', -p.returns], ['Net sales', p.netSales], ['Cost of goods sold', -p.cogs], ['Gross profit', p.grossProfit], ['Delivery income', p.delivery], ['Other income', p.otherIncome], ...opex.value.map((a) => [a.name, -a.amount] as [string, number]), ['Finance costs', -p.financeCosts], ['Net profit', p.netProfit]].map(([l, v]) => ({ line: l, amount: v }))
  else if (tab.value === 'bs') rows = [...bs.value.currentAssets, ...bs.value.nonCurrentAssets, { name: 'TOTAL ASSETS', amount: bs.value.totalAssets }, ...bs.value.currentLiabilities, ...bs.value.nonCurrentLiabilities, ...bs.value.equity, { name: 'TOTAL LIABILITIES & EQUITY', amount: bs.value.totalLiabilities + bs.value.totalEquity }].map((x) => ({ line: x.name, amount: x.amount }))
  else if (tab.value === 'cf') rows = [{ line: 'Net profit', amount: cf.value.profit }, ...cf.value.operating.map((x) => ({ line: x.label, amount: x.amount })), { line: 'Net cash from operating activities', amount: cf.value.netOperating }, ...cf.value.investing.map((x) => ({ line: x.label, amount: x.amount })), { line: 'Net cash from investing activities', amount: cf.value.netInvesting }, ...cf.value.financing.map((x) => ({ line: x.label, amount: x.amount })), { line: 'Net cash from financing activities', amount: cf.value.netFinancing }, { line: 'Net change in cash', amount: cf.value.netChange }, { line: 'Opening cash', amount: cf.value.opening }, { line: 'Closing cash', amount: cf.value.closing }]
  else rows = [...eq.value.rows.map((x) => ({ line: x.label, amount: x.total })), { line: 'Balance at end of period', amount: eq.value.closing.total }]
  exportXlsx({ title: TITLES[tab.value]!, subtitle: `HelaMart (Pvt) Ltd · ${tab.value === 'bs' ? `as at ${fdate(r.value.to)}` : f.rangeText.value}`, columns: [{ key: 'line', label: 'Line item' }, { key: 'amount', label: 'LKR', kind: 'money' }], rows })
  fin.logExport(TITLES[tab.value]!, 'Excel')
  ui.toast(`${TITLES[tab.value]} exported`)
}
</script>

<template>
  <div>
    <FinPageHeader title="Financial Statements" description="Prepared from the posted general ledger. Brackets show negatives; comparatives are the previous equivalent period (balance sheet: last financial year end)." icon="file-text">
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" @click="excel"><FinIcon name="sheet" :size="15" />Excel</button>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="print"><FinIcon name="printer" :size="15" />Print / PDF</button>
    </FinPageHeader>
    <FinSubnav :links="ACCOUNTING_LINKS" />
    <FinDateFilter class="mb-4" />
    <FinTabs v-model="tab" :tabs="[{ id: 'pl', label: 'Profit & Loss' }, { id: 'bs', label: 'Balance Sheet' }, { id: 'cf', label: 'Cash Flow' }, { id: 'eq', label: 'Changes in Equity' }]" />

    <div :class="{ 'print-area': printing }" class="fin-card mx-auto max-w-4xl p-5 sm:p-8">
      <div class="mb-6 border-b border-fin-line pb-4 text-center">
        <p class="text-xs font-bold tracking-[0.2em] text-fin-muted uppercase">HelaMart (Pvt) Ltd</p>
        <h2 class="mt-1 text-lg font-bold text-fin-ink">{{ TITLES[tab] }}</h2>
        <p class="text-sm text-fin-muted">{{ tab === 'bs' ? `As at ${fdate(r.to)}` : `For the period ${f.rangeText.value}` }} · Amounts in LKR</p>
      </div>

      <!-- P&L -->
      <table v-if="tab === 'pl'" class="w-full text-sm">
        <thead><tr class="text-xs text-fin-muted"><th class="pb-2 text-left font-semibold" /><th class="pb-2 text-right font-semibold">Current</th><th class="pb-2 text-right font-semibold">% sales</th><th class="pb-2 text-right font-semibold">Previous</th></tr></thead>
        <tbody class="tabular-nums">
          <tr><td class="py-1">Gross sales</td><td class="text-right">{{ acct(pl.grossSales) }}</td><td class="text-right text-fin-muted" /><td class="text-right text-fin-muted">{{ acct(plPrev.grossSales) }}</td></tr>
          <tr><td class="py-1 pl-4">Less: sales discounts</td><td class="text-right">{{ acct(-pl.discounts) }}</td><td /><td class="text-right text-fin-muted">{{ acct(-plPrev.discounts) }}</td></tr>
          <tr><td class="py-1 pl-4">Less: sales returns</td><td class="text-right">{{ acct(-pl.returns) }}</td><td /><td class="text-right text-fin-muted">{{ acct(-plPrev.returns) }}</td></tr>
          <tr class="border-t border-fin-line font-bold"><td class="py-1.5">Net sales</td><td class="text-right">{{ acct(pl.netSales) }}</td><td class="text-right text-fin-muted">100.0%</td><td class="text-right">{{ acct(plPrev.netSales) }}</td></tr>
          <tr><td class="py-1">Cost of goods sold</td><td class="text-right">{{ acct(-pl.cogs) }}</td><td class="text-right text-fin-muted">{{ margin(pl.cogs, pl.netSales) }}</td><td class="text-right text-fin-muted">{{ acct(-plPrev.cogs) }}</td></tr>
          <tr class="border-t border-fin-line font-bold"><td class="py-1.5">Gross profit</td><td class="text-right">{{ acct(pl.grossProfit) }}</td><td class="text-right text-fin-muted">{{ margin(pl.grossProfit, pl.netSales) }}</td><td class="text-right">{{ acct(plPrev.grossProfit) }}</td></tr>
          <tr><td class="py-1">Delivery income</td><td class="text-right">{{ acct(pl.delivery) }}</td><td /><td class="text-right text-fin-muted">{{ acct(plPrev.delivery) }}</td></tr>
          <tr><td class="py-1">Interest & other income</td><td class="text-right">{{ acct(pl.otherIncome) }}</td><td /><td class="text-right text-fin-muted">{{ acct(plPrev.otherIncome) }}</td></tr>
          <tr><td class="pt-3 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="4">Operating expenses</td></tr>
          <tr v-for="a in opex" :key="a.code"><td class="py-0.5 pl-4">{{ a.name }}</td><td class="text-right">{{ acct(-a.amount) }}</td><td class="text-right text-fin-muted">{{ margin(a.amount, pl.netSales) }}</td><td class="text-right text-fin-muted">{{ acct(-opexPrev(a.code)) }}</td></tr>
          <tr class="border-t border-fin-line font-semibold"><td class="py-1.5">Operating profit</td><td class="text-right">{{ acct(pl.netProfit + pl.financeCosts) }}</td><td class="text-right text-fin-muted">{{ margin(pl.netProfit + pl.financeCosts, pl.netSales) }}</td><td class="text-right">{{ acct(plPrev.netProfit + plPrev.financeCosts) }}</td></tr>
          <tr><td class="py-1">Finance costs</td><td class="text-right">{{ acct(-pl.financeCosts) }}</td><td /><td class="text-right text-fin-muted">{{ acct(-plPrev.financeCosts) }}</td></tr>
          <tr class="border-t-2 border-b-4 border-double border-fin-ink text-base font-bold"><td class="py-2">Net profit for the period</td><td class="text-right" data-testid="pl-net">{{ acct(pl.netProfit) }}</td><td class="text-right text-sm text-fin-muted">{{ margin(pl.netProfit, pl.netSales) }}</td><td class="text-right">{{ acct(plPrev.netProfit) }}</td></tr>
        </tbody>
      </table>

      <!-- Balance sheet -->
      <table v-else-if="tab === 'bs'" class="w-full text-sm">
        <thead><tr class="text-xs text-fin-muted"><th class="pb-2 text-left font-semibold" /><th class="pb-2 text-right font-semibold">{{ fdate(r.to) }}</th><th class="pb-2 text-right font-semibold">{{ fdate(compareDay) }}</th></tr></thead>
        <tbody class="tabular-nums">
          <tr><td class="pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="3">Assets — current</td></tr>
          <tr v-for="a in bs.currentAssets" :key="a.code"><td class="py-0.5 pl-4">{{ a.name }}</td><td class="text-right">{{ acct(a.amount) }}</td><td class="text-right text-fin-muted">{{ acct(bsAmt(bsPrev.currentAssets, a.code)) }}</td></tr>
          <tr class="font-semibold"><td class="py-1 pl-4">Total current assets</td><td class="border-t border-fin-line text-right">{{ acct(bs.sum(bs.currentAssets)) }}</td><td class="border-t border-fin-line text-right">{{ acct(bsPrev.sum(bsPrev.currentAssets)) }}</td></tr>
          <tr><td class="pt-3 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="3">Assets — non-current</td></tr>
          <tr v-for="a in bs.nonCurrentAssets" :key="a.code"><td class="py-0.5 pl-4">{{ a.name }}</td><td class="text-right">{{ acct(a.amount) }}</td><td class="text-right text-fin-muted">{{ acct(bsAmt(bsPrev.nonCurrentAssets, a.code)) }}</td></tr>
          <tr class="font-semibold"><td class="py-1 pl-4">Total non-current assets</td><td class="border-t border-fin-line text-right">{{ acct(bs.sum(bs.nonCurrentAssets)) }}</td><td class="border-t border-fin-line text-right">{{ acct(bsPrev.sum(bsPrev.nonCurrentAssets)) }}</td></tr>
          <tr class="border-b-4 border-double border-fin-ink text-base font-bold"><td class="py-2">Total assets</td><td class="text-right">{{ acct(bs.totalAssets) }}</td><td class="text-right">{{ acct(bsPrev.totalAssets) }}</td></tr>
          <tr><td class="pt-4 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="3">Liabilities — current</td></tr>
          <tr v-for="a in bs.currentLiabilities" :key="a.code"><td class="py-0.5 pl-4">{{ a.name }}</td><td class="text-right">{{ acct(a.amount) }}</td><td class="text-right text-fin-muted">{{ acct(bsAmt(bsPrev.currentLiabilities, a.code)) }}</td></tr>
          <tr><td class="pt-3 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="3">Liabilities — non-current</td></tr>
          <tr v-for="a in bs.nonCurrentLiabilities" :key="a.code"><td class="py-0.5 pl-4">{{ a.name }}</td><td class="text-right">{{ acct(a.amount) }}</td><td class="text-right text-fin-muted">{{ acct(bsAmt(bsPrev.nonCurrentLiabilities, a.code)) }}</td></tr>
          <tr class="font-semibold"><td class="py-1 pl-4">Total liabilities</td><td class="border-t border-fin-line text-right">{{ acct(bs.totalLiabilities) }}</td><td class="border-t border-fin-line text-right">{{ acct(bsPrev.totalLiabilities) }}</td></tr>
          <tr><td class="pt-3 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="3">Equity</td></tr>
          <tr v-for="a in bs.equity" :key="a.code"><td class="py-0.5 pl-4">{{ a.name }}</td><td class="text-right">{{ acct(a.amount) }}</td><td class="text-right text-fin-muted">{{ acct(bsAmt(bsPrev.equity, a.code)) }}</td></tr>
          <tr class="font-semibold"><td class="py-1 pl-4">Total equity</td><td class="border-t border-fin-line text-right">{{ acct(bs.totalEquity) }}</td><td class="border-t border-fin-line text-right">{{ acct(bsPrev.totalEquity) }}</td></tr>
          <tr class="border-b-4 border-double border-fin-ink text-base font-bold"><td class="py-2">Total liabilities & equity</td><td class="text-right">{{ acct(bs.totalLiabilities + bs.totalEquity) }}</td><td class="text-right">{{ acct(bsPrev.totalLiabilities + bsPrev.totalEquity) }}</td></tr>
        </tbody>
      </table>
      <p v-if="tab === 'bs'" class="mt-3 text-center text-xs font-semibold" :class="balanced ? 'text-fin-good' : 'text-fin-bad'" data-testid="bs-check">{{ balanced ? '✓ Assets equal liabilities plus equity' : 'Balance sheet does not balance' }}</p>

      <!-- Cash flow -->
      <table v-else-if="tab === 'cf'" class="w-full text-sm">
        <tbody class="tabular-nums">
          <tr><td class="pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="2">Operating activities (indirect method)</td></tr>
          <tr><td class="py-0.5 pl-4">Net profit for the period</td><td class="text-right">{{ acct(cf.profit) }}</td></tr>
          <tr v-for="l in cf.operating" :key="l.code"><td class="py-0.5 pl-4">{{ l.label }}</td><td class="text-right">{{ acct(l.amount) }}</td></tr>
          <tr class="border-t border-fin-line font-semibold"><td class="py-1.5">Net cash from operating activities</td><td class="text-right">{{ acct(cf.netOperating) }}</td></tr>
          <tr><td class="pt-3 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="2">Investing activities</td></tr>
          <tr v-for="l in cf.investing" :key="l.code"><td class="py-0.5 pl-4">{{ l.label }}</td><td class="text-right">{{ acct(l.amount) }}</td></tr>
          <tr v-if="!cf.investing.length"><td class="py-0.5 pl-4 text-fin-muted">No investing cash flows</td><td class="text-right">–</td></tr>
          <tr class="border-t border-fin-line font-semibold"><td class="py-1.5">Net cash from investing activities</td><td class="text-right">{{ acct(cf.netInvesting) }}</td></tr>
          <tr><td class="pt-3 pb-1 text-xs font-bold tracking-wide text-fin-muted uppercase" colspan="2">Financing activities</td></tr>
          <tr v-for="l in cf.financing" :key="l.code"><td class="py-0.5 pl-4">{{ l.label }}</td><td class="text-right">{{ acct(l.amount) }}</td></tr>
          <tr class="border-t border-fin-line font-semibold"><td class="py-1.5">Net cash from financing activities</td><td class="text-right">{{ acct(cf.netFinancing) }}</td></tr>
          <tr class="border-t-2 border-fin-ink font-bold"><td class="py-2">Net change in cash</td><td class="text-right">{{ acct(cf.netChange) }}</td></tr>
          <tr><td class="py-0.5">Cash and bank at start ({{ fdate(addDays(r.from, -1)) }})</td><td class="text-right">{{ acct(cf.opening) }}</td></tr>
          <tr class="border-b-4 border-double border-fin-ink font-bold"><td class="py-2">Cash and bank at end ({{ fdate(r.to) }})</td><td class="text-right">{{ acct(cf.closing) }}</td></tr>
        </tbody>
      </table>
      <p v-if="tab === 'cf'" class="mt-3 text-center text-xs font-semibold" :class="Math.abs(cf.opening + cf.netChange - cf.closing) < 0.01 ? 'text-fin-good' : 'text-fin-bad'">{{ Math.abs(cf.opening + cf.netChange - cf.closing) < 0.01 ? '✓ Opening cash + net change = closing cash' : 'Cash flow does not reconcile' }}</p>

      <!-- Equity -->
      <table v-else class="w-full text-sm">
        <thead><tr class="text-xs text-fin-muted"><th class="pb-2 text-left font-semibold" /><th class="pb-2 text-right font-semibold">Share capital</th><th class="pb-2 text-right font-semibold">Retained earnings</th><th class="pb-2 text-right font-semibold">Total</th></tr></thead>
        <tbody class="tabular-nums">
          <tr v-for="(x, i) in eq.rows" :key="x.label" :class="i === 0 ? 'font-semibold' : ''"><td class="py-1.5" :class="i ? 'pl-4' : ''">{{ x.label }}</td><td class="text-right">{{ acct(x.share) }}</td><td class="text-right">{{ acct(x.retained) }}</td><td class="text-right">{{ acct(x.total) }}</td></tr>
          <tr class="border-t-2 border-b-4 border-double border-fin-ink font-bold"><td class="py-2">Balance at end of period</td><td class="text-right">{{ acct(eq.closing.share) }}</td><td class="text-right">{{ acct(eq.closing.retained) }}</td><td class="text-right">{{ acct(eq.closing.total) }}</td></tr>
        </tbody>
      </table>
      <p v-if="tab === 'eq'" class="mt-3 text-center text-xs text-fin-muted">Closing equity agrees to the balance sheet at {{ fdate(r.to) }}: {{ acct(bs.totalEquity) }}</p>
    </div>
  </div>
</template>
