<script setup lang="ts">
import type { Payment, Refund } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { buckets, inRange } from '~/lib/finance/calc'
import { addDays } from '~/lib/finance/dates'
import { fdatetime, money, pct, r2 } from '~/lib/finance/format'
import { PAYMENT_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Card Payments' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const calc = useFinanceCalculations()
const ui = useFinanceUi()
const r = computed(() => f.range.value)
const cards = computed(() => calc.paymentsIn(r.value).filter((p) => p.method === 'Online Card' || p.method === 'Card at Shop'))
const ok = computed(() => cards.value.filter((p) => p.status !== 'Failed' && p.status !== 'Cancelled'))
const failed = computed(() => cards.value.filter((p) => p.status === 'Failed'))
const pending = computed(() => fin.ds.value.payments.filter((p) => (p.method === 'Online Card' || p.method === 'Card at Shop') && (p.capture === 'Not captured' || p.settlement === 'Pending')))
const tab = ref('all')

const gatewayNames = computed(() => [...new Set(cards.value.map((p) => p.gateway))].sort())
const gateways = computed(() => gatewayNames.value.map((g) => {
  const list = ok.value.filter((p) => p.gateway === g)
  const all = cards.value.filter((p) => p.gateway === g)
  const gross = list.reduce((s, p) => s + p.gross, 0)
  const fee = list.reduce((s, p) => s + p.fee, 0)
  return { gateway: g, n: all.length, success: all.length ? (list.length / all.length) * 100 : 0, gross: r2(gross), fee: r2(fee), rate: gross ? (fee / gross) * 100 : 0, net: r2(list.reduce((s, p) => s + p.net, 0)), unsettled: r2(list.filter((p) => p.settlement === 'Pending').reduce((s, p) => s + p.gross - p.fee, 0)) }
}))
const reasons = computed(() => {
  const m = new Map<string, number>()
  for (const p of failed.value) m.set(p.failureReason ?? 'Unknown', (m.get(p.failureReason ?? 'Unknown') ?? 0) + 1)
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
})
const cardRefunds = computed(() => fin.ds.value.refunds.filter((x) => (x.method === 'Online Card' || x.method === 'Card at Shop') && inRange(x.requestDay, r.value)))
const bs = computed(() => (r.value.from === r.value.to ? buckets({ from: addDays(r.value.to, -13), to: r.value.to }, 'day') : buckets(r.value)))
const trend = computed(() => bs.value.map((b) => ({ label: b.label, ...calc.cardSuccess(b) })))

const cols: Column<Payment>[] = [
  { key: 'id', label: 'Payment ID' }, { key: 'orderId', label: 'Order' }, { key: 'ts', label: 'Date & time', format: 'datetime' }, { key: 'customer', label: 'Customer' },
  { key: 'card', label: 'Card', value: (p) => (p.card ? `${p.card.brand} •••• ${p.card.last4}` : '—') }, { key: 'gateway', label: 'Gateway' }, { key: 'reference', label: 'Gateway reference' },
  { key: 'gross', label: 'Amount', format: 'money', total: true }, { key: 'fee', label: 'Fee / commission', format: 'money', total: true }, { key: 'net', label: 'Net', format: 'money', total: true },
  { key: 'auth', label: 'Authorization', format: 'status' }, { key: 'capture', label: 'Capture', format: 'status' }, { key: 'settlement', label: 'Settlement', format: 'status' }, { key: 'status', label: 'Status', format: 'status' },
]
const failCols: Column<Payment>[] = [
  { key: 'id', label: 'Payment ID' }, { key: 'ts', label: 'Date & time', format: 'datetime' }, { key: 'customer', label: 'Customer' }, { key: 'card', label: 'Card', value: (p) => (p.card ? `${p.card.brand} •••• ${p.card.last4}` : '—') },
  { key: 'gateway', label: 'Gateway' }, { key: 'gross', label: 'Amount', format: 'money', total: true }, { key: 'failureReason', label: 'Decline reason' }, { key: 'review', label: 'Review', value: (p) => (reviewed.value.includes(p.id) ? 'Reviewed' : 'Open'), format: 'status' },
]
const refundCols: Column<Refund>[] = [
  { key: 'id', label: 'Refund' }, { key: 'orderId', label: 'Order' }, { key: 'customer', label: 'Customer' }, { key: 'kind', label: 'Type' }, { key: 'amount', label: 'Amount', format: 'money', total: true }, { key: 'requestDay', label: 'Requested', format: 'date' }, { key: 'approval', label: 'Approval', format: 'status' }, { key: 'status', label: 'Refund status', format: 'status' },
]

// Failed-transaction investigation (local review notes).
const reviewed = ref<string[]>([])
const investigating = ref<Payment | null>(null)
const note = ref('')
const invOpen = computed({ get: () => !!investigating.value, set: (v) => !v && (investigating.value = null) })
const sameCustomer = computed(() => (investigating.value ? fin.ds.value.payments.filter((p) => p.customer === investigating.value!.customer && p.id !== investigating.value!.id).slice(0, 5) : []))
function markReviewed() {
  if (!investigating.value) return
  reviewed.value = [...reviewed.value, investigating.value.id]
  fin.audit('Reviewed failed card payment', 'Payments', investigating.value.id, 'Open', note.value || 'Reviewed')
  ui.toast(`${investigating.value.id} marked as reviewed`)
  investigating.value = null
  note.value = ''
}
</script>

<template>
  <div>
    <FinPageHeader title="Card Payments" description="Online and in-store card transactions: authorization, capture, settlement, gateway commissions, refunds and failed-payment investigation." icon="card" />
    <FinSubnav :links="PAYMENT_LINKS" />
    <FinDateFilter class="mb-5" />

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Card volume (successful)" :value="money(ok.reduce((s, p) => s + p.gross, 0))" :note="`${ok.length} transactions`" />
      <FinStat label="Success rate" :value="pct(cards.length ? (ok.length / cards.length) * 100 : 100)" :note="`${failed.length} failed of ${cards.length}`" :tone="cards.length && ok.length / cards.length < 0.95 ? 'warn' : 'good'" />
      <FinStat label="Fees & commissions" :value="money(ok.reduce((s, p) => s + p.fee, 0))" note="Deducted at settlement" />
      <FinStat label="Net settlement" :value="money(ok.reduce((s, p) => s + p.net, 0))" note="Gross − fees − refunds" tone="good" />
      <FinStat label="Pending capture / settlement" :value="pending.length.toLocaleString()" :note="money(pending.reduce((s, p) => s + p.gross, 0))" tone="warn" />
      <FinStat label="Card refunds" :value="money(cardRefunds.filter((x) => x.approval === 'Approved').reduce((s, x) => s + x.amount, 0))" :note="`${cardRefunds.length} requests`" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinCard title="Gateways" subtitle="Volume, success and commission" :pad="false" class="xl:col-span-2">
        <div class="overflow-x-auto">
          <table class="w-full min-w-max text-xs">
            <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="px-4 py-2">Gateway</th><th class="px-3 py-2 text-right">Attempts</th><th class="px-3 py-2 text-right">Success</th><th class="px-3 py-2 text-right">Gross</th><th class="px-3 py-2 text-right">Commission</th><th class="px-3 py-2 text-right">Effective rate</th><th class="px-3 py-2 text-right">Net</th><th class="px-4 py-2 text-right">Awaiting settlement</th></tr></thead>
            <tbody>
              <tr v-for="g in gateways" :key="g.gateway" class="border-t border-fin-line/70">
                <td class="px-4 py-2.5 font-semibold">{{ g.gateway }}</td>
                <td class="px-3 py-2.5 text-right tabular-nums">{{ g.n }}</td>
                <td class="px-3 py-2.5 text-right tabular-nums">{{ pct(g.success) }}</td>
                <td class="px-3 py-2.5 text-right tabular-nums">{{ money(g.gross) }}</td>
                <td class="px-3 py-2.5 text-right tabular-nums">{{ money(g.fee) }}</td>
                <td class="px-3 py-2.5 text-right tabular-nums">{{ pct(g.rate, 2) }}</td>
                <td class="px-3 py-2.5 text-right font-semibold tabular-nums">{{ money(g.net) }}</td>
                <td class="px-4 py-2.5 text-right tabular-nums">{{ money(g.unsettled) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </FinCard>
      <FinCard title="Why payments failed" :subtitle="`${failed.length} declines in the period`">
        <FinEmpty v-if="!reasons.length" title="No failed card payments" icon="check-circle" />
        <FinBarList v-else :rows="reasons" format="number" color="#C2507A" />
      </FinCard>
    </div>

    <FinChartCard class="mt-4" title="Card success vs failure" :table="{ columns: ['Period', 'Attempts', 'Failed', 'Success %'], rows: trend.map((t) => [t.label, t.n, t.failed, Number(t.rate.toFixed(1))]), money: false }">
      <FinChart stacked format="number" :height="200" :labels="trend.map((t) => t.label)" :series="[{ name: 'Successful', data: trend.map((t) => t.n - t.failed), color: '#0E9384' }, { name: 'Failed', data: trend.map((t) => t.failed), color: '#C2507A' }]" title="Card outcomes" />
    </FinChartCard>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'all', label: 'Card transactions', count: cards.length }, { id: 'pending', label: 'Pending', count: pending.length }, { id: 'failed', label: 'Failed – investigate', count: failed.length }, { id: 'refunds', label: 'Card refunds', count: cardRefunds.length }]" />
      <FinDataTable v-if="tab === 'all'" :rows="cards" :columns="cols" :filters="[{ key: 'gateway', label: 'Gateway', options: gatewayNames }, { key: 'status', label: 'Status', options: ['Paid', 'Pending', 'Failed', 'Refunded', 'Partially Refunded', 'Cancelled'] }, { key: 'settlement', label: 'Settlement', options: ['Settled', 'Pending', 'Not applicable'] }, { key: 'capture', label: 'Capture', options: ['Captured', 'Not captured', 'Released', 'Not applicable'] }]" row-key="id" title="Card transactions" clickable @row-click="(p) => ui.openOrder(p.orderId)" />
      <FinDataTable v-else-if="tab === 'pending'" :rows="pending" :columns="cols" row-key="id" title="Pending card transactions" clickable @row-click="(p) => ui.openOrder(p.orderId)" />
      <FinDataTable v-else-if="tab === 'failed'" :rows="failed" :columns="failCols" row-key="id" title="Failed card transactions">
        <template #actions="{ row }"><button type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="investigating = row"><FinIcon name="search" :size="13" />Investigate</button></template>
      </FinDataTable>
      <FinDataTable v-else :rows="cardRefunds" :columns="refundCols" row-key="id" title="Card refunds" clickable @row-click="(x) => navigateTo({ path: '/finance/refunds', query: { open: x.id } })" />
    </FinCard>

    <FinModal v-model="invOpen" title="Investigate failed payment" :subtitle="investigating ? `${investigating.id} · ${fdatetime(investigating.ts)}` : ''">
      <template v-if="investigating">
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div><dt class="text-xs text-fin-muted">Customer</dt><dd class="font-semibold">{{ investigating.customer }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Amount</dt><dd class="font-semibold tabular-nums">{{ money(investigating.gross) }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Card</dt><dd class="font-semibold">{{ investigating.card?.brand }} •••• {{ investigating.card?.last4 }}</dd></div>
          <div><dt class="text-xs text-fin-muted">Gateway reference</dt><dd class="font-semibold">{{ investigating.reference }}</dd></div>
          <div class="col-span-2"><dt class="text-xs text-fin-muted">Decline reason</dt><dd class="font-semibold text-fin-bad">{{ investigating.failureReason }}</dd></div>
        </dl>
        <p class="mt-4 mb-1.5 text-xs font-bold text-fin-muted uppercase">Other payments by this customer</p>
        <ul class="space-y-1 text-xs">
          <li v-for="p in sameCustomer" :key="p.id" class="flex items-center gap-2 rounded border border-fin-line px-2.5 py-1.5"><span class="flex-1">{{ p.id }} · {{ p.method }}</span><span class="tabular-nums">{{ money(p.gross) }}</span><FinBadge :status="p.status" /></li>
          <li v-if="!sameCustomer.length" class="text-fin-muted">None</li>
        </ul>
        <label class="mt-4 block"><span class="fin-label">Investigation note</span><textarea v-model="note" rows="3" class="fin-field h-auto py-2" placeholder="e.g. Issuer decline – customer paid by COD on re-order" /></label>
      </template>
      <template #footer>
        <button v-if="can('fin.payments.manage')" type="button" class="fin-btn-ghost" @click="ui.info('Customer notified to retry with another card (simulated)')">Notify customer</button>
        <button v-if="can('fin.payments.manage')" type="button" class="fin-btn-primary" @click="markReviewed">Mark reviewed</button>
      </template>
    </FinModal>
  </div>
</template>
