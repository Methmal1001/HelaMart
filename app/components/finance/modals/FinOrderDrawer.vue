<script setup lang="ts">
import { agentName, branchName, CATEGORIES, PRODUCTS } from '~/data/finance/master'
import { CLEARING } from '~/data/finance/ledger'
import { accountName } from '~/data/finance/master'
import { fdate, fdatetime, money } from '~/lib/finance/format'
import { r2 } from '~/lib/finance/format'

/**
 * Order-level financial details: lines, discount, tax, delivery fee, total; payment and settlement;
 * refunds; and the ledger entries the order produces. Distinguishes order value, cash collected,
 * revenue recognised and bank settlement.
 */
const ui = useFinanceUi()
const fin = useFinance()
const open = computed({ get: () => !!ui.drawer.value, set: (v) => !v && ui.closeDrawer() })
const order = computed(() => (ui.drawer.value ? fin.ds.value.orders.find((o) => o.id === ui.drawer.value!.id) ?? null : null))
const payment = computed(() => (order.value ? fin.ds.value.payments.find((p) => p.id === order.value!.paymentId) ?? null : null))
const refunds = computed(() => (order.value ? fin.ds.value.refunds.filter((r) => r.orderId === order.value!.id) : []))
const keep = computed(() => (order.value && order.value.gross ? 1 - order.value.discount / order.value.gross : 1))

const figures = computed(() => {
  void fin.version.value
  const o = order.value
  const p = payment.value
  if (!o || !p) return []
  const recognised = o.recognized ? r2(o.gross - o.discount - o.returnNet + o.deliveryFee) : 0
  const collected = p.method === 'Online Card' || p.method === 'Card at Shop' ? (p.capture === 'Captured' ? p.gross : 0) : p.collected
  const settled = p.settlement === 'Settled' ? r2(p.gross - p.fee) : p.method === 'Cash at Shop' || p.method === 'Cash on Delivery' ? (p.handoverId || p.method === 'Cash at Shop' ? p.collected : 0) : p.collected
  return [
    { label: 'Order value', value: money(o.total), note: 'What the customer was charged (incl. VAT & delivery)' },
    { label: 'Revenue recognised', value: money(recognised), note: o.recognized ? 'Net sales less returns + delivery income (excl. VAT)' : 'Not recognised — order not fulfilled' },
    { label: 'Cash collected', value: money(collected), note: p.method === 'Credit Account' ? 'Received against the invoice' : 'Captured / collected from the customer' },
    { label: 'Bank settlement', value: money(settled), note: p.settlement === 'Settled' ? `Settled ${fdate(p.settleDay)} net of fees` : p.settlement === 'Pending' ? 'Settlement pending' : 'Deposited via store / agent cash' },
  ]
})
const ledger = computed(() => {
  void fin.version.value
  const o = order.value
  if (!o || !o.recognized) return []
  const lines = [
    { account: CLEARING[o.method], debit: o.total, credit: 0 },
    ...(o.discount ? [{ account: '4015', debit: o.discount, credit: 0 }] : []),
    { account: '4010', debit: 0, credit: o.gross },
    ...(o.tax ? [{ account: '2210', debit: 0, credit: o.tax }] : []),
    ...(o.deliveryFee ? [{ account: '4030', debit: 0, credit: o.deliveryFee }] : []),
    { account: '5010', debit: o.cogs, credit: 0 },
    { account: '1210', debit: 0, credit: o.cogs },
  ]
  return lines
})
</script>

