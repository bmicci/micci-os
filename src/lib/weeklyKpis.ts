// ───────────────────────────────────────────────────────────────────────────
// Weekly KPIs (ROADMAP Phase 3): the /today daily rows rolled up by week.
// Pure functions; the dashboard shows this week vs last, /today the last
// six weeks.
//
// Sources, all already stored by the app:
//   · health_daily — the evening check-in (/health/checkin): logged days,
//     habits (SCORECARD_ROWS), sleep, energy
//   · action_items — items marked done, by completed_at
//   · transactions — net spend (charges − refunds, transfers and card
//     payments excluded), same rules as the spend charts
//
// Weeks run Monday–Sunday on Brandon's Chicago calendar. The current week is
// partial: rates use the days elapsed, not 7.
// ───────────────────────────────────────────────────────────────────────────

import type { ActionItem } from './financial-data'
import { SCORECARD_ROWS, type HealthDailyRow } from './health/overview'
import { shiftDay } from './health/dates'
import { isCheckedIn } from './today'
import { spendByCategory, type TxnRow } from './finance/txnAggregate'
import { chicagoDate } from './freshness'

type HabitKey = (typeof SCORECARD_ROWS)[number]['key']

export interface HabitWeek {
  key: HabitKey
  label: string
  hits: number
  /** Logged check-in days that answered this habit. */
  logged: number
}

export interface WeekKpis {
  /** Monday, YYYY-MM-DD. */
  start: string
  /** Sunday, YYYY-MM-DD. */
  end: string
  /** Days of the week up to and including today (7 for past weeks). */
  daysElapsed: number
  current: boolean
  /** Days with a real check-in. */
  checkins: number
  /** Habit hits ÷ habit answers across the week, 0–100, or null with no check-ins. */
  habitRate: number | null
  habits: HabitWeek[]
  /** Average nightly sleep (device first, else self-reported), or null. */
  avgSleep: number | null
  /** Average energy (1–10), or null. */
  avgEnergy: number | null
  /** Action items marked done this week. */
  actionsDone: number
  /** Net spend this week (charges − refunds), or null without transactions. */
  spend: number | null
}

/** Monday of the week containing `day` (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay() // 0 Sun … 6 Sat
  return shiftDay(day, dow === 0 ? -6 : 1 - dow)
}

const num = (v: unknown): number | null =>
  v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)

const avg1 = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null
}

/** Chicago day an ISO instant (or YYYY-MM-DD) falls on. */
function toChicagoDay(at: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return at
  const t = Date.parse(at)
  return Number.isFinite(t) ? chicagoDate(new Date(t)) : null
}

export interface WeeklyKpiInputs {
  daily: HealthDailyRow[]
  actions: ActionItem[]
  /** Transactions covering the weeks asked for; null when not loaded. */
  txns: TxnRow[] | null
}

/**
 * KPIs for the last `weeks` weeks ending with the current one, oldest first.
 * `today` is Chicago's YYYY-MM-DD.
 */
export function weeklyKpis({ daily, actions, txns }: WeeklyKpiInputs, today: string, weeks = 6): WeekKpis[] {
  const thisMonday = weekStart(today)
  const byDay = new Map(daily.map(r => [r.day, r]))

  const doneDays = actions
    .filter(a => a.status === 'done' && a.completedAt)
    .map(a => toChicagoDay(a.completedAt!))
    .filter((d): d is string => !!d)

  return Array.from({ length: weeks }, (_, i) => {
    const start = shiftDay(thisMonday, -7 * (weeks - 1 - i))
    const end = shiftDay(start, 6)
    const current = start === thisMonday
    const lastDay = current ? today : end
    const days = Array.from({ length: 7 }, (_, d) => shiftDay(start, d)).filter(d => d <= lastDay)

    const rows = days.map(d => byDay.get(d)).filter((r): r is HealthDailyRow => isCheckedIn(r))
    const habits: HabitWeek[] = SCORECARD_ROWS.map(s => {
      const answered = rows.filter(r => r[s.key] != null)
      return { key: s.key, label: s.label, hits: answered.filter(r => r[s.key] === true).length, logged: answered.length }
    })
    const hits = habits.reduce((s, h) => s + h.hits, 0)
    const answers = habits.reduce((s, h) => s + h.logged, 0)

    const weekRows = days.map(d => byDay.get(d)).filter((r): r is HealthDailyRow => !!r)
    const avgSleep = avg1(weekRows.map(r => num(r.sleep_hours_device) ?? num(r.sleep_hours_self)))
    const avgEnergy = avg1(weekRows.map(r => num(r.energy_level)))

    const spend = txns == null
      ? null
      : Math.round(spendByCategory(txns, start, lastDay).reduce((s, c) => s + c.net, 0))

    return {
      start,
      end,
      daysElapsed: days.length,
      current,
      checkins: rows.length,
      habitRate: answers ? Math.round((hits / answers) * 100) : null,
      habits,
      avgSleep,
      avgEnergy,
      actionsDone: doneDays.filter(d => d >= start && d <= lastDay).length,
      spend,
    }
  })
}

export interface KpiDelta {
  /** this − last, or null when either side has no value. */
  diff: number | null
  /** Whether the change is good news (spend down, everything else up); null when flat or unknown. */
  good: boolean | null
}

/** Change from last week to this week; `lowerIsBetter` for spend. */
export function kpiDelta(thisWeek: number | null, lastWeek: number | null, lowerIsBetter = false): KpiDelta {
  if (thisWeek == null || lastWeek == null) return { diff: null, good: null }
  const diff = Math.round((thisWeek - lastWeek) * 10) / 10
  if (diff === 0) return { diff, good: null }
  return { diff, good: lowerIsBetter ? diff < 0 : diff > 0 }
}

/** "Nov 30 – Dec 6" for a week. */
export function weekLabel(w: Pick<WeekKpis, 'start' | 'end'>): string {
  const f = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return `${f(w.start)} – ${f(w.end)}`
}
