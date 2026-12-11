'use client'

import { useState } from 'react'
import type { CheckFlag, CheckItem, SubscriptionCheck } from '@/lib/financial-data'

// Subscription checker: which active subscriptions are worth a second look,
// and why. Reads only; the logic lives in lib/finance/subscriptionChecker.ts.

const FLAG_COLOR: Record<CheckFlag['type'], string> = {
  'decided-cancel': '#ef4444',
  overlap: '#f59e0b',
  'price-up': '#f59e0b',
  'renews-soon': '#f59e0b',
  new: 'var(--accent-violet)',
  review: 'var(--text-secondary)',
}

function fmt(d: string): string {
  return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function Chip({ flag }: { flag: CheckFlag }) {
  const color = FLAG_COLOR[flag.type]
  return (
    <span
      className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ color, border: `1px solid ${color}`, background: 'var(--glass-bg)' }}
    >
      {flag.label}
    </span>
  )
}

function Row({ item, dense }: { item: CheckItem; dense?: boolean }) {
  const c = item.charge
  return (
    <li className="py-3" style={{ borderTop: '1px solid var(--glass-line)' }}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>{c.name}</span>
        <span className="font-mono text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          ${c.monthlyCost.toFixed(2)}/mo
          {c.cadence !== 'monthly' && ` (${c.cadence}, $${c.lastAmount.toFixed(2)})`}
        </span>
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>next ~{fmt(item.nextCharge)}</span>
        <span className="flex flex-wrap gap-1.5">
          {item.flags.map(f => <Chip key={f.type} flag={f} />)}
        </span>
      </div>
      {!dense && (
        <div className="mt-1.5 space-y-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          {item.flags.map(f => <p key={f.type}>{f.detail}</p>)}
          {item.auditNote && (
            <p style={{ color: 'var(--text-muted)' }}>Audit note: {item.auditNote}</p>
          )}
          {item.cancelHint && (
            <p style={{ color: 'var(--text-muted)' }}>{item.cancelHint}</p>
          )}
        </div>
      )}
    </li>
  )
}

export default function SubscriptionChecker({ check }: { check: SubscriptionCheck }) {
  const [showClean, setShowClean] = useState(false)
  if (!check.hasData) return null

  return (
    <div className="glass-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-cyan)' }}>
          Subscription checker
        </h3>
        <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          as of {fmt(check.asOf)} · shows and flags only, cancels nothing
        </span>
      </div>

      {check.flagged.length > 0 ? (
        <p className="mt-2 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>
            {check.flagged.length} worth a look
          </strong>{' '}
          — together ${check.flaggedMonthly.toFixed(2)}/mo (${(check.flaggedMonthly * 12).toFixed(0)}/yr).
        </p>
      ) : (
        <p className="mt-2 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          Nothing flagged: no overlaps, price increases, new sign-ups or charges after a cancel decision.
        </p>
      )}

      {check.flagged.length > 0 && (
        <ul className="mt-2">
          {check.flagged.map(i => <Row key={i.charge.key} item={i} />)}
        </ul>
      )}

      {check.clean.length > 0 && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowClean(v => !v)}
            className="text-[12px] font-semibold"
            style={{ color: 'var(--accent-cyan)' }}
          >
            {showClean ? 'Hide' : 'Show'} {check.clean.length} with no flags
          </button>
          {showClean && (
            <ul className="mt-1">
              {check.clean.map(i => <Row key={i.charge.key} item={i} dense />)}
            </ul>
          )}
        </div>
      )}

      {check.blindSpots.length > 0 && (
        <div className="mt-4 text-[12px] space-y-1" style={{ color: 'var(--text-muted)' }}>
          {check.blindSpots.map(s => <p key={s}>Not covered: {s}</p>)}
        </div>
      )}
    </div>
  )
}
