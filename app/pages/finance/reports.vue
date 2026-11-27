<script setup lang="ts">
import { FILTER_OPTIONS, REPORT_CATEGORIES, REPORTS, type ReportDef, type ReportParams, type ReportResult } from '~/lib/finance/reports'
import { exportCsv, exportXlsx, printArea, type ExportColumn } from '~/lib/finance/exporters'
import { fdate, fdatetime, money, num, pct } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Financial Reports' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const route = useRoute()
const q = ref('')
const cat = ref<string>('All')
const selected = ref<ReportDef | null>(REPORTS.find((r) => r.id === route.query.report) ?? null)
const params = ref<ReportParams>({})
const from = ref(f.range.value.from)
const to = ref(f.range.value.to)
watch(f.range, (r) => {
  from.value = r.from
  to.value = r.to
})
const list = computed(() => REPORTS.filter((r) => (cat.value === 'All' || r.category === cat.value) && (!q.value || `${r.name} ${r.description} ${r.category}`.toLowerCase().includes(q.value.toLowerCase()))))
const result = ref<ReportResult | null>(null)
const generatedAt = ref(0)
const generating = ref(false)
const error = ref('')
function choose(r: ReportDef) {
  selected.value = r
  params.value = {}
  result.value = null
  error.value = ''
}
function generate() {
  if (!selected.value) return
  if (!from.value || !to.value || from.value > to.value) return (error.value = 'Choose a valid date range (the start must be on or before the end).')
  error.value = ''
  generating.value = true
  setTimeout(() => {
    try {
      result.value = selected.value!.run({ ds: fin.ds.value, daily: fin.daily.value, ledger: fin.ledger.value, range: { from: from.value, to: to.value }, params: params.value })
      generatedAt.value = Date.now()
      fin.audit('Generated report', 'Reports', selected.value!.name, '—', `${from.value} – ${to.value}`)
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'The report could not be generated.'
      result.value = null
    } finally {
      generating.value = false
    }
  }, 350)
}
onMounted(() => selected.value && generate())

const fmt = (v: unknown, format?: string) => {
  if (v === null || v === undefined || v === '') return ''
  if (format === 'money') return money(Number(v))
  if (format === 'number') return num(Number(v))
  if (format === 'percent') return pct(Number(v))
  if (format === 'date') return fdate(String(v))
  return String(v)
}
const filtersText = computed(() => Object.entries(params.value).filter(([, v]) => v).map(([k, v]) => `${FILTER_OPTIONS[k as keyof typeof FILTER_OPTIONS].label}: ${FILTER_OPTIONS[k as keyof typeof FILTER_OPTIONS].options.find((o) => o.value === v)?.label ?? v}`).join(' · '))
function sheet() {
  const r = result.value!
  const cols: ExportColumn[] = r.columns.map((c) => ({ key: c.key, label: c.label, kind: c.format === 'money' ? 'money' : c.format === 'number' || c.format === 'percent' ? 'number' : 'text' }))
  const conv = (row: Record<string, unknown>) => Object.fromEntries(r.columns.map((c) => [c.key, c.format === 'date' ? fdate(String(row[c.key] ?? '')) : c.format === 'percent' ? Number(Number(row[c.key] ?? 0).toFixed(2)) : row[c.key]]))
  return { title: selected.value!.name, subtitle: `HelaMart (Pvt) Ltd · ${fdate(from.value)} – ${fdate(to.value)}${filtersText.value ? ` · ${filtersText.value}` : ''} · generated ${fdatetime(generatedAt.value)}`, columns: cols, rows: r.rows.map(conv), totals: r.totals ? conv(r.totals) : undefined }
}
const printing = ref(false)
function doExport(kind: 'pdf' | 'xlsx' | 'csv' | 'print') {
  if (!result.value || !selected.value) return
  if (kind === 'xlsx') exportXlsx(sheet())
  else if (kind === 'csv') exportCsv(sheet())
  else {
    printing.value = true
    if (kind === 'pdf') ui.info('Choose “Save as PDF” as the printer to save the report')
    nextTick(() => {
      printArea(`${selected.value!.name} ${from.value} to ${to.value}`)
      printing.value = false
    })
  }
  fin.logExport(selected.value.name, kind.toUpperCase())
  if (kind === 'xlsx' || kind === 'csv') ui.toast(`${selected.value.name} exported (${kind === 'xlsx' ? 'Excel' : 'CSV'})`)
}
const PREVIEW_ROWS = 200
</script>

