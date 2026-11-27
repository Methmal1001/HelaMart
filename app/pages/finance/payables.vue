<script setup lang="ts">
import type { CreditNote, PaymentSchedule, PurchaseInvoice } from '~/types/finance'
import type { Column } from '~/lib/finance/table'
import { SUPPLIERS, supplierById } from '~/data/finance/master'
import { invoiceOutstanding } from '~/data/finance/purchasing'
import { AGING, aging, agingBucket, inRange } from '~/lib/finance/calc'
import { addDays, diffDays, today } from '~/lib/finance/dates'
import { fdate, money, r2 } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Accounts Payable' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const inv = computed(() => fin.ds.value.invoices.slice())
const open = computed(() => inv.value.filter((i) => i.status !== 'Paid'))
const out = (i: PurchaseInvoice) => invoiceOutstanding(i)
const total = computed(() => r2(open.value.reduce((s, i) => s + out(i), 0)))
const overdue = computed(() => open.value.filter((i) => i.due < today()))
const due7 = computed(() => open.value.filter((i) => i.due >= today() && diffDays(today(), i.due) <= 7))
const ag = computed(() => aging(open.value, (i) => i.due, out, today()))
const purchases90 = computed(() => inv.value.filter((i) => i.day >= addDays(today(), -89)).reduce((s, i) => s + i.amount, 0))
const dpo = computed(() => (purchases90.value ? (total.value / purchases90.value) * 90 : 0))
const cnPeriod = computed(() => fin.ds.value.creditNotes.filter((c) => inRange(c.day, f.range.value)))
const pendingApproval = computed(() => inv.value.filter((i) => i.approval === 'Pending'))
const tab = ref('open')
const supName = (id: string) => supplierById(id)?.name ?? id

const cols: Column<PurchaseInvoice>[] = [
  { key: 'number', label: 'Invoice no.' }, { key: 'supplierId', label: 'Supplier', value: (i) => supName(i.supplierId) }, { key: 'day', label: 'Invoice date', format: 'date' }, { key: 'due', label: 'Due date', format: 'date' },
  { key: 'net', label: 'Net', format: 'money', total: true, hidden: true }, { key: 'vat', label: 'VAT', format: 'money', total: true, hidden: true }, { key: 'amount', label: 'Invoice amount', format: 'money', total: true },
  { key: 'credited', label: 'Credit notes', format: 'money', total: true }, { key: 'paid', label: 'Paid', format: 'money', total: true }, { key: 'outstanding', label: 'Outstanding', value: out, format: 'money', total: true },
  { key: 'age', label: 'Ageing', value: (i) => (i.status === 'Paid' ? '—' : agingBucket(i.due, today())) }, { key: 'approval', label: 'Approval', format: 'status' }, { key: 'status', label: 'Payment status', format: 'status' },
]
const cnCols: Column<CreditNote>[] = [
  { key: 'id', label: 'Credit note' }, { key: 'day', label: 'Date', format: 'date' }, { key: 'supplierId', label: 'Supplier', value: (c) => supName(c.supplierId) }, { key: 'invoiceId', label: 'Against invoice', value: (c) => inv.value.find((i) => i.id === c.invoiceId)?.number ?? c.invoiceId },
  { key: 'reason', label: 'Reason' }, { key: 'net', label: 'Net', format: 'money', total: true }, { key: 'vat', label: 'VAT', format: 'money', total: true }, { key: 'amount', label: 'Amount', format: 'money', total: true },
]
const schCols: Column<PaymentSchedule>[] = [
  { key: 'id', label: 'Payment run' }, { key: 'supplierId', label: 'Supplier', value: (s) => supName(s.supplierId) }, { key: 'note', label: 'Invoices' }, { key: 'day', label: 'Scheduled for', format: 'date' },
  { key: 'amount', label: 'Amount', format: 'money', total: true }, { key: 'requestedBy', label: 'Requested by' }, { key: 'status', label: 'Status', format: 'status' },
]

const paying = ref<PurchaseInvoice | null>(null)
function approveInv(i: PurchaseInvoice) {
  fin.approveInvoice(i.id)
  ui.toast(`Invoice ${i.number} approved for payment`)
}
async function decideSch(s: PaymentSchedule, ok: boolean) {
  const reason = await ui.confirm(ok ? { title: `Approve payment run ${s.id}?`, body: `${money(s.amount)} to ${supName(s.supplierId)} on ${fdate(s.day)}.`, confirmLabel: 'Approve' } : { title: `Reject ${s.id}?`, tone: 'danger', confirmLabel: 'Reject', reason: { label: 'Reason', required: true } })
  if (reason === false) return
  if (fin.decideSchedule(s.id, ok, reason)) ui.toast(ok ? `Payment run ${s.id} approved` : `Payment run ${s.id} rejected`)
  else ui.error(`Above your approval limit as ${fin.role.value}`)
}
async function execute(s: PaymentSchedule) {
  const ok = await ui.confirm({ title: `Release payment run ${s.id}?`, body: `Pays ${s.invoiceIds.length} invoice(s), ${money(s.amount)}, from the supplier payments account.`, confirmLabel: 'Release payment' })
  if (ok === false) return
  fin.executeSchedule(s.id)
  ui.toast(`Payment run ${s.id} released`)
}

