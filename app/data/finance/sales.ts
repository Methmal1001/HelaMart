import type { Chargeback, CodHandover, PayMethod, Payment, Refund, SaleLine, SaleOrder } from '~/types/finance'
import { addDays, diffDays, eachDay, toDate } from '~/lib/finance/dates'
import { r2 } from '~/lib/finance/format'
import { rng } from '~/lib/finance/rng'
import { AGENTS, BRANCHES, CATEGORIES, CUSTOMERS, FIN_USERS, GATEWAYS, POS_GATEWAY, PRODUCTS } from './master'

/**
 * Orders, payments, refunds, chargebacks and COD handovers.
 *
 * Revenue is recognised when goods are delivered / collected (status Completed or Partially Returned).
 * Pending, cancelled, failed and refused (COD) orders carry an order value but no revenue.
 * Card payments are authorised at checkout and captured on fulfilment; settlement reaches the bank T+2 (online) / T+1 (POS).
 */

const PROMOS = [
  { code: 'WEEKEND5', pct: 0.05 },
  { code: 'LOYALTY7', pct: 0.07 },
  { code: 'FRESH10', pct: 0.1 },
  { code: 'BULKSAVE8', pct: 0.08 },
  { code: 'AVURUDU12', pct: 0.12 },
]
const FAIL_REASONS = ['Insufficient funds', 'Card declined by issuer', '3-D Secure authentication failed', 'Expired card', 'Suspected fraud – blocked by issuer', 'Gateway timeout']
const RETURN_REASONS = ['Damaged on delivery', 'Expired / near-expiry item', 'Wrong item delivered', 'Quality not acceptable', 'Changed mind (unopened)']
const REQUEST_REASONS = ['Item missing from order', 'Quality complaint – partial credit', 'Late delivery – goodwill credit', 'Overcharged item']
const CB_REASONS = [
  ['10.4', 'Fraud – card absent environment'],
  ['13.1', 'Merchandise / services not received'],
  ['13.3', 'Not as described or defective'],
  ['12.6', 'Duplicate processing'],
  ['13.7', 'Cancelled merchandise'],
]

export interface SalesData {
  orders: SaleOrder[]
  payments: Payment[]
  refunds: Refund[]
  chargebacks: Chargeback[]
  handovers: CodHandover[]
}

