// Subscription and bill detection over imported transactions (recurring.ts).
import { describe, expect, it } from 'vitest'
import { detectRecurring, merchantKey, EMPTY_RECURRING } from '@/lib/finance/recurring'
import type { TxnRow } from '@/lib/finance/txnAggregate'

const tx = (date: string, amount: number, merchant: string, category = 'Entertainment'): TxnRow =>
  ({ transaction_date: date, amount, merchant, category })

// Monthly charges on the given day, from a start month for n months
function monthly(merchant: string, amount: number | ((i: number) => number), start: [number, number], n: number, day = 5, category?: string): TxnRow[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(start[0], start[1] - 1 + i, day))
    return tx(d.toISOString().slice(0, 10), typeof amount === 'function' ? amount(i) : amount, merchant, category)
  })
}

describe('merchantKey', () => {
  it('strips processor prefixes, phone numbers and padding', () => {
    expect(merchantKey('TST* JOES PIZZA   DALLAS TX')).toBe('JOES PIZZA')
    expect(merchantKey('NETFLIX.COM 866-579-7172 CA')).toBe('NETFLIX COM CA')
    expect(merchantKey('PAYPAL *SPOTIFY')).toBe('SPOTIFY')
  })
  it('keeps at most four words', () => {
    expect(merchantKey('ONE TWO THREE FOUR FIVE')).toBe('ONE TWO THREE FOUR')
  })
})

