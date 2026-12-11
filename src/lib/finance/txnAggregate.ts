// ───────────────────────────────────────────────────────────────────────────
// Transaction aggregation — pure functions over rows from the transactions table.
// Shared by the /api/transactions route (client-fetched charts) and the
// server-side financial-data-service (spend categories + burn).
//
// Amount convention (set at import time): + = spend, − = money in
// (refund/credit/payment/deposit). Summing signed amounts nets refunds
// against spend automatically.
// ───────────────────────────────────────────────────────────────────────────

import { payOnBusinessDay } from './paydays'

/** Categories that are NOT real spend — excluded from all spend rollups. */
export const NON_SPEND_CATEGORIES = new Set(['Card Payment', 'Transfer', 'Income'])

// Different issuers name the same category differently (Amex "Restaurant",
// Chase "Food & Drink"; "Transport" vs "Transportation"), splitting one
// spend category into duplicate chart slices. Collapse to a canonical name
// at aggregation time — no DB rewrite, fixes historical rows too.
const CATEGORY_ALIASES: Record<string, string> = {
  'Restaurant': 'Food & Dining',
  'Food & Drink': 'Food & Dining',
  'Merchandise & Supplies': 'Shopping',
  'Transport': 'Transportation',
  'Utilities': 'Bills & Utilities',
  'Health & Medical': 'Health & Wellness',
  'Personal Care': 'Personal',
}

export function canonCategory(cat: string | null | undefined): string {
  const c = cat || 'Other'
  return CATEGORY_ALIASES[c] ?? c
}

/** Fixed / essential categories — used to derive a survival floor. */
const ESSENTIAL_CATEGORIES = new Set([
  'Housing', 'Taxes', 'Debt Service', 'Bills & Utilities',
  'Insurance', 'Groceries', 'Health & Wellness', 'Communications',
])

export interface TxnRow {
  transaction_date: string
  amount: number | string
  category: string | null
  merchant?: string | null
  account_name?: string | null
}

export interface CategorySpend {
  cat: string
  net: number       // net spend over the window (charges − refunds)
  count: number
}

// ── Category colors (stable palette; hash fallback for unknowns) ──
const CATEGORY_COLORS: Record<string, string> = {
  'Housing': '#6366f1',
  'Debt Service': '#be123c',
  'Taxes': '#f43f5e',
  'Restaurant': '#f59e0b',
  'Food & Dining': '#f59e0b',
  'Food & Drink': '#fbbf24',
  'Groceries': '#22c55e',
  'Merchandise & Supplies': '#8b5cf6',
  'Shopping': '#a855f7',
  'Business Services': '#0ea5e9',
  'Transportation': '#3b82f6',
  'Transport': '#3b82f6',
  'Travel': '#14b8a6',
  'Entertainment': '#f97316',
  'Communications': '#06b6d4',
  'Software & Subscriptions': '#06b6d4',
  'Utilities': '#64748b',
  'Bills & Utilities': '#64748b',
  'Insurance': '#a855f7',
  'Health & Wellness': '#ef4444',
  'Health & Medical': '#ec4899',
  'Personal': '#e879f9',
  'Personal Care': '#e879f9',
  'Fees & Adjustments': '#94a3b8',
  'Other': '#94a3b8',
}

function hashStr(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h
}

export function categoryColor(cat: string): string {
  return CATEGORY_COLORS[cat] || '#' + ((Math.abs(hashStr(cat)) % 0xffffff).toString(16).padStart(6, '0'))
}

