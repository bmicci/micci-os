// Server-side loaders for the dashboard's freshness dots and weekly KPIs.
// Read-only: a handful of small "newest timestamp" queries plus the
// check-in rows and a few weeks of transactions. The math is in
// freshness.ts and weeklyKpis.ts.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { HealthDailyRow } from './health/overview'
import type { TxnRow } from './finance/txnAggregate'
import { shiftDay } from './health/dates'
import { weekStart } from './weeklyKpis'
import { isCheckedIn } from './today'
import type { FreshnessInputs } from './freshness'
import { APPLE_ACCOUNT_NAME } from './finance/appleCard'

async function newestValue(supabase: SupabaseClient, table: string, column: string): Promise<string | null> {
  const { data, error } = await supabase.from(table).select(column)
    .not(column, 'is', null)
    .order(column, { ascending: false })
    .limit(1)
  if (error) {
    console.warn(`[freshness] ${table}.${column}:`, error.message)
    return null
  }
  const row = ((data as unknown as Record<string, unknown>[] | null)?.[0]) ?? null
  return row ? String(row[column]) : null
}

/** Newest Apple Card transaction date (statement import), or null before the first import. */
export async function newestAppleTxn(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.from('transactions').select('transaction_date')
    .eq('account_name', APPLE_ACCOUNT_NAME)
    .order('transaction_date', { ascending: false })
    .limit(1)
  if (error) {
    console.warn('[freshness] apple card:', error.message)
    return null
  }
  const d = (data as { transaction_date: string | null }[] | null)?.[0]?.transaction_date
  return d ? String(d).slice(0, 10) : null
}

/** Last day with a real check-in (rows can exist with every field empty). */
export function lastCheckinDay(daily: HealthDailyRow[], today: string): string | null {
  return daily
    .filter(r => r.day <= today && isCheckedIn(r))
    .map(r => r.day)
    .sort()
    .at(-1) ?? null
}

/**
 * Everything the freshness dots need except brief dates and check-ins,
 * which the pages already load. Pass the service client: plaid_items and
 * health tables are service-role only.
 */
export async function loadFreshnessTimestamps(
  supabase: SupabaseClient | null,
): Promise<Omit<FreshnessInputs, 'briefDates' | 'lastCheckin'>> {
  if (!supabase) return { bankSyncs: [], pricesAt: null, debtsAt: null, tasksAt: null, appleAt: null }
  const [plaidRes, pricesAt, debtsAt, tasksAt, appleAt] = await Promise.all([
    // Only the sync columns: never select access_token here.
    supabase.from('plaid_items').select('last_synced_at, status').neq('status', 'removed'),
    newestValue(supabase, 'portfolio_positions', 'updated_at'),
    newestValue(supabase, 'debt_accounts', 'updated_at'),
    newestValue(supabase, 'action_items', 'updated_at'),
    newestAppleTxn(supabase),
  ])
  const bankSyncs = ((plaidRes.data ?? []) as { last_synced_at: string | null }[]).map(r => r.last_synced_at)
  return { bankSyncs, pricesAt, debtsAt, tasksAt, appleAt }
}

/** Check-in rows for the KPI window (service-role only table). */
export async function loadDailyRows(supabase: SupabaseClient | null, since: string): Promise<HealthDailyRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase.from('health_daily').select('*').gte('day', since).order('day', { ascending: true })
  if (error) {
    console.warn('[weeklyKpis] health_daily:', error.message)
    return []
  }
  return (data ?? []) as HealthDailyRow[]
}

/** Transactions from `since` on, paged past the 1,000-row cap. Null on error. */
export async function loadKpiTxns(supabase: SupabaseClient | null, since: string): Promise<TxnRow[] | null> {
  if (!supabase) return null
  const rows: TxnRow[] = []
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await supabase.from('transactions')
      .select('transaction_date, amount, category, merchant')
      .gte('transaction_date', since)
      .order('transaction_date', { ascending: true })
      .range(from, from + 999)
    if (error) {
      console.warn('[weeklyKpis] transactions:', error.message)
      return null
    }
    rows.push(...((data ?? []) as TxnRow[]))
    if (!data || data.length < 1000) break
  }
  return rows.filter(r => /^\d{4}-\d{2}-\d{2}/.test(String(r.transaction_date)))
}

/** First day (Monday) of a `weeks`-week KPI window ending this week. */
export function kpiWindowStart(today: string, weeks: number): string {
  return shiftDay(weekStart(today), -7 * (weeks - 1))
}
