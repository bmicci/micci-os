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
import CashCard from '@/components/dashboard/CashCard'
import ScenicBackdrop from '@/components/dashboard/ScenicBackdrop'
import { nextPayday } from '@/lib/today'
import { chicagoClock, goalsByArea, greeting, habitStreaks, todayList, weekStrip, yearNumbers } from '@/lib/dashboard/life'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Command Center — Micci OS' }

// ═══════════════════════════════════════════════════════════════════════════
// Command Center — the front door. Everything derives from TODAY and live
// data (rule: time never freezes). No hardcoded dates, no frozen headers.
//   Jan 2027 scenic look: one blurred, dimmed photo behind clear frosted
//   cards (ScenicBackdrop, .dash-scenic in globals.css), one font with big
//   numbers and small muted labels, and one status accent (--dash-status).
//   First screen, five pieces:
//     greeting + one-sentence quick add · Cash (liquid, how long it lasts,
//     payday, surplus, HELOC, portfolio, what needs a look) · Today
//     (tickable) · Check-in (energy + habits, writes the day's check-in) ·
//     Next two weeks
//   More, a scroll away: briefs, money by month, the year in numbers, this
//   week's KPIs, current role, up next, section pulses, source freshness.
//   Writes go through the existing APIs; logic in src/lib/dashboard/.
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
  const burn = runwayProjection.phase === 'post-cliff' ? runwayProjection.postCliffMonthlyBurn : runwayProjection.preCliffMonthlyBurn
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

  // ── Derived: the Cash card (first screen) ──
  const dayShort = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const payday = nextPayday(emp ?? null, todayCT)
  const shortfall = runwayProjection.shortfall
  const runwayLine = shortfall
    ? `Dips to −${fmtRound(Math.abs(shortfall.deepestCash))} for ${shortfall.days} days from ${dayShort(shortfall.startDate)}`
    : cashOut
      ? `Lasts to ${cashOut.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at −${fmtRound(Math.max(burn, 0))} a month`
      : emp
        ? `Your ${emp.employer} pay covers spending`
        : 'No cash-out date in view'
  const runwayAttention = !!shortfall || (cashOut != null && runwayMonths < 3)
  const cashStats = [
    payday
      ? { label: `Next payday · ${fmtRound(payday.netPerCheck)}`, value: payday.daysAway === 0 ? 'Today' : dayShort(payday.date) }
      : { label: 'Net burn / mo', value: `−${fmtRound(Math.max(burn, 0))}` },
    emp
      ? { label: `Monthly ${emp.monthlySurplus >= 0 ? 'surplus' : 'shortfall'}`, value: `${emp.monthlySurplus >= 0 ? '+' : '−'}${fmtRound(Math.abs(emp.monthlySurplus))}`, attention: emp.monthlySurplus < 0 }
      : { label: 'Liquid in savings', value: fmtRound(assets.savings) },
    { label: 'HELOC left', value: fmtK(helocLeft) },
    portfolio
      ? { label: 'Portfolio today', value: `${portfolio.dayChange >= 0 ? '▲' : '▼'} ${fmtRound(Math.abs(portfolio.dayChange))}` }
      : { label: 'Portfolio', value: '—' },
  ]
  const cashNotes = [
    ...(isStale ? [{ text: `Bank data is ${staleDays} days old. Re-import`, href: '/import' }] : []),
    ...(pastExpiryPromos.length > 0 ? [{ text: `${pastExpiryPromos.length} promo${pastExpiryPromos.length > 1 ? 's' : ''} past expiry. Confirm paid`, href: '/financial' }] : []),
    ...upcomingPromos.filter(p => daysUntil(p.expires) <= 21).map(p => ({ text: `${p.name.replace(/—.*/, '').trim()} promo ends ${dayShort(p.expires)} · ${fmtK(p.balance)}`, href: '/financial' })),
    ...(zombies.length > 0 ? [{ text: `${zombies.length} subscription${zombies.length > 1 ? 's' : ''} worth a look · ${fmtRound(zombieMonthly)}/mo`, href: '/financial' }] : []),
  ]

  return (
    <div className="dash-scenic px-4 sm:px-6 md:px-10 py-7 md:py-12 max-w-[1240px]">
      <ScenicBackdrop />

      {/* ── Greeting + quick add — derived from today, never frozen ── */}
      <section className="mb-8 md:mb-10">
        <p className="text-[var(--text-secondary)] text-[14px] mb-1">
          {today.toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric' })}
        </p>
        <h1 className="text-[40px] md:text-[56px] font-semibold tracking-tight text-[var(--text-primary)] leading-[1.05] mb-5">{greeting(clock.hour)}</h1>
        <QuickAdd today={todayCT} />
      </section>

      {/* ── First screen: cash, today, check-in, next two weeks ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        <CashCard
          liquid={fmtRound(liquid)}
          runwayLine={runwayLine}
          runwayAttention={runwayAttention}
          stats={cashStats}
          notes={cashNotes}
          freshness={<FreshnessDot f={fresh.bank} />}
        />
        <div className="lg:col-span-2">
          <TodayCard
            rows={todayRows}
            protocols={protocolsToday.map(p => ({ name: p.name, dosage: p.dosage ?? null, time: p.time_of_day ?? null }))}
            nowLabel={nowLabel}
            nowMinutes={clock.hour * 60 + clock.minute}
            freshness={<FreshnessDot f={fresh.tasks} />}
          />
        </div>
        <CheckinCard today={todayCT} habits={habits} energy={energyToday} freshness={<FreshnessDot f={fresh.checkin} />} />
        <div className="lg:col-span-2">
          <WeekStrip days={strip} />
        </div>
      </div>

      {/* ── More: a scroll away ── */}
      <section className="mt-12 md:mt-16 space-y-5">
        <h2 className="text-[13px] font-medium text-[var(--text-secondary)]">More</h2>

        {/* This morning — every brief's headline, links into /briefs */}
        {briefHeadlines.some(h => h.date) && (
          <div>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-[12px] font-medium text-[var(--text-muted)] flex items-center gap-2">This morning <FreshnessDot f={fresh.briefs} /></h3>
              <Link href="/briefs" className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-cyan)]">All briefs →</Link>
            </div>
            <MorningOverview headlines={briefHeadlines} today={todayCT} compact />
          </div>
        )}

        {/* Money this month + the year in numbers */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          <div className="lg:col-span-2 glass-card p-6 flex flex-col">
            <h3 className="text-[13px] font-medium text-[var(--text-secondary)] mb-4 flex items-center gap-2"><ArrowLeftRight size={15} strokeWidth={2} /> Money by month <FreshnessDot f={fresh.bank} /></h3>
            <div className="flex items-end gap-[6px] h-[84px]">
              {flows.map(f => (
                <div key={f.month} className="flex-1 h-full flex items-end gap-[3px]" title={`${f.month}: in ${fmtRound(f.income)} / out ${fmtRound(f.spend)}`}>
                  <div className="flex-1 rounded-t" style={{ height: `${(f.income / maxFlow) * 100}%`, background: 'rgba(242,245,255,0.8)', minHeight: 2 }} />
                  <div className="flex-1 rounded-t" style={{ height: `${(f.spend / maxFlow) * 100}%`, background: 'rgba(242,245,255,0.3)', minHeight: 2 }} />
                </div>
              ))}
            </div>
            <div className="flex gap-8 mt-5">
              <div>
                <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)]">{fmtRound(burnAnalysis.hasData ? burnAnalysis.monthlyIncome : 0)}</div>
                <div className="text-[11.5px] text-[var(--text-muted)]">In / mo <span className="inline-block w-[8px] h-[8px] rounded-sm ml-1 align-middle" style={{ background: 'rgba(242,245,255,0.8)' }} /></div>
              </div>
              <div>
                <div className="text-[20px] font-semibold tabular-nums text-[var(--text-primary)]">{fmtRound(burnAnalysis.hasData ? burnAnalysis.monthlyOutflow : 0)}</div>
                <div className="text-[11.5px] text-[var(--text-muted)]">Out / mo <span className="inline-block w-[8px] h-[8px] rounded-sm ml-1 align-middle" style={{ background: 'rgba(242,245,255,0.3)' }} /></div>
              </div>
            </div>
          </div>
          <YearCard numbers={year} areas={areas} />
        </div>

        {/* This week — the /today rows rolled up, vs last week */}
        <WeeklyKpiCard weeks={kpiWeeks} freshness={fresh.checkin} />

        {/* Current role — replaces the job-search pipeline */}
        {role && <RoleCard role={role} />}

        {/* Up Next: bills, promo cliffs, due actions */}
        <div className="glass-card p-6">
          <UpNextRail items={upcoming} limit={8} compact headerExtra={<FreshnessDot f={fresh.debts} />} />
        </div>

        {/* Section pulses */}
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
              border: `1px solid ${overdueActions > 0 ? 'rgba(251,191,36,0.45)' : 'rgba(255,255,255,0.1)'}`,
              background: overdueActions > 0 ? 'rgba(251,191,36,0.08)' : 'rgba(255,255,255,0.03)',
              color: overdueActions > 0 ? 'var(--dash-status)' : 'var(--text-secondary)',
            }}>
            <ClipboardList size={12} strokeWidth={2} className="inline mr-1 -mt-0.5" /> Actions · <b style={{ color: overdueActions > 0 ? 'var(--dash-status)' : 'var(--text-primary)' }}>{overdueActions > 0 ? `${overdueActions} overdue` : `${openActions.length} open`}</b>
          </Link>
        </div>

        {/* How current each source is — dots repeat on the cards above */}
        <FreshnessStrip map={fresh} />
      </section>
    </div>
  )
}