/**
 * Fetch ALL transaction rows, paging past Supabase's 1,000-row response cap.
 * A single .select() silently truncates to an arbitrary 1,000 of the rows,
 * which corrupts every downstream aggregate.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAllTxns(supabase: any): Promise<TxnRow[]> {
  const PAGE = 1000
  const all: TxnRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('transaction_date, amount, category, merchant, account_name')
      .not('transaction_date', 'is', null)
      .order('transaction_date', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) {
      console.warn('[fetchAllTxns]', error.message)
      break
    }
    const rows = (data ?? []) as TxnRow[]
    all.push(...rows)
    if (rows.length < PAGE) break
  }
  // A CSV row whose date failed to parse must never reach the aggregates:
  // String(null) is "null", which sorts above every real date, so a single
  // dateless row corrupts maxD in computeBurn into new Date(NaN) and the
  // resulting RangeError took down the whole financial data service
  // (silently serving the hardcoded fallback on every page).
  return all.filter(r => /^\d{4}-\d{2}-\d{2}/.test(String(r.transaction_date)))
}

const num = (v: number | string) => (typeof v === 'number' ? v : parseFloat(v) || 0)
const inWindow = (d: string, since?: string, until?: string) =>
  (!since || d >= since) && (!until || d <= until)

/** Net spend per category over an optional [since, until] window (excludes non-spend). */
export function spendByCategory(rows: TxnRow[], since?: string, until?: string): CategorySpend[] {
  const map = new Map<string, { net: number; count: number }>()
  for (const r of rows) {
    const cat = canonCategory(r.category)
    if (NON_SPEND_CATEGORIES.has(cat)) continue
    const d = String(r.transaction_date).slice(0, 10)
    if (!inWindow(d, since, until)) continue
    const e = map.get(cat) ?? { net: 0, count: 0 }
    e.net += num(r.amount)
    e.count++
    map.set(cat, e)
  }
  return [...map.entries()]
    .map(([cat, v]) => ({ cat, net: Math.round(v.net * 100) / 100, count: v.count }))
    .filter(c => c.net > 0)
    .sort((a, b) => b.net - a.net)
}

/** Total real income (Income category inflows are stored negative) over a window. */
export function totalIncome(rows: TxnRow[], since?: string, until?: string): number {
  let sum = 0
  for (const r of rows) {
    if ((r.category || '') !== 'Income') continue
    const d = String(r.transaction_date).slice(0, 10)
    if (!inWindow(d, since, until)) continue
    sum += -num(r.amount)
  }
  return Math.round(sum * 100) / 100
}

/** Monthly spend stacked by category — shape consumed by SpendTrendChart. */
export function monthlyTrend(rows: TxnRow[]): {
  months: Record<string, unknown>[]
  categories: string[]
} {
  const monthMap = new Map<string, Map<string, number>>()
  const cats = new Set<string>()
  for (const r of rows) {
    const cat = canonCategory(r.category)
    if (NON_SPEND_CATEGORIES.has(cat)) continue
    const month = String(r.transaction_date).slice(0, 7)
    cats.add(cat)
    if (!monthMap.has(month)) monthMap.set(month, new Map())
    const cm = monthMap.get(month)!
    cm.set(cat, (cm.get(cat) || 0) + num(r.amount))
  }
  const months = [...monthMap.keys()].sort().map(month => {
    const cm = monthMap.get(month)!
    const entry: Record<string, unknown> = { month }
    let total = 0
    for (const [cat, amt] of cm) {
      const v = Math.round(amt * 100) / 100
      entry[cat] = v
      total += amt
    }
    entry.total = Math.round(total * 100) / 100
    return entry
  })
  return { months, categories: [...cats].sort() }
}

/**
 * Rows to leave out of the forward-looking spend average (stored in
 * financial_settings.spend_exclusions) — one-off charges, or bills that have
 * ended. The transactions themselves are kept; only the burn/runway average
 * skips them. `dates` limits a rule to those transaction dates; without it,
 * every row whose merchant contains `match` is skipped.
 */
export interface SpendExclusion { match: string; dates?: string[]; reason?: string }

export function parseSpendExclusions(raw: unknown): SpendExclusion[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((e): e is SpendExclusion =>
    !!e && typeof e === 'object' && typeof (e as SpendExclusion).match === 'string' && (e as SpendExclusion).match.trim().length > 1)
}

export function applySpendExclusions<T extends TxnRow>(rows: T[], rules: SpendExclusion[]): T[] {
  if (rules.length === 0) return rows
  const norm = rules.map(r => ({ match: r.match.toLowerCase(), dates: r.dates && r.dates.length ? new Set(r.dates) : null }))
  return rows.filter(row => {
    const m = String(row.merchant ?? '').toLowerCase()
    const d = String(row.transaction_date ?? '').slice(0, 10)
    return !norm.some(r => m.includes(r.match) && (!r.dates || r.dates.has(d)))
  })
}

export interface BurnCategory { cat: string; monthly: number; color: string }

