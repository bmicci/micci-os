'use client'

// "Type your day in one sentence." Parses as you type into chips (title,
// day, time, amount, priority) and saves an action_items row through
// /api/finance/actions. The toast after a save offers Undo, which deletes
// the row it just made. Parsing lives in src/lib/dashboard/quickAdd.ts.

import { useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CornerDownLeft, Loader2 } from 'lucide-react'
import { dateChip, parseQuickAdd, quickAddPayload } from '@/lib/dashboard/quickAdd'

const CATEGORY_LABEL: Record<string, string> = {
  finance: 'Money', heloc: 'HELOC', tax: 'Tax', legal: 'Legal', health: 'Health', personal: 'Life', career: 'Work', job_search: 'Network',
}

function Chip({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'title' | 'red' | 'money' }) {
  const styles: Record<string, React.CSSProperties> = {
    title: { background: 'rgba(255,255,255,0.12)', border: '1px solid var(--glass-highlight)', color: 'var(--text-primary)', fontWeight: 600 },
    plain: { background: 'rgba(255,255,255,0.05)', border: '1px solid var(--glass-line)', color: 'var(--text-secondary)' },
    red: { background: 'rgba(251,191,36,0.10)', border: '1px solid rgba(251,191,36,0.45)', color: 'var(--dash-status, #fbbf24)' },
    money: { background: 'rgba(255,255,255,0.05)', border: '1px solid var(--glass-line)', color: 'var(--text-primary)' },
  }
  return <span className="text-[12px] px-2.5 py-1 rounded-full whitespace-nowrap" style={styles[tone]}>{children}</span>
}

export default function QuickAdd({ today }: { today: string }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ id: string; title: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text, today) : null), [text, today])

  async function add() {
    if (!parsed?.title || saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/finance/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quickAddPayload(parsed)),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.item?.id) throw new Error(data?.error ?? 'Could not save')
      setText('')
      setToast({ id: data.item.id, title: parsed.title })
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setToast(null), 8000)
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setSaving(false)
      inputRef.current?.focus()
    }
  }

  async function undo() {
    if (!toast) return
    const { id } = toast
    setToast(null)
    const res = await fetch('/api/finance/actions', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    if (!res.ok) setError('Could not undo. Remove it on Tasks.')
    router.refresh()
  }

  return (
    <div className="w-full max-w-[640px]">
      <form
        onSubmit={e => { e.preventDefault(); add() }}
        className="flex items-center gap-2 rounded-full pl-5 pr-1.5 py-1.5 transition-colors focus-within:border-[var(--glass-highlight)]"
        style={{ background: 'rgba(255,255,255,0.09)', border: '1px solid rgba(255,255,255,0.18)', backdropFilter: 'blur(28px) saturate(140%)', WebkitBackdropFilter: 'blur(28px) saturate(140%)' }}
      >
        <input
          ref={inputRef}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Type your day in one sentence: pay Amex $200 Friday 3pm"
          aria-label="Quick add a task"
          className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] py-1.5"
          maxLength={200}
        />
        <button
          type="submit"
          disabled={!parsed?.title || saving}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-opacity disabled:opacity-40"
          style={{ background: 'var(--accent-cyan)', color: 'var(--accent-ink)' }}
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <CornerDownLeft size={14} strokeWidth={2.5} />} Add
        </button>
      </form>

      <div className="min-h-[34px] mt-2.5 flex flex-wrap items-center gap-2 px-1" aria-live="polite">
        {parsed?.title ? (
          <>
            <Chip tone="title">{parsed.title}</Chip>
            {parsed.dueDate && <Chip>{dateChip(parsed.dueDate, today)}</Chip>}
            {parsed.time && <Chip>{parsed.time}</Chip>}
            {parsed.amount != null && <Chip tone="money">${parsed.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}</Chip>}
            {parsed.priority === 'red' && <Chip tone="red">Urgent</Chip>}
            <Chip>{CATEGORY_LABEL[parsed.category] ?? parsed.category}</Chip>
          </>
        ) : toast ? (
          <span className="text-[12.5px] text-[var(--text-secondary)]">
            Added “{toast.title}”.{' '}
            <button type="button" onClick={undo} className="underline underline-offset-2 text-[var(--text-primary)] hover:text-[var(--accent-cyan)]">Undo</button>
          </span>
        ) : error ? (
          <span className="text-[12.5px]" style={{ color: 'var(--dash-status, #fbbf24)' }}>{error}</span>
        ) : (
          <span className="text-[12px] text-[var(--text-muted)]">Words like tomorrow, Fri, Jan 9, 3pm, $200 and ! become chips.</span>
        )}
      </div>
    </div>
  )
}
