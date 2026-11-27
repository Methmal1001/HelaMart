/** Formatting for the finance portal. Amounts are LKR rupees (not cents). */

const nf2 = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat('en-LK', { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat('en-LK', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Rounds to cents, avoiding floating-point drift in sums. */
export const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

/** "LKR 125,000.00"; negatives as "−LKR 1,250.00". */
export function money(v: number, currency = 'LKR') {
  const n = r2(v)
  return `${n < 0 ? '−' : ''}${currency} ${nf2.format(Math.abs(n))}`
}
/** Accounting style for statements: "125,000.00", negatives in brackets "(1,250.00)", zero as "–". */
export function acct(v: number) {
  const n = r2(v)
  if (n === 0) return '–'
  return n < 0 ? `(${nf2.format(-n)})` : nf2.format(n)
}
/** Short form for KPI subtitles and chart axes: "LKR 12.4M", "LKR 845.2K". */
export function moneyShort(v: number, currency = 'LKR') {
  const a = Math.abs(v)
  const s = v < 0 ? '−' : ''
  if (a >= 1e9) return `${s}${currency} ${nf1.format(a / 1e9)}B`
  if (a >= 1e6) return `${s}${currency} ${nf1.format(a / 1e6)}M`
  if (a >= 1e3) return `${s}${currency} ${nf1.format(a / 1e3)}K`
  return `${s}${currency} ${nf0.format(a)}`
}
/** Axis tick without currency: "12.4M". */
export function compact(v: number) {
  return moneyShort(v, '').trim()
}
export const num = (v: number) => nf0.format(v)
export const pct = (v: number, digits = 1) => `${(Number.isFinite(v) ? v : 0).toFixed(digits)}%`
/** "+4.2%" / "−3.1%" for period-over-period change. */
export function change(v: number | null) {
  if (v === null || !Number.isFinite(v)) return 'n/a'
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
}
export function changePct(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0
  return ((cur - prev) / Math.abs(prev)) * 100
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "27 Nov 2026" from "2026-11-27". */
export function fdate(day: string | null | undefined) {
  if (!day) return '—'
  const [y, m, d] = day.slice(0, 10).split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}
/** "27 Nov 2026, 14:05" from a timestamp. */
export function fdatetime(ts: number) {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`
}
export function fmonth(key: string) {
  const [y, m] = key.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
}
export const monthName = (i: number) => MONTHS[((i % 12) + 12) % 12]!
