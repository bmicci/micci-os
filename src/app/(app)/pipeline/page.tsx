import Link from 'next/link'
import { Users, Zap, Building2 } from 'lucide-react'
import { getPipelineData } from '@/lib/pipeline-data'
import { networkCompanies, networkPeople, touchLabel } from '@/lib/network'
import { areasOf, openOpportunities, parseArea } from '@/lib/opportunity'
import RolesCard from '@/components/pipeline/RolesCard'
import { requireOwnerPage } from '@/lib/supabase/require-user'

// Network — a light tracker for the people and companies from the 2026
// executive search, kept for the occasional check-in now that the Schwab role
// has started, plus open roles checked against what would be worth a move
// ($240K+ base, ideally $275K+ or Managing Director, near Dallas or in
// Florida; rules in src/lib/opportunity.ts). No daily targets or alerts.

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Network — Micci OS' }

const STATUS_COLORS: Record<string, string> = {
  interviewing: '#22c55e',
  offer: '#5ee6ff',
  active: '#f59e0b',
  submitted: '#3b82f6',
  researching: '#a78bfa',
  not_started: '#64748b',
  dormant: '#475569',
  closed: '#334155',
}

const AREA_FILTERS = [
  { area: null, label: 'All', href: '/pipeline' },
  { area: 'home', label: 'Close to home', href: '/pipeline?area=home' },
  { area: 'florida', label: 'Florida', href: '/pipeline?area=florida' },
  { area: 'remote', label: 'Remote', href: '/pipeline?area=remote' },
] as const

function statusChip(status: string) {
  const c = STATUS_COLORS[status] ?? '#64748b'
  return (
    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide whitespace-nowrap"
      style={{ background: `${c}22`, color: c, border: `1px solid ${c}55` }}>
      {status.replace('_', ' ')}
    </span>
  )
}

