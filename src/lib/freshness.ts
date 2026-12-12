// ───────────────────────────────────────────────────────────────────────────
// Freshness dots (ROADMAP Phase 3): how current each data source behind the
// dashboard is. Pure functions; the loader (freshnessLoader.ts) reads the
// timestamps and the dashboard renders a dot per card.
//
//   fresh   — within the source's normal cadence (e.g. bank sync today)
//   aging   — one cadence missed; worth a glance
//   stale   — clearly behind; the numbers on that card are drifting
//   missing — no data at all
//
// Timestamps are ISO instants; date-only values (YYYY-MM-DD) are Brandon's
// Chicago day and are aged in whole days against Chicago's today.
// ───────────────────────────────────────────────────────────────────────────

export type FreshnessLevel = 'fresh' | 'aging' | 'stale' | 'missing'

export type FreshnessSourceId = 'bank' | 'apple' | 'briefs' | 'checkin' | 'prices' | 'debts' | 'tasks'

export interface FreshnessRule {
  id: FreshnessSourceId
  label: string
  /** What the timestamp means, for the tooltip. */
  what: string
  /** Up to this age (hours) the source counts as fresh. */
  freshHours: number
  /** Beyond this age (hours) it is stale; in between it is aging. */
  staleHours: number
  /** Where to go to refresh it. */
  href: string
}

const H = 1
const D = 24 * H

// Cadences: bank sync runs daily at 11:00 UTC; briefs and health routines
// run every morning (Money/AI/Markets on weekdays); prices refresh on
// weekdays, so a Friday close is still fine on Monday morning; manual debt
// balances and tasks move slowly.
export const FRESHNESS_RULES: Record<FreshnessSourceId, FreshnessRule> = {
  bank:    { id: 'bank',    label: 'Bank sync', what: 'oldest bank connection last synced', freshHours: 30 * H, staleHours: 3 * D, href: '/import' },
  // Apple Card can't link through Plaid: Brandon imports a statement each
  // month on /import, so a month plus a few days is still current.
  apple:   { id: 'apple',   label: 'Apple Card', what: 'newest imported Apple Card transaction', freshHours: 35 * D, staleHours: 45 * D, href: '/import' },
  briefs:  { id: 'briefs',  label: 'Briefs',    what: 'newest morning brief',               freshHours: 1 * D,  staleHours: 3 * D, href: '/briefs' },
  checkin: { id: 'checkin', label: 'Check-in',  what: 'last evening check-in logged',       freshHours: 1 * D,  staleHours: 3 * D, href: '/health/checkin' },
  prices:  { id: 'prices',  label: 'Prices',    what: 'portfolio prices last refreshed',    freshHours: 3 * D + 12 * H, staleHours: 5 * D, href: '/finance/investments' },
  debts:   { id: 'debts',   label: 'Debts',     what: 'debt balances last edited',          freshHours: 14 * D, staleHours: 35 * D, href: '/financial' },
  tasks:   { id: 'tasks',   label: 'Tasks',     what: 'action items last touched',          freshHours: 7 * D,  staleHours: 21 * D, href: '/tasks' },
}

export interface Freshness {
  id: FreshnessSourceId
  label: string
  level: FreshnessLevel
  /** Raw value the age was measured from (ISO instant or YYYY-MM-DD), or null. */
  at: string | null
  /** Age in hours (0 or more), or null when missing. */
  ageHours: number | null
  /** "3h ago" · "today" · "yesterday" · "4d ago" · "never". */
  ago: string
  /** Full tooltip, e.g. "Bank sync: oldest bank connection last synced 3h ago (fresh)". */
  title: string
  href: string
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** Whole calendar days from `from` to `to` (YYYY-MM-DD). */
function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)
}

/** YYYY-MM-DD for `d` in America/Chicago. */
export function chicagoDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** Age in hours of an ISO instant or a Chicago YYYY-MM-DD day; null when unparseable. */
export function ageInHours(at: string | null | undefined, now: Date): number | null {
  if (!at) return null
  if (DATE_ONLY.test(at)) {
    const days = dayDiff(at, chicagoDate(now))
    return Math.max(0, days) * 24
  }
  const t = Date.parse(at)
  if (!Number.isFinite(t)) return null
  return Math.max(0, (now.getTime() - t) / 3_600_000)
}

