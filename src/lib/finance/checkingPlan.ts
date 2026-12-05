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

export interface CheckingPlan {
  source: string               // where the plan lives, for display
  asOf: string                 // YYYY-MM-DD the starting balance was read
  startingBalance: number | null
  through: string              // last day the plan covers (inclusive)
  netPerCheck: number | null   // paycheck net the plan assumes; null = the app's own
  items: CashEvent[]           // every dated in/out except paychecks; amount < 0 = out
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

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
  const items: CashEvent[] = []
  for (const e of Array.isArray(r.items) ? r.items : []) {
    if (!e || typeof e !== 'object') continue
    const { date, amount, label } = e as Record<string, unknown>
    const amt = Number(amount)
    if (typeof date !== 'string' || !DATE.test(date) || date > through) continue
    if (!Number.isFinite(amt) || amt === 0) continue
    if (typeof label !== 'string' || !label.trim()) continue
    items.push({ date, amount: Math.round(amt * 100) / 100, label: label.trim() })
  }
  const net = Number(r.net_per_check)
  const start = Number(r.starting_balance)
  return {
    source: typeof r.source === 'string' && r.source.trim() ? r.source.trim() : 'Checking plan',
    asOf: typeof r.as_of === 'string' && DATE.test(r.as_of) ? r.as_of : '',
    startingBalance: r.starting_balance != null && Number.isFinite(start) ? start : null,
    through,
    netPerCheck: Number.isFinite(net) && net > 0 ? net : null,
    items: items.sort((a, b) => a.date.localeCompare(b.date)),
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
  const inside = plan.items.filter(e => e.date >= todayIso)
  const after = appEvents.filter(e => e.date > plan.through)
  return {
    events: [...inside, ...after].sort((a, b) => a.date.localeCompare(b.date)),
    ledger: { through: plan.through, netPerCheck: plan.netPerCheck, source: plan.source },
  }
}
