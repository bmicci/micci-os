import { NextRequest, NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { verifiedOwner } from '@/lib/supabase/require-user'
import {
  APPLE_ACCOUNT_NAME,
  APPLE_ACCOUNT_TYPE,
  APPLE_INSTITUTION,
  APPLE_MAX_FILE_BYTES,
  AppleImportError,
  parseAmount,
  parseAppleStatement,
  shouldUpdateBalance,
  splitNewTxns,
  summarizeApple,
  toTransactionRows,
  type AppleStatement,
  type ExistingTxn,
} from '@/lib/finance/appleCard'

// Apple Card statement import (Apple Card can't link through Plaid).
//   GET  → what's been imported so far (balance, newest transaction, last import)
//   POST → multipart { file, balance?, mode: 'preview' | 'commit' }
// Preview writes nothing. Commit adds the new lines to `transactions`
// (same shape as Plaid rows, re-imports skip what's already there) and
// keeps one "Apple Card" accounts row current for the debt views.

type Service = Awaited<ReturnType<typeof createServiceClient>>

const today = () => new Date().toISOString().slice(0, 10)

async function appleAccount(service: Service) {
  const { data } = await service
    .from('accounts')
    .select('id, balance, updated_at')
    .eq('name', APPLE_ACCOUNT_NAME)
    .eq('institution', APPLE_INSTITUTION)
    .order('created_at', { ascending: true })
    .limit(1)
  return (data?.[0] ?? null) as { id: string; balance: number | null; updated_at: string | null } | null
}

/** Existing Apple Card lines in [from, to], paged past the 1,000-row cap. */
async function existingAppleTxns(service: Service, userId: string, from: string, to: string): Promise<ExistingTxn[]> {
  const out: ExistingTxn[] = []
  const PAGE = 1000
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await service
      .from('transactions')
      .select('transaction_date, amount')
      .eq('user_id', userId)
      .eq('account_name', APPLE_ACCOUNT_NAME)
      .gte('transaction_date', from)
      .lte('transaction_date', to)
      .order('transaction_date', { ascending: true })
      .range(start, start + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as ExistingTxn[]))
    if (!data || data.length < PAGE) return out
  }
}

