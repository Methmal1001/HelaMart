import type { CreditNote, PaymentSchedule, PurchaseInvoice, SaleOrder } from '~/types/finance'
import { addDays, diffDays, eachDay } from '~/lib/finance/dates'
import { r2 } from '~/lib/finance/format'
import { rng } from '~/lib/finance/rng'
import { CATEGORIES, FIN_USERS, SUPPLIERS } from './master'

/**
 * Supplier invoices (stock purchases), credit notes, supplier payments and payment runs.
 * Each supplier delivers weekly; an invoice covers roughly the cost of what its category sold that week,
 * so inventory stays near its opening level. Purchases go Dr Inventory / Dr VAT input / Cr Trade payables.
 */
export interface PurchasingData { invoices: PurchaseInvoice[]; creditNotes: CreditNote[]; schedules: PaymentSchedule[] }

const CN_REASONS = ['Damaged stock on delivery', 'Short delivery', 'Price difference on invoice', 'Expired items returned to supplier']

export function generatePurchasing(orders: SaleOrder[], start: string, end: string, vatRate: number): PurchasingData {
  // Cost of goods moved per category per day (all fulfilled orders; stock is bought for demand).
  const cogsByDay = new Map<string, number[]>()
  for (const o of orders) {
    if (o.status === 'Cancelled' || o.status === 'Payment Failed') continue
    let row = cogsByDay.get(o.day)
    if (!row) cogsByDay.set(o.day, (row = CATEGORIES.map(() => 0)))
    for (const l of o.lines) row[l.cat]! += l.cost
  }

  const invoices: PurchaseInvoice[] = []
  const creditNotes: CreditNote[] = []
  let cnSeq = 0
  let paySeq = 0
  const days = eachDay(start, end)

  SUPPLIERS.forEach((s, si) => {
    const cat = CATEGORIES.find((c) => c.name === s.category)!
    const r = rng(`supplier-${s.id}`)
    let seq = 0
    let acc = 0
    days.forEach((day, i) => {
      acc += cogsByDay.get(day)?.[cat.id] ?? 0
      if ((i + si) % 7 !== 6) return
      const net = r2(acc * r.range(0.93, 1.07))
      acc = 0
      if (net <= 0) return
      seq++
      const vat = s.vatRegistered && cat.vat === 'Standard' ? r2(net * (vatRate / 100)) : 0
      const amount = r2(net + vat)
      const due = addDays(day, s.terms)
      const inv: PurchaseInvoice = {
        id: `PI-${s.id.slice(4)}-${String(seq).padStart(4, '0')}`,
        supplierId: s.id,
        number: `${s.name.split(' ')[0]!.slice(0, 3).toUpperCase()}/${day.slice(2, 4)}/${String(1000 + seq)}`,
        day, due, net, vat, amount, credited: 0, paid: 0, payments: [], status: 'Unpaid', approval: 'Approved',
      }
      // Recently received invoices wait for three-way-match approval.
      if (diffDays(day, end) <= 5 && r.chance(0.45)) inv.approval = 'Pending'

      if (r.chance(0.06)) {
        cnSeq++
        const cnAmount = r2(amount * r.range(0.015, 0.06))
        const cnVat = vat ? r2(cnAmount - cnAmount / (1 + vatRate / 100)) : 0
        const cnDay = addDays(day, r.int(1, 6))
        if (cnDay <= end) {
          creditNotes.push({ id: `CN-${String(8000 + cnSeq)}`, supplierId: s.id, invoiceId: inv.id, day: cnDay, net: r2(cnAmount - cnVat), vat: cnVat, amount: cnAmount, reason: r.pick(CN_REASONS) })
          inv.credited = cnAmount
        }
      }

      // Payment around the due date (some early, some late, a few in two parts).
      if (inv.approval === 'Approved') {
        const payable = r2(inv.amount - inv.credited)
        // Paid around the due date; a few are held back two to six weeks (disputes, cash planning).
        const payDay = addDays(due, r.chance(0.92) ? r.int(-3, 6) : r.int(14, 42))
        if (payDay <= end) {
          if (r.chance(0.1)) {
            const first = r2(payable * 0.5)
            const firstDay = addDays(due, -r.int(0, 4))
            if (firstDay <= end) {
              paySeq++
              inv.payments.push({ id: `SP-${String(60000 + paySeq)}`, day: firstDay, amount: first, reference: `IMB-TRF-${r.int(100000, 999999)}`, method: 'Bank Transfer' })
            }
            if (payDay > firstDay) {
              paySeq++
              inv.payments.push({ id: `SP-${String(60000 + paySeq)}`, day: payDay, amount: r2(payable - first), reference: `IMB-TRF-${r.int(100000, 999999)}`, method: 'Bank Transfer' })
            }
          } else {
            paySeq++
            const cheque = r.chance(0.12)
            inv.payments.push({ id: `SP-${String(60000 + paySeq)}`, day: payDay, amount: payable, reference: cheque ? `CHQ-${r.int(300000, 399999)}` : `IMB-TRF-${r.int(100000, 999999)}`, method: cheque ? 'Cheque' : 'Bank Transfer' })
          }
        } else if (diffDays(due, end) > 0 && r.chance(0.35)) {
          paySeq++
          inv.payments.push({ id: `SP-${String(60000 + paySeq)}`, day: addDays(due, 1), amount: r2(payable * 0.4), reference: `IMB-TRF-${r.int(100000, 999999)}`, method: 'Bank Transfer' })
        }
      }
      inv.paid = r2(inv.payments.reduce((t, p) => t + p.amount, 0))
      setInvoiceStatus(inv, end)
      invoices.push(inv)
    })
  })

  // Payment runs for approved invoices falling due in the next two weeks.
  const schedules: PaymentSchedule[] = []
  const sr = rng('schedules')
  let schSeq = 0
  for (const s of SUPPLIERS) {
    const due = invoices.filter((i) => i.supplierId === s.id && i.approval === 'Approved' && i.status !== 'Paid' && diffDays(end, i.due) <= 14)
    if (!due.length) continue
    schSeq++
    const amount = r2(due.reduce((t, i) => t + (i.amount - i.credited - i.paid), 0))
    schedules.push({
      id: `PR-${String(900 + schSeq)}`, supplierId: s.id, invoiceIds: due.map((i) => i.id),
      day: due.reduce((d, i) => (i.due < d ? i.due : d), due[0]!.due) < end ? addDays(end, 1) : due.reduce((d, i) => (i.due < d ? i.due : d), due[0]!.due),
      amount, status: sr.chance(0.6) ? 'Pending Approval' : 'Approved', requestedBy: sr.pick(FIN_USERS.filter((u) => u.role === 'Finance Officer')).name,
      note: `${due.length} invoice${due.length === 1 ? '' : 's'} falling due`,
    })
  }

  invoices.sort((a, b) => b.day.localeCompare(a.day))
  creditNotes.sort((a, b) => b.day.localeCompare(a.day))
  return { invoices, creditNotes, schedules }
}

export function setInvoiceStatus(inv: PurchaseInvoice, today: string) {
  const outstanding = r2(inv.amount - inv.credited - inv.paid)
  inv.status = outstanding <= 0.01 ? 'Paid' : inv.paid > 0 ? 'Partially Paid' : inv.due < today ? 'Overdue' : 'Unpaid'
  if (inv.status === 'Partially Paid' && inv.due < today) inv.status = 'Partially Paid'
}
export const invoiceOutstanding = (inv: PurchaseInvoice) => r2(inv.amount - inv.credited - inv.paid)
