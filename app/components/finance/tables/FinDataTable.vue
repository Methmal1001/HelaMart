<script setup lang="ts" generic="T extends Record<string, any>">
import { exportCsv, exportXlsx, printArea, type ExportColumn } from '~/lib/finance/exporters'
import { fdate, fdatetime, money, num, pct } from '~/lib/finance/format'
import type { Column, Filter } from '~/lib/finance/table'

/**
 * Finance data table: search, dropdown filters, sorting, pagination, column visibility,
 * optional row selection, a totals row, CSV / Excel / print exports of the filtered rows,
 * and loading, empty and error states.
 */

const props = withDefaults(
  defineProps<{
    rows: T[]
    columns: Column<T>[]
    rowKey: string
    title?: string
    filters?: Filter[]
    pageSize?: number
    selectable?: boolean
    loading?: boolean
    error?: string | null
    emptyText?: string
    searchPlaceholder?: string
    exportName?: string
    clickable?: boolean
    dense?: boolean
    hideToolbar?: boolean
    initialSort?: { key: string; dir: 'asc' | 'desc' }
  }>(),
  { filters: () => [], pageSize: 10, emptyText: 'No records match these filters.', searchPlaceholder: 'Search…', clickable: false, dense: false, hideToolbar: false },
)
const emit = defineEmits<{ rowClick: [row: T]; retry: [] }>()
const selected = defineModel<string[]>('selected', { default: () => [] })
const fin = useFinance()
const access = useFinanceAccess()
const ui = useFinanceUi()

const q = ref('')
const filterVals = ref<Record<string, string>>({})
const sort = ref<{ key: string; dir: 'asc' | 'desc' } | null>(props.initialSort ?? null)
const page = ref(1)
const size = ref(props.pageSize)
const hidden = ref<Set<string>>(new Set(props.columns.filter((c) => c.hidden).map((c) => c.key)))
const showCols = ref(false)
const showExport = ref(false)
const printing = ref(false)

const visible = computed(() => props.columns.filter((c) => !hidden.value.has(c.key)))
const val = (c: Column<T>, r: T) => (c.value ? c.value(r) : r[c.key])

const filtered = computed(() => {
  const needle = q.value.trim().toLowerCase()
  return props.rows.filter((r) => {
    for (const f of props.filters) {
      const want = filterVals.value[f.key]
      if (want && (f.value ? f.value(r) : String(r[f.key])) !== want) return false
    }
    if (!needle) return true
    return props.columns.some((c) => {
      const v = val(c, r)
      return v !== null && v !== undefined && String(v).toLowerCase().includes(needle)
    })
  })
})
const sorted = computed(() => {
  if (!sort.value) return filtered.value
  const c = props.columns.find((x) => x.key === sort.value!.key)
  if (!c) return filtered.value
  const dir = sort.value.dir === 'asc' ? 1 : -1
  return [...filtered.value].sort((a, b) => {
    const x = val(c, a)
    const y = val(c, b)
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir
    return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }) * dir
  })
})
const pages = computed(() => Math.max(1, Math.ceil(sorted.value.length / size.value)))
const shown = computed(() => sorted.value.slice((page.value - 1) * size.value, page.value * size.value))
watch([q, filterVals, size, () => props.rows.length], () => (page.value = 1), { deep: true })
watch(pages, (p) => page.value > p && (page.value = p))

const totals = computed(() => {
  const cols = props.columns.filter((c) => c.total)
  if (!cols.length) return null
  const out: Record<string, number> = {}
  for (const c of cols) out[c.key] = filtered.value.reduce((s, r) => s + (Number(val(c, r)) || 0), 0)
  return out
})

function toggleSort(c: Column<T>) {
  if (c.sortable === false) return
  if (!sort.value || sort.value.key !== c.key) sort.value = { key: c.key, dir: c.format === 'money' || c.format === 'number' || c.format === 'date' || c.format === 'datetime' ? 'desc' : 'asc' }
  else sort.value = sort.value.dir === 'asc' ? { key: c.key, dir: 'desc' } : null
}
function fmt(c: Column<T>, v: unknown) {
  if (v === null || v === undefined || v === '') return '—'
  switch (c.format) {
    case 'money': return money(Number(v))
    case 'number': return num(Number(v))
    case 'percent': return pct(Number(v))
    case 'date': return fdate(String(v))
    case 'datetime': return fdatetime(Number(v))
    default: return String(v)
  }
}
const alignOf = (c: Column<T>) => c.align ?? (c.format === 'money' || c.format === 'number' || c.format === 'percent' ? 'right' : 'left')