async function status(service: Service, userId: string) {
  const [acct, newest, lastImport, count] = await Promise.all([
    appleAccount(service),
    service.from('transactions').select('transaction_date')
      .eq('user_id', userId).eq('account_name', APPLE_ACCOUNT_NAME)
      .order('transaction_date', { ascending: false }).limit(1),
    service.from('transactions').select('created_at')
      .eq('user_id', userId).eq('account_name', APPLE_ACCOUNT_NAME)
      .order('created_at', { ascending: false }).limit(1),
    service.from('transactions').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).eq('account_name', APPLE_ACCOUNT_NAME),
  ])
  return {
    balance: acct?.balance ?? null,
    balanceAsOf: acct?.updated_at ? String(acct.updated_at).slice(0, 10) : null,
    throughDate: newest.data?.[0]?.transaction_date ?? null,
    lastImportAt: lastImport.data?.[0]?.created_at ?? null,
    transactionCount: count.count ?? 0,
  }
}

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await verifiedOwner(supabase)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const service = await createServiceClient()
  return NextResponse.json(await status(service, user.id))
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await verifiedOwner(supabase)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!form || !file || typeof file === 'string') {
    return NextResponse.json({ error: 'Choose the file you exported from Wallet.' }, { status: 400 })
  }
  if (file.size > APPLE_MAX_FILE_BYTES) {
    return NextResponse.json({ error: 'That file is larger than an Apple Card export should be (2 MB max).' }, { status: 400 })
  }
  const mode = form.get('mode') === 'commit' ? 'commit' : 'preview'

  let statement: AppleStatement
  try {
    statement = parseAppleStatement(await file.text(), file.name)
  } catch (err) {
    const msg = err instanceof AppleImportError ? err.message : 'Couldn’t read that file.'
    return NextResponse.json({ error: msg }, { status: 400 })
  }
  if (statement.txns.length === 0) {
    return NextResponse.json({ error: 'The file has no transactions.' }, { status: 400 })
  }

  // Balance: the one typed in (Wallet's Card Balance, as of today) wins over the file's.
  const typedRaw = form.get('balance')
  const typed = typeof typedRaw === 'string' && typedRaw.trim() ? parseAmount(typedRaw) : null
  if (typeof typedRaw === 'string' && typedRaw.trim() && (typed === null || typed < 0)) {
    return NextResponse.json({ error: 'Enter the card balance as a positive amount, like 1,234.56.' }, { status: 400 })
  }
  const balance = typed ?? statement.balance
  const balanceAsOf = typed !== null ? today() : statement.balanceAsOf

  const service = await createServiceClient()
  let existing: ExistingTxn[]
  try {
    existing = await existingAppleTxns(service, user.id, statement.periodStart!, statement.periodEnd!)
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
  const { fresh, duplicates } = splitNewTxns(statement.txns, existing)

  const base = {
    format: statement.format,
    periodStart: statement.periodStart,
    periodEnd: statement.periodEnd,
    summary: summarizeApple(statement.txns),
    newCount: fresh.length,
    duplicateCount: duplicates.length,
    unreadable: statement.unreadable,
    balance,
    balanceAsOf,
  }

  if (mode === 'preview') {
    return NextResponse.json({
      ...base,
      mode,
      sample: fresh.slice(0, 8).map(t => ({ date: t.date, merchant: t.merchant, amount: t.amount, category: t.category })),
    })
  }

  // ── Commit ──────────────────────────────────────────────────────────────
  let imported = 0
  const rows = toTransactionRows(user.id, fresh)
  const BATCH = 500
  for (let i = 0; i < rows.length; i += BATCH) {
    const { data, error } = await service.rpc('plaid_insert_transactions', { rows: rows.slice(i, i + BATCH) })
    if (error) {
      return NextResponse.json({ error: `Saved ${imported} of ${rows.length} before an error: ${error.message}` }, { status: 500 })
    }
    imported += Number(data ?? 0)
  }

  let balanceUpdated = false
  if (balance !== null && balanceAsOf) {
    const acct = await appleAccount(service)
    if (!acct || shouldUpdateBalance(acct.updated_at, balanceAsOf)) {
      // updated_at carries the balance's as-of date, so the live debt view
      // and the freshness check age it from the statement, not the upload.
      const asOfIso = balanceAsOf === today() ? new Date().toISOString() : `${balanceAsOf}T12:00:00Z`
      let accountId = acct?.id ?? null
      if (acct) {
        const { error } = await service.from('accounts')
          .update({ balance, updated_at: asOfIso, is_active: true })
          .eq('id', acct.id)
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      } else {
        const { data, error } = await service.from('accounts').insert({
          name: APPLE_ACCOUNT_NAME,
          institution: APPLE_INSTITUTION,
          type: APPLE_ACCOUNT_TYPE,
          balance,
          is_active: true,
          notes: 'Kept current by the Apple Card statement import on /import.',
          updated_at: asOfIso,
        }).select('id').single()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        accountId = data?.id ?? null
      }
      if (accountId) {
        await service.from('balance_snapshots').upsert(
          { user_id: user.id, account_id: accountId, balance, snapshot_date: balanceAsOf },
          { onConflict: 'account_id,snapshot_date' },
        )
      }
      balanceUpdated = true
    }
  }

  return NextResponse.json({
    ...base,
    mode,
    imported,
    // Same-day lines with identical merchant and amount collapse in the
    // table's dedup index, as they do for bank syncs.
    collapsed: fresh.length - imported,
    balanceUpdated,
    status: await status(service, user.id),
  })
}
