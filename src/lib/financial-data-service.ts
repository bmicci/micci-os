// Financial Data Service
// Fetches from Supabase with graceful per-table fallback to hardcoded data.
// All Supabase row shapes are mapped to component-facing types here —
// zero changes needed in any component or chart file.

import { plannedCashEvents, type PropertyTaxPlan } from './finance/cashEvents'
import { applyCheckingPlan, parseCheckingPlan, planScenarios } from './finance/checkingPlan'
import { createServiceClient } from './supabase/service'
import { debtPaymentLines, livingLines } from './finance/cashflowPlan'
import { liveSpendCategories, computeBurn, applySpendExclusions, type BurnAnalysis, parseSpendExclusions, fetchAllTxns, monthlyFlows, computeRunwayProjection, type TxnRow } from './finance/txnAggregate'
import { detectRecurring } from './finance/recurring'
import { checkSubscriptions, findBlindSpots } from './finance/subscriptionChecker'
import { computeUpcoming } from './finance/upcoming'
import { activeOffer, offerPaycheck, parseOffers } from './finance/jobIncome'
import { reviewPromoExpiry } from './finance/due'
import { overlayLiveDebts, currentLiveAccounts, LIVE_QUERY_MAX_AGE_DAYS, type LiveAccountRow, type LiveLiabilityRow } from './finance/liveDebts'
import type {
  DbDebtAccount,
  DbFinancialModule,
  DbSubscription,
  DbBudgetCategory,
  DbBill,
  DbBurnRateItem,
  DbPromoDeadline,
  DbTaxSnapshot,
  DbWealthScenario,
  DbFinancialSetting,
} from './supabase/types'
import {
  type FinancialData,
  type DebtAccount,
  type FinancialModule,
  type Subscription,
  type EssentialBill,
  type SpendingCategory,
  type Bill,
  type BurnRateItem,
  type PromoDeadline,
  type TaxSnapshot,
  type WealthScenario,
  type ActionItem,
  type TopAction,
  type IncomeBridge,
  type SpendingSummary,
  type SubscriptionSummary,
  type PropertyTaxConfig,
  type Assets,
  type PortfolioSnapshot,
  type InvestmentData,
  type InvestmentAccount,
  type TaxLot,
  type InvestmentTransaction,
  EMPTY_INVESTMENT_DATA,
  getAllData,
  deriveHelocAccounts,
  computeHelocKPIs,
  computeWaterfall,
  HELOC_RATE,
  MODULES,
  DEADLINES,
  ACTION_ITEMS,
  PROMOS,
  BILLS,
  BURN_RATE,
  WEALTH_SCENARIOS,
  TOP_ACTIONS,
  TAX_SNAPSHOT,
  SPENDING_CATEGORIES,
  INCOME_BRIDGE,
  SPENDING_SUMMARY,
  SUBSCRIPTION_SUMMARY,
  PROPERTY_TAX,
  ASSETS as ASSETS_FALLBACK,
} from './financial-data'

// ── Mappers ──────────────────────────────────────────────────────────────────

function mapAccountType(dbType: string): DebtAccount['category'] {
  const map: Record<string, DebtAccount['category']> = {
    credit_card: 'Credit Card',
    loan: 'Personal Loan',
    mortgage: 'Mortgage',
    heloc: 'HELOC',
    line_of_credit: 'Personal Loan',
    other: 'Personal Loan',
  }
  return map[dbType] ?? 'Personal Loan'
}

// Keyword order matters: promo notes often say "pay from HELOC", so keep/promo
// checks must win before the bare 'roll' check.
function mapDecision(notes: string | null, rate: number): DebtAccount['decision'] {
  if (notes) {
    const lower = notes.toLowerCase()
    if (lower.includes('keep') || lower.includes('do not roll')) return 'keep'
    if (lower.includes('promo') || lower.includes('0%') || lower.includes('hold') || lower.includes('pay by') || lower.includes('pay from heloc')) return 'promo'
    if (lower.includes('roll')) return 'roll'
  }
  if (rate === 0) return 'promo'
  if (rate > HELOC_RATE) return 'roll'
  return 'keep'
}

function mapDebtAccount(row: DbDebtAccount): DebtAccount {
  const rate = Number(row.interest_rate ?? 0)
  return {
    name: row.name,
    balance: Number(row.balance),
    rate,
    min: row.minimum_payment != null ? Number(row.minimum_payment) : null,
    decision: mapDecision(row.notes, rate),
    category: mapAccountType(row.account_type),
    ...(/paid in full each month/i.test(row.notes ?? '') ? { payInFull: true } : {}),
  }
}

