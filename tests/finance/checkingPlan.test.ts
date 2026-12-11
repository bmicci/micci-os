// Dec 2026: Brandon's Checking Cash Flow doc is the source of truth for the
// checking projection. While financial_settings.checking_plan covers a day, the
// runway walk must land on the doc's balance for that day, to the cent.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyCheckingPlan, parseCheckingPlan, planMonths, planScenarios, planWhatIf } from '@/lib/finance/checkingPlan'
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

describe('what-ifs the plan leaves out', () => {
  const plan = parseCheckingPlan(RAW)!
  const byId = (id: string) => plan.scenarios.find(s => s.id === id)!

  it('reads the scenarios; a removed item becomes its opposite on its date', () => {
    expect(plan.scenarios.map(s => s.id)).toEqual(['refund_late', 'trade_in', 'citi_extra', 'car_lease', 'christmas_money'])
    expect(byId('refund_late').changes).toEqual([
      { date: '2026-12-18', amount: -456.66, label: 'Without: BCBS refund (date unknown)' },
      { date: '2026-12-31', amount: 2640, label: 'Without: Chase Freedom payoff (est.; Jan 29 if BCBS refund is late)' },
      { date: '2027-01-09', amount: -40, label: 'Chase Freedom minimum (est.)' },
      { date: '2027-01-29', amount: -2693, label: 'Chase Freedom payoff (est., late-refund path)' },
    ])
    // Editable placeholders may hold 0 (to be set in the app)
    expect(byId('christmas_money')).toMatchObject({ editable: true, changes: [{ date: '2026-12-25', amount: 0 }] })
  })

  it('skips bad scenarios', () => {
    const p = parseCheckingPlan({ through: '2027-01-31', items: [], scenarios: [
      { id: 'a', label: 'no changes', add: [] },
      { id: 'b', label: 'zero, not editable', add: [{ date: '2027-01-02', amount: 0, label: 'x' }] },
      { id: 'c', label: 'two edits', editable: true, add: [{ date: '2027-01-02', amount: 1, label: 'x' }, { date: '2027-01-03', amount: 1, label: 'y' }] },
      { label: 'no id', add: [{ date: '2027-01-02', amount: 5, label: 'x' }] },
      { id: 'd', label: 'ok', remove: ['missing'], add: [{ date: '2027-01-02', amount: 5, label: 'x' }] },
    ] })
    expect(p?.scenarios.map(s => s.id)).toEqual(['d'])
  })

  it("the late-refund path lands on the doc's other lows", () => {
    const r = walk()
    const w = planWhatIf(r.checkingPlan!.daily, byId('refund_late').changes)
    expect(w.monthLows).toEqual([
      { month: '2026-12', date: '2026-12-15', cash: 372.01 },
      { month: '2027-01', date: '2027-01-14', cash: 2901.61 },
      { month: '2027-02', date: '2027-02-25', cash: 660.03 },
    ])
    expect(w.belowZero).toBeNull()
  })

  it('changes outside the plan window or of $0 are ignored', () => {
    const r = walk()
    const w = planWhatIf(r.checkingPlan!.daily, [
      { date: '2026-12-01', amount: -9999, label: 'before today' },
      { date: '2027-03-15', amount: -9999, label: 'after the plan' },
      { date: '2027-01-05', amount: 0, label: 'unset' },
    ])
    expect(w.endCash).toBe(r.checkingPlan!.endCash)
    expect(w.monthLows).toEqual(r.checkingPlan!.monthLows)
  })

  it('a big enough outflow shows the days below $0', () => {
    const r = walk()
    const w = planWhatIf(r.checkingPlan!.daily, [{ date: '2026-12-14', amount: -1000, label: 'Car due at signing' }])
    expect(w.belowZero).toMatchObject({ first: '2026-12-15', days: 8, deepest: { date: '2026-12-15', cash: -627.99 } })
    expect(w.daily.find(d => d.date === '2026-12-14')!.lines!.at(-1)).toEqual({ label: 'Car due at signing', amount: -1000, kind: 'whatif' })
  })

  it('adds "real paycheck" when the pay stub differs from the plan figure', () => {
    const r = walk()
    const all = planScenarios(plan, r.checkingPlan!, 6376.9)
    const real = all.find(s => s.id === 'real_paycheck')!
    expect(real.changes.map(c => c.date)).toEqual(['2026-12-18', '2026-12-31', '2027-01-15', '2027-01-29', '2027-02-12', '2027-02-26'])
    expect(real.changes.every(c => c.amount === 169.9)).toBe(true)
    expect(planWhatIf(r.checkingPlan!.daily, real.changes).endCash).toBe(Math.round((5044.69 + 6 * 169.9) * 100) / 100)
    expect(planScenarios(plan, r.checkingPlan!, 6207).some(s => s.id === 'real_paycheck')).toBe(false)
    expect(planScenarios(plan, r.checkingPlan!, null).some(s => s.id === 'real_paycheck')).toBe(false)
  })
})

describe('month-by-month view', () => {
  it("each month's start + in + out = its end, and months chain", () => {
    const r = walk()
    const months = planMonths(r.checkingPlan!.startCash, r.checkingPlan!.daily)
    expect(months.map(m => m.month)).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(months[0].start).toBe(7058.26)
    for (const m of months) expect(Math.round((m.start + m.moneyIn + m.moneyOut) * 100) / 100).toBe(m.end)
    expect(months[1].start).toBe(months[0].end)
    expect(months[2].end).toBe(5044.69)
    expect(months.map(m => m.low.cash)).toEqual([372.01, 758.27, 1209.69])
  })
  it('labels each paycheck with the employer at the plan figure', () => {
    const r = walk()
    expect(r.checkingPlan!.daily.find(d => d.date === '2026-12-18')!.lines).toContainEqual(
      { label: 'Charles Schwab paycheck', amount: 6207, kind: 'paycheck' },
    )
  })
})
