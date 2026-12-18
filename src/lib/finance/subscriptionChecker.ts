// ───────────────────────────────────────────────────────────────────────────
// Subscription checker — pure functions over the detected recurring charges.
//
// recurring.ts finds what charges on a cadence; this decides which of the
// active subscriptions are worth a second look and says why: still charging
// after a cancel decision, overlapping another service, a price increase,
// a new sign-up, an annual renewal coming up, or a service on the review
// list. It only shows and flags; nothing here cancels anything.
// ───────────────────────────────────────────────────────────────────────────

import type { RecurringAnalysis, RecurringCharge } from './recurring'
import type { TxnRow } from './txnAggregate'

export type CheckFlagType = 'decided-cancel' | 'overlap' | 'price-up' | 'renews-soon' | 'new' | 'review'

export interface CheckFlag {
  type: CheckFlagType
  label: string   // short chip text
  detail: string  // one plain sentence
}

export interface CheckItem {
  charge: RecurringCharge
  flags: CheckFlag[]
  nextCharge: string          // YYYY-MM-DD, estimated from the cadence
  cancelHint: string | null   // where the subscription is held, when a middleman bills it
  auditNote: string | null    // the note from the subscription audit list, if it matches
}

export interface SubscriptionCheck {
  hasData: boolean
  asOf: string
  flagged: CheckItem[]        // worth a look, most pressing first
  clean: CheckItem[]          // no flags
  flaggedMonthly: number      // what the flagged ones cost per month
  blindSpots: string[]        // places charges can hide from this view
}

export const EMPTY_CHECK: SubscriptionCheck = {
  hasData: false, asOf: '', flagged: [], clean: [], flaggedMonthly: 0, blindSpots: [],
}

/** A row from the `subscriptions` audit table (cancel / review / essential). */
export interface AuditRow {
  name: string
  action: string | null
  notes: string | null
}

// Services that do the same job. Two active members of one group is an overlap.
const OVERLAP_GROUPS: { label: string; re: RegExp }[] = [
  { label: 'cloud storage', re: /^(GOOGLE ONE|GOOGLE WORKSPACE|ICLOUD|DROPBOX|ONEDRIVE|MICROSOFT)/ },
  { label: 'AI assistants', re: /^(ANTHROPIC|OPENAI|PERPLEXITY|XAI|GROK|GEMINI)/ },
  { label: 'video streaming', re: /^(NETFLIX|HULU|PARAMOUNT|DISNEY|MAX|HBO|PEACOCK|APPLE TV|YOUTUBE TV|STARZ)/ },
  { label: 'music streaming', re: /^(SPOTIFY|APPLE MUSIC|YOUTUBE MUSIC|TIDAL|PANDORA)/ },
  { label: 'fitness memberships', re: /^(LIFETIME FITNESS|CLASSPASS|EQUINOX|PELOTON|ORANGETHEORY|LA FITNESS|PLANET FITNESS)/ },
]

const CANCEL_HINT: Record<NonNullable<RecurringCharge['billedVia']>, string> = {
  PayPal: 'Billed through PayPal: cancel with the service or in PayPal\'s automatic payments.',
  Paddle: 'Billed through Paddle for another company: the Paddle receipt email names the app and links to cancel.',
  Google: 'Billed by Google: manage it in Google Play subscriptions or the Google account.',
  Apple: 'Billed by Apple: manage it in iPhone Settings, under your name, then Subscriptions.',
}

const NEW_DAYS = 90
const RENEWAL_WINDOW_DAYS = 30

const compact = (s: string) => s.toUpperCase().replace(/[^A-Z]+/g, '')
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const usd = (n: number) => `$${n.toFixed(2)}`

