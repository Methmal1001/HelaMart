import type { Account, Journal, JournalLine } from '~/types/finance'
import { ACCOUNTS, POSTING_ACCOUNTS } from '~/data/finance/master'
import { addDays, bucketFor, diffDays, eachDay, fyStart, monthKey, toDate, type Bucket, type DayRange } from './dates'
import { fmonth, monthName, r2 } from './format'

/**
 * The portal's financial formulas, in one place:
 *   Net Sales        = Gross Sales − Discounts − Sales Returns
 *   Total Revenue    = Net Sales + Delivery Income + Other Income
 *   Gross Profit     = Net Sales − Cost of Goods Sold
 *   Total Expenses   = Cost of Goods Sold + Operating Expenses (incl. finance costs)
 *   Net Profit       = Total Revenue − Total Expenses
 *   Net Settlement   = Gross Payment − Gateway Fees − Refunds
 *   COD Outstanding  = Expected COD − Collected COD
 *   Cash Flow        = Cash Inflows − Cash Outflows
 * Tax collected is a liability (never revenue); refunds reduce revenue once, as sales returns.
 */

export const inRange = (day: string, r: DayRange) => day >= r.from && day <= r.to
const isDebitNormal = (a: Account) => a.type === 'Asset' || a.type === 'Expense' || a.type === 'COGS'
/** Opening balance as debit-positive. */
export const openingDr = (a: Account) => (isDebitNormal(a) ? a.opening : -a.opening)
export const CASH_ACCOUNTS = ['1010', '1011', '1012', '1020', '1030']
export const accountType = (code: string) => ACCOUNTS.find((a) => a.code === code)?.type

export type Ledgerish = { day: string; lines: JournalLine[] }
export const countsInLedger = (j: Journal) => j.status === 'Posted' || j.status === 'Reversed'

/** Day → account → (debit − credit). Built once per data change; ranges are then cheap. */
export interface LedgerIndex { days: string[]; daily: Map<string, Map<string, number>> }
export function indexLedger(entries: Ledgerish[]): LedgerIndex {
  const daily = new Map<string, Map<string, number>>()
  for (const e of entries) {
    const m = daily.get(e.day) ?? (daily.set(e.day, new Map()), daily.get(e.day)!)
    for (const l of e.lines) m.set(l.account, (m.get(l.account) ?? 0) + l.debit - l.credit)
  }
  return { days: [...daily.keys()].sort(), daily }
}

/** Σ (debit − credit) per account over a day range. */
export function totalsIn(idx: LedgerIndex, r: DayRange) {
  const out = new Map<string, number>()
  for (const d of idx.days) {
    if (d < r.from) continue
    if (d > r.to) break
    for (const [a, v] of idx.daily.get(d)!) out.set(a, (out.get(a) ?? 0) + v)
  }
  return out
}
/** Debit-positive balance of accounts at the end of `asAt` (balance-sheet accounts include the opening). */
export function balanceAt(idx: LedgerIndex, codes: string[], asAt: string) {
  let v = 0
  for (const c of codes) {
    const a = ACCOUNTS.find((x) => x.code === c)
    if (a) v += openingDr(a)
  }
  const set = new Set(codes)
  for (const d of idx.days) {
    if (d > asAt) break
    for (const [a, x] of idx.daily.get(d)!) if (set.has(a)) v += x
  }
  return r2(v)
}
/** Balance at the end of each of the given days (one pass). */
export function balanceSeries(idx: LedgerIndex, codes: string[], days: string[]) {
  const set = new Set(codes)
  let v = codes.reduce((s, c) => s + openingDr(ACCOUNTS.find((a) => a.code === c)!), 0)
  const out: number[] = []
  let i = 0
  for (const target of days) {
    while (i < idx.days.length && idx.days[i]! <= target) {
      for (const [a, x] of idx.daily.get(idx.days[i]!)!) if (set.has(a)) v += x
      i++
    }
    out.push(r2(v))
  }
  return out
}

