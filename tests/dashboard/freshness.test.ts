// Dashboard freshness dots (ROADMAP Phase 3): how current each source is.
import { describe, expect, it } from 'vitest'
import {
  ageInHours, agoLabel, chicagoDate, computeFreshness, freshness, levelFor, newest, oldest, worstLevel,
  FRESHNESS_RULES,
} from '@/lib/freshness'
import { lastCheckinDay } from '@/lib/freshnessLoader'
import type { HealthDailyRow } from '@/lib/health/overview'

// Sun Dec 6, 2026, 12:00 PM Chicago (18:00 UTC)
const NOW = new Date('2026-12-06T18:00:00Z')

const day = (d: string, r: Partial<HealthDailyRow> = {}): HealthDailyRow => ({
  day: d, sleep_hours_self: null, energy_level: null, lifted: null, session_type: null, sauna: null, walk: null,
  peloton: null, lights_out_on_time: null, game_off_on_time: null, journal: null, nicotine_free: null,
  weight_self: null, recovery_score: null, hrv_ms: null, rhr_bpm: null, day_strain: null,
  sleep_performance_pct: null, sleep_hours_device: null, ...r,
})

describe('chicagoDate', () => {
  it('uses Chicago, not UTC, near midnight', () => {
    // 03:00 UTC Dec 7 is still 9 PM Dec 6 in Chicago
    expect(chicagoDate(new Date('2026-12-07T03:00:00Z'))).toBe('2026-12-06')
  })
})

describe('ageInHours', () => {
  it('ages ISO instants in hours', () => {
    expect(ageInHours('2026-12-06T11:32:58Z', NOW)).toBeCloseTo(6.45, 1)
  })
  it('ages date-only values in whole Chicago days', () => {
    expect(ageInHours('2026-12-06', NOW)).toBe(0)
    expect(ageInHours('2026-12-04', NOW)).toBe(48)
  })
  it('clamps the future to zero and rejects junk', () => {
    expect(ageInHours('2026-12-07T00:00:00Z', NOW)).toBe(0)
    expect(ageInHours('not a date', NOW)).toBeNull()
    expect(ageInHours(null, NOW)).toBeNull()
  })
})

describe('levelFor', () => {
  const rule = { freshHours: 24, staleHours: 72 }
  it('splits fresh / aging / stale at the thresholds', () => {
    expect(levelFor(0, rule)).toBe('fresh')
    expect(levelFor(24, rule)).toBe('fresh')
    expect(levelFor(25, rule)).toBe('aging')
    expect(levelFor(72, rule)).toBe('aging')
    expect(levelFor(73, rule)).toBe('stale')
    expect(levelFor(null, rule)).toBe('missing')
  })
})

describe('agoLabel', () => {
  it('reads naturally for days and hours', () => {
    expect(agoLabel('2026-12-06', 0)).toBe('today')
    expect(agoLabel('2026-12-05', 24)).toBe('yesterday')
    expect(agoLabel('2026-12-01', 120)).toBe('5d ago')
    expect(agoLabel('2026-12-06T17:30:00Z', 0.5)).toBe('just now')
    expect(agoLabel('2026-12-06T12:00:00Z', 6)).toBe('6h ago')
    expect(agoLabel('2026-12-03T12:00:00Z', 78)).toBe('3d ago')
    expect(agoLabel(null, null)).toBe('never')
  })
})

