<script setup lang="ts">
import { trialBalance } from '~/lib/finance/calc'
import { fyLabel } from '~/lib/finance/dates'
import { exportXlsx, printArea } from '~/lib/finance/exporters'
import { fdate, money } from '~/lib/finance/format'
import { ACCOUNTING_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Trial Balance' })

const fin = useFinance()
const can = useFinanceAccess().can
const f = useFinanceFilters()
const ui = useFinanceUi()
const asAt = ref(f.range.value.to)
watch(() => f.range.value.to, (t) => (asAt.value = t))
const hideZero = ref(true)
const tb = computed(() => trialBalance(fin.ledger.value, asAt.value))
const rows = computed(() => tb.value.rows.filter((r) => !hideZero.value || r.debit || r.credit))
const balanced = computed(() => Math.abs(tb.value.debit - tb.value.credit) < 0.01)
const TYPES = ['Asset', 'Liability', 'Equity', 'Revenue', 'COGS', 'Expense'] as const
const printing = ref(false)
function print() {
  printing.value = true
  nextTick(() => {
    printArea(`Trial balance ${asAt.value}`)
    printing.value = false
  })
}
function excel() {
  exportXlsx({ title: `Trial balance as at ${fdate(asAt.value)}`, subtitle: 'HelaMart (Pvt) Ltd', columns: [{ key: 'code', label: 'Account code' }, { key: 'name', label: 'Account name' }, { key: 'type', label: 'Type' }, { key: 'debit', label: 'Debit balance', kind: 'money' }, { key: 'credit', label: 'Credit balance', kind: 'money' }], rows: rows.value.map((r) => ({ ...r })), totals: { code: '', name: 'Totals', type: '', debit: tb.value.debit, credit: tb.value.credit } })
  fin.logExport('Trial Balance', 'Excel')
  ui.toast('Trial balance exported')
}
</script>

<template>
  <div>
    <FinPageHeader title="Trial Balance" :description="`Balances of every ledger account as at the chosen date. Income and expense accounts show FY ${fyLabel(asAt)} to date; earlier years are closed into retained earnings.`" icon="scale">
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-ghost" @click="excel"><FinIcon name="sheet" :size="15" />Excel</button>
      <button v-if="can('fin.reports.export')" type="button" class="fin-btn-primary" @click="print"><FinIcon name="printer" :size="15" />Print / PDF</button>
    </FinPageHeader>
    <FinSubnav :links="ACCOUNTING_LINKS" />
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <label class="flex items-center gap-2 text-sm"><span class="text-fin-muted">As at</span><input v-model="asAt" type="date" class="fin-field w-44" :min="fin.ds.value.start" :max="fin.ds.value.end"></label>
      <label class="flex items-center gap-2 text-xs text-fin-muted"><input v-model="hideZero" type="checkbox" class="accent-fin-blue">Hide zero balances</label>
      <span class="ml-auto inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold" :class="balanced ? 'bg-[#E8F5EE] text-fin-good' : 'bg-[#FDECEA] text-fin-bad'" data-testid="tb-status">
        <FinIcon :name="balanced ? 'check-circle' : 'alert'" :size="16" />{{ balanced ? 'Balanced — total debits equal total credits' : `Out of balance by ${money(tb.debit - tb.credit)}` }}
      </span>
    </div>
    <FinCard :pad="false">
      <div :class="{ 'print-area': printing }" class="overflow-x-auto">
        <div v-if="printing" class="p-4"><p class="text-lg font-bold">HelaMart (Pvt) Ltd — Trial balance as at {{ fdate(asAt) }}</p></div>
        <table class="w-full min-w-max text-sm">
          <thead class="bg-fin-bg text-left text-xs text-fin-muted"><tr><th class="px-4 py-2">Account code</th><th class="px-3 py-2">Account name</th><th class="px-3 py-2 text-right">Debit balance</th><th class="px-4 py-2 text-right">Credit balance</th></tr></thead>
          <tbody>
            <template v-for="t in TYPES" :key="t">
              <tr class="border-t border-fin-line bg-fin-bg/50"><td colspan="4" class="px-4 py-1.5 text-xs font-bold tracking-wide text-fin-muted uppercase">{{ t === 'COGS' ? 'Cost of goods sold' : t }}</td></tr>
              <tr v-for="r in rows.filter((x) => x.type === t)" :key="r.code" class="border-t border-fin-line/60 hover:bg-fin-bg/40">
                <td class="px-4 py-1.5 tabular-nums">{{ r.code }}</td>
                <td class="px-3 py-1.5"><NuxtLink :to="{ path: '/finance/accounting/general-ledger', query: { account: r.code } }" class="hover:text-fin-blue hover:underline">{{ r.name }}</NuxtLink></td>
                <td class="px-3 py-1.5 text-right tabular-nums">{{ r.debit ? money(r.debit) : '' }}</td>
                <td class="px-4 py-1.5 text-right tabular-nums">{{ r.credit ? money(r.credit) : '' }}</td>
              </tr>
            </template>
          </tbody>
          <tfoot><tr class="border-t-2 border-fin-ink font-bold"><td class="px-4 py-2.5" colspan="2">Total</td><td class="px-3 py-2.5 text-right tabular-nums" data-testid="tb-debit">{{ money(tb.debit) }}</td><td class="px-4 py-2.5 text-right tabular-nums" data-testid="tb-credit">{{ money(tb.credit) }}</td></tr></tfoot>
        </table>
      </div>
    </FinCard>
  </div>
</template>
