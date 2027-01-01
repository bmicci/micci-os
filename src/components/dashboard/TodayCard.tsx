'use client'

// Today card: what's due today (overdue first, timed items by time) with a
// tap-to-complete circle on each. A tick writes status=done through
// /api/finance/actions; tapping again reopens it. The "Now" line marks the
// time of day. Rows come from todayList() in src/lib/dashboard/life.ts.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, ClipboardList, Pill } from 'lucide-react'
import type { TodayRow } from '@/lib/dashboard/life'

interface Protocol { name: string; dosage: string | null; time: string | null }

function chicagoNow(): { label: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 0) % 24
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? 0)
  const label = new Date().toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })
  return { label, minutes: h * 60 + m }
}

function dueText(r: TodayRow): string {
  if (r.time && r.daysAway === 0) return r.time
  if (r.daysAway == null) return 'open'
  if (r.daysAway < 0) return `${-r.daysAway}d overdue`
  if (r.daysAway === 0) return 'today'
  if (r.daysAway === 1) return 'tomorrow'
  return `in ${r.daysAway}d`
}

export default function TodayCard({ rows, protocols, nowLabel, nowMinutes, freshness, footer }: {
  rows: TodayRow[]
  protocols: Protocol[]
  nowLabel: string
  nowMinutes: number
  freshness?: React.ReactNode
  footer?: React.ReactNode
}) {
  const router = useRouter()
  const [done, setDone] = useState<Record<string, boolean>>(() => Object.fromEntries(rows.map(r => [r.id, r.done])))
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState({ label: nowLabel, minutes: nowMinutes })

  // Server data wins after a refresh (a quick add, a tick elsewhere).
  useEffect(() => { setDone(Object.fromEntries(rows.map(r => [r.id, r.done]))) }, [rows])
  useEffect(() => {
    const id = setInterval(() => setNow(chicagoNow()), 60_000)
    return () => clearInterval(id)
  }, [])

  async function toggle(r: TodayRow) {
    if (busy) return
    const next = !done[r.id]
    setDone(d => ({ ...d, [r.id]: next }))
    setBusy(r.id)
    setError(null)
    try {
      const res = await fetch('/api/finance/actions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: r.id, status: next ? 'done' : 'active' }),
      })
      if (!res.ok) throw new Error()
      router.refresh()
    } catch {
      setDone(d => ({ ...d, [r.id]: !next }))
      setError('Could not save that. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const doneCount = rows.filter(r => done[r.id]).length
  // Day runs 6 AM to midnight for the Now line.
  const dayPct = Math.min(100, Math.max(0, ((now.minutes - 360) / (1440 - 360)) * 100))

  return (
    <div className="glass-card p-6 flex flex-col h-full">
      <div className="flex justify-between items-baseline mb-3">
        <h3 className="text-[13px] font-medium text-[var(--text-secondary)] flex items-center gap-2">
          <ClipboardList size={15} strokeWidth={2} /> Today {freshness}
        </h3>
        <span className="text-[12px] text-[var(--text-secondary)]">{doneCount} of {rows.length} done</span>
      </div>

      <div className="flex items-center gap-3 mb-2" aria-label={`Now ${now.label}`}>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Now</span>
        <div className="flex-1 h-px relative" style={{ background: 'var(--glass-line)' }}>
          <div className="absolute inset-y-0 left-0" style={{ width: `${dayPct}%`, background: 'linear-gradient(90deg, rgba(255,255,255,0.1), rgba(255,255,255,0.7))', height: 1 }} />
          <div className="absolute -top-[3px] w-[7px] h-[7px] rounded-full" style={{ left: `calc(${dayPct}% - 3px)`, background: 'var(--text-primary)', boxShadow: '0 0 8px rgba(255,255,255,0.7)' }} />
        </div>
        <span className="font-mono text-[12px] text-[var(--text-secondary)]">{now.label}</span>
      </div>

      <ul className="flex-1">
        {rows.map(r => {
          const isDone = !!done[r.id]
          const late = !isDone && r.daysAway != null && r.daysAway < 0
          const past = !isDone && r.daysAway === 0 && r.minutes != null && r.minutes < now.minutes
          return (
            <li key={r.id} className="flex items-center gap-3 py-2" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <button
                type="button"
                onClick={() => toggle(r)}
                aria-pressed={isDone}
                aria-label={isDone ? `Reopen ${r.title}` : `Mark ${r.title} done`}
                className="w-[22px] h-[22px] rounded-full shrink-0 flex items-center justify-center transition-all active:scale-90"
                style={{
                  border: isDone ? 'none' : `1.5px solid ${r.priority === 'red' || late ? 'var(--dash-status, #fbbf24)' : 'rgba(255,255,255,0.45)'}`,
                  background: isDone ? 'var(--text-primary)' : 'transparent',
                }}
              >
                {isDone && <Check size={13} strokeWidth={3} color="#070b1a" />}
              </button>
              <span className={`flex-1 min-w-0 truncate text-[14px] ${isDone ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                {r.title}
              </span>
              {r.amount != null && !isDone && (
                <span className="font-mono text-[11.5px] text-[var(--text-secondary)] shrink-0">${Math.round(r.amount).toLocaleString('en-US')}</span>
              )}
              <span className="font-mono text-[11.5px] shrink-0 w-[78px] text-right"
                style={{ color: late || past ? 'var(--dash-status, #fbbf24)' : 'var(--text-muted)' }}>
                {isDone ? 'done' : dueText(r)}
              </span>
            </li>
          )
        })}
        {protocols.map((p, i) => (
          <li key={`p-${i}`}>
            <Link href="/health" className="flex items-center gap-3 py-2 hover:bg-white/[0.02] transition-colors" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <span className="w-[22px] h-[22px] shrink-0 flex items-center justify-center"><Pill size={14} className="text-[var(--text-muted)]" /></span>
              <span className="flex-1 min-w-0 truncate text-[14px] text-[var(--text-secondary)]">{p.name}{p.dosage ? ` · ${p.dosage}` : ''}</span>
              <span className="font-mono text-[11.5px] text-[var(--text-muted)] shrink-0 w-[78px] text-right">{p.time ?? 'today'}</span>
            </Link>
          </li>
        ))}
        {rows.length + protocols.length === 0 && (
          <li className="py-6 text-center text-[13px] text-[var(--text-muted)]">Nothing due today. Add something above.</li>
        )}
      </ul>

      {error && <p className="text-[12px] mt-2" style={{ color: 'var(--dash-status, #fbbf24)' }}>{error}</p>}
      <div className="flex items-center justify-between mt-3 pt-3 gap-3 flex-wrap" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        {footer}
        <Link href="/tasks" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)] ml-auto">All tasks →</Link>
      </div>
    </div>
  )
}
