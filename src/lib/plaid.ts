// ───────────────────────────────────────────────────────────────────────────
// Plaid bank auto-sync (Phase 4) — server-only.
//
// Replaces the monthly CSV export ritual: connected accounts sync their
// transactions into the SAME `transactions` table the CSV importer feeds,
// with the same sign convention (+ = spend, − = money in — Plaid's own
// convention, so amounts map 1:1) and the same canonical categories, so
// burn, runway, spend charts, and recurring detection all update with
// zero changes downstream.
//
// Requires env vars (see .env.example): PLAID_CLIENT_ID, PLAID_SECRET,
// PLAID_ENV (sandbox | production). All routes degrade to a clear
// "not configured" message when absent.
//
// Dedup strategy: rows carry Plaid's stable transaction id
// (transactions.plaid_txn_id, unique) so modified/removed events apply
// cleanly. NOTE: Plaid rows and CSV rows use different account_name
// strings, so the cross-source dedup key won't match — once an account
// is connected via Plaid, stop CSV-importing that same account.
// ───────────────────────────────────────────────────────────────────────────

import { Configuration, PlaidApi, PlaidEnvironments, type Transaction as PlaidTransaction } from 'plaid'
import { syncStatements } from '@/lib/statements'
import { decryptToken, encryptToken, needsEncryption } from '@/lib/plaidTokens'

export function plaidConfigured(): boolean {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET)
}

export function getPlaidClient(): PlaidApi {
  const env = process.env.PLAID_ENV === 'production' ? 'production' : 'sandbox'
  return new PlaidApi(
    new Configuration({
      basePath: PlaidEnvironments[env],
      baseOptions: {
        headers: {
          'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID!,
          'PLAID-SECRET': process.env.PLAID_SECRET!,
        },
      },
    }),
  )
}

// Plaid personal_finance_category.primary → the app's canonical categories
// (must stay aligned with canonCategory() in lib/finance/txnAggregate.ts).
const PLAID_CATEGORY_MAP: Record<string, string> = {
  INCOME: 'Income',
  TRANSFER_IN: 'Transfer',
  TRANSFER_OUT: 'Transfer',
  LOAN_PAYMENTS: 'Debt Service',
  BANK_FEES: 'Fees & Adjustments',
  ENTERTAINMENT: 'Entertainment',
  FOOD_AND_DRINK: 'Food & Dining',
  GENERAL_MERCHANDISE: 'Shopping',
  HOME_IMPROVEMENT: 'Shopping',
  MEDICAL: 'Health & Wellness',
  PERSONAL_CARE: 'Personal',
  GENERAL_SERVICES: 'Business Services',
  GOVERNMENT_AND_NON_PROFIT: 'Other',
  TRANSPORTATION: 'Transportation',
  TRAVEL: 'Travel',
  RENT_AND_UTILITIES: 'Bills & Utilities',
}

