<script setup lang="ts">
import type { ReconItem } from '~/types/finance'
import { autoMatch, manualMatch, reconSummary, unmatch } from '~/lib/finance/recon'
import { today } from '~/lib/finance/dates'
import { fdate, money, r2 } from '~/lib/finance/format'
import { RECON_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Reconciliation Workspace' })

const fin = useFinance()
const can = useFinanceAccess().can
const ui = useFinanceUi()
const route = useRoute()
const setId = ref(String(route.query.set ?? 'REC-BANK'))
const set = computed(() => fin.ds.value.recon.find((s) => s.id === setId.value) ?? fin.ds.value.recon[0]!)
// The set object keeps its identity when its lines change, so derived values track the data version.
const sum = computed(() => {
  void fin.version.value
  return reconSummary(set.value)
})
const left = ref<string[]>([])
const right = ref<string[]>([])
const VIEWS = ['open', 'all', 'matched'] as const
const filter = ref<(typeof VIEWS)[number]>('open')
const q = ref('')
watch(setId, () => {
  left.value = []
  right.value = []
})
const show = (i: ReconItem) => (filter.value === 'all' || (filter.value === 'open' ? i.status !== 'Matched' : i.status === 'Matched')) && (!q.value || `${i.reference} ${i.description} ${i.amount}`.toLowerCase().includes(q.value.toLowerCase()))
const internal = computed(() => {
  void fin.version.value
  return set.value.internal.filter(show)
})
const external = computed(() => {
  void fin.version.value
  return set.value.external.filter(show)
})
const selLeft = computed(() => r2(set.value.internal.filter((i) => left.value.includes(i.id)).reduce((s, i) => s + i.amount, 0)))
const selRight = computed(() => r2(set.value.external.filter((i) => right.value.includes(i.id)).reduce((s, i) => s + i.amount, 0)))
const toggle = (list: typeof left, id: string) => (list.value = list.value.includes(id) ? list.value.filter((x) => x !== id) : [...list.value, id])
const sides = computed(() => [
  { key: 'L' as const, title: 'Internal system transactions', sub: 'HelaMart books', list: internal.value },
  { key: 'R' as const, title: set.value.source === 'Bank Statement' ? 'Bank statement' : set.value.source === 'Payment Gateway' ? 'Gateway settlement report' : 'Cashier / bank records', sub: 'External source', list: external.value },
])
const isSel = (k: 'L' | 'R', id: string) => (k === 'L' ? left : right).value.includes(id)
const toggleSel = (k: 'L' | 'R', id: string) => toggle(k === 'L' ? left : right, id)

const running = ref(false)
function runAuto() {
  running.value = true
  setTimeout(() => {
    const n = autoMatch(set.value, today())
    fin.audit('Ran auto-match', 'Reconciliation', set.value.id, '—', `${n} pairs matched`)
    fin.saveReconItems(set.value.id)
    fin.touch()
    running.value = false
    ui.toast(`Auto-match paired ${n} transactions · ${sum.value.unmatched} still open`)
  }, 600)
}
function matchSelected() {
  if (!left.value.length || !right.value.length) return ui.error('Select at least one line on each side')
  const res = manualMatch(set.value, left.value, right.value)
  fin.saveReconItems(set.value.id)
  fin.audit('Matched transactions manually', 'Reconciliation', set.value.id, 'Unmatched', `${res.status}${res.diff ? ` (difference ${money(res.diff)})` : ''}`)
  fin.touch()
  ui.toast(res.status === 'Matched' ? 'Lines matched' : `Partially matched — difference ${money(res.diff)}`)
  left.value = []
  right.value = []
}
function unmatchSelected() {
  unmatch(set.value, [...left.value, ...right.value])
  fin.saveReconItems(set.value.id)
  fin.audit('Unmatched transactions', 'Reconciliation', set.value.id, 'Matched', 'Pending Review')
  fin.touch()
  left.value = []
  right.value = []
}
function markReview(flag: ReconItem['flag'] | null = null) {
  for (const i of [...set.value.internal, ...set.value.external]) {
    if (left.value.includes(i.id) || right.value.includes(i.id)) {
      i.status = flag ? 'Discrepancy Detected' : 'Pending Review'
      i.flag = flag
      i.matchId = null
    }
  }
  fin.saveReconItems(set.value.id)
  fin.touch()
  left.value = []
  right.value = []
}
async function submit() {
  const s = sum.value
  const ok = await ui.confirm({ title: 'Submit reconciliation for approval?', body: `${s.matched} matched, ${s.unmatched} open lines, book vs statement difference ${money(s.difference)}. A Finance Manager will review it.`, confirmLabel: 'Submit' })
  if (ok === false) return
  const id = fin.submitReconRun(set.value.id, s.matched, s.unmatched, s.difference)
  if (!id) return
  ui.toast(`Reconciliation ${id} submitted for approval`)
}

// Simulated statement import with validation (shows the error state for unsupported files).
const importOpen = ref(false)
const file = ref<File | null>(null)
const importError = ref('')
const importing = ref(false)
function onFile(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0] ?? null
  importError.value = ''
}
function doImport() {
  if (!file.value) return (importError.value = 'Choose a statement file first.')
  if (!/\.(csv|xlsx|ofx)$/i.test(file.value.name)) return (importError.value = `“${file.value.name}” isn't a supported statement (CSV, XLSX or OFX).`)
  importing.value = true
  setTimeout(() => {
    importing.value = false
    importOpen.value = false
    ui.toast(`Read ${file.value!.name} — prototype keeps the sample statement lines`)
    file.value = null
  }, 900)
}
const ST_CLS: Record<string, string> = { Matched: 'border-l-fin-good', 'Partially Matched': 'border-l-[#D08A1E]', Unmatched: 'border-l-fin-bad', 'Pending Review': 'border-l-fin-line', 'Discrepancy Detected': 'border-l-fin-bad' }
</script>

