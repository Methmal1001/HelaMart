import type { FinanceDataset } from '~/data/finance'
import type { SaleOrder } from '~/types/finance'
import { accountName, agentName, BANK_ACCOUNTS, branchName, BRANCHES, CATEGORIES, EXPENSE_CATEGORIES, POSTING_ACCOUNTS, PRODUCTS, SUPPLIERS, supplierById } from '~/data/finance/master'
import { invoiceOutstanding } from '~/data/finance/purchasing'
import { isBookedRefund } from '~/data/finance/banking'
import { returnDay } from '~/data/finance/ledger'
import { AGING, aging, balanceAt, balanceSheet, buckets, CASH_ACCOUNTS, cashFlowStatement, countsInLedger, inRange, pnlFrom, totalsIn, trialBalance, type LedgerIndex } from './calc'
import { addDays, addMonths, diffDays, eachMonth, fyStart, monthEnd, type Bucket, type DayRange } from './dates'
import { fdate, fmonth, money, pct, r2 } from './format'

/** Financial reports: each returns KPIs, an optional chart and a table, from the same data as the portal. */
export type ReportFilter = 'branch' | 'method' | 'orderType' | 'category' | 'supplier' | 'account' | 'bank'
export interface ReportColumn { key: string; label: string; format?: 'money' | 'number' | 'percent' | 'date' | 'text' }
export interface ReportResult {
  kpis: { label: string; value: string; note?: string }[]
  chart?: { kind: 'bar' | 'line' | 'donut'; labels: string[]; series: { name: string; data: number[]; type?: 'bar' | 'line' | 'area' }[]; stacked?: boolean; format?: 'money' | 'number' | 'percent' }
  columns: ReportColumn[]
  rows: Record<string, unknown>[]
  totals?: Record<string, unknown>
  note?: string
}
export interface ReportParams { branch?: string; method?: string; orderType?: string; category?: string; supplier?: string; account?: string; bank?: string }
export interface ReportCtx { ds: FinanceDataset; daily: LedgerIndex; ledger: LedgerIndex; range: DayRange; params: ReportParams }
export interface ReportDef { id: string; category: string; name: string; description: string; filters: ReportFilter[]; run: (c: ReportCtx) => ReportResult }

export const REPORT_CATEGORIES = ['Sales Reports', 'Payment Reports', 'Accounting Reports', 'Expense Reports', 'Cash & Bank Reports', 'Supplier Reports', 'Tax Reports', 'Management Reports'] as const

// ------------------------------------------------------------------ helpers
const sumKeys = (rows: Record<string, unknown>[], keys: string[], label = 'Total', labelKey = 'label') => Object.fromEntries([[labelKey, label], ...keys.map((k) => [k, r2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0))])])
function ordersFor(c: ReportCtx, onlyRecognized = true) {
  const p = c.params
  return c.ds.orders.filter((o) => inRange(o.day, c.range) && (!onlyRecognized || o.recognized) && (!p.branch || o.branch === p.branch) && (!p.method || o.method === p.method) && (!p.orderType || o.orderType === p.orderType))
}
const keepOf = (o: SaleOrder) => (o.gross ? 1 - o.discount / o.gross : 1)
const returnsIn = (c: ReportCtx) => c.ds.refunds.filter((x) => isBookedRefund(x) && inRange(returnDay(x), c.range))

function salesByBucket(c: ReportCtx, bucket: Bucket): ReportResult {
  const bs = buckets(c.range, bucket === 'hour' ? 'day' : bucket)
  const orders = ordersFor(c)
  const rets = returnsIn(c)
  const rows = bs.map((b) => {
    const list = orders.filter((o) => o.day >= b.from && o.day <= b.to)
    const rr = rets.filter((x) => returnDay(x) >= b.from && returnDay(x) <= b.to)
    const gross = list.reduce((s, o) => s + o.gross, 0)
    const discount = list.reduce((s, o) => s + o.discount, 0)
    const returns = rr.reduce((s, x) => s + x.net, 0)
    const cogs = list.reduce((s, o) => s + o.cogs, 0) - rr.reduce((s, x) => s + x.cogs, 0)
    const net = gross - discount - returns
    return { label: b.label, orders: list.length, gross: r2(gross), discount: r2(discount), returns: r2(returns), net: r2(net), delivery: r2(list.reduce((s, o) => s + o.deliveryFee, 0)), tax: r2(list.reduce((s, o) => s + o.tax, 0) - rr.reduce((s, x) => s + x.tax, 0)), cogs: r2(cogs), gp: r2(net - cogs), margin: net ? ((net - cogs) / net) * 100 : 0 }
  })
  const t = sumKeys(rows, ['orders', 'gross', 'discount', 'returns', 'net', 'delivery', 'tax', 'cogs', 'gp'])
  return {
    kpis: [
      { label: 'Net sales', value: money(Number(t.net)) }, { label: 'Fulfilled orders', value: Number(t.orders).toLocaleString() },
      { label: 'Gross profit', value: money(Number(t.gp)), note: pct(Number(t.net) ? (Number(t.gp) / Number(t.net)) * 100 : 0) }, { label: 'Average order', value: money(Number(t.orders) ? (Number(t.gross) - Number(t.discount)) / Number(t.orders) : 0) },
    ],
    chart: { kind: 'bar', labels: rows.map((r) => r.label), series: [{ name: 'Net sales', data: rows.map((r) => r.net) }, { name: 'Gross profit', data: rows.map((r) => r.gp) }] },
    columns: [{ key: 'label', label: 'Period' }, { key: 'orders', label: 'Orders', format: 'number' }, { key: 'gross', label: 'Gross sales', format: 'money' }, { key: 'discount', label: 'Discounts', format: 'money' }, { key: 'returns', label: 'Returns', format: 'money' }, { key: 'net', label: 'Net sales', format: 'money' }, { key: 'delivery', label: 'Delivery fees', format: 'money' }, { key: 'tax', label: 'VAT', format: 'money' }, { key: 'cogs', label: 'COGS', format: 'money' }, { key: 'gp', label: 'Gross profit', format: 'money' }, { key: 'margin', label: 'Margin', format: 'percent' }],
    rows, totals: { ...t, margin: Number(t.net) ? (Number(t.gp) / Number(t.net)) * 100 : 0 },
  }
}

function salesGrouped(c: ReportCtx, label: string, keyOf: (o: SaleOrder, l?: SaleOrder['lines'][number]) => string, lineLevel: boolean, chart: 'bar' | 'donut' = 'bar'): ReportResult {
  const m = new Map<string, { label: string; orders: number; units: number; gross: number; discount: number; net: number; cogs: number }>()
  for (const o of ordersFor(c)) {
    const keep = keepOf(o)
    const parts = lineLevel ? o.lines.filter((l) => !c.params.category || String(l.cat) === c.params.category).map((l) => ({ k: keyOf(o, l), gross: l.amount, disc: l.amount * (1 - keep), cogs: l.cost, units: l.qty })) : [{ k: keyOf(o), gross: o.gross, disc: o.discount, cogs: o.cogs, units: o.lines.reduce((s, l) => s + l.qty, 0) }]
    for (const p of parts) {
      const e = m.get(p.k) ?? { label: p.k, orders: 0, units: 0, gross: 0, discount: 0, net: 0, cogs: 0 }
      e.orders++
      e.units += p.units
      e.gross += p.gross
      e.discount += p.disc
      e.net += p.gross - p.disc
      e.cogs += p.cogs
      m.set(p.k, e)
    }
  }
  const rows = [...m.values()].map((e) => ({ ...e, gross: r2(e.gross), discount: r2(e.discount), net: r2(e.net), cogs: r2(e.cogs), gp: r2(e.net - e.cogs), margin: e.net ? ((e.net - e.cogs) / e.net) * 100 : 0 })).sort((a, b) => b.net - a.net)
  const total = rows.reduce((s, r) => s + r.net, 0)
  const withShare = rows.map((r) => ({ ...r, share: total ? (r.net / total) * 100 : 0 }))
  const t = sumKeys(withShare, ['orders', 'units', 'gross', 'discount', 'net', 'cogs', 'gp'])
  return {
    kpis: [{ label: 'Net sales', value: money(total) }, { label: `${label}s`, value: String(rows.length) }, { label: 'Top', value: rows[0]?.label ?? '—', note: rows[0] ? money(rows[0].net) : '' }, { label: 'Gross profit', value: money(Number(t.gp)) }],
    chart: chart === 'donut' ? { kind: 'donut', labels: rows.map((r) => r.label), series: [{ name: 'Net sales', data: rows.map((r) => r.net) }] } : { kind: 'bar', labels: rows.slice(0, 12).map((r) => r.label.length > 14 ? `${r.label.slice(0, 13)}…` : r.label), series: [{ name: 'Net sales', data: rows.slice(0, 12).map((r) => r.net) }] },
    columns: [{ key: 'label', label }, { key: 'orders', label: lineLevel ? 'Lines' : 'Orders', format: 'number' }, { key: 'units', label: 'Units', format: 'number' }, { key: 'gross', label: 'Gross sales', format: 'money' }, { key: 'discount', label: 'Discounts', format: 'money' }, { key: 'net', label: 'Net sales', format: 'money' }, { key: 'share', label: 'Share', format: 'percent' }, { key: 'cogs', label: 'COGS', format: 'money' }, { key: 'gp', label: 'Gross profit', format: 'money' }, { key: 'margin', label: 'Margin', format: 'percent' }],
    rows: withShare, totals: { ...t, share: 100, margin: Number(t.net) ? (Number(t.gp) / Number(t.net)) * 100 : 0 },
  }
}

