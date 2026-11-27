<script setup lang="ts">
import { FIN_NAV } from '~/lib/finance/nav'
import { CUSTOMERS, SUPPLIERS } from '~/data/finance/master'
import { money } from '~/lib/finance/format'

/** Search across orders, payments, refunds, invoices, expenses, journals, suppliers, customers and pages. Ctrl/⌘ K focuses it. */
const fin = useFinance()
const access = useFinanceAccess()
const ui = useFinanceUi()
const q = ref('')
const open = ref(false)
const active = ref(0)
const input = ref<HTMLInputElement | null>(null)

interface Hit { group: string; title: string; sub: string; go: () => void }
const hits = computed<Hit[]>(() => {
  const s = q.value.trim().toLowerCase()
  if (s.length < 2) return []
  const d = fin.ds.value
  const out: Hit[] = []
  const take = <T,>(list: T[], match: (t: T) => boolean, map: (t: T) => Hit, n = 4) => {
    let c = 0
    for (const t of list) {
      if (c >= n) break
      if (match(t)) {
        out.push(map(t))
        c++
      }
    }
  }
  const can = access.can
  for (const g of FIN_NAV) for (const i of g.items) if ((!i.perm || can(i.perm)) && i.label.toLowerCase().includes(s)) out.push({ group: 'Pages', title: i.label, sub: g.label, go: () => navigateTo(i.to) })
  if (can('fin.sales.view')) take(d.orders, (o) => o.id.toLowerCase().includes(s) || o.txnId.toLowerCase().includes(s) || o.customer.toLowerCase().includes(s), (o) => ({ group: 'Orders', title: `${o.id} · ${o.customer}`, sub: `${o.method} · ${money(o.total)} · ${o.status}`, go: () => ui.openOrder(o.id) }))
  if (can('fin.payments.view')) take(d.payments, (p) => p.id.toLowerCase().includes(s) || p.reference.toLowerCase().includes(s), (p) => ({ group: 'Payments', title: `${p.id} · ${p.reference}`, sub: `${p.customer} · ${money(p.gross)} · ${p.status}`, go: () => ui.openOrder(p.orderId) }))
  if (can('fin.refunds.view')) take(d.refunds, (r) => r.id.toLowerCase().includes(s), (r) => ({ group: 'Refunds', title: `${r.id} · ${r.customer}`, sub: `${r.kind} · ${money(r.amount)} · ${r.approval}`, go: () => navigateTo({ path: '/finance/refunds', query: { open: r.id } }) }))
  if (can('fin.ap.view')) take(d.invoices, (i) => i.number.toLowerCase().includes(s) || i.id.toLowerCase().includes(s), (i) => ({ group: 'Supplier invoices', title: `${i.number}`, sub: `${SUPPLIERS.find((x) => x.id === i.supplierId)?.name} · ${money(i.amount)} · ${i.status}`, go: () => navigateTo(`/finance/suppliers/${i.supplierId}`) }))
  if (can('fin.expenses.view')) take(d.expenses, (e) => e.id.toLowerCase().includes(s) || e.vendor.toLowerCase().includes(s), (e) => ({ group: 'Expenses', title: `${e.id} · ${e.vendor}`, sub: `${e.category} · ${money(e.total)} · ${e.status}`, go: () => navigateTo({ path: '/finance/expenses', query: { open: e.id } }) }))
  if (can('fin.ledger.view')) take(d.journals, (j) => j.number.toLowerCase().includes(s) || j.memo.toLowerCase().includes(s), (j) => ({ group: 'Journals', title: j.number, sub: j.memo, go: () => navigateTo({ path: '/finance/accounting/journal-entries', query: { open: j.id } }) }))
  if (can('fin.ap.view')) take(SUPPLIERS, (x) => x.name.toLowerCase().includes(s) || x.id.toLowerCase().includes(s), (x) => ({ group: 'Suppliers', title: x.name, sub: `${x.id} · ${x.category}`, go: () => navigateTo(`/finance/suppliers/${x.id}`) }))
  if (can('fin.ar.view')) take(CUSTOMERS.filter((c) => c.b2b), (c) => c.name.toLowerCase().includes(s) || c.id.toLowerCase().includes(s), (c) => ({ group: 'Corporate customers', title: c.name, sub: `${c.id} · ${c.terms}-day terms`, go: () => navigateTo(`/finance/receivables/${c.id}`) }))
  return out.slice(0, 18)
})
watch(q, () => (active.value = 0))
function choose(h: Hit) {
  h.go()
  open.value = false
  q.value = ''
  input.value?.blur()
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    active.value = Math.min(hits.value.length - 1, active.value + 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    active.value = Math.max(0, active.value - 1)
  } else if (e.key === 'Enter' && hits.value[active.value]) choose(hits.value[active.value]!)
  else if (e.key === 'Escape') {
    open.value = false
    input.value?.blur()
  }
}
function onBlur() {
  setTimeout(() => (open.value = false), 150)
}
function hotkey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    input.value?.focus()
  }
}
onMounted(() => document.addEventListener('keydown', hotkey))
onBeforeUnmount(() => document.removeEventListener('keydown', hotkey))
</script>

<template>
  <div class="relative w-full max-w-md" data-testid="global-search">
    <FinIcon name="search" :size="15" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fin-muted" />
    <input
      ref="input"
      v-model="q"
      type="search"
      class="fin-field h-9 bg-fin-bg pr-14 pl-9"
      placeholder="Search orders, payments, invoices, suppliers…"
      aria-label="Global search"
      role="combobox"
      :aria-expanded="open && hits.length > 0"
      @focus="open = true"
      @blur="onBlur"
      @keydown="onKey"
    >
    <kbd class="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-fin-line bg-white px-1.5 text-[0.62rem] font-semibold text-fin-muted sm:block">Ctrl K</kbd>
    <div v-if="open && q.trim().length >= 2" class="absolute inset-x-0 top-full z-50 mt-1 max-h-[26rem] overflow-y-auto rounded-xl border border-fin-line bg-white p-1.5 shadow-xl" role="listbox">
      <p v-if="!hits.length" class="px-3 py-6 text-center text-sm text-fin-muted">No results for “{{ q }}”</p>
      <template v-for="(h, i) in hits" :key="i">
        <p v-if="i === 0 || hits[i - 1]!.group !== h.group" class="px-2.5 pt-2 pb-1 text-[0.62rem] font-bold tracking-wider text-fin-muted uppercase">{{ h.group }}</p>
        <button type="button" role="option" :aria-selected="active === i" class="block w-full rounded-lg px-2.5 py-1.5 text-left" :class="active === i ? 'bg-fin-blue-50' : 'hover:bg-fin-bg'" @mousedown.prevent="choose(h)" @mouseenter="active = i">
          <span class="block truncate text-sm font-semibold text-fin-ink">{{ h.title }}</span>
          <span class="block truncate text-xs text-fin-muted">{{ h.sub }}</span>
        </button>
      </template>
    </div>
  </div>
</template>
