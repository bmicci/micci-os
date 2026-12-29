import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Record the access_token every Plaid call receives.
const seenTokens: string[] = []
vi.mock('plaid', () => {
  const rec = (resp: unknown) => vi.fn(async (req: { access_token: string }) => { seenTokens.push(req.access_token); return { data: resp } })
  class PlaidApi {
    transactionsSync = rec({ added: [], modified: [], removed: [], next_cursor: 'c1', has_more: false })
    accountsBalanceGet = rec({ accounts: [] })
    liabilitiesGet = vi.fn(async (req: { access_token: string }) => { seenTokens.push(req.access_token); throw new Error('skip') })
    investmentsHoldingsGet = vi.fn(async (req: { access_token: string }) => { seenTokens.push(req.access_token); throw new Error('skip') })
  }
  return { PlaidApi, Configuration: class {}, PlaidEnvironments: { sandbox: '', production: '' } }
})
vi.mock('@/lib/statements', () => ({
  syncStatements: vi.fn(async (_s: unknown, _c: unknown, item: { access_token: string }) => { seenTokens.push(item.access_token); return 'ok' }),
}))

import { syncPlaidItem, type DbPlaidItem } from '@/lib/plaid'
import { encryptToken, decryptToken, isEncryptedToken } from '@/lib/plaidTokens'

const TOKEN = 'access-production-aaaa-bbbb'

/** Minimal chainable fake of the service client: records plaid_items updates. */
function fakeService() {
  const updates: Record<string, unknown>[] = []
  const chain = (table: string) => {
    const q: Record<string, unknown> = {}
    const self = () => q
    Object.assign(q, {
      select: self, eq: self, in: self, neq: self, delete: self, upsert: self,
      single: async () => ({ data: null, error: null }),
      update: (v: Record<string, unknown>) => { if (table === 'plaid_items') updates.push(v); return q },
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res),
    })
    return q
  }
  return { updates, client: { from: chain, rpc: async () => ({ data: 0, error: null }) } }
}

function item(access_token: string): DbPlaidItem {
  return {
    id: 'row-1', user_id: 'u', item_id: 'i', access_token, institution_name: 'Test Bank',
    sync_cursor: null, account_map: {}, status: 'active', last_synced_at: null, last_error: null,
  }
}

describe('syncPlaidItem with encrypted tokens', () => {
  const saved = process.env.PLAID_TOKEN_KEY
  beforeEach(() => {
    seenTokens.length = 0
    process.env.PLAID_TOKEN_KEY = randomBytes(32).toString('base64')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => { process.env.PLAID_TOKEN_KEY = saved; vi.restoreAllMocks() })

  it('decrypts before calling Plaid and leaves an encrypted row alone', async () => {
    const svc = fakeService()
    const res = await syncPlaidItem(svc.client, item(encryptToken(TOKEN)))
    expect(res.error).toBeUndefined()
    expect(seenTokens.length).toBeGreaterThan(0)
    expect(seenTokens.every(t => t === TOKEN)).toBe(true)
    expect(svc.updates.some(u => 'access_token' in u)).toBe(false)
  })

  it('re-encrypts a legacy plaintext row and still syncs', async () => {
    const svc = fakeService()
    const res = await syncPlaidItem(svc.client, item(TOKEN))
    expect(res.error).toBeUndefined()
    const written = svc.updates.find(u => 'access_token' in u)?.access_token as string
    expect(isEncryptedToken(written)).toBe(true)
    expect(decryptToken(written)).toBe(TOKEN)
    expect(seenTokens.every(t => t === TOKEN)).toBe(true)
  })

  it('without a key, a plaintext row syncs exactly as before', async () => {
    delete process.env.PLAID_TOKEN_KEY
    const svc = fakeService()
    const res = await syncPlaidItem(svc.client, item(TOKEN))
    expect(res.error).toBeUndefined()
    expect(svc.updates.some(u => 'access_token' in u)).toBe(false)
  })

  it('reports an error (not a crash) when the key cannot decrypt', async () => {
    const enc = encryptToken(TOKEN)
    process.env.PLAID_TOKEN_KEY = randomBytes(32).toString('base64')
    const svc = fakeService()
    const res = await syncPlaidItem(svc.client, item(enc))
    expect(res.error).toMatch(/decrypt/)
    expect(seenTokens).toHaveLength(0)
  })
})
