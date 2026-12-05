// Dec 2026: Brandon's Checking Cash Flow doc is the source of truth for the
// checking projection. While financial_settings.checking_plan covers a day, the
// runway walk must land on the doc's balance for that day, to the cent.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyCheckingPlan, parseCheckingPlan } from '@/lib/finance/checkingPlan'
import { computeRunwayProjection, type PaycheckSchedule } from '@/lib/finance/txnAggregate'
import type { CashEvent } from '@/lib/finance/cashEvents'

const fixture = (f: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures', f), 'utf8'))
const RAW = fixture('checking_plan_dec2026.json')
const DOC: Record<string, number> = fixture('checking_plan_dec2026_doc_balances.json')

const TODAY = new Date('2026-12-05T00:00:00')
const schwab: PaycheckSchedule = {
  employer: 'Charles Schwab', firstPayday: '2026-12-04', periodDays: 14, payFrequency: 26,
  netPerCheck: 6376.9, monthlyNet: 14103,
}
// What the app adds on its own: promo payoffs on their expiry dates and the
// old Dec 15 gift. Inside the plan these must not count.
const APP_EVENTS: CashEvent[] = [
  { date: '2026-12-09', amount: -3534, label: 'Pay off Chase Freedom Unlimited' },
  { date: '2026-12-12', amount: -2684, label: 'Pay off Chase Freedom' },
  { date: '2026-12-15', amount: 15000, label: '$15K gift' },
  { date: '2026-12-31', amount: -15000, label: 'Property tax (planned payment)' },
  { date: '2027-03-03', amount: -500, label: 'After the plan' },
]

function walk() {
  const { events, ledger } = applyCheckingPlan(parseCheckingPlan(RAW), APP_EVENTS, '2026-12-05')
  return computeRunwayProjection(7058.26, 11339, 0, null, TODAY, schwab, events, ledger)
}

describe('parseCheckingPlan', () => {
  it('reads the plan and skips bad items', () => {
    const p = parseCheckingPlan({ through: '2027-01-31', net_per_check: 6207, items: [
      { date: '2027-01-02', amount: -10, label: 'ok' },
      { date: 'soon', amount: -10, label: 'bad date' },
      { date: '2027-01-03', amount: 0, label: 'zero' },
      { date: '2027-02-03', amount: -10, label: 'after through' },
    ] })
    expect(p?.items.map(i => i.label)).toEqual(['ok'])
    expect(p?.netPerCheck).toBe(6207)
  })
  it('no through date or switched off means no plan', () => {
    expect(parseCheckingPlan({ items: [] })).toBeNull()
    expect(parseCheckingPlan({ through: '2027-02-28', enabled: false })).toBeNull()
  })
})

describe('applyCheckingPlan', () => {
  it('keeps only plan items inside the window and app events after it', () => {
    const { events, ledger } = applyCheckingPlan(parseCheckingPlan(RAW), APP_EVENTS, '2026-12-05')
    expect(ledger?.through).toBe('2027-02-28')
    expect(events.some(e => e.label === '$15K gift')).toBe(false)
    expect(events.some(e => e.label === 'Pay off Chase Freedom')).toBe(false)
    expect(events.at(-1)?.label).toBe('After the plan')
  })
  it('an ended plan is ignored', () => {
    const { events, ledger } = applyCheckingPlan(parseCheckingPlan(RAW), APP_EVENTS, '2027-03-01')
    expect(ledger).toBeNull()
    expect(events).toBe(APP_EVENTS)
  })
})

describe('runway walk with the checking plan', () => {
  it('matches every balance in the doc, to the cent', () => {
    const r = walk()
    const daily = new Map(r.checkingPlan!.daily.map(d => [d.date, d.cash]))
    for (const [date, cash] of Object.entries(DOC)) expect([date, daily.get(date)]).toEqual([date, cash])
    expect(r.checkingPlan!.daily).toHaveLength(86) // Dec 5 through Feb 28
  })
  it("reports the doc's lowest day each month and no gap", () => {
    const r = walk()
    expect(r.checkingPlan!.monthLows).toEqual([
      { month: '2026-12', date: '2026-12-15', cash: 372.01 },
      { month: '2027-01', date: '2027-01-14', cash: 758.27 },
      { month: '2027-02', date: '2027-02-25', cash: 1209.69 },
    ])
    expect(r.checkingPlan!.endCash).toBe(5044.69)
    expect(r.shortfall).toBeNull()
    expect(r.cashOutDate).toBeNull()
    expect(r.employment?.lowPointCash).toBe(372)
    expect(r.employment?.lowPointDate).toBe('2026-12-15')
  })
  it('without a plan the walk is unchanged', () => {
    const r = computeRunwayProjection(7058.26, 11339, 0, null, TODAY, schwab, APP_EVENTS)
    expect(r.checkingPlan).toBeNull()
    expect(r.shortfall?.deepestDate).toBe('2026-12-14')
  })
})
