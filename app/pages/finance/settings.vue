<script setup lang="ts">
import type { FinanceSettings } from '~/composables/useFinance'
import { ACCOUNTS, BANK_ACCOUNTS, DEPARTMENTS } from '~/data/finance/master'
import { monthName } from '~/lib/finance/format'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Finance Settings' })

const fin = useFinance()
const ui = useFinanceUi()
const s = ref<FinanceSettings>(JSON.parse(JSON.stringify(fin.settings.value)))
const dirty = computed(() => JSON.stringify(s.value) !== JSON.stringify(fin.settings.value))
const section = ref('company')
const SECTIONS = [
  { id: 'company', label: 'Company', icon: 'building' }, { id: 'fiscal', label: 'Financial year & periods', icon: 'calendar' }, { id: 'currency', label: 'Currency', icon: 'coins' },
  { id: 'tax', label: 'Tax configuration', icon: 'percent' }, { id: 'payments', label: 'Payment methods', icon: 'card' }, { id: 'banks', label: 'Bank accounts', icon: 'landmark' },
  { id: 'expenses', label: 'Expense categories', icon: 'receipt' }, { id: 'coa', label: 'Chart of accounts', icon: 'layers' }, { id: 'approvals', label: 'Approval workflow', icon: 'check-circle' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' }, { id: 'reports', label: 'Reports', icon: 'chart' },
]
const errors = computed(() => {
  const e: string[] = []
  if (!s.value.company.name.trim()) e.push('Company name is required.')
  if (!/^[A-Z]{3}$/.test(s.value.currency.code)) e.push('Currency code must be three capital letters (e.g. LKR).')
  if (s.value.taxes.some((t) => !(t.rate >= 0 && t.rate <= 100))) e.push('Tax rates must be between 0 and 100%.')
  if (s.value.payments.some((p) => p.feePct < 0 || p.feePct > 20)) e.push('Gateway fees must be between 0 and 20%.')
  if (!(s.value.approvals.refundOfficer >= 0) || !(s.value.approvals.managerLimit > s.value.approvals.refundOfficer)) e.push('The manager limit must be above the officer refund limit.')
  if (s.value.company.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.value.company.email)) e.push('Enter a valid finance email.')
  return e
})
function save() {
  if (errors.value.length) return ui.error(errors.value[0]!)
  fin.saveSettings(s.value)
  ui.toast('Finance settings saved')
}
async function reset() {
  const ok = await ui.confirm({ title: 'Restore default settings?', body: 'All finance settings return to their defaults.', tone: 'danger', confirmLabel: 'Restore defaults' })
  if (ok === false) return
  fin.resetSettings()
  s.value = JSON.parse(JSON.stringify(fin.settings.value))
  ui.toast('Defaults restored')
}
function discard() {
  s.value = JSON.parse(JSON.stringify(fin.settings.value))
}
const NOTIFY: Record<string, string> = { refunds: 'Refund requests awaiting approval', overdue: 'Overdue supplier invoices', reconciliation: 'Unreconciled bank transactions', chargebacks: 'Chargeback deadlines', cod: 'COD handover variances', lowBalance: 'Low balance on payment accounts', digest: 'Daily email digest (09:00)' }
onBeforeRouteLeave(async () => {
  if (!dirty.value) return true
  const ok = await ui.confirm({ title: 'Leave without saving?', body: 'Your changes to finance settings will be lost.', tone: 'danger', confirmLabel: 'Discard changes' })
  return ok !== false
})
</script>

