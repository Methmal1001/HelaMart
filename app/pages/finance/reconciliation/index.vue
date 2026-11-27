<script setup lang="ts">
import type { ReconRun, ReconStatus } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { reconSummary } from '~/lib/finance/recon'
import { fdate, money } from '~/lib/finance/format'
import { RECON_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Reconciliation' })

const fin = useFinance()
const ui = useFinanceUi()
const sets = computed(() => fin.ds.value.recon.map((s) => ({ set: s, sum: reconSummary(s) })))
const STATUSES: ReconStatus[] = ['Matched', 'Partially Matched', 'Unmatched', 'Pending Review', 'Discrepancy Detected']
const totals = computed(() => Object.fromEntries(STATUSES.map((st) => [st, sets.value.reduce((s, x) => s + x.sum.internal[st] + x.sum.external[st], 0)])) as Record<ReconStatus, number>)
const differences = computed(() => fin.ds.value.recon.flatMap((s) => [...s.internal.map((i) => ({ ...i, side: 'Book', source: s.source })), ...s.external.map((i) => ({ ...i, side: 'Statement', source: s.source }))]).filter((i) => i.status === 'Partially Matched' || i.status === 'Discrepancy Detected'))
const unreconciledBank = computed(() => fin.ds.value.bankTxns.filter((t) => !t.reconciled && t.accountId.startsWith('BA')))

const cols: Column<ReconRun>[] = [
  { key: 'id', label: 'Run' }, { key: 'source', label: 'Source' }, { key: 'account', label: 'Account / channel' }, { key: 'period', label: 'Period' },
  { key: 'matched', label: 'Matched', format: 'number' }, { key: 'unmatched', label: 'Unmatched', format: 'number' }, { key: 'difference', label: 'Difference', format: 'money' },
  { key: 'preparedBy', label: 'Prepared by' }, { key: 'approvedBy', label: 'Approved by' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'status', label: 'Status', format: 'status' },
]
async function decide(run: ReconRun, ok: boolean) {
  const reason = await ui.confirm(ok ? { title: `Approve ${run.id}?`, body: `${run.source} – ${run.account}, ${run.period}. Difference ${money(run.difference)}.`, confirmLabel: 'Approve' } : { title: `Reject ${run.id}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'What needs to change?', required: true } })
  if (reason === false) return
  if (fin.decideReconRun(run.id, ok, reason)) ui.toast(ok ? `Reconciliation ${run.id} approved` : `Reconciliation ${run.id} sent back`)
  else ui.error(`Your role (${fin.role.value}) can't approve reconciliations`)
}
</script>

<template>
  <div>
    <FinPageHeader title="Bank & Payment Reconciliation" description="Match the books against bank statements, gateway settlement reports, COD handovers and store deposits." icon="scale">
      <NuxtLink to="/finance/reconciliation/workspace" class="fin-btn-primary"><FinIcon name="scale" :size="15" />Open workspace</NuxtLink>
    </FinPageHeader>
    <FinSubnav :links="RECON_LINKS" />

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat v-for="st in STATUSES" :key="st" :label="st" :value="totals[st].toLocaleString()" note="Book + statement lines" :tone="st === 'Matched' ? 'good' : st === 'Discrepancy Detected' || st === 'Unmatched' ? 'bad' : 'warn'" />
      <FinStat label="Unreconciled bank entries" :value="unreconciledBank.length.toLocaleString()" :note="money(unreconciledBank.reduce((s, t) => s + t.inflow - t.outflow, 0))" tone="warn" />
    </div>

    <div class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <FinCard v-for="x in sets" :key="x.set.id">
        <div class="flex items-start gap-2">
          <div class="min-w-0 flex-1"><p class="text-xs font-semibold text-fin-muted">{{ x.set.source }}</p><p class="truncate text-sm font-bold">{{ x.set.title }}</p><p class="text-[0.7rem] text-fin-muted">{{ fdate(x.set.from) }} – {{ fdate(x.set.to) }}</p></div>
        </div>
        <dl class="mt-3 space-y-1 text-xs">
          <div class="flex justify-between"><dt class="text-fin-muted">Book lines</dt><dd class="tabular-nums">{{ x.set.internal.length }} · {{ money(x.sum.bookTotal) }}</dd></div>
          <div class="flex justify-between"><dt class="text-fin-muted">Statement lines</dt><dd class="tabular-nums">{{ x.set.external.length }} · {{ money(x.sum.statementTotal) }}</dd></div>
          <div class="flex justify-between font-semibold"><dt>Difference</dt><dd class="tabular-nums" :class="Math.abs(x.sum.difference) >= 0.01 ? 'text-fin-bad' : 'text-fin-good'">{{ money(x.sum.difference) }}</dd></div>
          <div class="flex justify-between"><dt class="text-fin-muted">Matched</dt><dd class="tabular-nums">{{ x.sum.matched }} / {{ x.set.internal.length }}</dd></div>
        </dl>
        <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-[#EEF1F5]"><div class="h-full rounded-full bg-fin-teal" :style="{ width: `${x.set.internal.length ? (x.sum.matched / x.set.internal.length) * 100 : 0}%` }" /></div>
        <NuxtLink :to="{ path: '/finance/reconciliation/workspace', query: { set: x.set.id } }" class="fin-btn-ghost mt-3 h-8 w-full text-xs">Reconcile</NuxtLink>
      </FinCard>
    </div>

    <FinCard class="mt-4" title="Reconciliation differences" subtitle="Partially matched lines and detected discrepancies (run auto-match in the workspace to detect them)">
      <FinDataTable :rows="differences" :columns="[{ key: 'source', label: 'Source' }, { key: 'side', label: 'Side' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'reference', label: 'Reference' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount', format: 'money' }, { key: 'flag', label: 'Issue' }, { key: 'status', label: 'Status', format: 'status' }]" row-key="id" title="Reconciliation differences" empty-text="No differences yet — run auto-match in the workspace." :page-size="5" />
    </FinCard>

    <FinCard class="mt-4" title="Reconciliation history & approval" subtitle="Each completed reconciliation is reviewed and approved by a Finance Manager">
      <FinDataTable :rows="fin.ds.value.reconRuns" :columns="cols" :filters="[{ key: 'source', label: 'Source', options: ['Bank Statement', 'Payment Gateway', 'COD Collections', 'Shop Collections'] }, { key: 'status', label: 'Status', options: ['Approved', 'Pending Approval', 'In Progress', 'Rejected'] }]" row-key="id" title="Reconciliation history">
        <template #actions="{ row }">
          <template v-if="row.status === 'Pending Approval'">
            <button type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="decide(row, true)">Approve</button>
            <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="decide(row, false)">Reject</button>
          </template>
          <span v-else class="text-xs text-fin-muted">—</span>
        </template>
      </FinDataTable>
    </FinCard>
  </div>
</template>
