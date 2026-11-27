import type { Account, BankAccount, Branch, Category, Customer, DeliveryAgent, FinRole, Product, Supplier, TaxCategory } from '~/types/finance'
import { rng } from '~/lib/finance/rng'

/** Fictional master data for the finance portal. No real banks, gateways or companies. */

export const COMPANY = {
  name: 'HelaMart (Pvt) Ltd',
  short: 'HelaMart',
  regNo: 'PV 00123456',
  vatNo: '123456789-7000',
  address: 'No. 42, Galle Road, Colombo 03, Sri Lanka',
  currency: 'LKR',
}

export const BRANCHES: Branch[] = [
  { id: 'COL', name: 'Colombo 07 (Flagship)', city: 'Colombo', weight: 0.38 },
  { id: 'NUG', name: 'Nugegoda', city: 'Nugegoda', weight: 0.24 },
  { id: 'KAN', name: 'Kandy', city: 'Kandy', weight: 0.21 },
  { id: 'NEG', name: 'Negombo', city: 'Negombo', weight: 0.17 },
]
export const branchName = (id: string) => BRANCHES.find((b) => b.id === id)?.name ?? id

export const CATEGORIES: Category[] = [
  { id: 0, name: 'Fresh Produce', costRatio: 0.685, vat: 'Exempt', min: 450, max: 3200, weight: 14 },
  { id: 1, name: 'Dairy & Eggs', costRatio: 0.755, vat: 'Exempt', min: 380, max: 2600, weight: 11 },
  { id: 2, name: 'Meat & Seafood', costRatio: 0.715, vat: 'Exempt', min: 1200, max: 6800, weight: 9 },
  { id: 3, name: 'Bakery', costRatio: 0.605, vat: 'Standard', min: 250, max: 1800, weight: 7 },
  { id: 4, name: 'Beverages', costRatio: 0.725, vat: 'Standard', min: 300, max: 3600, weight: 10 },
  { id: 5, name: 'Snacks & Confectionery', costRatio: 0.655, vat: 'Standard', min: 250, max: 2400, weight: 8 },
  { id: 6, name: 'Rice, Grains & Pulses', costRatio: 0.825, vat: 'Exempt', min: 900, max: 5200, weight: 12 },
  { id: 7, name: 'Spices & Condiments', costRatio: 0.635, vat: 'Standard', min: 220, max: 1900, weight: 6 },
  { id: 8, name: 'Household & Cleaning', costRatio: 0.695, vat: 'Standard', min: 450, max: 4200, weight: 8 },
  { id: 9, name: 'Personal Care', costRatio: 0.665, vat: 'Standard', min: 400, max: 3800, weight: 7 },
  { id: 10, name: 'Frozen Foods', costRatio: 0.705, vat: 'Standard', min: 650, max: 4200, weight: 5 },
  { id: 11, name: 'Baby Care', costRatio: 0.765, vat: 'Standard', min: 900, max: 6500, weight: 3 },
]

const PRODUCT_NAMES: string[][] = [
  ['Carrots 1kg', 'Leeks 500g', 'Bananas (Ambul) 1kg', 'Red Onions 1kg', 'Potatoes 2kg', 'Papaya (each)'],
  ['Fresh Milk 1L', 'Set Curd 1L', 'Farm Eggs (10)', 'Cheddar Cheese 200g', 'Butter 200g', 'Yoghurt 6-pack'],
  ['Chicken Curry Cut 1kg', 'Seer Fish 500g', 'Prawns 500g', 'Beef Cubes 500g', 'Chicken Breast 1kg'],
  ['Sandwich Bread 450g', 'Kimbula Bun (6)', 'Butter Cake 500g', 'Seeni Sambol Bun (4)'],
  ['Ceylon BOP Tea 400g', 'King Coconut Water 6-pack', 'Ginger Beer 1.5L', 'Instant Coffee 100g', 'Mineral Water 5L'],
  ['Chocolate Biscuits 400g', 'Cassava Chips 200g', 'Kokis Pack 250g', 'Milk Toffee 300g'],
  ['Keeri Samba Rice 5kg', 'Red Raw Rice 5kg', 'Mysore Dhal 1kg', 'Green Gram 1kg', 'Wheat Flour 2kg'],
  ['Roasted Curry Powder 250g', 'Chilli Pieces 200g', 'Cinnamon Sticks 100g', 'Coconut Oil 1L'],
  ['Dishwash Liquid 1L', 'Laundry Powder 2kg', 'Floor Cleaner 1L', 'Toilet Tissue 10-roll'],
  ['Herbal Soap (4)', 'Toothpaste 120g', 'Shampoo 400ml', 'Body Lotion 400ml'],
  ['Frozen Fish Fingers 400g', 'Frozen Chicken Sausages 500g', 'Ice Cream 2L', 'Frozen Mixed Veg 1kg'],
  ['Baby Diapers (40)', 'Baby Wipes (3-pack)', 'Infant Cereal 400g'],
]
export const PRODUCTS: Product[] = (() => {
  const out: Product[] = []
  const r = rng('products')
  PRODUCT_NAMES.forEach((names, cat) => {
    const c = CATEGORIES[cat]!
    for (const name of names) out.push({ id: out.length, cat, name, price: Math.round(r.range(c.min * 0.5, c.max * 0.6) / 10) * 10 })
  })
  return out
})()