export default async function NetworkPage({ searchParams }: {
  searchParams: Promise<{ area?: string | string[] }>
}) {
  await requireOwnerPage()
  const area = parseArea((await searchParams).area)
  const data = await getPipelineData()
  const today = new Date().toISOString().slice(0, 10)
  const people = networkPeople(data.contacts, today)
  const due = people.filter(p => p.due)
  const { talking, watching: allWatching } = networkCompanies(data.companies)
  const watching = area ? allWatching.filter(c => areasOf(c.dfw_location).includes(area)) : allWatching
  const allRoles = openOpportunities(data.reqs, data.companies)
  const roles = area ? allRoles.filter(o => o.areas.includes(area)) : allRoles
  const unplaced = area ? allRoles.filter(o => !o.place).length : 0
  const lastTouch = data.recentTouches[0]

  return (
    <div className="px-4 md:px-10 py-8 space-y-5 max-w-[1100px]">
      {/* Header */}
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold gradient-text mb-1 flex items-center gap-2">
            <Users size={26} className="text-[var(--accent-cyan)]" /> Network
          </h1>
          <p className="text-[var(--text-secondary)] text-sm">
            {people.length} people · {data.companies.length} companies
            {lastTouch && ` · last touch ${new Date(lastTouch.occurred_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link href="/pipeline/log" className="text-[12px] font-bold px-4 py-2 rounded-lg"
            style={{ background: 'var(--accent-gradient)', color: '#050505', textDecoration: 'none' }}>
            <Zap size={13} className="inline mr-1 -mt-0.5" /> Log a touch
          </Link>
          <Link href="/pipeline/companies" className="text-[12px] font-semibold px-4 py-2 rounded-lg"
            style={{ background: 'rgba(var(--accent-rgb), 0.08)', color: 'var(--accent-cyan)', border: '1px solid rgba(var(--accent-rgb), 0.3)', textDecoration: 'none' }}>
            <Building2 size={13} className="inline mr-1 -mt-0.5" /> Companies
          </Link>
          <Link href="/pipeline/contacts" className="text-[12px] font-semibold px-4 py-2 rounded-lg"
            style={{ background: 'rgba(var(--accent-rgb), 0.08)', color: 'var(--accent-cyan)', border: '1px solid rgba(var(--accent-rgb), 0.3)', textDecoration: 'none' }}>
            <Users size={13} className="inline mr-1 -mt-0.5" /> Contacts
          </Link>
        </div>
      </div>

      {/* Follow-ups due — only shown when there are some */}
      {due.length > 0 && (
        <div className="rounded-xl p-4" style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)' }}>
          <p className="text-[12px] font-bold mb-2" style={{ color: '#f59e0b' }}>
            {due.length} follow-up{due.length > 1 ? 's' : ''} due
          </p>
          {due.map(p => (
            <div key={p.id} className="text-[12px] py-0.5" style={{ color: 'var(--text-secondary)' }}>
              {p.name}{p.company_name && ` · ${p.company_name}`} · due {p.next_touch}
            </div>
          ))}
        </div>
      )}

      {/* Location filter — applies to open roles and the watch list */}
      <div className="flex items-center gap-2 flex-wrap">
        {AREA_FILTERS.map(f => (
          <Link key={f.label} href={f.href} aria-current={area === f.area ? 'true' : undefined}
            className="text-[12px] font-semibold px-3 py-1.5 rounded-full"
            style={{
              background: area === f.area ? 'rgba(var(--accent-rgb), 0.15)' : 'transparent',
              color: area === f.area ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              border: '1px solid var(--glass-line)', textDecoration: 'none',
            }}>
            {f.label}
          </Link>
        ))}
        {unplaced > 0 && (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {unplaced} role{unplaced > 1 ? 's' : ''} hidden: no location yet
          </span>
        )}
      </div>

      <RolesCard roles={roles} companyNames={data.companies.map(c => c.name)}
        emptyText={area ? 'No open roles in this area.' : 'No open roles.'} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* People */}
        <div className="lg:col-span-2 glass-card p-5">
          <h3 className="text-[13px] font-bold mb-3" style={{ color: 'var(--text-primary)' }}>People</h3>
          {people.length === 0 ? (
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>No contacts yet.</p>
          ) : (
            <div className="space-y-1">
              {people.map(p => (
                <div key={p.id} className="flex items-center gap-3 py-2 px-3 rounded-lg"
                  style={{ border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {p.name}
                      {(p.warmth ?? 0) > 0 && <span className="ml-1.5 text-[11px]" style={{ color: '#f59e0b' }}>{'★'.repeat(p.warmth ?? 0)}</span>}
                    </div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {[p.title, p.company_name].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono whitespace-nowrap"
                    style={{ color: p.quiet ? 'var(--text-muted)' : 'var(--text-secondary)' }}
                    title={p.last_touch ?? 'no touch logged'}>
                    {touchLabel(p.days_since_touch)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Companies */}
        <div className="glass-card p-5">
          <h3 className="text-[13px] font-bold mb-3" style={{ color: 'var(--text-primary)' }}>Still talking</h3>
          {talking.length === 0 ? (
            <p className="text-[12px] mb-2" style={{ color: 'var(--text-muted)' }}>No open conversations.</p>
          ) : talking.map(c => (
            <Link key={c.id} href={`/pipeline/companies/${c.id}`}
              className="flex items-center justify-between gap-2 py-1.5 px-2 rounded hover:bg-white/[0.04]"
              style={{ textDecoration: 'none' }}>
              <span className="text-[12px] truncate" style={{ color: 'var(--text-secondary)' }}>{c.name}</span>
              {statusChip(c.status)}
            </Link>
          ))}
          <details key={area ?? 'all'} open={area !== null} className="mt-3 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
            <summary className="text-[11px] font-bold uppercase tracking-wider cursor-pointer" style={{ color: 'var(--text-muted)' }}>
              Watch list · {watching.length}
            </summary>
            <div className="mt-2">
              {watching.map(c => (
                <Link key={c.id} href={`/pipeline/companies/${c.id}`}
                  className="block text-[12px] py-1 px-2 rounded truncate hover:bg-white/[0.04]"
                  style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
                  {c.name}
                </Link>
              ))}
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}
