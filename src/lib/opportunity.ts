// What Brandon is looking for in a next role (Dec 2026), and pure rules that
// check an opportunity (`requisition` row) against it. Shown on /pipeline.

import type { PipelineCompany, PipelineReq } from '@/lib/pipeline-data'
import { isOpenCompany } from '@/lib/network'

export const BASE_MIN = 240_000
export const BASE_IDEAL = 275_000

// ── Base salary ──────────────────────────────────────────────────────────

/** Annual base in dollars. A null end is open: "$240K+" has no max, "up to $260K" no min. */
export interface BaseRange { min: number | null; max: number | null }

const AMOUNT = String.raw`\$?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k)?`
const ONE = new RegExp(`^(up to\\s+)?${AMOUNT}\\s*(\\+)?$`, 'i')
const RANGE = new RegExp(`^${AMOUNT}\\s*(?:-|–|—|to)\\s*${AMOUNT}$`, 'i')

function dollars(digits: string, k: boolean): number {
  return Number(digits.replace(/,/g, '')) * (k ? 1000 : 1)
}

// Hourly rates, bonuses and typos must not pass as an annual base.
const plausible = (n: number) => n >= 30_000 && n <= 2_000_000

/**
 * Reads the free-text `base_range`: "$240K–$275K", "$200-250K",
 * "$240,000 to $275,000", "240k+", "up to $260K", "$250K base".
 * Null for anything else, so an odd entry shows as unknown, not as a match.
 */
export function parseBaseRange(text: string | null): BaseRange | null {
  const t = (text ?? '').trim().replace(/\s*\bbase\b(\s+salary)?$/i, '')

  const range = t.match(RANGE)
  if (range) {
    const maxK = !!range[4]
    // In "$200-250K" the K covers both ends.
    const minK = !!range[2] || (maxK && Number(range[1].replace(/,/g, '')) < 1000)
    const min = dollars(range[1], minK)
    const max = dollars(range[3], maxK)
    return plausible(min) && plausible(max) && min <= max ? { min, max } : null
  }

  const one = t.match(ONE)
  if (!one || (one[1] && one[4])) return null
  const n = dollars(one[2], !!one[3])
  if (!plausible(n)) return null
  if (one[1]) return { min: null, max: n }
  return { min: n, max: one[4] ? null : n }
}

export type BaseFit = 'ideal' | 'meets' | 'partial' | 'below' | 'unknown'

/**
 * ideal: the whole range is at or above $275K. meets: at or above $240K.
 * partial: only the upper part reaches $240K. below: none of it does.
 */
export function baseFit(text: string | null): BaseFit {
  const range = parseBaseRange(text)
  if (!range) return 'unknown'
  if (range.min !== null && range.min >= BASE_IDEAL) return 'ideal'
  if (range.min !== null && range.min >= BASE_MIN) return 'meets'
  if (range.max === null || range.max >= BASE_MIN) return 'partial'
  return 'below'
}

// ── Level ────────────────────────────────────────────────────────────────

/** Managing Director by title or level; not "Associate MD" or roles that support one. */
export function isManagingDirector(title: string, level: string | null): boolean {
  if (level && /^\s*(md|managing director)\s*$/i.test(level)) return true
  const support = /\b(assistant|associate|deputy|to (the|a)|office of the)\b.*\bmanaging director\b/i
  return /\bmanaging director\b/i.test(title) && !support.test(title)
}

// ── Location ─────────────────────────────────────────────────────────────

export type Area = 'home' | 'florida' | 'remote'

const HOME_PLACES = [
  'dallas', 'dfw', 'fort worth', 'ft\\.? worth', 'plano', 'frisco', 'irving', 'las colinas',
  'westlake', 'southlake', 'richardson', 'addison', 'allen', 'mckinney', 'arlington', 'grapevine',
  'coppell', 'carrollton', 'lewisville', 'the colony', 'farmers branch', 'roanoke', 'flower mound',
]
const FLORIDA_PLACES = [
  'miami', 'fort lauderdale', 'ft\\.? lauderdale', 'boca raton', 'palm beach', 'coral gables',
  'tampa', 'st\\.? petersburg', 'saint petersburg', 'clearwater', 'sarasota', 'naples', 'fort myers',
  'orlando', 'lake mary', 'jacksonville', 'tallahassee',
]

