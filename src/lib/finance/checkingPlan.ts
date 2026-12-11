// ═══════════════════════════════════════════════════════════════════
// Checking plan — an itemized, dated checking-account ledger kept outside the
// app (Brandon's "Checking Cash Flow" doc, maintained in his finances chat).
// Stored in financial_settings.checking_plan. Pure, no I/O.
//
// While a plan covers a day, the runway walk follows it instead of its own
// estimates: no smoothed daily spend (the plan lists every bill that leaves
// checking, and day-to-day spending runs through the cards it lists), no
// auto promo payoffs or hand-entered events (the plan dates its own payoffs),
// and paychecks at the plan's net figure. After the plan's last day the walk
// goes back to the app's own model.
// ═══════════════════════════════════════════════════════════════════

import type { CashEvent } from './cashEvents'
import type { CheckingPlanWindow } from './txnAggregate'

/** A plan item; `id` lets a scenario take it out (e.g. the late-refund path). */
export interface PlanItem extends CashEvent { id?: string }

/**
 * A what-if the plan leaves out on purpose (the car, the trade-in, Christmas
 * money, the late-refund path, the real paycheck). Never counted in the
 * headline runway; the Cash Flow card lets Brandon switch each one on.
 */
export interface PlanScenario {
  id: string
  label: string
  note?: string
  /** Date and amount are placeholders to set (exactly one change). */
  editable: boolean
  /** Dated changes to the plan: amount < 0 = more money out. */
  changes: CashEvent[]
}

/** One line on a day of the plan, for the day-by-day and monthly views. */
export interface PlanLine { label: string; amount: number; kind?: 'paycheck' | 'whatif' }
export interface PlanDay { date: string; cash: number; lines?: PlanLine[] }

export interface CheckingPlan {
  source: string               // where the plan lives, for display
  asOf: string                 // YYYY-MM-DD the starting balance was read
  startingBalance: number | null
  through: string              // last day the plan covers (inclusive)
  netPerCheck: number | null   // paycheck net the plan assumes; null = the app's own
  items: PlanItem[]            // every dated in/out except paychecks; amount < 0 = out
  scenarios: PlanScenario[]    // what-ifs from the plan's `scenarios`, not counted
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const cents = (n: number) => Math.round(n * 100) / 100

/**
 * The plan's `scenarios`: `[{ id, label, note?, editable?, add: [{ date, amount, label }], remove: [itemId] }]`.
 * A removed item becomes the opposite change on its date. Editable scenarios
 * keep one change and may hold a 0 amount (to be set in the app).
 */
function parseScenarios(raw: unknown, items: PlanItem[]): PlanScenario[] {
  const out: PlanScenario[] = []
  for (const s of Array.isArray(raw) ? raw : []) {
    if (!s || typeof s !== 'object') continue
    const r = s as Record<string, unknown>
    const id = typeof r.id === 'string' ? r.id.trim() : ''
    const label = typeof r.label === 'string' ? r.label.trim() : ''
    if (!id || !label || out.some(o => o.id === id)) continue
    const editable = r.editable === true
    const changes: CashEvent[] = []
    for (const rid of Array.isArray(r.remove) ? r.remove : []) {
      const it = items.find(i => i.id && i.id === rid)
      if (it) changes.push({ date: it.date, amount: -it.amount, label: `Without: ${it.label}` })
    }
    for (const e of Array.isArray(r.add) ? r.add : []) {
      if (!e || typeof e !== 'object') continue
      const { date, amount, label: l } = e as Record<string, unknown>
      const amt = Number(amount)
      if (typeof date !== 'string' || !DATE.test(date) || !Number.isFinite(amt)) continue
      if (amt === 0 && !editable) continue
      if (typeof l !== 'string' || !l.trim()) continue
      changes.push({ date, amount: cents(amt), label: l.trim() })
    }
    if (!changes.length || (editable && changes.length !== 1)) continue
    out.push({
      id, label, editable, changes,
      ...(typeof r.note === 'string' && r.note.trim() ? { note: r.note.trim() } : {}),
    })
  }
  return out
}

/**
 * Parse financial_settings.checking_plan. Shape:
 * `{ source, as_of, starting_balance, through, net_per_check, items: [{ date, amount, label }] }`.
 * Returns null when the plan is missing or has no valid `through` date.
 * Items that aren't a valid date, a non-zero number and a label are skipped.
 */
export function parseCheckingPlan(raw: unknown): CheckingPlan | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (r.enabled === false) return null
  const through = typeof r.through === 'string' && DATE.test(r.through) ? r.through : null
  if (!through) return null
  const items: PlanItem[] = []
  for (const e of Array.isArray(r.items) ? r.items : []) {
    if (!e || typeof e !== 'object') continue
    const { date, amount, label, id } = e as Record<string, unknown>
    const amt = Number(amount)
    if (typeof date !== 'string' || !DATE.test(date) || date > through) continue
    if (!Number.isFinite(amt) || amt === 0) continue
    if (typeof label !== 'string' || !label.trim()) continue
    items.push({ date, amount: cents(amt), label: label.trim(), ...(typeof id === 'string' && id.trim() ? { id: id.trim() } : {}) })
  }
  items.sort((a, b) => a.date.localeCompare(b.date))
  const net = Number(r.net_per_check)
  const start = Number(r.starting_balance)
  return {
    source: typeof r.source === 'string' && r.source.trim() ? r.source.trim() : 'Checking plan',
    asOf: typeof r.as_of === 'string' && DATE.test(r.as_of) ? r.as_of : '',
    startingBalance: r.starting_balance != null && Number.isFinite(start) ? start : null,
    through,
    netPerCheck: Number.isFinite(net) && net > 0 ? net : null,
    items,
    scenarios: parseScenarios(r.scenarios, items),
  }
}

