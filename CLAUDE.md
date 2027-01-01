# MICCI OS — MASTER CONTEXT FOR CLAUDE CODE

Read this first, then **`docs/ROADMAP.md`** (what's next + open issues). For deeper context read `docs/CLAUDE.md`, then the PRDs in `docs/prds/`.

---

## WHAT THIS APP IS

**micci-os** is Brandon Micci's personal life operating system — a working, mature Next.js 16 app (App Router, React 19, TypeScript strict, Tailwind v4) on Supabase (PostgreSQL + pgvector, all tables RLS-protected), deployed to Vercel.

**Owner:** Brandon Micci (brandon.micci@gmail.com)
**Repo:** github.com/bmicci/micci-os
**Supabase project:** ptrcyxqybzqwwkridvze (https://ptrcyxqybzqwwkridvze.supabase.co)

This is NOT a greenfield build. Every section below is built and live. Do not scaffold, re-seed, or re-create things that exist — verify current state before changing anything.

## CURRENT STATE (all routes live under `src/app/(app)/`)

| Route | Section | State |
|---|---|---|
| `/dashboard` | Command center on a scenic backdrop (`ScenicBackdrop`, scoped `.dash-scenic` glass, one status accent `--dash-status`; image from `scripts/generate-dashboard-backdrop.py`). First screen: greeting + one-sentence quick add (parses into chips, saves to `action_items`, Undo), Cash card (liquid, how long it lasts, payday, surplus, HELOC, portfolio, what needs a look), tickable Today card, check-in card (energy slider + habit taps writing `health_checkins`), two-week strip; below under More: briefs, money by month, year in numbers + goals by area (logic in `src/lib/dashboard/`), a freshness dot per card (`src/lib/freshness.ts`) and a This week KPI card (`src/lib/weeklyKpis.ts`) | ✅ live |
| `/today` | Daily log: top 3 actions, evening check-in + streak, money today (next payday, bills due this week), this morning's briefs, six-week KPI table. Reads only; logic in `src/lib/today.ts` and `src/lib/weeklyKpis.ts` | ✅ live |
| `/financial` | 8-tab financial dashboard (Overview · Cash Flow · Spending · HELOC Plan · Debt Payoff · Subscriptions · Investments · Net Worth) | ✅ live from Supabase |
| `/finance/*` | Simulators: paycheck, heloc, cashflow, scenarios, investments, tax, calculators; `/finance/plan` Master Plan (0% promo countdown from live `promo_deadlines`, plan vs live balances, cash ledger, card payoff tracker) | ✅ live |
| `/perks` | Amex credits + MR points tracker (auto-rolling periods) | ✅ live |
| `/goals` | Goals + Vision (480 goals, Foundation tab, in-place editing) | ✅ live |
| `/planner` | Live date-driven week + archived Battle Plan | ✅ live |
| `/pipeline` | Network: people and companies from the 2026 job search, kept for occasional check-ins; in the sidebar's Occasional group (`/job-search` redirects here; the `job_*` tables are kept, their old UI and `/api/job-search` were removed Dec 2026). Logic in `src/lib/network.ts` | ✅ live |
| `/briefs` | Morning briefs hub: Money, Markets, AI News (weekday routine), Health, Home (`/markets` redirects to its Markets tab) | ✅ live |
| `/tasks` | Unified Action Center (`action_items` table, all life areas) | ✅ live |
| `/health` | Protocols, labs, fitness | ✅ live |
| `/import` | CSV/document import with dedup + Plaid bank auto-sync (Chase, Amex, Citi, PayPal, BofA; daily 11:00 UTC cron + on-demand) — live since Sep 18, 2026 | ✅ live |

## KEY ARCHITECTURE (do not violate)

1. **Supabase is the single source of truth.** No hardcoded financial data — `src/lib/financial-data.ts` holds types + fallbacks only; `src/lib/financial-data-service.ts` fetches and maps everything. Data enters via `/import` (CSV) or in-app editing.
2. **Financial math lives in `src/lib/finance/`** — pure functions (paycheck, heloc, cashflow, projections, debt, txnAggregate, recurring). Components never calculate.
3. **Live derivations** (never re-hardcode these):
   - Spend categories, burn rate, monthly flows — derived from imported `transactions` (`txnAggregate.ts`)
   - Cliff-aware runway — `computeRunwayProjection()` walks day-by-day past the benefits end date
   - Recurring subscriptions/bills — detected from transactions by cadence + amount stability (`recurring.ts`); zombie flags cross-check the 2025 audit cancel list; `subscriptionChecker.ts` flags which active subscriptions are worth a look (shows only, cancels nothing)
   - HELOC accounts/KPIs/waterfall — derived from live `debt_accounts`
   - Portfolio value — `portfolio_positions` + daily price cron + employer-plan supplement
4. **RLS everywhere; service client is server-only.** Never hardcode a user UUID.
5. **Recharts components are client components**; data fetching stays in server components.
6. **`fetchAllTxns` pages past Supabase's 1,000-row cap** — never use a bare `.select()` on `transactions`.

## DESIGN SYSTEM (non-negotiable — match exactly)

**Aurora glass** (Oct 2026 redesign). Tokens in `globals.css`: `--bg-base #070b1a` (ink), `--bg-elevated #0d1330`, `--accent-cyan #5ee6ff` (+ `--accent-rgb` for `rgba(var(--accent-rgb), a)`), `--accent-violet #a78bfa` (second data color), `--accent-gradient` cyan→violet, glass `--glass-bg` white 7% / `--glass-line` white 14% / `--glass-highlight` / `--glass-blur 24px`, text `#f2f5ff` / 74% / 62% (muted must stay ≥4.5:1).
Color ratio: ~60% ink base, ~30% glass, <10% accent. Cyan is for actions and headline numbers only; borders use `--glass-line`, not cyan. Glass card: `.glass-card` (16px radius, blur + saturate, inset top highlight). The `.ambient-glow` layer in `(app)/layout.tsx` sits behind content so the blur has something to frost; keep `<main>` and page wrappers transparent. Use the tokens for new code; literal `#5ee6ff` remains only where a component appends hex-alpha suffixes or feeds a chart prop. Font: Geist Sans. Mobile: single column < 768px, bottom tab bar.

## FINANCIAL CONTEXT (November 2026)

- Brandon left JPMC March 19, 2026. Unemployment benefits ended Oct 2026. He accepted a job at **Schwab**, starting Nov 16, 2026 (paid every other Friday, first check Dec 4 per plan v17; details in `financial_settings.job_offers`). The Southwest contract fell through. The app is moving from stabilization to rebuild.
- High-rate debt rolled to the HELOC (Texas CU, $190K limit @ 6.85%); remaining 0% promos are paid from the HELOC as they expire. Mortgage: BofA ~$498K @ 3.375% (hold).
- The runway projection lives in the `/financial` header and the dashboard. Through Feb 28, 2027 it follows `financial_settings.checking_plan` (Brandon's Checking Cash Flow doc, the source of truth for daily checking) day by day; see `src/lib/finance/checkingPlan.ts`. What the plan leaves out (late refund, car, trade-in, Citi extra, Christmas money, real paycheck) are `scenarios`: shown as what-ifs, never counted in the runway. With a job whose pay covers spend it reports a **cash gap** (days below $0 before pay catches up) instead of a cash-out date; see `computeRunwayProjection`.
- **Strategic plan:** the agreed plan is **v17** (Nov 16, 2026; pay every other Friday). `/finance/plan` (Master Plan) compares it with live balances. The plan is data in `financial_settings.strategic_plan`, generated from the workbook by `scripts/export-strategic-plan.py` into `supabase/migrations/20261117_strategic_plan_v17.sql` (Brandon approved loading it on Nov 17; check `financial_settings.strategic_plan.version` for what is live). Do not apply any later plan without Brandon's explicit approval.
- Vercel previews use the **real** database. Never mutate data from a preview or a script without approval.
- Current balances, statuses, and what data is owed/stale: **`docs/DATA_REFRESH_LOG.md`** — read it before touching data, update it after changing how a section gets data.

## MONTHLY DATA ROUTINE (Brandon's side)

Chase, Amex, Citi, PayPal and BofA transactions and balances sync automatically via Plaid (daily cron; do NOT also CSV-import those accounts — cross-source dedup can't match their differing account names). Apple Card is not on Plaid: a monthly Wallet export goes through its own card on `/import` (`src/lib/finance/appleCard.ts`, `/api/import/apple-card`), never the generic CSV import. Remaining manual: loans and the HELOC that are not linked (see `docs/DATA_REFRESH_LOG.md`), Chase investments CSV at `/finance/investments`, and a glance at `/financial` Overview for red items. Cron auth: `CRON_SECRET` env var in Vercel (added Sep 18, 2026 — without it both crons silently 401'd; that was why data froze at Jul 24).

## DOCS MAP

| File | Purpose |
|---|---|
| `docs/ROADMAP.md` | **Start here each session** — waiting-on-Brandon, testing, build queue (GitHub issues) |
| `docs/CLAUDE.md` | Full project context, structure, architectural rules |
| `docs/DATA_REFRESH_LOG.md` | Living log: what data is owed / routine / auto, per section |
| `docs/SECURITY.md` | Access policy (SSO + MFA), machine endpoints, headers |
| `docs/BRIEFS_RUNNER.md` | Weekday briefs routine prompt, the flagged API-key runner, its guard rails and cost model |
| `docs/GROK_BRIEFS_HANDOFF.md` | Retired Nov 23, 2026 (Grok bots cancelled); kept for history |
| `docs/MCP_CONNECTOR.md` · `docs/MCP_LAYER_PROPOSAL.md` | Claude connector and the shared tool registry (`src/lib/mcp/`) |
| `docs/archive/*` | Finished plans (Jul 2026 implementation + weekend plans) — history only |
| `docs/prds/*` | Per-module PRDs |

## WHAT NOT TO CHANGE

- Auth — Google SSO (allowlisted owner) + TOTP second factor, enforced in `src/proxy.ts`, every API route, and every server page (`await requireOwnerPage()` first; a test enforces it); see `docs/SECURITY.md`. Don't loosen it
- AI Chat (`AIChat.tsx` + `/api/chat/`) — working
- Document upload/import pipeline — working; extend, don't replace
- `AnimatedBackground.tsx` — keep as-is
- Existing RLS policies — don't modify without explicit approval
