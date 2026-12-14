// Apple Card import route: preview writes nothing; commit adds only new
// lines and keeps the one Apple Card accounts row current.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const writes: { table: string; op: string; payload?: unknown }[] = []
let existing: { transaction_date: string; amount: number }[] = []
let appleRow: { id: string; balance: number; updated_at: string }[] = []
let user: { id: string } | null = { id: 'owner' }

// Minimal chainable stand-in for the Supabase query builder.
function query(table: string) {
  const result = () => {
    if (table === 'transactions') return { data: existing, error: null, count: existing.length }
    if (table === 'accounts') return { data: appleRow, error: null }
    return { data: [], error: null }
  }
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'limit', 'range']) q[m] = () => q
  q.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res)
  q.update = (payload: unknown) => { writes.push({ table, op: 'update', payload }); return { eq: async () => ({ error: null }) } }
  q.insert = (payload: unknown) => {
    writes.push({ table, op: 'insert', payload })
    return { select: () => ({ single: async () => ({ data: { id: 'new-acct' }, error: null }) }) }
  }
  q.upsert = async (payload: unknown) => { writes.push({ table, op: 'upsert', payload }); return { error: null } }
  return q
}
const service = {
  from: query,
  rpc: async (_fn: string, args: { rows: unknown[] }) => {
    writes.push({ table: 'transactions', op: 'rpc', payload: args.rows })
    return { data: args.rows.length, error: null }
  },
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({}),
  createServiceClient: async () => service,
}))
vi.mock('@/lib/supabase/require-user', () => ({
  verifiedOwner: async () => ({ data: { user } }),
}))

const { POST } = await import('@/app/api/import/apple-card/route')

const CSV = [
  'Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By',
  '11/02/2026,11/03/2026,WHOLE FOODS,Whole Foods,Grocery,Purchase,84.12,Brandon',
  '11/10/2026,11/10/2026,ACH DEPOSIT,Payment,Payment,Payment,-500.00,Brandon',
].join('\n')

function post(fields: Record<string, string>, csv = CSV) {
  const fd = new FormData()
  fd.append('file', new File([csv], 'Apple Card Transactions.csv', { type: 'text/csv' }))
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  return POST(new NextRequest('https://os.brandonmicci.com/api/import/apple-card', { method: 'POST', body: fd }))
}

beforeEach(() => { writes.length = 0; existing = []; appleRow = []; user = { id: 'owner' } })

describe('Apple Card import route', () => {
  it('refuses without a signed-in owner', async () => {
    user = null
    expect((await post({ mode: 'preview' })).status).toBe(401)
  })

  it('previews without writing', async () => {
    existing = [{ transaction_date: '2026-11-10', amount: -500 }]
    const res = await post({ mode: 'preview' })
    const j = await res.json()
    expect(res.status).toBe(200)
    expect(j).toMatchObject({ newCount: 1, duplicateCount: 1, periodStart: '2026-11-02', periodEnd: '2026-11-10' })
    expect(writes).toEqual([])
  })

  it('imports only new lines and creates the Apple Card account with the typed balance', async () => {
    existing = [{ transaction_date: '2026-11-10', amount: -500 }]
    const res = await post({ mode: 'commit', balance: '1,234.56' })
    expect(res.status).toBe(200)
    const rpc = writes.find(w => w.op === 'rpc')!
    expect((rpc.payload as { merchant: string }[]).map(r => r.merchant)).toEqual(['Whole Foods'])
    const acct = writes.find(w => w.table === 'accounts' && w.op === 'insert')!
    expect(acct.payload).toMatchObject({ name: 'Apple Card', institution: 'Apple Card (statement import)', type: 'credit card', balance: 1234.56, is_active: true })
    expect(writes.some(w => w.table === 'balance_snapshots' && w.op === 'upsert')).toBe(true)
  })

  it('leaves the balance alone when none is given', async () => {
    await post({ mode: 'commit' })
    expect(writes.some(w => w.table === 'accounts')).toBe(false)
  })

  it('rejects a file that is not an Apple Card export', async () => {
    const res = await post({ mode: 'preview' }, 'Date,Amount\n11/01/2026,5')
    expect(res.status).toBe(400)
    expect(writes).toEqual([])
  })

  it('rejects a negative balance', async () => {
    expect((await post({ mode: 'commit', balance: '-5' })).status).toBe(400)
    expect(writes).toEqual([])
  })
})
