// Network — the light tracker that replaced the job-search pipeline once the
// Schwab role started (Nov 16, 2026). Same tables (target_company, contact,
// touchpoint), read-only here; this file only shapes them for /pipeline.
// Pure functions so they're testable without Supabase.

import type { PipelineCompany, PipelineContact } from '@/lib/pipeline-data'

/** Contacts not touched in this many days are flagged as "gone quiet". */
export const QUIET_AFTER_DAYS = 90

/** Whole days from `from` to `to` (YYYY-MM-DD); null when `from` is missing. */
export function daysSince(from: string | null, to: string): number | null {
  if (!from) return null
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10))
  if (Number.isNaN(a) || Number.isNaN(b)) return null
  return Math.round((b - a) / 86_400_000)
}

export interface NetworkPerson extends PipelineContact {
  days_since_touch: number | null
  due: boolean
  quiet: boolean
}

/**
 * People ordered for an occasional check-in: follow-ups due first, then the
 * most recently touched, then never-touched contacts by warmth.
 */
export function networkPeople(contacts: PipelineContact[], today: string): NetworkPerson[] {
  const people = contacts.map(c => {
    const days = daysSince(c.last_touch, today)
    return {
      ...c,
      days_since_touch: days,
      due: !!c.next_touch && c.next_touch <= today,
      quiet: days === null || days >= QUIET_AFTER_DAYS,
    }
  })
  return people.sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1
    if (a.days_since_touch !== null && b.days_since_touch !== null) return a.days_since_touch - b.days_since_touch
    if (a.days_since_touch !== null) return -1
    if (b.days_since_touch !== null) return 1
    return (b.warmth ?? 0) - (a.warmth ?? 0) || a.name.localeCompare(b.name)
  })
}

const CLOSED = new Set(['dormant', 'closed'])

/** Not closed or dormant. */
export const isOpenCompany = (c: PipelineCompany) => !CLOSED.has(c.status)

/** Companies split into ones still in conversation and the watch list. */
export function networkCompanies(companies: PipelineCompany[]) {
  const isTalking = (c: PipelineCompany) => c.source === 'active_pipeline' && isOpenCompany(c)
  const talking = companies.filter(isTalking)
  const watching = companies.filter(c => !isTalking(c))
  return { talking, watching }
}

/** "today", "3d ago", "5w ago", "4mo ago", or "never". */
export function touchLabel(days: number | null): string {
  if (days === null) return 'never'
  if (days <= 0) return 'today'
  if (days < 14) return `${days}d ago`
  if (days < 60) return `${Math.floor(days / 7)}w ago`
  return `${Math.floor(days / 30)}mo ago`
}