function pnlReport(c: ReportCtx, focus: 'gross' | 'net' | 'full'): ReportResult {
  const ms = buckets(c.range, diffDays(c.range.from, c.range.to) > 60 ? 'month' : 'day')
  const rows = ms.map((b) => {
    const p = pnlFrom(totalsIn(c.daily, b))
    return { label: b.label, netSales: p.netSales, cogs: p.cogs, gp: p.grossProfit, gm: p.netSales ? (p.grossProfit / p.netSales) * 100 : 0, revenue: p.totalRevenue, opex: p.opex, np: p.netProfit, nm: p.totalRevenue ? (p.netProfit / p.totalRevenue) * 100 : 0 }
  })
  const p = pnlFrom(totalsIn(c.daily, c.range))
  const cols: ReportColumn[] = focus === 'gross' ? [{ key: 'label', label: 'Period' }, { key: 'netSales', label: 'Net sales', format: 'money' }, { key: 'cogs', label: 'COGS', format: 'money' }, { key: 'gp', label: 'Gross profit', format: 'money' }, { key: 'gm', label: 'Gross margin', format: 'percent' }] : [{ key: 'label', label: 'Period' }, { key: 'revenue', label: 'Total revenue', format: 'money' }, { key: 'cogs', label: 'COGS', format: 'money' }, { key: 'opex', label: 'Operating expenses', format: 'money' }, { key: 'np', label: 'Net profit', format: 'money' }, { key: 'nm', label: 'Net margin', format: 'percent' }]
  return {
    kpis: [{ label: 'Total revenue', value: money(p.totalRevenue) }, { label: 'Gross profit', value: money(p.grossProfit), note: pct(p.netSales ? (p.grossProfit / p.netSales) * 100 : 0) }, { label: 'Operating expenses', value: money(p.opex) }, { label: 'Net profit', value: money(p.netProfit), note: pct(p.totalRevenue ? (p.netProfit / p.totalRevenue) * 100 : 0) }],
    chart: { kind: 'bar', labels: rows.map((r) => r.label), series: focus === 'gross' ? [{ name: 'Net sales', data: rows.map((r) => r.netSales) }, { name: 'Gross profit', data: rows.map((r) => r.gp) }] : [{ name: 'Total revenue', data: rows.map((r) => r.revenue) }, { name: 'Net profit', data: rows.map((r) => r.np) }] },
    columns: cols, rows, totals: { ...sumKeys(rows, ['netSales', 'cogs', 'gp', 'revenue', 'opex', 'np']), gm: p.netSales ? (p.grossProfit / p.netSales) * 100 : 0, nm: p.totalRevenue ? (p.netProfit / p.totalRevenue) * 100 : 0 },
  }
}

function statementRows(c: ReportCtx, kind: 'pl' | 'bs' | 'cf'): ReportResult {
  if (kind === 'pl') {
    const p = pnlFrom(totalsIn(c.ledger, c.range))
    const rows = [['Gross sales', p.grossSales], ['Less: discounts', -p.discounts], ['Less: sales returns', -p.returns], ['Net sales', p.netSales], ['Cost of goods sold', -p.cogs], ['Gross profit', p.grossProfit], ['Delivery income', p.delivery], ['Interest & other income', p.otherIncome], ...p.opexByAccount.filter((a) => a.amount).map((a) => [a.name, -a.amount]), ['Net profit', p.netProfit]].map(([line, amount]) => ({ line, amount }))
    return { kpis: [{ label: 'Net sales', value: money(p.netSales) }, { label: 'Gross profit', value: money(p.grossProfit) }, { label: 'Total expenses', value: money(p.totalExpenses) }, { label: 'Net profit', value: money(p.netProfit) }], columns: [{ key: 'line', label: 'Line item' }, { key: 'amount', label: 'LKR', format: 'money' }], rows }
  }
  if (kind === 'bs') {
    const b = balanceSheet(c.ledger, c.range.to)
    const rows = [...b.currentAssets.map((x) => ({ section: 'Current assets', ...x })), ...b.nonCurrentAssets.map((x) => ({ section: 'Non-current assets', ...x })), { section: 'Total', name: 'TOTAL ASSETS', amount: b.totalAssets }, ...b.currentLiabilities.map((x) => ({ section: 'Current liabilities', ...x })), ...b.nonCurrentLiabilities.map((x) => ({ section: 'Non-current liabilities', ...x })), ...b.equity.map((x) => ({ section: 'Equity', ...x })), { section: 'Total', name: 'TOTAL LIABILITIES & EQUITY', amount: r2(b.totalLiabilities + b.totalEquity) }]
    return { kpis: [{ label: 'Total assets', value: money(b.totalAssets) }, { label: 'Total liabilities', value: money(b.totalLiabilities) }, { label: 'Total equity', value: money(b.totalEquity) }, { label: 'Current ratio', value: (b.sum(b.currentAssets) / (b.sum(b.currentLiabilities) || 1)).toFixed(2) }], columns: [{ key: 'section', label: 'Section' }, { key: 'name', label: 'Account' }, { key: 'amount', label: 'LKR', format: 'money' }], rows, note: `As at ${fdate(c.range.to)}` }
  }
  const f = cashFlowStatement(c.ledger, c.range)
  const rows = [{ section: 'Operating', line: 'Net profit', amount: f.profit }, ...f.operating.map((x) => ({ section: 'Operating', line: x.label, amount: x.amount })), { section: 'Operating', line: 'Net cash from operating activities', amount: f.netOperating }, ...f.investing.map((x) => ({ section: 'Investing', line: x.label, amount: x.amount })), { section: 'Investing', line: 'Net cash from investing activities', amount: f.netInvesting }, ...f.financing.map((x) => ({ section: 'Financing', line: x.label, amount: x.amount })), { section: 'Financing', line: 'Net cash from financing activities', amount: f.netFinancing }, { section: 'Cash', line: 'Opening cash', amount: f.opening }, { section: 'Cash', line: 'Net change', amount: f.netChange }, { section: 'Cash', line: 'Closing cash', amount: f.closing }]
  return { kpis: [{ label: 'Operating cash flow', value: money(f.netOperating) }, { label: 'Investing', value: money(f.netInvesting) }, { label: 'Financing', value: money(f.netFinancing) }, { label: 'Closing cash', value: money(f.closing) }], chart: { kind: 'bar', labels: ['Operating', 'Investing', 'Financing', 'Net change'], series: [{ name: 'Cash flow', data: [f.netOperating, f.netInvesting, f.netFinancing, f.netChange] }] }, columns: [{ key: 'section', label: 'Section' }, { key: 'line', label: 'Line' }, { key: 'amount', label: 'LKR', format: 'money' }], rows }
}

function vatMonthly(c: ReportCtx) {
  return eachMonth(c.range.from, c.range.to).map((mk) => {
    const r = { from: `${mk}-01` < c.range.from ? c.range.from : `${mk}-01`, to: monthEnd(`${mk}-01`) > c.range.to ? c.range.to : monthEnd(`${mk}-01`) }
    const out = c.ds.orders.filter((o) => o.recognized && inRange(o.day, r)).reduce((s, o) => s + o.tax, 0) - c.ds.refunds.filter((x) => isBookedRefund(x) && inRange(returnDay(x), r)).reduce((s, x) => s + x.tax, 0)
    const inp = c.ds.invoices.filter((i) => inRange(i.day, r)).reduce((s, i) => s + i.vat, 0) - c.ds.creditNotes.filter((x) => inRange(x.day, r)).reduce((s, x) => s + x.vat, 0) + c.ds.expenses.filter((e) => !e.system && (e.status === 'Paid' || e.status === 'Approved') && inRange(e.day, r)).reduce((s, e) => s + e.tax, 0)
    const paid = c.ds.bankTxns.find((t) => t.type === 'Tax Payment' && t.reference === `VAT-${mk}`)
    return { label: fmonth(mk), output: r2(out), input: r2(inp), net: r2(out - inp), paid: paid?.outflow ?? 0 }
  })
}

// ------------------------------------------------------------------ registry
const S = 'Sales Reports'
const P = 'Payment Reports'
const A = 'Accounting Reports'
const E = 'Expense Reports'
const B = 'Cash & Bank Reports'
const SU = 'Supplier Reports'
const T = 'Tax Reports'
const M = 'Management Reports'

