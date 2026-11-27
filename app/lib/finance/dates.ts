/** Calendar helpers on local "YYYY-MM-DD" days. The financial year runs 1 April – 31 March. */

const p2 = (n: number) => String(n).padStart(2, '0')
export const dayOf = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
export const toDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}
export const today = () => dayOf(new Date())
export const addDays = (day: string, n: number) => {
  const d = toDate(day)
  d.setDate(d.getDate() + n)
  return dayOf(d)
}
export const addMonths = (day: string, n: number) => {
  const d = toDate(day)
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d.getDate(), last))
  return dayOf(target)
}
export const diffDays = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86400000)
export const monthKey = (day: string) => day.slice(0, 7)
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`
export const monthEnd = (day: string) => {
  const d = toDate(day)
  return dayOf(new Date(d.getFullYear(), d.getMonth() + 1, 0))
}
export const minDay = (a: string, b: string) => (a < b ? a : b)
export const maxDay = (a: string, b: string) => (a > b ? a : b)
export const weekday = (day: string) => toDate(day).getDay()

/** Start of the financial year (1 April) that contains `day`. */
export function fyStart(day: string) {
  const y = Number(day.slice(0, 4))
  const m = Number(day.slice(5, 7))
  return `${m >= 4 ? y : y - 1}-04-01`
}
export const fyEnd = (day: string) => addDays(addMonths(fyStart(day), 12), -1)
/** "2026/27" */
export function fyLabel(day: string) {
  const y = Number(fyStart(day).slice(0, 4))
  return `${y}/${String((y + 1) % 100).padStart(2, '0')}`
}

export function eachDay(from: string, to: string) {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}
export function eachMonth(from: string, to: string) {
  const out: string[] = []
  for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) out.push(monthKey(m))
  return out
}

export interface DayRange { from: string; to: string }
export type PresetId = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'quarter' | 'year' | 'fy' | 'lastFy' | 'custom'
export const PRESETS: { id: PresetId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'quarter', label: 'This Quarter' },
  { id: 'year', label: 'This Year' },
  { id: 'custom', label: 'Custom' },
]

export function presetRange(id: PresetId, now = today()): DayRange {
  switch (id) {
    case 'today': return { from: now, to: now }
    case 'yesterday': { const y = addDays(now, -1); return { from: y, to: y } }
    case 'week': { const wd = (weekday(now) + 6) % 7; return { from: addDays(now, -wd), to: now } } // Monday start
    case 'month': return { from: monthStart(now), to: now }
    case 'lastMonth': { const s = addMonths(monthStart(now), -1); return { from: s, to: monthEnd(s) } }
    case 'quarter': {
      // Financial quarters: Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar.
      const m = Number(now.slice(5, 7))
      const qStartMonth = [1, 4, 7, 10].filter((q) => q <= m).pop()!
      return { from: `${now.slice(0, 4)}-${p2(qStartMonth)}-01`, to: now }
    }
    case 'year': return { from: `${now.slice(0, 4)}-01-01`, to: now }
    case 'fy': return { from: fyStart(now), to: now }
    case 'lastFy': { const s = addMonths(fyStart(now), -12); return { from: s, to: addDays(fyStart(now), -1) } }
    default: return { from: monthStart(now), to: now }
  }
}

/** The comparison period: the same span one period earlier (months / quarters / years shift by calendar). */
export function previousRange(r: DayRange, preset: PresetId): DayRange {
  if (preset === 'month' || preset === 'lastMonth') return { from: addMonths(r.from, -1), to: addMonths(r.to, -1) }
  if (preset === 'quarter') return { from: addMonths(r.from, -3), to: addMonths(r.to, -3) }
  if (preset === 'year' || preset === 'fy' || preset === 'lastFy') return { from: addMonths(r.from, -12), to: addMonths(r.to, -12) }
  const len = diffDays(r.from, r.to) + 1
  return { from: addDays(r.from, -len), to: addDays(r.to, -len) }
}

export type Bucket = 'hour' | 'day' | 'week' | 'month'
export function bucketFor(r: DayRange): Bucket {
  const n = diffDays(r.from, r.to) + 1
  if (n <= 1) return 'hour'
  if (n <= 45) return 'day'
  if (n <= 120) return 'week'
  return 'month'
}
