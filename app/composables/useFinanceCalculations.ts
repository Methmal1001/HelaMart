import type { FinNotification, Payment, Refund, SaleOrder } from '~/types/finance'
import { balanceAt, balanceSeries, buckets, CASH_ACCOUNTS, inRange, pnlFrom, totalsIn, type TimeBucket } from '~/lib/finance/calc'
import { addDays, diffDays, toDate, type DayRange } from '~/lib/finance/dates'
import { changePct, money, r2 } from '~/lib/finance/format'
import { returnDay } from '~/data/finance/ledger'
import { isBookedRefund } from '~/data/finance/banking'
import { CATEGORIES } from '~/data/finance/master'

export interface Kpi {
  id: string
  label: string
  value: number
  prev: number
  change: number | null
  /** Whether an increase is good, bad or neither (colours the change). */
  better: 'up' | 'down' | 'neutral'
  format: 'money' | 'percent'
  icon: string
  hint: string
  spark: number[]
}

/** Derived figures for any date range, recomputed when the data changes. */
export function useFinanceCalculations() {
  const fin = useFinance()

  const ordersByDay = computed(() => {
    void fin.version.value
    const m = new Map<string, SaleOrder[]>()
    for (const o of fin.ds.value.orders) (m.get(o.day) ?? (m.set(o.day, []), m.get(o.day)!)).push(o)
    return m
  })
  const paymentsByDay = computed(() => {
    void fin.version.value
    const m = new Map<string, Payment[]>()
    for (const p of fin.ds.value.payments) (m.get(p.day) ?? (m.set(p.day, []), m.get(p.day)!)).push(p)
    return m
  })
  function eachIn<T>(map: Map<string, T[]>, r: DayRange, fn: (t: T) => void) {
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) for (const t of map.get(d) ?? []) fn(t)
  }
  const ordersIn = (r: DayRange) => {
    const out: SaleOrder[] = []
    eachIn(ordersByDay.value, r, (o) => out.push(o))
    return out
  }
  const paymentsIn = (r: DayRange) => {
    const out: Payment[] = []
    eachIn(paymentsByDay.value, r, (p) => out.push(p))
    return out
  }
  const pnl = (r: DayRange) => pnlFrom(totalsIn(fin.daily.value, r))
  const balance = (codes: string[], asAt: string) => balanceAt(fin.daily.value, codes, asAt)
  const refundsPaid = (r: DayRange) => r2(fin.ds.value.refunds.filter((x) => x.status === 'Completed' && x.processedDay && inRange(x.processedDay, r)).reduce((s, x) => s + x.amount, 0))
  const cardSuccess = (r: DayRange) => {
    let n = 0
    let failed = 0
    eachIn(paymentsByDay.value, r, (p) => {
      if (p.method !== 'Online Card' && p.method !== 'Card at Shop') return
      n++
      if (p.status === 'Failed') failed++
    })
    return { n, failed, rate: n ? ((n - failed) / n) * 100 : 100 }
  }

  /** Spark buckets: the range itself (or the last 14 days for a single day). */
  const sparkBuckets = (r: DayRange): TimeBucket[] => (r.from === r.to ? buckets({ from: addDays(r.to, -13), to: r.to }, 'day') : buckets(r))

  /** Sales figures of recognised orders, plus order value and counts of everything placed. */
  function salesSummary(r: DayRange) {
    const p = pnl(r)
    let placed = 0
    let orderValue = 0
    let recognized = 0
    let tax = 0
    let pending = 0
    let cancelled = 0
    eachIn(ordersByDay.value, r, (o) => {
      placed++
      if (o.status !== 'Cancelled' && o.status !== 'Payment Failed' && o.status !== 'Returned to Store') orderValue += o.total
      if (o.recognized) {
        recognized++
        tax += o.tax
      }
      if (o.status === 'Pending') pending++
      if (o.status === 'Cancelled' || o.status === 'Payment Failed' || o.status === 'Returned to Store') cancelled++
    })
    const returnTax = fin.ds.value.refunds.filter((x) => isBookedRefund(x) && inRange(returnDay(x), r)).reduce((s, x) => s + x.tax, 0)
    return { ...p, placed, orderValue: r2(orderValue), recognized, pending, cancelled, tax: r2(tax - returnTax), aov: recognized ? r2((p.grossSales - p.discounts) / recognized) : 0 }
  }

  function kpis(r: DayRange, prev: DayRange): Kpi[] {
    const cur = pnl(r)
    const old = pnl(prev)
    const sb = sparkBuckets(r)
    const pnlSeries = sb.map((b) => pnl(b))
    const ends = sb.map((b) => b.to)
    const balSeries = (codes: string[], sign = 1) => balanceSeries(fin.daily.value, codes, ends).map((v) => v * sign)
    const ar = balance(['1110'], r.to)
    const ap = -balance(['2010'], r.to)
    const cash = balance(CASH_ACCOUNTS, r.to)
    const cs = cardSuccess(r)
    const csPrev = cardSuccess(prev)
    const k = (id: string, label: string, value: number, prevV: number, better: Kpi['better'], icon: string, hint: string, spark: number[], format: Kpi['format'] = 'money'): Kpi => ({ id, label, value, prev: prevV, change: changePct(value, prevV), better, icon, hint, spark, format })
    return [
      k('revenue', 'Total Revenue', cur.totalRevenue, old.totalRevenue, 'up', 'trending-up', 'Net sales + delivery income + other income', pnlSeries.map((p) => p.totalRevenue)),
      k('netSales', 'Net Sales', cur.netSales, old.netSales, 'up', 'shopping-bag', 'Gross sales − discounts − returns', pnlSeries.map((p) => p.netSales)),
      k('grossProfit', 'Gross Profit', cur.grossProfit, old.grossProfit, 'up', 'pie', `Margin ${cur.netSales ? ((cur.grossProfit / cur.netSales) * 100).toFixed(1) : '0.0'}% of net sales`, pnlSeries.map((p) => p.grossProfit)),
      k('netProfit', 'Net Profit', cur.netProfit, old.netProfit, 'up', 'landmark', `Margin ${cur.totalRevenue ? ((cur.netProfit / cur.totalRevenue) * 100).toFixed(1) : '0.0'}% of revenue`, pnlSeries.map((p) => p.netProfit)),
      k('expenses', 'Total Expenses', cur.totalExpenses, old.totalExpenses, 'down', 'receipt', `COGS ${money(cur.cogs)} + operating ${money(cur.opex)}`, pnlSeries.map((p) => p.totalExpenses)),
      k('ar', 'Outstanding Receivables', ar, balance(['1110'], prev.to), 'down', 'hand-coins', 'Corporate invoices not yet received', balSeries(['1110'])),
      k('ap', 'Outstanding Payables', ap, -balance(['2010'], prev.to), 'neutral', 'file-text', 'Supplier invoices not yet paid (net of credit notes)', balSeries(['2010'], -1)),
      k('cash', 'Cash Balance', cash, balance(CASH_ACCOUNTS, prev.to), 'up', 'wallet', 'Bank accounts, store registers and petty cash', balSeries(CASH_ACCOUNTS)),
      k('refunds', 'Total Refunds', refundsPaid(r), refundsPaid(prev), 'down', 'undo', 'Refunds paid out to customers in the period', sb.map((b) => refundsPaid(b))),
      k('success', 'Payment Success Rate', r2(cs.rate), r2(csPrev.rate), 'up', 'check-circle', `${cs.n - cs.failed} of ${cs.n} card payments succeeded`, sb.map((b) => cardSuccess(b).rate), 'percent'),
    ]
  }

  function byMethod(r: DayRange) {
    const m = new Map<string, number>()
    eachIn(ordersByDay.value, r, (o) => o.recognized && m.set(o.method, (m.get(o.method) ?? 0) + o.gross - o.discount))
    return [...m.entries()].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value)
  }
  function byOrderType(r: DayRange) {
    const m = new Map<string, number>()
    eachIn(ordersByDay.value, r, (o) => o.recognized && m.set(o.orderType, (m.get(o.orderType) ?? 0) + o.gross - o.discount + o.deliveryFee))
    return [...m.entries()].map(([label, value]) => ({ label, value: r2(value) }))
  }
  function byCategory(r: DayRange) {
    const rev = CATEGORIES.map(() => 0)
    const cost = CATEGORIES.map(() => 0)
    eachIn(ordersByDay.value, r, (o) => {
      if (!o.recognized) return
      const keep = o.gross ? 1 - o.discount / o.gross : 1
      for (const l of o.lines) {
        rev[l.cat]! += l.amount * keep
        cost[l.cat]! += l.cost
      }
    })
    return CATEGORIES.map((c) => ({ label: c.name, value: r2(rev[c.id]!), cost: r2(cost[c.id]!), margin: rev[c.id] ? ((rev[c.id]! - cost[c.id]!) / rev[c.id]!) * 100 : 0 })).sort((a, b) => b.value - a.value)
  }
  function cod(r: DayRange) {
    let expected = 0
    let collected = 0
    let pending = 0
    let failed = 0
    let n = 0
    eachIn(paymentsByDay.value, r, (p) => {
      if (p.method !== 'Cash on Delivery' || p.status === 'Cancelled') return
      n++
      expected += p.gross
      if (p.codStatus === 'Collected' || p.codStatus === 'Short collected') collected += p.collected
      else if (p.codStatus === 'Pending') pending += p.gross
      else if (p.codStatus === 'Failed') failed += p.gross
    })
    const handovers = fin.ds.value.handovers.filter((h) => inRange(h.day, r))
    const handed = handovers.reduce((s, h) => s + h.handed, 0)
    const variance = handovers.reduce((s, h) => s + h.variance, 0)
    return { n, expected: r2(expected), collected: r2(collected), pending: r2(pending), failed: r2(failed), outstanding: r2(expected - collected - failed), rate: expected ? (collected / expected) * 100 : 0, handed: r2(handed), variance: r2(variance) }
  }
  /** Cash in / out per bucket from bank and petty-cash movements (transfers between own accounts excluded). */
  function cashFlow(r: DayRange) {
    const bs = r.from === r.to ? buckets({ from: addDays(r.to, -13), to: r.to }, 'day') : buckets(r)
    const inflow = bs.map(() => 0)
    const outflow = bs.map(() => 0)
    for (const t of fin.ds.value.bankTxns) {
      if (t.type === 'Transfer In' || t.type === 'Transfer Out' || t.day < bs[0]!.from || t.day > bs[bs.length - 1]!.to) continue
      const i = bs.findIndex((b) => t.day >= b.from && t.day <= b.to)
      if (i < 0) continue
      inflow[i]! += t.inflow
      outflow[i]! += t.outflow
    }
    return { labels: bs.map((b) => b.label), inflow: inflow.map(r2), outflow: outflow.map(r2), net: inflow.map((v, i) => r2(v - outflow[i]!)) }
  }

  const alerts = computed<FinNotification[]>(() => {
    const d = fin.ds.value
    const end = d.end
    const ts = toDate(end).getTime() + 8 * 3600000
    const out: FinNotification[] = []
    const overdue = d.invoices.filter((i) => i.status === 'Overdue' || (i.status === 'Partially Paid' && i.due < end))
    if (overdue.length) out.push({ id: 'ap-overdue', ts, title: `${overdue.length} supplier invoices overdue`, body: `${money(overdue.reduce((s, i) => s + i.amount - i.credited - i.paid, 0))} past due date`, tone: 'bad', link: '/finance/payables', read: false })
    const pendingRefunds = d.refunds.filter((x) => x.approval === 'Pending')
    if (pendingRefunds.length) out.push({ id: 'refunds', ts: ts + 1000, title: `${pendingRefunds.length} refunds awaiting approval`, body: `${money(pendingRefunds.reduce((s, x) => s + x.amount, 0))} requested by customers`, tone: 'warn', link: '/finance/refunds', read: false })
    const unrec = d.bankTxns.filter((t) => !t.reconciled && t.accountId.startsWith('BA'))
    if (unrec.length) out.push({ id: 'unreconciled', ts: ts + 2000, title: `${unrec.length} bank transactions unreconciled`, body: 'Last two weeks of the cash book are not yet matched to statements', tone: 'warn', link: '/finance/reconciliation', read: false })
    const cb = d.chargebacks.filter((c) => (c.status === 'Under Review' || c.status === 'Evidence Submitted') && diffDays(end, c.deadline) <= 10)
    if (cb.length) out.push({ id: 'chargebacks', ts: ts + 3000, title: `${cb.length} chargebacks need a response`, body: `Response deadline within 10 days`, tone: 'bad', link: '/finance/refunds?tab=chargebacks', read: false })
    const variance = d.handovers.filter((h) => h.status === 'Variance' && diffDays(h.day, end) <= 14)
    if (variance.length) out.push({ id: 'cod-variance', ts: ts + 4000, title: `${variance.length} COD handovers short`, body: `${money(-variance.reduce((s, h) => s + h.variance, 0))} short in the last two weeks`, tone: 'warn', link: '/finance/payments/cod', read: false })
    const failedToday = d.payments.filter((p) => p.day >= addDays(end, -1) && p.status === 'Failed').length
    if (failedToday) out.push({ id: 'failed-payments', ts: ts + 5000, title: `${failedToday} failed payments since yesterday`, body: 'Review declines and gateway errors', tone: 'info', link: '/finance/payments/card', read: false })
    const pending = d.approvals.filter((a) => a.status === 'Pending' && fin.canApprove(a))
    if (pending.length) out.push({ id: 'approvals', ts: ts + 6000, title: `${pending.length} items need your approval`, body: `As ${fin.role.value}`, tone: 'info', link: '/finance/approvals', read: false })
    const ba03 = d.bankTxns.find((t) => t.accountId === 'BA-03')
    const dueSoon = d.invoices.filter((i) => i.status !== 'Paid' && i.due >= end && diffDays(end, i.due) <= 7).reduce((s, i) => s + i.amount - i.credited - i.paid, 0)
    if (ba03 && dueSoon > ba03.balance) out.push({ id: 'low-balance', ts: ts + 7000, title: 'Supplier account may run short', body: `${money(dueSoon)} due in 7 days vs ${money(ba03.balance)} available`, tone: 'bad', link: '/finance/bank-cash', read: false })
    if (Number(end.slice(8)) >= 10 && Number(end.slice(8)) <= 20) out.push({ id: 'vat-due', ts: ts + 8000, title: 'VAT return due on the 20th', body: 'Review the VAT summary before filing', tone: 'info', link: '/finance/tax', read: false })
    return out.map((n) => ({ ...n, read: fin.readAlerts.value.includes(n.id) })).sort((a, b) => b.ts - a.ts)
  })

  const refundsIn = (r: DayRange): Refund[] => fin.ds.value.refunds.filter((x) => inRange(x.requestDay, r))
  return { ordersIn, paymentsIn, refundsIn, pnl, balance, salesSummary, kpis, byMethod, byOrderType, byCategory, cod, cashFlow, cardSuccess, alerts, sparkBuckets }
}
