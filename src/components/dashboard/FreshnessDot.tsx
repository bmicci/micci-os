import Link from 'next/link'
import { FRESHNESS_COLOR, type Freshness, type FreshnessMap } from '@/lib/freshness'

// How current a card's data source is: green fresh, amber aging, red stale,
// grey no data. Hover (or a screen reader) gives the source and its age.

export function FreshnessDot({ f, className = '', decorative = false }: { f: Freshness; className?: string; decorative?: boolean }) {
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': f.title, title: f.title }
  return (
    <span className={`inline-flex items-center shrink-0 ${className}`} {...a11y}>
      <span
        className="w-[7px] h-[7px] rounded-full"
        style={{
          background: FRESHNESS_COLOR[f.level],
          boxShadow: f.level === 'fresh' ? 'none' : `0 0 0 3px ${FRESHNESS_COLOR[f.level]}22`,
        }}
      />
    </span>
  )
}

const ORDER = ['bank', 'apple', 'briefs', 'checkin', 'prices', 'debts', 'tasks'] as const

/** One row of every source: dot, name, age. Each links to where it refreshes. */
export function FreshnessStrip({ map }: { map: FreshnessMap }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
      <span className="uppercase tracking-wider font-semibold">Data</span>
      {ORDER.map(id => {
        const f = map[id]
        return (
          <Link key={id} href={f.href} title={f.title}
            className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors">
            <FreshnessDot f={f} decorative />
            <span>{f.label}</span>
            <span className="sr-only">{f.level}</span>
            <span className="font-mono" style={{ color: f.level === 'stale' ? '#f87171' : undefined }}>{f.ago}</span>
          </Link>
        )
      })}
    </div>
  )
}