function mapModuleStatus(dbStatus: string): FinancialModule['status'] {
  const map: Record<string, FinancialModule['status']> = {
    complete: 'done',
    in_progress: 'progress',
    not_started: 'pending',
    active: 'progress',
  }
  return map[dbStatus] ?? 'pending'
}

function mapFinancialModule(row: DbFinancialModule, index: number): FinancialModule {
  const fallback = MODULES.find(m => m.name === row.name) ?? MODULES[index]
  return {
    id: index + 1,
    supabaseId: row.id,
    name: row.name,
    status: mapModuleStatus(row.status),
    pct: row.progress,
    desc: row.description ?? fallback?.desc ?? '',
    docsHave: row.details?.docsHave?.length ? row.details.docsHave : (fallback?.docsHave ?? []),
    docsMissing: row.details?.docsMissing?.length ? row.details.docsMissing : (fallback?.docsMissing ?? []),
    actions: row.details?.actions?.length ? row.details.actions : (fallback?.actions ?? []),
  }
}

function mapToSubscription(row: DbSubscription): Subscription {
  return {
    name: row.name,
    mo: Number(row.amount),
    reason: row.notes ?? '',
  }
}

function mapToEssentialBill(row: DbSubscription): EssentialBill {
  const mo = Number(row.amount)
  return {
    name: row.name,
    mo,
    yr: Math.round(mo * 12 * 100) / 100,
    note: row.notes ?? '',
  }
}

function mapBudgetCategory(row: DbBudgetCategory): SpendingCategory {
  return {
    cat: row.name,
    monthly: Number(row.monthly_actual ?? 0),
    annual: Number(row.annual_actual ?? 0),
    survival: Number(row.survival_budget ?? 0),
    pct: Number(row.pct_of_total ?? 0),
    color: row.color ?? '#64748b',
  }
}

function mapBill(row: DbBill): Bill {
  return {
    date: row.due_date,
    payee: row.payee,
    amount: Number(row.amount),
    type: row.bill_type,
    status: row.status,
    note: row.note ?? '',
  }
}

function mapBurnRateItem(row: DbBurnRateItem): BurnRateItem {
  return {
    label: row.label,
    current: Number(row.current_amount),
    survival: Number(row.survival_amount),
    note: row.note ?? '',
  }
}

function mapPromoDeadline(row: DbPromoDeadline): PromoDeadline {
  return {
    id: row.id,
    name: row.name,
    balance: Number(row.balance),
    expires: row.expires,
    risk: row.deferred_interest != null ? Number(row.deferred_interest) : null,
    acct: row.account_name,
    note: row.note ?? '',
  }
}

function mapTaxSnapshot(row: DbTaxSnapshot): TaxSnapshot {
  return {
    w2Income: Number(row.w2_income),
    federalWithheld: Number(row.federal_withheld),
    scenarioA: {
      label: row.scenario_a_label,
      owed: Number(row.scenario_a_owed),
      note: row.scenario_a_note ?? '',
    },
    scenarioB: {
      label: row.scenario_b_label,
      owed: Number(row.scenario_b_owed),
      note: row.scenario_b_note ?? '',
    },
    keyItems: Array.isArray(row.key_items) ? row.key_items : [],
    filingDeadline: row.filing_deadline,
    caveat: row.caveat ?? '',
    propertyTaxDetails: Array.isArray(row.property_tax_details) ? row.property_tax_details : [],
  }
}

function mapWealthScenario(row: DbWealthScenario): WealthScenario {
  return {
    name: row.name,
    pmt: Number(row.annual_savings),
    r: Number(row.return_rate),
    color: row.color,
    label: row.label ?? '',
  }
}

function mapIncomeBridge(val: Record<string, unknown>): IncomeBridge {
  return {
    liquidCash: Number(val.liquid_cash ?? 0),
    marchPaychecks: Number(val.march_paychecks ?? 0),
    severanceEstimate: Number(val.severance_estimate ?? 0),
    familyBridge: Number(val.family_bridge ?? 0),
    consultingMonthlyNet: Number(val.consulting_monthly_net ?? 0),
    targetSalary: Number(val.target_salary ?? 0),
    targetTotalComp: Number(val.target_total_comp ?? 0),
    monthlyOutflow: Number(val.monthly_outflow ?? 0),
    newJobMonthlyNet: Number(val.new_job_monthly_net ?? 0),
    benefitsEndDate: val.benefits_end_date != null ? String(val.benefits_end_date) : null,
  }
}

