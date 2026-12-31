import Link from 'next/link'
import { Wallet, HeartPulse, Gem, Target, ClipboardList, ArrowLeftRight } from 'lucide-react'
import { createServiceClient } from '@/lib/supabase/service'
import { getFinancialData } from '@/lib/financial-data-service'
import { fmtK, HELOC_LIMIT } from '@/lib/financial-data'
import UpNextRail from '@/components/financial/UpNextRail'
import RoleCard from '@/components/dashboard/RoleCard'
import { activeOffer } from '@/lib/finance/jobIncome'
import { roleSummary } from '@/lib/finance/roleSummary'
import MorningOverview from '@/components/briefs/MorningOverview'
import { createClient } from '@/lib/supabase/server'
import { chicagoToday, loadBriefHeadlines } from '@/lib/briefsOverview'
import { daysUntil, dueLabel } from '@/lib/finance/due'
import { requireOwnerPage } from '@/lib/supabase/require-user'
import { computeFreshness } from '@/lib/freshness'
import { kpiWindowStart, lastCheckinDay, loadDailyRows, loadFreshnessTimestamps, loadKpiTxns } from '@/lib/freshnessLoader'
import { weeklyKpis } from '@/lib/weeklyKpis'
import { shiftDay, weekday } from '@/lib/health/dates'
import { FreshnessDot, FreshnessStrip } from '@/components/dashboard/FreshnessDot'
import { WeeklyKpiCard } from '@/components/dashboard/WeeklyKpis'
import QuickAdd from '@/components/dashboard/QuickAdd'
import TodayCard from '@/components/dashboard/TodayCard'
import WeekStrip from '@/components/dashboard/WeekStrip'
import CheckinCard from '@/components/dashboard/CheckinCard'
import YearCard from '@/components/dashboard/YearCard'
import { chicagoClock, goalsByArea, greeting, habitStreaks, todayList, weekStrip, yearNumbers } from '@/lib/dashboard/life'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Command Center — Micci OS' }

// ═══════════════════════════════════════════════════════════════════════════
// Command Center — the front door. Everything derives from TODAY and live
// data (rule: time never freezes). No hardcoded dates, no frozen headers.
//   1. Runway ribbon — the season's headline number
//   2. Today (tickable) + check-in (energy + habits)
//   3. Next two weeks, this morning's briefs, money this month + the year
//   4. Current role — the accepted offer (Schwab), where the job pipeline was
//   5. Section pulses
// Dec 2026 interactive redesign: a greeting with a one-sentence quick add,
// a tickable Today card, a check-in card (energy + habits) that writes the
// day's check-in, a two-week strip and the year in numbers. Writes go
// through the existing APIs; logic in src/lib/dashboard/.
// Each card carries a freshness dot for its data source (src/lib/freshness.ts)
// and "This week" rolls the /today rows up by week (src/lib/weeklyKpis.ts).
// ═══════════════════════════════════════════════════════════════════════════

