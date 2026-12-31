import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/supabase/require-user'
import { createServiceClient } from '@/lib/supabase/service'
import { parseRoleFields } from '@/lib/opportunity'

// POST — add a role. The company is matched by name (names are unique) and
// created as an active thread when it's new.
export async function POST(request: NextRequest) {
  if (!(await requireUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const service = createServiceClient()
  if (!service) return NextResponse.json({ error: 'No database' }, { status: 500 })

  const body = await request.json()
  const parsed = parseRoleFields(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const name = typeof body.company === 'string' ? body.company.trim() : ''
  if (!name) return NextResponse.json({ error: 'Company is required' }, { status: 400 })

  const { data: companies, error: readError } = await service.from('target_company').select('id, name, status')
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 })
  const existing = companies.find(c => c.name.toLowerCase() === name.toLowerCase())

  // Roles at closed or dormant companies are hidden, so saving one there would
  // look like it vanished. Reopening a company stays an explicit choice.
  if (existing && ['closed', 'dormant'].includes(existing.status)) {
    return NextResponse.json({ error: `${existing.name} is marked ${existing.status}. Reopen it first.` }, { status: 409 })
  }

  let companyId = existing?.id
  if (!companyId) {
    const { data, error } = await service.from('target_company')
      .insert({ name, source: 'active_pipeline', status: 'active' }).select('id').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    companyId = data.id
  }

  const { error } = await service.from('requisition').insert({ company_id: companyId, ...parsed.fields })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// PATCH — fill in or correct a role's title, level, base, location or link.
export async function PATCH(request: NextRequest) {
  if (!(await requireUser())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const service = createServiceClient()
  if (!service) return NextResponse.json({ error: 'No database' }, { status: 500 })

  const body = await request.json()
  if (typeof body.id !== 'string') return NextResponse.json({ error: 'id required' }, { status: 400 })
  const parsed = parseRoleFields(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { error } = await service.from('requisition').update(parsed.fields).eq('id', body.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
