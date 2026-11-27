import type { Expense } from '~/types/finance'
import { addDays, diffDays, eachMonth, monthEnd } from '~/lib/finance/dates'
import { r2 } from '~/lib/finance/format'
import { rng } from '~/lib/finance/rng'
import { BRANCHES, EXPENSE_CATEGORIES, FIN_USERS } from './master'

/**
 * Operating expenses. Product purchasing is not here (it is inventory, through Accounts Payable);
 * payment-gateway and bank charges are added as read-only system expenses once payments and bank data exist.
 */

interface Template { category: string; vendor: string; description: string; base: number; day: number; branch?: string; vat?: boolean; method?: Expense['method']; jitter?: number; months?: number[] }

const BRANCH_SHARE: Record<string, number> = { COL: 1.35, NUG: 0.95, KAN: 0.9, NEG: 0.8 }

function templates(): Template[] {
  const t: Template[] = []
  for (const b of BRANCHES) {
    const k = BRANCH_SHARE[b.id]!
    t.push({ category: 'Employee Salaries', vendor: `Payroll – ${b.name}`, description: `Store team salaries – ${b.name}`, base: 215000 * k, day: 25, branch: b.id, jitter: 0.01 })
    t.push({ category: 'Rent', vendor: `Property owner – ${b.city}`, description: `Monthly rent – ${b.name}`, base: 84000 * k, day: 1, branch: b.id, jitter: 0 })
    t.push({ category: 'Electricity and Water', vendor: 'Electricity utility', description: `Electricity bill – ${b.name}`, base: 52000 * k, day: 9, branch: b.id, jitter: 0.12 })
    t.push({ category: 'Electricity and Water', vendor: 'Water board', description: `Water bill – ${b.name}`, base: 6500 * k, day: 12, branch: b.id, jitter: 0.15 })
  }
  t.push(
    { category: 'Employee Salaries', vendor: 'Payroll – Head office', description: 'Head office & delivery team salaries', base: 300000, day: 25, branch: 'COL', jitter: 0.01 },
    { category: 'Delivery and Transportation', vendor: 'Fuel card – Lanka Fuel Services', description: 'Delivery fleet fuel', base: 118000, day: 28, vat: false, jitter: 0.12 },
    { category: 'Delivery and Transportation', vendor: 'Rapid Wheels Auto Care', description: 'Delivery vehicle servicing', base: 36000, day: 15, vat: true, jitter: 0.35 },
    { category: 'Delivery and Transportation', vendor: 'SwiftRun Courier (3PL)', description: 'Peak-day overflow deliveries', base: 42000, day: 20, vat: true, jitter: 0.3 },
    { category: 'Warehouse Expenses', vendor: 'ColdChain Storage Services', description: 'Cold-room storage – Peliyagoda', base: 68000, day: 5, vat: true, jitter: 0.05 },
    { category: 'Warehouse Expenses', vendor: 'SafeGuard Security Services', description: 'Warehouse security', base: 39000, day: 5, vat: true, jitter: 0 },
    { category: 'Internet and Communication', vendor: 'FibreLink Broadband', description: 'Fibre internet – all branches', base: 26400, day: 3, vat: true, jitter: 0 },
    { category: 'Internet and Communication', vendor: 'Mobile network – corporate plan', description: 'Staff & rider mobile data', base: 14800, day: 3, vat: true, jitter: 0.08 },
    { category: 'Marketing and Advertising', vendor: 'Social media ads', description: 'Online advertising campaign', base: 72000, day: 7, vat: false, method: 'Card', jitter: 0.25 },
    { category: 'Marketing and Advertising', vendor: 'PrintHub Lanka', description: 'Flyers & in-store posters', base: 38000, day: 18, vat: true, jitter: 0.3 },
    { category: 'Packaging', vendor: 'PackRight Packaging Solutions', description: 'Paper bags & cold-chain boxes', base: 64000, day: 10, vat: true, jitter: 0.15 },
    { category: 'Packaging', vendor: 'EcoWrap Lanka', description: 'Produce trays & cling film', base: 27000, day: 22, vat: true, jitter: 0.2 },
    { category: 'Maintenance', vendor: 'CoolTech Refrigeration', description: 'Chiller & freezer maintenance', base: 41000, day: 14, vat: true, jitter: 0.4 },
    { category: 'Maintenance', vendor: 'BuildFix Services', description: 'Store repairs & cleaning', base: 26000, day: 21, vat: false, jitter: 0.4 },
    { category: 'Administrative Expenses', vendor: 'OfficeMart Stationery', description: 'Stationery & printing', base: 11500, day: 8, vat: true, method: 'Petty Cash', jitter: 0.3 },
    { category: 'Administrative Expenses', vendor: 'Accounting software subscription', description: 'Accounting & payroll software', base: 18500, day: 2, vat: false, method: 'Card', jitter: 0 },
    { category: 'Administrative Expenses', vendor: 'Ledger & Co. Chartered Accountants', description: 'Statutory audit fee (instalment)', base: 85000, day: 30, vat: true, months: [5, 10] },
    { category: 'Other Operational Expenses', vendor: 'Pest Control Lanka', description: 'Pest control – all stores', base: 18000, day: 16, vat: true, jitter: 0.1 },
    { category: 'Other Operational Expenses', vendor: 'Sundry', description: 'Staff refreshments & sundries', base: 9500, day: 26, method: 'Petty Cash', jitter: 0.4 },
  )
  return t
}

