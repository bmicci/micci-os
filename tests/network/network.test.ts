// Network tracker (replaced the job-search pipeline, Dec 2026).
import { describe, expect, it } from 'vitest'
import type { PipelineCompany, PipelineContact } from '@/lib/pipeline-data'
import { QUIET_AFTER_DAYS, daysSince, networkCompanies, networkPeople, touchLabel } from '@/lib/network'

const TODAY = '2026-12-01'

const contact = (name: string, r: Partial<PipelineContact> = {}): PipelineContact => ({
  id: name, company_id: null, name, title: null, contact_type: null, alumni_source: null,
  linkedin_url: null, email: null, warmth: null, last_touch: null, next_touch: null, notes: null,
  ...r,
})

const company = (name: string, r: Partial<PipelineCompany> = {}): PipelineCompany => ({
  id: name, name, source: 'target_list', tier: 1, dfw_location: null, dfw_headcount: null,
  title_ladder: null, why_fit: null, network_angle: null, greenfield: false, status: 'not_started',
  priority: 2, comp_floor_met: null, notes: null,
  ...r,
})

describe('daysSince', () => {
  it('counts whole days, across a month end', () => {
    expect(daysSince('2026-11-24', TODAY)).toBe(7)
    expect(daysSince(TODAY, TODAY)).toBe(0)
  })
  it('is null for a missing or bad date', () => {
    expect(daysSince(null, TODAY)).toBeNull()
    expect(daysSince('not-a-date', TODAY)).toBeNull()
  })
})

describe('networkPeople', () => {
  it('puts due follow-ups first, then most recent, then never-touched by warmth', () => {
    const people = networkPeople([
      contact('Never cold', { warmth: 1 }),
      contact('Old', { last_touch: '2026-06-01' }),
      contact('Due', { last_touch: '2026-10-01', next_touch: '2026-11-30' }),
      contact('Recent', { last_touch: '2026-11-28' }),
      contact('Never warm', { warmth: 3 }),
    ], TODAY)
    expect(people.map(p => p.name)).toEqual(['Due', 'Recent', 'Old', 'Never warm', 'Never cold'])
  })

  it('flags quiet contacts at the threshold and never-touched ones', () => {
    const edge = new Date(Date.UTC(2026, 11, 1) - QUIET_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10)
    const [a, b, c] = networkPeople([
      contact('A', { last_touch: '2026-11-20' }),
      contact('B', { last_touch: edge }),
      contact('C'),
    ], TODAY)
    expect([a.quiet, b.quiet, c.quiet]).toEqual([false, true, true])
    expect(b.days_since_touch).toBe(QUIET_AFTER_DAYS)
  })

  it('a future follow-up is not due', () => {
    const [p] = networkPeople([contact('Later', { next_touch: '2026-12-15' })], TODAY)
    expect(p.due).toBe(false)
  })
})

describe('networkCompanies', () => {
  it('keeps open conversations apart from the watch list', () => {
    const { talking, watching } = networkCompanies([
      company('Open', { source: 'active_pipeline', status: 'interviewing' }),
      company('Dormant', { source: 'active_pipeline', status: 'dormant' }),
      company('Closed', { source: 'active_pipeline', status: 'closed' }),
      company('Target'),
    ])
    expect(talking.map(c => c.name)).toEqual(['Open'])
    expect(watching.map(c => c.name)).toEqual(['Dormant', 'Closed', 'Target'])
  })
})

describe('touchLabel', () => {
  it('reads naturally at each scale', () => {
    expect(touchLabel(null)).toBe('never')
    expect(touchLabel(0)).toBe('today')
    expect(touchLabel(3)).toBe('3d ago')
    expect(touchLabel(21)).toBe('3w ago')
    expect(touchLabel(125)).toBe('4mo ago')
  })
})
