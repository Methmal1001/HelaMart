<script setup lang="ts">
import type { AuditEntry } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { FIN_USERS } from '~/data/finance/master'
import { toDate } from '~/lib/finance/dates'
import { fdatetime } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Audit & Compliance' })

const fin = useFinance()
const f = useFinanceFilters()
const r = computed(() => f.range.value)
const fromTs = computed(() => toDate(r.value.from).getTime())
const toTs = computed(() => toDate(r.value.to).getTime() + 86400000)
const all = computed(() => fin.ds.value.audit.filter((a) => a.ts >= fromTs.value && a.ts < toTs.value))
const tab = ref('all')
const VIEWS: Record<string, (a: AuditEntry) => boolean> = {
  all: () => true,
  user: (a) => a.action === 'Signed in' || a.action.startsWith('Failed sign-in') || a.action.startsWith('Switched'),
  transactions: (a) => /edited|changed|updated|recorded|paid|received|closed|posted adjustment/i.test(a.action),
  journals: (a) => a.module === 'General Ledger',
  approvals: (a) => /approved|rejected/i.test(a.action),
  refunds: (a) => a.module === 'Refunds' || a.module === 'Refunds & Chargebacks',
  recon: (a) => a.module === 'Reconciliation',
  expenses: (a) => a.module === 'Expenses',
  failed: (a) => a.status === 'Failed',
}
const rows = computed(() => all.value.filter(VIEWS[tab.value]!))
const cols: Column<AuditEntry>[] = [
  { key: 'id', label: 'Activity ID' }, { key: 'user', label: 'User' }, { key: 'role', label: 'Role', hidden: true }, { key: 'action', label: 'Action' }, { key: 'module', label: 'Module' },
  { key: 'ref', label: 'Reference ID' }, { key: 'prev', label: 'Previous value' }, { key: 'next', label: 'New value' }, { key: 'ts', label: 'Date & time', format: 'datetime' },
  { key: 'ip', label: 'IP address' }, { key: 'status', label: 'Activity status', format: 'status' },
]
const modules = computed(() => [...new Set(fin.ds.value.audit.map((a) => a.module))].sort())
const current = ref<AuditEntry | null>(null)
const open = computed({ get: () => !!current.value, set: (v) => !v && (current.value = null) })
const counts = computed(() => Object.fromEntries(Object.keys(VIEWS).map((k) => [k, all.value.filter(VIEWS[k]!).length])))
</script>

<template>
  <div>
    <FinPageHeader title="Audit & Compliance" description="Read-only trail of every finance action: who did what, when, from where, and what changed. Entries cannot be edited or deleted." icon="shield-check" />
    <FinDateFilter class="mb-5" />
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Activities" :value="all.length.toLocaleString()" :note="f.rangeText.value" />
      <FinStat label="Users active" :value="String(new Set(all.map((a) => a.user)).size)" :note="`of ${FIN_USERS.length} finance users`" />
      <FinStat label="Approvals & rejections" :value="String(counts.approvals)" />
      <FinStat label="Failed operations" :value="String(counts.failed)" tone="bad" note="Failed sign-ins, blocked actions" />
      <FinStat label="Journal changes" :value="String(counts.journals)" />
    </div>
    <div class="mt-4 flex items-center gap-2 rounded-lg border border-fin-line bg-white px-4 py-2.5 text-xs text-fin-muted"><FinIcon name="lock" :size="14" />Audit history is append-only. Exports are themselves recorded in the trail.</div>
    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'all', label: 'All activity', count: counts.all }, { id: 'user', label: 'User actions', count: counts.user }, { id: 'transactions', label: 'Transaction changes', count: counts.transactions }, { id: 'journals', label: 'Journal history', count: counts.journals }, { id: 'approvals', label: 'Approval history', count: counts.approvals }, { id: 'refunds', label: 'Refund approvals', count: counts.refunds }, { id: 'recon', label: 'Reconciliation', count: counts.recon }, { id: 'expenses', label: 'Expense approvals', count: counts.expenses }, { id: 'failed', label: 'Failed operations', count: counts.failed }]" />
      <FinDataTable :rows="rows" :columns="cols" :filters="[{ key: 'user', label: 'User', options: FIN_USERS.map((u) => u.name) }, { key: 'module', label: 'Module', options: modules }, { key: 'status', label: 'Status', options: ['Success', 'Failed'] }]" row-key="id" title="Audit trail" :page-size="25" clickable dense search-placeholder="Search action, reference, value…" @row-click="(a) => (current = a)" />
    </FinCard>
    <FinModal v-model="open" :title="current ? current.id : ''" :subtitle="current ? fdatetime(current.ts) : ''" size="sm">
      <dl v-if="current" class="grid grid-cols-2 gap-3 text-sm">
        <div><dt class="text-xs text-fin-muted">User</dt><dd class="font-semibold">{{ current.user }}</dd></div>
        <div><dt class="text-xs text-fin-muted">Role</dt><dd>{{ current.role }}</dd></div>
        <div class="col-span-2"><dt class="text-xs text-fin-muted">Action</dt><dd class="font-semibold">{{ current.action }}</dd></div>
        <div><dt class="text-xs text-fin-muted">Module</dt><dd>{{ current.module }}</dd></div>
        <div><dt class="text-xs text-fin-muted">Reference</dt><dd>{{ current.ref }}</dd></div>
        <div class="rounded-lg bg-[#FDECEA]/60 p-2.5"><dt class="text-xs text-fin-muted">Previous value</dt><dd class="font-mono text-xs">{{ current.prev }}</dd></div>
        <div class="rounded-lg bg-[#E8F5EE]/70 p-2.5"><dt class="text-xs text-fin-muted">New value</dt><dd class="font-mono text-xs">{{ current.next }}</dd></div>
        <div><dt class="text-xs text-fin-muted">IP address</dt><dd>{{ current.ip }}</dd></div>
        <div><dt class="text-xs text-fin-muted">Status</dt><dd><FinBadge :status="current.status" /></dd></div>
      </dl>
    </FinModal>
  </div>
</template>