const FIRST = ['Nimal', 'Kavindi', 'Amal', 'Shanika', 'Ruwan', 'Tharushi', 'Chamara', 'Dilani', 'Sajith', 'Ishara', 'Pradeep', 'Nadeeka', 'Kasun', 'Hiruni', 'Mahesh', 'Sachini', 'Lahiru', 'Anoma', 'Dinesh', 'Gayani', 'Fazal', 'Shiromi', 'Nuwan', 'Priyanka', 'Arjun', 'Malsha', 'Rizwan', 'Thilini', 'Janaka', 'Sewwandi']
const LAST = ['Perera', 'Fernando', 'Silva', 'Jayasinghe', 'Wickramasinghe', 'Bandara', 'Rajapaksha', 'Dissanayake', 'Herath', 'Gunawardena', 'Ratnayake', 'Mendis', 'Kumara', 'Weerasinghe', 'Abeysekera', 'Nawaz', 'Thambiah', 'Senaratne']
const B2B = [
  'Lagoon View Hotel (Pvt) Ltd', 'Greenfield Montessori', 'Harbour Tech Solutions', 'Seaside Elders Home', 'Hillcrest Boarding School',
  'Metro Office Canteens', 'Palm Grove Guest House', 'Lotus Cafe Group', 'Riverbank Hospital Canteen', 'Sunrise Garments (Pvt) Ltd',
]

export const CUSTOMERS: Customer[] = (() => {
  const r = rng('customers')
  const out: Customer[] = []
  for (let i = 0; i < 120; i++) {
    const f = r.pick(FIRST)
    const l = r.pick(LAST)
    out.push({
      id: `CUS-${String(10001 + i)}`,
      name: `${f} ${l}`,
      b2b: false,
      email: `${f}.${l}${i}@example.lk`.toLowerCase(),
      phone: `07${r.int(0, 8)} ${r.int(100, 999)} ${r.int(1000, 9999)}`,
      terms: 0,
      creditLimit: 0,
      branch: r.weighted(BRANCHES, (b) => b.weight).id,
    })
  }
  B2B.forEach((name, i) => {
    out.push({
      id: `CRP-${String(201 + i)}`,
      name,
      b2b: true,
      email: `accounts@${name.toLowerCase().replace(/\(pvt\) ltd|[^a-z]/g, '').slice(0, 14)}.example.lk`,
      phone: `011 ${r.int(200, 799)} ${r.int(1000, 9999)}`,
      terms: r.pick([14, 30, 30, 45]),
      creditLimit: r.pick([500000, 750000, 1000000, 1500000]),
      branch: r.weighted(BRANCHES, (b) => b.weight).id,
    })
  })
  return out
})()
export const customerById = (id: string) => CUSTOMERS.find((c) => c.id === id)

export const AGENTS: DeliveryAgent[] = (() => {
  const r = rng('agents')
  const names = ['Saman Kumara', 'Upul Priyantha', 'Chathura Lakmal', 'Roshan Silva', 'Mohamed Rifkan', 'Sunil Bandara', 'Kelum Dias', 'Asanka Perera', 'Thushara Nayana', 'Ravindu Jay']
  return names.map((name, i) => ({ id: `DA-${String(i + 1).padStart(2, '0')}`, name, branch: BRANCHES[i % BRANCHES.length]!.id, phone: `07${r.int(0, 8)} ${r.int(100, 999)} ${r.int(1000, 9999)}` }))
})()
export const agentName = (id: string | null) => (id ? AGENTS.find((a) => a.id === id)?.name ?? id : '—')

