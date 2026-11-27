import type { SaleOrder } from '~/types/finance'
import type { FinanceSnapshot } from '~/services/finance/contract'
import type { FinanceDataset } from './index'
import { ACCOUNTS, AGENTS, BANK_ACCOUNTS, BRANCHES, CATEGORIES, CUSTOMERS, DEFAULT_TAX_CATEGORIES, EXPENSE_CATEGORIES, POSTING_ACCOUNTS, PRODUCTS, SUPPLIERS } from './master'

/**
 * Turns a live API snapshot into the portal's dataset. The master lists (branches, categories, products,
 * accounts…) are replaced in place, so every page and calculation that imports them sees the real ones.
 */
const replace = <T>(target: T[], items: T[]) => void target.splice(0, target.length, ...items)

export function fromSnapshot(s: FinanceSnapshot): FinanceDataset {
  const m = s.master
  replace(BRANCHES, m.branches.map((b) => ({ id: b.id, name: b.name, city: b.city, weight: 1 })))

  // Categories and products are indexed by position in the portal; ids from the API are mapped here.
  const cats = [...m.categories]
  const catIndex = new Map(cats.map((c, i) => [c.id, i]))
  const ensureCat = (id: string) => {
    if (!catIndex.has(id)) {
      cats.push({ id, name: id ? `Category ${id}` : 'Uncategorised', vat: 'Exempt' })
      catIndex.set(id, cats.length - 1)
    }
    return catIndex.get(id)!
  }
  const prods = [...m.products]
  const prodIndex = new Map(prods.map((p, i) => [p.id, i]))
  const ensureProd = (id: string, categoryId: string) => {
    if (!prodIndex.has(id)) {
      prods.push({ id, name: `Product ${id}`, categoryId })
      prodIndex.set(id, prods.length - 1)
    }
    return prodIndex.get(id)!
  }
  const orders: SaleOrder[] = s.orders.map((o) => ({
    ...o,
    lines: o.lines.map((l) => ({ cat: ensureCat(l.categoryId), product: ensureProd(l.productId, l.categoryId), qty: l.qty, amount: l.amount, cost: l.cost, vatRate: l.vatRate })),
  }))
  for (const p of prods) ensureCat(p.categoryId)
  replace(CATEGORIES, cats.map((c, i) => ({ id: i, name: c.name, costRatio: 0, vat: c.vat, min: 0, max: 0, weight: 1 })))
  replace(PRODUCTS, prods.map((p, i) => ({ id: i, cat: catIndex.get(p.categoryId) ?? 0, name: p.name, price: 0 })))

  replace(AGENTS, m.agents.map((a) => ({ id: a.id, name: a.name, branch: a.branchId, phone: a.phone })))
  replace(CUSTOMERS, m.customers.map((c) => ({ id: c.id, name: c.name, b2b: true, email: c.email, phone: c.phone, terms: c.terms, creditLimit: c.creditLimit, branch: c.branchId })))
  replace(SUPPLIERS, m.suppliers)
  // Opening balances come from the posted OPENING journal, so account openings are zero here.
  replace(ACCOUNTS, m.accounts.map((a) => ({ code: a.code, name: a.name, type: a.type, group: a.group, parent: a.parent, opening: 0, status: a.status, flow: a.flow, header: a.header })))
  replace(POSTING_ACCOUNTS, ACCOUNTS.filter((a) => !a.header))
  replace(BANK_ACCOUNTS, m.bankAccounts)
  replace(EXPENSE_CATEGORIES, m.expenseCategories.map((c) => ({ name: c.name, account: c.account, department: c.department, note: c.note })))
  if (m.taxCategories.length) replace(DEFAULT_TAX_CATEGORIES, m.taxCategories)

  const std = m.taxCategories.find((t) => t.kind === 'Standard')?.rate ?? 18
  return {
    start: s.from,
    end: s.to,
    vatRate: std,
    orders,
    payments: s.payments,
    refunds: s.refunds,
    chargebacks: s.chargebacks,
    handovers: s.handovers,
    invoices: s.invoices,
    creditNotes: s.creditNotes,
    schedules: s.schedules,
    expenses: s.expenses,
    bankTxns: s.bankTxns,
    closings: s.closings,
    loan: s.loan,
    transfers: s.transfers,
    // Live journals are dated on the business day, so the dashboard reads them directly (no separate postings).
    postings: [],
    journals: s.journals,
    recon: s.recon,
    reconRuns: s.reconRuns,
    budgets: s.budgets,
    approvals: s.approvals,
    audit: s.audit,
  }
}
