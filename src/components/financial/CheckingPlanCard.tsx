'use client'

import { useMemo, useState } from 'react'
import type { CheckingPlanWindow } from '@/lib/finance/txnAggregate'
import { planMonths, planWhatIf, type PlanScenario } from '@/lib/finance/checkingPlan'
import { fmt } from '@/lib/financial-data'

// Date-only strings parse in local time (new Date('YYYY-MM-DD') is UTC midnight).
const local = (d: string) => new Date(d + 'T00:00:00')
const day = (d: string) => local(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const monthName = (m: string) => local(m + '-01').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
const money = (n: number) => (n < 0 ? '−' : '') + fmt(Math.abs(n))
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n))
const cashColor = (n: number) => (n < 0 ? '#ef4444' : n < 500 ? '#f59e0b' : 'var(--text-primary)')

const inputStyle = { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', color: 'var(--text-primary)', colorScheme: 'dark' } as const

interface Edit { on: boolean; date: string; amount: string }

/**
 * The checking plan month by month, with the what-ifs it leaves out (car,
 * trade-in, Citi extra, Christmas money, the late-refund path, the real
 * paycheck) as switches. The headline numbers never include a what-if.
 */
export default function CheckingPlanCard({ plan }: { plan: CheckingPlanWindow }) {
  const scenarios: PlanScenario[] = useMemo(() => plan.scenarios ?? [], [plan.scenarios])
  const first = plan.daily[0]?.date ?? plan.through
  const [edits, setEdits] = useState<Record<string, Edit>>(() =>
    Object.fromEntries(scenarios.map(s => [s.id, { on: false, date: s.changes[0].date, amount: String(s.changes[0].amount || '') }])),
  )
  const [showDays, setShowDays] = useState(false)

  const changes = useMemo(() => scenarios.flatMap(s => {
    const e = edits[s.id]
    if (!e?.on) return []
    if (!s.editable) return s.changes
    const amt = Number(e.amount)
    return Number.isFinite(amt) && amt !== 0 && e.date ? [{ date: e.date, amount: amt, label: s.changes[0].label }] : []
  }), [scenarios, edits])

  const base = useMemo(() => planMonths(plan.startCash, plan.daily), [plan])
  const whatIf = useMemo(() => (changes.length ? planWhatIf(plan.daily, changes) : null), [plan.daily, changes])
  const months = useMemo(() => (whatIf ? planMonths(plan.startCash, whatIf.daily) : base), [whatIf, base, plan.startCash])
  const daily = whatIf?.daily ?? plan.daily

  const set = (id: string, patch: Partial<Edit>) => setEdits(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  return (
    <div className="glass-card p-5">
      <h3 className="text-[13px] font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
        Checking plan through {day(plan.through)}
      </h3>
      <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
        Following the {plan.source} bill by bill
        {plan.netPerCheck ? `, paychecks at ${fmt(plan.netPerCheck)}` : ''}.
        Starts at {fmt(plan.startCash)} today and ends at {fmt(plan.endCash)}.
      </p>

      {/* ── Month by month ── */}
      <div className="overflow-x-auto -mx-1">
        <table className="w-full text-[12px] min-w-[460px]" style={{ color: 'var(--text-primary)' }}>
          <thead>
            <tr className="text-left text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <th className="font-medium px-1 pb-2">Month</th>
              <th className="font-medium px-1 pb-2 text-right">Starts</th>
              <th className="font-medium px-1 pb-2 text-right">In</th>
              <th className="font-medium px-1 pb-2 text-right">Out</th>
              <th className="font-medium px-1 pb-2 text-right">Ends</th>
              <th className="font-medium px-1 pb-2 text-right">Lowest day</th>
            </tr>
          </thead>
          <tbody>
            {months.map(m => (
              <tr key={m.month} style={{ borderTop: '1px solid var(--glass-line)' }}>
                <td className="px-1 py-2 font-medium">{monthName(m.month)}{m.month === first.slice(0, 7) ? ' (from today)' : ''}</td>
                <td className="px-1 py-2 text-right tabular-nums">{money(m.start)}</td>
                <td className="px-1 py-2 text-right tabular-nums" style={{ color: '#10b981' }}>{signed(m.moneyIn)}</td>
                <td className="px-1 py-2 text-right tabular-nums">{signed(m.moneyOut)}</td>
                <td className="px-1 py-2 text-right tabular-nums">{money(m.end)}</td>
                <td className="px-1 py-2 text-right tabular-nums font-semibold" style={{ color: cashColor(m.low.cash) }}>
                  {money(m.low.cash)} <span className="font-normal text-[11px]" style={{ color: 'var(--text-muted)' }}>{day(m.low.date)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── What-ifs (never counted in the headline) ── */}
      {scenarios.length > 0 && (
        <div className="mt-4 pt-4" style={{ borderTop: '1px solid var(--glass-line)' }}>
          <div className="text-[12px] font-bold mb-1" style={{ color: 'var(--text-primary)' }}>What if…</div>
          <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
            Things the plan leaves out. Tick one to see the months above with it; nothing here is saved.
          </p>
          <div className="flex flex-col gap-2">
            {scenarios.map(s => {
              const e = edits[s.id]
              return (
                <div key={s.id} className="rounded-lg p-3" style={{ border: '1px solid var(--glass-line)', background: e?.on ? 'var(--glass-bg-strong)' : undefined }}>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" className="mt-0.5" checked={!!e?.on} onChange={ev => set(s.id, { on: ev.target.checked })} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>{s.label}</span>
                      {s.note && <span className="block text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{s.note}</span>}
                      {!s.editable && (
                        <span className="block text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                          {s.changes.map(c => `${day(c.date)} ${signed(c.amount)}`).join(' · ')}
                        </span>
                      )}
                    </span>
                  </label>
                  {s.editable && e && (
                    <div className="flex flex-col sm:flex-row gap-2 mt-2 sm:pl-6">
                      <input
                        type="date" aria-label={`${s.label} date`}
                        className="text-[12px] px-2 py-1.5 rounded-md outline-none" style={inputStyle} min={first} max={plan.through}
                        value={e.date} onChange={ev => set(s.id, { date: ev.target.value })}
                      />
                      <input
                        type="number" inputMode="decimal" step="0.01" aria-label={`${s.label} amount`}
                        placeholder="+ in, − out"
                        className="text-[12px] px-2 py-1.5 rounded-md outline-none sm:w-36" style={inputStyle} value={e.amount}
                        onChange={ev => set(s.id, { amount: ev.target.value })}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {whatIf && (
            <div className="mt-3 text-[12px]" style={{ color: 'var(--text-primary)' }}>
              With {changes.length === 1 ? 'that change' : 'those changes'}, the lowest day is{' '}
              <b style={{ color: cashColor(whatIf.lowest?.cash ?? 0) }}>{money(whatIf.lowest?.cash ?? 0)}</b>
              {whatIf.lowest ? ` on ${day(whatIf.lowest.date)}` : ''}, and the plan ends at {money(whatIf.endCash)}.
              {whatIf.belowZero && (
                <div className="mt-1 font-semibold" style={{ color: '#ef4444' }}>
                  Checking goes below $0 on {day(whatIf.belowZero.first)} ({whatIf.belowZero.days} day{whatIf.belowZero.days === 1 ? '' : 's'}, down to {money(whatIf.belowZero.deepest.cash)} on {day(whatIf.belowZero.deepest.date)}).
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Day by day ── */}
      <button
        type="button" className="mt-4 text-[11px] font-medium underline-offset-2 hover:underline"
        style={{ color: 'var(--text-secondary)' }} onClick={() => setShowDays(v => !v)}
      >
        {showDays ? 'Hide day by day' : 'Show day by day'}
      </button>
      {showDays && (
        <ul className="mt-2 flex flex-col text-[12px]">
          {daily.filter(d => d.lines?.length).map(d => (
            <li key={d.date} className="py-2" style={{ borderTop: '1px solid var(--glass-line)' }}>
              <div className="flex justify-between gap-2">
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{day(d.date)}</span>
                <span className="tabular-nums font-semibold" style={{ color: cashColor(d.cash) }}>{money(d.cash)}</span>
              </div>
              {d.lines!.map((l, i) => (
                <div key={i} className="flex justify-between gap-2 text-[11px]" style={{ color: l.kind === 'whatif' ? '#a78bfa' : 'var(--text-muted)' }}>
                  <span className="min-w-0 truncate">{l.label}</span>
                  <span className="tabular-nums shrink-0">{signed(l.amount)}</span>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
