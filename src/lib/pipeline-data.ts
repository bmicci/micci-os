// Network (formerly the executive search pipeline) — server-side data service.
// Tables keep their original names (spec: dfwtargetlist.md).
// All reads go through the service client; tables are RLS-locked with no
// policies (single-tenant, server-only access).

import { createServiceClient } from '@/lib/supabase/service'

export interface PipelineCompany {
  id: string
  name: string
  source: 'active_pipeline' | 'target_list'
  tier: number | null
  dfw_location: string | null
  dfw_headcount: string | null
  title_ladder: string | null
  why_fit: string | null
  network_angle: string | null
  greenfield: boolean
  status: string
  priority: number
  comp_floor_met: boolean | null
  notes: string | null
}

export interface PipelineContact {
  id: string
  company_id: string | null
  name: string
  title: string | null
  contact_type: string | null
  alumni_source: string | null
  linkedin_url: string | null
  email: string | null
  warmth: number | null
  last_touch: string | null
  next_touch: string | null
  notes: string | null
  company_name?: string | null
}

export interface PipelineReq {
  id: string
  company_id: string
  req_id: string | null
  title: string
  level: string | null
  posted_date: string | null
  url: string | null
  base_range: string | null
  location: string | null
  fit_score: number | null
  archived: boolean
}

export interface Touchpoint {
  id: string
  contact_id: string | null
  company_id: string | null
  prong: 'referral' | 'submission' | 'outreach'
  channel: string | null
  direction: string | null
  occurred_at: string
  got_reply: boolean
  summary: string | null
}

export interface PipelineData {
  companies: PipelineCompany[]
  contacts: PipelineContact[]
  reqs: PipelineReq[]
  followUps: PipelineContact[]
  recentTouches: Touchpoint[]
}

const EMPTY: PipelineData = {
  companies: [], contacts: [], reqs: [], followUps: [], recentTouches: [],
}

export async function getPipelineData(): Promise<PipelineData> {
  const supabase = createServiceClient()
  if (!supabase) return EMPTY

  const today = new Date().toISOString().slice(0, 10)

  const [companiesRes, contactsRes, reqsRes, touchesRes] = await Promise.all([
    supabase.from('target_company').select('*')
      .order('source', { ascending: true }) // active_pipeline first
      .order('priority', { ascending: true })
      .order('name', { ascending: true }),
    supabase.from('contact').select('*'),
    supabase.from('requisition').select('*').eq('archived', false).order('fit_score', { ascending: false }),
    supabase.from('touchpoint').select('*').order('occurred_at', { ascending: false }).limit(20),
  ])

  const companies = (companiesRes.data ?? []) as PipelineCompany[]
  const companyName = new Map(companies.map(c => [c.id, c.name]))

  const contacts = ((contactsRes.data ?? []) as PipelineContact[]).map(c => ({
    ...c,
    company_name: c.company_id ? companyName.get(c.company_id) ?? null : null,
  }))

  const followUps = contacts
    .filter(c => c.next_touch && c.next_touch <= today)
    .sort((a, b) => (b.warmth ?? 0) - (a.warmth ?? 0))

  return {
    companies,
    contacts,
    reqs: (reqsRes.data ?? []) as PipelineReq[],
    followUps,
    recentTouches: (touchesRes.data ?? []) as Touchpoint[],
  }
}