function fmt(d: string): string {
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

/** The audit row for a charge, matched the same way recurring.ts matches zombies. */
function auditFor(c: RecurringCharge, audit: AuditRow[]): AuditRow | null {
  const k = compact(c.key)
  return audit.find(a => {
    const n = compact(a.name)
    return n.length >= 4 && (k.includes(n) || n.includes(k))
  }) ?? null
}

const FLAG_ORDER: CheckFlagType[] = ['decided-cancel', 'overlap', 'price-up', 'renews-soon', 'new', 'review']

/**
 * Check the active subscriptions.
 * `audit` — rows of the subscription audit list; `today` — defaults to the
 * newest transaction date so the result is stable for a given data set.
 */
export function checkSubscriptions(
  recurring: RecurringAnalysis,
  audit: AuditRow[] = [],
  opts: { today?: string; blindSpots?: string[] } = {},
): SubscriptionCheck {
  if (!recurring.hasData) return EMPTY_CHECK
  const asOf = opts.today ?? recurring.dataEnd
  const subs = recurring.active.filter(c => c.kind === 'subscription')

  const groupOf = (c: RecurringCharge) => OVERLAP_GROUPS.find(g => g.re.test(c.key)) ?? null

  const items: CheckItem[] = subs.map(c => {
    const flags: CheckFlag[] = []
    const row = auditFor(c, audit)
    let nextCharge = addDays(c.lastCharged, Math.round(c.cadenceDays))
    // Roll a missed estimate forward so "next" is never in the past.
    while (nextCharge < asOf) nextCharge = addDays(nextCharge, Math.round(c.cadenceDays))

    if (c.zombie) {
      flags.push({
        type: 'decided-cancel',
        label: 'Still charging',
        detail: `It's on your cancel list, and it charged again on ${fmt(c.lastCharged)}.`,
      })
    }

    const group = groupOf(c)
    if (group) {
      const others = subs.filter(o => o.key !== c.key && groupOf(o) === group)
      if (others.length > 0) {
        flags.push({
          type: 'overlap',
          label: 'Overlaps',
          detail: `You also pay for ${others.map(o => `${o.name} (${usd(o.monthlyCost)}/mo)`).join(' and ')}; both are ${group.label}.`,
        })
      }
    }

    if (c.priceChangePct != null && c.priceChangePct >= 3) {
      flags.push({
        type: 'price-up',
        label: `Up ${Math.round(c.priceChangePct)}%`,
        detail: `The price went up ${c.priceChangePct}% from what it used to charge; it's now ${usd(c.lastAmount)}.`,
      })
    }

    if (c.cadence !== 'monthly' && daysBetween(asOf, nextCharge) <= RENEWAL_WINDOW_DAYS) {
      flags.push({
        type: 'renews-soon',
        label: 'Renews soon',
        detail: `The ${c.cadence} charge of about ${usd(c.lastAmount)} should come around ${fmt(nextCharge)}; decide before then.`,
      })
    }

    if (daysBetween(c.firstSeen, asOf) <= NEW_DAYS) {
      flags.push({
        type: 'new',
        label: 'New',
        detail: `It started on ${fmt(c.firstSeen)}, so it's worth checking you still want it.`,
      })
    }

    if (row?.action === 'review' && !c.zombie) {
      flags.push({
        type: 'review',
        label: 'On review list',
        detail: 'You put this on the review list in the subscription audit.',
      })
    }

    flags.sort((a, b) => FLAG_ORDER.indexOf(a.type) - FLAG_ORDER.indexOf(b.type))
    return {
      charge: c,
      flags,
      nextCharge,
      cancelHint: c.billedVia ? CANCEL_HINT[c.billedVia] : null,
      auditNote: row?.notes?.trim() || null,
    }
  })

  const rank = (i: CheckItem) => (i.flags.length ? FLAG_ORDER.indexOf(i.flags[0].type) : FLAG_ORDER.length)
  const flagged = items
    .filter(i => i.flags.length > 0)
    .sort((a, b) => rank(a) - rank(b) || b.charge.monthlyCost - a.charge.monthlyCost)
  const clean = items.filter(i => i.flags.length === 0).sort((a, b) => b.charge.monthlyCost - a.charge.monthlyCost)

  return {
    hasData: true,
    asOf,
    flagged,
    clean,
    flaggedMonthly: Math.round(flagged.reduce((s, i) => s + i.charge.monthlyCost, 0) * 100) / 100,
    blindSpots: opts.blindSpots ?? [],
  }
}

/**
 * Cards that are paid off from a synced account but don't sync their own
 * charges. Subscriptions billed to them can't be detected.
 * Currently: Apple Card, where App Store subscriptions usually land.
 */
export function findBlindSpots(rows: TxnRow[]): string[] {
  const spots: string[] = []
  const paysAppleCard = rows.some(r => /APPLE ?CARD/i.test(r.merchant ?? ''))
  const syncsAppleCard = rows.some(r => /apple card/i.test(r.account_name ?? ''))
  if (paysAppleCard && !syncsAppleCard) {
    spots.push(
      "No Apple Card statement is imported yet, so anything billed to that card, such as App Store subscriptions, doesn't show here. Import one on the Import page.",
    )
  }
  return spots
}