<template>
  <FinDrawer v-model="open" :title="order ? `Order ${order.id}` : 'Order'" :subtitle="order ? `${order.txnId} · ${fdatetime(order.ts)} · ${branchName(order.branch)}` : ''">
    <template v-if="order && payment">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <FinBadge :status="order.status" size="md" />
        <FinBadge :status="order.paymentStatus" size="md" />
        <span class="chip bg-fin-bg text-fin-muted">{{ order.orderType }}</span>
        <span class="chip bg-fin-bg text-fin-muted">{{ order.method }}</span>
        <span v-if="order.b2b" class="chip bg-fin-teal-50 text-fin-teal">Corporate credit</span>
      </div>

      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div v-for="f in figures" :key="f.label" class="rounded-lg border border-fin-line p-3">
          <p class="text-[0.68rem] font-semibold text-fin-muted">{{ f.label }}</p>
          <p class="mt-0.5 text-sm font-bold text-fin-ink tabular-nums">{{ f.value }}</p>
          <p class="mt-1 text-[0.65rem] leading-snug text-fin-muted">{{ f.note }}</p>
        </div>
      </div>

      <h3 class="mt-5 mb-2 text-xs font-bold tracking-wide text-fin-muted uppercase">Customer</h3>
      <p class="text-sm text-fin-ink">{{ order.customer }} <span class="text-fin-muted">· {{ order.customerId }}</span></p>

      <h3 class="mt-5 mb-2 text-xs font-bold tracking-wide text-fin-muted uppercase">Items</h3>
      <div class="overflow-x-auto rounded-lg border border-fin-line">
        <table class="w-full text-xs">
          <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="px-3 py-2">Item</th><th class="px-3 py-2">Category</th><th class="px-3 py-2 text-right">Qty</th><th class="px-3 py-2 text-right">Amount</th><th class="px-3 py-2 text-right">VAT</th></tr></thead>
          <tbody>
            <tr v-for="(l, i) in order.lines" :key="i" class="border-t border-fin-line/70">
              <td class="px-3 py-2 text-fin-ink">{{ PRODUCTS[l.product]?.name }}</td>
              <td class="px-3 py-2 text-fin-muted">{{ CATEGORIES[l.cat]?.name }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ l.qty }}</td>
              <td class="px-3 py-2 text-right tabular-nums">{{ money(l.amount) }}</td>
              <td class="px-3 py-2 text-right text-fin-muted tabular-nums">{{ l.vatRate ? `${l.vatRate}%` : 'Exempt' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <dl class="mt-3 ml-auto max-w-xs space-y-1 text-sm">
        <div class="flex justify-between"><dt class="text-fin-muted">Gross amount</dt><dd class="tabular-nums">{{ money(order.gross) }}</dd></div>
        <div class="flex justify-between"><dt class="text-fin-muted">Discount{{ order.promo ? ` (${order.promo})` : '' }}</dt><dd class="tabular-nums">−{{ money(order.discount) }}</dd></div>
        <div class="flex justify-between"><dt class="text-fin-muted">Net sales</dt><dd class="tabular-nums">{{ money(order.gross - order.discount) }}</dd></div>
        <div class="flex justify-between"><dt class="text-fin-muted">VAT</dt><dd class="tabular-nums">{{ money(order.tax) }}</dd></div>
        <div class="flex justify-between"><dt class="text-fin-muted">Delivery fee</dt><dd class="tabular-nums">{{ money(order.deliveryFee) }}</dd></div>
        <div class="flex justify-between border-t border-fin-line pt-1 font-bold"><dt>Total charged</dt><dd class="tabular-nums">{{ money(order.total) }}</dd></div>
        <div v-if="order.returnNet" class="flex justify-between text-fin-bad"><dt>Returned (excl. VAT)</dt><dd class="tabular-nums">−{{ money(order.returnNet) }}</dd></div>
        <div class="flex justify-between text-fin-muted"><dt>Cost of goods</dt><dd class="tabular-nums">{{ money(order.cogs - order.returnCogs) }}</dd></div>
        <div class="flex justify-between text-fin-muted"><dt>Gross margin</dt><dd class="tabular-nums">{{ order.recognized ? money(order.gross - order.discount - order.returnNet - (order.cogs - order.returnCogs)) : '—' }}</dd></div>
      </dl>
      <p class="text-right text-[0.65rem] text-fin-muted">Average discount factor {{ (keep * 100).toFixed(1) }}% of list.</p>

      <h3 class="mt-5 mb-2 text-xs font-bold tracking-wide text-fin-muted uppercase">Payment</h3>
      <dl class="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-fin-line p-3 text-xs sm:grid-cols-3">
        <div><dt class="text-fin-muted">Payment ID</dt><dd class="font-semibold">{{ payment.id }}</dd></div>
        <div><dt class="text-fin-muted">Reference</dt><dd class="font-semibold">{{ payment.reference }}</dd></div>
        <div><dt class="text-fin-muted">Gateway / channel</dt><dd class="font-semibold">{{ payment.gateway }}</dd></div>
        <div v-if="payment.card"><dt class="text-fin-muted">Card</dt><dd class="font-semibold">{{ payment.card.brand }} •••• {{ payment.card.last4 }}</dd></div>
        <div v-if="payment.auth !== 'Not applicable'"><dt class="text-fin-muted">Authorization</dt><dd><FinBadge :status="payment.auth" /></dd></div>
        <div v-if="payment.capture !== 'Not applicable'"><dt class="text-fin-muted">Capture</dt><dd><FinBadge :status="payment.capture" /></dd></div>
        <div><dt class="text-fin-muted">Settlement</dt><dd><FinBadge :status="payment.settlement" /> <span v-if="payment.settleDay" class="text-fin-muted">{{ fdate(payment.settleDay) }}</span></dd></div>
        <div><dt class="text-fin-muted">Transaction fee</dt><dd class="font-semibold tabular-nums">{{ money(payment.fee) }}</dd></div>
        <div><dt class="text-fin-muted">Net settlement</dt><dd class="font-semibold tabular-nums">{{ money(payment.net) }}</dd></div>
        <div v-if="payment.agentId"><dt class="text-fin-muted">Delivery agent</dt><dd class="font-semibold">{{ agentName(payment.agentId) }}</dd></div>
        <div v-if="payment.codStatus"><dt class="text-fin-muted">COD collection</dt><dd><FinBadge :status="payment.codStatus" /></dd></div>
        <div v-if="payment.handoverId"><dt class="text-fin-muted">Cash handover</dt><dd class="font-semibold">{{ payment.handoverId }}</dd></div>
        <div v-if="payment.failureReason" class="col-span-2"><dt class="text-fin-muted">Failure reason</dt><dd class="font-semibold text-fin-bad">{{ payment.failureReason }}</dd></div>
      </dl>
      <p class="mt-1 text-[0.65rem] text-fin-muted">Only masked card references are stored. No card numbers or security codes are kept.</p>

      <template v-if="refunds.length">
        <h3 class="mt-5 mb-2 text-xs font-bold tracking-wide text-fin-muted uppercase">Refunds</h3>
        <ul class="space-y-1.5">
          <li v-for="r in refunds" :key="r.id" class="flex flex-wrap items-center gap-2 rounded-lg border border-fin-line px-3 py-2 text-xs">
            <b>{{ r.id }}</b><span class="text-fin-muted">{{ r.kind }} · {{ r.reason }}</span><span class="ml-auto font-semibold tabular-nums">{{ money(r.amount) }}</span><FinBadge :status="r.approval" /><FinBadge :status="r.status" />
          </li>
        </ul>
      </template>

      <template v-if="ledger.length">
        <h3 class="mt-5 mb-2 text-xs font-bold tracking-wide text-fin-muted uppercase">Ledger impact (on fulfilment)</h3>
        <div class="overflow-x-auto rounded-lg border border-fin-line">
          <table class="w-full text-xs">
            <thead class="bg-fin-bg text-left text-fin-muted"><tr><th class="px-3 py-2">Account</th><th class="px-3 py-2 text-right">Debit</th><th class="px-3 py-2 text-right">Credit</th></tr></thead>
            <tbody>
              <tr v-for="(l, i) in ledger" :key="i" class="border-t border-fin-line/70">
                <td class="px-3 py-1.5" :class="l.credit ? 'pl-7' : ''">{{ l.account }} · {{ accountName(l.account) }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ l.debit ? money(l.debit) : '' }}</td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ l.credit ? money(l.credit) : '' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>
  </FinDrawer>
</template>
