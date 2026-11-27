<script setup lang="ts">
import type { Journal } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { accountName } from '~/data/finance/master'
import { inRange } from '~/lib/finance/calc'
import { fdate, money, r2 } from '~/lib/finance/format'
import { ACCOUNTING_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Journal Entries' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const route = useRoute()
const scope = ref<'period' | 'all'>('period')
const list = computed(() => fin.ds.value.journals.filter((j) => scope.value === 'all' || inRange(j.day, f.range.value) || j.status === 'Draft' || j.status === 'Pending Approval'))
const total = (j: Journal) => r2(j.lines.reduce((s, l) => s + l.debit, 0))
const cols: Column<Journal>[] = [
  { key: 'number', label: 'Journal no.' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'memo', label: 'Narration' }, { key: 'source', label: 'Source' },
  { key: 'lines', label: 'Lines', value: (j) => j.lines.length, format: 'number' }, { key: 'amount', label: 'Amount (Dr = Cr)', value: total, format: 'money' },
  { key: 'createdBy', label: 'Prepared by' }, { key: 'approvedBy', label: 'Approved by', hidden: true }, { key: 'status', label: 'Status', format: 'status' },
]
const formOpen = ref(false)
const current = ref<Journal | null>(null)
const open = computed({ get: () => !!current.value, set: (v) => !v && (current.value = null) })
onMounted(() => {
  const id = route.query.open
  if (id) current.value = fin.ds.value.journals.find((j) => j.id === id) ?? null
})
const history = computed(() => (current.value ? fin.ds.value.audit.filter((a) => a.ref === current.value!.id) : []))
async function decide(ok: boolean) {
  const j = current.value
  if (!j) return
  const reason = ok ? '' : await ui.confirm({ title: `Reject ${j.number}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'Reason', required: true } })
  if (reason === false) return
  if (fin.decideJournal(j.id, ok, reason)) ui.toast(ok ? `${j.number} posted to the ledger` : `${j.number} rejected`)
  else ui.error(j.createdBy === fin.user.value.name ? 'Dual control: you prepared this journal, so someone else must approve it' : `Your role (${fin.role.value}) can't post journals`)
}
async function reverse() {
  const j = current.value
  if (!j) return
  const ok = await ui.confirm({ title: `Reverse ${j.number}?`, body: 'A reversing entry dated today will be posted with debits and credits swapped.', tone: 'danger', confirmLabel: 'Post reversal' })
  if (ok === false) return
  fin.reverseJournal(j.id)
  ui.toast(`${j.number} reversed`)
  current.value = null
}
function submit() {
  if (!current.value) return
  fin.submitJournal(current.value.id)
  ui.toast(`${current.value.number} submitted for approval`)
}
async function remove() {
  const j = current.value
  if (!j) return
  const ok = await ui.confirm({ title: `Delete draft ${j.number}?`, tone: 'danger', confirmLabel: 'Delete' })
  if (ok === false) return
  fin.deleteDraft(j.id)
  current.value = null
  ui.toast('Draft deleted')
}
</script>

<template>
  <div>
    <FinPageHeader title="Journal Entries" description="Monthly system postings and manual journals. Drafts and journals awaiting approval are always listed." icon="edit">
      <button v-if="can('fin.ledger.manage')" type="button" class="fin-btn-primary" data-testid="new-journal" @click="formOpen = true"><FinIcon name="plus" :size="15" />New journal entry</button>
    </FinPageHeader>
    <FinSubnav :links="ACCOUNTING_LINKS" />
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <FinDateFilter compact />
      <label class="flex items-center gap-2 text-xs text-fin-muted"><input type="checkbox" class="accent-fin-blue" :checked="scope === 'all'" @change="scope = scope === 'all' ? 'period' : 'all'">Show all periods (journal history)</label>
    </div>
    <div class="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Posted" :value="String(list.filter((j) => j.status === 'Posted').length)" tone="good" />
      <FinStat label="Pending approval" :value="String(list.filter((j) => j.status === 'Pending Approval').length)" tone="warn" />
      <FinStat label="Drafts" :value="String(list.filter((j) => j.status === 'Draft').length)" />
      <FinStat label="Reversed" :value="String(list.filter((j) => j.status === 'Reversed').length)" />
      <FinStat label="Manual journals" :value="String(list.filter((j) => j.source === 'Manual').length)" />
    </div>
    <FinCard>
      <FinDataTable :rows="list" :columns="cols" :filters="[{ key: 'status', label: 'Status', options: ['Draft', 'Pending Approval', 'Posted', 'Reversed', 'Rejected'] }, { key: 'source', label: 'Source', options: ['System', 'Manual'] }]" row-key="id" title="Journal entries" clickable @row-click="(j) => (current = j)" />
    </FinCard>

    <FinJournalForm v-model="formOpen" />

    <FinModal v-model="open" :title="current ? current.number : ''" :subtitle="current ? `${fdate(current.day)} · ${current.source} · prepared by ${current.createdBy}` : ''" size="lg">
      <template v-if="current">
        <div class="mb-3 flex flex-wrap items-center gap-2"><FinBadge :status="current.status" size="md" /><span v-if="current.reversalOf" class="chip bg-fin-bg text-fin-muted">Reverses {{ current.reversalOf }}</span></div>
        <p class="mb-3 text-sm font-semibold">{{ current.memo }}</p>
        <div class="overflow-x-auto rounded-lg border border-fin-line">
          <table class="w-full text-sm">
            <thead class="bg-fin-bg text-left text-xs text-fin-muted"><tr><th class="px-3 py-2">Account</th><th class="px-3 py-2">Memo</th><th class="px-3 py-2 text-right">Debit</th><th class="px-3 py-2 text-right">Credit</th></tr></thead>
            <tbody>
              <tr v-for="(l, i) in current.lines" :key="i" class="border-t border-fin-line/70">
                <td class="px-3 py-1.5" :class="l.credit ? 'pl-8' : ''"><NuxtLink :to="{ path: '/finance/accounting/general-ledger', query: { account: l.account } }" class="hover:text-fin-blue hover:underline">{{ l.account }} · {{ accountName(l.account) }}</NuxtLink></td>
                <td class="px-3 py-1.5 text-xs text-fin-muted">{{ l.memo }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ l.debit ? money(l.debit) : '' }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ l.credit ? money(l.credit) : '' }}</td>
              </tr>
            </tbody>
            <tfoot><tr class="border-t-2 border-fin-line font-bold"><td class="px-3 py-2" colspan="2">Totals</td><td class="px-3 py-2 text-right tabular-nums">{{ money(current.lines.reduce((s, l) => s + l.debit, 0)) }}</td><td class="px-3 py-2 text-right tabular-nums">{{ money(current.lines.reduce((s, l) => s + l.credit, 0)) }}</td></tr></tfoot>
          </table>
        </div>
        <template v-if="history.length">
          <p class="mt-4 mb-1 text-xs font-bold text-fin-muted uppercase">Journal history</p>
          <ul class="space-y-1 text-xs"><li v-for="h in history" :key="h.id"><b>{{ h.user }}</b> · {{ h.action }} · {{ h.next }}</li></ul>
        </template>
      </template>
      <template #footer>
        <template v-if="current?.status === 'Pending Approval'">
          <button type="button" class="fin-btn-ghost text-fin-bad" @click="decide(false)">Reject</button>
          <button type="button" class="fin-btn-teal" data-testid="journal-approve" @click="decide(true)">Approve & post</button>
        </template>
        <template v-else-if="current?.status === 'Draft' && can('fin.ledger.manage')">
          <button type="button" class="fin-btn-ghost text-fin-bad" @click="remove">Delete draft</button>
          <button type="button" class="fin-btn-primary" @click="submit">Submit for approval</button>
        </template>
        <button v-else-if="current?.status === 'Posted' && current.source === 'Manual' && !current.reversalOf && can('fin.ledger.manage')" type="button" class="fin-btn-ghost" @click="reverse"><FinIcon name="undo" :size="15" />Reverse</button>
        <button type="button" class="fin-btn-ghost" @click="current = null">Close</button>
      </template>
    </FinModal>
  </div>
</template>
