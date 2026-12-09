import Link from 'next/link'
import { CalendarRange } from 'lucide-react'
import { kpiDelta, weekLabel, type WeekKpis } from '@/lib/weeklyKpis'
import type { Freshness } from '@/lib/freshness'
import { FreshnessDot } from './FreshnessDot'

// Weekly KPIs from the /today rows (check-ins, habits, sleep, energy,
// actions done, spend). Dashboard: this week vs last. /today: a table of
// the last weeks. Math lives in src/lib/weeklyKpis.ts.

const fmt$ = (n: number) => '$' + Math.round(n).toLocaleString('en-US')
const dash = '—'

function deltaText(diff: number | null, unit: string): string | null {
  if (diff == null || diff === 0) return null
  return `${diff > 0 ? '+' : '−'}${Math.abs(diff)}${unit}`
}

interface Tile {
  label: string
  value: string
  last: string
  /** Signed change vs last week, shown only for rates and averages. */
  delta?: { text: string; good: boolean | null } | null
}

function tiles(thisWk: WeekKpis, lastWk: WeekKpis | undefined): Tile[] {
  const lw = lastWk
  const rate = kpiDelta(thisWk.habitRate, lw?.habitRate ?? null)
  const sleep = kpiDelta(thisWk.avgSleep, lw?.avgSleep ?? null)
  const energy = kpiDelta(thisWk.avgEnergy, lw?.avgEnergy ?? null)
  const t = (d: ReturnType<typeof kpiDelta>, unit: string) => {
    const text = deltaText(d.diff, unit)
    return text ? { text, good: d.good } : null
  }
  return [
    { label: 'Check-ins', value: `${thisWk.checkins}/${thisWk.daysElapsed}`, last: lw ? `${lw.checkins}/7` : dash },
    { label: 'Habits hit', value: thisWk.habitRate != null ? `${thisWk.habitRate}%` : dash, last: lw?.habitRate != null ? `${lw.habitRate}%` : dash, delta: t(rate, ' pts') },
    { label: 'Avg sleep', value: thisWk.avgSleep != null ? `${thisWk.avgSleep}h` : dash, last: lw?.avgSleep != null ? `${lw.avgSleep}h` : dash, delta: t(sleep, 'h') },
    { label: 'Avg energy', value: thisWk.avgEnergy != null ? `${thisWk.avgEnergy}` : dash, last: lw?.avgEnergy != null ? `${lw.avgEnergy}` : dash, delta: t(energy, '') },
    { label: 'Actions done', value: String(thisWk.actionsDone), last: lw ? String(lw.actionsDone) : dash },
    { label: 'Spend', value: thisWk.spend != null ? fmt$(thisWk.spend) : dash, last: lw?.spend != null ? fmt$(lw.spend) : dash },
  ]
}

const GOOD = '#22c55e'
const BAD = '#f87171'

/** Dashboard card: this week so far vs last week. */
export function WeeklyKpiCard({ weeks, freshness }: { weeks: WeekKpis[]; freshness?: Freshness }) {
  const thisWk = weeks.at(-1)
  if (!thisWk) return null
  const lastWk = weeks.at(-2)
  const noCheckins = weeks.every(w => w.checkins === 0)
  return (
    <section className="glass-card p-5">
      <div className="flex justify-between items-baseline mb-3 gap-2">
        <h3 className="text-[13px] font-bold text-[var(--text-primary)] flex items-center gap-2">
          <CalendarRange size={14} strokeWidth={2} className="text-[var(--accent-cyan)]" /> This week
          {freshness && <FreshnessDot f={freshness} />}
        </h3>
        <Link href="/today#weekly" className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">
          {weekLabel(thisWk)} · {thisWk.daysElapsed} of 7 days →
        </Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {tiles(thisWk, lastWk).map(tile => (
          <div key={tile.label}>
            <div className="font-mono text-[18px] font-bold text-[var(--text-primary)]">{tile.value}</div>
            <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">{tile.label}</div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              last wk {tile.last}
              {tile.delta && (
                <span className="font-mono ml-1" style={{ color: tile.delta.good == null ? undefined : tile.delta.good ? GOOD : BAD }}>
                  {tile.delta.text}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      {noCheckins && (
        <p className="text-[12px] text-[var(--text-muted)] mt-3">
          No evening check-ins logged in {weeks.length} weeks, so habits, sleep and energy are empty.{' '}
          <Link href="/health/checkin" className="text-[var(--accent-cyan)] hover:underline">Log tonight&apos;s</Link>
        </p>
      )}
    </section>
  )
}

function rateColor(r: number | null): string | undefined {
  if (r == null) return undefined
  return r >= 70 ? GOOD : r >= 40 ? '#f59e0b' : BAD
}

/** /today: one row per week, newest first, with the per-habit hit counts. */
export function WeeklyKpiTable({ weeks }: { weeks: WeekKpis[] }) {
  const rows = [...weeks].reverse()
  const habitLabels = weeks[0]?.habits.map(h => h.label) ?? []
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12.5px] border-collapse">
        <caption className="sr-only">Weekly KPIs from the daily check-ins, actions and spend</caption>
        <thead>
          <tr className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] text-left">
            <th scope="col" className="py-2 pr-3 font-semibold">Week</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Check-ins</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Habits</th>
            {habitLabels.map(l => <th key={l} scope="col" className="py-2 px-2 font-semibold text-right whitespace-nowrap">{l}</th>)}
            <th scope="col" className="py-2 px-2 font-semibold text-right">Sleep</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Energy</th>
            <th scope="col" className="py-2 px-2 font-semibold text-right">Done</th>
            <th scope="col" className="py-2 pl-2 font-semibold text-right">Spend</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {rows.map(w => (
            <tr key={w.start} style={{ borderTop: '1px solid var(--glass-line)' }}>
              <th scope="row" className="py-2 pr-3 text-left font-sans font-normal text-[var(--text-primary)] whitespace-nowrap">
                {weekLabel(w)}{w.current && <span className="text-[var(--text-muted)]"> · so far</span>}
              </th>
              <td className="py-2 px-2 text-right">{w.checkins}/{w.daysElapsed}</td>
              <td className="py-2 px-2 text-right" style={{ color: rateColor(w.habitRate) }}>{w.habitRate != null ? `${w.habitRate}%` : dash}</td>
              {w.habits.map(h => (
                <td key={h.key} className="py-2 px-2 text-right text-[var(--text-secondary)]">{h.logged ? `${h.hits}/${h.logged}` : dash}</td>
              ))}
              <td className="py-2 px-2 text-right">{w.avgSleep != null ? `${w.avgSleep}h` : dash}</td>
              <td className="py-2 px-2 text-right">{w.avgEnergy ?? dash}</td>
              <td className="py-2 px-2 text-right">{w.actionsDone}</td>
              <td className="py-2 pl-2 text-right">{w.spend != null ? fmt$(w.spend) : dash}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
