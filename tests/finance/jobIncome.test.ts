import { describe, it, expect } from 'vitest'
import { offerPaycheck, type JobOffer } from '@/lib/finance/jobIncome'
import { roleSummary } from '@/lib/finance/roleSummary'

const schwab: JobOffer = {
  id: 'schwab',
  employer: 'Charles Schwab',
  kind: 'salary',
  employment: 'w2',
  annualSalary: 240000,
  bonusPct: 0,
  payFrequency: 26,
  startDate: '2026-11-16',
  firstPayday: '2026-12-04',
  filingStatus: 'single',
  contribution401kAnnual: 12000,
  healthPremiumPerCheck: 205.7,
  status: 'accepted',
}

describe('offerPaycheck: actual pay-stub net', () => {
  const est = offerPaycheck(schwab)
  const real = offerPaycheck({ ...schwab, actualNetPerCheck: 6376.9, actualNetAsOf: '2026-12-04' })

  it('without an actual figure, uses the estimate', () => {
    expect(est.netSource).toBe('estimate')
    expect(est.netPerCheckEarly).toBe(est.netPerCheckEstimate)
  })

  it('the real check replaces the estimate, and the estimate is kept', () => {
    expect(real.netSource).toBe('actual')
    expect(real.netPerCheckEarly).toBe(6376.9)
    expect(real.netPerCheckEstimate).toBe(est.netPerCheckEstimate)
  })

  it('average and monthly move by the same per-check gap', () => {
    const gap = 6376.9 - est.netPerCheckEstimate
    expect(real.netPerCheckAvg).toBeCloseTo(est.netPerCheckAvg + gap, 2)
    expect(Math.abs(real.monthlyNetAvg - (est.monthlyNetAvg + (gap * 26) / 12))).toBeLessThanOrEqual(1)
    // Average still sits above the early-year check (Social Security cap later in the year)
    expect(real.netPerCheckAvg).toBeGreaterThan(real.netPerCheckEarly)
  })

  it('ignores unusable values and falls back to the estimate', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
      const p = offerPaycheck({ ...schwab, actualNetPerCheck: bad })
      expect(p.netSource).toBe('estimate')
      expect(p.netPerCheckEarly).toBe(est.netPerCheckEstimate)
    }
  })

  it('accepts a numeric string from JSON', () => {
    const p = offerPaycheck({ ...schwab, actualNetPerCheck: '6376.90' as unknown as number })
    expect(p.netPerCheckEarly).toBe(6376.9)
  })

  it('role card shows the real figure and drops the estimate label', () => {
    const r = roleSummary(real, '2026-12-04')
    expect(r.netPerCheck).toBe(6376.9)
    expect(r.netIsActual).toBe(true)
    expect(roleSummary(est, '2026-12-04').netIsActual).toBe(false)
  })
})