export interface BurnAnalysis {
  hasData: boolean
  windowStart: string
  windowEnd: string
  windowDays: number
  txnCount: number         // rows inside the window — provenance for derived numbers
  monthlySpend: number     // real, from transactions over the recent window
  /** Cash out per month: living spend (Debt Service category excluded) + every debt minimum.
   *  Card/loan payments made by transfer never show up as spend, so monthlySpend alone
   *  understates what leaves checking. Set by the data service; equals monthlySpend here. */
  monthlyOutflow: number
  livingSpend?: number
  debtPayments?: number
  monthlyIncome: number    // steady-state recurring income (passed in, NOT tx-derived)
  monthlyNetBurn: number   // monthlySpend − monthlyIncome (positive = burning cash)
  byCategory: BurnCategory[]
}

export const EMPTY_BURN: BurnAnalysis = {
  hasData: false, windowStart: '', windowEnd: '', windowDays: 0, txnCount: 0,
  monthlySpend: 0, monthlyOutflow: 0, monthlyIncome: 0, monthlyNetBurn: 0, byCategory: [],
}

/**
 * Real recent burn rate from transactions.
 *
 * Spend is the actual trailing-window spend. Income is the caller-supplied
 * STEADY-STATE recurring figure (e.g. current unemployment) — deliberately
 * NOT derived from transactions, because tx income includes one-time events
 * (severance, final pay) that don't recur and would understate the true burn.
 */
