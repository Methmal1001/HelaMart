<script setup lang="ts">
import type { PurchaseInvoice } from '~/types/finance'
import { supplierById } from '~/data/finance/master'
import { invoiceOutstanding } from '~/data/finance/purchasing'
import { fdate, money } from '~/lib/finance/format'

/** Pay a supplier invoice in full or in part (from the supplier payments account). */
const invoice = defineModel<PurchaseInvoice | null>({ required: true })
const fin = useFinance()
const ui = useFinanceUi()
const amount = ref(0)
const method = ref<'Bank Transfer' | 'Cheque'>('Bank Transfer')
const reference = ref('')
const touched = ref(false)
const open = computed({ get: () => !!invoice.value, set: (v) => !v && (invoice.value = null) })
watch(invoice, (i) => {
  if (!i) return
  amount.value = invoiceOutstanding(i)
  method.value = 'Bank Transfer'
  reference.value = `IMB-TRF-${Math.floor(100000 + Math.random() * 899999)}`
  touched.value = false
})
const balance = computed(() => fin.ds.value.bankTxns.find((t) => t.accountId === 'BA-03')?.balance ?? 0)
const error = computed(() => {
  const i = invoice.value
  if (!i) return ''
  if (i.approval !== 'Approved') return 'This invoice has not been approved for payment yet.'
  if (!(amount.value > 0)) return 'Enter an amount above zero.'
  if (amount.value > invoiceOutstanding(i) + 0.01) return `Cannot pay more than the outstanding ${money(invoiceOutstanding(i))}.`
  if (amount.value > balance.value) return `Insufficient funds in the supplier payments account (${money(balance.value)}). Transfer funds first.`
  if (!reference.value.trim()) return 'Add a payment reference.'
  return ''
})
function pay() {
  touched.value = true
  if (error.value || !invoice.value) return
  fin.payInvoice(invoice.value.id, amount.value, method.value, reference.value.trim())
  ui.toast(`Paid ${money(amount.value)} to ${supplierById(invoice.value.supplierId)?.name}`)
  invoice.value = null
}
</script>

<template>
  <FinModal v-model="open" title="Pay supplier invoice" :subtitle="invoice ? `${supplierById(invoice.supplierId)?.name} · ${invoice.number} · due ${fdate(invoice.due)}` : ''" size="sm">
    <template v-if="invoice">
      <dl class="mb-3 grid grid-cols-3 gap-2 text-xs">
        <div><dt class="text-fin-muted">Invoice</dt><dd class="font-bold tabular-nums">{{ money(invoice.amount) }}</dd></div>
        <div><dt class="text-fin-muted">Credited & paid</dt><dd class="font-bold tabular-nums">{{ money(invoice.credited + invoice.paid) }}</dd></div>
        <div><dt class="text-fin-muted">Outstanding</dt><dd class="font-bold tabular-nums">{{ money(invoiceOutstanding(invoice)) }}</dd></div>
      </dl>
      <label class="block"><span class="fin-label">Amount to pay (LKR) — partial payments allowed</span><input v-model.number="amount" type="number" min="0" step="0.01" class="fin-field" data-testid="pay-amount"></label>
      <div class="mt-3 grid grid-cols-2 gap-3">
        <label><span class="fin-label">Method</span><select v-model="method" class="fin-field"><option>Bank Transfer</option><option>Cheque</option></select></label>
        <label><span class="fin-label">Reference</span><input v-model="reference" type="text" class="fin-field"></label>
      </div>
      <p class="mt-3 text-xs text-fin-muted">Paid from Island Merchant Bank – Supplier Payments (balance {{ money(balance) }}). Dr Trade Payables / Cr Bank.</p>
      <p v-if="touched && error" class="mt-2 rounded-lg bg-[#FDECEA] p-2.5 text-xs text-fin-bad" role="alert">{{ error }}</p>
    </template>
    <template #footer>
      <button type="button" class="fin-btn-ghost" @click="invoice = null">Cancel</button>
      <button type="button" class="fin-btn-primary" data-testid="pay-confirm" @click="pay">Pay {{ money(amount || 0) }}</button>
    </template>
  </FinModal>
</template>
