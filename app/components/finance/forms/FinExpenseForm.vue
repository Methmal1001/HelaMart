<script setup lang="ts">
import type { Expense } from '~/types/finance'
import { BRANCHES, DEPARTMENTS } from '~/data/finance/master'
import { today } from '~/lib/finance/dates'
import { money, r2 } from '~/lib/finance/format'

/** New expense claim with validation; submitted for approval. Product purchasing and system charges are excluded. */
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [e: Expense] }>()
const fin = useFinance()
const ui = useFinanceUi()
const categories = computed(() => fin.settings.value.expenseCategories.filter((c) => c.active && !['Product Purchasing', 'Payment Gateway Charges', 'Bank Charges'].includes(c.name)))
const vatRate = computed(() => fin.settings.value.taxes.find((t) => t.kind === 'Standard')?.rate ?? 0)
const blank = () => ({ day: today(), category: '', vendor: '', description: '', department: '', branch: 'HO', amount: null as number | null, vat: false, method: 'Bank Transfer' as Expense['method'], recurring: false, attachments: [] as string[] })
const form = ref(blank())
const touched = ref(false)
watch(open, (o) => {
  if (o) {
    form.value = blank()
    touched.value = false
  }
})
watch(() => form.value.category, (c) => {
  const cat = categories.value.find((x) => x.name === c)
  if (cat && !form.value.department) form.value.department = cat.department
})
const tax = computed(() => (form.value.vat && form.value.amount ? r2(form.value.amount * (vatRate.value / 100)) : 0))
const errors = computed(() => {
  const e: Record<string, string> = {}
  const v = form.value
  if (!v.day) e.day = 'Required'
  else if (v.day > today()) e.day = "Can't be in the future"
  if (!v.category) e.category = 'Choose a category'
  if (v.vendor.trim().length < 2) e.vendor = 'Enter the vendor'
  if (v.description.trim().length < 3) e.description = 'Describe the expense'
  if (!v.department) e.department = 'Choose a department'
  if (!v.amount || v.amount <= 0) e.amount = 'Enter an amount above zero'
  else if (v.amount > 10000000) e.amount = 'Amounts over LKR 10M need a capital request'
  if (v.method === 'Petty Cash' && (v.amount ?? 0) > 25000) e.method = 'Petty cash is limited to LKR 25,000'
  if (!v.attachments.length && (v.amount ?? 0) > 5000) e.attachments = 'Attach the invoice or receipt (over LKR 5,000)'
  return e
})
function onFiles(ev: Event) {
  const files = [...((ev.target as HTMLInputElement).files ?? [])]
  const bad = files.find((f) => !/\.(pdf|jpe?g|png)$/i.test(f.name) || f.size > 5 * 1024 * 1024)
  if (bad) return ui.error(`${bad.name}: only PDF, JPG or PNG up to 5 MB`)
  form.value.attachments = [...form.value.attachments, ...files.map((f) => f.name)]
}
function submit() {
  touched.value = true
  if (Object.keys(errors.value).length) return
  const v = form.value
  const amount = r2(v.amount!)
  const e = fin.addExpense({ day: v.day, category: v.category, vendor: v.vendor.trim(), description: v.description.trim(), department: v.department, branch: v.branch, amount, tax: tax.value, total: r2(amount + tax.value), method: v.method, recurring: v.recurring, attachments: v.attachments })
  if (!e) return
  ui.toast(`Expense ${e.id} submitted for approval`)
  emit('saved', e)
  open.value = false
}
const err = (k: string) => (touched.value ? errors.value[k] : '')
</script>