// ---- schedule a payment run
const schOpen = ref(false)
const form = ref({ supplierId: SUPPLIERS[0]!.id, invoiceIds: [] as string[], day: addDays(today(), 3), note: '' })
const supplierOpen = computed(() => open.value.filter((i) => i.supplierId === form.value.supplierId && i.approval === 'Approved' && !fin.ds.value.schedules.some((s) => s.status !== 'Rejected' && s.status !== 'Paid' && s.invoiceIds.includes(i.id))))
watch(() => form.value.supplierId, () => (form.value.invoiceIds = []))
const schTotal = computed(() => r2(supplierOpen.value.filter((i) => form.value.invoiceIds.includes(i.id)).reduce((s, i) => s + out(i), 0)))
const schError = computed(() => (!form.value.invoiceIds.length ? 'Select at least one invoice.' : form.value.day < today() ? 'Choose today or a future date.' : ''))
const schTouched = ref(false)
function saveSchedule() {
  schTouched.value = true
  if (schError.value) return
  const id = fin.createSchedule(form.value.supplierId, form.value.invoiceIds, form.value.day, form.value.note.trim())
  if (!id) return
  ui.toast(`Payment run ${id} submitted for approval`)
  schOpen.value = false
  schTouched.value = false
  form.value = { supplierId: SUPPLIERS[0]!.id, invoiceIds: [], day: addDays(today(), 3), note: '' }
}
</script>

