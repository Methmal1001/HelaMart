<script setup lang="ts">
import type { Approval, ApprovalKind, FinRole } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { APPROVAL_LIMITS } from '~/data/finance/governance'
import { APPROVAL_SECTION } from '~/data/finance/access'
import { fdatetime, money } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Approvals' })

const fin = useFinance()
const ui = useFinanceUi()
const tab = ref('mine')
const access = useFinanceAccess()
/** Only approvals from sections you can open. */
const all = computed(() => fin.ds.value.approvals.filter((a) => access.can(APPROVAL_SECTION[a.kind])))
const pending = computed(() => all.value.filter((a) => a.status === 'Pending'))
const mine = computed(() => pending.value.filter((a) => fin.canApprove(a)))
const history = computed(() => all.value.filter((a) => a.status !== 'Pending'))
const rows = computed(() => (tab.value === 'mine' ? mine.value : tab.value === 'pending' ? pending.value : history.value))
const KINDS = computed<ApprovalKind[]>(() => (['Expense', 'Refund', 'Supplier Payment', 'Journal Entry', 'Bank Transfer', 'Budget', 'Reconciliation'] as ApprovalKind[]).filter((k) => access.can(APPROVAL_SECTION[k])))
const ICON: Record<ApprovalKind, string> = { Expense: 'receipt', Refund: 'undo', 'Supplier Payment': 'truck', 'Journal Entry': 'edit', 'Bank Transfer': 'arrow-left-right', Budget: 'target', Reconciliation: 'scale' }
const LINK: Record<ApprovalKind, (a: Approval) => string | { path: string; query: Record<string, string> }> = {
  Expense: (a) => ({ path: '/finance/expenses', query: { open: a.ref } }),
  Refund: (a) => ({ path: '/finance/refunds', query: { open: a.ref } }),
  'Supplier Payment': () => '/finance/payables',
  'Journal Entry': (a) => ({ path: '/finance/accounting/journal-entries', query: { open: a.ref } }),
  'Bank Transfer': () => '/finance/bank-cash',
  Budget: () => '/finance/budgeting',
  Reconciliation: () => '/finance/reconciliation',
}
const byKind = computed(() => KINDS.value.map((k) => ({ kind: k, pending: pending.value.filter((a) => a.kind === k).length, value: pending.value.filter((a) => a.kind === k).reduce((s, a) => s + a.amount, 0), approved: history.value.filter((a) => a.kind === k && a.status === 'Approved').length, rejected: history.value.filter((a) => a.kind === k && a.status === 'Rejected').length })))
const cols: Column<Approval>[] = [
  { key: 'id', label: 'Approval' }, { key: 'kind', label: 'Type' }, { key: 'ref', label: 'Reference' }, { key: 'title', label: 'Details' }, { key: 'amount', label: 'Amount', format: 'money' },
  { key: 'requestedBy', label: 'Requested by' }, { key: 'requestedAt', label: 'Requested', format: 'datetime' }, { key: 'requiredRole', label: 'Approver level' }, { key: 'status', label: 'Status', format: 'status' },
]

const current = ref<Approval | null>(null)
const open = computed({ get: () => !!current.value, set: (v) => !v && (current.value = null) })
const reason = ref('')
watch(current, () => (reason.value = ''))
const selected = ref<string[]>([])
function decide(a: Approval, ok: boolean, why = '') {
  if (!ok && !why.trim()) {
    ui.error('Give a rejection reason')
    return false
  }
  const res = fin.decide(a, ok, why.trim())
  if (res) ui.toast(`${a.kind} ${a.ref} ${ok ? 'approved' : 'rejected'}`)
  else ui.error(a.kind === 'Journal Entry' && a.requestedBy === fin.user.value.name ? 'Dual control: someone other than the preparer must approve' : `Needs a ${a.requiredRole} (you are ${fin.role.value})`)
  return res
}
function decideCurrent(ok: boolean) {
  if (current.value && decide(current.value, ok, reason.value)) current.value = null
}
async function bulkApprove() {
  const list = mine.value.filter((a) => selected.value.includes(a.id))
  if (!list.length) return
  const ok = await ui.confirm({ title: `Approve ${list.length} items?`, body: `Total ${money(list.reduce((s, a) => s + a.amount, 0))}. Each item is checked against your approval limit.`, confirmLabel: 'Approve all' })
  if (ok === false) return
  let n = 0
  for (const a of list) if (fin.decide(a, true)) n++
  selected.value = []
  ui.toast(`${n} of ${list.length} approved`)
}
const ROLES: FinRole[] = ['Finance Officer', 'Finance Manager', 'Finance Controller']
</script>