describe('freshness per source', () => {
  it('bank sync from this morning is fresh; three days old is aging; a week is stale', () => {
    expect(freshness('bank', '2026-12-06T11:32:00Z', NOW).level).toBe('fresh')
    expect(freshness('bank', '2026-12-04T11:32:00Z', NOW).level).toBe('aging')
    expect(freshness('bank', '2026-11-29T11:32:00Z', NOW).level).toBe('stale')
  })
  it("Friday's prices are still fresh on Monday morning", () => {
    const monday = new Date('2026-12-07T13:00:00Z')
    expect(freshness('prices', '2026-12-04T21:24:54Z', monday).level).toBe('fresh')
  })
  it('a check-in two days back is aging, four days back stale', () => {
    expect(freshness('checkin', '2026-12-04', NOW).level).toBe('aging')
    expect(freshness('checkin', '2026-12-02', NOW).level).toBe('stale')
  })
  it('debts edited three weeks ago are aging, not stale', () => {
    expect(freshness('debts', '2026-11-17T03:44:34Z', NOW).level).toBe('aging')
  })
  it('explains itself in the tooltip and links to where it refreshes', () => {
    const f = freshness('bank', '2026-12-06T11:32:00Z', NOW)
    expect(f.title).toBe('Bank sync: oldest bank connection last synced 6h ago (fresh)')
    expect(f.href).toBe(FRESHNESS_RULES.bank.href)
    expect(freshness('checkin', null, NOW).title).toBe('Check-in: no data yet')
  })
})

describe('oldest / newest / worstLevel', () => {
  it('ignores blanks', () => {
    expect(oldest(['2026-12-06T11:00:00Z', null, '2026-12-05T11:00:00Z'])).toBe('2026-12-05T11:00:00Z')
    expect(newest(['2026-12-04', '2026-12-06', null])).toBe('2026-12-06')
    expect(oldest([null, undefined])).toBeNull()
  })
  it('ranks stale worst', () => {
    expect(worstLevel(['fresh', 'aging'])).toBe('aging')
    expect(worstLevel(['fresh', 'stale', 'missing'])).toBe('stale')
    expect(worstLevel([])).toBe('fresh')
  })
})

describe('computeFreshness', () => {
  it('follows the oldest bank sync and the newest brief', () => {
    const m = computeFreshness({
      bankSyncs: ['2026-12-06T11:32:00Z', '2026-11-30T11:32:00Z'],
      briefDates: ['2026-12-04', '2026-12-06', null],
      lastCheckin: null,
      pricesAt: '2026-12-04T21:24:54Z',
      debtsAt: '2026-11-17T03:44:34Z',
      tasksAt: '2026-12-04T14:16:26Z',
    }, NOW)
    expect(m.bank.level).toBe('stale')
    expect(m.briefs.level).toBe('fresh')
    expect(m.checkin.level).toBe('missing')
    expect(m.prices.level).toBe('fresh')
    expect(m.debts.level).toBe('aging')
    expect(m.tasks.level).toBe('fresh')
  })
  it('no bank connections reads as missing', () => {
    const m = computeFreshness({ bankSyncs: [], briefDates: [], lastCheckin: null, pricesAt: null, debtsAt: null, tasksAt: null }, NOW)
    expect(m.bank.level).toBe('missing')
    expect(m.apple.level).toBe('missing')
  })
  it('ages Apple Card by its newest imported line on a monthly clock', () => {
    const base = { bankSyncs: [], briefDates: [], lastCheckin: null, pricesAt: null, debtsAt: null, tasksAt: null }
    expect(computeFreshness({ ...base, appleAt: '2026-11-30' }, NOW).apple.level).toBe('fresh')
    expect(computeFreshness({ ...base, appleAt: '2026-10-27' }, NOW).apple.level).toBe('aging')
    expect(computeFreshness({ ...base, appleAt: '2026-10-15' }, NOW).apple.level).toBe('stale')
    expect(FRESHNESS_RULES.apple.href).toBe('/import')
  })
})

describe('lastCheckinDay', () => {
  it('skips empty placeholder rows and future days', () => {
    const rows = [
      day('2026-11-20', { energy_level: 7 }),
      day('2026-11-23'), day('2026-12-06'), // rows with every field empty
      day('2026-12-08', { lifted: true }),
    ]
    expect(lastCheckinDay(rows, '2026-12-06')).toBe('2026-11-20')
    expect(lastCheckinDay([day('2026-12-01')], '2026-12-06')).toBeNull()
  })
})