export interface Pnl {
  grossSales: number
  discounts: number
  returns: number
  netSales: number
  delivery: number
  otherIncome: number
  totalRevenue: number
  cogs: number
  grossProfit: number
  opex: number
  financeCosts: number
  opexByAccount: { code: string; name: string; amount: number }[]
  totalExpenses: number
  netProfit: number
}
export function pnlFrom(t: Map<string, number>): Pnl {
  const cr = (c: string) => -(t.get(c) ?? 0)
  const dr = (c: string) => t.get(c) ?? 0
  const grossSales = r2(cr('4010'))
  const discounts = r2(dr('4015'))
  const returns = r2(dr('4020'))
  const netSales = r2(grossSales - discounts - returns)
  const delivery = r2(cr('4030'))
  const otherIncome = r2(cr('4090'))
  const totalRevenue = r2(netSales + delivery + otherIncome)
  const cogs = r2(dr('5010'))
  const opexByAccount = POSTING_ACCOUNTS.filter((a) => a.type === 'Expense').map((a) => ({ code: a.code, name: a.name, amount: r2(dr(a.code)) }))
  const financeCosts = r2(dr('6170'))
  const opex = r2(opexByAccount.reduce((s, a) => s + a.amount, 0))
  const totalExpenses = r2(cogs + opex)
  return { grossSales, discounts, returns, netSales, delivery, otherIncome, totalRevenue, cogs, grossProfit: r2(netSales - cogs), opex, financeCosts, opexByAccount, totalExpenses, netProfit: r2(totalRevenue - totalExpenses) }
}

// ------------------------------------------------------------------ time buckets
export interface TimeBucket { key: string; label: string; from: string; to: string; hour?: number }
export function buckets(r: DayRange, forced?: Bucket): TimeBucket[] {
  const b = forced ?? bucketFor(r)
  if (b === 'hour') return Array.from({ length: 16 }, (_, i) => ({ key: `${r.from}-${i + 7}`, label: `${String(i + 7).padStart(2, '0')}:00`, from: r.from, to: r.to, hour: i + 7 }))
  if (b === 'day') return eachDay(r.from, r.to).map((d) => ({ key: d, label: `${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)) - 1)}`, from: d, to: d }))
  if (b === 'week') {
    const out: TimeBucket[] = []
    for (let d = r.from; d <= r.to; d = addDays(d, 7)) {
      const to = addDays(d, 6) > r.to ? r.to : addDays(d, 6)
      out.push({ key: d, label: `${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)) - 1)}`, from: d, to })
    }
    return out
  }
  const out: TimeBucket[] = []
  let d = r.from
  while (d <= r.to) {
    const m = monthKey(d)
    const next = `${monthKey(addDays(`${m}-28`, 7))}-01`
    const to = addDays(next, -1) > r.to ? r.to : addDays(next, -1)
    out.push({ key: m, label: fmonth(m).replace(/ (\d\d)(\d\d)$/, " '$2"), from: d, to })
    d = next
  }
  return out
}

// ------------------------------------------------------------------ ageing
export const AGING = ['Current', '1–30 Days', '31–60 Days', '61–90 Days', 'Over 90 Days'] as const
export type AgingBucket = (typeof AGING)[number]
export function agingBucket(due: string, asAt: string): AgingBucket {
  const late = diffDays(due, asAt)
  if (late <= 0) return 'Current'
  if (late <= 30) return '1–30 Days'
  if (late <= 60) return '31–60 Days'
  if (late <= 90) return '61–90 Days'
  return 'Over 90 Days'
}
export function aging<T>(items: T[], due: (t: T) => string, amount: (t: T) => number, asAt: string) {
  const out: Record<AgingBucket, number> = { Current: 0, '1–30 Days': 0, '31–60 Days': 0, '61–90 Days': 0, 'Over 90 Days': 0 }
  for (const i of items) out[agingBucket(due(i), asAt)] += amount(i)
  for (const k of AGING) out[k] = r2(out[k])
  return out
}

