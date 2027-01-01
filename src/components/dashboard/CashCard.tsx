import Link from 'next/link'
import { Wallet } from 'lucide-react'

// The money headline on the dashboard's first screen: one big number
// (liquid cash), a line on how long it lasts, four small stats and at most
// two things that need a look. Replaces the wide runway ribbon. Server
// component; the page passes numbers it already derives.

export interface CashStat {
  label: string
  value: string
  /** Marks the stat with the status accent (needs a look). */
  attention?: boolean
}

export interface CashNote {
  text: string
  href: string
}

export default function CashCard({ liquid, runwayLine, runwayAttention, stats, notes, freshness }: {
  liquid: string
  runwayLine: string
  runwayAttention?: boolean
  stats: CashStat[]
  notes: CashNote[]
  freshness?: React.ReactNode
}) {
  return (
    <div className="glass-card p-6 flex flex-col h-full">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-[13px] font-medium text-[var(--text-secondary)] flex items-center gap-2">
          <Wallet size={15} strokeWidth={2} /> Cash {freshness}
        </h3>
        <Link href="/financial" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">Finances →</Link>
      </div>

      <div className="text-[44px] font-bold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">{liquid}</div>
      <p className="text-[13px] mt-2" style={{ color: runwayAttention ? 'var(--dash-status)' : 'var(--text-secondary)' }}>{runwayLine}</p>

      <div className="grid grid-cols-2 gap-x-4 gap-y-4 mt-6">
        {stats.map(s => (
          <div key={s.label} className="min-w-0">
            <div className="text-[18px] font-semibold tabular-nums truncate" style={{ color: s.attention ? 'var(--dash-status)' : 'var(--text-primary)' }}>{s.value}</div>
            <div className="text-[11.5px] text-[var(--text-muted)] truncate">{s.label}</div>
          </div>
        ))}
      </div>

      {notes.length > 0 && (
        <ul className="mt-auto pt-5 space-y-1.5">
          {notes.slice(0, 2).map(n => (
            <li key={n.text}>
              <Link href={n.href} className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                <span className="w-[6px] h-[6px] rounded-full shrink-0" style={{ background: 'var(--dash-status)' }} />
                <span className="truncate">{n.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
