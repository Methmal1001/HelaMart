<script setup lang="ts">
import type { CodHandover, Payment } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { AGENTS, agentName, branchName, BRANCHES } from '~/data/finance/master'
import { inRange } from '~/lib/finance/calc'
import { money, pct, r2 } from '~/lib/finance/format'
import { PAYMENT_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Cash on Delivery' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
const c = computed(() => calc.cod(r.value))
const cod = computed(() => calc.paymentsIn(r.value).filter((p) => p.method === 'Cash on Delivery'))
const handovers = computed(() => fin.ds.value.handovers.filter((h) => inRange(h.day, r.value)))
const allPending = computed(() => fin.ds.value.handovers.filter((h) => h.status === 'Pending'))
const tab = ref('agents')

const agents = computed(() => AGENTS.map((a) => {
  const list = cod.value.filter((p) => p.agentId === a.id && p.status !== 'Cancelled')
  const hs = handovers.value.filter((h) => h.agentId === a.id)
  const expected = list.reduce((s, p) => s + p.gross, 0)
  const collected = list.filter((p) => p.codStatus === 'Collected' || p.codStatus === 'Short collected').reduce((s, p) => s + p.collected, 0)
  return { id: a.id, name: a.name, branch: branchName(a.branch), orders: list.length, expected: r2(expected), collected: r2(collected), pending: r2(list.filter((p) => p.codStatus === 'Pending').reduce((s, p) => s + p.gross, 0)), failed: list.filter((p) => p.codStatus === 'Failed').length, handed: r2(hs.reduce((s, h) => s + h.handed, 0)), variance: r2(hs.reduce((s, h) => s + h.variance, 0)), rate: expected ? (collected / expected) * 100 : 0 }
}))
const branches = computed(() => BRANCHES.map((b) => {
  const list = cod.value.filter((p) => p.branch === b.id && p.status !== 'Cancelled')
  const expected = list.reduce((s, p) => s + p.gross, 0)
  const collected = list.filter((p) => p.codStatus === 'Collected' || p.codStatus === 'Short collected').reduce((s, p) => s + p.collected, 0)
  return { id: b.id, name: b.name, orders: list.length, expected: r2(expected), collected: r2(collected), outstanding: r2(expected - collected - list.filter((p) => p.codStatus === 'Failed').reduce((s, p) => s + p.gross, 0)), rate: expected ? (collected / expected) * 100 : 0 }
}))
const unsettled = computed(() => fin.ds.value.payments.filter((p) => p.method === 'Cash on Delivery' && ((p.codStatus === 'Collected' && !p.handoverId) || p.codStatus === 'Pending')))

const agentCols: Column[] = [
  { key: 'id', label: 'Agent' }, { key: 'name', label: 'Name' }, { key: 'branch', label: 'Branch' }, { key: 'orders', label: 'COD orders', format: 'number', total: true },
  { key: 'expected', label: 'Expected', format: 'money', total: true }, { key: 'collected', label: 'Collected', format: 'money', total: true }, { key: 'pending', label: 'Pending', format: 'money', total: true },
  { key: 'failed', label: 'Failed', format: 'number', total: true }, { key: 'handed', label: 'Handed over', format: 'money', total: true }, { key: 'variance', label: 'Variance', format: 'money', total: true }, { key: 'rate', label: 'Collection rate', format: 'percent' },
]
const hoCols: Column<CodHandover>[] = [
  { key: 'id', label: 'Handover' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'agentId', label: 'Agent', value: (h) => agentName(h.agentId) }, { key: 'branch', label: 'Branch', value: (h) => branchName(h.branch) },
  { key: 'orders', label: 'Orders', format: 'number', total: true }, { key: 'expected', label: 'Expected', format: 'money', total: true }, { key: 'handed', label: 'Cash received', format: 'money', total: true },
  { key: 'variance', label: 'Variance', format: 'money', total: true }, { key: 'receivedBy', label: 'Received by' }, { key: 'status', label: 'Status', format: 'status' },
]
const unsettledCols: Column<Payment>[] = [
  { key: 'id', label: 'Payment' }, { key: 'orderId', label: 'Order' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'customer', label: 'Customer' },
  { key: 'agentId', label: 'Agent', value: (p) => agentName(p.agentId) }, { key: 'gross', label: 'Amount', format: 'money', total: true }, { key: 'codStatus', label: 'Collection', format: 'status' },
  { key: 'handover', label: 'Handover', value: (p) => (p.codStatus === 'Pending' ? 'Out for delivery' : 'With agent – not handed over') },
]
const branchCols: Column[] = [
  { key: 'name', label: 'Branch' }, { key: 'orders', label: 'COD orders', format: 'number', total: true }, { key: 'expected', label: 'Expected', format: 'money', total: true },
  { key: 'collected', label: 'Collected', format: 'money', total: true }, { key: 'outstanding', label: 'Outstanding', format: 'money', total: true }, { key: 'rate', label: 'Collection rate', format: 'percent' },
]

const receiving = ref<CodHandover | null>(null)
const amount = ref(0)
const receiveOpen = computed({ get: () => !!receiving.value, set: (v) => !v && (receiving.value = null) })
function startReceive(h: CodHandover) {
  receiving.value = h
  amount.value = h.expected
}
function confirmReceive() {
  if (!receiving.value) return
  fin.receiveHandover(receiving.value.id, amount.value)
  ui.toast(`Handover ${receiving.value.id} received · ${money(amount.value)}`)
  receiving.value = null
}
</script>

<template>
  <div>
    <FinPageHeader title="Cash on Delivery" description="Expected, collected and pending COD, delivery-agent collections, cash handovers to store cashiers and settlement." icon="banknote" />
    <FinSubnav :links="PAYMENT_LINKS" />
    <FinDateFilter class="mb-5" />

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Expected COD" :value="money(c.expected)" :note="`${c.n} orders`" />
      <FinStat label="Collected" :value="money(c.collected)" :note="`${pct(c.rate)} of expected`" tone="good" />
      <FinStat label="Pending collection" :value="money(c.pending)" note="Out for delivery" tone="warn" />
      <FinStat label="Failed collections" :value="money(c.failed)" note="Refused / not available" tone="bad" />
      <FinStat label="COD outstanding" :value="money(c.outstanding)" note="Expected − collected − failed" />
      <FinStat label="Handover variance" :value="money(c.variance)" :note="`${money(c.handed)} handed over`" :tone="c.variance < 0 ? 'bad' : undefined" />
    </div>

    <div v-if="allPending.length" class="mt-4 fin-card border-l-4 border-l-[#D08A1E] p-4">
      <div class="flex flex-wrap items-center gap-3">
        <FinIcon name="clock" class="text-fin-warn" />
        <p class="min-w-0 flex-1 text-sm"><b>{{ allPending.length }} handovers awaiting receipt</b> — {{ money(allPending.reduce((s, h) => s + h.expected, 0)) }} cash still with delivery agents.</p>
      </div>
      <ul class="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <li v-for="h in allPending.slice(0, 6)" :key="h.id" class="flex items-center gap-2 rounded-lg border border-fin-line bg-white px-3 py-2 text-xs">
          <div class="min-w-0 flex-1"><p class="font-semibold">{{ agentName(h.agentId) }} · {{ branchName(h.branch) }}</p><p class="text-fin-muted">{{ h.id }} · {{ h.orders }} orders</p></div>
          <span class="font-semibold tabular-nums">{{ money(h.expected) }}</span>
          <button v-if="can('fin.payments.manage')" type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="startReceive(h)">Receive</button>
        </li>
      </ul>
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'agents', label: 'Delivery agents', count: agents.length }, { id: 'handovers', label: 'Cash handovers', count: handovers.length }, { id: 'unsettled', label: 'Unsettled COD', count: unsettled.length }, { id: 'branches', label: 'Delivery-wise report' }, { id: 'orders', label: 'COD orders', count: cod.length }]" />
      <FinDataTable v-if="tab === 'agents'" :rows="agents" :columns="agentCols" row-key="id" title="Delivery agent collections" />
      <FinDataTable v-else-if="tab === 'handovers'" :rows="handovers" :columns="hoCols" :filters="[{ key: 'status', label: 'Status', options: ['Settled', 'Variance', 'Pending'] }]" row-key="id" title="COD cash handovers">
        <template #actions="{ row }">
          <button v-if="row.status === 'Pending' && can('fin.payments.manage')" type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="startReceive(row)">Receive cash</button>
          <span v-else class="text-xs text-fin-muted">—</span>
        </template>
      </FinDataTable>
      <FinDataTable v-else-if="tab === 'unsettled'" :rows="unsettled" :columns="unsettledCols" row-key="id" title="Unsettled COD transactions" clickable @row-click="(p) => ui.openOrder(p.orderId)" />
      <FinDataTable v-else-if="tab === 'branches'" :rows="branches" :columns="branchCols" row-key="id" title="Delivery-wise COD collection report" />
      <FinDataTable v-else :rows="cod" :columns="[{ key: 'id', label: 'Payment' }, { key: 'orderId', label: 'Order' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'customer', label: 'Customer' }, { key: 'agentId', label: 'Agent', value: (p: Payment) => agentName(p.agentId) }, { key: 'gross', label: 'Amount', format: 'money', total: true }, { key: 'collected', label: 'Collected', format: 'money', total: true }, { key: 'codStatus', label: 'Collection', format: 'status' }, { key: 'handoverId', label: 'Handover' }]" :filters="[{ key: 'codStatus', label: 'Collection', options: ['Collected', 'Pending', 'Failed', 'Short collected'] }]" row-key="id" title="COD collection history" clickable @row-click="(p) => ui.openOrder(p.orderId)" />
    </FinCard>

    <FinModal v-model="receiveOpen" title="Receive COD cash" :subtitle="receiving ? `${receiving.id} · ${agentName(receiving.agentId)}` : ''" size="sm">
      <template v-if="receiving">
        <dl class="mb-3 grid grid-cols-2 gap-2 text-sm">
          <div><dt class="text-xs text-fin-muted">Expected</dt><dd class="font-bold tabular-nums">{{ money(receiving.expected) }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Orders</dt><dd class="font-bold">{{ receiving.orders }}</dd></div>
        </dl>
        <label class="block"><span class="fin-label">Cash counted (LKR)</span><input v-model.number="amount" type="number" min="0" step="0.01" class="fin-field" data-testid="handover-amount"></label>
        <p class="mt-2 text-xs" :class="Math.abs(amount - receiving.expected) < 0.01 ? 'text-fin-good' : 'text-fin-bad'">Variance: {{ money(amount - receiving.expected) }}{{ Math.abs(amount - receiving.expected) >= 0.01 ? ' — will post to Cash Shortages' : ' — balanced' }}</p>
      </template>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="receiving = null">Cancel</button>
        <button type="button" class="fin-btn-primary" :disabled="amount < 0" @click="confirmReceive">Confirm receipt</button>
      </template>
    </FinModal>
  </div>
</template>