function mapCategory(txn: PlaidTransaction): string {
  const pfc = txn.personal_finance_category
  if (pfc?.detailed === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') return 'Card Payment'
  return (pfc?.primary && PLAID_CATEGORY_MAP[pfc.primary]) || 'Other'
}

export interface DbPlaidItem {
  id: string
  user_id: string
  item_id: string
  access_token: string
  institution_name: string | null
  sync_cursor: string | null
  account_map: Record<string, string>
  status: string
  last_synced_at: string | null
  last_error: string | null
  statements_refreshed_at?: string | null
  product_status?: Record<string, string> | null
}

export interface SyncResult {
  institution: string
  added: number
  modified: number
  removed: number
  error?: string
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Classify a Plaid product error into a status we can show (not a failure). */
function productErrorStatus(err: unknown): string {
  const code: string | undefined = (err as any)?.response?.data?.error_code
  if (!code) return 'error'
  if (code === 'ADDITIONAL_CONSENT_REQUIRED' || code === 'PRODUCT_NOT_ENABLED' || code === 'INVALID_PRODUCT') return 'not_consented'
  if (code === 'PRODUCTS_NOT_SUPPORTED' || code === 'NO_LIABILITY_ACCOUNTS' || code === 'NO_INVESTMENT_ACCOUNTS' || code === 'NO_INVESTMENT_AUTH_ACCOUNTS') return 'unsupported'
  if (code === 'PRODUCT_NOT_READY') return 'pending'
  return `error:${code}`
}

/** Mirror /liabilities/get into plaid_liabilities. Returns a product status. */
async function syncLiabilities(service: any, client: PlaidApi, item: DbPlaidItem): Promise<string> {
  try {
    const { data } = await client.liabilitiesGet({ access_token: item.access_token })
    const balances = new Map(data.accounts.map(a => [a.account_id, a.balances.current ?? null]))
    const name = (id: string) => item.account_map[id] ?? null
    const now = new Date().toISOString()
    const rows: any[] = []
    for (const c of data.liabilities.credit ?? []) {
      if (!c.account_id) continue
      rows.push({
        plaid_account_id: c.account_id, item_id: item.item_id, institution: item.institution_name,
        account_name: name(c.account_id), kind: 'credit',
        current_balance: balances.get(c.account_id) ?? null,
        last_statement_balance: c.last_statement_balance, last_statement_date: c.last_statement_issue_date,
        minimum_payment: c.minimum_payment_amount, next_payment_due_date: c.next_payment_due_date,
        last_payment_amount: c.last_payment_amount, last_payment_date: c.last_payment_date,
        is_overdue: c.is_overdue, interest_rate: null, aprs: c.aprs ?? [], raw: c, updated_at: now,
      })
    }
    for (const m of data.liabilities.mortgage ?? []) {
      rows.push({
        plaid_account_id: m.account_id, item_id: item.item_id, institution: item.institution_name,
        account_name: name(m.account_id), kind: 'mortgage',
        current_balance: balances.get(m.account_id) ?? null,
        last_statement_balance: null, last_statement_date: null,
        minimum_payment: m.next_monthly_payment, next_payment_due_date: m.next_payment_due_date,
        last_payment_amount: m.last_payment_amount, last_payment_date: m.last_payment_date,
        is_overdue: m.past_due_amount != null && m.past_due_amount > 0,
        interest_rate: m.interest_rate?.percentage ?? null, aprs: [], raw: m, updated_at: now,
      })
    }
    for (const st of data.liabilities.student ?? []) {
      if (!st.account_id) continue
      rows.push({
        plaid_account_id: st.account_id, item_id: item.item_id, institution: item.institution_name,
        account_name: name(st.account_id), kind: 'student',
        current_balance: balances.get(st.account_id) ?? null,
        last_statement_balance: st.last_statement_balance, last_statement_date: st.last_statement_issue_date,
        minimum_payment: st.minimum_payment_amount, next_payment_due_date: st.next_payment_due_date,
        last_payment_amount: st.last_payment_amount, last_payment_date: st.last_payment_date,
        is_overdue: st.is_overdue, interest_rate: st.interest_rate_percentage, aprs: [], raw: st, updated_at: now,
      })
    }
    if (rows.length) {
      const { error } = await service.from('plaid_liabilities').upsert(rows, { onConflict: 'plaid_account_id' })
      if (error) return `error:${error.message.slice(0, 60)}`
    }
    return rows.length ? 'ok' : 'unsupported'
  } catch (err) {
    return productErrorStatus(err)
  }
}

/** Mirror /investments/holdings/get into plaid_holdings. Returns a product status. */
async function syncHoldings(service: any, client: PlaidApi, item: DbPlaidItem): Promise<string> {
  try {
    const { data } = await client.investmentsHoldingsGet({ access_token: item.access_token })
    const securities = new Map(data.securities.map(s => [s.security_id, s]))
    const now = new Date().toISOString()
    const rows = data.holdings.map(h => {
      const sec = securities.get(h.security_id)
      return {
        plaid_account_id: h.account_id, security_id: h.security_id, item_id: item.item_id,
        account_name: item.account_map[h.account_id] ?? null,
        ticker: sec?.ticker_symbol ?? null, name: sec?.name ?? null, security_type: sec?.type ?? null,
        quantity: h.quantity, price: h.institution_price, price_as_of: h.institution_price_as_of ?? null,
        value: h.institution_value, cost_basis: h.cost_basis ?? null, updated_at: now,
      }
    })
    if (rows.length) {
      const { error } = await service.from('plaid_holdings').upsert(rows, { onConflict: 'plaid_account_id,security_id' })
      if (error) return `error:${error.message.slice(0, 60)}`
      // Positions sold since the last sync: the mirror tracks what the
      // broker holds now (history stays in investment transactions/lots).
      await service.from('plaid_holdings').delete().eq('item_id', item.item_id).lt('updated_at', now)
    }
    return rows.length ? 'ok' : 'unsupported'
  } catch (err) {
    return productErrorStatus(err)
  }
}

function toRow(userId: string, txn: PlaidTransaction, accountMap: Record<string, string>) {
  const merchant = txn.merchant_name || txn.name || 'Unknown'
  const category = mapCategory(txn)
  return {
    user_id: userId,
    transaction_date: txn.date,
    date: txn.date, // legacy NOT NULL column — mirror transaction_date
    merchant,
    amount: txn.amount, // Plaid: + = money out, − = money in — same as ours
    category,
    account_name: accountMap[txn.account_id] ?? 'Plaid Account',
    is_income: category === 'Income',
    raw_description: txn.name ?? merchant,
    plaid_txn_id: txn.transaction_id,
  }
}

/**
 * Incrementally sync one connected institution via /transactions/sync.
 * Pending transactions are skipped — they'd churn (amount/name changes)
 * and the dashboard only needs settled reality.
 */
export async function syncPlaidItem(service: any, stored: DbPlaidItem): Promise<SyncResult> {
  const client = getPlaidClient()
  const institution = stored.institution_name ?? 'Bank'
  let added = 0, modified = 0, removed = 0
  let cursor = stored.sync_cursor ?? undefined
  // The rest of the sync works with the decrypted token in memory only.
  let item: DbPlaidItem = stored

  try {
    item = { ...stored, access_token: decryptToken(stored.access_token) }

    // Rows saved before PLAID_TOKEN_KEY existed hold plaintext: encrypt them
    // now. Best-effort — a failed write leaves the old value, which still works.
    if (needsEncryption(stored.access_token)) {
      const { error } = await service.from('plaid_items')
        .update({ access_token: encryptToken(item.access_token) }).eq('id', stored.id)
      if (error) console.warn(`[plaid] could not encrypt token for ${institution}:`, error.message)
    }

    for (;;) {
      const { data } = await client.transactionsSync({
        access_token: item.access_token,
        cursor,
        count: 500,
      })

      // Insert via RPC with ON CONFLICT DO NOTHING (no target): a row can
      // collide on plaid_txn_id OR on transactions_dedup_idx (same-day
      // identical charges, CSV-import overlap) — a plain upsert on one
      // constraint aborts the whole batch when the other one fires.
      const addedRows = data.added.filter(t => !t.pending).map(t => toRow(item.user_id, t, item.account_map))
      if (addedRows.length > 0) {
        const { data: inserted, error } = await service.rpc('plaid_insert_transactions', { rows: addedRows })
        if (error) throw new Error(`insert: ${error.message}`)
        added += inserted ?? addedRows.length
      }

      for (const t of data.modified.filter(t => !t.pending)) {
        const row = toRow(item.user_id, t, item.account_map)
        const { data: upd, error } = await service.from('transactions')
          .update(row).eq('plaid_txn_id', row.plaid_txn_id).select('id')
        if (error) {
          // e.g. the update makes it collide with an existing dedup-key row —
          // one weird row must not kill the whole sync
          console.warn(`[plaid] modify skipped for ${row.plaid_txn_id}:`, error.message)
          continue
        }
        if (!upd || upd.length === 0) {
          // Row was never inserted (skipped as a duplicate originally) — try
          // insert-or-skip rather than failing.
          const { error: insErr } = await service.rpc('plaid_insert_transactions', { rows: [row] })
          if (insErr) console.warn(`[plaid] modify-insert skipped for ${row.plaid_txn_id}:`, insErr.message)
        }
        modified++
      }

      const removedIds = data.removed.map(r => r.transaction_id).filter(Boolean)
      if (removedIds.length > 0) {
        const { error } = await service.from('transactions').delete().in('plaid_txn_id', removedIds)
        if (error) throw new Error(`remove: ${error.message}`)
        removed += removedIds.length
      }

      cursor = data.next_cursor
      if (!data.has_more) break
    }

    await service.from('plaid_items').update({
      sync_cursor: cursor,
      last_synced_at: new Date().toISOString(),
      last_error: null,
      status: 'active',
    }).eq('id', item.id)

    // Auto-update liquid cash: assets.cash previously had to be told to
    // Claude by hand. If this item carries checking accounts, write their
    // combined live balance into the assets setting — the runway
    // projection reads it directly. (Best-effort: a balance hiccup must
    // not fail a successful transaction sync.)
    try {
      const { data: bal } = await client.accountsBalanceGet({ access_token: item.access_token })
      const checking = bal.accounts.filter(a => a.type === 'depository' && a.subtype === 'checking')
      if (checking.length > 0) {
        const cash = checking.reduce((s, a) => s + (a.balances.available ?? a.balances.current ?? 0), 0)
        const { data: row } = await service.from('financial_settings').select('id, value').eq('key', 'assets').single()
        if (row) {
          await service.from('financial_settings').update({
            value: { ...row.value, cash: Math.round(cash * 100) / 100 },
            updated_at: new Date().toISOString(),
          }).eq('id', row.id)
        }
      }

      // Daily per-account balance snapshots. One row per account per day
      // (repeated syncs the same day update in place). Powers the
      // balance_history view and a net-worth trend with zero manual entry.
      // Accounts are registered by display name in the `accounts` table on
      // first sight. Best-effort like the cash update above.
      const today = new Date().toISOString().slice(0, 10)
      for (const a of bal.accounts) {
        const name = item.account_map[a.account_id] ?? `${institution} ${a.name ?? 'Account'}`
        const balance = a.balances.current ?? a.balances.available
        if (balance == null) continue

        let accountId: string | null = null
        const { data: existing } = await service.from('accounts')
          .select('id').eq('name', name).limit(1)
        if (existing && existing.length > 0) {
          accountId = existing[0].id as string
          await service.from('accounts').update({
            balance,
            institution: item.institution_name,
            is_active: true,
            updated_at: new Date().toISOString(),
          }).eq('id', accountId)
        } else {
          const { data: created } = await service.from('accounts').insert({
            name,
            type: a.subtype ?? a.type ?? 'other',
            institution: item.institution_name,
            balance,
          }).select('id').single()
          accountId = (created?.id as string) ?? null
        }
        if (!accountId) continue

        const { data: snap } = await service.from('balance_snapshots')
          .select('id').eq('account_id', accountId).eq('snapshot_date', today).limit(1)
        if (snap && snap.length > 0) {
          await service.from('balance_snapshots').update({ balance }).eq('id', snap[0].id)
        } else {
          await service.from('balance_snapshots').insert({
            user_id: item.user_id,
            account_id: accountId,
            balance,
            snapshot_date: today,
          })
        }
      }
    } catch (err) {
      console.warn('[plaid] balance refresh failed (sync still ok):', err)
    }

    // Liabilities + Investments + Statements: best-effort mirrors for Items that consented
    // (new links request them as optional products; existing Items add them
    // via Link update mode). A product the bank doesn't support or the Item
    // hasn't consented to is recorded, not treated as a failure.
    const productStatus: Record<string, string> = {
      liabilities: await syncLiabilities(service, client, item),
      investments: await syncHoldings(service, client, item),
      // Statement PDFs → private storage; parsed afterwards by the sync route
      // (lib/statements.ts) into findings the user confirms.
      statements: await syncStatements(service, client, item, productErrorStatus),
    }
    // Plaid's API only says "not consented" for a product the bank never
    // offers; Link's PRODUCTS_NOT_SUPPORTED (recorded by /api/plaid/link-event)
    // is the real answer, so keep 'unsupported' instead of reverting it.
    for (const [k, v] of Object.entries(productStatus)) {
      if (v === 'not_consented' && item.product_status?.[k] === 'unsupported') productStatus[k] = 'unsupported'
    }
    await service.from('plaid_items').update({ product_status: productStatus }).eq('id', item.id)

    return { institution, added, modified, removed }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // ITEM_LOGIN_REQUIRED etc. — mark so the UI can prompt a re-link
    await service.from('plaid_items').update({
      last_error: msg,
      status: msg.includes('ITEM_LOGIN_REQUIRED') ? 'login_required' : 'error',
    }).eq('id', item.id)
    return { institution, added, modified, removed, error: msg }
  }
}

/** Sync every active item (optionally scoped to one user). */
export async function syncAllPlaidItems(service: any, userId?: string): Promise<SyncResult[]> {
  let query = service.from('plaid_items').select('*').neq('status', 'disabled')
  if (userId) query = query.eq('user_id', userId)
  const { data: items, error } = await query
  if (error) throw new Error(error.message)

  const results: SyncResult[] = []
  for (const item of (items ?? []) as DbPlaidItem[]) {
    results.push(await syncPlaidItem(service, item))
  }
  return results
}
/* eslint-enable @typescript-eslint/no-explicit-any */