export function generateExpenses(start: string, end: string, vatRate: number): Expense[] {
  const out: Expense[] = []
  let seq = 0
  const officers = FIN_USERS.filter((u) => u.role === 'Finance Officer')
  const approvers = FIN_USERS.filter((u) => u.role !== 'Finance Officer')
  for (const mk of eachMonth(start, end)) {
    const r = rng(`exp-${mk}`)
    const month = Number(mk.slice(5, 7))
    const years = (Number(mk.slice(0, 4)) - Number(start.slice(0, 4))) + month / 12
    const growth = 1 + 0.06 * years
    const season = month === 4 || month === 12 ? 1.25 : 1
    for (const tp of templates()) {
      if (tp.months && !tp.months.includes(month)) continue
      const last = Number(monthEnd(`${mk}-01`).slice(8, 10))
      const day = `${mk}-${String(Math.min(tp.day, last)).padStart(2, '0')}`
      if (day < start || day > end) continue
      seq++
      const mkt = tp.category === 'Marketing and Advertising' || tp.category === 'Packaging' ? season : 1
      const amount = r2(Math.round(tp.base * growth * mkt * (1 + (tp.jitter ?? 0.1) * (r.next() * 2 - 1))))
      const tax = tp.vat ? r2(amount * (vatRate / 100)) : 0
      const age = diffDays(day, end)
      const method = tp.method ?? (tp.category === 'Employee Salaries' || tp.category === 'Rent' ? 'Bank Transfer' : r.chance(0.12) ? 'Cheque' : 'Bank Transfer')
      let status: Expense['status'] = 'Paid'
      let paidDay: string | null = tp.category === 'Employee Salaries' || method === 'Card' || method === 'Petty Cash' ? day : addDays(day, r.int(2, 12))
      if (paidDay > end) paidDay = null
      if (!paidDay) status = 'Approved'
      if (age <= 8 && tp.category !== 'Employee Salaries' && tp.category !== 'Rent' && r.chance(0.45)) {
        status = 'Pending'
        paidDay = null
      }
      out.push({
        id: `EXP-${String(10000 + seq)}`, day, category: tp.category, vendor: tp.vendor, description: tp.description,
        department: EXPENSE_CATEGORIES.find((c) => c.name === tp.category)!.department, branch: tp.branch ?? 'HO',
        amount, tax, total: r2(amount + tax), method, status, paidDay,
        recurring: !tp.months && (tp.jitter ?? 0.1) <= 0.15,
        attachments: tp.category === 'Employee Salaries' ? ['payroll-summary.pdf'] : r.chance(0.8) ? [`${tp.vendor.split(' ')[0]!.toLowerCase()}-invoice-${mk}.pdf`] : [],
        submittedBy: r.pick(officers).name, approvedBy: status === 'Pending' ? null : r.pick(approvers).name, rejectionReason: null, system: false,
      })
    }
    // A few one-off and rejected claims.
    if (r.chance(0.7)) {
      const day = `${mk}-${String(r.int(3, 26)).padStart(2, '0')}`
      if (day >= start && day <= end) {
        seq++
        const rejected = r.chance(0.35)
        const amount = r2(r.int(8, 60) * 500)
        out.push({
          id: `EXP-${String(10000 + seq)}`, day, category: r.pick(['Other Operational Expenses', 'Administrative Expenses', 'Maintenance', 'Marketing and Advertising']),
          vendor: r.pick(['Community event sponsorship', 'Emergency plumbing', 'Staff training workshop', 'Signage repairs']), description: 'One-off claim',
          department: r.pick(['Store Operations', 'Marketing', 'Administration']), branch: r.pick(BRANCHES).id, amount, tax: 0, total: amount,
          method: 'Bank Transfer', status: rejected ? 'Rejected' : diffDays(day, end) < 6 ? 'Pending' : 'Paid', paidDay: rejected || diffDays(day, end) < 6 ? null : addDays(day, 3) <= end ? addDays(day, 3) : null,
          recurring: false, attachments: rejected ? [] : ['receipt.jpg'], submittedBy: r.pick(officers).name,
          approvedBy: rejected ? r.pick(approvers).name : null, rejectionReason: rejected ? r.pick(['No supporting invoice attached', 'Not within the approved budget', 'Duplicate claim']) : null, system: false,
        })
        const last = out[out.length - 1]!
        if (last.status === 'Paid' && !last.paidDay) last.status = 'Approved'
        if (last.status === 'Paid') last.approvedBy = r.pick(approvers).name
      }
    }
  }
  return out.sort((a, b) => b.day.localeCompare(a.day))
}
