import CashFlowModel, { type CashFlowLive } from '@/components/financial/simulators/CashFlowModel'
import CheckingPlanCard from '@/components/financial/CheckingPlanCard'
import { getFinancialData } from '@/lib/financial-data-service'
import { createServiceClient } from '@/lib/supabase/service'
import { plannedCashEvents, type PropertyTaxPlan } from '@/lib/finance/cashEvents'
import { debtPaymentLines, livingLines } from '@/lib/finance/cashflowPlan'
import { SS_RATE } from '@/lib/tax/brackets'
import { requireOwnerPage } from '@/lib/supabase/require-user'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Cash Flow Model — Micci OS' }

async function loadEventSettings(): Promise<{ propertyTax: PropertyTaxPlan | null; manual: unknown }> {
  const supabase = createServiceClient()
  if (!supabase) return { propertyTax: null, manual: null }
  const { data } = await supabase.from('financial_settings').select('key, value').in('key', ['property_tax', 'planned_cash_events'])
  const get = (k: string) => data?.find(r => r.key === k)?.value ?? null
  const pt = get('property_tax')
  return { propertyTax: pt && typeof pt === 'object' ? (pt as PropertyTaxPlan) : null, manual: get('planned_cash_events') }
}

export default async function CashFlowPage() {
  await requireOwnerPage()
  const [data, { propertyTax, manual }] = await Promise.all([getFinancialData(), loadEventSettings()])
  const todayIso = new Date().toISOString().slice(0, 10)
  const accepted = data.offers.find(o => o.offer.status === 'accepted') ?? null

  const live: CashFlowLive = {
    todayIso,
    startingCash: Math.round((data.assets.cash + data.assets.savings) * 100) / 100,
    debtLines: debtPaymentLines(data.debts),
    livingLines: livingLines(data.burnAnalysis.byCategory),
    // Property tax, every promo payoff due in the next 12 months, and hand-entered events
    events: plannedCashEvents(data.promos, data.debts, propertyTax, todayIso, 366, manual),
    spendWindow: data.burnAnalysis.hasData
      ? { start: data.burnAnalysis.windowStart, end: data.burnAnalysis.windowEnd, txns: data.burnAnalysis.txnCount }
      : null,
    job: accepted ? {
      employer: accepted.offer.employer,
      firstPayday: accepted.offer.firstPayday,
      payFrequency: accepted.offer.payFrequency,
      netPerCheckEarly: accepted.netPerCheckEarly,
      netIsActual: accepted.netSource === 'actual',
      grossPerCheck: accepted.result.grossPay,
      ssPerCheck: Math.round(accepted.result.grossPay * SS_RATE * 100) / 100,
    } : null,
  }

  return (
    <div className="flex flex-col min-h-full">
      <header className="shrink-0 px-4 md:px-6 py-4" style={{ borderBottom: '1px solid var(--glass-line)' }}>
        <h1 className="text-lg font-bold gradient-text">Monthly Cash Flow</h1>
        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
          Real paydays · live debt payments · living costs from your transactions · property tax and promo payoffs on their dates
        </p>
      </header>
      <div className="flex-1 overflow-y-auto">
        {data.runwayProjection.checkingPlan && (
          <div className="px-4 md:px-6 pt-4">
            <CheckingPlanCard plan={data.runwayProjection.checkingPlan} />
          </div>
        )}
        <CashFlowModel live={live} />
      </div>
    </div>
  )
}