export function generateSales(start: string, end: string, vatRate: number, nowHour: number): SalesData {
  const orders: SaleOrder[] = []
  const payments: Payment[] = []
  const refunds: Refund[] = []
  const chargebacks: Chargeback[] = []
  const span = Math.max(1, diffDays(start, end))
  const b2c = CUSTOMERS.filter((c) => !c.b2b)
  const b2b = CUSTOMERS.filter((c) => c.b2b)
  let seq = 0
  let refundSeq = 0

  const lineCount = [1, 2, 2, 3, 3, 3, 4, 4, 5]

  function makeLines(r: ReturnType<typeof rng>, n: number, bulk: boolean): SaleLine[] {
    const lines: SaleLine[] = []
    const used = new Set<number>()
    for (let i = 0; i < n; i++) {
      let cat = r.weighted(CATEGORIES, (c) => c.weight)
      for (let k = 0; k < 4 && used.has(cat.id); k++) cat = r.weighted(CATEGORIES, (c) => c.weight)
      used.add(cat.id)
      const options = PRODUCTS.filter((p) => p.cat === cat.id)
      const product = r.pick(options)
      const qty = bulk ? r.int(8, 36) : r.weighted([1, 2, 3, 4], (q) => [5, 4, 2, 1][q - 1]!)
      const amount = r2(product.price * qty)
      lines.push({ cat: cat.id, product: product.id, qty, amount, cost: r2(amount * cat.costRatio * r.range(0.97, 1.03)), vatRate: cat.vat === 'Standard' ? vatRate : 0 })
    }
    return lines
  }

  function build(day: string, hour: number, r: ReturnType<typeof rng>, isB2b: boolean) {
    seq++
    const age = diffDays(day, end)
    const cust = isB2b ? r.pick(b2b) : r.pick(b2c)
    const branch = isB2b ? cust.branch : r.weighted(BRANCHES, (b) => b.weight).id
    const orderType = isB2b ? 'Home Delivery' : r.chance(0.64) ? 'Home Delivery' : 'Shop Pickup'
    let method: PayMethod
    if (isB2b) method = 'Credit Account'
    else if (orderType === 'Home Delivery') method = r.chance(0.44) ? 'Cash on Delivery' : 'Online Card'
    else {
      const x = r.next()
      method = x < 0.4 ? 'Online Card' : x < 0.75 ? 'Cash at Shop' : 'Card at Shop'
    }
    const lines = makeLines(r, isB2b ? r.int(4, 8) : r.pick(lineCount), isB2b)
    const gross = r2(lines.reduce((s, l) => s + l.amount, 0))
    let discount = 0
    let promo: string | null = null
    if (isB2b) {
      discount = r2(gross * 0.03)
      promo = 'TRADE3'
    } else if (r.chance(0.28)) {
      const p = r.pick(PROMOS)
      promo = p.code
      discount = r2(gross * p.pct)
    }
    const keep = gross ? 1 - discount / gross : 1
    const tax = r2(lines.reduce((s, l) => s + l.amount * keep * (l.vatRate / 100), 0))
    const net = gross - discount
    const deliveryFee = orderType === 'Home Delivery' && !isB2b && net < 7500 ? 350 : 0
    const total = r2(net + tax + deliveryFee)
    const cogs = r2(lines.reduce((s, l) => s + l.cost, 0))
    const ts = toDate(day).getTime() + hour * 3600000 + r.int(0, 3599) * 1000
    const id = `HM-${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}-${String(seq % 10000).padStart(4, '0')}`
    const agentId = method === 'Cash on Delivery' || (orderType === 'Home Delivery' && r.chance(0.7)) ? r.pick(AGENTS.filter((a) => a.branch === branch)).id : null

    const order: SaleOrder = {
      id, txnId: `TXN-${String(40000000 + seq)}`, ts, day, branch, customerId: cust.id, customer: cust.name, b2b: isB2b,
      orderType, method, lines, gross, discount, promo, tax, deliveryFee, total, cogs,
      returnNet: 0, returnTax: 0, returnCogs: 0, status: 'Completed', paymentStatus: 'Paid', recognized: true, paymentId: `PAY-${String(700000 + seq)}`, agentId,
    }
    const pay: Payment = {
      id: order.paymentId, orderId: id, customer: cust.name, ts, day, branch, orderType, method, gateway: '—', gross: total, fee: 0, refunded: 0, net: total,
      reference: '', status: 'Paid', card: null, auth: 'Not applicable', capture: 'Not applicable', settlement: 'Not applicable', settleDay: null, failureReason: null,
      agentId: method === 'Cash on Delivery' ? agentId : null, codStatus: null, collected: 0, collectedDay: null, handoverId: null,
    }
    const card = () => ({ brand: r.weighted(['Visa', 'Mastercard', 'Amex'] as const, (b) => (b === 'Visa' ? 6 : b === 'Mastercard' ? 3.5 : 0.5)), last4: String(r.int(1000, 9999)) })

    // ---- outcome
    const pendingChance = age <= 0 ? 0.85 : age === 1 ? 0.35 : 0
    const outcome = (() => {
      if (method === 'Online Card' && r.chance(0.035)) return 'failed'
      if (r.chance(0.022)) return 'cancelled'
      if (method === 'Cash on Delivery' && age >= 1 && r.chance(0.025)) return 'refused'
      if (r.chance(pendingChance)) return 'pending'
      return 'completed'
    })()

    if (method === 'Online Card' || method === 'Card at Shop') {
      const gw = method === 'Online Card' ? r.weighted(GATEWAYS, (g) => g.share) : POS_GATEWAY
      pay.gateway = gw.id
      pay.card = card()
      pay.reference = `${gw.id.slice(0, 2).toUpperCase()}-${r.int(10000000, 99999999)}`
    } else if (method === 'Credit Account') {
      pay.gateway = 'Bank Transfer'
      pay.reference = `INV-${id.slice(3)}`
    } else {
      pay.gateway = method === 'Cash on Delivery' ? 'COD – Delivery agent' : 'Store cash register'
      pay.reference = method === 'Cash on Delivery' ? `COD-${id.slice(3)}` : `REG-${branch}-${id.slice(-4)}`
    }

    if (outcome === 'failed') {
      order.status = 'Payment Failed'
      order.paymentStatus = 'Failed'
      order.recognized = false
      Object.assign(pay, { status: 'Failed', auth: 'Declined', capture: 'Not applicable', settlement: 'Not applicable', net: 0, failureReason: r.pick(FAIL_REASONS) })
      if (r.chance(0.12)) {
        refunds.push(refund(order, pay, 'Failed Payment', 'Amount debited by issuer although the payment failed', total, 0, 0, 'Full', r, age, true))
      }
    } else if (outcome === 'cancelled') {
      order.status = 'Cancelled'
      order.paymentStatus = 'Cancelled'
      order.recognized = false
      pay.status = 'Cancelled'
      pay.net = 0
      if (method === 'Online Card') {
        if (orderType === 'Shop Pickup') {
          // Prepaid pickup cancelled after capture: refunded in full.
          Object.assign(pay, { auth: 'Authorized', capture: 'Captured', status: 'Refunded', refunded: total, settlement: 'Not applicable' })
          order.paymentStatus = 'Refunded'
          refunds.push(refund(order, pay, 'Cancelled Order', 'Order cancelled by customer before pickup', total, 0, 0, 'Full', r, age, true))
        } else Object.assign(pay, { auth: 'Voided', capture: 'Released' })
      }
    } else if (outcome === 'refused') {
      order.status = 'Returned to Store'
      order.paymentStatus = 'Failed'
      order.recognized = false
      Object.assign(pay, { status: 'Failed', codStatus: 'Failed', net: 0, failureReason: r.pick(['Customer not available', 'Customer refused delivery', 'Wrong address']) })
    } else if (outcome === 'pending') {
      order.status = 'Pending'
      order.recognized = false
      order.paymentStatus = method === 'Credit Account' ? 'Unpaid' : 'Pending'
      pay.status = 'Pending'
      pay.net = 0
      if (method === 'Online Card') Object.assign(pay, { auth: 'Authorized', capture: 'Not captured', settlement: 'Pending' })
      if (method === 'Cash on Delivery') pay.codStatus = 'Pending'
    } else {
      // completed
      if (method === 'Online Card' || method === 'Card at Shop') {
        const gw = method === 'Online Card' ? GATEWAYS.find((g) => g.id === pay.gateway)! : POS_GATEWAY
        pay.fee = r2(total * gw.rate + gw.fixed)
        pay.auth = 'Authorized'
        pay.capture = 'Captured'
        pay.settleDay = addDays(day, method === 'Online Card' ? 2 : 1)
        pay.settlement = pay.settleDay <= end ? 'Settled' : 'Pending'
      } else if (method === 'Cash on Delivery' || method === 'Cash at Shop') {
        pay.collected = total
        pay.collectedDay = day
        if (method === 'Cash on Delivery') pay.codStatus = 'Collected'
      } else {
        // Credit account (B2B invoice): paid by bank transfer around the due date.
        const terms = CUSTOMERS.find((c) => c.id === cust.id)!.terms
        const due = addDays(day, terms)
        // Most pay within a few days of the due date; about one in twelve pays one to three months late.
        const paidDay = addDays(due, r.chance(0.92) ? r.int(-8, 12) : r.int(35, 95))
        if (paidDay <= end) {
          pay.collected = total
          pay.collectedDay = paidDay
        } else if (due < end && r.chance(0.3)) {
          pay.collected = r2(total * 0.5)
          pay.collectedDay = due
          pay.status = 'Partially Paid'
          order.paymentStatus = 'Partially Paid'
        } else {
          pay.status = due < end ? 'Overdue' : 'Unpaid'
          order.paymentStatus = pay.status
        }
        pay.settlement = 'Not applicable'
      }

      // Returns, allowances and their refunds (only for delivered orders a few days old).
      if (age >= 1 && !isB2b && r.chance(0.055)) {
        const kind = r.chance(0.72) ? 'Product Return' : 'Customer Request'
        const line = r.pick(lines)
        const frac = kind === 'Product Return' ? (line.qty > 1 ? r.int(1, line.qty) / line.qty : 1) : r.range(0.15, 0.5)
        const rNet = r2(line.amount * keep * frac)
        const rTax = r2(rNet * (line.vatRate / 100))
        const rCogs = kind === 'Product Return' ? r2(line.cost * frac) : 0
        const amount = r2(rNet + rTax)
        const reason = kind === 'Product Return' ? r.pick(RETURN_REASONS) : r.pick(REQUEST_REASONS)
        const rf = refund(order, pay, kind, reason, amount, rNet, rTax, amount >= total - deliveryFee - 0.01 ? 'Full' : 'Partial', r, age, false)
        refunds.push(rf)
        rf.cogs = rCogs
        if (rf.approval === 'Approved') applyRefundToOrder(order, pay, rf)
      }
      pay.net = r2(pay.gross - pay.fee - pay.refunded)
    }
    orders.push(order)
    payments.push(pay)
  }

  function refund(order: SaleOrder, pay: Payment, kind: Refund['kind'], reason: string, amount: number, net: number, tax: number, type: Refund['type'], r: ReturnType<typeof rng>, age: number, auto: boolean): Refund {
    refundSeq++
    const requestDay = addDays(order.day, Math.min(age, auto ? 0 : r.int(1, 4)))
    const reqAge = diffDays(requestDay, end)
    let approval: Refund['approval'] = 'Approved'
    let status: Refund['status'] = 'Completed'
    let processedDay: string | null = addDays(requestDay, r.int(1, 3))
    let rejectionReason: string | null = null
    if (!auto && reqAge <= 6 && r.chance(0.55)) {
      approval = 'Pending'
      status = 'Pending'
      processedDay = null
    } else if (!auto && r.chance(0.1)) {
      approval = 'Rejected'
      status = 'Cancelled'
      processedDay = null
      rejectionReason = r.pick(['Outside the return window', 'Item was used / opened', 'No evidence of the reported issue'])
    } else if (processedDay > end) {
      status = 'Processing'
      processedDay = null
    }
    return {
      id: `RF-${String(30000 + refundSeq)}`, orderId: order.id, paymentId: pay.id, customer: order.customer, method: pay.method, amount, net, tax, type, kind, reason,
      cogs: 0, requestDay, approval, status, processedDay, approvedBy: approval === 'Pending' ? null : r.pick(FIN_USERS.filter((u) => u.role !== 'Finance Officer')).name, rejectionReason,
    }
  }

  for (const day of eachDay(start, end)) {
    const r = rng(`day-${day}`)
    const t = diffDays(start, day) / span
    const date = toDate(day)
    const dow = date.getDay()
    const dom = date.getDate()
    const month = date.getMonth()
    let mult = dow === 0 || dow === 6 ? 1.22 : 1
    if (month === 3 && dom <= 14) mult *= 1.45 // Sinhala & Tamil New Year
    if (month === 11) mult *= 1.25
    if (dom >= 25 || dom <= 3) mult *= 1.08 // salary days
    const isToday = day === end
    let count = Math.round((30 + 20 * t) * mult * r.range(0.86, 1.14))
    if (isToday) count = Math.round(count * Math.min(1, Math.max(0.05, (nowHour - 6) / 16)))
    for (let i = 0; i < count; i++) {
      const hour = r.weighted([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21], (h) => (h >= 17 && h <= 20 ? 2.2 : h >= 10 && h <= 13 ? 1.6 : 1))
      if (isToday && hour >= nowHour) continue
      build(day, hour, r, false)
    }
    // Corporate (credit) orders: each customer roughly weekly, on weekdays.
    if (dow !== 0) for (const _ of b2b) if (r.chance(0.13) && !(isToday && nowHour < 10)) build(day, r.int(8, 11), r, true)
  }

  // ---- chargebacks on older captured card payments
  const cbr = rng('chargebacks')
  const captured = payments.filter((p) => p.method === 'Online Card' && p.capture === 'Captured' && p.status === 'Paid' && diffDays(p.day, end) > 20)
  for (let i = 0; i < 24 && captured.length; i++) {
    const p = captured[cbr.int(0, captured.length - 1)]!
    const [code, reason] = cbr.pick(CB_REASONS)
    const opened = addDays(p.day, cbr.int(12, 40))
    if (opened > end) continue
    const age = diffDays(opened, end)
    chargebacks.push({
      id: `CB-${String(5001 + i)}`, paymentId: p.id, orderId: p.orderId, customer: p.customer, card: `${p.card!.brand} •••• ${p.card!.last4}`, amount: p.gross,
      reasonCode: code!, reason: reason!, opened, deadline: addDays(opened, 21),
      status: age < 10 ? (cbr.chance(0.5) ? 'Under Review' : 'Evidence Submitted') : cbr.chance(0.62) ? 'Won' : 'Lost',
    })
  }
  chargebacks.sort((a, b) => b.opened.localeCompare(a.opened))

  // ---- COD handovers: each agent hands over the previous day's collections.
  const handovers: CodHandover[] = []
  const hr = rng('handovers')
  const groups = new Map<string, Payment[]>()
  for (const p of payments) {
    if (p.method !== 'Cash on Delivery' || p.codStatus !== 'Collected' || !p.collectedDay || !p.agentId) continue
    const k = `${p.collectedDay}|${p.agentId}`
    const g = groups.get(k)
    if (g) g.push(p)
    else groups.set(k, [p])
  }
  let hseq = 0
  for (const [k, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [cday, agentId] = k.split('|') as [string, string]
    const day = addDays(cday, 1)
    const expected = r2(list.reduce((s, p) => s + p.collected, 0))
    const pending = day > end
    const short = !pending && hr.chance(0.025) ? r2(hr.int(1, 12) * 100) : 0
    hseq++
    const id = `HO-${String(20000 + hseq)}`
    const agent = AGENTS.find((a) => a.id === agentId)!
    for (const p of list) p.handoverId = pending ? null : id
    if (short) list[0]!.codStatus = 'Short collected'
    handovers.push({
      id, day, agentId, branch: agent.branch, orders: list.length, expected, handed: pending ? 0 : r2(expected - short), variance: pending ? 0 : -short,
      receivedBy: pending ? '—' : `${agent.branch} cashier`, status: pending ? 'Pending' : short ? 'Variance' : 'Settled',
    })
  }

  orders.sort((a, b) => b.ts - a.ts)
  payments.sort((a, b) => b.ts - a.ts)
  refunds.sort((a, b) => b.requestDay.localeCompare(a.requestDay))
  return { orders, payments, refunds, chargebacks, handovers }
}

/** Books an approved refund against its order (a sales return or allowance) and payment. */
export function applyRefundToOrder(order: SaleOrder, pay: Payment, rf: Refund) {
  if (rf.net > 0) {
    order.returnNet = r2(order.returnNet + rf.net)
    order.returnTax = r2(order.returnTax + rf.tax)
    order.returnCogs = r2(order.returnCogs + rf.cogs)
    order.status = 'Partially Returned'
  }
  pay.refunded = r2(pay.refunded + rf.amount)
  pay.net = r2(pay.gross - pay.fee - pay.refunded)
  pay.status = pay.refunded >= pay.gross - 0.01 ? 'Refunded' : 'Partially Refunded'
  order.paymentStatus = pay.status
}