export const REPORTS: ReportDef[] = [
  { id: 'daily-sales', category: S, name: 'Daily Sales Report', description: 'Fulfilled orders, gross and net sales, returns, VAT and gross profit for each day.', filters: ['branch', 'method', 'orderType'], run: (c) => salesByBucket(c, 'day') },
  { id: 'weekly-sales', category: S, name: 'Weekly Sales Report', description: 'Sales performance by week.', filters: ['branch', 'method', 'orderType'], run: (c) => salesByBucket(c, 'week') },
  { id: 'monthly-sales', category: S, name: 'Monthly Sales Report', description: 'Sales performance by month.', filters: ['branch', 'method', 'orderType'], run: (c) => salesByBucket(c, 'month') },
  { id: 'annual-sales', category: S, name: 'Annual Sales Report', description: 'Year totals with monthly breakdown.', filters: ['branch', 'method', 'orderType'], run: (c) => salesByBucket({ ...c, range: { from: `${c.range.to.slice(0, 4)}-01-01`, to: c.range.to } }, 'month') },
  { id: 'sales-product', category: S, name: 'Sales by Product', description: 'Units, net sales and margin per product.', filters: ['branch', 'category'], run: (c) => salesGrouped(c, 'Product', (_o, l) => PRODUCTS[l!.product]!.name, true) },
  { id: 'sales-category', category: S, name: 'Sales by Category', description: 'Net sales, share and margin per product category.', filters: ['branch', 'method'], run: (c) => salesGrouped(c, 'Category', (_o, l) => CATEGORIES[l!.cat]!.name, true) },
  { id: 'sales-branch', category: S, name: 'Sales by Branch', description: 'Sales and gross profit per branch.', filters: ['method', 'orderType'], run: (c) => salesGrouped(c, 'Branch', (o) => branchName(o.branch), false, 'donut') },
  { id: 'sales-method', category: S, name: 'Sales by Payment Method', description: 'Net sales by how customers paid.', filters: ['branch', 'orderType'], run: (c) => salesGrouped(c, 'Payment method', (o) => o.method, false, 'donut') },
  { id: 'sales-delivery', category: S, name: 'Sales by Delivery Method', description: 'Home delivery vs shop pickup.', filters: ['branch', 'method'], run: (c) => salesGrouped(c, 'Order type', (o) => o.orderType, false, 'donut') },
  {
    id: 'discount-analysis', category: S, name: 'Discount Analysis', description: 'Discounts by promotion code, with orders and average discount.', filters: ['branch'],
    run: (c) => {
      const m = new Map<string, { orders: number; gross: number; discount: number }>()
      for (const o of ordersFor(c)) {
        const k = o.promo ?? 'No promotion'
        const e = m.get(k) ?? { orders: 0, gross: 0, discount: 0 }
        e.orders++
        e.gross += o.gross
        e.discount += o.discount
        m.set(k, e)
      }
      const rows = [...m.entries()].map(([label, e]) => ({ label, orders: e.orders, gross: r2(e.gross), discount: r2(e.discount), rate: e.gross ? (e.discount / e.gross) * 100 : 0, avg: e.orders ? r2(e.discount / e.orders) : 0 })).sort((a, b) => b.discount - a.discount)
      const t = sumKeys(rows, ['orders', 'gross', 'discount'])
      return { kpis: [{ label: 'Total discounts', value: money(Number(t.discount)) }, { label: 'Discount rate', value: pct(Number(t.gross) ? (Number(t.discount) / Number(t.gross)) * 100 : 0) }, { label: 'Promoted orders', value: rows.filter((r) => r.label !== 'No promotion').reduce((s, r) => s + r.orders, 0).toLocaleString() }, { label: 'Top promotion', value: rows.find((r) => r.label !== 'No promotion')?.label ?? '—' }], chart: { kind: 'bar', labels: rows.filter((r) => r.discount).map((r) => r.label), series: [{ name: 'Discount given', data: rows.filter((r) => r.discount).map((r) => r.discount) }] }, columns: [{ key: 'label', label: 'Promotion' }, { key: 'orders', label: 'Orders', format: 'number' }, { key: 'gross', label: 'Gross sales', format: 'money' }, { key: 'discount', label: 'Discount', format: 'money' }, { key: 'rate', label: 'Discount %', format: 'percent' }, { key: 'avg', label: 'Avg per order', format: 'money' }], rows, totals: t }
    },
  },
  {
    id: 'sales-returns', category: S, name: 'Sales Return Report', description: 'Approved returns and allowances with reasons.', filters: [],
    run: (c) => {
      const rows = returnsIn(c).map((x) => ({ day: returnDay(x), id: x.id, order: x.orderId, customer: x.customer, kind: x.kind, reason: x.reason, net: x.net, tax: x.tax, amount: x.amount, status: x.status }))
      const byReason = new Map<string, number>()
      for (const r of rows) byReason.set(r.reason, (byReason.get(r.reason) ?? 0) + r.net)
      return { kpis: [{ label: 'Returns (excl. VAT)', value: money(rows.reduce((s, r) => s + r.net, 0)) }, { label: 'VAT reversed', value: money(rows.reduce((s, r) => s + r.tax, 0)) }, { label: 'Return count', value: String(rows.length) }, { label: 'Top reason', value: [...byReason.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—' }], chart: { kind: 'bar', labels: [...byReason.keys()], series: [{ name: 'Returns', data: [...byReason.values()].map(r2) }] }, columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'id', label: 'Refund' }, { key: 'order', label: 'Order' }, { key: 'customer', label: 'Customer' }, { key: 'kind', label: 'Type' }, { key: 'reason', label: 'Reason' }, { key: 'net', label: 'Net', format: 'money' }, { key: 'tax', label: 'VAT', format: 'money' }, { key: 'amount', label: 'Refund', format: 'money' }, { key: 'status', label: 'Status' }], rows, totals: sumKeys(rows, ['net', 'tax', 'amount'], 'Total', 'day') }
    },
  },
  // ---- payments
  {
    id: 'cod-collection', category: P, name: 'COD Collection Report', description: 'Expected, collected, pending and failed COD by delivery agent.', filters: ['branch'],
    run: (c) => {
      const pays = c.ds.payments.filter((p) => p.method === 'Cash on Delivery' && p.status !== 'Cancelled' && inRange(p.day, c.range) && (!c.params.branch || p.branch === c.params.branch))
      const m = new Map<string, { expected: number; collected: number; pending: number; failed: number; n: number }>()
      for (const p of pays) {
        const k = agentName(p.agentId)
        const e = m.get(k) ?? { expected: 0, collected: 0, pending: 0, failed: 0, n: 0 }
        e.n++
        e.expected += p.gross
        if (p.codStatus === 'Collected' || p.codStatus === 'Short collected') e.collected += p.collected
        else if (p.codStatus === 'Pending') e.pending += p.gross
        else e.failed += p.gross
        m.set(k, e)
      }
      const rows = [...m.entries()].map(([label, e]) => ({ label, n: e.n, expected: r2(e.expected), collected: r2(e.collected), pending: r2(e.pending), failed: r2(e.failed), outstanding: r2(e.expected - e.collected - e.failed), rate: e.expected ? (e.collected / e.expected) * 100 : 0 })).sort((a, b) => b.expected - a.expected)
      const t = sumKeys(rows, ['n', 'expected', 'collected', 'pending', 'failed', 'outstanding'])
      return { kpis: [{ label: 'Expected COD', value: money(Number(t.expected)) }, { label: 'Collected', value: money(Number(t.collected)) }, { label: 'Collection rate', value: pct(Number(t.expected) ? (Number(t.collected) / Number(t.expected)) * 100 : 0) }, { label: 'COD outstanding', value: money(Number(t.outstanding)) }], chart: { kind: 'bar', labels: rows.map((r) => r.label), series: [{ name: 'Collected', data: rows.map((r) => r.collected) }, { name: 'Pending', data: rows.map((r) => r.pending) }, { name: 'Failed', data: rows.map((r) => r.failed) }], stacked: true }, columns: [{ key: 'label', label: 'Delivery agent' }, { key: 'n', label: 'Orders', format: 'number' }, { key: 'expected', label: 'Expected', format: 'money' }, { key: 'collected', label: 'Collected', format: 'money' }, { key: 'pending', label: 'Pending', format: 'money' }, { key: 'failed', label: 'Failed', format: 'money' }, { key: 'outstanding', label: 'Outstanding', format: 'money' }, { key: 'rate', label: 'Rate', format: 'percent' }], rows, totals: t }
    },
  },
  { id: 'card-payments', category: P, name: 'Card Payment Report', description: 'Online and in-store card payments by gateway with fees and net settlement.', filters: ['branch'], run: (c) => gatewayReport(c, false) },
  {
    id: 'pickup-payments', category: P, name: 'Shop Pickup Payment Report', description: 'Pickup orders by payment type and status.', filters: ['branch'],
    run: (c) => {
      const os = c.ds.orders.filter((o) => o.orderType === 'Shop Pickup' && inRange(o.day, c.range) && (!c.params.branch || o.branch === c.params.branch))
      const rows = ['Online Card', 'Cash at Shop', 'Card at Shop'].flatMap((m) => ['Paid', 'Pending', 'Refunded', 'Partially Refunded', 'Failed', 'Cancelled'].map((st) => {
        const l = os.filter((o) => o.method === m && o.paymentStatus === st)
        return { label: m === 'Online Card' ? 'Prepaid online' : m, status: st, n: l.length, amount: r2(l.reduce((s, o) => s + o.total, 0)) }
      })).filter((r) => r.n)
      return { kpis: [{ label: 'Pickup orders', value: os.length.toLocaleString() }, { label: 'Paid', value: money(rows.filter((r) => r.status === 'Paid').reduce((s, r) => s + r.amount, 0)) }, { label: 'Pending at shop', value: money(rows.filter((r) => r.status === 'Pending').reduce((s, r) => s + r.amount, 0)) }, { label: 'Prepaid share', value: pct(os.length ? (os.filter((o) => o.method === 'Online Card').length / os.length) * 100 : 0) }], chart: { kind: 'donut', labels: ['Prepaid online', 'Cash at Shop', 'Card at Shop'], series: [{ name: 'Amount', data: ['Prepaid online', 'Cash at Shop', 'Card at Shop'].map((k) => r2(rows.filter((r) => r.label === k && r.status === 'Paid').reduce((s, r) => s + r.amount, 0))) }] }, columns: [{ key: 'label', label: 'Payment type' }, { key: 'status', label: 'Status' }, { key: 'n', label: 'Orders', format: 'number' }, { key: 'amount', label: 'Amount', format: 'money' }], rows, totals: sumKeys(rows, ['n', 'amount']) }
    },
  },
  {
    id: 'payment-failures', category: P, name: 'Payment Failure Report', description: 'Declined card payments and failed COD collections with reasons.', filters: ['method'],
    run: (c) => {
      const rows = c.ds.payments.filter((p) => p.status === 'Failed' && inRange(p.day, c.range) && (!c.params.method || p.method === c.params.method)).map((p) => ({ day: p.day, id: p.id, customer: p.customer, method: p.method, gateway: p.gateway, amount: p.gross, reason: p.failureReason ?? '—' }))
      const by = new Map<string, number>()
      for (const r of rows) by.set(r.reason, (by.get(r.reason) ?? 0) + 1)
      return { kpis: [{ label: 'Failed payments', value: String(rows.length) }, { label: 'Value', value: money(rows.reduce((s, r) => s + r.amount, 0)) }, { label: 'Top reason', value: [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—' }], chart: { kind: 'bar', labels: [...by.keys()], series: [{ name: 'Failures', data: [...by.values()] }], format: 'number' }, columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'id', label: 'Payment' }, { key: 'customer', label: 'Customer' }, { key: 'method', label: 'Method' }, { key: 'gateway', label: 'Gateway' }, { key: 'amount', label: 'Amount', format: 'money' }, { key: 'reason', label: 'Reason' }], rows, totals: sumKeys(rows, ['amount'], 'Total', 'day') }
    },
  },
  { id: 'gateway-fees', category: P, name: 'Gateway Fee Report', description: 'Commissions charged by each gateway and the effective rate.', filters: [], run: (c) => gatewayReport(c, true) },
  {
    id: 'settlement', category: P, name: 'Payment Settlement Report', description: 'Card settlement batches received in the bank.', filters: [],
    run: (c) => {
      const rows = c.ds.bankTxns.filter((t) => t.type === 'Card Settlement' && inRange(t.day, c.range)).map((t) => ({ day: t.day, ref: t.reference, gateway: t.counterparty, description: t.description, amount: t.inflow, reconciled: t.reconciled ? 'Reconciled' : 'Unreconciled' }))
      return { kpis: [{ label: 'Settled to bank', value: money(rows.reduce((s, r) => s + r.amount, 0)) }, { label: 'Batches', value: String(rows.length) }, { label: 'Unreconciled', value: String(rows.filter((r) => r.reconciled === 'Unreconciled').length) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'ref', label: 'Batch' }, { key: 'gateway', label: 'Gateway' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Net settled', format: 'money' }, { key: 'reconciled', label: 'Reconciliation' }], rows, totals: sumKeys(rows, ['amount'], 'Total', 'day') }
    },
  },
  {
    id: 'refunds', category: P, name: 'Refund Report', description: 'All refund requests with approval and processing status.', filters: ['method'],
    run: (c) => {
      const rows = c.ds.refunds.filter((x) => inRange(x.requestDay, c.range) && (!c.params.method || x.method === c.params.method)).map((x) => ({ day: x.requestDay, id: x.id, order: x.orderId, customer: x.customer, method: x.method, kind: x.kind, amount: x.amount, approval: x.approval, status: x.status }))
      return { kpis: [{ label: 'Requested', value: money(rows.reduce((s, r) => s + r.amount, 0)) }, { label: 'Approved', value: money(rows.filter((r) => r.approval === 'Approved').reduce((s, r) => s + r.amount, 0)) }, { label: 'Pending', value: String(rows.filter((r) => r.approval === 'Pending').length) }, { label: 'Rejected', value: String(rows.filter((r) => r.approval === 'Rejected').length) }], chart: { kind: 'donut', labels: ['Product Return', 'Customer Request', 'Cancelled Order', 'Failed Payment'], series: [{ name: 'Refunds', data: ['Product Return', 'Customer Request', 'Cancelled Order', 'Failed Payment'].map((k) => r2(rows.filter((r) => r.kind === k).reduce((s, r) => s + r.amount, 0))) }] }, columns: [{ key: 'day', label: 'Requested', format: 'date' }, { key: 'id', label: 'Refund' }, { key: 'order', label: 'Order' }, { key: 'customer', label: 'Customer' }, { key: 'method', label: 'Method' }, { key: 'kind', label: 'Type' }, { key: 'amount', label: 'Amount', format: 'money' }, { key: 'approval', label: 'Approval' }, { key: 'status', label: 'Status' }], rows, totals: sumKeys(rows, ['amount'], 'Total', 'day') }
    },
  },
  {
    id: 'chargebacks', category: P, name: 'Chargeback Report', description: 'Card disputes, reason codes, deadlines and outcomes.', filters: [],
    run: (c) => {
      const rows = c.ds.chargebacks.filter((x) => inRange(x.opened, c.range)).map((x) => ({ day: x.opened, id: x.id, customer: x.customer, card: x.card, code: x.reasonCode, reason: x.reason, amount: x.amount, deadline: x.deadline, status: x.status }))
      return { kpis: [{ label: 'Chargebacks', value: String(rows.length) }, { label: 'Disputed value', value: money(rows.reduce((s, r) => s + r.amount, 0)) }, { label: 'Won', value: String(rows.filter((r) => r.status === 'Won').length) }, { label: 'Lost', value: money(rows.filter((r) => r.status === 'Lost').reduce((s, r) => s + r.amount, 0)) }], columns: [{ key: 'day', label: 'Opened', format: 'date' }, { key: 'id', label: 'Case' }, { key: 'customer', label: 'Customer' }, { key: 'card', label: 'Card' }, { key: 'code', label: 'Code' }, { key: 'reason', label: 'Reason' }, { key: 'amount', label: 'Amount', format: 'money' }, { key: 'deadline', label: 'Respond by', format: 'date' }, { key: 'status', label: 'Status' }], rows, totals: sumKeys(rows, ['amount'], 'Total', 'day') }
    },
  },
  // ---- accounting
  { id: 'gl-report', category: A, name: 'General Ledger Report', description: 'Journal lines for an account with running balance.', filters: ['account'], run: (c) => glReport(c) },
  {
    id: 'trial-balance', category: A, name: 'Trial Balance', description: 'Debit and credit balances of every account as at the end date.', filters: [],
    run: (c) => {
      const tb = trialBalance(c.ledger, c.range.to)
      const rows = tb.rows.filter((r) => r.debit || r.credit).map((r) => ({ code: r.code, name: r.name, type: r.type, debit: r.debit, credit: r.credit }))
      return { kpis: [{ label: 'Total debits', value: money(tb.debit) }, { label: 'Total credits', value: money(tb.credit) }, { label: 'Status', value: Math.abs(tb.debit - tb.credit) < 0.01 ? 'Balanced' : 'Out of balance' }], columns: [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Account' }, { key: 'type', label: 'Type' }, { key: 'debit', label: 'Debit', format: 'money' }, { key: 'credit', label: 'Credit', format: 'money' }], rows, totals: { code: '', name: 'Total', type: '', debit: tb.debit, credit: tb.credit }, note: `As at ${fdate(c.range.to)}` }
    },
  },
  { id: 'pnl', category: A, name: 'Profit & Loss Statement', description: 'Income statement for the period.', filters: [], run: (c) => statementRows(c, 'pl') },
  { id: 'balance-sheet', category: A, name: 'Balance Sheet', description: 'Assets, liabilities and equity at the end date.', filters: [], run: (c) => statementRows(c, 'bs') },
  { id: 'cash-flow', category: A, name: 'Cash Flow Statement', description: 'Indirect-method cash flow for the period.', filters: [], run: (c) => statementRows(c, 'cf') },
  {
    id: 'journal-report', category: A, name: 'Journal Entry Report', description: 'All journals in the period with totals and status.', filters: [],
    run: (c) => {
      const rows = c.ds.journals.filter((j) => inRange(j.day, c.range)).map((j) => ({ day: j.day, number: j.number, memo: j.memo, source: j.source, status: j.status, amount: r2(j.lines.reduce((s, l) => s + l.debit, 0)), by: j.createdBy }))
      return { kpis: [{ label: 'Journals', value: String(rows.length) }, { label: 'Manual', value: String(rows.filter((r) => r.source === 'Manual').length) }, { label: 'Posted value', value: money(rows.filter((r) => r.status === 'Posted').reduce((s, r) => s + r.amount, 0)) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'number', label: 'Journal' }, { key: 'memo', label: 'Narration' }, { key: 'source', label: 'Source' }, { key: 'status', label: 'Status' }, { key: 'amount', label: 'Amount', format: 'money' }, { key: 'by', label: 'Prepared by' }], rows }
    },
  },
  { id: 'account-statement', category: A, name: 'Account Statement', description: 'Statement of one ledger account with opening and closing balances.', filters: ['account'], run: (c) => glReport(c) },
  // ---- expenses
  { id: 'expense-summary', category: E, name: 'Expense Summary', description: 'Operating expenses from the ledger, by account.', filters: [], run: (c) => expenseBy(c, 'account') },
  { id: 'expense-category', category: E, name: 'Expense by Category', description: 'Recorded expenses by category, with approvals pending.', filters: [], run: (c) => expenseBy(c, 'category') },
  { id: 'expense-department', category: E, name: 'Expense by Department', description: 'Recorded expenses by department.', filters: [], run: (c) => expenseBy(c, 'department') },
  { id: 'supplier-expense', category: E, name: 'Supplier Expense Report', description: 'Spend with each vendor and stock supplier.', filters: [], run: (c) => expenseBy(c, 'vendor') },
  {
    id: 'expense-monthly', category: E, name: 'Monthly Expense Comparison', description: 'Operating expenses by category, month by month.', filters: [],
    run: (c) => {
      const ms = eachMonth(c.range.from, c.range.to)
      const cats = EXPENSE_CATEGORIES.filter((x) => x.account.startsWith('6'))
      const rows = cats.map((cat) => Object.fromEntries([['label', cat.name], ...ms.map((mk) => [mk, r2(c.ds.expenses.filter((e) => e.category === cat.name && (e.status === 'Paid' || e.status === 'Approved') && e.day.startsWith(mk) && inRange(e.day, c.range)).reduce((s, e) => s + e.amount, 0))]), ['total', 0]]))
      for (const r of rows) r.total = r2(ms.reduce((s, mk) => s + Number(r[mk]), 0))
      const top = [...rows].sort((a, b) => Number(b.total) - Number(a.total)).slice(0, 4)
      return { kpis: [{ label: 'Total', value: money(rows.reduce((s, r) => s + Number(r.total), 0)) }, { label: 'Months', value: String(ms.length) }, { label: 'Largest', value: String(top[0]?.label ?? '—') }], chart: { kind: 'bar', labels: ms.map(fmonth), series: top.map((r) => ({ name: String(r.label), data: ms.map((mk) => Number(r[mk])) })), stacked: true }, columns: [{ key: 'label', label: 'Category' }, ...ms.map((mk) => ({ key: mk, label: fmonth(mk), format: 'money' as const })), { key: 'total', label: 'Total', format: 'money' }], rows, totals: sumKeys(rows, [...ms, 'total']) }
    },
  },
  // ---- cash & bank
  {
    id: 'bank-summary', category: B, name: 'Bank Account Summary', description: 'Opening, deposits, withdrawals and closing balance per account.', filters: [],
    run: (c) => {
      const rows = BANK_ACCOUNTS.filter((b) => b.id !== 'CASH').map((b) => {
        const list = c.ds.bankTxns.filter((t) => t.accountId === b.id)
        const bal = (d: string) => list.find((t) => t.day <= d)?.balance ?? b.opening
        const inP = list.filter((t) => inRange(t.day, c.range))
        return { label: b.name, bank: b.bank, number: b.number, opening: bal(addDays(c.range.from, -1)), deposits: r2(inP.reduce((s, t) => s + t.inflow, 0)), withdrawals: r2(inP.reduce((s, t) => s + t.outflow, 0)), closing: bal(c.range.to), entries: inP.length }
      })
      return { kpis: [{ label: 'Closing cash at bank', value: money(rows.reduce((s, r) => s + r.closing, 0)) }, { label: 'Deposits', value: money(rows.reduce((s, r) => s + r.deposits, 0)) }, { label: 'Withdrawals', value: money(rows.reduce((s, r) => s + r.withdrawals, 0)) }], chart: { kind: 'bar', labels: rows.map((r) => r.label), series: [{ name: 'Closing balance', data: rows.map((r) => r.closing) }] }, columns: [{ key: 'label', label: 'Account' }, { key: 'bank', label: 'Bank' }, { key: 'number', label: 'Number' }, { key: 'opening', label: 'Opening', format: 'money' }, { key: 'deposits', label: 'Deposits', format: 'money' }, { key: 'withdrawals', label: 'Withdrawals', format: 'money' }, { key: 'closing', label: 'Closing', format: 'money' }, { key: 'entries', label: 'Entries', format: 'number' }], rows, totals: sumKeys(rows, ['opening', 'deposits', 'withdrawals', 'closing', 'entries']) }
    },
  },
  {
    id: 'bank-transactions', category: B, name: 'Bank Transaction Report', description: 'All bank movements in the period.', filters: ['bank'],
    run: (c) => {
      const rows = c.ds.bankTxns.filter((t) => inRange(t.day, c.range) && (!c.params.bank || t.accountId === c.params.bank)).map((t) => ({ day: t.day, account: BANK_ACCOUNTS.find((b) => b.id === t.accountId)?.name, type: t.type, description: t.description, reference: t.reference, inflow: t.inflow, outflow: t.outflow, balance: t.balance }))
      return { kpis: [{ label: 'Entries', value: rows.length.toLocaleString() }, { label: 'Inflows', value: money(rows.reduce((s, r) => s + r.inflow, 0)) }, { label: 'Outflows', value: money(rows.reduce((s, r) => s + r.outflow, 0)) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'account', label: 'Account' }, { key: 'type', label: 'Type' }, { key: 'description', label: 'Description' }, { key: 'reference', label: 'Reference' }, { key: 'inflow', label: 'Deposit', format: 'money' }, { key: 'outflow', label: 'Withdrawal', format: 'money' }, { key: 'balance', label: 'Balance', format: 'money' }], rows, totals: sumKeys(rows, ['inflow', 'outflow'], 'Total', 'day') }
    },
  },
  {
    id: 'cash-flow-report', category: B, name: 'Cash Flow Report', description: 'Cash inflows and outflows by type (transfers between own accounts excluded).', filters: [],
    run: (c) => {
      const m = new Map<string, { inflow: number; outflow: number }>()
      for (const t of c.ds.bankTxns) {
        if (!inRange(t.day, c.range) || t.type === 'Transfer In' || t.type === 'Transfer Out') continue
        const e = m.get(t.type) ?? { inflow: 0, outflow: 0 }
        e.inflow += t.inflow
        e.outflow += t.outflow
        m.set(t.type, e)
      }
      const rows = [...m.entries()].map(([label, e]) => ({ label, inflow: r2(e.inflow), outflow: r2(e.outflow), net: r2(e.inflow - e.outflow) })).sort((a, b) => b.net - a.net)
      const t = sumKeys(rows, ['inflow', 'outflow', 'net'])
      return { kpis: [{ label: 'Cash inflows', value: money(Number(t.inflow)) }, { label: 'Cash outflows', value: money(Number(t.outflow)) }, { label: 'Net cash flow', value: money(Number(t.net)), note: 'Inflows − outflows' }], chart: { kind: 'bar', labels: rows.map((r) => r.label), series: [{ name: 'Inflow', data: rows.map((r) => r.inflow) }, { name: 'Outflow', data: rows.map((r) => r.outflow) }] }, columns: [{ key: 'label', label: 'Type' }, { key: 'inflow', label: 'Inflow', format: 'money' }, { key: 'outflow', label: 'Outflow', format: 'money' }, { key: 'net', label: 'Net', format: 'money' }], rows, totals: t }
    },
  },
  {
    id: 'cash-closing', category: B, name: 'Daily Cash Closing Report', description: 'Register closings per branch: takings, refunds, counted cash and variances.', filters: ['branch'],
    run: (c) => {
      const rows = c.ds.closings.filter((x) => inRange(x.day, c.range) && (!c.params.branch || x.branch === c.params.branch)).map((x) => ({ day: x.day, branch: branchName(x.branch), sales: x.cashSales, cod: x.codHandovers, refunds: x.cashRefunds, expected: x.expected, counted: x.counted, variance: x.variance, deposited: x.deposited, status: x.status }))
      return { kpis: [{ label: 'Cash takings', value: money(rows.reduce((s, r) => s + r.sales + r.cod, 0)) }, { label: 'Deposited', value: money(rows.reduce((s, r) => s + r.deposited, 0)) }, { label: 'Net over / short', value: money(rows.reduce((s, r) => s + r.variance, 0)) }, { label: 'Closings with variance', value: String(rows.filter((r) => r.variance).length) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'branch', label: 'Branch' }, { key: 'sales', label: 'Cash sales', format: 'money' }, { key: 'cod', label: 'COD handovers', format: 'money' }, { key: 'refunds', label: 'Refunds', format: 'money' }, { key: 'expected', label: 'Expected', format: 'money' }, { key: 'counted', label: 'Counted', format: 'money' }, { key: 'variance', label: 'Over/short', format: 'money' }, { key: 'deposited', label: 'Deposited', format: 'money' }, { key: 'status', label: 'Status' }], rows, totals: sumKeys(rows, ['sales', 'cod', 'refunds', 'expected', 'counted', 'variance', 'deposited'], 'Total', 'day') }
    },
  },
  {
    id: 'bank-recon', category: B, name: 'Bank Reconciliation Report', description: 'Reconciliation runs and current open items.', filters: [],
    run: (c) => {
      const rows = c.ds.reconRuns.map((x) => ({ id: x.id, source: x.source, account: x.account, period: x.period, matched: x.matched, unmatched: x.unmatched, difference: x.difference, status: x.status, approvedBy: x.approvedBy ?? '—' }))
      return { kpis: [{ label: 'Runs', value: String(rows.length) }, { label: 'Pending approval', value: String(rows.filter((r) => r.status === 'Pending Approval').length) }, { label: 'Unreconciled bank entries', value: String(c.ds.bankTxns.filter((t) => !t.reconciled && t.accountId.startsWith('BA')).length) }], columns: [{ key: 'id', label: 'Run' }, { key: 'source', label: 'Source' }, { key: 'account', label: 'Account' }, { key: 'period', label: 'Period' }, { key: 'matched', label: 'Matched', format: 'number' }, { key: 'unmatched', label: 'Unmatched', format: 'number' }, { key: 'difference', label: 'Difference', format: 'money' }, { key: 'status', label: 'Status' }, { key: 'approvedBy', label: 'Approved by' }], rows }
    },
  },
  {
    id: 'outstanding-settlement', category: B, name: 'Outstanding Settlement Report', description: 'Captured card payments not yet settled, and COD cash not yet handed over.', filters: [],
    run: (c) => {
      const rows = [
        ...c.ds.payments.filter((p) => p.settlement === 'Pending' && p.capture === 'Captured').map((p) => ({ day: p.day, id: p.id, type: 'Card – awaiting settlement', party: p.gateway, expected: p.settleDay, amount: r2(p.gross - p.fee) })),
        ...c.ds.handovers.filter((h) => h.status === 'Pending').map((h) => ({ day: addDays(h.day, -1), id: h.id, type: 'COD – awaiting handover', party: agentName(h.agentId), expected: h.day, amount: h.expected })),
      ]
      return { kpis: [{ label: 'Outstanding', value: money(rows.reduce((s, r) => s + r.amount, 0)) }, { label: 'Card settlements', value: money(rows.filter((r) => r.type.startsWith('Card')).reduce((s, r) => s + r.amount, 0)) }, { label: 'COD with agents', value: money(rows.filter((r) => r.type.startsWith('COD')).reduce((s, r) => s + r.amount, 0)) }], columns: [{ key: 'day', label: 'Transaction date', format: 'date' }, { key: 'id', label: 'Reference' }, { key: 'type', label: 'Type' }, { key: 'party', label: 'Gateway / agent' }, { key: 'expected', label: 'Expected', format: 'date' }, { key: 'amount', label: 'Amount', format: 'money' }], rows, totals: sumKeys(rows, ['amount'], 'Total', 'day') }
    },
  },
  // ---- suppliers
  {
    id: 'supplier-outstanding', category: SU, name: 'Supplier Outstanding Report', description: 'Open balance per supplier with overdue amounts.', filters: ['supplier'],
    run: (c) => {
      const rows = SUPPLIERS.filter((s) => !c.params.supplier || s.id === c.params.supplier).map((s) => {
        const open = c.ds.invoices.filter((i) => i.supplierId === s.id && i.status !== 'Paid')
        return { id: s.id, label: s.name, terms: s.terms, invoices: open.length, outstanding: r2(open.reduce((t, i) => t + invoiceOutstanding(i), 0)), overdue: r2(open.filter((i) => i.due < c.range.to).reduce((t, i) => t + invoiceOutstanding(i), 0)) }
      }).sort((a, b) => b.outstanding - a.outstanding)
      return { kpis: [{ label: 'Total outstanding', value: money(rows.reduce((s, r) => s + r.outstanding, 0)) }, { label: 'Overdue', value: money(rows.reduce((s, r) => s + r.overdue, 0)) }, { label: 'Suppliers owed', value: String(rows.filter((r) => r.outstanding).length) }], chart: { kind: 'bar', labels: rows.map((r) => r.label.split(' ').slice(0, 2).join(' ')), series: [{ name: 'Outstanding', data: rows.map((r) => r.outstanding) }, { name: 'Overdue', data: rows.map((r) => r.overdue) }] }, columns: [{ key: 'id', label: 'Supplier ID' }, { key: 'label', label: 'Supplier' }, { key: 'terms', label: 'Terms', format: 'number' }, { key: 'invoices', label: 'Open invoices', format: 'number' }, { key: 'outstanding', label: 'Outstanding', format: 'money' }, { key: 'overdue', label: 'Overdue', format: 'money' }], rows, totals: sumKeys(rows, ['invoices', 'outstanding', 'overdue'], 'Total', 'id') }
    },
  },
  {
    id: 'supplier-payment-history', category: SU, name: 'Supplier Payment History', description: 'Payments made to suppliers in the period.', filters: ['supplier'],
    run: (c) => {
      const rows = c.ds.invoices.filter((i) => !c.params.supplier || i.supplierId === c.params.supplier).flatMap((i) => i.payments.filter((p) => inRange(p.day, c.range)).map((p) => ({ day: p.day, id: p.id, supplier: supplierById(i.supplierId)?.name, invoice: i.number, method: p.method, reference: p.reference, amount: p.amount }))).sort((a, b) => b.day.localeCompare(a.day))
      return { kpis: [{ label: 'Paid', value: money(rows.reduce((s, r) => s + r.amount, 0)) }, { label: 'Payments', value: String(rows.length) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'id', label: 'Payment' }, { key: 'supplier', label: 'Supplier' }, { key: 'invoice', label: 'Invoice' }, { key: 'method', label: 'Method' }, { key: 'reference', label: 'Reference' }, { key: 'amount', label: 'Amount', format: 'money' }], rows, totals: sumKeys(rows, ['amount'], 'Total', 'day') }
    },
  },
  {
    id: 'ap-aging', category: SU, name: 'Accounts Payable Aging', description: 'Outstanding supplier invoices by days past due.', filters: ['supplier'],
    run: (c) => {
      const open = c.ds.invoices.filter((i) => i.status !== 'Paid' && (!c.params.supplier || i.supplierId === c.params.supplier))
      const rows = SUPPLIERS.filter((s) => !c.params.supplier || s.id === c.params.supplier).map((s) => ({ label: s.name, ...aging(open.filter((i) => i.supplierId === s.id), (i) => i.due, invoiceOutstanding, c.range.to) })).map((r) => ({ ...r, total: r2(AGING.reduce((t, k) => t + r[k], 0)) }))
      const all = aging(open, (i) => i.due, invoiceOutstanding, c.range.to)
      return { kpis: AGING.slice(0, 4).map((k) => ({ label: k, value: money(all[k]) })), chart: { kind: 'bar', labels: [...AGING], series: [{ name: 'Outstanding', data: AGING.map((k) => all[k]) }] }, columns: [{ key: 'label', label: 'Supplier' }, ...AGING.map((k) => ({ key: k, label: k, format: 'money' as const })), { key: 'total', label: 'Total', format: 'money' }], rows, totals: sumKeys(rows, [...AGING, 'total']), note: `Aged as at ${fdate(c.range.to)}` }
    },
  },
  {
    id: 'purchase-invoice-summary', category: SU, name: 'Purchase Invoice Summary', description: 'Invoices received by supplier: net, VAT, credit notes, paid and outstanding.', filters: ['supplier'],
    run: (c) => {
      const rows = SUPPLIERS.filter((s) => !c.params.supplier || s.id === c.params.supplier).map((s) => {
        const l = c.ds.invoices.filter((i) => i.supplierId === s.id && inRange(i.day, c.range))
        return { label: s.name, n: l.length, net: r2(l.reduce((t, i) => t + i.net, 0)), vat: r2(l.reduce((t, i) => t + i.vat, 0)), amount: r2(l.reduce((t, i) => t + i.amount, 0)), credited: r2(l.reduce((t, i) => t + i.credited, 0)), paid: r2(l.reduce((t, i) => t + i.paid, 0)), outstanding: r2(l.reduce((t, i) => t + invoiceOutstanding(i), 0)) }
      })
      const t = sumKeys(rows, ['n', 'net', 'vat', 'amount', 'credited', 'paid', 'outstanding'])
      return { kpis: [{ label: 'Invoices', value: String(t.n) }, { label: 'Purchases (net)', value: money(Number(t.net)) }, { label: 'Input VAT', value: money(Number(t.vat)) }, { label: 'Outstanding', value: money(Number(t.outstanding)) }], columns: [{ key: 'label', label: 'Supplier' }, { key: 'n', label: 'Invoices', format: 'number' }, { key: 'net', label: 'Net', format: 'money' }, { key: 'vat', label: 'VAT', format: 'money' }, { key: 'amount', label: 'Gross', format: 'money' }, { key: 'credited', label: 'Credit notes', format: 'money' }, { key: 'paid', label: 'Paid', format: 'money' }, { key: 'outstanding', label: 'Outstanding', format: 'money' }], rows, totals: t }
    },
  },
  // ---- tax
  {
    id: 'vat-summary', category: T, name: 'VAT Summary', description: 'Output tax, input tax and net VAT by month, with payments.', filters: [],
    run: (c) => {
      const rows = vatMonthly(c)
      const t = sumKeys(rows, ['output', 'input', 'net', 'paid'])
      return { kpis: [{ label: 'Output VAT', value: money(Number(t.output)) }, { label: 'Input VAT', value: money(Number(t.input)) }, { label: 'Net VAT', value: money(Number(t.net)) }, { label: 'Paid', value: money(Number(t.paid)) }], chart: { kind: 'bar', labels: rows.map((r) => r.label), series: [{ name: 'Output VAT', data: rows.map((r) => r.output) }, { name: 'Input VAT', data: rows.map((r) => r.input) }, { name: 'Net VAT', data: rows.map((r) => r.net), type: 'line' }] }, columns: [{ key: 'label', label: 'Month' }, { key: 'output', label: 'Output tax', format: 'money' }, { key: 'input', label: 'Input tax', format: 'money' }, { key: 'net', label: 'Net VAT', format: 'money' }, { key: 'paid', label: 'Paid', format: 'money' }], rows, totals: t }
    },
  },
  {
    id: 'input-tax', category: T, name: 'Input Tax Report', description: 'VAT paid on purchases and expenses.', filters: ['supplier'],
    run: (c) => {
      const rows = [
        ...c.ds.invoices.filter((i) => i.vat && inRange(i.day, c.range) && (!c.params.supplier || i.supplierId === c.params.supplier)).map((i) => ({ day: i.day, doc: i.number, party: supplierById(i.supplierId)?.name, type: 'Purchase invoice', base: i.net, tax: i.vat })),
        ...c.ds.creditNotes.filter((x) => x.vat && inRange(x.day, c.range)).map((x) => ({ day: x.day, doc: x.id, party: supplierById(x.supplierId)?.name, type: 'Credit note', base: -x.net, tax: -x.vat })),
        ...(c.params.supplier ? [] : c.ds.expenses.filter((e) => !e.system && e.tax && (e.status === 'Paid' || e.status === 'Approved') && inRange(e.day, c.range)).map((e) => ({ day: e.day, doc: e.id, party: e.vendor, type: 'Expense', base: e.amount, tax: e.tax }))),
      ].sort((a, b) => b.day.localeCompare(a.day))
      return { kpis: [{ label: 'Input VAT', value: money(rows.reduce((s, r) => s + r.tax, 0)) }, { label: 'Taxable purchases', value: money(rows.reduce((s, r) => s + r.base, 0)) }, { label: 'Documents', value: String(rows.length) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'doc', label: 'Document' }, { key: 'party', label: 'Supplier / vendor' }, { key: 'type', label: 'Type' }, { key: 'base', label: 'Taxable value', format: 'money' }, { key: 'tax', label: 'VAT', format: 'money' }], rows, totals: sumKeys(rows, ['base', 'tax'], 'Total', 'day') }
    },
  },
  {
    id: 'output-tax', category: T, name: 'Output Tax Report', description: 'VAT charged on sales by category, net of returns.', filters: ['branch'],
    run: (c) => {
      const m = new Map<number, { base: number; tax: number }>()
      for (const o of ordersFor(c)) for (const l of o.lines) {
        if (!l.vatRate) continue
        const e = m.get(l.cat) ?? { base: 0, tax: 0 }
        const b = l.amount * keepOf(o)
        e.base += b
        e.tax += b * (l.vatRate / 100)
        m.set(l.cat, e)
      }
      const rows = [...m.entries()].map(([cat, e]) => ({ label: CATEGORIES[cat]!.name, base: r2(e.base), tax: r2(e.tax) })).sort((a, b) => b.tax - a.tax)
      const ret = returnsIn(c).reduce((s, x) => s + x.tax, 0)
      rows.push({ label: 'Less: VAT on sales returns', base: 0, tax: r2(-ret) })
      return { kpis: [{ label: 'Output VAT', value: money(rows.reduce((s, r) => s + r.tax, 0)) }, { label: 'Taxable sales', value: money(rows.reduce((s, r) => s + r.base, 0)) }, { label: 'VAT on returns', value: money(ret) }], chart: { kind: 'donut', labels: rows.slice(0, -1).map((r) => r.label), series: [{ name: 'VAT', data: rows.slice(0, -1).map((r) => r.tax) }] }, columns: [{ key: 'label', label: 'Category' }, { key: 'base', label: 'Taxable sales', format: 'money' }, { key: 'tax', label: 'Output VAT', format: 'money' }], rows, totals: sumKeys(rows, ['base', 'tax']) }
    },
  },
  {
    id: 'tax-liability', category: T, name: 'Tax Liability Report', description: 'VAT payable balance over time: settled, paid and outstanding.', filters: [],
    run: (c) => {
      const rows = vatMonthly(c).map((r) => ({ ...r, outstanding: r2(Math.max(0, r.net - r.paid)) }))
      const bal = -balanceAt(c.daily, ['2220'], c.range.to)
      return { kpis: [{ label: 'VAT payable (ledger)', value: money(bal), note: `as at ${fdate(c.range.to)}` }, { label: 'Net VAT in period', value: money(rows.reduce((s, r) => s + r.net, 0)) }, { label: 'Paid', value: money(rows.reduce((s, r) => s + r.paid, 0)) }], columns: [{ key: 'label', label: 'Month' }, { key: 'net', label: 'Net VAT', format: 'money' }, { key: 'paid', label: 'Paid', format: 'money' }, { key: 'outstanding', label: 'Outstanding', format: 'money' }], rows, totals: sumKeys(rows, ['net', 'paid', 'outstanding']) }
    },
  },
  // ---- management
  { id: 'gross-profit', category: M, name: 'Gross Profit Analysis', description: 'Net sales, COGS and gross margin over time.', filters: [], run: (c) => pnlReport(c, 'gross') },
  { id: 'net-profit', category: M, name: 'Net Profit Analysis', description: 'Revenue, expenses and net margin over time.', filters: [], run: (c) => pnlReport(c, 'net') },
  { id: 'product-profitability', category: M, name: 'Product Profitability', description: 'Gross profit and margin per product.', filters: ['branch', 'category'], run: (c) => { const r = salesGrouped(c, 'Product', (_o, l) => PRODUCTS[l!.product]!.name, true); r.rows.sort((a, b) => Number(b.gp) - Number(a.gp)); r.chart = { kind: 'bar', labels: r.rows.slice(0, 12).map((x) => String(x.label).slice(0, 14)), series: [{ name: 'Gross profit', data: r.rows.slice(0, 12).map((x) => Number(x.gp)) }] }; return r } },
  {
    id: 'financial-performance', category: M, name: 'Financial Performance Report', description: 'Key ratios: margins, liquidity, working capital, days receivable and payable.', filters: [],
    run: (c) => {
      const p = pnlFrom(totalsIn(c.daily, c.range))
      const b = balanceSheet(c.ledger, c.range.to)
      const days = diffDays(c.range.from, c.range.to) + 1
      const ca = b.sum(b.currentAssets)
      const cl = b.sum(b.currentLiabilities)
      const ar = balanceAt(c.daily, ['1110'], c.range.to)
      const ap = -balanceAt(c.daily, ['2010'], c.range.to)
      const inv = balanceAt(c.daily, ['1210'], c.range.to)
      const rows = [
        { label: 'Gross margin', value: pct(p.netSales ? (p.grossProfit / p.netSales) * 100 : 0), note: 'Gross profit ÷ net sales' },
        { label: 'Net margin', value: pct(p.totalRevenue ? (p.netProfit / p.totalRevenue) * 100 : 0), note: 'Net profit ÷ total revenue' },
        { label: 'Operating expense ratio', value: pct(p.totalRevenue ? (p.opex / p.totalRevenue) * 100 : 0), note: 'Operating expenses ÷ revenue' },
        { label: 'Current ratio', value: (ca / (cl || 1)).toFixed(2), note: 'Current assets ÷ current liabilities' },
        { label: 'Quick ratio', value: ((ca - inv) / (cl || 1)).toFixed(2), note: 'Excludes inventory' },
        { label: 'Working capital', value: money(ca - cl), note: 'Current assets − current liabilities' },
        { label: 'Inventory days', value: `${(p.cogs ? (inv / p.cogs) * days : 0).toFixed(0)} days`, note: 'Inventory ÷ COGS × days' },
        { label: 'Payable days', value: `${(p.cogs ? (ap / p.cogs) * days : 0).toFixed(0)} days`, note: 'Trade payables ÷ COGS × days' },
        { label: 'Receivable balance', value: money(ar), note: 'Corporate customers' },
        { label: 'Cash & bank', value: money(balanceAt(c.daily, CASH_ACCOUNTS, c.range.to)), note: `at ${fdate(c.range.to)}` },
      ]
      return { kpis: rows.slice(0, 4), columns: [{ key: 'label', label: 'Measure' }, { key: 'value', label: 'Value' }, { key: 'note', label: 'How it is calculated' }], rows }
    },
  },
  {
    id: 'budget-vs-actual', category: M, name: 'Budget vs Actual Report', description: 'Approved annual budget against actuals, year to date, by account.', filters: [],
    run: (c) => {
      const bud = c.ds.budgets.find((x) => x.status === 'Approved')
      if (!bud) return { kpis: [], columns: [], rows: [], note: 'No approved budget.' }
      const fy = fyStart(c.range.to)
      const ms = eachMonth(fy, c.range.to)
      const t = totalsIn(c.ledger, { from: fy, to: c.range.to })
      const rows = bud.lines.map((l) => {
        const b = r2(l.months.slice(0, ms.length).reduce((s, v) => s + v, 0))
        const a = r2(l.kind === 'Revenue' ? -(t.get(l.account) ?? 0) : t.get(l.account) ?? 0)
        return { label: `${l.account} · ${accountName(l.account)}`, dept: l.department, kind: l.kind, budget: b, actual: a, variance: r2(l.kind === 'Revenue' ? a - b : b - a), util: b ? (a / b) * 100 : 0 }
      })
      return { kpis: [{ label: 'Revenue budget YTD', value: money(rows.filter((r) => r.kind === 'Revenue').reduce((s, r) => s + r.budget, 0)) }, { label: 'Revenue actual YTD', value: money(rows.filter((r) => r.kind === 'Revenue').reduce((s, r) => s + r.actual, 0)) }, { label: 'Expense budget YTD', value: money(rows.filter((r) => r.kind === 'Expense').reduce((s, r) => s + r.budget, 0)) }, { label: 'Expense actual YTD', value: money(rows.filter((r) => r.kind === 'Expense').reduce((s, r) => s + r.actual, 0)) }], columns: [{ key: 'label', label: 'Account' }, { key: 'dept', label: 'Department' }, { key: 'kind', label: 'Type' }, { key: 'budget', label: 'Budget YTD', format: 'money' }, { key: 'actual', label: 'Actual YTD', format: 'money' }, { key: 'variance', label: 'Variance (fav. +)', format: 'money' }, { key: 'util', label: 'Utilisation', format: 'percent' }], rows, note: `${bud.name} · ${ms.length} months to ${fdate(c.range.to)}` }
    },
  },
  {
    id: 'revenue-forecast', category: M, name: 'Revenue Forecast', description: 'Last 12 months actual revenue and a 6-month forecast (3-month trend × last year seasonality).', filters: [],
    run: (c) => {
      const end = c.range.to
      const hist = eachMonth(addMonths(`${end.slice(0, 7)}-01`, -12), addDays(`${end.slice(0, 7)}-01`, -1))
      const rev = (mk: string) => pnlFrom(totalsIn(c.daily, { from: `${mk}-01`, to: monthEnd(`${mk}-01`) })).totalRevenue
      const actual = hist.map(rev)
      const avg = actual.reduce((s, v) => s + v, 0) / (actual.length || 1)
      const trend = actual.slice(-3).reduce((s, v) => s + v, 0) / 3
      const fut = Array.from({ length: 6 }, (_, i) => addMonths(`${end.slice(0, 7)}-01`, i).slice(0, 7))
      const fc = fut.map((mk) => {
        const ly = rev(addMonths(`${mk}-01`, -12).slice(0, 7))
        return r2(trend * (ly && avg ? ly / avg : 1))
      })
      const rows = [...hist.map((mk, i) => ({ label: fmonth(mk), type: 'Actual', amount: actual[i]! })), ...fut.map((mk, i) => ({ label: fmonth(mk), type: 'Forecast', amount: fc[i]! }))]
      return { kpis: [{ label: 'Last 12 months', value: money(actual.reduce((s, v) => s + v, 0)) }, { label: 'Next 6 months (forecast)', value: money(fc.reduce((s, v) => s + v, 0)) }, { label: '3-month run rate', value: money(trend), note: 'per month' }], chart: { kind: 'bar', labels: rows.map((r) => r.label), series: [{ name: 'Actual', data: rows.map((r) => (r.type === 'Actual' ? r.amount : 0)) }, { name: 'Forecast', data: rows.map((r) => (r.type === 'Forecast' ? r.amount : 0)) }], stacked: true }, columns: [{ key: 'label', label: 'Month' }, { key: 'type', label: 'Actual / forecast' }, { key: 'amount', label: 'Total revenue', format: 'money' }], rows }
    },
  },
  {
    id: 'working-capital', category: M, name: 'Working Capital Report', description: 'Current assets and liabilities at month ends.', filters: [],
    run: (c) => {
      const ms = eachMonth(c.range.from, c.range.to)
      const rows = ms.map((mk) => {
        const d = monthEnd(`${mk}-01`) > c.range.to ? c.range.to : monthEnd(`${mk}-01`)
        const b = balanceSheet(c.ledger, d)
        const ca = b.sum(b.currentAssets)
        const cl = b.sum(b.currentLiabilities)
        return { label: fmonth(mk), cash: balanceAt(c.ledger, CASH_ACCOUNTS, d), receivables: balanceAt(c.ledger, ['1110', '1130', '1131', '1021'], d), inventory: balanceAt(c.ledger, ['1210'], d), ca, cl, wc: r2(ca - cl), ratio: Number((ca / (cl || 1)).toFixed(2)) }
      })
      const last = rows[rows.length - 1]
      return { kpis: [{ label: 'Working capital', value: money(last?.wc ?? 0) }, { label: 'Current ratio', value: String(last?.ratio ?? '—') }, { label: 'Inventory', value: money(last?.inventory ?? 0) }], chart: { kind: 'line', labels: rows.map((r) => r.label), series: [{ name: 'Current assets', data: rows.map((r) => r.ca), type: 'line' }, { name: 'Current liabilities', data: rows.map((r) => r.cl), type: 'line' }, { name: 'Working capital', data: rows.map((r) => r.wc), type: 'line' }] }, columns: [{ key: 'label', label: 'Month end' }, { key: 'cash', label: 'Cash & bank', format: 'money' }, { key: 'receivables', label: 'Receivables', format: 'money' }, { key: 'inventory', label: 'Inventory', format: 'money' }, { key: 'ca', label: 'Current assets', format: 'money' }, { key: 'cl', label: 'Current liabilities', format: 'money' }, { key: 'wc', label: 'Working capital', format: 'money' }, { key: 'ratio', label: 'Current ratio', format: 'number' }], rows }
    },
  },
]

function gatewayReport(c: ReportCtx, feesOnly: boolean): ReportResult {
  const pays = c.ds.payments.filter((p) => (p.method === 'Online Card' || p.method === 'Card at Shop') && p.status !== 'Failed' && p.status !== 'Cancelled' && inRange(p.day, c.range) && (!c.params.branch || p.branch === c.params.branch))
  const m = new Map<string, { n: number; gross: number; fee: number; refunded: number; net: number; pending: number }>()
  for (const p of pays) {
    const e = m.get(p.gateway) ?? { n: 0, gross: 0, fee: 0, refunded: 0, net: 0, pending: 0 }
    e.n++
    e.gross += p.gross
    e.fee += p.fee
    e.refunded += p.refunded
    e.net += p.net
    if (p.settlement === 'Pending') e.pending += p.gross - p.fee
    m.set(p.gateway, e)
  }
  const rows = [...m.entries()].map(([label, e]) => ({ label, n: e.n, gross: r2(e.gross), fee: r2(e.fee), rate: e.gross ? (e.fee / e.gross) * 100 : 0, refunded: r2(e.refunded), net: r2(e.net), pending: r2(e.pending) }))
  const t = sumKeys(rows, ['n', 'gross', 'fee', 'refunded', 'net', 'pending'])
  return {
    kpis: [{ label: 'Card volume', value: money(Number(t.gross)) }, { label: 'Fees & commissions', value: money(Number(t.fee)) }, { label: 'Effective rate', value: pct(Number(t.gross) ? (Number(t.fee) / Number(t.gross)) * 100 : 0, 2) }, { label: 'Net settlement', value: money(Number(t.net)) }],
    chart: { kind: feesOnly ? 'donut' : 'bar', labels: rows.map((r) => r.label), series: [{ name: feesOnly ? 'Fees' : 'Gross', data: rows.map((r) => (feesOnly ? r.fee : r.gross)) }, ...(feesOnly ? [] : [{ name: 'Net settlement', data: rows.map((r) => r.net) }])] },
    columns: [{ key: 'label', label: 'Gateway' }, { key: 'n', label: 'Transactions', format: 'number' }, { key: 'gross', label: 'Gross', format: 'money' }, { key: 'fee', label: 'Fees', format: 'money' }, { key: 'rate', label: 'Rate', format: 'percent' }, { key: 'refunded', label: 'Refunded', format: 'money' }, { key: 'net', label: 'Net settlement', format: 'money' }, { key: 'pending', label: 'Awaiting settlement', format: 'money' }],
    rows, totals: { ...t, rate: Number(t.gross) ? (Number(t.fee) / Number(t.gross)) * 100 : 0 },
  }
}

function glReport(c: ReportCtx): ReportResult {
  const code = c.params.account || '1010'
  const a = POSTING_ACCOUNTS.find((x) => x.code === code)!
  const pl = a.type === 'Revenue' || a.type === 'Expense' || a.type === 'COGS'
  const debitNormal = a.type === 'Asset' || a.type === 'Expense' || a.type === 'COGS'
  let open = pl ? 0 : debitNormal ? a.opening : -a.opening
  const fy = fyStart(c.range.from)
  for (const j of c.ds.journals) if (countsInLedger(j) && j.day < c.range.from && (!pl || j.day >= fy)) for (const l of j.lines) if (l.account === code) open += l.debit - l.credit
  let bal = r2(open)
  const rows: Record<string, unknown>[] = [{ day: '', number: '', memo: 'Opening balance', debit: 0, credit: 0, balance: bal }]
  for (const j of c.ds.journals.filter((x) => countsInLedger(x) && inRange(x.day, c.range)).sort((x, y) => x.day.localeCompare(y.day))) for (const l of j.lines) if (l.account === code) {
    bal = r2(bal + l.debit - l.credit)
    rows.push({ day: j.day, number: j.number, memo: l.memo ?? j.memo, debit: l.debit, credit: l.credit, balance: bal })
  }
  const d = rows.reduce((s, r) => s + Number(r.debit), 0)
  const cr = rows.reduce((s, r) => s + Number(r.credit), 0)
  return { kpis: [{ label: 'Account', value: `${code} · ${a.name}` }, { label: 'Opening', value: money(open) }, { label: 'Debits / credits', value: `${money(d)} / ${money(cr)}` }, { label: 'Closing (Dr+)', value: money(bal) }], columns: [{ key: 'day', label: 'Date', format: 'date' }, { key: 'number', label: 'Journal' }, { key: 'memo', label: 'Narration' }, { key: 'debit', label: 'Debit', format: 'money' }, { key: 'credit', label: 'Credit', format: 'money' }, { key: 'balance', label: 'Balance (Dr+)', format: 'money' }], rows, totals: { day: '', number: '', memo: 'Totals / closing', debit: r2(d), credit: r2(cr), balance: bal } }
}

function expenseBy(c: ReportCtx, by: 'account' | 'category' | 'department' | 'vendor'): ReportResult {
  if (by === 'account') {
    const p = pnlFrom(totalsIn(c.daily, c.range))
    const rows = p.opexByAccount.filter((a) => a.amount).map((a) => ({ label: `${a.code} · ${a.name}`, amount: a.amount, share: p.opex ? (a.amount / p.opex) * 100 : 0 })).sort((a, b) => b.amount - a.amount)
    return { kpis: [{ label: 'Operating expenses', value: money(p.opex) }, { label: 'Cost of goods sold', value: money(p.cogs) }, { label: 'Total expenses', value: money(p.totalExpenses), note: 'COGS + operating' }, { label: 'Opex ratio', value: pct(p.totalRevenue ? (p.opex / p.totalRevenue) * 100 : 0) }], chart: { kind: 'bar', labels: rows.slice(0, 10).map((r) => r.label.split(' · ')[1]!.slice(0, 16)), series: [{ name: 'Expense', data: rows.slice(0, 10).map((r) => r.amount) }] }, columns: [{ key: 'label', label: 'Account' }, { key: 'amount', label: 'Amount', format: 'money' }, { key: 'share', label: 'Share', format: 'percent' }], rows, totals: { label: 'Total', amount: p.opex, share: 100 } }
  }
  const m = new Map<string, { booked: number; pending: number; n: number }>()
  for (const e of c.ds.expenses) {
    if (!inRange(e.day, c.range) || e.status === 'Rejected') continue
    const k = by === 'category' ? e.category : by === 'department' ? e.department : e.vendor
    const x = m.get(k) ?? { booked: 0, pending: 0, n: 0 }
    x.n++
    if (e.status === 'Pending') x.pending += e.amount
    else x.booked += e.amount
    m.set(k, x)
  }
  if (by === 'vendor') for (const i of c.ds.invoices) if (inRange(i.day, c.range)) {
    const k = `${supplierById(i.supplierId)?.name} (stock)`
    const x = m.get(k) ?? { booked: 0, pending: 0, n: 0 }
    x.n++
    x.booked += i.net
    m.set(k, x)
  }
  const rows = [...m.entries()].map(([label, x]) => ({ label, n: x.n, booked: r2(x.booked), pending: r2(x.pending), total: r2(x.booked + x.pending) })).sort((a, b) => b.total - a.total)
  const t = sumKeys(rows, ['n', 'booked', 'pending', 'total'])
  return { kpis: [{ label: 'Approved & paid', value: money(Number(t.booked)) }, { label: 'Pending approval', value: money(Number(t.pending)) }, { label: by === 'vendor' ? 'Vendors' : by === 'department' ? 'Departments' : 'Categories', value: String(rows.length) }], chart: { kind: by === 'department' ? 'donut' : 'bar', labels: rows.slice(0, 10).map((r) => r.label.slice(0, 18)), series: [{ name: 'Approved & paid', data: rows.slice(0, 10).map((r) => r.booked) }] }, columns: [{ key: 'label', label: by === 'category' ? 'Category' : by === 'department' ? 'Department' : 'Vendor / supplier' }, { key: 'n', label: 'Entries', format: 'number' }, { key: 'booked', label: 'Approved & paid', format: 'money' }, { key: 'pending', label: 'Pending', format: 'money' }, { key: 'total', label: 'Total', format: 'money' }], rows, totals: t }
}

// Getters: the lists are read when used, so live branches, categories, suppliers and accounts appear.
export const FILTER_OPTIONS: Record<ReportFilter, { label: string; options: { value: string; label: string }[] }> = {
  get branch() { return { label: 'Branch', options: BRANCHES.map((b) => ({ value: b.id, label: b.name })) } },
  method: { label: 'Payment method', options: ['Cash on Delivery', 'Online Card', 'Cash at Shop', 'Card at Shop', 'Credit Account'].map((m) => ({ value: m, label: m })) },
  orderType: { label: 'Order type', options: ['Home Delivery', 'Shop Pickup'].map((m) => ({ value: m, label: m })) },
  get category() { return { label: 'Category', options: CATEGORIES.map((c) => ({ value: String(c.id), label: c.name })) } },
  get supplier() { return { label: 'Supplier', options: SUPPLIERS.map((s) => ({ value: s.id, label: s.name })) } },
  get account() { return { label: 'Account', options: POSTING_ACCOUNTS.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` })) } },
  get bank() { return { label: 'Bank account', options: BANK_ACCOUNTS.filter((b) => b.type !== 'Cash' || b.id === 'PETTY').map((b) => ({ value: b.id, label: b.name })) } },
}
