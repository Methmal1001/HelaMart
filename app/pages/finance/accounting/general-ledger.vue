<script setup lang="ts">
import { ACCOUNTS, accountByCode, POSTING_ACCOUNTS } from '~/data/finance/master'
import { accountType, countsInLedger, openingDr } from '~/lib/finance/calc'
import { addDays, fyStart } from '~/lib/finance/dates'
import { exportCsv, exportXlsx, printArea } from '~/lib/finance/exporters'
import { fdate, money, r2 } from '~/lib/finance/format'
import { ACCOUNTING_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'General Ledger' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const route = useRoute()
const code = ref(String(route.query.account ?? '1010'))
const acc = computed(() => accountByCode(code.value))
const r = computed(() => f.range.value)
const isPl = computed(() => ['Revenue', 'Expense', 'COGS'].includes(accountType(code.value) ?? ''))
const debitNormal = computed(() => ['Asset', 'Expense', 'COGS'].includes(acc.value?.type ?? ''))

/** Opening: balance-sheet accounts carry forward; P&L accounts start each financial year at zero. */
const opening = computed(() => {
  const a = acc.value
  if (!a) return 0
  const startFrom = isPl.value ? fyStart(r.value.from) : null
  let v = isPl.value ? 0 : openingDr(a)
  for (const j of fin.ds.value.journals) {
    if (!countsInLedger(j) || j.day >= r.value.from) continue
    if (startFrom && j.day < startFrom) continue
    for (const l of j.lines) if (l.account === code.value) v += l.debit - l.credit
  }
  return r2(v)
})
const lines = computed(() => {
  const out: { day: string; number: string; id: string; memo: string; ref: string; debit: number; credit: number; balance: number }[] = []
  const js = fin.ds.value.journals.filter((j) => countsInLedger(j) && j.day >= r.value.from && j.day <= r.value.to).sort((a, b) => a.day.localeCompare(b.day) || a.number.localeCompare(b.number))
  let bal = opening.value
  for (const j of js) {
    for (const l of j.lines) {
      if (l.account !== code.value) continue
      bal = r2(bal + l.debit - l.credit)
      out.push({ day: j.day, number: j.number, id: j.id, memo: l.memo ?? j.memo, ref: j.source === 'System' ? j.kind : 'Manual', debit: l.debit, credit: l.credit, balance: bal })
    }
  }
  return out
})
const totals = computed(() => ({ debit: r2(lines.value.reduce((s, l) => s + l.debit, 0)), credit: r2(lines.value.reduce((s, l) => s + l.credit, 0)) }))
const closing = computed(() => r2(opening.value + totals.value.debit - totals.value.credit))
const show = (v: number) => `${money(Math.abs(v))} ${v >= 0 ? 'Dr' : 'Cr'}`
const printing = ref(false)
function exportAs(kind: 'csv' | 'xlsx' | 'print') {
  const title = `General ledger ${code.value} ${acc.value?.name}`
  if (kind === 'print') {
    printing.value = true
    nextTick(() => {
      printArea(title)
      printing.value = false
    })
  } else {
    const sheet = {
      title, subtitle: `${f.rangeText.value} · opening ${show(opening.value)} · closing ${show(closing.value)}`,
      columns: [{ key: 'day', label: 'Date' }, { key: 'number', label: 'Journal' }, { key: 'memo', label: 'Narration' }, { key: 'ref', label: 'Reference' }, { key: 'debit', label: 'Debit', kind: 'money' as const }, { key: 'credit', label: 'Credit', kind: 'money' as const }, { key: 'balance', label: 'Balance (Dr+)', kind: 'money' as const }],
      rows: [{ day: '', number: '', memo: 'Opening balance', ref: '', debit: '', credit: '', balance: opening.value }, ...lines.value.map((l) => ({ ...l, day: fdate(l.day) }))],
      totals: { day: '', number: '', memo: 'Totals', ref: '', debit: totals.value.debit, credit: totals.value.credit, balance: closing.value },
    }
    if (kind === 'csv') exportCsv(sheet)
    else exportXlsx(sheet)
    ui.toast('Ledger exported')
  }
  fin.logExport(title, kind)
}
</script>

<template>
  <div>
    <FinPageHeader title="General Ledger" description="Account-wise ledger with debits, credits, running balance and journal references." icon="list">
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" @click="exportAs('xlsx')"><FinIcon name="sheet" :size="15" />Excel</button>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" @click="exportAs('csv')"><FinIcon name="download" :size="15" />CSV</button>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="exportAs('print')"><FinIcon name="printer" :size="15" />Account statement</button>
    </FinPageHeader>
    <FinSubnav :links="ACCOUNTING_LINKS" />
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <select v-model="code" class="fin-field w-auto min-w-[18rem]" aria-label="Account" data-testid="gl-account">
        <optgroup v-for="t in ['Asset', 'Liability', 'Equity', 'Revenue', 'COGS', 'Expense']" :key="t" :label="t"><option v-for="a in POSTING_ACCOUNTS.filter((x) => x.type === t)" :key="a.code" :value="a.code">{{ a.code }} · {{ a.name }}</option></optgroup>
      </select>
      <FinDateFilter compact />
    </div>
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Opening balance" :value="show(opening)" :note="isPl ? 'P&L accounts restart each financial year' : fdate(addDays(r.from, -1))" />
      <FinStat label="Debits" :value="money(totals.debit)" :note="`${lines.filter((l) => l.debit).length} entries`" />
      <FinStat label="Credits" :value="money(totals.credit)" :note="`${lines.filter((l) => l.credit).length} entries`" />
      <FinStat label="Closing balance" :value="show(closing)" :note="fdate(r.to)" />
      <FinStat label="Normal balance" :value="debitNormal ? 'Debit' : 'Credit'" :note="acc?.group" />
    </div>
    <FinCard class="mt-4" :title="`${code} · ${acc?.name}`" :subtitle="f.rangeText.value" :pad="false">
      <div :class="{ 'print-area': printing }" class="overflow-x-auto">
        <div v-if="printing" class="p-4"><p class="text-lg font-bold">Account statement – {{ code }} {{ acc?.name }}</p><p class="text-sm">HelaMart (Pvt) Ltd · {{ f.rangeText.value }}</p></div>
        <table class="w-full min-w-max text-sm">
          <thead class="bg-fin-bg text-left text-xs text-fin-muted"><tr><th class="px-4 py-2">Date</th><th class="px-3 py-2">Journal</th><th class="px-3 py-2">Narration</th><th class="px-3 py-2">Reference</th><th class="px-3 py-2 text-right">Debit</th><th class="px-3 py-2 text-right">Credit</th><th class="px-4 py-2 text-right">Running balance</th></tr></thead>
          <tbody>
            <tr class="border-t border-fin-line/70 bg-fin-bg/40 font-semibold"><td class="px-4 py-2" colspan="6">Opening balance</td><td class="px-4 py-2 text-right tabular-nums">{{ show(opening) }}</td></tr>
            <tr v-if="!lines.length"><td colspan="7"><FinEmpty title="No postings to this account in the period" /></td></tr>
            <tr v-for="(l, i) in lines" :key="i" class="border-t border-fin-line/70 hover:bg-fin-bg/50">
              <td class="px-4 py-2">{{ fdate(l.day) }}</td>
              <td class="px-3 py-2"><NuxtLink :to="{ path: '/finance/accounting/journal-entries', query: { open: l.id } }" class="text-fin-blue hover:underline">{{ l.number }}</NuxtLink></td>
              <td class="px-3 py-2">{{ l.memo }}</td>
              <td class="px-3 py-2 text-xs text-fin-muted">{{ l.ref }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ l.debit ? money(l.debit) : '' }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ l.credit ? money(l.credit) : '' }}</td>
              <td class="px-4 py-2 text-right font-medium tabular-nums">{{ show(l.balance) }}</td>
            </tr>
          </tbody>
          <tfoot><tr class="border-t-2 border-fin-line font-bold"><td class="px-4 py-2" colspan="4">Totals / closing balance</td><td class="px-3 py-2 text-right tabular-nums">{{ money(totals.debit) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ money(totals.credit) }}</td><td class="px-4 py-2 text-right tabular-nums">{{ show(closing) }}</td></tr></tfoot>
        </table>
      </div>
    </FinCard>
    <p class="mt-2 text-xs text-fin-muted">{{ ACCOUNTS.length }} accounts in the chart. System journals summarise each posting type monthly; open a journal to see its lines.</p>
  </div>
</template>
