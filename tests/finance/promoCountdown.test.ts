import { describe, it, expect } from 'vitest'
import { promoCountdown, nextPromoCliff } from '@/lib/finance/promoCountdown'
import type { CardTrackerRow } from '@/lib/finance/masterPlan'
import type { PromoDeadline } from '@/lib/financial-data'

const promo = (p: Partial<PromoDeadline> & Pick<PromoDeadline, 'name' | 'acct' | 'balance' | 'expires'>): PromoDeadline =>
  ({ risk: null, note: '', ...p })

const planCard = (c: Partial<CardTrackerRow> & Pick<CardTrackerRow, 'key' | 'label' | 'promoEnds'>): CardTrackerRow => ({
  daysLeft: 0, planCleared: null, planClearsLate: false, planNow: 0, actual: 0, rateAfter: null, deferredInterest: 0, status: 'on_track', ...c,
})

const today = '2026-12-02'
const paydays = ['2026-11-20', '2026-12-04', '2026-12-18', '2026-12-31', '2027-01-15']

describe('promoCountdown', () => {
  const promos: PromoDeadline[] = [
    // Past its end date, card owes less: looks paid, not a red flag.
    promo({ name: 'Unlim BT3', acct: 'Chase Freedom Unlim (7117)', balance: 6446.73, expires: '2026-10-09', cardBalance: 3534 }),
    // Next promo overstated vs the card: due is capped at what the card owes.
    promo({ name: 'Unlim BT4', acct: 'Chase Freedom Unlim (7117)', balance: 3985.8, expires: '2026-12-09', cardBalance: 3534 }),
    promo({ name: 'Freedom BT3', acct: 'Chase Freedom (4628)', balance: 2683.94, expires: '2026-12-12', cardBalance: 2683.94 }),
    promo({ name: 'Best Buy deferred', acct: 'Citi Best Buy 4802', balance: 610.4, expires: '2026-12-27', risk: 311.74 }),
    promo({ name: 'Chase CREDIT CARD ···9313 — Equal Pay Promo', acct: 'Chase CREDIT CARD ···9313', balance: 191.22, expires: '2026-12-22', cardBalance: 1666.89 }),
    promo({ name: 'Citi BT', acct: 'Citi Diamond (4205)', balance: 11297, expires: '2027-06-18', cardBalance: 11297 }),
    promo({ name: 'Paid card', acct: 'PayPal Credit ···0646', balance: 300, expires: '2027-01-04', cardBalance: 0 }),
  ]
  const cards = [
    planCard({ key: 'chase_7117', label: 'Chase Freedom Unlimited ···7117', promoEnds: '2026-12-09', planCleared: '2027-01' }),
    planCard({ key: 'chase_4628', label: 'Chase Freedom ···4628', promoEnds: '2026-12-12', planCleared: '2026-12' }),
    planCard({ key: 'citi_diamond_4205', label: 'Citi Diamond ···4205', promoEnds: '2027-06-18', planCleared: '2027-03' }),
  ]
  const rows = promoCountdown(promos, cards, today, { paydays })
  const by = (k: string) => rows.find(r => r.key === k)!

  it('groups promos by card and uses the plan label when the plan tracks the card', () => {
    expect(rows.map(r => r.key).sort()).toEqual(['0646', '4205', '4628', '4802', '7117', '9313'])
    expect(by('7117').label).toBe('Chase Freedom Unlimited ···7117')
    expect(by('4802').label).toBe('Citi Best Buy ···4802')
    expect(by('4802').inPlan).toBe(false)
  })

  it('caps what is due at the card balance and flags overstated promos', () => {
    const r = by('7117')
    expect(r.next?.name).toBe('Unlim BT4')
    expect(r.dueByNext).toBe(3534)
    expect(r.unverified).toBe(true)
    expect(r.promos.find(i => i.name === 'Unlim BT3')?.likelyPaid).toBe(true)
    expect(r.status).toBe('urgent')
  })

  it('counts paychecks on or before the end date, from today', () => {
    expect(by('7117').paychecksLeft).toBe(1)          // Dec 4 only
    expect(by('7117').perPaycheck).toBe(3534)
    expect(by('4802').paychecksLeft).toBe(2)          // Dec 4, Dec 18
    expect(by('4802').perPaycheck).toBe(305.2)
    expect(by('4802').atRisk).toBe(311.74)
  })

  it('compares the plan payoff month with the promo end month', () => {
    expect(by('7117').planClearsLate).toBe(true)       // Jan 2027 vs Dec 9
    expect(by('4628').planClearsLate).toBe(false)      // same month counts as on time
    expect(by('4205').planClearsLate).toBe(false)
    expect(by('4205').status).toBe('later')
  })

  it('treats Equal Pay plans as installments, not cliffs', () => {
    const r = by('9313')
    expect(r.next?.installment).toBe(true)
    expect(r.perPaycheck).toBeNull()
    expect(r.status).toBe('later')
  })

  it('marks a card at $0 cleared and sorts it last', () => {
    expect(by('0646').status).toBe('cleared')
    expect(by('0646').dueByNext).toBe(0)
    expect(rows.at(-1)?.key).toBe('0646')
  })

  it('flags a past promo still open on a card that owes as much', () => {
    const r = promoCountdown([
      promo({ name: 'Old BT', acct: 'Card (1111)', balance: 500, expires: '2026-11-01', cardBalance: 900 }),
      promo({ name: 'New BT', acct: 'Card (1111)', balance: 400, expires: '2027-05-01', cardBalance: 900 }),
    ], [], today, { paydays })
    expect(r[0].status).toBe('unresolved')
    expect(r[0].next?.name).toBe('New BT')
  })

  it('picks the soonest real cliff', () => {
    expect(nextPromoCliff(rows)?.key).toBe('7117')
  })

  it('works without paydays', () => {
    const r = promoCountdown(promos, cards, today)
    expect(r.find(x => x.key === '4628')?.paychecksLeft).toBe(0)
    expect(r.find(x => x.key === '4628')?.perPaycheck).toBeNull()
  })
})