const keyOf = (r: T) => String(r[props.rowKey])
const allOnPage = computed(() => shown.value.length > 0 && shown.value.every((r) => selected.value.includes(keyOf(r))))
function togglePage() {
  const keys = shown.value.map(keyOf)
  selected.value = allOnPage.value ? selected.value.filter((k) => !keys.includes(k)) : [...new Set([...selected.value, ...keys])]
}
function toggleRow(r: T) {
  const k = keyOf(r)
  selected.value = selected.value.includes(k) ? selected.value.filter((x) => x !== k) : [...selected.value, k]
}

function sheet() {
  const cols: ExportColumn[] = visible.value.map((c) => ({ key: c.key, label: c.label, kind: c.format === 'money' ? 'money' : c.format === 'number' || c.format === 'percent' ? 'number' : 'text' }))
  const rows = sorted.value.map((r) => Object.fromEntries(visible.value.map((c) => {
    const v = val(c, r)
    return [c.key, c.format === 'money' || c.format === 'number' || c.format === 'percent' ? Number(v) || 0 : c.format === 'date' ? fdate(String(v ?? '')) : c.format === 'datetime' ? fdatetime(Number(v)) : v ?? '']
  })))
  const t = totals.value ? Object.fromEntries(visible.value.map((c, i) => [c.key, totals.value![c.key] ?? (i === 0 ? 'Total' : '')])) : undefined
  return { title: props.exportName ?? props.title ?? 'Export', subtitle: `${sorted.value.length} records · exported ${fdatetime(Date.now())} · HelaMart Finance`, columns: cols, rows, totals: t }
}
function doExport(kind: 'csv' | 'xlsx' | 'print') {
  showExport.value = false
  const name = props.exportName ?? props.title ?? 'Export'
  if (kind === 'csv') exportCsv(sheet())
  else if (kind === 'xlsx') exportXlsx(sheet())
  else {
    printing.value = true
    nextTick(() => {
      printArea(name)
      printing.value = false
    })
  }
  fin.logExport(name, kind === 'csv' ? 'CSV' : kind === 'xlsx' ? 'Excel' : 'Print')
  if (kind !== 'print') ui.toast(`${name} exported (${sorted.value.length} rows, ${kind === 'csv' ? 'CSV' : 'Excel'})`)
}
const anyFilter = computed(() => !!q.value || Object.values(filterVals.value).some(Boolean))
function clearAll() {
  q.value = ''
  filterVals.value = {}
}
function closeMenus(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (!t.closest('[data-menu]')) {
    showCols.value = false
    showExport.value = false
  }
}
onMounted(() => document.addEventListener('click', closeMenus))
onBeforeUnmount(() => document.removeEventListener('click', closeMenus))
defineExpose({ filtered: sorted })
</script>