<template>
  <div>
    <FinPageHeader title="Finance Settings" description="Company, financial year, currency, tax, payment, bank, expense, approval, notification and report settings. Stored in this browser for the prototype." icon="settings">
      <button type="button" class="fin-btn-ghost" @click="reset">Restore defaults</button>
      <button type="button" class="fin-btn-ghost" :disabled="!dirty" @click="discard">Discard</button>
      <button type="button" class="fin-btn-primary" :disabled="!dirty" data-testid="settings-save" @click="save"><FinIcon name="check" :size="15" />Save settings</button>
    </FinPageHeader>
    <div class="grid gap-4 lg:grid-cols-[15rem_1fr]">
      <nav class="fin-card h-max p-2 lg:sticky lg:top-20" aria-label="Settings sections">
        <button v-for="x in SECTIONS" :key="x.id" type="button" class="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm" :class="section === x.id ? 'bg-fin-blue-50 font-semibold text-fin-blue' : 'text-fin-ink hover:bg-fin-bg'" @click="section = x.id"><FinIcon :name="x.icon" :size="15" />{{ x.label }}</button>
      </nav>
      <FinCard :title="SECTIONS.find((x) => x.id === section)?.label">
        <ul v-if="errors.length" class="mb-4 space-y-1 rounded-lg bg-[#FDECEA] p-3 text-xs text-fin-bad" role="alert"><li v-for="e in errors" :key="e">• {{ e }}</li></ul>

        <div v-if="section === 'company'" class="grid gap-3 sm:grid-cols-2">
          <label><span class="fin-label">Legal name</span><input v-model="s.company.name" class="fin-field"></label>
          <label><span class="fin-label">Registration no.</span><input v-model="s.company.regNo" class="fin-field"></label>
          <label><span class="fin-label">VAT registration no.</span><input v-model="s.company.vatNo" class="fin-field"></label>
          <label><span class="fin-label">Finance email</span><input v-model="s.company.email" type="email" class="fin-field"></label>
          <label class="sm:col-span-2"><span class="fin-label">Registered address</span><input v-model="s.company.address" class="fin-field"></label>
        </div>

        <div v-else-if="section === 'fiscal'" class="grid gap-3 sm:grid-cols-2">
          <label><span class="fin-label">Financial year starts</span><select v-model.number="s.fiscal.startMonth" class="fin-field"><option v-for="m in 12" :key="m" :value="m">{{ monthName(m - 1) }}</option></select></label>
          <label><span class="fin-label">Reporting periods</span><select v-model="s.fiscal.periods" class="fin-field"><option>Monthly</option><option>Quarterly</option></select></label>
          <label><span class="fin-label">Lock postings up to (period close)</span><input v-model="s.fiscal.lockedThrough" type="date" class="fin-field"></label>
          <p class="text-xs text-fin-muted sm:col-span-2">The sample ledger follows an April–March year. Locking a period stops new manual journals dated on or before that day.</p>
        </div>

        <div v-else-if="section === 'currency'" class="grid gap-3 sm:grid-cols-2">
          <label><span class="fin-label">Base currency</span><input v-model="s.currency.code" maxlength="3" class="fin-field uppercase"></label>
          <label><span class="fin-label">Symbol</span><input v-model="s.currency.symbol" class="fin-field"></label>
          <label><span class="fin-label">Decimal places</span><select v-model.number="s.currency.decimals" class="fin-field"><option :value="2">2</option><option :value="0">0</option></select></label>
          <label><span class="fin-label">Display format</span><select v-model="s.currency.format" class="fin-field"><option>LKR 1,234.56</option><option>Rs. 1,234.56</option></select></label>
          <p class="rounded-lg bg-fin-bg p-3 text-sm sm:col-span-2">Preview: <b class="tabular-nums">{{ s.currency.format.startsWith('LKR') ? s.currency.code : s.currency.symbol }} 125,000{{ s.currency.decimals ? '.00' : '' }}</b></p>
        </div>

        <div v-else-if="section === 'tax'" class="space-y-3">
          <label class="flex items-center gap-2 text-sm"><input v-model="s.pricesIncludeTax" type="checkbox" class="accent-fin-blue">Shelf prices include VAT</label>
          <div v-for="t in s.taxes" :key="t.id" class="grid gap-2 rounded-lg border border-fin-line p-3 sm:grid-cols-[8rem_1fr_7rem]">
            <span class="text-sm font-semibold">{{ t.id }}</span>
            <input v-model="t.name" class="fin-field" :aria-label="`${t.id} name`">
            <label class="flex items-center gap-1.5"><input v-model.number="t.rate" type="number" min="0" max="100" step="0.5" class="fin-field text-right" :disabled="t.kind !== 'Standard'" :aria-label="`${t.id} rate`">%</label>
            <p class="text-xs text-fin-muted sm:col-span-3">{{ t.appliesTo }}</p>
          </div>
          <p class="text-xs text-fin-muted">Rates are configuration, not constants — verify them against current Inland Revenue guidance before filing.</p>
        </div>

        <div v-else-if="section === 'payments'" class="overflow-x-auto">
          <table class="w-full min-w-max text-sm">
            <thead class="text-left text-xs text-fin-muted"><tr><th class="pb-2">Method</th><th class="pb-2">Enabled</th><th class="pb-2">Fee %</th><th class="pb-2">Fixed fee (LKR)</th><th class="pb-2">Settlement (days)</th></tr></thead>
            <tbody>
              <tr v-for="p in s.payments" :key="p.id" class="border-t border-fin-line/70">
                <td class="py-2 pr-3 font-semibold">{{ p.label }}</td>
                <td class="py-2 pr-3"><input v-model="p.enabled" type="checkbox" class="accent-fin-blue" :aria-label="`${p.label} enabled`"></td>
                <td class="py-2 pr-3"><input v-model.number="p.feePct" type="number" min="0" step="0.05" class="fin-field h-8 w-24 text-right"></td>
                <td class="py-2 pr-3"><input v-model.number="p.fixed" type="number" min="0" class="fin-field h-8 w-24 text-right"></td>
                <td class="py-2"><input v-model.number="p.settlementDays" type="number" min="0" class="fin-field h-8 w-20 text-right"></td>
              </tr>
            </tbody>
          </table>
          <p class="mt-3 text-xs text-fin-muted">No real gateway is connected. Card numbers and security codes are never stored — only masked references.</p>
        </div>

        <div v-else-if="section === 'banks'" class="space-y-2">
          <div v-for="b in BANK_ACCOUNTS" :key="b.id" class="flex flex-wrap items-center gap-3 rounded-lg border border-fin-line p-3">
            <span class="size-3 rounded-full" :style="{ background: b.color }" />
            <div class="min-w-0 flex-1"><p class="text-sm font-semibold">{{ b.name }}</p><p class="text-xs text-fin-muted">{{ b.bank }} · {{ b.type }} · {{ b.number }} · GL {{ b.glCode }}</p></div>
            <NuxtLink :to="`/finance/bank-cash/${b.id}`" class="fin-btn-ghost h-8 text-xs">View</NuxtLink>
          </div>
          <p class="text-xs text-fin-muted">Dummy account details. Adding real accounts requires bank verification in the production system.</p>
        </div>

        <div v-else-if="section === 'expenses'" class="overflow-x-auto">
          <table class="w-full min-w-max text-sm">
            <thead class="text-left text-xs text-fin-muted"><tr><th class="pb-2">Category</th><th class="pb-2">GL account</th><th class="pb-2">Department</th><th class="pb-2">Budget owner</th><th class="pb-2">Active</th></tr></thead>
            <tbody>
              <tr v-for="c in s.expenseCategories" :key="c.name" class="border-t border-fin-line/70">
                <td class="py-2 pr-3 font-semibold">{{ c.name }}</td>
                <td class="py-2 pr-3"><select v-model="c.account" class="fin-field h-8 w-60"><option v-for="a in ACCOUNTS.filter((x) => !x.header && (x.type === 'Expense' || x.code === '1210'))" :key="a.code" :value="a.code">{{ a.code }} · {{ a.name }}</option></select></td>
                <td class="py-2 pr-3"><select v-model="c.department" class="fin-field h-8 w-44"><option v-for="d in DEPARTMENTS" :key="d">{{ d }}</option></select></td>
                <td class="py-2 pr-3"><input v-model="c.budgetOwner" class="fin-field h-8 w-44"></td>
                <td class="py-2"><input v-model="c.active" type="checkbox" class="accent-fin-blue" :aria-label="`${c.name} active`"></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else-if="section === 'coa'" class="text-sm">
          <p>{{ ACCOUNTS.filter((a) => !a.header).length }} posting accounts in {{ ACCOUNTS.filter((a) => a.header).length }} groups (assets, liabilities, equity, revenue, cost of sales, expenses).</p>
          <p class="mt-1 text-fin-muted">Codes: 1xxx assets · 2xxx liabilities · 3xxx equity · 4xxx revenue · 5xxx cost of sales · 6xxx expenses.</p>
          <NuxtLink to="/finance/accounting/chart-of-accounts" class="fin-btn-primary mt-4">Manage chart of accounts</NuxtLink>
        </div>

        <div v-else-if="section === 'approvals'" class="grid gap-3 sm:grid-cols-2">
          <label><span class="fin-label">Finance Officer may approve refunds up to (LKR)</span><input v-model.number="s.approvals.refundOfficer" type="number" min="0" class="fin-field"></label>
          <label><span class="fin-label">Finance Manager limit (LKR)</span><input v-model.number="s.approvals.managerLimit" type="number" min="0" class="fin-field"></label>
          <label><span class="fin-label">Manager limit for bank transfers (LKR)</span><input v-model.number="s.approvals.transferManager" type="number" min="0" class="fin-field"></label>
          <label class="flex items-center gap-2 self-end pb-2 text-sm"><input v-model="s.approvals.dualControl" type="checkbox" class="accent-fin-blue">Dual control — preparers can't approve their own journals</label>
          <div class="rounded-lg bg-fin-bg p-3 text-xs text-fin-muted sm:col-span-2">
            <p class="mb-1 font-bold text-fin-ink">Workflow</p>
            <p>Officer submits → Manager approves within limit → Controller approves above the limit, all budgets and anything escalated. Every decision is written to the audit trail. (Roles are simulated in this prototype.)</p>
          </div>
        </div>

        <div v-else-if="section === 'notifications'" class="space-y-2">
          <label v-for="(label, k) in NOTIFY" :key="k" class="flex items-center justify-between gap-3 rounded-lg border border-fin-line px-3 py-2.5 text-sm">
            <span>{{ label }}</span>
            <input v-model="s.notifications[k]" type="checkbox" class="accent-fin-blue" :aria-label="label">
          </label>
        </div>

        <div v-else class="grid gap-3 sm:grid-cols-2">
          <label><span class="fin-label">Default export format</span><select v-model="s.reports.defaultFormat" class="fin-field"><option>PDF</option><option>Excel</option><option>CSV</option></select></label>
          <label class="flex items-center gap-2 self-end pb-2 text-sm"><input v-model="s.reports.showCents" type="checkbox" class="accent-fin-blue">Show cents in reports</label>
          <label class="flex items-center gap-2 text-sm"><input v-model="s.reports.logo" type="checkbox" class="accent-fin-blue">Company logo on report headers</label>
          <label class="sm:col-span-2"><span class="fin-label">Report footer</span><input v-model="s.reports.footer" class="fin-field"></label>
        </div>
      </FinCard>
    </div>
  </div>
</template>