<template>
  <div>
    <FinPageHeader title="Finance Approvals" description="One inbox for expenses, refunds, supplier payments, journals, bank transfers, budgets and reconciliations." icon="check-circle" />

    <div class="fin-card mb-4 flex flex-wrap items-center gap-4 p-4">
      <span class="grid size-10 place-items-center rounded-full bg-fin-navy text-sm font-bold text-white">{{ fin.user.value.initials }}</span>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-bold">{{ fin.user.value.name }} · {{ fin.role.value }}</p>
        <p class="text-xs text-fin-muted">Approval authority: {{ APPROVAL_LIMITS[fin.role.value] }}</p>
      </div>
      <NuxtLink v-if="access.can('fin.team.manage')" to="/finance/team" class="fin-btn-ghost"><FinIcon name="users" :size="15" />Team &amp; access</NuxtLink>
    </div>

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
      <button v-for="k in byKind" :key="k.kind" type="button" class="fin-card p-3.5 text-left hover:border-fin-blue/50" @click="tab = 'pending'">
        <div class="flex items-center gap-2 text-fin-muted"><FinIcon :name="ICON[k.kind]" :size="15" /><span class="truncate text-xs font-semibold">{{ k.kind }}</span></div>
        <p class="mt-1.5 text-xl font-bold tabular-nums">{{ k.pending }}</p>
        <p class="truncate text-[0.68rem] text-fin-muted">{{ money(k.value) }} pending · {{ k.approved }} ✓ · {{ k.rejected }} ✕</p>
      </button>
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'mine', label: 'Waiting for me', count: mine.length }, { id: 'pending', label: 'All pending', count: pending.length }, { id: 'history', label: 'Approval history', count: history.length }]" />
      <FinDataTable v-model:selected="selected" :rows="rows" :columns="cols" :filters="[{ key: 'kind', label: 'Type', options: KINDS }, { key: 'requiredRole', label: 'Approver level', options: ROLES }]" row-key="id" title="Approvals" :selectable="tab === 'mine'" clickable @row-click="(a) => (current = a)">
        <template #above>
          <div v-if="tab === 'mine' && selected.length" class="mb-3 flex items-center gap-3 rounded-lg bg-fin-blue-50 px-3 py-2 text-sm"><b>{{ selected.length }} selected</b><button type="button" class="fin-btn-teal h-8 text-xs" @click="bulkApprove">Approve selected</button><button type="button" class="text-xs font-semibold text-fin-blue" @click="selected = []">Clear</button></div>
        </template>
        <template #cell-kind="{ row }"><span class="inline-flex items-center gap-1.5"><FinIcon :name="ICON[row.kind as ApprovalKind]" :size="14" class="text-fin-muted" />{{ row.kind }}</span></template>
        <template #actions="{ row }">
          <template v-if="row.status === 'Pending'">
            <button type="button" class="fin-btn-teal h-7 px-2 text-xs" :disabled="!fin.canApprove(row)" :title="fin.canApprove(row) ? '' : `Needs ${row.requiredRole}`" @click="decide(row, true)">Approve</button>
            <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="current = row">Review</button>
          </template>
          <button v-else type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="current = row">History</button>
        </template>
      </FinDataTable>
    </FinCard>

    <FinModal v-model="open" :title="current ? `${current.kind} · ${current.ref}` : ''" :subtitle="current?.title" size="lg">
      <template v-if="current">
        <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <FinStat label="Amount" :value="money(current.amount)" />
          <FinStat label="Status" :value="current.status" />
          <FinStat label="Approver level" :value="current.requiredRole.replace('Finance ', '')" />
          <FinStat label="Requested by" :value="current.requestedBy" />
        </div>
        <p class="mb-2 text-xs font-bold text-fin-muted uppercase">Status tracking</p>
        <ol class="relative space-y-3 border-l-2 border-fin-line pl-5">
          <li v-for="(h, i) in current.history" :key="i" class="relative">
            <span class="absolute top-1 -left-[1.6rem] size-3 rounded-full ring-4 ring-white" :class="h.action === 'Approved' ? 'bg-fin-good' : h.action === 'Rejected' ? 'bg-fin-bad' : 'bg-fin-blue'" />
            <p class="text-sm"><b>{{ h.action }}</b> by {{ h.user }} <span class="text-fin-muted">({{ h.role }})</span></p>
            <p class="text-xs text-fin-muted">{{ fdatetime(h.ts) }}<span v-if="h.note"> · “{{ h.note }}”</span></p>
          </li>
          <li v-if="current.status === 'Pending'" class="relative"><span class="absolute top-1 -left-[1.6rem] size-3 rounded-full bg-[#D08A1E] ring-4 ring-white" /><p class="text-sm text-fin-muted">Waiting for a {{ current.requiredRole }}</p></li>
        </ol>
        <NuxtLink :to="LINK[current.kind](current)" class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-fin-blue hover:underline" @click="current = null">Open the {{ current.kind.toLowerCase() }} <FinIcon name="arrow-right" :size="14" /></NuxtLink>
        <template v-if="current.status === 'Pending'">
          <label class="mt-4 block"><span class="fin-label">Rejection reason (required to reject)</span><textarea v-model="reason" rows="2" class="fin-field h-auto py-2" placeholder="e.g. Please attach the supplier invoice" /></label>
          <p v-if="!fin.canApprove(current)" class="mt-2 rounded-lg bg-[#FDF3E4] p-2.5 text-xs text-fin-warn">Your role ({{ fin.role.value }}) can't approve this — it needs a {{ current.requiredRole }}. Ask someone with that role to decide it.</p>
        </template>
      </template>
      <template #footer>
        <template v-if="current?.status === 'Pending'">
          <button type="button" class="fin-btn-ghost text-fin-bad" :disabled="!reason.trim()" @click="decideCurrent(false)">Reject</button>
          <button type="button" class="fin-btn-teal" :disabled="!fin.canApprove(current)" data-testid="approval-approve" @click="decideCurrent(true)">Approve</button>
        </template>
        <button v-else type="button" class="fin-btn-ghost" @click="current = null">Close</button>
      </template>
    </FinModal>
  </div>
</template>
