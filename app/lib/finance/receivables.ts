import type { FinanceDataset } from '~/data/finance'
import { CUSTOMERS } from '~/data/finance/master'
import { addDays } from './dates'
import { r2 } from './format'

/** Corporate credit-account orders as customer invoices (Accounts Receivable). */
export interface ArInvoice {
  id: string
  paymentId: string
  orderId: string
  customerId: string
  customer: string
  day: string
  due: string
  amount: number
  paid: number
  outstanding: number
  paidDay: string | null
  status: 'Paid' | 'Partially Paid' | 'Unpaid' | 'Overdue'
}

export function arInvoices(ds: FinanceDataset, asAt: string): ArInvoice[] {
  const pays = new Map(ds.payments.map((p) => [p.id, p]))
  const out: ArInvoice[] = []
  for (const o of ds.orders) {
    if (o.method !== 'Credit Account' || !o.recognized) continue
    const p = pays.get(o.paymentId)!
    const terms = CUSTOMERS.find((c) => c.id === o.customerId)?.terms ?? 30
    const due = addDays(o.day, terms)
    const outstanding = r2(o.total - p.collected)
    out.push({
      id: `INV-${o.id.slice(3)}`, paymentId: p.id, orderId: o.id, customerId: o.customerId, customer: o.customer, day: o.day, due, amount: o.total, paid: p.collected, outstanding,
      paidDay: p.collectedDay, status: outstanding <= 0.01 ? 'Paid' : p.collected > 0 ? 'Partially Paid' : due < asAt ? 'Overdue' : 'Unpaid',
    })
  }
  return out
}
