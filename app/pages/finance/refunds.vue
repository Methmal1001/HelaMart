<script setup lang="ts">
import type { Chargeback, Refund } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { inRange } from '~/lib/finance/calc'
import { diffDays, today } from '~/lib/finance/dates'
import { fdate, money, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Refunds & Chargebacks' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const route = useRoute()
const r = computed(() => f.range.value)
const all = computed(() => fin.ds.value.refunds.filter((x) => inRange(x.requestDay, r.value)))
const sum = (l: Refund[]) => r2(l.reduce((s, x) => s + x.amount, 0))
const stats = computed(() => {
  const a = all.value
  return {
    total: sum(a.filter((x) => x.approval === 'Approved')),
    pending: a.filter((x) => x.approval === 'Pending'),
    approved: a.filter((x) => x.approval === 'Approved'),
    rejected: a.filter((x) => x.approval === 'Rejected'),
    completed: a.filter((x) => x.status === 'Completed'),
    partial: a.filter((x) => x.type === 'Partial' && x.approval === 'Approved'),
    full: a.filter((x) => x.type === 'Full' && x.approval === 'Approved'),
    cancelled: a.filter((x) => x.kind === 'Cancelled Order'),
    failed: a.filter((x) => x.kind === 'Failed Payment'),
    requests: a.filter((x) => x.kind === 'Customer Request'),
  }
})
const reasons = computed(() => {
  const m = new Map<string, { n: number; v: number }>()
  for (const x of all.value) {
    const e = m.get(x.reason) ?? { n: 0, v: 0 }
    e.n++
    e.v += x.amount
    m.set(x.reason, e)
  }
  return [...m.entries()].map(([label, e]) => ({ label, value: r2(e.v), note: `${e.n} requests` })).sort((a, b) => b.value - a.value)
})
const tab = ref(String(route.query.tab ?? 'requests'))
const cols: Column<Refund>[] = [
  { key: 'id', label: 'Refund ID' }, { key: 'orderId', label: 'Order ID' }, { key: 'customer', label: 'Customer' }, { key: 'method', label: 'Original payment method' },
  { key: 'amount', label: 'Refund amount', format: 'money', total: true }, { key: 'kind', label: 'Type', hidden: true }, { key: 'type', label: 'Full / partial', hidden: true },
  { key: 'reason', label: 'Refund reason' }, { key: 'requestDay', label: 'Request date', format: 'date' }, { key: 'approval', label: 'Approval status', format: 'status' },
  { key: 'status', label: 'Refund status', format: 'status' }, { key: 'processedDay', label: 'Processed date', format: 'date' },
]
const filters = [
  { key: 'approval', label: 'Approval', options: ['Pending', 'Approved', 'Rejected'] },
  { key: 'status', label: 'Refund status', options: ['Pending', 'Processing', 'Completed', 'Cancelled'] },
  { key: 'kind', label: 'Type', options: ['Product Return', 'Customer Request', 'Cancelled Order', 'Failed Payment'] },
  { key: 'method', label: 'Method', options: ['Cash on Delivery', 'Online Card', 'Cash at Shop', 'Card at Shop'] },
]
const cbCols: Column<Chargeback>[] = [
  { key: 'id', label: 'Chargeback' }, { key: 'paymentId', label: 'Payment' }, { key: 'orderId', label: 'Order' }, { key: 'customer', label: 'Customer' }, { key: 'card', label: 'Card' },
  { key: 'amount', label: 'Amount', format: 'money', total: true }, { key: 'reasonCode', label: 'Code' }, { key: 'reason', label: 'Reason' }, { key: 'opened', label: 'Opened', format: 'date' },
  { key: 'deadline', label: 'Respond by', format: 'date' }, { key: 'status', label: 'Status', format: 'status' },
]

// ---- detail modal
const current = ref<Refund | null>(null)
const open = computed({ get: () => !!current.value, set: (v) => !v && (current.value = null) })
onMounted(() => {
  const id = route.query.open
  if (id) current.value = fin.ds.value.refunds.find((x) => x.id === id) ?? null
})
const order = computed(() => (current.value ? fin.ds.value.orders.find((o) => o.id === current.value!.orderId) : null))
const allowed = computed(() => (current.value ? fin.mayApprove('Refund', current.value.id, current.value.amount) : false))
async function decide(ok: boolean) {
  const x = current.value
  if (!x) return
  if (!ok) {
    const reason = await ui.confirm({ title: `Reject refund ${x.id}?`, body: `${money(x.amount)} to ${x.customer}`, tone: 'danger', confirmLabel: 'Reject refund', reason: { label: 'Rejection reason (shared with the customer)', required: true, placeholder: 'e.g. Outside the 7-day return window' } })
    if (reason === false) return
    fin.decideRefund(x.id, false, reason)
    ui.toast(`Refund ${x.id} rejected`)
  } else {
    if (fin.decideRefund(x.id, true)) ui.toast(`Refund ${x.id} approved — ${money(x.amount)} will be returned via ${x.method}`)
    else return ui.error(`Above your approval limit as ${fin.role.value}`)
  }
}
function complete() {
  if (!current.value) return
  fin.completeRefund(current.value.id)
  ui.toast(`Refund ${current.value.id} completed`)
}
async function respond(c: Chargeback, accept: boolean) {
  const ok = await ui.confirm(accept ? { title: `Accept chargeback ${c.id}?`, body: `${money(c.amount)} will be lost to the cardholder.`, tone: 'danger', confirmLabel: 'Accept loss' } : { title: `Submit evidence for ${c.id}?`, body: 'Delivery proof, receipt and customer communication will be sent to the gateway (simulated).', confirmLabel: 'Submit evidence' })
  if (ok === false) return
  fin.respondChargeback(c.id, accept)
  ui.toast(accept ? `Chargeback ${c.id} accepted` : `Evidence submitted for ${c.id}`)
}
const cbs = computed(() => fin.ds.value.chargebacks.slice())
</script>

<template>
  <div>
    <FinPageHeader title="Refunds & Chargebacks" description="Customer refund requests, the approval workflow, refund processing and card chargebacks." icon="undo" />
    <FinDateFilter class="mb-5" />
    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
      <FinStat label="Total refund amount" :value="money(stats.total)" note="Approved in the period" />
      <FinStat label="Pending approval" :value="money(sum(stats.pending))" :note="`${stats.pending.length} requests`" tone="warn" />
      <FinStat label="Approved" :value="money(sum(stats.approved))" :note="`${stats.approved.length} refunds`" tone="good" />
      <FinStat label="Rejected" :value="money(sum(stats.rejected))" :note="`${stats.rejected.length} requests`" tone="bad" />
      <FinStat label="Completed" :value="money(sum(stats.completed))" :note="`${stats.completed.length} paid out`" />
      <FinStat label="Partial refunds" :value="money(sum(stats.partial))" :note="`${stats.partial.length}`" />
      <FinStat label="Full refunds" :value="money(sum(stats.full))" :note="`${stats.full.length}`" />
      <FinStat label="Cancelled-order refunds" :value="money(sum(stats.cancelled))" :note="`${stats.cancelled.length} · reversed before settlement`" />
      <FinStat label="Failed-payment refunds" :value="money(sum(stats.failed))" :note="`${stats.failed.length} issuer reversals`" />
      <FinStat label="Open chargebacks" :value="money(cbs.filter((c) => c.status === 'Under Review' || c.status === 'Evidence Submitted').reduce((s, c) => s + c.amount, 0))" :note="`${cbs.filter((c) => c.status === 'Under Review').length} need a response`" tone="bad" />
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'requests', label: 'Refund requests', count: all.length }, { id: 'pending', label: 'Awaiting approval', count: stats.pending.length }, { id: 'history', label: 'Processing history', count: all.filter((x) => x.status === 'Completed' || x.status === 'Processing').length }, { id: 'chargebacks', label: 'Chargebacks', count: cbs.length }, { id: 'reasons', label: 'Reasons' }]" />
      <FinDataTable v-if="tab === 'requests'" :rows="all" :columns="cols" :filters="filters" row-key="id" title="Refund requests" clickable @row-click="(x) => (current = x)">
        <template #actions="{ row }"><button type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="current = row">{{ row.approval === 'Pending' ? 'Review' : 'View' }}</button></template>
      </FinDataTable>
      <FinDataTable v-else-if="tab === 'pending'" :rows="stats.pending" :columns="cols" row-key="id" title="Refunds awaiting approval" empty-text="No refunds are waiting for approval." clickable @row-click="(x) => (current = x)">
        <template #actions="{ row }"><button type="button" class="fin-btn-primary h-7 px-2 text-xs" @click="current = row">Review</button></template>
      </FinDataTable>
      <FinDataTable v-else-if="tab === 'history'" :rows="all.filter((x) => x.status === 'Completed' || x.status === 'Processing')" :columns="[...cols.slice(0, 5), { key: 'approvedBy', label: 'Approved by' }, ...cols.slice(9)]" row-key="id" title="Refund processing history" clickable @row-click="(x) => (current = x)" />
      <FinDataTable v-else-if="tab === 'chargebacks'" :rows="cbs" :columns="cbCols" :filters="[{ key: 'status', label: 'Status', options: ['Under Review', 'Evidence Submitted', 'Won', 'Lost'] }]" row-key="id" title="Card chargebacks">
        <template #cell-deadline="{ row }"><span :class="(row.status === 'Under Review' || row.status === 'Evidence Submitted') && diffDays(today(), row.deadline) <= 7 ? 'font-semibold text-fin-bad' : ''">{{ fdate(row.deadline) }}</span></template>
        <template #actions="{ row }">
          <template v-if="row.status === 'Under Review'">
            <button v-if="can('fin.refunds.manage')" type="button" class="fin-btn-primary h-7 px-2 text-xs" @click="respond(row, false)">Submit evidence</button>
            <button v-if="can('fin.refunds.manage')" type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="respond(row, true)">Accept</button>
          </template>
          <span v-else class="text-xs text-fin-muted">—</span>
        </template>
      </FinDataTable>
      <div v-else class="grid gap-6 lg:grid-cols-2">
        <div><p class="mb-2 text-xs font-bold text-fin-muted uppercase">Refund value by reason</p><FinBarList :rows="reasons" color="#C2507A" :limit="12" /></div>
        <div>
          <p class="mb-2 text-xs font-bold text-fin-muted uppercase">By type</p>
          <FinDonut :segments="['Product Return', 'Customer Request', 'Cancelled Order', 'Failed Payment'].map((k) => ({ label: k, value: sum(all.filter((x) => x.kind === k)) }))" center-label="Requested" />
        </div>
      </div>
    </FinCard>

    <FinModal v-model="open" :title="current ? `Refund ${current.id}` : ''" :subtitle="current ? `${current.kind} · requested ${fdate(current.requestDay)}` : ''" size="lg">
      <template v-if="current">
        <div class="mb-4 flex flex-wrap gap-2"><FinBadge :status="current.approval" size="md" /><FinBadge :status="current.status" size="md" /><span class="chip bg-fin-bg text-fin-muted">{{ current.type }} refund</span></div>
        <div class="grid gap-4 sm:grid-cols-2">
          <dl class="space-y-2 text-sm">
            <div><dt class="text-xs text-fin-muted">Customer</dt><dd class="font-semibold">{{ current.customer }}</dd></div>
            <div><dt class="text-xs text-fin-muted">Order</dt><dd><button type="button" class="font-semibold text-fin-blue hover:underline" @click="ui.openOrder(current.orderId)">{{ current.orderId }}</button> · {{ order ? money(order.total) : '' }}</dd></div>
            <div><dt class="text-xs text-fin-muted">Original payment</dt><dd class="font-semibold">{{ current.method }} · {{ current.paymentId }}</dd></div>
            <div><dt class="text-xs text-fin-muted">Reason</dt><dd class="font-semibold">{{ current.reason }}</dd></div>
            <div v-if="current.rejectionReason"><dt class="text-xs text-fin-muted">Rejection reason</dt><dd class="font-semibold text-fin-bad">{{ current.rejectionReason }}</dd></div>
            <div v-if="current.approvedBy"><dt class="text-xs text-fin-muted">Decided by</dt><dd class="font-semibold">{{ current.approvedBy }}</dd></div>
          </dl>
          <div class="rounded-lg border border-fin-line p-3 text-sm">
            <p class="mb-2 text-xs font-bold text-fin-muted uppercase">Refund calculation</p>
            <div class="flex justify-between"><span>Goods / allowance (excl. VAT)</span><span class="tabular-nums">{{ money(current.net) }}</span></div>
            <div class="flex justify-between"><span>VAT reversed</span><span class="tabular-nums">{{ money(current.tax) }}</span></div>
            <div v-if="!current.net" class="flex justify-between"><span>Payment reversal</span><span class="tabular-nums">{{ money(current.amount) }}</span></div>
            <div class="mt-1 flex justify-between border-t border-fin-line pt-1 font-bold"><span>Refund to customer</span><span class="tabular-nums">{{ money(current.amount) }}</span></div>
            <p class="mt-2 text-[0.7rem] text-fin-muted">{{ current.net ? 'On approval: Dr Sales Returns and VAT Output, Cr Refunds Payable; stock returned at cost.' : 'Reversed by the gateway before settlement — no revenue was recognised, so no ledger entry.' }}</p>
          </div>
        </div>
        <ol class="mt-4 space-y-2 border-l-2 border-fin-line pl-4 text-xs">
          <li><b>Requested</b> · {{ fdate(current.requestDay) }}</li>
          <li v-if="current.approval !== 'Pending'"><b>{{ current.approval }}</b> by {{ current.approvedBy }}</li>
          <li v-if="current.status === 'Processing'"><b>Processing</b> · awaiting payout</li>
          <li v-if="current.processedDay"><b>Completed</b> · {{ fdate(current.processedDay) }}</li>
        </ol>
        <p v-if="current.approval === 'Pending' && !allowed" class="mt-4 rounded-lg bg-[#FDF3E4] p-3 text-xs text-fin-warn">This refund needs a {{ current.amount <= 250000 ? 'Finance Manager' : 'Finance Controller' }}. You're signed in as {{ fin.role.value }} — switch role from the profile menu to try it.</p>
      </template>
      <template #footer>
        <template v-if="current?.approval === 'Pending'">
          <button type="button" class="fin-btn-ghost text-fin-bad" :disabled="!allowed" data-testid="refund-reject" @click="decide(false)">Reject</button>
          <button type="button" class="fin-btn-teal" :disabled="!allowed" data-testid="refund-approve" @click="decide(true)">Approve refund</button>
        </template>
        <button v-else-if="current?.status === 'Processing' && can('fin.refunds.manage')" type="button" class="fin-btn-primary" @click="complete">Mark as paid</button>
        <button v-else type="button" class="fin-btn-ghost" @click="current = null">Close</button>
      </template>
    </FinModal>
  </div>
</template>