export function computeBurn(rows: TxnRow[], steadyMonthlyIncome: number, windowDays = 90): BurnAnalysis {
  if (rows.length === 0) return { ...EMPTY_BURN, monthlyIncome: steadyMonthlyIncome }
  const maxD = rows.reduce((m, r) => {
    const d = String(r.transaction_date ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return m // dateless row can't define the window
    return d > m ? d : m
  }, '0000-00-00')
  if (maxD === '0000-00-00') return { ...EMPTY_BURN, monthlyIncome: steadyMonthlyIncome }

  const start = new Date(new Date(maxD + 'T00:00:00Z').getTime() - windowDays * 86400000)
    .toISOString().slice(0, 10)
  const byCat = spendByCategory(rows, start, maxD)
  const monthlyFactor = (365 / 12) / windowDays
  const monthlySpend = Math.round(byCat.reduce((s, c) => s + c.net, 0) * monthlyFactor)

  return {
    hasData: true,
    windowStart: start,
    windowEnd: maxD,
    windowDays,
    txnCount: rows.filter(r => {
      const d = String(r.transaction_date ?? '').slice(0, 10)
      return d >= start && d <= maxD
    }).length,
    monthlySpend,
    monthlyOutflow: monthlySpend,
    monthlyIncome: Math.round(steadyMonthlyIncome),
    monthlyNetBurn: Math.round(monthlySpend - steadyMonthlyIncome),
    byCategory: byCat.map(c => ({ cat: c.cat, monthly: Math.round(c.net * monthlyFactor), color: categoryColor(c.cat) })),
  }
}

export interface MonthlyFlow {
  month: string // 'YYYY-MM'
  income: number
  spend: number
}

/** Income vs spend per month for the trailing N months (for the in/out chart). */
export function monthlyFlows(rows: TxnRow[], monthsBack = 6): MonthlyFlow[] {
  const map = new Map<string, { income: number; spend: number }>()
  for (const r of rows) {
    const cat = canonCategory(r.category)
    const month = String(r.transaction_date).slice(0, 7)
    const e = map.get(month) ?? { income: 0, spend: 0 }
    if (cat === 'Income') e.income += -num(r.amount) // income stored negative
    else if (!NON_SPEND_CATEGORIES.has(cat)) e.spend += num(r.amount)
    map.set(month, e)
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-monthsBack)
    .map(([month, v]) => ({
      month,
      income: Math.round(v.income),
      spend: Math.round(Math.max(v.spend, 0)),
    }))
}

export interface LiveSpendCategory {
  cat: string
  annual: number
  monthly: number
  survival: number
  pct: number
  color: string
}

/**
 * Build SpendingCategory[] from a window of transactions.
 * `survival` is a heuristic floor: essentials at 100% of actual, discretionary at 40%.
 */
export function liveSpendCategories(rows: TxnRow[], since?: string, until?: string): LiveSpendCategory[] {
  const byCat = spendByCategory(rows, since, until)
  const total = byCat.reduce((s, c) => s + c.net, 0)
  return byCat.map(c => {
    const monthly = Math.round((c.net / 12) * 100) / 100
    const survival = ESSENTIAL_CATEGORIES.has(c.cat)
      ? Math.round(monthly)
      : Math.round(monthly * 0.4)
    return {
      cat: c.cat,
      annual: Math.round(c.net),
      monthly: Math.round(monthly),
      survival,
      pct: total > 0 ? Math.round((c.net / total) * 1000) / 10 : 0,
      color: categoryColor(c.cat),
    }
  })
}

// ── Runway projection (income cliff-aware) ──────────────────────────────────
// A flat "liquid ÷ monthly burn" runway is wrong once a known income cliff
// (e.g. unemployment benefits exhausting on a confirmed date) falls inside
// the projection window — burn jumps the day that income stops. This walks
// forward day by day so the cash-out date reflects the real step change.

export interface RunwayProjection {
  today: string                    // YYYY-MM-DD
  cliffDate: string | null         // confirmed income-drop date, if any
  daysUntilCliff: number | null    // negative if the cliff has already passed
  preCliffMonthlyBurn: number      // monthlySpend − currentIncome (may be negative = surplus)
  postCliffMonthlyBurn: number     // monthlySpend − 0 (full spend once income stops)
  cashOutDate: string | null       // projected zero-cash date, or null if it never happens within 10y
  phase: 'pre-cliff' | 'post-cliff' | 'no-cliff'
  employment: RunwayEmployment | null  // set when an accepted job's paychecks are modeled
  /** Dated one-time outflows included in the walk (property tax, promo payoffs). */
  events?: { date: string; amount: number; label: string }[]
  /**
   * A temporary gap, not a cash-out: with an accepted job whose pay covers
   * spend, cash can dip below $0 for a few days before a paycheck lands (or
   * after a dated payment) and then recover. That needs bridging (HELOC,
   * moving a payment), but it is not "out of money", so `cashOutDate` stays
   * null and the gap is reported here.
   */
  shortfall?: RunwayShortfall | null
  /**
   * Set while an itemized checking plan (financial_settings.checking_plan)
   * covers the walk: through its last day the walk follows the plan's dated
   * items and paycheck figure instead of the smoothed spend estimate.
   */
  checkingPlan?: CheckingPlanWindow | null
}

export interface CheckingPlanWindow {
  source: string
  through: string                  // last day the plan covers
  netPerCheck: number | null       // paycheck net the plan uses (null = the app's own)
  startCash: number                // balance the walk starts from (today's live balance)
  endCash: number                  // projected balance at the end of `through`
  monthLows: { month: string; date: string; cash: number }[]  // lowest end-of-day balance per month, inside the plan
  /** End-of-day balance, every day of the plan from today, with what moved it. */
  daily: { date: string; cash: number; lines?: { label: string; amount: number; kind?: 'paycheck' | 'whatif' }[] }[]
  /** What-ifs the plan leaves out (car, trade-in, late refund…); not counted above. Set by the data service. */
  scenarios?: { id: string; label: string; note?: string; editable: boolean; changes: { date: string; amount: number; label: string }[] }[]
}

export interface RunwayShortfall {
  startDate: string                // first day cash is at or below $0
  recoveredDate: string            // first day cash is back above $0
  days: number                     // days spent at or below $0
  deepestCash: number              // most negative balance (≤ 0)
  deepestDate: string
}

/** Discrete paycheck schedule for an accepted job (see finance/jobIncome.ts). */
export interface PaycheckSchedule {
  employer: string
  firstPayday: string              // YYYY-MM-DD
  periodDays: number               // 14 = biweekly
  payFrequency?: number            // checks per year (26 = biweekly), from the offer
  netPerCheck: number
  monthlyNet: number               // averaged, for the steady-state surplus
}

export interface RunwayEmployment {
  employer: string
  firstPayday: string
  daysUntilFirstCheck: number
  payFrequency?: number
  netPerCheck: number
  monthlyNet: number
  monthlySurplus: number           // monthlyNet − monthlySpend (negative = still burning)
  lowPointCash: number             // lowest projected cash balance before paychecks catch up
  lowPointDate: string
}

function parseLocalDate(dateStr: string): Date {
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr + 'T00:00:00' : dateStr)
}