<template>
  <div class="min-w-0">
    <div v-if="!hideToolbar" class="mb-3 flex flex-wrap items-center gap-2">
      <label class="relative min-w-[12rem] flex-1 sm:max-w-xs">
        <FinIcon name="search" :size="15" class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fin-muted" />
        <input v-model="q" type="search" class="fin-field pl-8" :placeholder="searchPlaceholder" :aria-label="`Search ${title ?? 'table'}`">
      </label>
      <select v-for="f in filters" :key="f.key" v-model="filterVals[f.key]" class="fin-field w-auto min-w-[8.5rem] pr-8" :aria-label="f.label">
        <option value="">{{ f.label }}: All</option>
        <option v-for="o in f.options" :key="o" :value="o">{{ o }}</option>
      </select>
      <slot name="toolbar" />
      <button v-if="anyFilter" type="button" class="fin-btn h-9 px-2 text-xs text-fin-blue hover:underline" @click="clearAll">Clear filters</button>
      <div class="ml-auto flex items-center gap-2">
        <div class="relative" data-menu>
          <button type="button" class="fin-btn-ghost" :aria-expanded="showCols" @click="showCols = !showCols"><FinIcon name="columns" :size="15" /><span class="max-sm:hidden">Columns</span></button>
          <div v-if="showCols" class="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-fin-line bg-white p-2 shadow-lg">
            <p class="px-2 pb-1 text-[0.68rem] font-bold tracking-wide text-fin-muted uppercase">Show columns</p>
            <label v-for="c in columns" :key="c.key" class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-fin-bg">
              <input type="checkbox" class="accent-fin-blue" :checked="!hidden.has(c.key)" @change="hidden.has(c.key) ? hidden.delete(c.key) : hidden.add(c.key); hidden = new Set(hidden)">
              {{ c.label }}
            </label>
          </div>
        </div>
        <div v-if="access.can('fin.reports.export')" class="relative" data-menu>
          <button type="button" class="fin-btn-ghost" :aria-expanded="showExport" data-testid="export-button" @click="showExport = !showExport"><FinIcon name="download" :size="15" /><span class="max-sm:hidden">Export</span></button>
          <div v-if="showExport" class="absolute right-0 z-30 mt-1 w-48 rounded-lg border border-fin-line bg-white p-1 shadow-lg">
            <button type="button" class="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-sm hover:bg-fin-bg" @click="doExport('xlsx')"><FinIcon name="sheet" :size="15" />Excel (.xlsx)</button>
            <button type="button" class="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-sm hover:bg-fin-bg" @click="doExport('csv')"><FinIcon name="file-text" :size="15" />CSV</button>
            <button type="button" class="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-sm hover:bg-fin-bg" @click="doExport('print')"><FinIcon name="printer" :size="15" />Print / PDF</button>
          </div>
        </div>
      </div>
    </div>
    <slot name="above" :selected="selected" />

    <div class="overflow-x-auto rounded-lg border border-fin-line" :class="{ 'print-area': printing }">
      <p v-if="printing" class="p-3 text-sm font-bold">{{ exportName ?? title }} · {{ sorted.length }} records</p>
      <table class="w-full min-w-max text-left text-[0.8rem]">
        <thead class="bg-fin-bg/80">
          <tr class="border-b border-fin-line text-[0.7rem] font-bold tracking-wide text-fin-muted uppercase">
            <th v-if="selectable" class="w-9 px-3 py-2.5"><input type="checkbox" class="accent-fin-blue" :checked="allOnPage" aria-label="Select all on this page" @change="togglePage"></th>
            <th
              v-for="c in visible"
              :key="c.key"
              class="px-3 py-2.5 whitespace-nowrap"
              :class="[alignOf(c) === 'right' ? 'text-right' : alignOf(c) === 'center' ? 'text-center' : '', c.sortable === false ? '' : 'cursor-pointer select-none hover:text-fin-ink']"
              :aria-sort="sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined"
              @click="toggleSort(c)"
            >
              <span class="inline-flex items-center gap-1">{{ c.label }}<FinIcon v-if="c.sortable !== false" :name="sort?.key === c.key ? (sort.dir === 'asc' ? 'chevron-up' : 'chevron-down') : 'sort'" :size="12" :class="sort?.key === c.key ? 'text-fin-blue' : 'opacity-40'" /></span>
            </th>
            <th v-if="$slots.actions" class="px-3 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody v-if="loading">
          <tr v-for="i in 6" :key="i" class="border-b border-fin-line/70">
            <td v-for="c in visible.length + (selectable ? 1 : 0) + ($slots.actions ? 1 : 0)" :key="c" class="px-3 py-3"><div class="h-3.5 animate-pulse rounded bg-fin-bg" :style="{ width: `${50 + ((i * c) % 5) * 10}%` }" /></td>
          </tr>
        </tbody>
        <tbody v-else-if="error">
          <tr><td :colspan="visible.length + 2"><FinEmpty tone="error" title="Couldn't load these records" :body="error"><button type="button" class="fin-btn-ghost" @click="emit('retry')"><FinIcon name="refresh" :size="15" />Try again</button></FinEmpty></td></tr>
        </tbody>
        <tbody v-else-if="!shown.length">
          <tr><td :colspan="visible.length + 2"><FinEmpty :title="emptyText" :body="anyFilter ? 'Try a different search or clear the filters.' : undefined"><button v-if="anyFilter" type="button" class="fin-btn-ghost" @click="clearAll">Clear filters</button></FinEmpty></td></tr>
        </tbody>
        <tbody v-else>
          <tr
            v-for="r in (printing ? sorted : shown)"
            :key="keyOf(r)"
            class="border-b border-fin-line/70 last:border-0"
            :class="[clickable ? 'cursor-pointer hover:bg-fin-blue-50/50' : 'hover:bg-fin-bg/50', selected.includes(keyOf(r)) ? 'bg-fin-blue-50/60' : '']"
            @click="clickable && emit('rowClick', r)"
          >
            <td v-if="selectable" class="px-3" @click.stop><input type="checkbox" class="accent-fin-blue" :checked="selected.includes(keyOf(r))" :aria-label="`Select ${keyOf(r)}`" @change="toggleRow(r)"></td>
            <td v-for="c in visible" :key="c.key" class="px-3 whitespace-nowrap" :class="[dense ? 'py-1.5' : 'py-2.5', alignOf(c) === 'right' ? 'text-right tabular-nums' : alignOf(c) === 'center' ? 'text-center' : '', c.class]">
              <slot :name="`cell-${c.key}`" :row="r" :value="val(c, r)">
                <FinBadge v-if="c.format === 'status'" :status="String(val(c, r) ?? '')" />
                <template v-else>{{ fmt(c, val(c, r)) }}</template>
              </slot>
            </td>
            <td v-if="$slots.actions" class="px-3 py-1.5 text-right whitespace-nowrap" @click.stop><slot name="actions" :row="r" /></td>
          </tr>
        </tbody>
        <tfoot v-if="totals && !loading && shown.length">
          <tr class="border-t-2 border-fin-line bg-fin-bg/60 font-bold text-fin-ink">
            <td v-if="selectable" />
            <td v-for="(c, i) in visible" :key="c.key" class="px-3 py-2.5 whitespace-nowrap" :class="alignOf(c) === 'right' ? 'text-right tabular-nums' : ''">
              {{ totals[c.key] !== undefined ? fmt(c, totals[c.key]) : i === 0 ? `Total (${filtered.length})` : '' }}
            </td>
            <td v-if="$slots.actions" />
          </tr>
        </tfoot>
      </table>
    </div>

    <div v-if="!loading && !error && sorted.length" class="mt-3 flex flex-wrap items-center gap-3 text-xs text-fin-muted">
      <span class="tabular-nums">{{ ((page - 1) * size + 1).toLocaleString() }}–{{ Math.min(page * size, sorted.length).toLocaleString() }} of {{ sorted.length.toLocaleString() }}</span>
      <span v-if="selectable && selected.length" class="font-semibold text-fin-blue">{{ selected.length }} selected</span>
      <label class="flex items-center gap-1.5">Rows
        <select v-model.number="size" class="fin-field h-7 w-auto px-2 pr-7 text-xs"><option v-for="n in [10, 25, 50, 100]" :key="n" :value="n">{{ n }}</option></select>
      </label>
      <div class="ml-auto flex items-center gap-1">
        <button type="button" class="fin-btn-ghost h-7 px-2" :disabled="page <= 1" aria-label="First page" @click="page = 1"><FinIcon name="chevrons-left" :size="14" /></button>
        <button type="button" class="fin-btn-ghost h-7 px-2" :disabled="page <= 1" aria-label="Previous page" @click="page--"><FinIcon name="chevron-left" :size="14" /></button>
        <span class="px-2 tabular-nums">Page {{ page }} of {{ pages }}</span>
        <button type="button" class="fin-btn-ghost h-7 px-2" :disabled="page >= pages" aria-label="Next page" @click="page++"><FinIcon name="chevron-right" :size="14" /></button>
        <button type="button" class="fin-btn-ghost h-7 px-2" :disabled="page >= pages" aria-label="Last page" @click="page = pages"><FinIcon name="chevrons-right" :size="14" /></button>
      </div>
    </div>
  </div>
</template>
