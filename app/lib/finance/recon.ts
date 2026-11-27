import type { ReconItem, ReconSet, ReconStatus } from '~/types/finance'
import { diffDays } from './dates'
import { r2 } from './format'

/**
 * Reconciliation matching (simulated). Rules, in order:
 *  1. same amount + same reference (or reference in the statement text), within 3 days → Matched
 *  2. same amount within 2 days → Matched
 *  3. same reference, different amount → Partially Matched (Amount Difference)
 *  4. a second statement line repeating a matched line → Discrepancy Detected (Duplicate)
 *  5. gateway sales older than 2 days with no settlement line → Discrepancy Detected (Missing Settlement)
 *  everything else → Unmatched
 */
let seq = 0
const newMatch = () => `M-${String(++seq).padStart(4, '0')}`
const open = (i: ReconItem) => i.status !== 'Matched' && i.status !== 'Partially Matched'
const refHit = (a: ReconItem, b: ReconItem) => a.reference === b.reference || b.description.includes(a.reference) || a.description.includes(b.reference)

export function autoMatch(set: ReconSet, today: string) {
  let matched = 0
  const ext = set.external
  const pair = (a: ReconItem, b: ReconItem, status: ReconStatus, flag: ReconItem['flag'] = null) => {
    const id = newMatch()
    for (const x of [a, b]) {
      x.status = status
      x.matchId = id
      x.flag = flag
    }
    matched++
  }
  for (const a of set.internal.filter(open)) {
    const b = ext.find((e) => open(e) && Math.abs(e.amount - a.amount) < 0.01 && refHit(a, e) && Math.abs(diffDays(a.day, e.day)) <= 3)
    if (b) pair(a, b, 'Matched')
  }
  for (const a of set.internal.filter(open)) {
    const b = ext.find((e) => open(e) && !e.flag && Math.abs(e.amount - a.amount) < 0.01 && Math.abs(diffDays(a.day, e.day)) <= 2 && !ext.some((o) => o !== e && o.status === 'Matched' && o.reference === e.reference))
    if (b) pair(a, b, 'Matched')
  }
  for (const a of set.internal.filter(open)) {
    const b = ext.find((e) => open(e) && refHit(a, e) && Math.abs(e.amount - a.amount) >= 0.01 && Math.abs(e.amount - a.amount) <= Math.max(5000, Math.abs(a.amount) * 0.05))
    if (b) pair(a, b, 'Partially Matched', 'Amount Difference')
  }
  for (const e of ext.filter(open)) {
    if (ext.some((o) => o !== e && o.matchId && o.reference === e.reference && Math.abs(o.amount - e.amount) < 0.01)) {
      e.status = 'Discrepancy Detected'
      e.flag = 'Duplicate'
    }
  }
  for (const a of set.internal.filter(open)) {
    if (set.source === 'Payment Gateway' && diffDays(a.day, today) > 2) {
      a.status = 'Discrepancy Detected'
      a.flag = 'Missing Settlement'
    } else a.status = 'Unmatched'
  }
  for (const e of ext.filter(open)) if (e.status !== 'Discrepancy Detected') e.status = 'Unmatched'
  return matched
}

/** Match selected items manually; equal totals → Matched, otherwise Partially Matched with the difference. */
export function manualMatch(set: ReconSet, internalIds: string[], externalIds: string[]) {
  const a = set.internal.filter((i) => internalIds.includes(i.id))
  const b = set.external.filter((i) => externalIds.includes(i.id))
  const diff = r2(a.reduce((s, i) => s + i.amount, 0) - b.reduce((s, i) => s + i.amount, 0))
  const id = newMatch()
  const status: ReconStatus = Math.abs(diff) < 0.01 ? 'Matched' : 'Partially Matched'
  for (const x of [...a, ...b]) {
    x.status = status
    x.matchId = id
    x.flag = status === 'Matched' ? null : 'Amount Difference'
  }
  return { status, diff }
}
export function unmatch(set: ReconSet, ids: string[]) {
  const all = [...set.internal, ...set.external]
  const groups = new Set(all.filter((i) => ids.includes(i.id) && i.matchId).map((i) => i.matchId))
  for (const x of all) {
    if (ids.includes(x.id) || (x.matchId && groups.has(x.matchId))) {
      x.status = 'Pending Review'
      x.matchId = null
      x.flag = null
    }
  }
}
export function reconSummary(set: ReconSet) {
  const count = (list: ReconItem[], s: ReconStatus) => list.filter((i) => i.status === s).length
  const statuses: ReconStatus[] = ['Matched', 'Partially Matched', 'Unmatched', 'Pending Review', 'Discrepancy Detected']
  const sum = (list: ReconItem[]) => r2(list.reduce((s, i) => s + i.amount, 0))
  const openInt = set.internal.filter((i) => i.status !== 'Matched')
  const openExt = set.external.filter((i) => i.status !== 'Matched')
  return {
    internal: Object.fromEntries(statuses.map((s) => [s, count(set.internal, s)])) as Record<ReconStatus, number>,
    external: Object.fromEntries(statuses.map((s) => [s, count(set.external, s)])) as Record<ReconStatus, number>,
    bookTotal: sum(set.internal),
    statementTotal: sum(set.external),
    difference: r2(sum(set.internal) - sum(set.external)),
    openInternal: sum(openInt),
    openExternal: sum(openExt),
    matched: set.internal.filter((i) => i.status === 'Matched').length,
    unmatched: openInt.length + openExt.length,
  }
}