function isoDate(d: Date): string {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const DAYS_PER_MONTH = 365 / 12

/**
 * Project the real cash-out date given a monthly spend rate, current income,
 * and an optional confirmed date that income drops to $0 (an income cliff —
 * e.g. unemployment benefits exhausting). Walks forward day by day rather
 * than assuming a single flat burn rate forever.
 *
 * `paychecks` adds an accepted job: each net check lands on its real payday,
 * so the projection shows the dip until the first check (lowPoint) and the
 * steady-state monthly surplus after it.
 */
export function computeRunwayProjection(
  liquidCash: number,
  monthlySpend: number,
  currentMonthlyIncome: number,
  cliffDateIso: string | null,
  today: Date = new Date(),
  paychecks: PaycheckSchedule | null = null,
  events: { date: string; amount: number; label: string }[] = [],
  ledger: { through: string; netPerCheck: number | null; source: string } | null = null,
): RunwayProjection {
  const cursor = new Date(today)
  cursor.setHours(0, 0, 0, 0)
  const cliff = cliffDateIso ? parseLocalDate(cliffDateIso) : null

  const preCliffMonthlyBurn = Math.round(monthlySpend - currentMonthlyIncome)
  const postCliffMonthlyBurn = Math.round(monthlySpend)
  const daysUntilCliff = cliff ? Math.round((cliff.getTime() - cursor.getTime()) / 86400000) : null

  const phase: RunwayProjection['phase'] = !cliff ? 'no-cliff' : daysUntilCliff! > 0 ? 'pre-cliff' : 'post-cliff'
  const todayIso = isoDate(cursor)
  const evs = events.filter(e => e.date >= todayIso)
  const plan = ledger && ledger.through >= todayIso ? ledger : null
  const base = { today: todayIso, cliffDate: cliffDateIso, daysUntilCliff, preCliffMonthlyBurn, postCliffMonthlyBurn, phase, events: evs }
  const eventsByDay = new Map<string, number>()
  for (const e of evs) eventsByDay.set(e.date, (eventsByDay.get(e.date) ?? 0) + e.amount)
  const linesByDay = new Map<string, { label: string; amount: number; kind?: 'paycheck' }[]>()
  for (const e of evs) linesByDay.set(e.date, [...(linesByDay.get(e.date) ?? []), { label: e.label, amount: e.amount }])
  const lastEventMs = evs.length ? Math.max(...evs.map(e => parseLocalDate(e.date).getTime())) : -Infinity

  // Cash-flow positive with no cliff and no job ahead → never runs out.
  if (!cliff && !paychecks && !plan && preCliffMonthlyBurn <= 0 && evs.length === 0) {
    return { ...base, cashOutDate: null, employment: null, shortfall: null, checkingPlan: null }
  }

  const dailySpend = monthlySpend / DAYS_PER_MONTH
  const dailyIncome = currentMonthlyIncome / DAYS_PER_MONTH
  let cash = liquidCash
  const walker = new Date(cursor)
  const MAX_DAYS = 3652 // 10-year cap

  const firstPay = paychecks ? parseLocalDate(paychecks.firstPayday) : null
  const landsMs = (ms: number) => ms === Infinity ? ms : parseLocalDate(payOnBusinessDay(isoDate(new Date(ms)))).getTime()
  let nextPayMs = firstPay ? firstPay.getTime() : Infinity
  // Paydays before today are already in `liquidCash` — skip them rather than
  // paying them again on day one.
  if (paychecks) while (nextPayMs < cursor.getTime()) nextPayMs += paychecks.periodDays * 86400000
  // Track the trough through one full pay period after the first check.
  // …and through any dated one-time outflow (property tax, promo payoffs).
  // …and through the last day of a checking plan.
  const troughHorizonMs = Math.max(
    firstPay ? firstPay.getTime() + paychecks!.periodDays * 86400000 : -Infinity,
    lastEventMs,
    plan ? parseLocalDate(plan.through).getTime() : -Infinity,
  )
  let lowCash = cash
  let lowDate = isoDate(cursor)
  const employment = (): RunwayEmployment | null => paychecks && firstPay ? {
    employer: paychecks.employer,
    firstPayday: paychecks.firstPayday,
    daysUntilFirstCheck: Math.round((firstPay.getTime() - cursor.getTime()) / 86400000),
    payFrequency: paychecks.payFrequency,
    netPerCheck: paychecks.netPerCheck,
    monthlyNet: paychecks.monthlyNet,
    monthlySurplus: Math.round(paychecks.monthlyNet - monthlySpend),
    lowPointCash: Math.round(lowCash),
    lowPointDate: lowDate,
  } : null

  // Pay that covers spend means a dip below $0 recovers on its own: walk
  // through it and report it as a shortfall instead of a cash-out.
  const bridgeable = !!paychecks && paychecks.monthlyNet >= monthlySpend
  let gapStart: string | null = null
  let gapEnd: string | null = null
  let gapDays = 0
  // Checking plan: end-of-day balances and the lowest day of each month.
  const planDaily: CheckingPlanWindow['daily'] = []
  const planWindow = (): CheckingPlanWindow | null => {
    if (!plan) return null
    const lows = new Map<string, { date: string; cash: number }>()
    for (const d of planDaily) {
      const m = d.date.slice(0, 7)
      const cur = lows.get(m)
      if (!cur || d.cash < cur.cash) lows.set(m, d)
    }
    return {
      source: plan.source,
      through: plan.through,
      netPerCheck: plan.netPerCheck,
      startCash: Math.round(liquidCash * 100) / 100,
      endCash: planDaily.length ? planDaily[planDaily.length - 1].cash : Math.round(liquidCash * 100) / 100,
      monthLows: [...lows.entries()].map(([month, d]) => ({ month, date: d.date, cash: d.cash })),
      daily: planDaily,
    }
  }
  const shortfall = (): RunwayShortfall | null => gapStart && gapEnd ? {
    startDate: gapStart,
    recoveredDate: gapEnd,
    days: gapDays,
    deepestCash: Math.round(lowCash),
    deepestDate: lowDate,
  } : null

  for (let i = 0; i < MAX_DAYS; i++) {
    const pastCliff = cliff ? walker >= cliff : false
    const dayIso = isoDate(walker)
    // Inside a checking plan every outflow is one of its dated items, so the
    // smoothed spend (and income) estimate stays out.
    const inPlan = !!plan && dayIso <= plan.through
    let dailyNet = inPlan ? 0 : pastCliff ? -dailySpend : dailyIncome - dailySpend
    const payLines: { label: string; amount: number; kind: 'paycheck' }[] = []
    // A check lands on its payday (today's included), or the business day
    // before when the payday is a weekend or bank holiday.
    while (walker.getTime() >= landsMs(nextPayMs)) {
      const net = inPlan && plan!.netPerCheck ? plan!.netPerCheck : paychecks!.netPerCheck
      dailyNet += net
      if (inPlan) payLines.push({ label: `${paychecks!.employer} paycheck`, amount: net, kind: 'paycheck' })
      nextPayMs += paychecks!.periodDays * 86400000
    }
    dailyNet += eventsByDay.get(dayIso) ?? 0
    if (dailyNet < 0 && cash + dailyNet <= 0 && !bridgeable) {
      return { ...base, cashOutDate: dayIso, employment: employment(), shortfall: null, checkingPlan: planWindow() }
    }
    cash += dailyNet
    if (inPlan) {
      const lines = [...payLines, ...(linesByDay.get(dayIso) ?? [])]
      planDaily.push({ date: dayIso, cash: Math.round(cash * 100) / 100, ...(lines.length ? { lines } : {}) })
    }
    if (bridgeable) {
      if (cash <= 0 && !gapStart) gapStart = isoDate(walker)
      if (gapStart && !gapEnd) {
        if (cash > 0) gapEnd = isoDate(walker)
        else gapDays++
      }
    }
    if ((walker.getTime() <= troughHorizonMs || (gapStart && !gapEnd)) && cash < lowCash) {
      lowCash = cash
      lowDate = isoDate(walker)
    }
    // Employed and cash-flow positive past the trough window (and out of any
    // temporary gap) → it never runs out.
    if (bridgeable && walker.getTime() > troughHorizonMs && (!gapStart || gapEnd)) {
      return { ...base, cashOutDate: null, employment: employment(), shortfall: shortfall(), checkingPlan: planWindow() }
    }
    walker.setDate(walker.getDate() + 1)
  }

  // Pay only just covers spend and the gap never closed within 10 years:
  // that is a real cash-out, on the day it first hit zero.
  if (gapStart && !gapEnd) {
    return { ...base, cashOutDate: gapStart, employment: employment(), shortfall: null, checkingPlan: planWindow() }
  }
  return { ...base, cashOutDate: null, employment: employment(), shortfall: null, checkingPlan: planWindow() }
}
