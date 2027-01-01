// Dashboard life cards: greeting, Today list, two-week strip, habit streaks,
// year in numbers, goals by area.
import { describe, expect, it } from 'vitest'
import type { ActionItem } from '@/lib/financial-data'
import type { UpcomingItem } from '@/lib/finance/upcoming'
import type { HealthDailyRow } from '@/lib/health/overview'
import { completedOn, goalsByArea, greeting, habitStreaks, todayList, weekStrip, yearNumbers } from '@/lib/dashboard/life'

const TODAY = '2026-12-31' // a Thursday

const action = (id: string, title: string, r: Partial<ActionItem> = {}): ActionItem => ({
  id, priority: 'blue', title, detail: '', status: 'active', ...r,
})

const up = (label: string, date: string, r: Partial<UpcomingItem> = {}): UpcomingItem => ({
  kind: 'bill', label, detail: '', date, daysAway: 0, amount: null, urgent: false, ...r,
})

const day = (d: string, r: Partial<HealthDailyRow> = {}): HealthDailyRow => ({
  day: d, sleep_hours_self: null, energy_level: null, lifted: null, session_type: null, sauna: null, walk: null,
  peloton: null, lights_out_on_time: null, game_off_on_time: null, journal: null, nicotine_free: null,
  weight_self: null, recovery_score: null, hrv_ms: null, rhr_bpm: null, day_strain: null,
  sleep_performance_pct: null, sleep_hours_device: null, ...r,
})

describe('greeting', () => {
  it('follows the hour', () => {
    expect(greeting(6)).toBe('Good morning')
    expect(greeting(13)).toBe('Good afternoon')
    expect(greeting(18)).toBe('Good evening')
    expect(greeting(23)).toBe('Late night')
    expect(greeting(2)).toBe('Late night')
  })
})

describe('todayList', () => {
  it('puts overdue first, then today by time, tops up with what matters, keeps today’s ticks last', () => {
    const rows = todayList([
      action('a', 'Gym', { dueDate: TODAY, detail: 'at 8:00 PM' }),
      action('b', 'Call Mike', { dueDate: TODAY, detail: 'at 6:30 PM' }),
      action('c', 'Pay Citi', { dueDate: '2026-12-29', priority: 'red' }),
      action('d', 'Book trip', { dueDate: '2027-01-20' }),
      action('e', 'Old idea'),
      action('f', 'Sent proposal', { status: 'done', completedAt: '2026-12-31T16:00:00Z' }),
      action('g', 'Done yesterday', { status: 'done', completedAt: '2026-12-30T16:00:00Z' }),
      { priority: 'red', title: 'No id', detail: '' },
    ], TODAY, 4)
    expect(rows.map(r => r.title)).toEqual(['Pay Citi', 'Call Mike', 'Gym', 'Book trip', 'Sent proposal'])
    expect(rows.find(r => r.id === 'b')).toMatchObject({ time: '6:30 PM', daysAway: 0, done: false })
    expect(rows.find(r => r.id === 'f')?.done).toBe(true)
  })

  it('shows every item due today even past the cap', () => {
    const many = Array.from({ length: 10 }, (_, i) => action(`x${i}`, `Task ${i}`, { dueDate: TODAY }))
    expect(todayList(many, TODAY, 5, 8)).toHaveLength(10)
  })
})

describe('completedOn', () => {
  it('uses Brandon’s day, not UTC', () => {
    expect(completedOn('2027-01-01T03:00:00Z')).toBe('2026-12-31') // 9 PM CT
  })
})

describe('weekStrip', () => {
  it('lays out 14 days with actions, bills, promos and paydays', () => {
    const days = weekStrip({
      today: TODAY,
      actions: [
        action('a', 'Overdue thing', { dueDate: '2026-12-20' }),
        action('b', 'Dentist', { dueDate: '2027-01-05' }),
        action('c', 'Done already', { dueDate: '2027-01-05', status: 'done' }),
        action('d', 'Far out', { dueDate: '2027-03-01' }),
      ],
      upcoming: [
        up('Mortgage', '2027-01-01', { amount: 3100 }),
        up('Citi promo', '2027-01-08', { kind: 'promo', urgent: true }),
        up('Dentist', '2027-01-05', { kind: 'action' }),
        up('Old bill', '2026-12-15'),
      ],
      firstPayday: '2026-12-04',
      employer: 'Schwab',
    })
    expect(days).toHaveLength(14)
    expect(days[0]).toMatchObject({ date: TODAY, weekday: 'Today' })
    expect(days[0].items.map(i => i.label)).toEqual(['Overdue thing'])
    expect(days[0].items[0].urgent).toBe(true)
    expect(days[1]).toMatchObject({ date: '2027-01-01', weekday: 'Fri, Jan', dayNum: 1, payday: true })
    expect(days[1].items.map(i => i.kind).sort()).toEqual(['bill', 'payday'])
    expect(days[5].items.map(i => i.label)).toEqual(['Dentist']) // once, from action_items
    expect(days[8].items[0]).toMatchObject({ kind: 'promo', urgent: true })
    expect(days[13].date).toBe('2027-01-13')
    expect(days.filter(d => d.payday).map(d => d.date)).toEqual(['2027-01-01'])
  })
})

describe('habitStreaks', () => {
  it('counts consecutive days per habit, ending today or yesterday', () => {
    const daily = [
      day('2026-12-27', { walk: true }),
      day('2026-12-28', { walk: true, sauna: true }),
      day('2026-12-29', { walk: true, sauna: false }),
      day('2026-12-30', { walk: true, journal: true }),
      day(TODAY, { journal: true }),
    ]
    const h = Object.fromEntries(habitStreaks(daily, TODAY).map(x => [x.key, x]))
    expect(h.walk).toMatchObject({ doneToday: false, streak: 4, last7: 4 })
    expect(h.journal).toMatchObject({ doneToday: true, streak: 2 })
    expect(h.sauna).toMatchObject({ streak: 0, last7: 1 })
    expect(h.lifted.streak).toBe(0)
  })
})

describe('yearNumbers', () => {
  it('counts this year’s completions, check-in days and best run', () => {
    const n = yearNumbers({
      today: TODAY,
      actions: [
        action('a', 'x', { status: 'done', completedAt: '2026-03-01T12:00:00Z' }),
        action('b', 'y', { status: 'done', completedAt: '2025-12-30T12:00:00Z' }),
        action('c', 'z', { status: 'active' }),
      ],
      goals: [
        { completed: true, completed_at: '2026-06-01T12:00:00Z' },
        { completed: true, completed_at: null },
        { completed: false, completed_at: null },
      ],
      daily: [
        day('2026-12-01', { energy_level: 6 }),
        day('2026-12-02', { walk: true }),
        day('2026-12-03', { walk: false }),
        day('2026-12-05', { sleep_hours_self: 7 }),
        day('2026-12-06'), // empty row: not a check-in
      ],
    })
    expect(n).toEqual({ year: 2026, tasksDone: 1, goalsDone: 1, checkinDays: 4, bestStreak: 3 })
  })
})

describe('goalsByArea', () => {
  it('rolls goals up by section with friendly names', () => {
    const areas = goalsByArea([
      { section: 'career', completed: true, status: 'completed' },
      { section: 'career', completed: false, status: 'active' },
      { section: 'financial', completed: false, status: 'active' },
      { section: 'health', completed: false, status: 'archived' },
    ])
    expect(areas).toEqual([
      { area: 'Career', done: 1, total: 2, pct: 50 },
      { area: 'Money', done: 0, total: 1, pct: 0 },
    ])
  })
})
