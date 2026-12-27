// What counts as a match for the 2027 search: base, level and location rules.
import { describe, expect, it } from 'vitest'
import type { PipelineCompany, PipelineReq } from '@/lib/pipeline-data'
import {
  areasOf, baseFit, isManagingDirector, openOpportunities, parseArea, parseBaseRange, parseRoleFields,
} from '@/lib/opportunity'

const company = (id: string, r: Partial<PipelineCompany> = {}): PipelineCompany => ({
  id, name: id, source: 'active_pipeline', tier: null, dfw_location: null, dfw_headcount: null,
  title_ladder: null, why_fit: null, network_angle: null, greenfield: false, status: 'active',
  priority: 2, comp_floor_met: null, notes: null, ...r,
})
const role = (title: string, r: Partial<PipelineReq> = {}): PipelineReq => ({
  id: title, company_id: 'Acme', req_id: null, title, level: null, posted_date: null, url: null,
  base_range: null, location: null, fit_score: null, archived: false, ...r,
})

describe('parseBaseRange', () => {
  it.each([
    ['$240K–$275K', 240_000, 275_000],
    ['$200-250K', 200_000, 250_000],
    ['$240,000 - $275,000', 240_000, 275_000],
    ['240k to 300k base', 240_000, 300_000],
    ['$250K', 250_000, 250_000],
    ['$240K+', 240_000, null],
    ['up to $260K', null, 260_000],
  ])('reads %s', (text, min, max) => {
    expect(parseBaseRange(text)).toEqual({ min, max })
  })
  it.each([null, '', 'competitive', '$120/hr', '$120', '$400K total comp', '$240K + 25% bonus', '$300K–$240K'])(
    'does not guess at %s', text => {
      expect(parseBaseRange(text)).toBeNull()
    })
})

describe('baseFit', () => {
  it.each([
    ['$275K', 'ideal'],
    ['$274,999', 'meets'],
    ['$240K', 'meets'],
    ['$240K–$300K', 'meets'],
    ['$239,999', 'below'],
    ['$200K–$240K', 'partial'],
    ['$200K+', 'partial'],
    ['up to $260K', 'partial'],
    ['up to $230K', 'below'],
    ['competitive', 'unknown'],
  ])('%s is %s', (text, fit) => {
    expect(baseFit(text)).toBe(fit)
  })
})

describe('isManagingDirector', () => {
  it('matches on title or level', () => {
    expect(isManagingDirector('Managing Director, AI', null)).toBe(true)
    expect(isManagingDirector('Head of AI', 'MD')).toBe(true)
  })
  it('ignores other directors and roles that support one', () => {
    expect(isManagingDirector('Director, Data', 'Director')).toBe(false)
    expect(isManagingDirector('Executive Assistant to the Managing Director', null)).toBe(false)
    expect(isManagingDirector('Associate Managing Director', null)).toBe(false)
    expect(isManagingDirector('Director, Baltimore, MD', null)).toBe(false)
  })
})

describe('areasOf', () => {
  it.each([
    ['Plano, TX', ['home']],
    ['Las Colinas, Irving', ['home']],
    ['Jacksonville HQ, hybrid', ['florida']],
    ['Tampa, FL', ['florida']],
    ['Dallas or Tampa', ['home', 'florida']],
    ['San Francisco HQ, remote-friendly', ['remote']],
    ['Arlington, VA', []],
    ['Arlington, Virginia', []],
    ['Jacksonville, NC', []],
    ['Austin, TX', []],
    ['Chicago, no remote', []],
    [null, []],
  ])('%s', (text, areas) => {
    expect(areasOf(text)).toEqual(areas)
  })
  it('accepts only known filters from the URL', () => {
    expect(parseArea('florida')).toBe('florida')
    expect(parseArea('texas')).toBeNull()
    expect(parseArea(undefined)).toBeNull()
  })
})

describe('openOpportunities', () => {
  it('hides archived roles and roles at closed or dormant companies', () => {
    const list = openOpportunities(
      [role('Open'), role('Archived', { archived: true }), role('Closed', { company_id: 'Shut' }), role('Quiet', { company_id: 'Old' })],
      [company('Acme'), company('Shut', { status: 'closed' }), company('Old', { status: 'dormant' })],
    )
    expect(list.map(o => o.title)).toEqual(['Open'])
  })
  it('puts Managing Director roles first and below-minimum roles last', () => {
    const list = openOpportunities([
      role('MD low', { level: 'MD', base_range: '$200K' }),
      role('Unknown'),
      role('Ideal', { base_range: '$280K' }),
      role('MD', { level: 'MD' }),
    ], [company('Acme')])
    expect(list.map(o => o.title)).toEqual(['MD', 'Ideal', 'Unknown', 'MD low'])
  })
  it("falls back to the company's location", () => {
    const [a, b] = openOpportunities(
      [role('A'), role('B', { location: 'Miami, FL' })],
      [company('Acme', { dfw_location: 'Plano' })],
    )
    expect(a.areas).toEqual(['home'])
    expect(b.areas).toEqual(['florida'])
  })
})

describe('parseRoleFields', () => {
  it('trims text and turns blanks into null', () => {
    expect(parseRoleFields({ title: ' MD, AI ', level: '', base_range: '$275K', extra: 'x' })).toEqual({
      fields: { title: 'MD, AI', level: null, base_range: '$275K', location: null, url: null },
    })
  })
  it('rejects a missing title, an unreadable base and an unsafe link', () => {
    expect(parseRoleFields({})).toHaveProperty('error')
    expect(parseRoleFields({ title: 'A', base_range: 'lots' })).toHaveProperty('error')
    expect(parseRoleFields({ title: 'A', url: 'javascript:alert(1)' })).toHaveProperty('error')
  })
})
