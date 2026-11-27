<script setup lang="ts">
import { POSTING_ACCOUNTS } from '~/data/finance/master'
import { pnlFrom, totalsIn, trialBalance } from '~/lib/finance/calc'
import { fyLabel, fyStart, today } from '~/lib/finance/dates'
import { money } from '~/lib/finance/format'
import { ACCOUNTING_LINKS } from '~/lib/finance/nav'

definePageMeta({ layout: 'finance' })
useHead({ title: 'Accounting & General Ledger' })

const fin = useFinance()
const tb = computed(() => trialBalance(fin.ledger.value, today()))
const ytd = computed(() => pnlFrom(totalsIn(fin.ledger.value, { from: fyStart(today()), to: today() })))
const j = computed(() => fin.ds.value.journals.slice())
const cards = [
  { to: '/finance/accounting/chart-of-accounts', icon: 'layers', title: 'Chart of accounts', body: 'Assets, liabilities, equity, revenue, cost of sales and expenses with opening and current balances.' },
  { to: '/finance/accounting/journal-entries', icon: 'edit', title: 'Journal entries', body: 'System postings and manual journals — create, approve, post and reverse with balance validation.' },
  { to: '/finance/accounting/general-ledger', icon: 'list', title: 'General ledger', body: 'Account-wise ledger with debits, credits, running balance and references.' },
  { to: '/finance/accounting/trial-balance', icon: 'scale', title: 'Trial balance', body: 'Debit and credit balances of every account, checked to balance.' },
  { to: '/finance/accounting/financial-statements', icon: 'file-text', title: 'Financial statements', body: 'Profit & loss, balance sheet, cash flow and changes in equity.' },
]
</script>

<template>
  <div>
    <FinPageHeader title="Accounting & General Ledger" :description="`Double-entry books of HelaMart (Pvt) Ltd · financial year ${fyLabel(today())} (April–March)`" icon="book" />
    <FinSubnav :links="ACCOUNTING_LINKS" />
    <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
      <FinStat label="Trial balance" :value="Math.abs(tb.debit - tb.credit) < 0.01 ? 'Balanced' : 'Out of balance'" :note="`Dr ${money(tb.debit)} = Cr ${money(tb.credit)}`" :tone="Math.abs(tb.debit - tb.credit) < 0.01 ? 'good' : 'bad'" />
      <FinStat :label="`Net profit FY ${fyLabel(today())} to date`" :value="money(ytd.netProfit)" :note="`Revenue ${money(ytd.totalRevenue)}`" />
      <FinStat label="Posting accounts" :value="String(POSTING_ACCOUNTS.length)" :note="`${POSTING_ACCOUNTS.filter((a) => a.status === 'Active').length} active`" />
      <FinStat label="Journals awaiting approval" :value="String(j.filter((x) => x.status === 'Pending Approval').length)" tone="warn" />
      <FinStat label="Draft journals" :value="String(j.filter((x) => x.status === 'Draft').length)" />
    </div>
    <div class="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <NuxtLink v-for="c in cards" :key="c.to" :to="c.to" class="fin-card group flex gap-3 p-5 transition hover:border-fin-blue/50">
        <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-fin-blue-50 text-fin-blue"><FinIcon :name="c.icon" /></span>
        <div><p class="font-bold text-fin-ink group-hover:text-fin-blue">{{ c.title }}</p><p class="mt-1 text-sm text-fin-muted">{{ c.body }}</p></div>
      </NuxtLink>
    </div>
    <FinCard class="mt-4" title="How the books are kept" subtitle="Every figure in the portal comes from these postings">
      <ul class="grid gap-3 text-sm text-fin-muted md:grid-cols-2">
        <li><b class="text-fin-ink">Sales</b> are recognised on delivery or collection: Dr clearing (card, COD, cash, receivable) / Cr gross sales, delivery income and VAT output; discounts are a separate contra-revenue.</li>
        <li><b class="text-fin-ink">Cost of goods sold</b> moves from inventory when goods are sold; stock purchases are inventory, not expenses.</li>
        <li><b class="text-fin-ink">Card settlements</b> clear the card receivable; the gateway fee is an expense, so net settlement = gross − fee.</li>
        <li><b class="text-fin-ink">Refunds</b> reduce revenue once (sales returns) and reverse VAT; returned goods go back to stock at cost.</li>
        <li><b class="text-fin-ink">VAT</b> output and input are settled monthly into VAT payable and paid on the 20th.</li>
        <li><b class="text-fin-ink">System journals</b> summarise each posting type per month; manual journals need approval.</li>
      </ul>
    </FinCard>
  </div>
</template>