describe('detectRecurring', () => {
  it('returns the empty result with no usable rows', () => {
    expect(detectRecurring([])).toEqual(EMPTY_RECURRING)
  })

  it('finds a steady monthly subscription and prices it per month', () => {
    const r = detectRecurring(monthly('UBER ONE', 9.99, [2026, 5], 6, 3, 'Travel'))
    expect(r.active).toHaveLength(1)
    expect(r.active[0]).toMatchObject({ key: 'UBER ONE', name: 'Uber One', cadence: 'monthly', monthlyCost: 9.99, kind: 'subscription', status: 'active', count: 6 })
    expect(r.subsMonthlyTotal).toBe(9.99)
  })

  it('ignores restaurants, groceries, card payments and refunds', () => {
    const r = detectRecurring([
      ...monthly('CHIPOTLE', 14, [2026, 5], 6, 3, 'Food & Dining'),
      ...monthly('KROGER', 120, [2026, 5], 6, 3, 'Groceries'),
      ...monthly('CHASE AUTOPAY', 500, [2026, 5], 6, 3, 'Card Payment'),
      ...monthly('REFUND CO', -10, [2026, 5], 6, 3),
    ])
    expect(r.active).toEqual([])
  })

  it('ignores interest and fees that look recurring', () => {
    expect(detectRecurring(monthly('INTEREST CHARGE ON PURCHASES', 61, [2026, 5], 6)).active).toEqual([])
  })

  it('does not count an irregular merchant as recurring', () => {
    const rows = ['2026-05-01', '2026-05-09', '2026-06-20', '2026-06-23', '2026-08-30'].map(d => tx(d, 40, 'SHELL OIL', 'Auto & Transport'))
    expect(detectRecurring(rows).active).toEqual([])
  })

  it('does not count a merchant whose amount swings widely', () => {
    const r = detectRecurring(monthly('AMAZON MKTPL', i => [12, 90, 33, 150, 8, 61][i], [2026, 5], 6, 3, 'Shopping'))
    expect(r.active).toEqual([])
  })

  it('classifies utilities and insurance as bills, by category or by name', () => {
    const r = detectRecurring([
      ...monthly('TXU ENERGY', 180, [2026, 5], 6, 10, 'Other'),
      ...monthly('NETFLIX', 24.99, [2026, 5], 6, 12),
    ])
    const kinds = Object.fromEntries(r.active.map(c => [c.key, c.kind]))
    expect(kinds).toEqual({ 'TXU ENERGY': 'bill', NETFLIX: 'subscription' })
    expect(r.billsMonthlyTotal).toBe(180)
  })

  it('marks a charge lapsed when it stops, and counts recent stops as savings', () => {
    const r = detectRecurring([
      ...monthly('HULU', 17.99, [2026, 3], 4, 8),          // Mar–Jun, then stops
      ...monthly('SPOTIFY', 11.99, [2026, 3], 8, 8),       // runs through Oct
    ])
    expect(r.lapsed.map(c => c.key)).toEqual(['HULU'])
    expect(r.active.map(c => c.key)).toEqual(['SPOTIFY'])
    expect(r.lapsedMonthlySavings).toBe(17.99)
  })

  it('flags price creep on the last three charges', () => {
    const r = detectRecurring(monthly('YOUTUBE PREMIUM', i => (i < 4 ? 13.99 : 15.99), [2026, 3], 8, 15))
    expect(r.active[0].priceChangePct).toBeCloseTo(14.3, 1)
    expect(r.creepCount).toBe(1)
  })

  it('flags a zombie: on the cancel list but still charging', () => {
    const r = detectRecurring(monthly('PARAMOUNT PLUS', 12.99, [2026, 5], 6), ['Paramount+'])
    expect(r.active[0].zombie).toBe(true)
    expect(r.zombieCount).toBe(1)
  })

  it('treats an annual renewal at the same price as recurring, per month', () => {
    const r = detectRecurring([tx('2025-03-01', 99, 'AMAZON PRIME'), tx('2026-03-01', 99, 'AMAZON PRIME'), tx('2026-10-01', 9.99, 'OTHER SUB'), tx('2026-11-01', 9.99, 'OTHER SUB')])
    const prime = [...r.active, ...r.lapsed].find(c => c.key === 'AMAZON PRIME')
    expect(prime).toMatchObject({ cadence: 'annual', monthlyCost: 8.25 })
  })

  it('two visits a year apart at different prices are not a renewal', () => {
    const r = detectRecurring([tx('2025-03-01', 99, 'HOTEL STAY'), tx('2026-03-01', 240, 'HOTEL STAY')])
    expect([...r.active, ...r.lapsed]).toEqual([])
  })

  it('collapses same-day split charges into one', () => {
    const rows = monthly('GOOGLE ONE', 1.99, [2026, 5], 6, 20)
    rows.push(tx(rows[2].transaction_date, 1.99, 'GOOGLE ONE'))
    const r = detectRecurring(rows)
    expect(r.active[0].count).toBe(6)
  })

  it('skips rows with no date', () => {
    const r = detectRecurring([...monthly('NTTA', 40, [2026, 5], 6, 2, 'Auto & Transport'), tx('', 40, 'NTTA')])
    expect(r.active[0].count).toBe(6)
  })

  it('joins one service billed under different descriptors', () => {
    const r = detectRecurring([
      tx('2026-05-13', 5.32, 'GOPRO.COM/SUBSCRIPTISAN MATEO           CA'),
      tx('2026-06-13', 5.32, 'GOPRO.COM/SUBSCRIPTISAN MATEO           CA'),
      tx('2026-07-13', 5.32, 'GoPro'),
      tx('2026-08-13', 5.32, 'GoPro'),
    ])
    expect(r.active).toHaveLength(1)
    expect(r.active[0]).toMatchObject({ key: 'GOPRO', name: 'GoPro', count: 4 })
  })

  it('counts a charge imported twice from two sources once', () => {
    // CSV row and Plaid row for the same charge, a day apart, different account names
    const rows: TxnRow[] = []
    for (const [csv, plaid] of [['2026-06-10', '2026-06-11'], ['2026-07-10', '2026-07-11'], ['2026-08-10', '2026-08-11'], ['2026-09-10', '2026-09-11']]) {
      rows.push({ ...tx(csv, 14.06, 'PARAMOUNT+          SAN FRANCISCO'), account_name: 'AmEx Platinum' })
      rows.push({ ...tx(plaid, 14.06, 'Paramount+'), account_name: 'American Express Platinum Card ···3002' })
    }
    const r = detectRecurring(rows)
    expect(r.active[0]).toMatchObject({ key: 'PARAMOUNT', monthlyCost: 14.06, count: 4 })
  })

  it('drops a stray off-amount charge under the same name', () => {
    const rows = monthly('Google', 16.8, [2026, 5], 6, 1, 'Shopping')
    rows.push(tx('2026-08-06', 1.99, 'Google', 'Shopping'))
    const r = detectRecurring(rows)
    expect(r.active[0]).toMatchObject({ key: 'GOOGLE WORKSPACE', monthlyCost: 16.8, cadence: 'monthly' })
  })

  it('surfaces a new monthly subscription after two matching charges', () => {
    const r = detectRecurring([
      { ...tx('2026-10-03', 21.28, 'Perplexity Ai Inc.', 'Business Services'), account_name: 'PayPal PayPal' },
      { ...tx('2026-11-03', 21.28, 'Perplexity Ai Inc.', 'Business Services'), account_name: 'PayPal PayPal' },
      tx('2026-11-20', 5, 'ANYTHING'),
    ])
    expect(r.active.map(c => c.key)).toEqual(['PERPLEXITY'])
    expect(r.active[0]).toMatchObject({ count: 2, billedVia: 'PayPal', status: 'active' })
  })

  it('does not count two old matching charges as a new subscription', () => {
    const r = detectRecurring([tx('2026-03-03', 20, 'SOME SHOP'), tx('2026-04-03', 20, 'SOME SHOP'), tx('2026-11-20', 5, 'ANYTHING')])
    expect([...r.active, ...r.lapsed].map(c => c.key)).not.toContain('SOME SHOP')
  })

  it('treats health insurance premiums as a bill', () => {
    const r = detectRecurring(monthly('Blue Cross Blue Shield', 456.66, [2026, 5], 6, 1, 'Health & Wellness'))
    expect(r.active[0].kind).toBe('bill')
  })

  it('notes the middleman that bills a subscription', () => {
    const r = detectRecurring(monthly('AplPay PADDLE.NET* SASTORIA', 12.49, [2026, 5], 6, 5, 'Business Services'))
    expect(r.active[0].billedVia).toBe('Paddle')
  })
})
