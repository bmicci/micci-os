// 0% promo countdown for the Master Plan page — pure, no I/O.
//
// Reads the live promo list (`promo_deadlines`, the same rows the MCP
// micci_debts tool reports) rather than the plan's own deadline list, so a
// promo added or closed by the statements pipeline shows up here without a
// new plan load. Promos are grouped by card (last 4 digits). For each card:
// the next promo end, days and paychecks left before it, what has to be paid
// by then and per paycheck, and when the selected plan strategy has the card
// at $0. Nothing here closes a promo or changes data.

import type { PromoDeadline } from '@/lib/financial-data'
import { last4 } from './liveDebts'
import { daysBetween, monthEnd, type CardTrackerRow } from './masterPlan'

export type PromoCountdownStatus =
  | 'unresolved' // an active promo is past its end date and the card still owes on it
  | 'urgent'     // next promo end within `urgentDays`
  | 'soon'       // within `soonDays`
  | 'later'
  | 'cleared'    // the card is at $0

export interface PromoCountdownItem {
  name: string
  expires: string
  daysLeft: number
  balance: number
  deferredInterest: number
  /** Equal Pay / installment plans pay down on their own minimums; no cliff. */
  installment: boolean
  /** Past its end date while still marked active. */
  pastExpiry: boolean
  /** Past expiry and the card now owes less than this promo did. */
  likelyPaid: boolean
}

export interface PromoCountdownRow {
  key: string
  label: string
  /** Live (bank) balance of the card, when linked. */
  cardBalance: number | null
  promos: PromoCountdownItem[]
  /** The earliest promo end still ahead (installments only when nothing else is). */
  next: PromoCountdownItem | null
  /** What has to be paid by `next.expires`: that promo's balance, capped at what the card owes. */
  dueByNext: number
  /** Paychecks landing on or before `next.expires` (from today). */
  paychecksLeft: number | null
  /** `dueByNext` spread over those paychecks; null when none land before it. */
  perPaycheck: number | null
  /** Deferred interest charged if `next` is missed (deferred-interest promos only). */
  atRisk: number
  /** Tracked promos add up to more than the card owes: treat promo balances as unverified. */
  unverified: boolean
  /** Month the selected strategy has this card at $0, if the plan tracks the card. */
  planCleared: string | null
  /** The plan clears the card after `next` ends (interest runs in between). */
  planClearsLate: boolean
  inPlan: boolean
  status: PromoCountdownStatus
}

const INSTALLMENT = /equal pay|installment|my chase plan/i
const round2 = (n: number) => Math.round(n * 100) / 100
const RANK: Record<PromoCountdownStatus, number> = { unresolved: 0, urgent: 1, soon: 2, later: 3, cleared: 4 }

export interface PromoCountdownOptions {
  /** Paydays (YYYY-MM-DD, already on business days), any range; only those from today count. */
  paydays?: string[]
  urgentDays?: number
  soonDays?: number
  /** Dollars of slack when comparing promo totals with the card balance. */
  tolerance?: number
}

/** A short name for the card behind a promo: "Chase Freedom (4628)" → "Chase Freedom ···4628". */
function cardLabel(acct: string, digits: string | null, plan?: CardTrackerRow): string {
  if (plan) return plan.label
  const base = acct.replace(/\s*\(?(?:···|\.\.\.)?\s*\d{4}\)?\s*$/, '').trim() || acct
  return digits ? `${base} ···${digits}` : base
}

