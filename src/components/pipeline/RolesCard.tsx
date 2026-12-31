'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { BaseFit, Opportunity } from '@/lib/opportunity'

const BASE_CHIP: Record<BaseFit, { label: string; color: string }> = {
  ideal: { label: '$275K+ ideal', color: '#22c55e' },
  meets: { label: 'Meets $240K', color: '#5ee6ff' },
  partial: { label: 'Top end meets $240K', color: '#f59e0b' },
  below: { label: 'Below $240K', color: '#ef4444' },
  unknown: { label: 'Base unknown', color: '#94a3b8' },
}

function Chip({ label, color }: { label: string; color: string }) {
  return (
    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ background: `${color}22`, color, border: `1px solid ${color}55` }}>
      {label}
    </span>
  )
}

const FIELDS = [
  { key: 'title', label: 'Title', placeholder: 'Managing Director, AI' },
  { key: 'level', label: 'Level', placeholder: 'Managing Director' },
  { key: 'base_range', label: 'Base salary', placeholder: '$240K–$275K' },
  { key: 'location', label: 'Location', placeholder: 'Plano, TX' },
  { key: 'url', label: 'Link', placeholder: 'https://' },
] as const

function RoleForm({ role, companyNames, onClose }: {
  role: Opportunity | null
  companyNames: string[]
  onClose: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(form: FormData) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/pipeline/roles', {
        method: role ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...Object.fromEntries(form), id: role?.id }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed')
      router.refresh()
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  const input = (name: string, label: string, placeholder: string, value = '', list?: string) => (
    <label key={name} className="block">
      <span className="block text-[10.5px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <input name={name} defaultValue={value} placeholder={placeholder} list={list}
        required={name === 'title' || name === 'company'}
        className="w-full rounded-lg px-3 py-2 text-[13px]"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--glass-line)', color: 'var(--text-primary)' }} />
    </label>
  )

  return (
    // onSubmit rather than a form action: React resets the fields after an
    // action, which would wipe what was typed when the save is rejected.
    <form onSubmit={e => { e.preventDefault(); save(new FormData(e.currentTarget)) }}
      className="my-2 p-3 rounded-lg" style={{ border: '1px solid var(--glass-line)' }}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {!role && (
          <>
            {input('company', 'Company', 'Existing or new', '', 'role-companies')}
            <datalist id="role-companies">{companyNames.map(n => <option key={n} value={n} />)}</datalist>
          </>
        )}
        {FIELDS.map(f => input(f.key, f.label, f.placeholder, role?.[f.key] ?? ''))}
      </div>
      <div className="flex items-center gap-3 mt-3">
        <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg text-[12px] font-bold"
          style={{ background: 'var(--accent-gradient)', color: '#050505', opacity: saving ? 0.6 : 1 }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onClose} className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Cancel</button>
        {error && <span role="alert" className="text-[12px]" style={{ color: '#ef4444' }}>{error}</span>}
      </div>
    </form>
  )
}

export default function RolesCard({ roles, companyNames, emptyText }: {
  roles: Opportunity[]
  companyNames: string[]
  emptyText: string
}) {
  // A role id, 'new' for the add form, or null when nothing is open.
  const [editing, setEditing] = useState<string | null>(null)
  const close = () => setEditing(null)

  return (
    <div className="glass-card p-5">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[13px] font-bold" style={{ color: 'var(--text-primary)' }}>Open roles</h3>
        <button type="button" onClick={() => setEditing('new')} className="text-[12px] font-semibold" style={{ color: 'var(--accent-cyan)' }}>
          + Add role
        </button>
      </div>
      {editing === 'new' && <RoleForm role={null} companyNames={companyNames} onClose={close} />}
      {roles.length === 0 && <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{emptyText}</p>}
      <div className="space-y-1">
        {roles.map(r => editing === r.id ? (
          <RoleForm key={r.id} role={r} companyNames={companyNames} onClose={close} />
        ) : (
          <div key={r.id} className="flex items-center gap-x-3 gap-y-1.5 flex-wrap py-2 px-3 rounded-lg"
            style={{ border: `1px solid ${r.md ? 'rgba(167,139,250,0.5)' : 'rgba(255,255,255,0.06)'}` }}>
            <div className="flex-1 min-w-[180px]">
              <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {r.url
                  ? <a href={r.url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{r.title}</a>
                  : r.title}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {[r.company_name, r.level, r.base_range, r.place ?? 'No location'].filter(Boolean).join(' · ')}
              </div>
            </div>
            {r.md && <Chip label="Managing Director" color="#a78bfa" />}
            <Chip {...BASE_CHIP[r.base]} />
            <button type="button" onClick={() => setEditing(r.id)} aria-label={`Edit ${r.title} at ${r.company_name}`}
              className="text-[11px]" style={{ color: 'var(--accent-cyan)' }}>
              Edit
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
