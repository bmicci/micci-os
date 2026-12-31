'use client'

// Two weeks at a glance: one tile per day with a dot per item (tasks,
// bills, promo cliffs, paydays). Tap a day to see its items underneath.
// Days come from weekStrip() in src/lib/dashboard/life.ts.

import { useState } from 'react'
import Link from 'next/link'
import { CalendarDays } from 'lucide-react'
import type { StripDay, StripKind } from '@/lib/dashboard/life'

const KIND_COLOR: Record<StripKind, string> = {
  action: 'rgba(242,245,255,0.85)',
  bill: '#f59e0b',
  promo: '#a78bfa',
  payday: '#22c55e',
}
const KIND_LABEL: Record<StripKind, string> = { action: 'Task', bill: 'Bill', promo: 'Promo ends', payday: 'Payday' }
const MAX_DOTS = 4

export default function WeekStrip({ days }: { days: StripDay[] }) {
  const firstBusy = days.find(d => d.items.length > 0)?.date ?? days[0]?.date
  const [selected, setSelected] = useState<string | null>(firstBusy ?? null)
  const day = days.find(d => d.date === selected) ?? null

  return (
    <div className="glass-card p-4 md:p-5">
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-[15px] font-bold text-[var(--text-primary)] flex items-center gap-2">
          <CalendarDays size={15} strokeWidth={2} className="text-[var(--accent-cyan)]" /> Next two weeks
        </h3>
        <div className="hidden sm:flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
          {(Object.keys(KIND_LABEL) as StripKind[]).map(k => (
            <span key={k} className="flex items-center gap-1.5"><span className="w-[6px] h-[6px] rounded-full" style={{ background: KIND_COLOR[k] }} />{KIND_LABEL[k]}</span>
          ))}
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 snap-x" role="tablist" aria-label="Days">
        {days.map(d => {
          const active = d.date === selected
          const urgent = d.items.some(i => i.urgent)
          return (
            <button
              key={d.date}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(active ? null : d.date)}
              className="snap-start shrink-0 w-[64px] md:flex-1 md:min-w-[58px] rounded-xl px-2 py-2.5 text-left transition-colors"
              style={{
                background: active ? 'rgba(255,255,255,0.12)' : d.date === days[0].date ? 'rgba(255,255,255,0.06)' : 'transparent',
                border: `1px solid ${active ? 'var(--glass-highlight)' : 'transparent'}`,
              }}
            >
              <div className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">{d.weekday}</div>
              <div className="text-[18px] font-semibold leading-tight" style={{ color: urgent ? '#fca5a5' : 'var(--text-primary)' }}>{d.dayNum}</div>
              <div className="flex items-center gap-[3px] h-[10px] mt-1">
                {d.items.slice(0, MAX_DOTS).map((i, n) => (
                  <span key={n} className="w-[5px] h-[5px] rounded-full" style={{ background: KIND_COLOR[i.kind] }} />
                ))}
                {d.items.length > MAX_DOTS && <span className="text-[9px] text-[var(--text-muted)] ml-[1px]">+{d.items.length - MAX_DOTS}</span>}
              </div>
            </button>
          )
        })}
      </div>

      {day && (
        <div className="mt-3 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          {day.items.length === 0 ? (
            <p className="text-[13px] text-[var(--text-muted)]">Nothing on {day.weekday === 'Today' ? 'today' : `${day.weekday} ${day.dayNum}`}.</p>
          ) : (
            <ul className="space-y-1.5">
              {day.items.map((i, n) => (
                <li key={n} className="flex items-center gap-3 text-[13px]">
                  <span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: KIND_COLOR[i.kind] }} />
                  <span className="flex-1 min-w-0 truncate" style={{ color: i.urgent ? '#fca5a5' : 'var(--text-primary)' }}>{i.label}</span>
                  <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">
                    {i.amount != null ? `$${Math.round(i.amount).toLocaleString('en-US')} · ` : ''}{KIND_LABEL[i.kind]}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/planner" className="inline-block mt-2.5 text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">Open planner →</Link>
        </div>
      )}
    </div>
  )
}