// ------------------------------------------------------------------ statements (from journals)
export interface TbRow { code: string; name: string; type: Account['type']; group: string; debit: number; credit: number; balance: number }

/** Trial balance as at a day. Revenue and expense accounts show the current financial year; earlier years sit in retained earnings. */
export function trialBalance(idx: LedgerIndex, asAt: string): { rows: TbRow[]; debit: number; credit: number } {
  const fy = fyStart(asAt)
  const bs = new Map<string, number>()
  const pl = new Map<string, number>()
  let priorPl = 0
  for (const a of POSTING_ACCOUNTS) bs.set(a.code, openingDr(a))
  for (const d of idx.days) {
    if (d > asAt) break
    for (const [code, v] of idx.daily.get(d)!) {
      const t = accountType(code)
      if (t === 'Revenue' || t === 'Expense' || t === 'COGS') {
        if (d < fy) priorPl += v
        else pl.set(code, (pl.get(code) ?? 0) + v)
      } else bs.set(code, (bs.get(code) ?? 0) + v)
    }
  }
  bs.set('3200', (bs.get('3200') ?? 0) + priorPl)
  const rows: TbRow[] = POSTING_ACCOUNTS.map((a) => {
    const v = r2((a.type === 'Revenue' || a.type === 'Expense' || a.type === 'COGS' ? pl.get(a.code) : bs.get(a.code)) ?? 0)
    return { code: a.code, name: a.name, type: a.type, group: a.group, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0, balance: v }
  })
  return { rows, debit: r2(rows.reduce((s, r) => s + r.debit, 0)), credit: r2(rows.reduce((s, r) => s + r.credit, 0)) }
}

export function balanceSheet(idx: LedgerIndex, asAt: string) {
  const tb = trialBalance(idx, asAt)
  const by = (pred: (r: TbRow) => boolean, sign: 1 | -1) => tb.rows.filter(pred).map((r) => ({ code: r.code, name: r.name, amount: r2(sign * r.balance) }))
  const currentAssets = by((r) => r.type === 'Asset' && r.group === 'Current Assets', 1)
  const nonCurrentAssets = by((r) => r.type === 'Asset' && r.group === 'Non-current Assets', 1)
  const currentLiabilities = by((r) => r.type === 'Liability' && r.group === 'Current Liabilities', -1)
  const nonCurrentLiabilities = by((r) => r.type === 'Liability' && r.group === 'Non-current Liabilities', -1)
  const profit = r2(-tb.rows.filter((r) => r.type === 'Revenue' || r.type === 'Expense' || r.type === 'COGS').reduce((s, r) => s + r.balance, 0))
  const equity = [...by((r) => r.type === 'Equity', -1), { code: 'CYP', name: 'Profit for the year to date', amount: profit }]
  const sum = (l: { amount: number }[]) => r2(l.reduce((s, x) => s + x.amount, 0))
  const totalAssets = r2(sum(currentAssets) + sum(nonCurrentAssets))
  const totalLiabilities = r2(sum(currentLiabilities) + sum(nonCurrentLiabilities))
  return { currentAssets, nonCurrentAssets, currentLiabilities, nonCurrentLiabilities, equity, totalAssets, totalLiabilities, totalEquity: sum(equity), sum }
}