function mapSpendingSummary(val: Record<string, unknown>): SpendingSummary {
  return {
    totalAnnualCC: Number(val.total_annual_cc ?? 0),
    totalMonthlyAvg: Number(val.total_monthly_avg ?? 0),
    totalTransactions: Number(val.total_transactions ?? 0),
    topCategory: String(val.top_category ?? ''),
    topCategoryAmount: Number(val.top_category_amount ?? 0),
    topCategoryPct: Number(val.top_category_pct ?? 0),
    survivalMonthly: Number(val.survival_monthly ?? 0),
    cardsAnalyzed: String(val.cards_analyzed ?? ''),
  }
}

function mapSubscriptionSummary(val: Record<string, unknown>): SubscriptionSummary {
  return {
    totalRecurringMerchants: Number(val.total_recurring_merchants ?? 0),
    keepTotalMonthly: Number(val.keep_total_monthly ?? 0),
    keepCount: Number(val.keep_count ?? 0),
  }
}

function mapPropertyTax(val: Record<string, unknown>): PropertyTaxConfig {
  return {
    address: String(val.address ?? ''),
    assessedValue: Number(val.assessed_value ?? 850000),
    protestTarget: Number(val.protest_target ?? 750000),
    annualTotal: Number(val.annual_total ?? 0),
    monthlyBudget: Number(val.monthly_budget ?? 0),
    protestSavingsEstimate: Number(val.protest_savings_estimate ?? 0),
    protestDeadline: String(val.protest_deadline ?? ''),
    taxesPaid: Boolean(val.taxes_paid ?? false),
  }
}

function mapAssets(val: Record<string, unknown>): Assets {
  return {
    home: Number(val.home ?? 850000),
    retirement: Number(val.retirement ?? 0),
    brokerage: Number(val.brokerage ?? 0),
    cash: Number(val.cash ?? 0),
    savings: Number(val.savings ?? 0),
    vehicles: Number(val.vehicles ?? 0),
  }
}

// Canonical module order — matches M1–M9 numbering
const MODULE_ORDER: Record<string, number> = {
  'Spending Analysis': 1,
  'Subscription Audit': 2,
  'Tax Prep': 3,
  'Debt Inventory & HELOC': 4,
  '401(k) Review': 5,
  'Property Tax Protest (DCAD)': 6,
  'IRS Balance Resolution': 7,
  'Savings & Wealth Plan': 8,
  'Estate Planning': 9,
}

// Helper to get a setting by key from the settings array
function getSetting(settings: DbFinancialSetting[] | null, key: string): unknown | null {
  if (!settings) return null
  const row = settings.find(s => s.key === key)
  return row?.value ?? null
}

// ── Investment mappers ────────────────────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapInvestmentAccount(row: any): InvestmentAccount {
  return {
    id: row.id,
    accountName: row.account_name ?? '',
    accountNumber: row.account_number ?? '',
    accountType: row.account_type ?? 'Brokerage',
    institution: row.institution ?? 'Chase',
    totalValue: Number(row.total_value ?? 0),
    totalCost: Number(row.total_cost ?? 0),
    unrealizedGL: Number(row.unrealized_gl ?? 0),
    asOfDate: row.as_of_date ?? null,
  }
}

function mapTaxLot(row: any): TaxLot {
  return {
    id: row.id,
    ticker: row.ticker ?? '',
    cusip: row.cusip ?? null,
    description: row.description ?? null,
    assetClass: row.asset_class ?? null,
    assetStrategy: row.asset_strategy ?? null,
    quantity: Number(row.quantity ?? 0),
    price: row.price != null ? Number(row.price) : null,
    value: row.value != null ? Number(row.value) : null,
    cost: row.cost != null ? Number(row.cost) : null,
    originalCost: row.original_cost != null ? Number(row.original_cost) : null,
    unitCost: row.unit_cost != null ? Number(row.unit_cost) : null,
    unrealizedGL: row.unrealized_gl != null ? Number(row.unrealized_gl) : null,
    unrealizedGLPct: row.unrealized_gl_pct != null ? Number(row.unrealized_gl_pct) : null,
    acquisitionDate: row.acquisition_date ?? null,
    taxTerm: row.tax_term ?? null,
    daysHeld: row.days_held != null ? Number(row.days_held) : null,
    daysUntilLong: row.days_until_long != null ? Number(row.days_until_long) : null,
    estAnnualIncome: row.est_annual_income != null ? Number(row.est_annual_income) : null,
    asOfDate: row.as_of_date ?? null,
  }
}

