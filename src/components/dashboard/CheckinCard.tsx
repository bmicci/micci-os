'use client'

// Check-in on the dashboard: an energy slider ("how much is in you today?")
// and one-tap habits with streaks. Each change saves today's row through
// /api/health/checkin (the same health_checkins row as /health/checkin), so
// the weekly KPIs fill in. Streak math is habitStreaks() in
// src/lib/dashboard/life.ts.

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Flame, Zap } from 'lucide-react'
import { energyWords, type HabitState } from '@/lib/dashboard/life'

type Save = Record<string, boolean | number>

export default function CheckinCard({ today, habits, energy, freshness }: {
  today: string
  habits: HabitState[]
  energy: number | null
  freshness?: React.ReactNode
}) {
  const router = useRouter()
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(habits.map(h => [h.key, h.doneToday])))
  const [level, setLevel] = useState<number | null>(energy)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const pending = useRef<Save>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => { setOn(Object.fromEntries(habits.map(h => [h.key, h.doneToday]))) }, [habits])
  useEffect(() => { setLevel(energy) }, [energy])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // Batch quick taps and slider drags into one write.
  function queue(fields: Save, delay = 500) {
    pending.current = { ...pending.current, ...fields }
    setStatus('saving')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, delay)
  }

  async function flush() {
    const body = { checkin_date: today, ...pending.current }
    pending.current = {}
    try {
      const res = await fetch('/api/health/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error()
      setStatus('saved')
      router.refresh()
    } catch {
      setStatus('error')
    }
  }

  const doneCount = habits.filter(h => on[h.key]).length
  // Streak shown counts today once it's ticked here, before the refresh lands.
  const streakFor = (h: HabitState) => {
    if (on[h.key] && !h.doneToday) return h.streak + 1
    if (!on[h.key] && h.doneToday) return Math.max(0, h.streak - 1)
    return h.streak
  }

  return (
    <div className="glass-card p-6 flex flex-col h-full">
      <div className="flex justify-between items-baseline mb-3">
        <h3 className="text-[13px] font-medium text-[var(--text-secondary)] flex items-center gap-2">
          <Zap size={15} strokeWidth={2} /> Check-in {freshness}
        </h3>
        <span className="text-[12px] text-[var(--text-secondary)]">
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? <span style={{ color: 'var(--dash-status, #fbbf24)' }}>Not saved</span> : `${doneCount} of ${habits.length}`}
        </span>
      </div>

      {/* Energy */}
      <div className="rounded-xl px-4 py-3 mb-3" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] text-[var(--text-secondary)]">How much is in you today?</span>
          <span className="font-mono text-[22px] font-bold text-[var(--text-primary)]">{level ?? '–'}<span className="text-[12px] text-[var(--text-muted)]">/10</span></span>
        </div>
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={level ?? 5}
          onChange={e => { const v = Number(e.target.value); setLevel(v); queue({ energy_level: v }, 700) }}
          aria-label="Energy level, 1 to 10"
          className="energy-slider w-full mt-2"
          style={{ '--fill': `${(((level ?? 5) - 1) / 9) * 100}%`, opacity: level == null ? 0.55 : 1 } as React.CSSProperties}
        />
        <p className="text-[12px] text-[var(--text-muted)] mt-1">{energyWords(level)}</p>
      </div>

      {/* Habits */}
      <ul className="flex-1 grid grid-cols-1 gap-0.5">
        {habits.map(h => {
          const isOn = !!on[h.key]
          const streak = streakFor(h)
          return (
            <li key={h.key}>
              <button
                type="button"
                aria-pressed={isOn}
                onClick={() => { setOn(o => ({ ...o, [h.key]: !isOn })); queue({ [h.key]: !isOn }) }}
                className="w-full flex items-center gap-3 py-1.5 text-left rounded-lg hover:bg-white/[0.03] transition-colors"
              >
                <span className="w-[22px] h-[22px] rounded-full shrink-0 flex items-center justify-center transition-all active:scale-90"
                  style={{ border: isOn ? 'none' : '1.5px solid rgba(255,255,255,0.45)', background: isOn ? 'var(--text-primary)' : 'transparent' }}>
                  {isOn && <Check size={13} strokeWidth={3} color="#070b1a" />}
                </span>
                <span className={`flex-1 text-[14px] ${isOn ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>{h.label}</span>
                <span className="text-[12px] shrink-0 flex items-center gap-1" style={{ color: streak >= 3 ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                  {streak >= 3 && <Flame size={12} />}{streak} {streak === 1 ? 'day' : 'days'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>

      <div className="flex justify-end mt-3 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        <Link href="/health/checkin" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">Sleep, weight and notes →</Link>
      </div>
    </div>
  )
}
