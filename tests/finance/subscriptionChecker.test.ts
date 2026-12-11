// Subscription checker over detected recurring charges (subscriptionChecker.ts).
import { describe, expect, it } from 'vitest'
import { checkSubscriptions, findBlindSpots, EMPTY_CHECK } from '@/lib/finance/subscriptionChecker'
import { EMPTY_RECURRING, type RecurringAnalysis, type RecurringCharge } from '@/lib/finance/recurring'

function charge(over: Partial<RecurringCharge>): RecurringCharge {
  return {
    name: 'Service', key: 'SERVICE', category: 'Entertainment', kind: 'subscription',
    cadence: 'monthly', cadenceDays: 30.4, monthlyCost: 10, lastAmount: 10, count: 12,
    firstSeen: '2025-06-01', lastCharged: '2026-11-20', status: 'active',
    priceChangePct: 0, zombie: false, billedVia: null,
    ...over,
  }
}

function analysis(active: RecurringCharge[]): RecurringAnalysis {
  return { ...EMPTY_RECURRING, hasData: true, dataEnd: '2026-12-08', active }
}

describe('checkSubscriptions', () => {
  it('returns the empty check with no data', () => {
    expect(checkSubscriptions(EMPTY_RECURRING)).toEqual(EMPTY_CHECK)
  })

  it('leaves a steady, older, unique subscription unflagged', () => {
    const c = checkSubscriptions(analysis([charge({})]))
    expect(c.flagged).toEqual([])
    expect(c.clean).toHaveLength(1)
    expect(c.clean[0].nextCharge).toBe('2026-12-20')
  })

  it('checks subscriptions only, not bills', () => {
    const c = checkSubscriptions(analysis([charge({ kind: 'bill', firstSeen: '2026-11-01' })]))
    expect(c.flagged).toEqual([])
    expect(c.clean).toEqual([])
  })

  it('flags a charge after a cancel decision first, with the audit note', () => {
    const c = checkSubscriptions(
      analysis([charge({ name: 'Paramount+', key: 'PARAMOUNT', zombie: true, monthlyCost: 14.6 }), charge({ name: 'Brand New', key: 'BRAND NEW', firstSeen: '2026-11-01', monthlyCost: 50 })]),
      [{ name: 'Paramount+', action: 'cancel', notes: 'Cut streaming' }],
    )
    expect(c.flagged.map(i => i.charge.key)).toEqual(['PARAMOUNT', 'BRAND NEW'])
    expect(c.flagged[0].flags[0].type).toBe('decided-cancel')
    expect(c.flagged[0].auditNote).toBe('Cut streaming')
    expect(c.flaggedMonthly).toBe(64.6)
  })

  it('flags overlapping services in the same group on both sides', () => {
    const c = checkSubscriptions(analysis([
      charge({ name: 'Google One', key: 'GOOGLE ONE', monthlyCost: 1.99 }),
      charge({ name: 'Google Workspace', key: 'GOOGLE WORKSPACE', monthlyCost: 16.8 }),
      charge({ name: 'Adobe', key: 'ADOBE' }),
    ]))
    expect(c.flagged.map(i => i.charge.key).sort()).toEqual(['GOOGLE ONE', 'GOOGLE WORKSPACE'])
    expect(c.flagged.find(i => i.charge.key === 'GOOGLE ONE')!.flags[0].detail).toContain('Google Workspace ($16.80/mo)')
  })

  it('flags a price increase, a new sign-up and a review-list item', () => {
    const c = checkSubscriptions(
      analysis([
        charge({ key: 'UP', priceChangePct: 12.5, lastAmount: 18 }),
        charge({ key: 'NEWISH', firstSeen: '2026-10-03' }),
        charge({ key: 'ADOBE' }),
      ]),
      [{ name: 'Adobe Creative Cloud', action: 'review', notes: 'Verify plan' }],
    )
    const types = Object.fromEntries(c.flagged.map(i => [i.charge.key, i.flags.map(f => f.type)]))
    expect(types).toEqual({ UP: ['price-up'], NEWISH: ['new'], ADOBE: ['review'] })
  })

  it('flags an annual renewal due within 30 days, not one months away', () => {
    const c = checkSubscriptions(analysis([
      charge({ key: 'SOON', cadence: 'annual', cadenceDays: 365, lastCharged: '2025-12-20', lastAmount: 99 }),
      charge({ key: 'LATER', cadence: 'annual', cadenceDays: 365, lastCharged: '2026-06-01', lastAmount: 99 }),
    ]))
    expect(c.flagged.map(i => i.charge.key)).toEqual(['SOON'])
    expect(c.flagged[0].nextCharge).toBe('2026-12-20')
  })

  it('rolls a missed next-charge estimate forward', () => {
    const c = checkSubscriptions(analysis([charge({ lastCharged: '2026-10-01' })]))
    expect(c.clean[0].nextCharge >= '2026-12-08').toBe(true)
  })

  it('says where to cancel when a middleman bills it', () => {
    const c = checkSubscriptions(analysis([charge({ billedVia: 'PayPal' })]))
    expect(c.clean[0].cancelHint).toContain('PayPal')
  })
})

describe('findBlindSpots', () => {
  it('notes Apple Card when it is paid but not synced', () => {
    expect(findBlindSpots([{ transaction_date: '2026-12-01', amount: 100, category: 'Card Payment', merchant: 'APPLE CARD', account_name: 'Chase Checking' }])).toHaveLength(1)
  })
  it('says nothing when Apple Card syncs', () => {
    expect(findBlindSpots([
      { transaction_date: '2026-12-01', amount: 100, category: 'Card Payment', merchant: 'APPLE CARD', account_name: 'Chase Checking' },
      { transaction_date: '2026-12-02', amount: 9.99, category: 'Shopping', merchant: 'APPLE.COM/BILL', account_name: 'Apple Card' },
    ])).toEqual([])
  })
})