<template>
  <FinModal v-model="open" title="Record expense" subtitle="Submitted for approval before it is paid" size="lg">
    <form class="grid gap-3 sm:grid-cols-2" novalidate @submit.prevent="submit">
      <label><span class="fin-label">Expense date *</span><input v-model="form.day" type="date" class="fin-field" :max="today()" :aria-invalid="!!err('day')"><span v-if="err('day')" class="mt-0.5 block text-xs text-fin-bad">{{ err('day') }}</span></label>
      <label><span class="fin-label">Category *</span><select v-model="form.category" class="fin-field" :aria-invalid="!!err('category')" data-testid="expense-category"><option value="">Choose…</option><option v-for="c in categories" :key="c.name" :value="c.name">{{ c.name }}</option></select><span v-if="err('category')" class="mt-0.5 block text-xs text-fin-bad">{{ err('category') }}</span></label>
      <label><span class="fin-label">Vendor *</span><input v-model="form.vendor" type="text" class="fin-field" placeholder="e.g. CoolTech Refrigeration" data-testid="expense-vendor"><span v-if="err('vendor')" class="mt-0.5 block text-xs text-fin-bad">{{ err('vendor') }}</span></label>
      <label><span class="fin-label">Department *</span><select v-model="form.department" class="fin-field"><option value="">Choose…</option><option v-for="d in DEPARTMENTS" :key="d">{{ d }}</option></select><span v-if="err('department')" class="mt-0.5 block text-xs text-fin-bad">{{ err('department') }}</span></label>
      <label class="sm:col-span-2"><span class="fin-label">Description *</span><input v-model="form.description" type="text" class="fin-field" placeholder="What was bought and why" data-testid="expense-description"><span v-if="err('description')" class="mt-0.5 block text-xs text-fin-bad">{{ err('description') }}</span></label>
      <label><span class="fin-label">Amount excl. VAT (LKR) *</span><input v-model.number="form.amount" type="number" min="0" step="0.01" class="fin-field" data-testid="expense-amount"><span v-if="err('amount')" class="mt-0.5 block text-xs text-fin-bad">{{ err('amount') }}</span></label>
      <label><span class="fin-label">Branch / cost centre</span><select v-model="form.branch" class="fin-field"><option value="HO">Head office</option><option v-for="b in BRANCHES" :key="b.id" :value="b.id">{{ b.name }}</option></select></label>
      <label><span class="fin-label">Payment method</span><select v-model="form.method" class="fin-field"><option>Bank Transfer</option><option>Cheque</option><option>Card</option><option>Petty Cash</option></select><span v-if="err('method')" class="mt-0.5 block text-xs text-fin-bad">{{ err('method') }}</span></label>
      <div class="flex flex-col justify-end gap-2 text-sm">
        <label class="flex items-center gap-2"><input v-model="form.vat" type="checkbox" class="accent-fin-blue">Vendor charged VAT ({{ vatRate }}%) — recoverable input tax</label>
        <label class="flex items-center gap-2"><input v-model="form.recurring" type="checkbox" class="accent-fin-blue">Recurring monthly expense</label>
      </div>
      <div class="sm:col-span-2">
        <span class="fin-label">Attachments</span>
        <label class="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-fin-line px-3 py-2.5 text-sm text-fin-muted hover:border-fin-blue"><FinIcon name="paperclip" :size="15" />Attach invoice or receipt (PDF, JPG, PNG · up to 5 MB)<input type="file" multiple class="sr-only" accept=".pdf,.jpg,.jpeg,.png" @change="onFiles"></label>
        <ul v-if="form.attachments.length" class="mt-2 flex flex-wrap gap-1.5"><li v-for="(a, i) in form.attachments" :key="i" class="chip bg-fin-bg text-fin-ink">{{ a }}<button type="button" class="text-fin-muted hover:text-fin-bad" :aria-label="`Remove ${a}`" @click="form.attachments.splice(i, 1)">×</button></li></ul>
        <span v-if="err('attachments')" class="mt-0.5 block text-xs text-fin-bad">{{ err('attachments') }}</span>
        <p class="mt-1 text-[0.68rem] text-fin-muted">Files stay in your browser (prototype) — only their names are recorded.</p>
      </div>
    </form>
    <div class="mt-4 flex flex-wrap justify-end gap-x-6 rounded-lg bg-fin-bg p-3 text-sm"><span>Amount {{ money(form.amount || 0) }}</span><span>VAT {{ money(tax) }}</span><b>Total {{ money((form.amount || 0) + tax) }}</b></div>
    <template #footer>
      <button type="button" class="fin-btn-ghost" @click="open = false">Cancel</button>
      <button type="button" class="fin-btn-primary" data-testid="expense-submit" @click="submit">Submit for approval</button>
    </template>
  </FinModal>
</template>