/** What the runway walk needs to follow a plan. */
export interface LedgerWindow {
  through: string
  netPerCheck: number | null
  source: string
}

/**
 * Merge a plan into the app's own dated events: inside the plan's window
 * (today through `through`) only the plan's items count; the app's events
 * after the window are kept. A plan that ended before today is ignored.
 */
export function applyCheckingPlan(
  plan: CheckingPlan | null,
  appEvents: CashEvent[],
  todayIso: string,
): { events: CashEvent[]; ledger: LedgerWindow | null } {
  if (!plan || plan.through < todayIso) return { events: appEvents, ledger: null }
  const inside: CashEvent[] = plan.items.filter(e => e.date >= todayIso).map(({ date, amount, label }) => ({ date, amount, label }))
  const after = appEvents.filter(e => e.date > plan.through)
  return {
    events: [...inside, ...after].sort((a, b) => a.date.localeCompare(b.date)),
    ledger: { through: plan.through, netPerCheck: plan.netPerCheck, source: plan.source },
  }
}

// ── Views over the walked plan (pure; used by the Cash Flow card and the connector) ──

/** Lowest end-of-day balance in each month. */
export function monthLowsOf(daily: PlanDay[]): { month: string; date: string; cash: number }[] {
  const lows = new Map<string, { date: string; cash: number }>()
  for (const d of daily) {
    const m = d.date.slice(0, 7)
    const cur = lows.get(m)
    if (!cur || d.cash < cur.cash) lows.set(m, { date: d.date, cash: d.cash })
  }
  return [...lows.entries()].map(([month, d]) => ({ month, date: d.date, cash: d.cash }))
}

export interface PlanMonth {
  month: string            // YYYY-MM
  start: number            // balance the night before the month's first plan day
  moneyIn: number          // paychecks, refunds, gifts
  moneyOut: number         // bills and payoffs (negative)
  end: number              // balance after the month's last plan day
  low: { date: string; cash: number }
}

