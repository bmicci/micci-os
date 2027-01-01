// ───────────────────────────────────────────────────────────────────────────
// Dashboard life cards (Dec 2026 interactive redesign). Pure functions over
// data the dashboard already loads; the components render and write back
// through the existing APIs (/api/finance/actions, /api/health/checkin).
//
//   · greeting        time-aware hello in Brandon's day (America/Chicago)
//   · todayList       the Today card: due/overdue first, then what matters
//   · weekStrip       14 days with a dot per item (actions, bills, payday)
//   · habitStreaks    per-habit streaks from the check-in rows
//   · yearNumbers     the year so far in a few counts
//   · goalsByArea     goal completion per area for progress bars
// ───────────────────────────────────────────────────────────────────────────

import type { ActionItem } from '../financial-data'
import type { UpcomingItem } from '../finance/upcoming'
import type { HealthDailyRow } from '../health/overview'
import { SCORECARD_ROWS } from '../health/overview'
import { shiftDay } from '../health/dates'
import { daysBetween, isCheckedIn, pickTopActions } from '../today'
import { itemTime } from './quickAdd'

// ── Greeting ────────────────────────────────────────────────────────────────

/** Hour (0-23) and minutes in America/Chicago. */
export function chicagoClock(d: Date = new Date()): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0)
  return { hour: get('hour') % 24, minute: get('minute') }
}

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 17) return 'Good afternoon'
  if (hour >= 17 && hour < 22) return 'Good evening'
  return 'Late night'
}

// ── Today card ──────────────────────────────────────────────────────────────

export interface TodayRow {
  id: string
  title: string
  priority: ActionItem['priority']
  /** Days until due; negative = overdue; null = undated. */
  daysAway: number | null
  time: string | null
  minutes: number | null
  amount: number | null
  done: boolean
}

/**
 * Items for the Today card: everything open that is due today or overdue,
 * topped up with the next most important open items to `min`, plus items
 * already ticked off today (so the "2 of 5 done" count holds after a tick).
 * Timed items sort by time; only rows with an id (closeable) are returned.
 */
export function todayList(items: ActionItem[], today: string, min = 5, max = 8): TodayRow[] {
  const open = items.filter(i => i.id && (i.status ?? 'active') === 'active')
  const dueNow = open.filter(i => i.dueDate && daysBetween(today, i.dueDate.slice(0, 10)) <= 0)
  const picked = new Map<string, ActionItem>(dueNow.map(i => [i.id!, i]))
  for (const a of pickTopActions(open, today, max)) {
    if (picked.size >= Math.max(min, dueNow.length)) break
    picked.set(a.id!, a)
  }
  const doneToday = items.filter(i => i.id && i.status === 'done' && i.completedAt && completedOn(i.completedAt) === today)

  const toRow = (i: ActionItem, done: boolean): TodayRow => {
    const t = itemTime(i.detail)
    return {
      id: i.id!,
      title: i.title,
      priority: i.priority,
      daysAway: i.dueDate ? daysBetween(today, i.dueDate.slice(0, 10)) : null,
      time: t?.label ?? null,
      minutes: t?.minutes ?? null,
      amount: i.amount ?? null,
      done,
    }
  }
  const rows = [...[...picked.values()].map(i => toRow(i, false)), ...doneToday.map(i => toRow(i, true))]
  return rows
    .sort((a, b) =>
      bucket(a) - bucket(b)
      || (a.minutes ?? 9999) - (b.minutes ?? 9999)
      || (a.daysAway ?? 9999) - (b.daysAway ?? 9999)
      || a.title.localeCompare(b.title))
    .slice(0, Math.max(max, dueNow.length))
}

/** Overdue, then today (timed first), then upcoming, then undated. */
function bucket(r: TodayRow): number {
  if (r.daysAway != null && r.daysAway < 0) return 0
  if (r.daysAway === 0) return 1
  if (r.daysAway != null) return 2
  return 3
}

/** The day (America/Chicago) a completed_at timestamp falls on. */
export function completedOn(ts: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts))
}

// ── Week strip ──────────────────────────────────────────────────────────────

export type StripKind = 'action' | 'bill' | 'promo' | 'payday'

export interface StripItem {
  kind: StripKind
  label: string
  amount: number | null
  urgent: boolean
}

export interface StripDay {
  date: string
  /** "Today", or "Fri" with the month on the 1st ("Fri, Jan"). */
  weekday: string
  dayNum: number
  items: StripItem[]
  /** True when the day is a payday. */
  payday: boolean
}

/**
 * `days` days starting today. Actions come from action_items (open, dated);
 * bills and promo cliffs from the upcoming list; paydays step by the pay
 * period from the first payday. Overdue actions show on today.
 */
