<script setup lang="ts">
import type { Account, AccountType } from '~/types/finance'
import { ACCOUNTS, accountName } from '~/data/finance/master'
import { trialBalance } from '~/lib/finance/calc'
import { today } from '~/lib/finance/dates'
import { money, r2 } from '~/lib/finance/format'
import { ACCOUNTING_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Chart of Accounts' })

const fin = useFinance()
const can = useFinanceAccess().can
const ui = useFinanceUi()
const q = ref('')
const type = ref<'' | AccountType>('')
const TYPES: AccountType[] = ['Asset', 'Liability', 'Equity', 'Revenue', 'COGS', 'Expense']
const LABEL: Record<AccountType, string> = { Asset: 'Assets', Liability: 'Liabilities', Equity: 'Equity', Revenue: 'Revenue', COGS: 'Cost of Goods Sold', Expense: 'Expenses' }
const debitNormal = (t: AccountType) => t === 'Asset' || t === 'Expense' || t === 'COGS'
const tb = computed(() => trialBalance(fin.ledger.value, today()))
/** Current balance in the account's normal direction (P&L accounts: this financial year). */
const current = (a: Account) => {
  const row = tb.value.rows.find((r) => r.code === a.code)
  const v = row ? row.balance : 0
  return r2(debitNormal(a.type) ? v : -v)
}
const children = (code: string) => ACCOUNTS.filter((a) => a.parent === code)
const headerTotal = (a: Account) => r2(children(a.code).reduce((s, c) => s + current(c), 0))
const rows = computed(() => {
  void fin.version.value
  return ACCOUNTS.filter((a) => (!type.value || a.type === type.value) && (!q.value || `${a.code} ${a.name}`.toLowerCase().includes(q.value.toLowerCase()) || a.header))
})
const grouped = computed(() => TYPES.filter((t) => !type.value || t === type.value).map((t) => ({ t, list: rows.value.filter((a) => a.type === t) })))

// ---- add account
const addOpen = ref(false)
const form = ref({ code: '', name: '', type: 'Expense' as AccountType, parent: '6000', opening: 0 })
const headers = computed(() => ACCOUNTS.filter((a) => a.header && a.type === form.value.type))
watch(() => form.value.type, () => (form.value.parent = headers.value[0]?.code ?? ''))
const touched = ref(false)
const error = computed(() => {
  if (!/^\d{4}$/.test(form.value.code)) return 'Account code must be 4 digits.'
  if (ACCOUNTS.some((a) => a.code === form.value.code)) return `Code ${form.value.code} is already used by ${accountName(form.value.code)}.`
  if (form.value.name.trim().length < 3) return 'Enter the account name.'
  return ''
})
function add() {
  if (!can('fin.ledger.manage')) return
  touched.value = true
  if (error.value) return
  const parent = ACCOUNTS.find((a) => a.code === form.value.parent)
  ACCOUNTS.push({ code: form.value.code, name: form.value.name.trim(), type: form.value.type, group: parent?.group ?? form.value.type, parent: form.value.parent || null, opening: 0, status: 'Active', flow: form.value.type === 'Asset' || form.value.type === 'Liability' ? 'operating' : form.value.type === 'Equity' ? 'financing' : 'pnl' })
  ACCOUNTS.sort((a, b) => a.code.localeCompare(b.code))
  fin.syncAccountCreated({ code: form.value.code, name: form.value.name.trim(), type: form.value.type, parent: form.value.parent || null })
  fin.audit('Created ledger account', 'Chart of Accounts', form.value.code, '—', form.value.name)
  fin.touch()
  ui.toast(`Account ${form.value.code} · ${form.value.name} created`)
  addOpen.value = false
  touched.value = false
  form.value = { code: '', name: '', type: 'Expense', parent: '6000', opening: 0 }
}
async function toggle(a: Account) {
  if (!can('fin.ledger.manage')) return
  if (a.status === 'Active' && Math.abs(current(a)) >= 0.01) return ui.error(`${a.code} has a balance of ${money(current(a))} — clear it before deactivating`)
  const ok = await ui.confirm({ title: `${a.status === 'Active' ? 'Deactivate' : 'Reactivate'} ${a.code}?`, body: a.status === 'Active' ? 'It will no longer be offered for new postings.' : 'It will be available for postings again.' })
  if (ok === false) return
  a.status = a.status === 'Active' ? 'Inactive' : 'Active'
  fin.syncAccountStatus(a.code, a.status)
  fin.audit(`${a.status === 'Active' ? 'Reactivated' : 'Deactivated'} account`, 'Chart of Accounts', a.code, a.status === 'Active' ? 'Inactive' : 'Active', a.status)
  fin.touch()
}
</script>

<template>
  <div>
    <FinPageHeader title="Chart of Accounts" description="Account codes by classification with opening balances (1 January of the data start) and current balances. Income and expense balances show the current financial year." icon="layers">
      <button v-if="can('fin.ledger.manage')" type="button" class="fin-btn-primary" @click="addOpen = true"><FinIcon name="plus" :size="15" />New account</button>
    </FinPageHeader>
    <FinSubnav :links="ACCOUNTING_LINKS" />
    <div class="mb-3 flex flex-wrap gap-2">
      <input v-model="q" type="search" class="fin-field max-w-xs" placeholder="Search code or name…" aria-label="Search accounts">
      <select v-model="type" class="fin-field w-auto" aria-label="Account type"><option value="">All classifications</option><option v-for="t in TYPES" :key="t" :value="t">{{ LABEL[t] }}</option></select>
    </div>
    <div class="space-y-4">
      <FinCard v-for="g in grouped" :key="g.t" :title="LABEL[g.t]" :subtitle="`${g.list.filter((a) => !a.header).length} accounts · normal balance ${debitNormal(g.t) ? 'debit' : 'credit'}`" :pad="false">
        <div class="overflow-x-auto">
          <table class="w-full min-w-max text-sm">
            <thead class="bg-fin-bg text-left text-xs text-fin-muted"><tr><th class="px-4 py-2">Account code</th><th class="px-3 py-2">Account name</th><th class="px-3 py-2">Account type</th><th class="px-3 py-2">Parent account</th><th class="px-3 py-2 text-right">Opening balance</th><th class="px-3 py-2 text-right">Current balance</th><th class="px-3 py-2">Status</th><th class="px-4 py-2" /></tr></thead>
            <tbody>
              <tr v-for="a in g.list" :key="a.code" class="border-t border-fin-line/70" :class="a.header ? 'bg-fin-bg/50 font-bold' : ''">
                <td class="px-4 py-2 tabular-nums">{{ a.code }}</td>
                <td class="px-3 py-2" :class="a.header ? '' : 'pl-7'"><NuxtLink v-if="!a.header" :to="{ path: '/finance/accounting/general-ledger', query: { account: a.code } }" class="hover:text-fin-blue hover:underline">{{ a.name }}</NuxtLink><span v-else>{{ a.name }}</span></td>
                <td class="px-3 py-2 text-fin-muted">{{ a.header ? 'Header' : a.group }}</td>
                <td class="px-3 py-2 text-fin-muted">{{ a.parent ? `${a.parent} · ${accountName(a.parent)}` : '—' }}</td>
                <td class="px-3 py-2 text-right tabular-nums">{{ a.header ? '' : money(a.opening) }}</td>
                <td class="px-3 py-2 text-right tabular-nums">{{ money(a.header ? headerTotal(a) : current(a)) }}</td>
                <td class="px-3 py-2"><FinBadge v-if="!a.header" :status="a.status" /></td>
                <td class="px-4 py-2 text-right"><button v-if="!a.header && can('fin.ledger.manage')" type="button" class="text-xs font-semibold text-fin-blue hover:underline" @click="toggle(a)">{{ a.status === 'Active' ? 'Deactivate' : 'Reactivate' }}</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </FinCard>
    </div>

    <FinModal v-model="addOpen" title="New ledger account" size="sm">
      <div class="grid gap-3">
        <label><span class="fin-label">Classification</span><select v-model="form.type" class="fin-field"><option v-for="t in TYPES" :key="t" :value="t">{{ LABEL[t] }}</option></select></label>
        <label><span class="fin-label">Parent account</span><select v-model="form.parent" class="fin-field"><option v-for="h in headers" :key="h.code" :value="h.code">{{ h.code }} · {{ h.name }}</option></select></label>
        <label><span class="fin-label">Account code (4 digits)</span><input v-model="form.code" type="text" inputmode="numeric" maxlength="4" class="fin-field" placeholder="e.g. 6145"></label>
        <label><span class="fin-label">Account name</span><input v-model="form.name" type="text" class="fin-field" placeholder="e.g. Staff Training"></label>
      </div>
      <p v-if="touched && error" class="mt-3 text-xs text-fin-bad" role="alert">{{ error }}</p>
      <template #footer><button type="button" class="fin-btn-ghost" @click="addOpen = false">Cancel</button><button type="button" class="fin-btn-primary" @click="add">Create account</button></template>
    </FinModal>
  </div>
</template>
