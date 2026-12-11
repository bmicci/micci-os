import Link from 'next/link'
import { getFinancialData } from '@/lib/financial-data-service'
import { createServiceClient } from '@/lib/supabase/service'
import type { DbPortfolioPosition, DbPortfolioTarget } from '@/types/database'
import type { RunwayProjection } from '@/lib/financial-data'
import TabContainer from '@/components/financial/TabContainer'
import BriefHeadlineCard from '@/components/briefs/BriefHeadlineCard'
import { createClient } from '@/lib/supabase/server'
import { chicagoToday, loadBriefHeadlines } from '@/lib/briefsOverview'
import { requireOwnerPage } from '@/lib/supabase/require-user'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Financial — Micci OS' }

const HELOC_CLOSE = new Date('2026-03-19')
const LIFE_INS_DEADLINE = new Date('2026-04-19')

function getBannerState(runway: RunwayProjection) {
  const now = new Date()
  const helocClosed = now >= HELOC_CLOSE

  if (!helocClosed) {
    return {
      badge: 'EXIT DATE: MARCH 19, 2026',
      badgeColor: 'rgba(239,68,68,0.2)',
      badgeText: '#ef4444',
      days: Math.ceil((HELOC_CLOSE.getTime() - now.getTime()) / 86400000),
      daysLabel: 'days until HELOC must close',
      daysColor: '#ef4444',
    }
  }

  const daysToLifeIns = Math.ceil((LIFE_INS_DEADLINE.getTime() - now.getTime()) / 86400000)
  if (daysToLifeIns > 0) {
    return {
      badge: 'POST-JPMC · HELOC CLOSED',
      badgeColor: 'rgba(34,197,94,0.2)',
      badgeText: '#22c55e',
      days: daysToLifeIns,
      daysLabel: 'days until life insurance port deadline',
      daysColor: '#f59e0b',
    }
  }

  // Accepted job: the numbers that matter become the dip until the first
  // check (low point) and the monthly surplus after it.
  const emp = runway.employment
  if (emp) {
    const fmt$ = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString('en-US')}`
    const fmtDay = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    const surplus = emp.monthlySurplus
    const surplusTxt = `${surplus >= 0 ? '+' : '−'}${fmt$(surplus)}/mo after`
    const signed$ = (n: number) => `${n < 0 ? '−' : ''}${fmt$(n)}`
    // A few days below $0 before pay catches up: a gap to bridge, not a cash-out.
    const gap = runway.shortfall
    if (gap) {
      return {
        badge: `${emp.employer.toUpperCase()} · CASH GAP ${fmtDay(gap.startDate).toUpperCase()}`,
        badgeColor: 'rgba(245,158,11,0.2)',
        badgeText: '#f59e0b',
        days: gap.days,
        daysLabel: `days short · lowest ${signed$(gap.deepestCash)} on ${fmtDay(gap.deepestDate)} · back above $0 ${fmtDay(gap.recoveredDate)} · ${surplusTxt}`,
        daysColor: '#f59e0b',
      }
    }
    if (emp.daysUntilFirstCheck > 0) {
      return {
        badge: `${emp.employer.toUpperCase()} · FIRST CHECK ${fmtDay(emp.firstPayday).toUpperCase()}`,
        badgeColor: 'rgba(34,197,94,0.2)',
        badgeText: '#22c55e',
        days: emp.daysUntilFirstCheck,
        daysLabel: `days to first check (${fmt$(emp.netPerCheck)} net) · low point ≈ ${signed$(emp.lowPointCash)} on ${fmtDay(emp.lowPointDate)} · ${surplusTxt}`,
        daysColor: emp.lowPointCash < 2000 ? '#ef4444' : emp.lowPointCash < 5000 ? '#f59e0b' : '#22c55e',
      }
    }
    return {
      badge: `${emp.employer.toUpperCase()} · EMPLOYED`,
      badgeColor: 'rgba(34,197,94,0.2)',
      badgeText: '#22c55e',
      days: null,
      daysLabel: `${fmt$(emp.netPerCheck)} net per check · ${surplus >= 0 ? 'surplus' : 'shortfall'} ${fmt$(surplus)}/mo vs real spend`,
      daysColor: surplus >= 0 ? '#22c55e' : '#ef4444',
    }
  }

  // Back-to-green mode: the number that matters from every tab is the cash
  // runway, so it lives in the header (not buried in the Cash Flow tab).
  if (runway.cashOutDate) {
    const days = Math.ceil((new Date(runway.cashOutDate + 'T00:00:00').getTime() - now.getTime()) / 86400000)
    const cashOutLabel = new Date(runway.cashOutDate + 'T00:00:00')
      .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    return {
      badge: 'BACK TO GREEN',
      badgeColor: 'rgba(59,130,246,0.2)',
      badgeText: '#3b82f6',
      days: Math.max(days, 0),
      daysLabel: `days of cash runway · cash-out ≈ ${cashOutLabel}`,
      daysColor: days < 60 ? '#ef4444' : days < 120 ? '#f59e0b' : '#3b82f6',
    }
  }

  return {
    badge: 'BACK TO GREEN',
    badgeColor: 'rgba(59,130,246,0.2)',
    badgeText: '#3b82f6',
    days: null,
    daysLabel: 'Cash-flow positive — no cash-out date in projection',
    daysColor: 'var(--text-secondary)',
  }
}

// Burn, runway, and subscriptions all derive from imported transactions —
// they silently drift as the data ages, so surface it instead of letting a
// stale month masquerade as current.
const STALE_AFTER_DAYS = 21

// Investments live INSIDE the Investments tab — the portfolio data is
// fetched here and handed down, so there's no link-out to a separate page.
async function fetchPortfolio() {
  const supabase = createServiceClient()
  if (!supabase) return { positions: [], targets: [] }
  const [pos, tgt] = await Promise.all([
    supabase.from('portfolio_positions').select('*').order('current_value', { ascending: false }),
    supabase.from('portfolio_targets').select('*').order('target_pct', { ascending: false }),
  ])
  return {
    positions: (pos.data ?? []) as DbPortfolioPosition[],
    targets: (tgt.data ?? []) as DbPortfolioTarget[],
  }
}

export default async function FinancialPage() {
  await requireOwnerPage()
  const today = chicagoToday()
  const [data, portfolioData, briefs] = await Promise.all([
    getFinancialData(),
    fetchPortfolio(),
    loadBriefHeadlines(createServiceClient(), null, today).catch(() => []),
  ])
  const moneyBrief = briefs.find(b => b.tab === 'money')
  const banner = getBannerState(data.runwayProjection)
  const newestTxn = data.burnAnalysis.hasData ? data.burnAnalysis.windowEnd : null
  const staleDays = newestTxn
    ? Math.floor((Date.now() - new Date(newestTxn + 'T00:00:00').getTime()) / 86400000)
    : null
  const isStale = staleDays != null && staleDays > STALE_AFTER_DAYS

  return (
    <div className="flex flex-col min-h-full">
      {/* Header */}
      <header
        className="shrink-0 px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
        style={{
          background: 'var(--bg-elevated)',
          borderBottom: '1px solid var(--glass-line)',
        }}
      >
        <div>
          <div className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full mb-1.5"
            style={{ background: banner.badgeColor, color: banner.badgeText }}>
            {banner.badge}
          </div>
          {isStale && (
            <Link
              href="/import"
              className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full mb-1.5 ml-2 hover:opacity-80 transition-opacity"
              style={{ background: 'rgba(245,158,11,0.2)', color: '#f59e0b', textDecoration: 'none' }}
            >
              ⚠ DATA {staleDays}D OLD — SYNC BANKS →
            </Link>
          )}
          <h1 className="text-lg font-bold gradient-text">Financial Master Plan 2026</h1>
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Brandon Micci · 9-Module Strategy
          </p>
          {data.burnAnalysis.hasData && (
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)', opacity: 0.8 }}>
              Burn &amp; runway derived from {data.burnAnalysis.txnCount.toLocaleString()} transactions
              · {data.burnAnalysis.windowStart} → {data.burnAnalysis.windowEnd}
            </p>
          )}
        </div>
        <div className="text-right">
          {banner.days !== null ? (
            <div className="text-xl font-extrabold" style={{ color: banner.daysColor }}>
              {banner.days}
            </div>
          ) : null}
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {banner.daysLabel}
          </div>
        </div>
      </header>

      {moneyBrief?.headline && (
        <div className="px-4 sm:px-6 pt-4">
          <BriefHeadlineCard brief={moneyBrief} today={today} />
        </div>
      )}

      {/* Tabbed Dashboard */}
      <TabContainer data={data} positions={portfolioData.positions} targets={portfolioData.targets} />
    </div>
  )
}