/** Indirect-method cash flow statement for a period. Δcash = profit + Σ(−Δ non-cash balance-sheet accounts). */
export function cashFlowStatement(idx: LedgerIndex, r: DayRange) {
  const t = totalsIn(idx, r)
  const p = pnlFrom(t)
  const lines = (flow: Account['flow']) =>
    POSTING_ACCOUNTS.filter((a) => a.flow === flow).map((a) => ({ code: a.code, name: a.name, amount: r2(-(t.get(a.code) ?? 0)) })).filter((l) => l.amount !== 0)
  const label = (l: { code: string; name: string; amount: number }) => {
    const a = ACCOUNTS.find((x) => x.code === l.code)!
    if (a.flow === 'depreciation') return 'Add back: depreciation'
    const inc = a.type === 'Asset' ? l.amount < 0 : l.amount > 0
    return `${inc ? 'Increase' : 'Decrease'} in ${a.name}`
  }
  const operating = [...lines('depreciation'), ...lines('operating')].map((l) => ({ ...l, label: label(l) }))
  const investing = lines('investing').map((l) => ({ ...l, label: l.amount < 0 ? `Purchase of ${ACCOUNTS.find((a) => a.code === l.code)!.name}` : `Disposal of ${ACCOUNTS.find((a) => a.code === l.code)!.name}` }))
  const financing = lines('financing').map((l) => ({ ...l, label: l.code === '2510' ? (l.amount < 0 ? 'Repayment of term loan' : 'Proceeds from term loan') : l.code === '3300' ? 'Dividends paid' : l.code === '3100' ? 'Issue of share capital' : ACCOUNTS.find((a) => a.code === l.code)!.name }))
  const sum = (l: { amount: number }[]) => r2(l.reduce((s, x) => s + x.amount, 0))
  const netOperating = r2(p.netProfit + sum(operating))
  const netInvesting = sum(investing)
  const netFinancing = sum(financing)
  const opening = balanceAt(idx, CASH_ACCOUNTS, addDays(r.from, -1))
  const closing = balanceAt(idx, CASH_ACCOUNTS, r.to)
  return { profit: p.netProfit, operating, investing, financing, netOperating, netInvesting, netFinancing, netChange: r2(netOperating + netInvesting + netFinancing), opening, closing }
}

export function equityStatement(idx: LedgerIndex, r: DayRange) {
  const before = addDays(r.from, -1)
  const tbOpen = trialBalance(idx, before)
  const fyNow = fyStart(r.from)
  // Equity at the start: share capital, retained earnings (incl. closed years) and the year-to-date profit before `from`.
  const open = (code: string) => -(tbOpen.rows.find((x) => x.code === code)?.balance ?? 0)
  const ytdBefore = fyStart(before) === fyNow ? -tbOpen.rows.filter((x) => x.type === 'Revenue' || x.type === 'Expense' || x.type === 'COGS').reduce((s, x) => s + x.balance, 0) : 0
  const priorClosedIntoRe = fyStart(before) !== fyNow ? -tbOpen.rows.filter((x) => x.type === 'Revenue' || x.type === 'Expense' || x.type === 'COGS').reduce((s, x) => s + x.balance, 0) : 0
  const t = totalsIn(idx, r)
  const profit = pnlFrom(t).netProfit
  const dividends = r2(t.get('3300') ?? 0)
  const issued = r2(-(t.get('3100') ?? 0))
  const sc0 = r2(open('3100'))
  const re0 = r2(open('3200') + ytdBefore + priorClosedIntoRe)
  const div0 = r2(-open('3300'))
  return {
    rows: [
      { label: 'Balance at start of period', share: sc0, retained: r2(re0 - div0), total: r2(sc0 + re0 - div0) },
      { label: 'Profit for the period', share: 0, retained: profit, total: profit },
      { label: 'Issue of share capital', share: issued, retained: 0, total: issued },
      { label: 'Dividends paid', share: 0, retained: -dividends, total: -dividends },
    ],
    closing: { share: r2(sc0 + issued), retained: r2(re0 - div0 + profit - dividends), total: r2(sc0 + issued + re0 - div0 + profit - dividends) },
  }
}

export const dayLabel = (d: string) => toDate(d).toLocaleDateString('en-LK', { weekday: 'short', day: 'numeric', month: 'short' })