export function levelFor(ageHours: number | null, rule: Pick<FreshnessRule, 'freshHours' | 'staleHours'>): FreshnessLevel {
  if (ageHours == null) return 'missing'
  if (ageHours <= rule.freshHours) return 'fresh'
  if (ageHours <= rule.staleHours) return 'aging'
  return 'stale'
}

export function agoLabel(at: string | null | undefined, ageHours: number | null): string {
  if (ageHours == null) return 'never'
  if (at && DATE_ONLY.test(at)) {
    const days = Math.round(ageHours / 24)
    return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days}d ago`
  }
  if (ageHours < 1) return 'just now'
  if (ageHours < 36) return `${Math.floor(ageHours)}h ago`
  return `${Math.floor(ageHours / 24)}d ago`
}

export function freshness(id: FreshnessSourceId, at: string | null | undefined, now: Date = new Date()): Freshness {
  const rule = FRESHNESS_RULES[id]
  const ageHours = ageInHours(at, now)
  const level = levelFor(ageHours, rule)
  const ago = agoLabel(at, ageHours)
  const title = level === 'missing'
    ? `${rule.label}: no data yet`
    : `${rule.label}: ${rule.what} ${ago} (${level})`
  return { id, label: rule.label, level, at: at ?? null, ageHours, ago, title, href: rule.href }
}

/** Oldest of several timestamps (the weakest link), ignoring blanks. */
export function oldest(values: (string | null | undefined)[]): string | null {
  const v = values.filter((x): x is string => !!x && Number.isFinite(Date.parse(x)))
  if (!v.length) return null
  return v.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b))
}

/** Newest of several timestamps or dates, ignoring blanks. */
export function newest(values: (string | null | undefined)[]): string | null {
  const v = values.filter((x): x is string => !!x && Number.isFinite(Date.parse(x)))
  if (!v.length) return null
  return v.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b))
}

/** Worst level of a set: missing and stale outrank aging, aging outranks fresh. */
export function worstLevel(levels: FreshnessLevel[]): FreshnessLevel {
  const rank: Record<FreshnessLevel, number> = { fresh: 0, aging: 1, missing: 2, stale: 3 }
  return levels.reduce<FreshnessLevel>((w, l) => (rank[l] > rank[w] ? l : w), 'fresh')
}

export const FRESHNESS_COLOR: Record<FreshnessLevel, string> = {
  fresh: '#22c55e',
  aging: '#f59e0b',
  stale: '#ef4444',
  missing: 'rgba(255,255,255,0.35)',
}

export interface FreshnessInputs {
  /** last_synced_at of each active Plaid item. */
  bankSyncs: (string | null)[]
  /** Newest Apple Card transaction date from the statement import (YYYY-MM-DD). */
  appleAt?: string | null
  /** brief_date of each brief tab's latest row (dashboard headlines). */
  briefDates: (string | null)[]
  /** Last Chicago day with a real evening check-in. */
  lastCheckin: string | null
  /** portfolio_positions.updated_at, newest. */
  pricesAt: string | null
  /** debt_accounts.updated_at, newest. */
  debtsAt: string | null
  /** action_items.updated_at, newest. */
  tasksAt: string | null
}

export type FreshnessMap = Record<FreshnessSourceId, Freshness>

export function computeFreshness(i: FreshnessInputs, now: Date = new Date()): FreshnessMap {
  return {
    // A single lagging bank connection makes the money cards wrong, so the
    // dot follows the oldest sync, not the newest.
    bank: freshness('bank', i.bankSyncs.length ? oldest(i.bankSyncs) : null, now),
    apple: freshness('apple', i.appleAt ?? null, now),
    briefs: freshness('briefs', newest(i.briefDates), now),
    checkin: freshness('checkin', i.lastCheckin, now),
    prices: freshness('prices', i.pricesAt, now),
    debts: freshness('debts', i.debtsAt, now),
    tasks: freshness('tasks', i.tasksAt, now),
  }
}