<template>
  <div>
    <FinPageHeader title="Accounts Payable" description="Supplier invoices for stock purchases: approval, ageing, credit notes, payment scheduling and payment." icon="file-text">
      <button v-if="can('fin.ap.manage')" type="button" class="fin-btn-primary" data-testid="schedule-payment" @click="schOpen = true"><FinIcon name="calendar" :size="15" />Schedule payment</button>
    </FinPageHeader>
    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
      <FinStat label="Total supplier payables" :value="money(total)" :note="`${open.length} open invoices`" />
      <FinStat label="Overdue" :value="money(overdue.reduce((s, i) => s + out(i), 0))" :note="`${overdue.length} invoices`" tone="bad" />
      <FinStat label="Due in next 7 days" :value="money(due7.reduce((s, i) => s + out(i), 0))" :note="`${due7.length} invoices`" tone="warn" />
      <FinStat label="Awaiting approval" :value="pendingApproval.length.toLocaleString()" :note="money(pendingApproval.reduce((s, i) => s + i.amount, 0))" />
      <FinStat label="Credit notes (period)" :value="money(cnPeriod.reduce((s, c) => s + c.amount, 0))" :note="`${cnPeriod.length} notes`" />
      <FinStat label="Days payable outstanding" :value="`${dpo.toFixed(0)} days`" note="Last 90 days" />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-3">
      <FinChartCard title="Payables ageing" subtitle="Outstanding by days past due" :table="{ columns: ['Bucket', 'Outstanding'], rows: AGING.map((k) => [k, ag[k]]) }">
        <FinChart :labels="[...AGING]" :series="[{ name: 'Outstanding', data: AGING.map((k) => ag[k]), color: '#8A63C9' }]" :height="220" title="Payables ageing" />
      </FinChartCard>
      <FinCard class="xl:col-span-2" title="Upcoming payment obligations" subtitle="Approved invoices due in the next 14 days" :pad="false">
        <FinEmpty v-if="!open.filter((i) => i.due >= today() && diffDays(today(), i.due) <= 14).length" title="Nothing due in the next two weeks" />
        <ul v-else class="max-h-80 divide-y divide-fin-line/70 overflow-y-auto">
          <li v-for="i in open.filter((x) => x.due >= today() && diffDays(today(), x.due) <= 14).sort((a, b) => a.due.localeCompare(b.due))" :key="i.id" class="flex items-center gap-3 px-4 py-2.5 sm:px-5">
            <span class="w-14 shrink-0 text-xs font-semibold text-fin-muted">{{ fdate(i.due).split(' ').slice(0, 2).join(' ') }}</span>
            <div class="min-w-0 flex-1"><p class="truncate text-sm font-semibold">{{ supName(i.supplierId) }}</p><p class="text-xs text-fin-muted">{{ i.number }} · {{ i.approval === 'Approved' ? 'approved' : 'awaiting approval' }}</p></div>
            <span class="text-sm font-semibold tabular-nums">{{ money(out(i)) }}</span>
            <button v-if="i.approval === 'Approved' && can('fin.ap.manage')" type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="paying = i">Pay</button>
          </li>
        </ul>
      </FinCard>
    </div>

    <FinCard class="mt-4">
      <FinTabs v-model="tab" :tabs="[{ id: 'open', label: 'Outstanding invoices', count: open.length }, { id: 'overdue', label: 'Overdue', count: overdue.length }, { id: 'approval', label: 'Awaiting approval', count: pendingApproval.length }, { id: 'all', label: 'All purchase invoices', count: inv.length }, { id: 'schedule', label: 'Payment scheduling', count: fin.ds.value.schedules.length }, { id: 'credit', label: 'Credit notes', count: fin.ds.value.creditNotes.length }]" />
      <FinDataTable v-if="tab === 'schedule'" :rows="fin.ds.value.schedules" :columns="schCols" :filters="[{ key: 'status', label: 'Status', options: ['Pending Approval', 'Approved', 'Paid', 'Rejected'] }]" row-key="id" title="Supplier payment schedule">
        <template #actions="{ row }">
          <template v-if="row.status === 'Pending Approval'">
            <button type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="decideSch(row, true)">Approve</button>
            <button type="button" class="fin-btn-ghost ml-1 h-7 px-2 text-xs" @click="decideSch(row, false)">Reject</button>
          </template>
          <button v-else-if="row.status === 'Approved' && can('fin.ap.manage')" type="button" class="fin-btn-primary h-7 px-2 text-xs" @click="execute(row)">Release payment</button>
          <span v-else class="text-xs text-fin-muted">—</span>
        </template>
      </FinDataTable>
      <FinDataTable v-else-if="tab === 'credit'" :rows="fin.ds.value.creditNotes" :columns="cnCols" row-key="id" title="Supplier credit notes" />
      <FinDataTable v-else :rows="tab === 'open' ? open : tab === 'overdue' ? overdue : tab === 'approval' ? pendingApproval : inv" :columns="cols" :filters="[{ key: 'supplierId', label: 'Supplier', options: SUPPLIERS.map((s) => s.name), value: (i: PurchaseInvoice) => supName(i.supplierId) }, { key: 'status', label: 'Status', options: ['Paid', 'Partially Paid', 'Unpaid', 'Overdue'] }]" row-key="id" title="Purchase invoices">
        <template #cell-supplierId="{ row }"><NuxtLink :to="`/finance/suppliers/${row.supplierId}`" class="font-medium text-fin-blue hover:underline">{{ supName(row.supplierId) }}</NuxtLink></template>
        <template #actions="{ row }">
          <button v-if="row.approval === 'Pending' && can('fin.ap.manage')" type="button" class="fin-btn-teal h-7 px-2 text-xs" @click="approveInv(row)">Approve</button>
          <button v-else-if="row.status !== 'Paid' && row.approval === 'Approved' && can('fin.ap.manage')" type="button" class="fin-btn-ghost h-7 px-2 text-xs" @click="paying = row">Pay</button>
          <span v-else class="text-xs text-fin-muted">—</span>
        </template>
      </FinDataTable>
    </FinCard>

    <FinPayInvoiceModal v-model="paying" />

    <FinModal v-model="schOpen" title="Schedule supplier payment" subtitle="Creates a payment run for approval" size="lg">
      <div class="grid gap-3 sm:grid-cols-2">
        <label><span class="fin-label">Supplier</span><select v-model="form.supplierId" class="fin-field"><option v-for="s in SUPPLIERS" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
        <label><span class="fin-label">Payment date</span><input v-model="form.day" type="date" class="fin-field" :min="today()"></label>
        <label class="sm:col-span-2"><span class="fin-label">Note</span><input v-model="form.note" type="text" class="fin-field" placeholder="Optional"></label>
      </div>
      <p class="mt-4 mb-2 text-xs font-bold text-fin-muted uppercase">Approved, unscheduled invoices</p>
      <FinEmpty v-if="!supplierOpen.length" title="No invoices to schedule for this supplier" />
      <ul v-else class="max-h-64 divide-y divide-fin-line/70 overflow-y-auto rounded-lg border border-fin-line">
        <li v-for="i in supplierOpen" :key="i.id">
          <label class="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-fin-bg">
            <input v-model="form.invoiceIds" type="checkbox" class="accent-fin-blue" :value="i.id">
            <span class="flex-1">{{ i.number }} <span class="text-xs text-fin-muted">· due {{ fdate(i.due) }}</span></span>
            <FinBadge :status="i.status" />
            <span class="w-36 text-right tabular-nums">{{ money(out(i)) }}</span>
          </label>
        </li>
      </ul>
      <p class="mt-3 text-sm">Total: <b class="tabular-nums">{{ money(schTotal) }}</b></p>
      <p v-if="schTouched && schError" class="mt-2 text-xs text-fin-bad" role="alert">{{ schError }}</p>
      <template #footer>
        <button type="button" class="fin-btn-ghost" @click="schOpen = false">Cancel</button>
        <button type="button" class="fin-btn-primary" @click="saveSchedule">Submit for approval</button>
      </template>
    </FinModal>
  </div>
</template>