export const SUPPLIERS: Supplier[] = [
  ['Up-Country Fresh Farms (Pvt) Ltd', 'Fresh Produce', 14, false],
  ['Hill Country Dairies', 'Dairy & Eggs', 21, true],
  ['Ocean Catch Seafoods', 'Meat & Seafood', 14, false],
  ['Golden Crust Bakers', 'Bakery', 7, true],
  ['Island Beverages Ltd', 'Beverages', 30, true],
  ['Ceylon Snack Foods', 'Snacks & Confectionery', 30, true],
  ['Rajarata Rice Mills', 'Rice, Grains & Pulses', 30, false],
  ['Spice Garden Traders', 'Spices & Condiments', 30, true],
  ['BrightHome Distributors', 'Household & Cleaning', 45, true],
  ['CarePlus Lanka (Pvt) Ltd', 'Personal Care', 45, true],
  ['Polar Frozen Foods', 'Frozen Foods', 30, true],
  ['Little Steps Baby Care', 'Baby Care', 45, true],
].map(([name, category, terms, vat], i) => {
  const r = rng(`sup${i}`)
  const slug = String(name).toLowerCase().replace(/\(pvt\) ltd|[^a-z]/g, '').slice(0, 12)
  return {
    id: `SUP-${String(i + 1).padStart(3, '0')}`,
    name: String(name),
    category: String(category),
    contact: `${r.pick(FIRST)} ${r.pick(LAST)}`,
    phone: `011 ${r.int(200, 799)} ${r.int(1000, 9999)}`,
    email: `finance@${slug}.example.lk`,
    terms: Number(terms),
    vatNo: vat ? `${r.int(100000000, 999999999)}-7000` : '—',
    vatRegistered: Boolean(vat),
    bank: `${r.pick(['Hela Commercial Bank', 'Lotus Savings Bank', 'Island Merchant Bank'])} •••• ${r.int(1000, 9999)}`,
    rating: r.int(3, 5),
  }
})
export const supplierById = (id: string) => SUPPLIERS.find((s) => s.id === id)

export const BANK_ACCOUNTS: BankAccount[] = [
  { id: 'BA-01', bank: 'Hela Commercial Bank', name: 'Main Operating Account', number: '•••• •••• 4821', type: 'Current', branch: 'Colombo 03', glCode: '1010', opening: 6500000, overdraft: 2000000, color: '#2B5CB8' },
  { id: 'BA-02', bank: 'Lotus Savings Bank', name: 'Reserve Savings Account', number: '•••• •••• 7730', type: 'Savings', branch: 'Kollupitiya', glCode: '1011', opening: 10000000, overdraft: 0, color: '#0E9384' },
  { id: 'BA-03', bank: 'Island Merchant Bank', name: 'Supplier Payments Account', number: '•••• •••• 1290', type: 'Current', branch: 'Colombo 01', glCode: '1012', opening: 2500000, overdraft: 0, color: '#8A63C9' },
  { id: 'CASH', bank: 'Store cash registers', name: 'Cash in Hand – Stores', number: '4 registers', type: 'Cash', branch: 'All branches', glCode: '1020', opening: 300000, overdraft: 0, color: '#D08A1E' },
  { id: 'PETTY', bank: 'Head office', name: 'Petty Cash', number: 'Imprest LKR 50,000', type: 'Cash', branch: 'Colombo 03', glCode: '1030', opening: 50000, overdraft: 0, color: '#C2507A' },
]
export const bankById = (id: string) => BANK_ACCOUNTS.find((b) => b.id === id)

export const GATEWAYS = [
  { id: 'CeyPay IPG', rate: 0.0275, fixed: 0, share: 0.6 },
  { id: 'IslandPay Checkout', rate: 0.025, fixed: 15, share: 0.4 },
]
export const POS_GATEWAY = { id: 'HCB POS Terminal', rate: 0.018, fixed: 0 }

