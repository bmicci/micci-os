import Link from 'next/link'
import { Sparkles } from 'lucide-react'
import type { GoalArea, YearNumbers } from '@/lib/dashboard/life'

// The year so far in four counts, plus goal completion per area. Server
// component; numbers come from yearNumbers() and goalsByArea().

export default function YearCard({ numbers, areas }: { numbers: YearNumbers; areas: GoalArea[] }) {
  const tiles = [
    { value: numbers.tasksDone, label: 'tasks done' },
    { value: numbers.goalsDone, label: numbers.goalsDone === 1 ? 'goal reached' : 'goals reached' },
    { value: numbers.checkinDays, label: 'days checked in' },
    { value: numbers.bestStreak, label: 'best streak' },
  ]
  return (
    <div className="glass-card p-5 flex flex-col">
      <h3 className="text-[15px] font-bold text-[var(--text-primary)] flex items-center gap-2 mb-3">
        <Sparkles size={15} strokeWidth={2} className="text-[var(--accent-cyan)]" /> {numbers.year} in numbers
      </h3>
      <div className="grid grid-cols-2 gap-2">
        {tiles.map(t => (
          <div key={t.label} className="rounded-xl px-3 py-2.5" style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
            <div className="font-mono text-[20px] font-bold text-[var(--text-primary)] leading-tight">{t.value}</div>
            <div className="text-[11.5px] text-[var(--text-muted)]">{t.label}</div>
          </div>
        ))}
      </div>

      {areas.length > 0 && (
        <>
          <div className="flex items-baseline justify-between mt-4 mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Goals by area</span>
            <Link href="/goals" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">Goals →</Link>
          </div>
          <ul className="space-y-2.5">
            {areas.slice(0, 5).map(a => (
              <li key={a.area}>
                <div className="flex items-baseline justify-between text-[13px]">
                  <span className="text-[var(--text-primary)]">{a.area}</span>
                  <span className="font-mono text-[11.5px] text-[var(--text-muted)]">{a.done} of {a.total} · {a.pct}%</span>
                </div>
                <div className="h-[3px] rounded-full mt-1" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.max(a.pct, a.done > 0 ? 2 : 0)}%`, background: 'var(--accent-gradient)' }} />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