export function weekStrip(opts: {
  today: string
  actions: ActionItem[]
  upcoming: UpcomingItem[]
  firstPayday?: string | null
  payPeriodDays?: number
  employer?: string | null
  days?: number
}): StripDay[] {
  const { today, actions, upcoming, firstPayday = null, payPeriodDays = 14, employer = null, days = 14 } = opts
  const end = shiftDay(today, days - 1)
  const byDay = new Map<string, StripItem[]>()
  const add = (date: string, item: StripItem) => {
    const d = date < today ? today : date
    if (d > end) return
    byDay.set(d, [...(byDay.get(d) ?? []), item])
  }

  for (const a of actions) {
    if ((a.status ?? 'active') !== 'active' || !a.dueDate) continue
    const d = a.dueDate.slice(0, 10)
    add(d, { kind: 'action', label: a.title, amount: a.amount ?? null, urgent: a.priority === 'red' || d < today })
  }
  for (const u of upcoming) {
    if (u.kind === 'action') continue // already counted from action_items
    if (u.date < today && u.kind !== 'promo') continue
    add(u.date, { kind: u.kind, label: u.label, amount: u.amount, urgent: u.urgent })
  }

  const paydays = new Set<string>()
  if (firstPayday && payPeriodDays > 0) {
    let d = firstPayday.slice(0, 10)
    let guard = 0
    while (d < today && guard++ < 1000) d = shiftDay(d, payPeriodDays)
    while (d <= end) {
      paydays.add(d)
      add(d, { kind: 'payday', label: employer ? `${employer} payday` : 'Payday', amount: null, urgent: false })
      d = shiftDay(d, payPeriodDays)
    }
  }

  return Array.from({ length: days }, (_, i) => {
    const date = shiftDay(today, i)
    const dt = new Date(`${date}T12:00:00Z`)
    const wd = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    const dayNum = dt.getUTCDate()
    const month = dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
    return {
      date,
      weekday: i === 0 ? 'Today' : dayNum === 1 ? `${wd}, ${month}` : wd,
      dayNum,
      items: byDay.get(date) ?? [],
      payday: paydays.has(date),
    }
  })
}

// ── Habits ──────────────────────────────────────────────────────────────────

export type HabitKey = (typeof SCORECARD_ROWS)[number]['key']

export interface HabitState {
  key: HabitKey
  label: string
  doneToday: boolean
  /** Consecutive days done, ending today (or yesterday while today is open). */
  streak: number
  /** Days done in the last 7, today included. */
  last7: number
}

export function habitStreaks(daily: HealthDailyRow[], today: string): HabitState[] {
  const byDay = new Map(daily.map(r => [r.day, r]))
  return SCORECARD_ROWS.map(s => {
    const done = (d: string) => byDay.get(d)?.[s.key] === true
    const doneToday = done(today)
    let streak = 0
    let cursor = doneToday ? today : shiftDay(today, -1)
    while (done(cursor) && streak < 1000) {
      streak++
      cursor = shiftDay(cursor, -1)
    }
    const last7 = Array.from({ length: 7 }, (_, i) => shiftDay(today, -i)).filter(done).length
    return { key: s.key, label: s.label, doneToday, streak, last7 }
  })
}

/** Words for an energy level (1-10), shown under the slider. */
export function energyWords(level: number | null): string {
  if (level == null) return 'Slide to log today’s energy.'
  if (level <= 2) return 'Running on empty. Keep today small.'
  if (level <= 4) return 'Low tank. Pick the one thing that matters.'
  if (level <= 6) return 'Steady. A good day for routine work.'
  if (level <= 8) return 'Strong. A good day for the hard thing.'
  return 'Full tank. Take on the big one.'
}

// ── Year in numbers ─────────────────────────────────────────────────────────

export interface YearNumbers {
  year: number
  tasksDone: number
  goalsDone: number
  checkinDays: number
  bestStreak: number
}

export function yearNumbers(opts: {
  today: string
  actions: ActionItem[]
  goals: { completed: boolean | null; completed_at: string | null }[]
  daily: HealthDailyRow[]
}): YearNumbers {
  const year = Number(opts.today.slice(0, 4))
  const start = `${year}-01-01`
  const inYear = (ts: string | null | undefined) => !!ts && completedOn(ts) >= start && completedOn(ts) <= opts.today

  const tasksDone = opts.actions.filter(a => a.status === 'done' && inYear(a.completedAt)).length
  const goalsDone = opts.goals.filter(g => g.completed && inYear(g.completed_at)).length

  const logged = opts.daily
    .filter(r => r.day >= start && r.day <= opts.today && isCheckedIn(r))
    .map(r => r.day)
    .sort()
  let bestStreak = 0
  let run = 0
  let prev: string | null = null
  for (const d of logged) {
    run = prev && shiftDay(prev, 1) === d ? run + 1 : 1
    bestStreak = Math.max(bestStreak, run)
    prev = d
  }
  return { year, tasksDone, goalsDone, checkinDays: logged.length, bestStreak }
}

// ── Goals by area ───────────────────────────────────────────────────────────

export interface GoalArea {
  area: string
  done: number
  total: number
  pct: number
}

const AREA_LABEL: Record<string, string> = {
  career: 'Career', financial: 'Money', health: 'Health', wellness: 'Wellness', personal: 'Life',
}

/** Completion per goal section, biggest areas first. Dismissed goals are left out. */
export function goalsByArea(goals: { section: string | null; completed: boolean | null; status: string | null }[]): GoalArea[] {
  const map = new Map<string, { done: number; total: number }>()
  for (const g of goals) {
    if (g.status === 'archived' || g.status === 'dismissed') continue
    const key = (g.section ?? 'other').toLowerCase()
    const cur = map.get(key) ?? { done: 0, total: 0 }
    cur.total++
    if (g.completed) cur.done++
    map.set(key, cur)
  }
  return [...map.entries()]
    .map(([k, v]) => ({
      area: AREA_LABEL[k] ?? k.charAt(0).toUpperCase() + k.slice(1),
      done: v.done,
      total: v.total,
      pct: v.total ? Math.round((v.done / v.total) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total || a.area.localeCompare(b.area))
}