/** Chart of accounts. Header accounts (no postings) group the ones under them. */
export const ACCOUNTS: (Account & { header?: boolean })[] = [
  { code: '1000', name: 'Current Assets', type: 'Asset', group: 'Current Assets', parent: null, opening: 0, status: 'Active', flow: 'operating', header: true },
  { code: '1010', name: 'Hela Commercial Bank – Current A/C', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 6500000, status: 'Active', flow: 'cash' },
  { code: '1011', name: 'Lotus Savings Bank – Savings A/C', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 10000000, status: 'Active', flow: 'cash' },
  { code: '1012', name: 'Island Merchant Bank – Current A/C', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 2500000, status: 'Active', flow: 'cash' },
  { code: '1020', name: 'Cash in Hand – Store Registers', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 300000, status: 'Active', flow: 'cash' },
  { code: '1030', name: 'Petty Cash', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 50000, status: 'Active', flow: 'cash' },
  { code: '1021', name: 'COD Collections in Transit', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '1110', name: 'Trade Receivables – Corporate', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '1130', name: 'Card Settlements Receivable – Online', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '1131', name: 'Card Settlements Receivable – POS', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '1150', name: 'VAT Input Tax Recoverable', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '1210', name: 'Inventory – Merchandise', type: 'Asset', group: 'Current Assets', parent: '1000', opening: 9500000, status: 'Active', flow: 'operating' },
  { code: '1500', name: 'Non-current Assets', type: 'Asset', group: 'Non-current Assets', parent: null, opening: 0, status: 'Active', flow: 'investing', header: true },
  { code: '1510', name: 'Store Equipment & Refrigeration', type: 'Asset', group: 'Non-current Assets', parent: '1500', opening: 14000000, status: 'Active', flow: 'investing' },
  { code: '1520', name: 'Delivery Vehicles', type: 'Asset', group: 'Non-current Assets', parent: '1500', opening: 9800000, status: 'Active', flow: 'investing' },
  { code: '1530', name: 'Furniture & Fittings', type: 'Asset', group: 'Non-current Assets', parent: '1500', opening: 4200000, status: 'Active', flow: 'investing' },
  { code: '1590', name: 'Accumulated Depreciation', type: 'Asset', group: 'Non-current Assets', parent: '1500', opening: -6300000, status: 'Active', flow: 'depreciation' },
  { code: '1610', name: 'Rental Deposits', type: 'Asset', group: 'Non-current Assets', parent: '1500', opening: 2400000, status: 'Active', flow: 'investing' },
  { code: '2000', name: 'Current Liabilities', type: 'Liability', group: 'Current Liabilities', parent: null, opening: 0, status: 'Active', flow: 'operating', header: true },
  { code: '2010', name: 'Trade Payables – Suppliers', type: 'Liability', group: 'Current Liabilities', parent: '2000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '2040', name: 'Customer Refunds Payable', type: 'Liability', group: 'Current Liabilities', parent: '2000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '2030', name: 'Accrued Expenses', type: 'Liability', group: 'Current Liabilities', parent: '2000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '2210', name: 'VAT Output Tax', type: 'Liability', group: 'Current Liabilities', parent: '2000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '2220', name: 'VAT Payable', type: 'Liability', group: 'Current Liabilities', parent: '2000', opening: 0, status: 'Active', flow: 'operating' },
  { code: '2500', name: 'Non-current Liabilities', type: 'Liability', group: 'Non-current Liabilities', parent: null, opening: 0, status: 'Active', flow: 'financing', header: true },
  { code: '2510', name: 'Term Loan – Hela Commercial Bank', type: 'Liability', group: 'Non-current Liabilities', parent: '2500', opening: 12000000, status: 'Active', flow: 'financing' },
  { code: '3000', name: 'Equity', type: 'Equity', group: 'Equity', parent: null, opening: 0, status: 'Active', flow: 'equity', header: true },
  { code: '3100', name: 'Share Capital', type: 'Equity', group: 'Equity', parent: '3000', opening: 30000000, status: 'Active', flow: 'financing' },
  { code: '3200', name: 'Retained Earnings', type: 'Equity', group: 'Equity', parent: '3000', opening: 10950000, status: 'Active', flow: 'equity' },
  { code: '3300', name: 'Dividends Paid', type: 'Equity', group: 'Equity', parent: '3000', opening: 0, status: 'Active', flow: 'financing' },
  { code: '4000', name: 'Revenue', type: 'Revenue', group: 'Revenue', parent: null, opening: 0, status: 'Active', flow: 'pnl', header: true },
  { code: '4010', name: 'Sales – Merchandise (Gross)', type: 'Revenue', group: 'Revenue', parent: '4000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '4015', name: 'Sales Discounts', type: 'Revenue', group: 'Revenue', parent: '4000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '4020', name: 'Sales Returns', type: 'Revenue', group: 'Revenue', parent: '4000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '4030', name: 'Delivery Income', type: 'Revenue', group: 'Revenue', parent: '4000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '4090', name: 'Interest & Other Income', type: 'Revenue', group: 'Other Income', parent: '4000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '5000', name: 'Cost of Sales', type: 'COGS', group: 'Cost of Sales', parent: null, opening: 0, status: 'Active', flow: 'pnl', header: true },
  { code: '5010', name: 'Cost of Goods Sold', type: 'COGS', group: 'Cost of Sales', parent: '5000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6000', name: 'Operating Expenses', type: 'Expense', group: 'Operating Expenses', parent: null, opening: 0, status: 'Active', flow: 'pnl', header: true },
  { code: '6010', name: 'Employee Salaries', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6020', name: 'Delivery & Transportation', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6030', name: 'Warehouse Expenses', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6040', name: 'Electricity & Water', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6050', name: 'Internet & Communication', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6060', name: 'Rent', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6070', name: 'Marketing & Advertising', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6080', name: 'Packaging', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6090', name: 'Maintenance', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6110', name: 'Payment Gateway Charges', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6120', name: 'Bank Charges', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6130', name: 'Administrative Expenses', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6140', name: 'Other Operational Expenses', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6150', name: 'Depreciation', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6170', name: 'Interest Expense', type: 'Expense', group: 'Finance Costs', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
  { code: '6190', name: 'Cash Shortages', type: 'Expense', group: 'Operating Expenses', parent: '6000', opening: 0, status: 'Active', flow: 'pnl' },
]
export const accountByCode = (code: string) => ACCOUNTS.find((a) => a.code === code)
export const accountName = (code: string) => accountByCode(code)?.name ?? code
export const POSTING_ACCOUNTS = ACCOUNTS.filter((a) => !a.header)

/** Expense categories and the account each posts to. Product purchasing goes to inventory (via payables), not to expenses. */
export const EXPENSE_CATEGORIES: { name: string; account: string; department: string; note?: string }[] = [
  { name: 'Product Purchasing', account: '1210', department: 'Procurement', note: 'Capitalised to inventory through Accounts Payable; expensed as cost of goods sold when sold.' },
  { name: 'Employee Salaries', account: '6010', department: 'Human Resources' },
  { name: 'Delivery and Transportation', account: '6020', department: 'Logistics' },
  { name: 'Warehouse Expenses', account: '6030', department: 'Logistics' },
  { name: 'Electricity and Water', account: '6040', department: 'Store Operations' },
  { name: 'Internet and Communication', account: '6050', department: 'IT' },
  { name: 'Rent', account: '6060', department: 'Administration' },
  { name: 'Marketing and Advertising', account: '6070', department: 'Marketing' },
  { name: 'Packaging', account: '6080', department: 'Store Operations' },
  { name: 'Maintenance', account: '6090', department: 'Store Operations' },
  { name: 'Payment Gateway Charges', account: '6110', department: 'Finance', note: 'Generated from card payments (deducted at settlement).' },
  { name: 'Bank Charges', account: '6120', department: 'Finance', note: 'Generated from bank statements.' },
  { name: 'Administrative Expenses', account: '6130', department: 'Administration' },
  { name: 'Other Operational Expenses', account: '6140', department: 'Store Operations' },
]
export const expenseAccount = (category: string) => EXPENSE_CATEGORIES.find((c) => c.name === category)?.account ?? '6140'
export const DEPARTMENTS = ['Store Operations', 'Logistics', 'Marketing', 'Administration', 'Human Resources', 'IT', 'Finance', 'Procurement']

export const FIN_USERS: { name: string; role: FinRole; email: string; initials: string }[] = [
  { name: 'Dilini Perera', role: 'Finance Officer', email: 'dilini.p@helamart.example', initials: 'DP' },
  { name: 'Kasun Wijesinghe', role: 'Finance Officer', email: 'kasun.w@helamart.example', initials: 'KW' },
  { name: 'Nadeesha Fernando', role: 'Finance Manager', email: 'nadeesha.f@helamart.example', initials: 'NF' },
  { name: 'Ruwan Senanayake', role: 'Finance Controller', email: 'ruwan.s@helamart.example', initials: 'RS' },
]

/** Default tax setup. Rates are settings, not constants: confirm them against current regulations before use. */
export const DEFAULT_TAX_CATEGORIES: TaxCategory[] = [
  { id: 'VAT-STD', name: 'VAT – Standard rate', rate: 18, kind: 'Standard', appliesTo: 'Bakery, beverages, snacks, spices, household, personal care, frozen, baby care' },
  { id: 'VAT-EX', name: 'VAT – Exempt supplies', rate: 0, kind: 'Exempt', appliesTo: 'Fresh produce, dairy & eggs, meat & seafood, rice, grains & pulses' },
  { id: 'VAT-ZR', name: 'VAT – Zero-rated', rate: 0, kind: 'Zero-rated', appliesTo: 'Not used (no exports)' },
]
