<script setup lang="ts">
import { POSTING_ACCOUNTS } from '~/data/finance/master'
import { today } from '~/lib/finance/dates'
import { money, r2 } from '~/lib/finance/format'

/** Manual journal entry: debit and credit lines with live balance validation. Save as draft or submit. */
const open = defineModel<boolean>({ required: true })
const fin = useFinance()
const ui = useFinanceUi()
interface Line { account: string; debit: number | null; credit: number | null; memo: string }
const blank = (): Line => ({ account: '', debit: null, credit: null, memo: '' })
const day = ref(today())
const memo = ref('')
const lines = ref<Line[]>([blank(), blank()])
const touched = ref(false)
watch(open, (o) => {
  if (o) {
    day.value = today()
    memo.value = ''
    lines.value = [blank(), blank()]
    touched.value = false
  }
})
const debit = computed(() => r2(lines.value.reduce((s, l) => s + (l.debit || 0), 0)))
const credit = computed(() => r2(lines.value.reduce((s, l) => s + (l.credit || 0), 0)))
const diff = computed(() => r2(debit.value - credit.value))
const locked = computed(() => fin.settings.value.fiscal.lockedThrough)
const errors = computed(() => {
  const e: string[] = []
  if (!memo.value.trim()) e.push('Add a narration for the entry.')
  if (!day.value) e.push('Choose the entry date.')
  if (locked.value && day.value <= locked.value) e.push(`The period up to ${locked.value} is locked.`)
  const used = lines.value.filter((l) => l.account || l.debit || l.credit)
  if (used.length < 2) e.push('A journal needs at least two lines.')
  if (used.some((l) => !l.account)) e.push('Every line needs an account.')
  if (used.some((l) => (l.debit || 0) > 0 && (l.credit || 0) > 0)) e.push('A line can have a debit or a credit, not both.')
  if (used.some((l) => !(l.debit || 0) && !(l.credit || 0))) e.push('Every line needs an amount.')
  if (used.some((l) => (l.debit || 0) < 0 || (l.credit || 0) < 0)) e.push('Amounts cannot be negative.')
  if (Math.abs(diff.value) >= 0.01) e.push(`Debits and credits differ by ${money(Math.abs(diff.value))}.`)
  return e
})
function save(submit: boolean) {
  touched.value = true
  if (errors.value.length) return
  const j = fin.saveJournal({ day: day.value, memo: memo.value.trim(), lines: lines.value.filter((l) => l.account).map((l) => ({ account: l.account, debit: l.debit || 0, credit: l.credit || 0, memo: l.memo || undefined })) }, submit)
  if (!j) return
  ui.toast(submit ? `${j.number} submitted for approval` : `${j.number} saved as draft`)
  open.value = false
}
const groups = computed(() => ['Asset', 'Liability', 'Equity', 'Revenue', 'COGS', 'Expense'].map((t) => ({ t, list: POSTING_ACCOUNTS.filter((a) => a.type === t && a.status === 'Active') })))
</script>

<template>
  <FinModal v-model="open" title="New journal entry" subtitle="Double entry: total debits must equal total credits" size="xl">
    <div class="grid gap-3 sm:grid-cols-[10rem_1fr]">
      <label><span class="fin-label">Date</span><input v-model="day" type="date" class="fin-field"></label>
      <label><span class="fin-label">Narration</span><input v-model="memo" type="text" class="fin-field" placeholder="e.g. Accrue December electricity – Kandy" data-testid="journal-memo"></label>
    </div>
    <div class="mt-4 overflow-x-auto rounded-lg border border-fin-line">
      <table class="w-full min-w-[44rem] text-sm">
        <thead class="bg-fin-bg text-left text-xs text-fin-muted"><tr><th class="px-3 py-2">Account</th><th class="w-40 px-3 py-2 text-right">Debit</th><th class="w-40 px-3 py-2 text-right">Credit</th><th class="px-3 py-2">Line memo</th><th class="w-10" /></tr></thead>
        <tbody>
          <tr v-for="(l, i) in lines" :key="i" class="border-t border-fin-line/70">
            <td class="px-2 py-1.5"><select v-model="l.account" class="fin-field" :aria-label="`Line ${i + 1} account`" :data-testid="`jl-account-${i}`"><option value="">Select account…</option><optgroup v-for="g in groups" :key="g.t" :label="g.t"><option v-for="a in g.list" :key="a.code" :value="a.code">{{ a.code }} · {{ a.name }}</option></optgroup></select></td>
            <td class="px-2 py-1.5"><input v-model.number="l.debit" type="number" min="0" step="0.01" class="fin-field text-right" :aria-label="`Line ${i + 1} debit`" :data-testid="`jl-debit-${i}`" @input="l.debit && (l.credit = null)"></td>
            <td class="px-2 py-1.5"><input v-model.number="l.credit" type="number" min="0" step="0.01" class="fin-field text-right" :aria-label="`Line ${i + 1} credit`" :data-testid="`jl-credit-${i}`" @input="l.credit && (l.debit = null)"></td>
            <td class="px-2 py-1.5"><input v-model="l.memo" type="text" class="fin-field" :aria-label="`Line ${i + 1} memo`"></td>
            <td class="px-2 py-1.5"><button v-if="lines.length > 2" type="button" class="grid size-8 place-items-center rounded-lg text-fin-muted hover:bg-fin-bg hover:text-fin-bad" :aria-label="`Remove line ${i + 1}`" @click="lines.splice(i, 1)"><FinIcon name="trash" :size="15" /></button></td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="border-t-2 border-fin-line font-bold">
            <td class="px-3 py-2"><button type="button" class="fin-btn-ghost h-8 text-xs" @click="lines.push(blank())"><FinIcon name="plus" :size="14" />Add line</button></td>
            <td class="px-3 py-2 text-right tabular-nums">{{ money(debit) }}</td>
            <td class="px-3 py-2 text-right tabular-nums">{{ money(credit) }}</td>
            <td class="px-3 py-2" colspan="2"><span class="inline-flex items-center gap-1.5" :class="Math.abs(diff) < 0.01 && debit > 0 ? 'text-fin-good' : 'text-fin-bad'" data-testid="journal-balance"><FinIcon :name="Math.abs(diff) < 0.01 && debit > 0 ? 'check-circle' : 'alert'" :size="15" />{{ Math.abs(diff) < 0.01 && debit > 0 ? 'Balanced' : `Out of balance by ${money(Math.abs(diff))}` }}</span></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <ul v-if="touched && errors.length" class="mt-3 space-y-1 rounded-lg bg-[#FDECEA] p-3 text-xs text-fin-bad" role="alert"><li v-for="e in errors" :key="e">• {{ e }}</li></ul>
    <p class="mt-3 text-xs text-fin-muted">Manual journals are posted only after approval by a Finance Manager{{ fin.settings.value.approvals.dualControl ? ' other than the preparer (dual control)' : '' }}.</p>
    <template #footer>
      <button type="button" class="fin-btn-ghost" @click="open = false">Cancel</button>
      <button type="button" class="fin-btn-ghost" @click="save(false)">Save draft</button>
      <button type="button" class="fin-btn-primary" :disabled="touched && errors.length > 0" data-testid="journal-submit" @click="save(true)">Submit for approval</button>
    </template>
  </FinModal>
</template>