<template>
  <div>
    <FinPageHeader title="Reconciliation Workspace" description="Book entries on the left, bank / gateway / cashier records on the right. Auto-match, or select lines on both sides and match them." icon="scale">
      <button v-if="can('fin.recon.manage')" type="button" class="fin-btn-ghost" @click="importOpen = true"><FinIcon name="upload" :size="15" />Import statement</button>
      <button v-if="can('fin.recon.manage')" type="button" class="fin-btn-primary" :disabled="running" data-testid="auto-match" @click="runAuto"><FinIcon name="wand" :size="15" />{{ running ? 'Matching…' : 'Auto-match' }}</button>
    </FinPageHeader>
    <FinSubnav :links="RECON_LINKS" />
    <FinTabs v-model="setId" :tabs="fin.ds.value.recon.map((s) => ({ id: s.id, label: s.source, count: reconSummary(s).unmatched }))" />

    <div class="fin-card mb-4 p-4">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <div><p class="text-xs text-fin-muted">Reconciling</p><p class="font-bold">{{ set.title }}</p><p class="text-xs text-fin-muted">{{ fdate(set.from) }} – {{ fdate(set.to) }}</p></div>
        <div><p class="text-xs text-fin-muted">Book total</p><p class="font-bold tabular-nums">{{ money(sum.bookTotal) }}</p></div>
        <div><p class="text-xs text-fin-muted">Statement total</p><p class="font-bold tabular-nums">{{ money(sum.statementTotal) }}</p></div>
        <div><p class="text-xs text-fin-muted">Difference</p><p class="font-bold tabular-nums" :class="Math.abs(sum.difference) >= 0.01 ? 'text-fin-bad' : 'text-fin-good'">{{ money(sum.difference) }}</p></div>
        <div><p class="text-xs text-fin-muted">Open (book / statement)</p><p class="font-bold tabular-nums">{{ money(sum.openInternal) }} / {{ money(sum.openExternal) }}</p></div>
        <div class="ml-auto flex flex-wrap gap-1.5">
          <FinBadge v-for="(n, st) in sum.internal" :key="st" :status="String(st)" />
        </div>
      </div>
    </div>

    <div class="sticky top-14 z-20 -mx-1 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-fin-line bg-white/95 px-3 py-2 backdrop-blur">
      <div class="flex rounded-md border border-fin-line p-0.5 text-xs font-semibold">
        <button v-for="o in VIEWS" :key="o" type="button" class="rounded px-2.5 py-1 capitalize" :class="filter === o ? 'bg-fin-navy text-white' : 'text-fin-muted'" @click="filter = o">{{ o }}</button>
      </div>
      <input v-model="q" type="search" class="fin-field h-8 w-48" placeholder="Filter lines…" aria-label="Filter lines">
      <span class="text-xs text-fin-muted tabular-nums">Selected: book {{ money(selLeft) }} · statement {{ money(selRight) }} · <b :class="Math.abs(selLeft - selRight) >= 0.01 ? 'text-fin-bad' : 'text-fin-good'">diff {{ money(selLeft - selRight) }}</b></span>
      <div v-if="can('fin.recon.manage')" class="ml-auto flex flex-wrap gap-1.5">
        <button type="button" class="fin-btn-teal h-8 text-xs" :disabled="!left.length || !right.length" data-testid="match-selected" @click="matchSelected"><FinIcon name="link" :size="14" />Match selected</button>
        <button type="button" class="fin-btn-ghost h-8 text-xs" :disabled="!left.length && !right.length" @click="unmatchSelected"><FinIcon name="unlink" :size="14" />Unmatch</button>
        <button type="button" class="fin-btn-ghost h-8 text-xs" :disabled="!right.length" @click="markReview('Duplicate')">Flag duplicate</button>
        <button type="button" class="fin-btn-ghost h-8 text-xs" :disabled="!left.length && !right.length" @click="markReview()">Pending review</button>
        <button type="button" class="fin-btn-primary h-8 text-xs" @click="submit">Submit for approval</button>
      </div>
    </div>

    <div class="grid gap-4 lg:grid-cols-2">
      <FinCard v-for="side in sides" :key="side.key" :title="side.title" :subtitle="`${side.sub} · ${side.list.length} lines shown`" :pad="false">
        <FinEmpty v-if="!side.list.length" :title="filter === 'open' ? 'Nothing left to match on this side' : 'No lines'" icon="check-circle" />
        <ul v-else class="max-h-[34rem] divide-y divide-fin-line/70 overflow-y-auto">
          <li v-for="i in side.list" :key="i.id">
            <label class="flex cursor-pointer items-start gap-3 border-l-4 px-4 py-2.5 hover:bg-fin-bg/60" :class="[ST_CLS[i.status], isSel(side.key, i.id) ? 'bg-fin-blue-50/70' : '']">
              <input v-if="can('fin.recon.manage')" type="checkbox" class="mt-1 accent-fin-blue" :checked="isSel(side.key, i.id)" :aria-label="`Select ${i.reference}`" @change="toggleSel(side.key, i.id)">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ i.description }}</p>
                <p class="truncate text-[0.7rem] text-fin-muted">{{ fdate(i.day) }} · {{ i.reference }}<span v-if="i.matchId"> · {{ i.matchId }}</span></p>
              </div>
              <div class="text-right">
                <p class="text-sm font-semibold tabular-nums" :class="i.amount < 0 ? '' : 'text-fin-good'">{{ money(i.amount) }}</p>
                <div class="mt-0.5 flex flex-wrap justify-end gap-1"><FinBadge :status="i.status" /><FinBadge v-if="i.flag" :status="i.flag" /></div>
              </div>
            </label>
          </li>
        </ul>
      </FinCard>
    </div>

    <FinModal v-model="importOpen" title="Import statement" subtitle="CSV, XLSX or OFX from the bank or gateway portal" size="sm">
      <label class="block rounded-lg border-2 border-dashed border-fin-line p-6 text-center hover:border-fin-blue">
        <FinIcon name="upload" class="mx-auto text-fin-muted" />
        <span class="mt-2 block text-sm font-semibold">{{ file ? file.name : 'Choose a statement file' }}</span>
        <span class="text-xs text-fin-muted">Max 5 MB</span>
        <input type="file" class="sr-only" @change="onFile">
      </label>
      <p v-if="importError" class="mt-3 rounded-lg bg-[#FDECEA] p-2.5 text-xs text-fin-bad" role="alert">{{ importError }}</p>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="importOpen = false">Cancel</button>
        <button type="button" class="fin-btn-primary" :disabled="importing" @click="doImport">{{ importing ? 'Reading…' : 'Import' }}</button>
      </template>
    </FinModal>
  </div>
</template>