export function promoCountdown(
  promos: PromoDeadline[],
  planCards: CardTrackerRow[],
  today: string,
  opts: PromoCountdownOptions = {},
): PromoCountdownRow[] {
  const { urgentDays = 21, soonDays = 60, tolerance = 5 } = opts
  const paydays = (opts.paydays ?? []).filter(d => d >= today).sort()
  const planByDigits = new Map<string, CardTrackerRow>()
  for (const c of planCards) {
    const d = last4(c.label)
    if (d) planByDigits.set(d, c)
  }

  const groups = new Map<string, PromoDeadline[]>()
  for (const p of promos) {
    const key = last4(p.acct) ?? p.acct
    groups.set(key, [...(groups.get(key) ?? []), p])
  }

  const rows: PromoCountdownRow[] = []
  for (const [key, list] of groups) {
    const digits = /^\d{4}$/.test(key) ? key : null
    const plan = digits ? planByDigits.get(digits) : undefined
    const cardBalance = list.find(p => p.cardBalance != null)?.cardBalance ?? null

    const items: PromoCountdownItem[] = list
      .map(p => {
        const daysLeft = daysBetween(today, p.expires)
        return {
          name: p.name,
          expires: p.expires,
          daysLeft,
          balance: round2(p.balance),
          deferredInterest: p.risk ?? 0,
          installment: INSTALLMENT.test(p.name) || INSTALLMENT.test(p.note ?? ''),
          pastExpiry: daysLeft < 0,
          likelyPaid: daysLeft < 0 && cardBalance != null && cardBalance < p.balance,
        }
      })
      .sort((a, b) => a.expires.localeCompare(b.expires))

    const ahead = items.filter(i => !i.pastExpiry)
    const next = ahead.find(i => !i.installment) ?? ahead[0] ?? null
    const promoTotal = round2(ahead.reduce((s, i) => s + i.balance, 0))
    const unverified = cardBalance != null && promoTotal > cardBalance + tolerance
    const cleared = cardBalance != null && cardBalance <= 1

    let dueByNext = 0
    if (next && !cleared) {
      // Everything expiring on the same day as `next` is due together.
      const sameDay = ahead.filter(i => i.expires === next.expires && i.installment === next.installment)
      const raw = sameDay.reduce((s, i) => s + i.balance, 0)
      dueByNext = round2(cardBalance != null ? Math.min(raw, cardBalance) : raw)
    }
    const paychecksLeft = next ? paydays.filter(d => d <= next.expires).length : null
    const perPaycheck = next && !next.installment && dueByNext > 0 && paychecksLeft
      ? round2(dueByNext / paychecksLeft)
      : null
    const atRisk = next ? ahead.filter(i => i.expires === next.expires).reduce((s, i) => s + i.deferredInterest, 0) : 0

    const planCleared = plan?.planCleared ?? null
    const planClearsLate = !!plan && !!next && !next.installment && dueByNext > 0
      // Month granularity, the same rule as the card payoff tracker: a card the
      // plan clears in the promo's own month counts as on time.
      && (planCleared == null || monthEnd(planCleared) > monthEnd(next.expires.slice(0, 7)))

    const unresolved = items.some(i => i.pastExpiry && !i.likelyPaid && !i.installment)
    let status: PromoCountdownStatus
    if (cleared) status = 'cleared'
    else if (unresolved) status = 'unresolved'
    else if (!next) status = 'later'
    else if (next.daysLeft <= urgentDays && !next.installment) status = 'urgent'
    else if (next.daysLeft <= soonDays && !next.installment) status = 'soon'
    else status = 'later'

    rows.push({
      key, label: cardLabel(list[0].acct, digits, plan), cardBalance, promos: items, next, dueByNext,
      paychecksLeft, perPaycheck, atRisk: round2(atRisk), unverified, planCleared, planClearsLate,
      inPlan: !!plan, status,
    })
  }

  return rows.sort((a, b) =>
    RANK[a.status] - RANK[b.status]
    || (a.next?.expires ?? '9999').localeCompare(b.next?.expires ?? '9999'))
}

/** The card whose 0% ends soonest with money still on it (installment plans skipped). */
export function nextPromoCliff(rows: PromoCountdownRow[]): PromoCountdownRow | null {
  return rows
    .filter(r => r.status !== 'cleared' && r.next && !r.next.installment && r.dueByNext > 0)
    .sort((a, b) => a.next!.expires.localeCompare(b.next!.expires))[0] ?? null
}