// A city followed by a different state is somewhere else: "Arlington, VA".
const STATE_AFTER = new RegExp(
  '^,?\\s+(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]' +
  '|Texas|Florida|Virginia|Georgia|Massachusetts|North Carolina|South Carolina|Ohio|Colorado|Illinois|California|Indiana)\\b',
)

function mentions(text: string, places: string[], state: string[]): boolean {
  for (const m of text.matchAll(new RegExp(`\\b(${places.join('|')})\\b`, 'gi'))) {
    const after = text.slice(m.index + m[0].length).match(STATE_AFTER)?.[1]
    if (!after || state.includes(after)) return true
  }
  return false
}

/** Every target area a location names; "Dallas or Tampa" is both. */
export function areasOf(location: string | null): Area[] {
  if (!location) return []
  const areas: Area[] = []
  if (mentions(location, HOME_PLACES, ['TX', 'Texas'])) areas.push('home')
  if (/\bflorida\b/i.test(location) || /\bFL\b/.test(location)
    || mentions(location, FLORIDA_PLACES, ['FL', 'Florida'])) areas.push('florida')
  if (/\bremote\b/i.test(location) && !/\b(no|not) remote\b/i.test(location)) areas.push('remote')
  return areas
}

export function parseArea(value: unknown): Area | null {
  return value === 'home' || value === 'florida' || value === 'remote' ? value : null
}

// ── Roles list ───────────────────────────────────────────────────────────

export interface Opportunity extends PipelineReq {
  company_name: string
  /** The role's own location, or the company's when the role has none. */
  place: string | null
  base: BaseFit
  md: boolean
  areas: Area[]
}

const BASE_ORDER: Record<BaseFit, number> = { ideal: 0, meets: 1, partial: 2, unknown: 3, below: 4 }

/**
 * Open roles at companies that aren't closed or dormant, best match first:
 * below-minimum roles last, Managing Director roles ahead, then base, then fit.
 */
export function openOpportunities(reqs: PipelineReq[], companies: PipelineCompany[]): Opportunity[] {
  const open = new Map(companies.filter(isOpenCompany).map(c => [c.id, c]))
  return reqs
    .flatMap(r => {
      const company = open.get(r.company_id)
      if (!company || r.archived) return []
      const place = r.location?.trim() || company.dfw_location
      return [{
        ...r,
        company_name: company.name,
        place,
        base: baseFit(r.base_range),
        md: isManagingDirector(r.title, r.level),
        areas: areasOf(place),
      }]
    })
    .sort((a, b) =>
      Number(a.base === 'below') - Number(b.base === 'below')
      || Number(b.md) - Number(a.md)
      || BASE_ORDER[a.base] - BASE_ORDER[b.base]
      || (b.fit_score ?? 0) - (a.fit_score ?? 0)
      || a.title.localeCompare(b.title))
}

// ── Form input ───────────────────────────────────────────────────────────

export interface RoleFields {
  title: string
  level: string | null
  base_range: string | null
  location: string | null
  url: string | null
}

/** Validates the role form. Used by /api/pipeline/roles. */
export function parseRoleFields(body: Record<string, unknown>): { fields: RoleFields } | { error: string } {
  const text = (key: string) => {
    const v = body[key]
    return typeof v === 'string' && v.trim() ? v.trim() : null
  }
  const title = text('title')
  if (!title) return { error: 'Title is required' }
  const base_range = text('base_range')
  if (base_range && !parseBaseRange(base_range)) {
    return { error: 'Base should look like $240K–$275K, $240K+ or up to $260K' }
  }
  const url = text('url')
  if (url && !/^https?:\/\//i.test(url)) return { error: 'Link should start with https://' }
  return { fields: { title, level: text('level'), base_range, location: text('location'), url } }
}
