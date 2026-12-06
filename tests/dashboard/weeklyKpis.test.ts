// Weekly KPIs from the /today rows (ROADMAP Phase 3).
import { describe, expect, it } from 'vitest'
import type { ActionItem } from '@/lib/financial-data'
import type { HealthDailyRow } from '@/lib/health/overview'
import type { TxnRow } from '@/lib/finance/txnAggregate'
import { kpiDelta, weekLabel, weekStart, weeklyKpis } from '@/lib/weeklyKpis'
import { kpiWindowStart } from '@/lib/freshnessLoader'

const TODAY = '2026-12-06' // a Sunday: last day of the Nov 30 – Dec 6 week
const WED = '2026-12-02'

const day = (d: string, r: Partial<HealthDailyRow> = {}): HealthDailyRow => ({
  day: d, sleep_hours_self: null, energy_level: null, lifted: null, session_type: null, sauna: null, walk: null,
  peloton: null, lights_out_on_time: null, game_off_on_time: null, journal: null, nicotine_free: null,
  weight_self: null, recovery_score: null, hrv_ms: null, rhr_bpm: null, day_strain: null,
  sleep_performance_pct: null, sleep_hours_device: null, ...r,
})

const done = (title: string, completedAt: string): ActionItem => ({
  priority: 'blue', title, detail: '', status: 'done', completedAt,
})

const tx = (date: string, amount: number, category = 'Shopping'): TxnRow => ({ transaction_date: date, amount, category })

describe('weekStart', () => {
  it('returns the Monday, Sundays included', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30') // Sun
    expect(weekStart('2026-11-30')).toBe('2026-11-30') // Mon
    expect(weekStart('2026-12-02')).toBe('2026-11-30') // Wed
    expect(weekStart('2027-01-01')).toBe('2026-12-28') // across the year
  })
  it('sets the KPI window start', () => {
    expect(kpiWindowStart(TODAY, 1)).toBe('2026-11-30')
    expect(kpiWindowStart(TODAY, 6)).toBe('2026-10-26')
  })
})

describe('weeklyKpis', () => {
  it('returns N weeks oldest first, the last one current', () => {
    const w = weeklyKpis({ daily: [], actions: [], txns: [] }, TODAY, 6)
    expect(w).toHaveLength(6)
    expect(w[0].start).toBe('2026-10-26')
    expect(w[5]).toMatchObject({ start: '2026-11-30', end: '2026-12-06', current: true, daysElapsed: 7 })
    expect(w[4].current).toBe(false)
  })

  it('counts only days elapsed in the current week', () => {
    const [, thisWk] = weeklyKpis({ daily: [], actions: [], txns: null }, WED, 2)
    expect(thisWk.daysElapsed).toBe(3)
    expect(thisWk.spend).toBeNull()
  })

  it('counts real check-ins and ignores empty placeholder rows', () => {
    const daily = [
      day('2026-11-30', { energy_level: 6, lifted: true, walk: false }),
      day('2026-12-01'), // empty row: not a check-in
      day('2026-12-02', { sleep_hours_self: 7, lifted: true, walk: true, journal: false }),
    ]
    const [thisWk] = weeklyKpis({ daily, actions: [], txns: [] }, TODAY, 1)
    expect(thisWk.checkins).toBe(2)
    // answers: lifted×2 (2 hits), walk×2 (1 hit), journal×1 (0) → 3 / 5
    expect(thisWk.habitRate).toBe(60)
    expect(thisWk.habits.find(h => h.key === 'lifted')).toMatchObject({ hits: 2, logged: 2 })
    expect(thisWk.habits.find(h => h.key === 'sauna')).toMatchObject({ hits: 0, logged: 0 })
  })

  it('averages sleep (device first) and energy', () => {
    const daily = [
      day('2026-11-30', { sleep_hours_self: 6, sleep_hours_device: 7.5, energy_level: 6 }),
      day('2026-12-01', { sleep_hours_self: 8, energy_level: 7 }),
    ]
    const [thisWk] = weeklyKpis({ daily, actions: [], txns: [] }, TODAY, 1)
    expect(thisWk.avgSleep).toBe(7.8)
    expect(thisWk.avgEnergy).toBe(6.5)
  })

  it('has no habit rate or averages without check-ins', () => {
    const [thisWk] = weeklyKpis({ daily: [day('2026-12-01')], actions: [], txns: [] }, TODAY, 1)
    expect(thisWk).toMatchObject({ checkins: 0, habitRate: null, avgSleep: null, avgEnergy: null })
  })

  it('buckets done actions by the Chicago day they closed', () => {
    const actions: ActionItem[] = [
      done('Sun night CT', '2026-11-30T04:30:00Z'), // 10:30 PM Sun Nov 29 CT → last week
      done('Mon', '2026-11-30T15:00:00Z'),
      done('Fri', '2026-12-04T14:16:26Z'),
      { priority: 'blue', title: 'open', detail: '', status: 'active', completedAt: '2026-12-01T12:00:00Z' },
      { priority: 'blue', title: 'no date', detail: '', status: 'done', completedAt: null },
    ]
    const [lastWk, thisWk] = weeklyKpis({ daily: [], actions, txns: [] }, TODAY, 2)
    expect(lastWk.actionsDone).toBe(1)
    expect(thisWk.actionsDone).toBe(2)
  })

  it('nets spend inside the week and skips transfers, card payments and income', () => {
    const txns = [
      tx('2026-11-29', 500),                 // last week
      tx('2026-11-30', 120.4, 'Groceries'),
      tx('2026-12-03', 80),
      tx('2026-12-03', -30),                 // refund
      tx('2026-12-04', 2000, 'Card Payment'),
      tx('2026-12-04', 900, 'Transfer'),
      tx('2026-12-04', -6376.9, 'Income'),
    ]
    const [lastWk, thisWk] = weeklyKpis({ daily: [], actions: [], txns }, TODAY, 2)
    expect(lastWk.spend).toBe(500)
    expect(thisWk.spend).toBe(170)
  })
})

describe('kpiDelta', () => {
  it('marks direction as good or bad', () => {
    expect(kpiDelta(70, 50)).toEqual({ diff: 20, good: true })
    expect(kpiDelta(6.5, 7)).toEqual({ diff: -0.5, good: false })
    expect(kpiDelta(400, 600, true)).toEqual({ diff: -200, good: true })
    expect(kpiDelta(5, 5)).toEqual({ diff: 0, good: null })
    expect(kpiDelta(null, 5)).toEqual({ diff: null, good: null })
  })
})

describe('weekLabel', () => {
  it('reads Mon – Sun', () => {
    expect(weekLabel({ start: '2026-11-30', end: '2026-12-06' })).toBe('Nov 30 – Dec 6')
  })
})