/** Month-by-month summary: start, money in, money out, end, lowest day. */
export function planMonths(startCash: number, daily: PlanDay[]): PlanMonth[] {
  const out: PlanMonth[] = []
  let prev = startCash
  for (const d of daily) {
    const m = d.date.slice(0, 7)
    let cur = out[out.length - 1]
    if (!cur || cur.month !== m) {
      cur = { month: m, start: cents(prev), moneyIn: 0, moneyOut: 0, end: cents(prev), low: { date: d.date, cash: d.cash } }
      out.push(cur)
    }
    for (const l of d.lines ?? []) {
      if (l.amount > 0) cur.moneyIn = cents(cur.moneyIn + l.amount)
      else cur.moneyOut = cents(cur.moneyOut + l.amount)
    }
    cur.end = d.cash
    if (d.cash < cur.low.cash) cur.low = { date: d.date, cash: d.cash }
    prev = d.cash
  }
  return out
}

export interface PlanWhatIf {
  daily: PlanDay[]
  endCash: number
  monthLows: { month: string; date: string; cash: number }[]
  lowest: { date: string; cash: number } | null
  /** Days below $0, if any: the first, how many, and the deepest. */
  belowZero: { first: string; days: number; deepest: { date: string; cash: number } } | null
}

/**
 * Lay dated changes over the walked plan. Inside a plan nothing else depends
 * on the balance (no smoothed spend), so a change simply moves every later
 * day by its amount. Changes before the first plan day (already in the live
 * balance) or after the plan's last day are ignored.
 */
export function planWhatIf(daily: PlanDay[], changes: CashEvent[]): PlanWhatIf {
  const first = daily[0]?.date ?? ''
  const last = daily[daily.length - 1]?.date ?? ''
  const byDay = new Map<string, CashEvent[]>()
  for (const c of changes) {
    if (!c.amount || c.date < first || c.date > last) continue
    byDay.set(c.date, [...(byDay.get(c.date) ?? []), c])
  }
  let shift = 0
  const out: PlanDay[] = daily.map(d => {
    const add = byDay.get(d.date) ?? []
    for (const c of add) shift += c.amount
    const lines = [...(d.lines ?? []), ...add.map(c => ({ label: c.label, amount: c.amount, kind: 'whatif' as const }))]
    return { date: d.date, cash: cents(d.cash + shift), ...(lines.length ? { lines } : {}) }
  })
  let lowest: { date: string; cash: number } | null = null
  let below: PlanWhatIf['belowZero'] = null
  for (const d of out) {
    if (!lowest || d.cash < lowest.cash) lowest = { date: d.date, cash: d.cash }
    if (d.cash < 0) {
      if (!below) below = { first: d.date, days: 0, deepest: { date: d.date, cash: d.cash } }
      below.days++
      if (d.cash < below.deepest.cash) below.deepest = { date: d.date, cash: d.cash }
    }
  }
  return { daily: out, endCash: out.length ? out[out.length - 1].cash : 0, monthLows: monthLowsOf(out), lowest, belowZero: below }
}

/**
 * Every what-if for the walked plan: the plan's own scenarios, plus "use the
 * real paycheck" when the latest pay stub differs from the plan's figure.
 */
export function planScenarios(plan: CheckingPlan, win: CheckingPlanWindow, realNetPerCheck: number | null): PlanScenario[] {
  const out = [...plan.scenarios]
  const planNet = win.netPerCheck
  if (realNetPerCheck && planNet && Math.abs(realNetPerCheck - planNet) >= 1) {
    const usd = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const delta = cents(realNetPerCheck - planNet)
    const changes = win.daily
      .filter(d => d.lines?.some(l => l.kind === 'paycheck'))
      .map(d => ({ date: d.date, amount: delta, label: `Paycheck at ${usd(realNetPerCheck)}, not ${usd(planNet)}` }))
    if (changes.length) out.push({
      id: 'real_paycheck',
      label: `Paychecks at your real ${usd(realNetPerCheck)}`,
      note: `The plan uses ${usd(planNet)} a check, the figure once the 401(k) and W-4 change start. Your latest pay stub was ${usd(realNetPerCheck)}.`,
      editable: false,
      changes,
    })
  }
  return out
}