<template>
  <div>
    <FinPageHeader title="Financial Reports & Analytics" :description="`${REPORTS.length} reports across sales, payments, accounting, expenses, cash, suppliers, tax and management — all from the same ledger.`" icon="chart" />
    <div class="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <aside class="fin-card flex max-h-[calc(100dvh-9rem)] min-h-0 flex-col lg:sticky lg:top-20">
        <div class="border-b border-fin-line p-3">
          <label class="relative block"><FinIcon name="search" :size="15" class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fin-muted" /><input v-model="q" type="search" class="fin-field pl-8" placeholder="Search reports…" aria-label="Search reports" data-testid="report-search"></label>
          <div class="mt-2 flex flex-wrap gap-1">
            <button v-for="c in ['All', ...REPORT_CATEGORIES]" :key="c" type="button" class="rounded-md px-2 py-1 text-[0.7rem] font-semibold" :class="cat === c ? 'bg-fin-navy text-white' : 'bg-fin-bg text-fin-muted hover:text-fin-ink'" @click="cat = c">{{ c.replace(' Reports', '') }}</button>
          </div>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto p-2">
          <FinEmpty v-if="!list.length" title="No reports match" />
          <template v-for="c in REPORT_CATEGORIES" :key="c">
            <template v-if="list.some((r) => r.category === c)">
              <p class="px-2 pt-2 pb-1 text-[0.62rem] font-bold tracking-wider text-fin-muted uppercase">{{ c }}</p>
              <button v-for="r in list.filter((x) => x.category === c)" :key="r.id" type="button" class="mb-0.5 block w-full rounded-lg px-2.5 py-2 text-left" :class="selected?.id === r.id ? 'bg-fin-blue-50 ring-1 ring-fin-blue/30' : 'hover:bg-fin-bg'" :data-testid="`report-${r.id}`" @click="choose(r)">
                <span class="block text-sm font-semibold" :class="selected?.id === r.id ? 'text-fin-blue' : 'text-fin-ink'">{{ r.name }}</span>
                <span class="line-clamp-2 block text-[0.7rem] text-fin-muted">{{ r.description }}</span>
              </button>
            </template>
          </template>
        </div>
      </aside>

      <section class="min-w-0">
        <FinCard v-if="!selected">
          <FinEmpty title="Choose a report" body="Pick a report on the left, set the date range and filters, then generate a preview you can export to PDF, Excel or CSV." icon="chart" />
        </FinCard>
        <template v-else>
          <FinCard :title="selected.name" :subtitle="`${selected.category} · ${selected.description}`">
            <div class="flex flex-wrap items-end gap-3">
              <label><span class="fin-label">From</span><input v-model="from" type="date" class="fin-field w-40" :min="fin.ds.value.start" :max="fin.ds.value.end"></label>
              <label><span class="fin-label">To</span><input v-model="to" type="date" class="fin-field w-40" :min="fin.ds.value.start" :max="fin.ds.value.end"></label>
              <label v-for="fl in selected.filters" :key="fl"><span class="fin-label">{{ FILTER_OPTIONS[fl].label }}</span>
                <select v-model="params[fl]" class="fin-field w-auto min-w-[10rem]"><option :value="undefined">{{ fl === 'account' ? 'Hela Commercial Bank (1010)' : 'All' }}</option><option v-for="o in FILTER_OPTIONS[fl].options" :key="o.value" :value="o.value">{{ o.label }}</option></select>
              </label>
              <button type="button" class="fin-btn-primary" :disabled="generating" data-testid="generate-report" @click="generate"><FinIcon name="play" :size="15" />{{ generating ? 'Generating…' : 'Generate report' }}</button>
            </div>
            <p v-if="error" class="mt-3 rounded-lg bg-[#FDECEA] p-2.5 text-xs text-fin-bad" role="alert">{{ error }}</p>
          </FinCard>

          <div v-if="generating" class="fin-card mt-4 space-y-3 p-6" role="status"><div v-for="i in 5" :key="i" class="h-4 animate-pulse rounded bg-fin-bg" :style="{ width: `${90 - i * 10}%` }" /></div>
          <template v-else-if="result">
            <div class="mt-4 flex flex-wrap items-center gap-2">
              <p class="mr-auto text-xs text-fin-muted">Generated {{ fdatetime(generatedAt) }} · {{ result.rows.length.toLocaleString() }} rows</p>
              <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" data-testid="export-pdf" @click="doExport('pdf')"><FinIcon name="file-text" :size="15" />PDF</button>
              <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" data-testid="export-xlsx" @click="doExport('xlsx')"><FinIcon name="sheet" :size="15" />Excel</button>
              <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" data-testid="export-csv" @click="doExport('csv')"><FinIcon name="download" :size="15" />CSV</button>
              <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="doExport('print')"><FinIcon name="printer" :size="15" />Print</button>
            </div>
            <div :class="{ 'print-area': printing }" class="fin-card mt-3 p-5 sm:p-6" data-testid="report-preview">
              <div class="mb-5 flex flex-wrap items-start gap-3 border-b border-fin-line pb-4">
                <span class="grid size-10 place-items-center rounded-lg bg-fin-navy text-sm font-extrabold text-white">H</span>
                <div class="min-w-0 flex-1">
                  <p class="text-xs font-bold tracking-[0.18em] text-fin-muted uppercase">HelaMart (Pvt) Ltd · Finance</p>
                  <h2 class="text-lg font-bold">{{ selected.name }}</h2>
                  <p class="text-xs text-fin-muted">{{ fdate(from) }} – {{ fdate(to) }}<span v-if="filtersText"> · {{ filtersText }}</span><span v-if="result.note"> · {{ result.note }}</span></p>
                </div>
                <p class="text-right text-[0.7rem] text-fin-muted">Generated {{ fdatetime(generatedAt) }}<br>by {{ fin.user.value.name }}</p>
              </div>
              <div v-if="result.kpis.length" class="mb-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <FinStat v-for="k in result.kpis" :key="k.label" :label="k.label" :value="k.value" :note="k.note" />
              </div>
              <div v-if="result.chart && result.chart.labels.length" class="mb-5">
                <FinDonut v-if="result.chart.kind === 'donut'" :segments="result.chart.labels.map((l, i) => ({ label: l, value: result!.chart!.series[0]!.data[i] ?? 0 }))" />
                <FinChart v-else :labels="result.chart.labels" :series="result.chart.series.map((s) => ({ ...s, type: s.type ?? (result!.chart!.kind === 'line' ? 'line' : 'bar') }))" :stacked="result.chart.stacked" :format="result.chart.format ?? 'money'" :height="240" :title="selected.name" />
              </div>
              <FinEmpty v-if="!result.rows.length" title="No data for this period and filters" body="Widen the date range or clear a filter." />
              <div v-else class="overflow-x-auto rounded-lg border border-fin-line">
                <table class="w-full min-w-max text-xs">
                  <thead class="bg-fin-bg text-left text-fin-muted"><tr><th v-for="c in result.columns" :key="c.key" class="px-3 py-2 font-semibold whitespace-nowrap" :class="c.format === 'money' || c.format === 'number' || c.format === 'percent' ? 'text-right' : ''">{{ c.label }}</th></tr></thead>
                  <tbody>
                    <tr v-for="(row, i) in (printing ? result.rows : result.rows.slice(0, PREVIEW_ROWS))" :key="i" class="border-t border-fin-line/70">
                      <td v-for="c in result.columns" :key="c.key" class="px-3 py-1.5 whitespace-nowrap" :class="c.format === 'money' || c.format === 'number' || c.format === 'percent' ? 'text-right tabular-nums' : ''">{{ fmt(row[c.key], c.format) }}</td>
                    </tr>
                  </tbody>
                  <tfoot v-if="result.totals"><tr class="border-t-2 border-fin-ink bg-fin-bg/60 font-bold"><td v-for="c in result.columns" :key="c.key" class="px-3 py-2 whitespace-nowrap" :class="c.format === 'money' || c.format === 'number' || c.format === 'percent' ? 'text-right tabular-nums' : ''">{{ fmt(result.totals[c.key], c.format) }}</td></tr></tfoot>
                </table>
              </div>
              <p v-if="!printing && result.rows.length > PREVIEW_ROWS" class="mt-2 text-xs text-fin-muted">Showing the first {{ PREVIEW_ROWS }} of {{ result.rows.length.toLocaleString() }} rows — exports and print include every row.</p>
              <p class="mt-4 border-t border-fin-line pt-3 text-[0.68rem] text-fin-muted">{{ fin.settings.value.reports.footer }}</p>
            </div>
          </template>
        </template>
      </section>
    </div>
  </div>
</template>