function fmtRound(n: number): string {
  return '$' + Math.round(n).toLocaleString('en-US')
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function DashboardPage() {
  await requireOwnerPage()
  const supabase = createServiceClient()

  const todayCT = chicagoToday()
  const KPI_WEEKS = 2
  const kpiSince = kpiWindowStart(todayCT, KPI_WEEKS)
  const [data, protocolsRes, goalsRes, perksRes, briefHeadlines, stamps, daily, kpiTxns] = await Promise.all([
    getFinancialData(),
    supabase?.from('hormone_protocols').select('name, dosage, day_of_week, time_of_day, is_active').eq('is_active', true) ?? Promise.resolve({ data: null }),
    supabase?.from('goals').select('section, completed, status, completed_at') ?? Promise.resolve({ data: null }),
    supabase?.from('perk_credits').select('amount, used, used_amount') ?? Promise.resolve({ data: null }),
    loadBriefHeadlines(supabase, await createClient(), todayCT).catch(() => []),
    loadFreshnessTimestamps(supabase).catch(() => ({ bankSyncs: [], pricesAt: null, debtsAt: null, tasksAt: null })),
    // Check-ins: far enough back to find the last logged day, not just the KPI weeks.
    // ...and back to Jan 1 for the year in numbers.
    loadDailyRows(supabase, [shiftDay(todayCT, -120), `${todayCT.slice(0, 4)}-01-01`].sort()[0]).catch(() => []),
    loadKpiTxns(supabase, kpiSince).catch(() => null),
  ])

  // ── Derived: freshness dots + weekly KPIs ──
  const fresh = computeFreshness({
    ...stamps,
    briefDates: briefHeadlines.map(h => h.date),
    lastCheckin: lastCheckinDay(daily, todayCT),
  })
  const kpiWeeks = weeklyKpis({ daily, actions: data.actionItems, txns: kpiTxns }, todayCT, KPI_WEEKS)

  // ── Derived: runway & money ──
  // Cliff-aware: walks day by day so a confirmed income cutoff (e.g. TWC
  // benefits exhausting on a known date) actually moves the cash-out date,
  // instead of assuming today's burn rate holds forever.
  const { burnAnalysis, runwayProjection, assets, portfolio, actionItems, monthlyFlows, promos, debts, recurring, upcoming, offers } = data
  const liquid = assets.cash + assets.savings
  const cashOut = runwayProjection.cashOutDate ? new Date(runwayProjection.cashOutDate + 'T00:00:00') : null
  const runwayMonths = cashOut ? Math.max(0, (cashOut.getTime() - Date.now()) / (30.44 * 86400000)) : Infinity
  const meterPct = runwayMonths === Infinity ? 100 : Math.min(runwayMonths / 12, 1) * 100
  const burn = runwayProjection.phase === 'post-cliff' ? runwayProjection.postCliffMonthlyBurn : runwayProjection.preCliffMonthlyBurn
  const cliffDate = runwayProjection.cliffDate ? new Date(runwayProjection.cliffDate + 'T00:00:00') : null
  const showCliff = cliffDate && runwayProjection.phase === 'pre-cliff'
  const helocBal = debts.find(d => d.category === 'HELOC')?.balance ?? 0
  const helocLeft = HELOC_LIMIT - helocBal

  // ── Derived: today ──
  const today = new Date()
  // Brandon's weekday, not the server's (Vercel runs in UTC).
  const dow = weekday(todayCT)

  const openActions = actionItems.filter(i => (i.status ?? 'active') === 'active')
  const overdueActions = openActions.filter(i => i.dueDate && daysUntil(i.dueDate) < 0).length

  // ── Derived: current role (the accepted offer) ──
  const accepted = activeOffer(offers.map(o => o.offer))
  const acceptedPay = accepted ? offers.find(o => o.offer.id === accepted.id) ?? null : null
  const role = acceptedPay ? roleSummary(acceptedPay, todayCT) : null

  const protocolsToday = ((protocolsRes.data ?? []) as any[]).filter(p => {
    const d = p.day_of_week
    if (!d) return false
    const s = Array.isArray(d) ? d.join(',') : String(d)
    return s.toLowerCase().includes(dow.toLowerCase()) || s.toLowerCase() === 'daily'
  })

  const goalRows = ((goalsRes as any).data ?? []) as { section: string | null; completed: boolean | null; status: string | null; completed_at: string | null }[]
  const goalsCount = (goalsRes as any).data ? goalRows.filter(g => g.status === 'active').length : null

  // ── Derived: interactive life cards ──
  const clock = chicagoClock()
  const nowLabel = new Date().toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })
  const todayRows = todayList(actionItems, todayCT)
  const emp = runwayProjection.employment
  const strip = weekStrip({
    today: todayCT,
    actions: actionItems,
    upcoming,
    firstPayday: emp?.firstPayday ?? null,
    employer: emp?.employer ?? null,
  })
  const habits = habitStreaks(daily, todayCT)
  const energyToday = daily.find(r => r.day === todayCT)?.energy_level ?? null
  const year = yearNumbers({ today: todayCT, actions: actionItems, goals: goalRows, daily })
  const areas = goalsByArea(goalRows)

  const perksUnclaimed = ((perksRes.data ?? []) as any[])
    .filter(p => !p.used)
    .reduce((s, p) => s + (Number(p.amount ?? 0) - Number(p.used_amount ?? 0)), 0)

  // Everything money-side derives from imported transactions — flag when
  // the newest one is old enough that burn/runway are drifting from reality.
  const staleDays = burnAnalysis.hasData
    ? Math.floor((Date.now() - new Date(burnAnalysis.windowEnd + 'T00:00:00').getTime()) / 86400000)
    : null
  const isStale = staleDays != null && staleDays > 21
  const zombies = recurring.active.filter(c => c.zombie)
  const zombieMonthly = zombies.reduce((s, z) => s + z.monthlyCost, 0)

  // ── Derived: money mini-chart ──
  const flows = monthlyFlows.slice(-6)
  const maxFlow = Math.max(...flows.flatMap(f => [f.income, f.spend]), 1)
  const pastExpiryPromos = promos.filter(p => p.balance > 0 && daysUntil(p.expires) < 0)
  const upcomingPromos = [...promos]
    .filter(p => p.balance > 0 && daysUntil(p.expires) >= 0)
    .sort((a, b) => a.expires.localeCompare(b.expires))
    .slice(0, 3)

  return (
    <div className="px-4 sm:px-6 md:px-10 py-6 md:py-8 space-y-5 max-w-[1200px]">

      {/* ── Greeting + quick add — derived from today, never frozen ── */}
      <div className="flex items-start justify-between flex-wrap gap-4 pt-1">
        <div className="flex-1 min-w-0">
          <p className="text-[var(--text-secondary)] text-[13px] mb-0.5">
            {today.toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric' })}
            {' · '}{runwayProjection.employment
              ? (runwayProjection.employment.daysUntilFirstCheck > 0
                  ? `${runwayProjection.employment.employer} · first check ${new Date(runwayProjection.employment.firstPayday + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                  : `${runwayProjection.employment.employer} · back to green`)
              : 'Back to green'}
          </p>
          <h1 className="text-[34px] md:text-[44px] font-semibold tracking-tight text-[var(--text-primary)] leading-[1.1] mb-4">{greeting(clock.hour)}</h1>
          <QuickAdd today={todayCT} />
        </div>
        {portfolio && (
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] flex items-center justify-end gap-1.5">Portfolio today <FreshnessDot f={fresh.prices} /></div>
            <div className="font-mono font-bold text-[15px]" style={{ color: portfolio.dayChange >= 0 ? '#22c55e' : '#ef4444' }}>
              {portfolio.dayChange >= 0 ? '▲' : '▼'} {fmtRound(Math.abs(portfolio.dayChange))} ({portfolio.dayChangePct >= 0 ? '+' : ''}{portfolio.dayChangePct}%)
            </div>
          </div>
        )}
      </div>

      {/* ── How current each source is — dots repeat on the cards below ── */}
      <FreshnessStrip map={fresh} />

      {/* ── 1. Runway ribbon — the season's headline ── */}
      <div className="rounded-xl px-5 py-4 flex items-center gap-6 flex-wrap"
        style={{
          background: 'linear-gradient(90deg, rgba(245,158,11,0.10), rgba(239,68,68,0.05))',
          border: '1px solid rgba(245,158,11,0.35)',
        }}>
        <div>
          <div className="font-mono text-[22px] font-bold" style={{ color: '#f59e0b' }}>
            {runwayMonths === Infinity ? '∞' : `${runwayMonths.toFixed(1)} mo`}
          </div>
          <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)] flex items-center gap-1.5">Cash runway <FreshnessDot f={fresh.bank} /></div>
        </div>
        <div className="flex-1 min-w-[140px] h-2 rounded-full relative" style={{ background: 'rgba(255,255,255,0.08)' }}>
          <div className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${meterPct}%`, background: 'linear-gradient(90deg, #ef4444, #f59e0b)' }} />
        </div>
        {runwayProjection.employment && (() => {
          const emp = runwayProjection.employment
          const day = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          return (
            <>
              {emp.daysUntilFirstCheck > 0 && (
                <div>
                  <div className="font-mono text-[22px] font-bold" style={{ color: '#22c55e' }}>
                    {day(emp.firstPayday)}
                  </div>
                  <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                    First {emp.employer} check · {fmtRound(emp.netPerCheck)} net
                  </div>
                </div>
              )}
              {emp.daysUntilFirstCheck > 0 && (
                <div>
                  <div className="font-mono text-[22px] font-bold" style={{ color: emp.lowPointCash < 5000 ? '#fbbf24' : 'var(--text-primary)' }}>
                    {fmtRound(emp.lowPointCash)}
                  </div>
                  <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                    Cash low point · {day(emp.lowPointDate)}
                  </div>
                </div>
              )}
              <div>
                <div className="font-mono text-[22px] font-bold" style={{ color: emp.monthlySurplus >= 0 ? '#22c55e' : '#ef4444' }}>
                  {emp.monthlySurplus >= 0 ? '+' : '−'}{fmtRound(Math.abs(emp.monthlySurplus))}
                </div>
                <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                  Monthly {emp.monthlySurplus >= 0 ? 'surplus' : 'shortfall'} once paid
                </div>
              </div>
            </>
          )
        })()}
        {runwayProjection.shortfall && (
          <div>
            <div className="font-mono text-[22px] font-bold" style={{ color: '#fbbf24' }}>
              −{fmtRound(Math.abs(runwayProjection.shortfall.deepestCash))}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
              Cash gap · {runwayProjection.shortfall.days}d from {new Date(runwayProjection.shortfall.startDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </div>
          </div>
        )}
        {cashOut && (
          <div>
            <div className="font-mono text-[22px] font-bold text-[var(--text-primary)]">
              {cashOut.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">Est. cash-out</div>
          </div>
        )}
        <div>
          <div className="font-mono text-[22px] font-bold" style={{ color: '#ef4444' }}>
            −{fmtRound(Math.max(burn, 0))}
          </div>
          <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
            Net burn / mo{runwayProjection.phase === 'post-cliff' ? ' (post-benefits)' : ''}
          </div>
        </div>
        {showCliff && (
          <div>
            <div className="font-mono text-[22px] font-bold" style={{ color: '#fbbf24' }}>
              {cliffDate!.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
              Benefits end → burn jumps to {fmtRound(runwayProjection.postCliffMonthlyBurn)}/mo
            </div>
          </div>
        )}
      </div>

      {/* ── 2. Today (tickable) + check-in (energy + habits) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2">
          <TodayCard
            rows={todayRows}
            protocols={protocolsToday.map(p => ({ name: p.name, dosage: p.dosage ?? null, time: p.time_of_day ?? null }))}
            nowLabel={nowLabel}
            nowMinutes={clock.hour * 60 + clock.minute}
            freshness={<FreshnessDot f={fresh.tasks} />}
            footer={
              <div className="flex gap-6 flex-wrap">
                <div>
                  <div className="font-mono text-[15px] font-bold text-[var(--text-primary)]">{fmtRound(liquid)}</div>
                  <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">Liquid</div>
                </div>
                <div>
                  <div className="font-mono text-[15px] font-bold text-[var(--text-primary)]">{portfolio ? fmtK(portfolio.value + portfolio.employerSupplement) : '—'}</div>
                  <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">Portfolio</div>
                </div>
                <div>
                  <div className="font-mono text-[15px] font-bold" style={{ color: overdueActions > 0 ? '#f87171' : 'var(--text-primary)' }}>{overdueActions}</div>
                  <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">Overdue</div>
                </div>
              </div>
            }
          />
        </div>
        <CheckinCard today={todayCT} habits={habits} energy={energyToday} freshness={<FreshnessDot f={fresh.checkin} />} />
      </div>

      {/* ── 3. Next two weeks — tap a day ── */}
      <WeekStrip days={strip} />

      {/* ── This morning — every brief's headline, links into /briefs ── */}
      {briefHeadlines.some(h => h.date) && (
        <section>
          <div className="flex items-baseline justify-between mb-2">
            <h2 className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2">This morning <FreshnessDot f={fresh.briefs} /></h2>
            <Link href="/briefs" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">All briefs →</Link>
          </div>
          <MorningOverview headlines={briefHeadlines} today={todayCT} compact />
        </section>
      )}

      {/* ── Money this month + the year in numbers ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Money — this month */}
        <div className="lg:col-span-2 glass-card p-5 flex flex-col">
          <h3 className="text-[13px] font-bold text-[var(--text-primary)] mb-2 flex items-center gap-2"><ArrowLeftRight size={14} strokeWidth={2} className="text-[var(--accent-cyan)]" /> Money — this month <FreshnessDot f={fresh.bank} /></h3>
          <div className="flex items-end gap-[3px] h-[64px]">
            {flows.map(f => (
              <div key={f.month} className="flex-1 h-full flex items-end gap-[2px]" title={`${f.month}: in ${fmtRound(f.income)} / out ${fmtRound(f.spend)}`}>
                <div className="flex-1 rounded-t" style={{ height: `${(f.income / maxFlow) * 100}%`, background: 'rgba(34,197,94,0.8)', minHeight: 2 }} />
                <div className="flex-1 rounded-t" style={{ height: `${(f.spend / maxFlow) * 100}%`, background: 'rgba(239,68,68,0.65)', minHeight: 2 }} />
              </div>
            ))}
          </div>
          <div className="flex gap-5 mt-3">
            <div>
              <div className="font-mono text-[14px] font-bold" style={{ color: '#22c55e' }}>
                {fmtRound(burnAnalysis.hasData ? burnAnalysis.monthlyIncome : 0)}
              </div>
              <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">In / mo</div>
            </div>
            <div>
              <div className="font-mono text-[14px] font-bold" style={{ color: '#ef4444' }}>
                {fmtRound(burnAnalysis.hasData ? burnAnalysis.monthlyOutflow : 0)}
              </div>
              <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">Out / mo</div>
            </div>
            <div>
              <div className="font-mono text-[14px] font-bold text-[var(--text-primary)]">{fmtK(helocLeft)}</div>
              <div className="text-[9.5px] uppercase tracking-widest text-[var(--text-muted)]">HELOC left</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-auto pt-4">
            {isStale && (
              <Link href="/import"
                className="text-[10.5px] px-2.5 py-1 rounded-full font-semibold"
                style={{ border: '1px solid rgba(245,158,11,0.45)', color: '#f59e0b', background: 'rgba(245,158,11,0.08)' }}>
                ⚠ Data {staleDays}d old — re-import
              </Link>
            )}
            {zombies.length > 0 && (
              <Link href="/financial"
                className="text-[10.5px] px-2.5 py-1 rounded-full font-semibold"
                style={{ border: '1px solid rgba(239,68,68,0.45)', color: '#f87171', background: 'rgba(239,68,68,0.08)' }}>
                🧟 {zombies.length} zombie sub{zombies.length > 1 ? 's' : ''} · {fmtRound(zombieMonthly)}/mo
              </Link>
            )}
            {pastExpiryPromos.length > 0 && (
              <Link href="/financial"
                className="text-[10.5px] px-2.5 py-1 rounded-full font-semibold"
                style={{ border: '1px solid rgba(239,68,68,0.45)', color: '#f87171', background: 'rgba(239,68,68,0.08)' }}>
                ⚠ {pastExpiryPromos.length} promo{pastExpiryPromos.length > 1 ? 's' : ''} past expiry · confirm paid
              </Link>
            )}
            {upcomingPromos.map(p => {
              const d = daysUntil(p.expires)
              return (
                <Link key={p.name} href="/financial"
                  className="text-[10.5px] px-2.5 py-1 rounded-full"
                  style={{
                    border: `1px solid ${d <= 21 ? 'rgba(245,158,11,0.45)' : 'rgba(255,255,255,0.12)'}`,
                    color: d <= 21 ? '#f59e0b' : 'var(--text-secondary)',
                    background: 'rgba(255,255,255,0.03)',
                  }}>
                  <b>{new Date(p.expires + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</b>
                  {' '}{p.name.replace(/—.*/, '').trim()} · {fmtK(p.balance)}
                </Link>
              )
            })}
          </div>
        </div>
        <YearCard numbers={year} areas={areas} />
      </div>

      {/* ── This week — the /today rows rolled up, vs last week ── */}
      <WeeklyKpiCard weeks={kpiWeeks} freshness={fresh.checkin} />

      {/* ── 4. Current role — replaces the job-search pipeline ── */}
      {role && <RoleCard role={role} />}

      {/* ── Up Next: bills, promo cliffs, due actions ── */}
      <div className="glass-card p-5">
        <UpNextRail items={upcoming} limit={8} compact headerExtra={<FreshnessDot f={fresh.debts} />} />
      </div>

      {/* ── 5. Section pulses ── */}
      <div className="flex flex-wrap gap-2.5">
        <Link href="/financial" className="text-[11.5px] px-3 py-1.5 rounded-full hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)', color: 'var(--text-secondary)' }}>
          <Wallet size={12} strokeWidth={2} className="inline mr-1 -mt-0.5" /> Financial · <b className="text-[var(--text-primary)]">live</b>
        </Link>
        <Link href="/health" className="text-[11.5px] px-3 py-1.5 rounded-full hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)', color: 'var(--text-secondary)' }}>
          <HeartPulse size={12} strokeWidth={2} className="inline mr-1 -mt-0.5" /> Health · <b className="text-[var(--text-primary)]">{protocolsToday.length} today</b>
        </Link>
        <Link href="/perks" className="text-[11.5px] px-3 py-1.5 rounded-full hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)', color: 'var(--text-secondary)' }}>
          <Gem size={12} strokeWidth={2} className="inline mr-1 -mt-0.5" /> Perks · <b className="text-[var(--text-primary)]">{fmtRound(perksUnclaimed)} unclaimed</b>
        </Link>
        <Link href="/goals" className="text-[11.5px] px-3 py-1.5 rounded-full hover:bg-white/[0.06] transition-colors"
          style={{ border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)', color: 'var(--text-secondary)' }}>
          <Target size={12} strokeWidth={2} className="inline mr-1 -mt-0.5" /> Goals · <b className="text-[var(--text-primary)]">{goalsCount ?? '—'} active</b>
        </Link>
        <Link href="/tasks" className="text-[11.5px] px-3 py-1.5 rounded-full hover:bg-white/[0.06] transition-colors"
          style={{
            border: `1px solid ${overdueActions > 0 ? 'rgba(239,68,68,0.45)' : 'rgba(255,255,255,0.1)'}`,
            background: overdueActions > 0 ? 'rgba(239,68,68,0.08)' : 'rgba(255,255,255,0.03)',
            color: overdueActions > 0 ? '#f87171' : 'var(--text-secondary)',
          }}>
          <ClipboardList size={12} strokeWidth={2} className="inline mr-1 -mt-0.5" /> Actions · <b style={{ color: overdueActions > 0 ? '#ef4444' : 'var(--text-primary)' }}>{overdueActions > 0 ? `${overdueActions} overdue` : `${openActions.length} open`}</b>
        </Link>
      </div>
    </div>
  )
}