function mapInvestmentTxn(row: any): InvestmentTransaction {
  return {
    id: row.id,
    tradeDate: row.trade_date ?? '',
    postDate: row.post_date ?? null,
    settlementDate: row.settlement_date ?? null,
    transactionType: row.transaction_type ?? '',
    description: row.description ?? null,
    ticker: row.ticker ?? null,
    cusip: row.cusip ?? null,
    securityType: row.security_type ?? null,
    price: row.price != null ? Number(row.price) : null,
    quantity: row.quantity != null ? Number(row.quantity) : null,
    amount: row.amount != null ? Number(row.amount) : null,
    income: row.income != null ? Number(row.income) : null,
    glShort: row.gl_short != null ? Number(row.gl_short) : null,
    glLong: row.gl_long != null ? Number(row.gl_long) : null,
    tranCode: row.tran_code ?? null,
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ── Main fetch ────────────────────────────────────────────────────────────────

export async function getFinancialData(): Promise<FinancialData> {
  const supabase = createServiceClient()

  if (!supabase) {
    console.warn('[financial-data-service] No Supabase client — using hardcoded data')
    return getAllData()
  }

  try {
    const [
      debtsRes,
      modulesRes,
      subsRes,
      budgetRes,
      billsRes,
      burnRes,
      promosRes,
      taxRes,
      wealthRes,
      settingsRes,
      invAccountsRes,
      taxLotsRes,
      invTxnsRes,
      txnsRes,
      portfolioRes,
      actionRowsRes,
      historyRes,
      liveAcctRes,
      liveLiabRes,
    ] = await Promise.all([
      supabase
        .from('debt_accounts')
        .select('*')
        .gt('balance', 0)
        .order('balance', { ascending: true }),
      supabase.from('financial_modules').select('*'),
      supabase.from('subscriptions').select('*').eq('is_active', true),
      supabase.from('budget_categories').select('*').order('pct_of_total', { ascending: false }),
      supabase.from('bills').select('*').eq('is_active', true),
      supabase.from('burn_rate_items').select('*').order('sort_order', { ascending: true }),
      supabase.from('promo_deadlines').select('*').order('expires', { ascending: true }),
      supabase.from('tax_snapshots').select('*').order('tax_year', { ascending: false }).limit(1),
      supabase.from('wealth_scenarios').select('*').order('sort_order', { ascending: true }),
      supabase.from('financial_settings').select('*'),
      supabase.from('investment_accounts').select('*').order('total_value', { ascending: false }),
      supabase.from('tax_lots').select('*').order('value', { ascending: false }),
      supabase.from('investment_transactions').select('*').order('trade_date', { ascending: false }),
      fetchAllTxns(supabase),
      supabase.from('portfolio_positions').select('ticker, shares, current_value, cost_basis, day_change, day_change_pct, updated_at'),
      supabase.from('action_items').select('*').order('due_date', { ascending: true, nullsFirst: false }),
      supabase.from('portfolio_history').select('snapshot_date, total_value').order('snapshot_date', { ascending: true }).limit(60),
      // Bank-synced balances (Plaid, daily) + card/loan terms for the live debt overlay
      // (imported statements such as Apple Card stay current longer; rows
      // switched off by hand never count)
      supabase.from('accounts').select('name, type, institution, balance, updated_at')
        .or('is_active.is.null,is_active.eq.true')
        .gte('updated_at', new Date(Date.now() - LIVE_QUERY_MAX_AGE_DAYS * 86_400_000).toISOString()),
      supabase.from('plaid_liabilities').select('account_name, minimum_payment, interest_rate, aprs'),
    ])

    const fallback = getAllData()

    // ── Debt accounts ────────────────────────────────────────────
    // Live where the bank reports it (Plaid), manual otherwise — with the
    // manual balance kept alongside when they disagree (no silent overwrite).
    const manualDebts = (debtsRes.data ?? []) as DbDebtAccount[]
    const liveAccounts = currentLiveAccounts((liveAcctRes.data ?? []) as LiveAccountRow[])
    const debts: DebtAccount[] =
      manualDebts.length > 0 || liveAccounts.length > 0
        ? overlayLiveDebts(
            manualDebts.map(r => ({ debt: mapDebtAccount(r), updatedAt: r.updated_at })),
            liveAccounts,
            (liveLiabRes.data ?? []) as LiveLiabilityRow[],
            ((promosRes.data ?? []) as DbPromoDeadline[]).filter(p => p.status === 'active'),
            mapDecision,
          )
        : fallback.debts

    // ── Modules (sorted M1–M9) ───────────────────────────────────
    const modules: FinancialModule[] =
      modulesRes.data && modulesRes.data.length > 0
        ? [...modulesRes.data]
            .sort((a, b) => (MODULE_ORDER[a.name] ?? 99) - (MODULE_ORDER[b.name] ?? 99))
            .map(mapFinancialModule)
        : fallback.modules

    // ── Subscriptions (split by action) ──────────────────────────
    const allSubs = subsRes.data as DbSubscription[] | null
    const cancelSubs: Subscription[] =
      allSubs && allSubs.length > 0
        ? allSubs.filter(s => s.action === 'cancel').map(mapToSubscription)
        : fallback.cancelSubs
    const reviewSubs: Subscription[] =
      allSubs && allSubs.length > 0
        ? allSubs.filter(s => s.action === 'review').map(mapToSubscription)
        : fallback.reviewSubs
    const essentialBills: EssentialBill[] =
      allSubs && allSubs.length > 0
        ? allSubs.filter(s => s.action === 'essential').map(mapToEssentialBill)
        : fallback.essentialBills

    // ── Spending categories ──────────────────────────────────────
    // Prefer LIVE data computed from imported transactions (trailing 12 months).
    // Fall back to the budget_categories table, then hardcoded defaults.
    const txns: TxnRow[] = txnsRes
    const since12mo = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)
    const liveCats = txns.length > 0 ? liveSpendCategories(txns, since12mo) : []
    const spendingCategories: SpendingCategory[] =
      liveCats.length > 0
        ? liveCats
        : budgetRes.data && budgetRes.data.length > 0
          ? (budgetRes.data as DbBudgetCategory[]).map(mapBudgetCategory)
          : SPENDING_CATEGORIES

    // ── Bills ────────────────────────────────────────────────────
    const bills: Bill[] =
      billsRes.data && billsRes.data.length > 0
        ? (billsRes.data as DbBill[]).map(mapBill)
        : BILLS

    // ── Burn rate ────────────────────────────────────────────────
    const burnRate: BurnRateItem[] =
      burnRes.data && burnRes.data.length > 0
        ? (burnRes.data as DbBurnRateItem[]).map(mapBurnRateItem)
        : BURN_RATE

    // ── Promo deadlines ──────────────────────────────────────────
    const promos: PromoDeadline[] =
      promosRes.data && promosRes.data.length > 0
        // Paid/closed promos stay in the table as history (never deleted)
        // but drop out of deadlines, totals and "next up".
        ? (promosRes.data as DbPromoDeadline[]).filter(p => p.status !== 'paid' && p.status !== 'closed')
            .map(mapPromoDeadline)
            // Past expiry + still active = unresolved: surface it red with
            // the live card balance as evidence, never auto-close.
            .map(p => ({ ...p, ...reviewPromoExpiry(p, liveAccounts) }))
        : PROMOS

    // ── Tax snapshot (most recent year) ──────────────────────────
    const taxSnapshot: TaxSnapshot =
      taxRes.data && taxRes.data.length > 0
        ? mapTaxSnapshot(taxRes.data[0] as DbTaxSnapshot)
        : TAX_SNAPSHOT

    // ── Wealth scenarios ─────────────────────────────────────────
    const wealthScenarios: WealthScenario[] =
      wealthRes.data && wealthRes.data.length > 0
        ? (wealthRes.data as DbWealthScenario[]).map(mapWealthScenario)
        : WEALTH_SCENARIOS

    // ── Financial settings (JSONB) ───────────────────────────────
    const settings = settingsRes.data as DbFinancialSetting[] | null

    // Action items: prefer the trackable action_items table; fall back to the
    // legacy settings JSONB, then hardcoded defaults.
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const actionRows = (actionRowsRes.data ?? []) as any[]
    const actionItems: ActionItem[] = actionRows.length > 0
      ? actionRows.map(r => ({
          id: r.id,
          title: r.title,
          detail: r.detail ?? '',
          priority: (r.priority ?? 'amber') as ActionItem['priority'],
          dueDate: r.due_date ?? null,
          amount: r.amount != null ? Number(r.amount) : null,
          status: (r.status ?? 'active') as ActionItem['status'],
          completedAt: r.completed_at ?? null,
          category: (r.category ?? 'finance') as string,
        }))
      : (() => {
          const raw = getSetting(settings, 'action_items')
          return Array.isArray(raw) ? (raw as ActionItem[]) : ACTION_ITEMS
        })()
    /* eslint-enable @typescript-eslint/no-explicit-any */

    const topActionsRaw = getSetting(settings, 'top_actions')
    const topActions: TopAction[] =
      Array.isArray(topActionsRaw) ? topActionsRaw as TopAction[] : TOP_ACTIONS

    const incomeBridgeRaw = getSetting(settings, 'income_bridge')
    const incomeBridge: IncomeBridge =
      incomeBridgeRaw && typeof incomeBridgeRaw === 'object'
        ? mapIncomeBridge(incomeBridgeRaw as Record<string, unknown>)
        : INCOME_BRIDGE

    const spendingSummaryRaw = getSetting(settings, 'spending_summary')
    const spendingSummary: SpendingSummary =
      spendingSummaryRaw && typeof spendingSummaryRaw === 'object'
        ? mapSpendingSummary(spendingSummaryRaw as Record<string, unknown>)
        : SPENDING_SUMMARY

    const subscriptionSummaryRaw = getSetting(settings, 'subscription_summary')
    const subscriptionSummary: SubscriptionSummary =
      subscriptionSummaryRaw && typeof subscriptionSummaryRaw === 'object'
        ? mapSubscriptionSummary(subscriptionSummaryRaw as Record<string, unknown>)
        : SUBSCRIPTION_SUMMARY

    const propertyTaxRaw = getSetting(settings, 'property_tax')
    const propertyTax: PropertyTaxConfig =
      propertyTaxRaw && typeof propertyTaxRaw === 'object'
        ? mapPropertyTax(propertyTaxRaw as Record<string, unknown>)
        : PROPERTY_TAX

    const assetsRaw = getSetting(settings, 'assets')
    const assetsBase: Assets =
      assetsRaw && typeof assetsRaw === 'object'
        ? mapAssets(assetsRaw as Record<string, unknown>)
        : ASSETS_FALLBACK

    // Retirement DERIVES from the live tracker: sum of portfolio_positions
    // (IRA, price-refreshed) + manual employer-plan supplement (until that
    // account's positions are imported). Falls back to the stored figure
    // only when the tracker has no positions.
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const posRows = (portfolioRes.data ?? []) as any[]
    const portfolioSum = posRows.reduce((s, r) => s + Number(r.current_value ?? 0), 0)
    const portfolioCost = posRows.reduce((s, r) => s + Number(r.cost_basis ?? 0), 0)
    const portfolioUpdated = posRows.reduce<string | null>(
      (m, r) => (r.updated_at && (!m || r.updated_at > m) ? r.updated_at : m), null)
    /* eslint-enable @typescript-eslint/no-explicit-any */
    const employerSupplement = Number(
      (assetsRaw as Record<string, unknown> | null)?.retirement_employer ?? 0,
    )
    // Home: prefer owner-set market value over DCAD assessed for net worth
    const homeMarket = Number((assetsRaw as Record<string, unknown> | null)?.home_market ?? 0)
    const assets: Assets = {
      ...assetsBase,
      ...(portfolioSum > 0 ? { retirement: Math.round(portfolioSum + employerSupplement) } : {}),
      ...(homeMarket > 0 ? { home: homeMarket } : {}),
    }

    const portfolio: PortfolioSnapshot | null = portfolioSum > 0
      ? {
          value: Math.round(portfolioSum * 100) / 100,
          cost: Math.round(portfolioCost * 100) / 100,
          gl: Math.round((portfolioSum - portfolioCost) * 100) / 100,
          glPct: portfolioCost > 0 ? Math.round(((portfolioSum - portfolioCost) / portfolioCost) * 1000) / 10 : 0,
          updatedAt: portfolioUpdated,
          employerSupplement,
          positions: (() => {
            const sorted = [...posRows]
              .map(r => ({ label: String(r.ticker ?? '?'), value: Number(r.current_value ?? 0) }))
              .filter(pos => pos.value > 0)
              .sort((a, b) => b.value - a.value)
            const top = sorted.slice(0, 6)
            const rest = sorted.slice(6).reduce((s2, pos) => s2 + pos.value, 0)
            return rest > 0 ? [...top, { label: 'Other', value: Math.round(rest) }] : top
          })(),
          ...(() => {
            /* eslint-disable @typescript-eslint/no-explicit-any */
            const dayChange = posRows.reduce(
              (s2, r: any) => s2 + Number(r.day_change ?? 0) * Number(r.shares ?? 0), 0)
            const movers = posRows
              .filter((r: any) => r.day_change_pct != null && String(r.ticker ?? '') !== 'CASH')
              .map((r: any) => ({
                ticker: String(r.ticker),
                pct: Math.round(Number(r.day_change_pct) * 100) / 100,
                amt: Math.round(Number(r.day_change ?? 0) * Number(r.shares ?? 0) * 100) / 100,
              }))
              .sort((a: any, b: any) => Math.abs(b.pct) - Math.abs(a.pct))
            const history = ((historyRes.data ?? []) as any[]).map(h => ({
              date: String(h.snapshot_date),
              value: Number(h.total_value ?? 0),
            }))
            /* eslint-enable @typescript-eslint/no-explicit-any */
            const prevTotal = portfolioSum - dayChange
            return {
              dayChange: Math.round(dayChange * 100) / 100,
              dayChangePct: prevTotal > 0 ? Math.round((dayChange / prevTotal) * 1000) / 10 : 0,
              movers,
              history,
            }
          })(),
        }
      : null

    const flows = monthlyFlows(txns, 6)

    // ── Live recurring charges (replaces the frozen 2025 audit list) ──
    // The 2025 audit's cancel list still matters: an active recurring
    // merchant matching it is flagged as a zombie (decided to cancel,
    // still being charged).
    const cancelNames = (allSubs ?? []).filter(s => s.action === 'cancel').map(s => s.name)
    const recurring = detectRecurring(txns, cancelNames.length > 0 ? cancelNames : fallback.cancelSubs.map(s => s.name))
    const subscriptionCheck = checkSubscriptions(
      recurring,
      (allSubs ?? []).map(s => ({ name: s.name, action: s.action, notes: s.notes })),
      { blindSpots: findBlindSpots(txns) },
    )

    // ── Investment data ───────────────────────────────────────────
    const investments: InvestmentData =
      invAccountsRes.data && invAccountsRes.data.length > 0
        ? {
            accounts: invAccountsRes.data.map(mapInvestmentAccount),
            taxLots: taxLotsRes.data ? taxLotsRes.data.map(mapTaxLot) : [],
            transactions: invTxnsRes.data ? invTxnsRes.data.map(mapInvestmentTxn) : [],
          }
        : EMPTY_INVESTMENT_DATA

    if (invAccountsRes.error) console.warn('[financial-data-service] investment_accounts:', invAccountsRes.error.message)
    if (taxLotsRes.error) console.warn('[financial-data-service] tax_lots:', taxLotsRes.error.message)
    if (invTxnsRes.error) console.warn('[financial-data-service] investment_transactions:', invTxnsRes.error.message)

    // ── Derive HELOC data from live debts ────────────────────────
    const helocAccounts = deriveHelocAccounts(debts)
    const helocKPIs = computeHelocKPIs(debts)
    const waterfallData = computeWaterfall(helocKPIs)

    // ── Real burn rate from transactions (recent 90d spend vs steady income) ──
    // Income = current recurring (unemployment), NOT tx-derived — tx income
    // includes one-time severance that would understate the true burn.
    const steadyIncome = incomeBridge.consultingMonthlyNet > 0
      ? incomeBridge.consultingMonthlyNet
      : incomeBridge.newJobMonthlyNet
    // One-off charges and ended bills are skipped in the forward average only
    const spendExclusions = parseSpendExclusions(getSetting(settings, 'spend_exclusions'))
    const burnRaw = computeBurn(applySpendExclusions(txns, spendExclusions), steadyIncome, 90)
    // What actually leaves checking each month: living spend (the Debt Service
    // category swapped for the debt list) + every debt minimum — HELOC, family
    // loan and card minimums are paid by transfer and never appear as spend.
    const livingSpend = livingLines(burnRaw.byCategory).reduce((s, l) => s + l.amount, 0)
    const debtPayments = debtPaymentLines(debts).reduce((s, l) => s + l.amount, 0)
    const burnAnalysis: BurnAnalysis = burnRaw.hasData
      ? {
          ...burnRaw,
          livingSpend: Math.round(livingSpend),
          debtPayments: Math.round(debtPayments),
          monthlyOutflow: Math.round(livingSpend + debtPayments),
          monthlyNetBurn: Math.round(livingSpend + debtPayments - steadyIncome),
        }
      : burnRaw

    // Real spend supersedes the manual monthlyOutflow estimate everywhere
    // downstream (Overview cash buffer, runway boxes, etc.)
    const incomeBridgeFinal: IncomeBridge = burnAnalysis.hasData
      ? { ...incomeBridge, monthlyOutflow: burnAnalysis.monthlyOutflow }
      : incomeBridge

    // ── Cliff-aware runway: walks forward day by day so a confirmed income
    // cutoff (e.g. TWC benefits exhausting) actually changes the cash-out
    // date, instead of assuming today's burn rate holds forever ──
    // Job offers live in financial_settings.job_offers; an accepted one
    // feeds real paychecks (net, first checks pre-SS-cap) into the walk.
    const offers = parseOffers(getSetting(settings, 'job_offers')).map(offerPaycheck)
    const accepted = activeOffer(offers.map(o => o.offer))
    const acceptedPay = accepted ? offers.find(o => o.offer.id === accepted.id) ?? null : null
    // An itemized checking plan (financial_settings.checking_plan, kept in step
    // with Brandon's Checking Cash Flow doc) replaces the estimates while it covers.
    const todayIsoRunway = new Date().toISOString().slice(0, 10)
    const checkingPlan = parseCheckingPlan(getSetting(settings, 'checking_plan'))
    const runwayPlan = applyCheckingPlan(
      checkingPlan,
      // Dated one-time events: planned property-tax payment, promo payoffs due soon,
      // and hand-entered events (financial_settings.planned_cash_events)
      plannedCashEvents(promos, debts, propertyTaxRaw as PropertyTaxPlan | null, todayIsoRunway, 90,
        getSetting(settings, 'planned_cash_events')),
      todayIsoRunway,
    )
    const runwayProjection = computeRunwayProjection(
      assets.cash + assets.savings,
      burnAnalysis.hasData ? burnAnalysis.monthlyOutflow : incomeBridgeFinal.monthlyOutflow,
      steadyIncome,
      incomeBridgeFinal.benefitsEndDate,
      new Date(),
      acceptedPay ? {
        employer: acceptedPay.offer.employer,
        firstPayday: acceptedPay.offer.firstPayday,
        periodDays: acceptedPay.periodDays,
        payFrequency: acceptedPay.offer.payFrequency,
        netPerCheck: acceptedPay.netPerCheckEarly,
        monthlyNet: acceptedPay.monthlyNetAvg,
      } : null,
      runwayPlan.events,
      runwayPlan.ledger,
    )
    // What-ifs the plan leaves out (late refund, car, trade-in, Citi extra,
    // Christmas money, the real paycheck): listed, never counted in the runway.
    if (checkingPlan && runwayProjection.checkingPlan) {
      runwayProjection.checkingPlan.scenarios = planScenarios(
        checkingPlan,
        runwayProjection.checkingPlan,
        acceptedPay?.netSource === 'actual' ? acceptedPay.netPerCheckEarly : null,
      )
    }

    // ── Deadlines (already in Supabase — fetched via API route) ──
    // The DeadlineTimeline component fetches via /api/finance/deadlines
    // We pass the hardcoded fallback here for getAllData() compat
    const deadlines = DEADLINES

    // Log warnings for any failed fetches
    if (debtsRes.error) console.warn('[financial-data-service] debt_accounts:', debtsRes.error.message)
    if (modulesRes.error) console.warn('[financial-data-service] financial_modules:', modulesRes.error.message)
    if (subsRes.error) console.warn('[financial-data-service] subscriptions:', subsRes.error.message)
    if (budgetRes.error) console.warn('[financial-data-service] budget_categories:', budgetRes.error.message)
    if (billsRes.error) console.warn('[financial-data-service] bills:', billsRes.error.message)
    if (burnRes.error) console.warn('[financial-data-service] burn_rate_items:', burnRes.error.message)
    if (promosRes.error) console.warn('[financial-data-service] promo_deadlines:', promosRes.error.message)
    if (taxRes.error) console.warn('[financial-data-service] tax_snapshots:', taxRes.error.message)
    if (wealthRes.error) console.warn('[financial-data-service] wealth_scenarios:', wealthRes.error.message)
    if (settingsRes.error) console.warn('[financial-data-service] financial_settings:', settingsRes.error.message)

    return {
      debts,
      modules,
      cancelSubs,
      reviewSubs,
      essentialBills,
      spendingCategories,
      bills,
      burnRate,
      promos,
      taxSnapshot,
      wealthScenarios,
      actionItems,
      topActions,
      incomeBridge: incomeBridgeFinal,
      spendingSummary,
      subscriptionSummary,
      propertyTax,
      assets,
      deadlines,
      helocAccounts,
      helocKPIs,
      waterfallData,
      investments,
      burnAnalysis,
      runwayProjection,
      offers,
      portfolio,
      monthlyFlows: flows,
      recurring,
      subscriptionCheck,
      upcoming: computeUpcoming(recurring, promos, actionItems),
    }
  } catch (err) {
    console.error('[financial-data-service] Unexpected error, falling back:', err)
    return getAllData()
  }
}
