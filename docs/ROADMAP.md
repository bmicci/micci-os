# micci-os Roadmap

Living list of what's next. **Start every new session here**, then read the
linked issue. One session per workstream; close the issue (and update this
file) when it ships. Detailed context lives in each GitHub issue.

Last updated: Dec 6, 2026 · Live at https://os.brandonmicci.com

**Current plan:** the Nov 2026 audit and four-phase game plan
(https://claude.ai/artifact/9qum9yf3PeqAtsXmd3DSZs). Phase 1 (lock down)
shipped in PR #69; Phase 2 (clean slate) shipped in PR #70; Phase 3 shipped
the daily log at `/today` (PR #77), then freshness dots and weekly KPIs; Phase 4 is hardening, then the feature
queue below. The money plan is strategic plan v17, live at `/finance/plan`
(PRs #71–72).

## How we work
- **One repo, one session per feature.** Open a fresh Claude Code session,
  point it at an issue ("work on #34"), it reads `CLAUDE.md` → this file →
  the issue → the PRD.
- **Branch → PR → Brandon approves merge.** Vercel deploys `main`.
- **Data rules** (CLAUDE.md): Supabase is the source of truth, nothing is
  overwritten silently, records are marked paid/closed — never deleted.
- **Security:** Google SSO + authenticator code everywhere
  (`docs/SECURITY.md`). Machine endpoints must be explicitly exempted in
  `src/proxy.ts` and verify their own secret/signature.
- After shipping something that changes how data arrives, update
  `docs/DATA_REFRESH_LOG.md`.

## 1 · Waiting on Brandon
| Item | Unblocks |
|---|---|
| **Supabase → Authentication:** turn off "Allow new users to sign up", disable the Email provider if unused, delete the unused email login (created Mar 8), turn on leaked-password protection (still off in the Nov 20 security advisor) | Closes the open-RLS risk from the audit |
| Add repo secret `BRANDONMICCI_WEB_SUPABASE_ANON_KEY`, then merge **PR #68** (keep-alive) | Stops brandonmicci-web pause warnings |
| `/financial` → Debt Payoff → **✓ Mark paid** on Chase Freedom Unlim BT3 (expired Oct 9) and any other paid promo; update or mark paid the 14 manual debts last edited May–Jul | Accurate debt list and runway |
| `/tasks`: clear the 4 overdue action items (26 open) | Clean Action Center |
| Later: decide whether to try the briefs API-key runner (`docs/BRIEFS_RUNNER.md`); the weekday Claude routine is live | Briefs without routine limits |
| Connect **CUTX** (HELOC), **Wealthfront**, **401k provider** in `/import`; Plaid → *Add details* on **Amex** and **BofA** | Live HELOC/savings/retirement balances, statement findings (#32) |
| Send **dad loan** details (balance, rate, payment, pay day) and explain the **BofA −$13,000** deposit on Sep 9 | Debt list, #39 |
| Send the daily-tracking "full MD" | More weekly KPI fields (KPIs use today's check-in fields) |
| Log the evening check-in at `/health/checkin` (none logged yet as of Dec 6) | Weekly habit, sleep and energy KPIs |
| Register **WHOOP** + **Withings** developer apps, add their env vars | #34, #35 |
| Create **Postmark** account (inbound server) | #33 |
| Supabase SQL editor: delete the test brief `delete from briefs where doc_key = '2000-01-01-test';` | Clean briefs history |
| Confirm whether the 5 manual weigh-ins (Feb 24–Mar 8, 198→195 lb) are real | Weight trend accuracy |

## 2 · Testing (live verification)
Tracked in **#32 — Post-deploy verification checklist**: statements pipeline,
live debt overlay, SSO + MFA, os.brandonmicci.com bank linking, daily
check-in, Health Overview, lab + InBody uploads, Labs tab.

Automated coverage: `npm test` (Vitest, `tests/`, 285 tests in 22 files as
of Nov 25) and `tsc --noEmit` run on every PR via GitHub Actions. It covers
the logic behind #32 (debt overlay tags, statement → promo findings,
SSO/MFA gate, check-in upsert, Overview, lab grouping + dates), plus runway,
reconcile, cash flow plan, Master Plan, calculators, the import guard, and
(since Nov 25) the paycheck calculator, 2026 brackets and FICA, HELOC math
and drawdown plan, and subscription detection. What still needs a live
click-through is listed in #32.

## 3 · Build queue
Suggested order — top first. Audit items have no issue number yet.

| # | Item | Area | Blocked on |
|---|---|---|---|
| shipping | Phase 3, rest: freshness dots on dashboard cards, weekly KPIs from the `/today` rows (`src/lib/freshness.ts`, `src/lib/weeklyKpis.ts`) | platform | Brandon's merge |
| shipping | Cash projection gaps: month-by-month checking plan view, what-ifs for the late refund, car lease, trade-in, Citi extra, Christmas money and the real $6,376.90 paycheck (`src/lib/finance/checkingPlan.ts`, `CheckingPlanCard`) | finance | — |
| audit | Tests for `txnAggregate` (burn, categories). CI runs tests + type check only: add lint, build, coverage | platform | — |
| shipped Dec 30 | RLS cleanup: owner-only policies (owner account + authenticator code) replace "any signed-in user" on about 40 tables, duplicates merged (`supabase/migrations/20261224_rls_owner_only.sql`, rollback in `supabase/rollback/`). Still open: index foreign keys; delete the `documents` bucket's upload-for-anyone storage policy (dashboard) | platform | — |
| audit | Replace `xlsx` (no patched npm release); vitest 3 → 5 | platform | — |
| shipped Dec 29 | Encrypt Plaid access tokens at rest: AES-256-GCM in app code (`src/lib/plaidTokens.ts`), key `PLAID_TOKEN_KEY` in Vercel; existing rows re-encrypt on the next sync | platform | — |
| audit | `loading.tsx` / `error.tsx`, simpler nav | design | — |
| #54 | Mobile-first layouts for every page. Shell pass in review (Dec 11): safe-area viewport, `h-dvh` shell, tab bar Home/Today/Money/Health/Actions, phone-sized AI chat, 16px fields (no iOS zoom), 16px page padding, stacked grids, scrolling tables, touch-visible edit buttons. Left: card views for the Master Plan tables | design | Brandon's merge |
| #42 | Claude connector OAuth (retire secret URL; also fixes the 60s GET timeouts) | platform | — |
| #41 | Claude connector: health + labs tools | platform | — |
| #39 | Recategorize CUTX HELOC draws as Transfer | finance | BofA $13K answer (partial) |
| #40 | Data sources page + one connector pattern | platform | best after #34/#35 |
| #38 | Subscription checker — **shipped Dec 17**: checker on the Subscriptions tab (`src/lib/finance/subscriptionChecker.ts`) flags still-charging-after-cancel, overlaps, price increases, renewals due, new sign-ups, review list; detection now joins descriptor variants and drops CSV/Plaid duplicate charges. Still open: keep/cancel decision buttons (needs a table or writes to `subscriptions`), negotiation playbook | finance | — |
| #33 | Email lab import (Postmark) + auto-save uploads with undo | health | Postmark account |
| #34 | WHOOP integration | health | WHOOP dev app |
| #35 | Withings integration | health | Withings dev app |
| #36 | Workout log | health | — |
| #37 | Meal prep / food plans | health | scoping chat |
| #43 | Forward micci-os.vercel.app → os.brandonmicci.com | platform | #32 sign-off |

## 4 · Shipped (recent)
| PR | What |
|---|---|
| (open) | `/pipeline` **open roles**: base salary flags ($240K minimum, $275K ideal), Managing Director highlight, Close to home / Florida / Remote filters, add and edit roles (`src/lib/opportunity.ts`) |
| (open) | Dashboard **freshness dots** (bank sync, briefs, check-in, prices, debts, tasks) on each card plus a "Data" strip; **This week** KPI card (check-ins, habits, sleep, energy, actions done, spend vs last week); `/today` six-week KPI table |
| (open) | **Apple Card statement import** on `/import`: Wallet CSV (or OFX/QFX/QBO) → transactions as Apple Card, re-imports skip duplicates, card balance kept on an `accounts` row and shown in debts for 45 days; Apple Card freshness dot. Also stops switched-off `accounts` rows from counting as live debts |
| #83 | Runway follows `financial_settings.checking_plan` (the Checking Cash Flow doc) day by day through Feb 28, 2027 |
| #82 | Plan on the real Schwab paycheck when an actual net is recorded |
| #81 | Master Plan: 0% promo countdown, live from `promo_deadlines` |
| #80 | Job search shrunk to a light **Network** tracker at `/pipeline` (sidebar → Occasional); old `job_*` UI and `/api/job-search` removed, tables kept; Home brief tab hidden; in-app chat no longer says he's job hunting |
| #77 | `/today` daily log: top 3 actions, evening check-in streak, money today |
| #78 | Runway counts hand-entered one-time events (`financial_settings.planned_cash_events`), first the $15K gift on Dec 15 |
| #76 | Dashboard: Schwab role card replaces the job pipeline feed |
| #74 | Schwab pay every other Friday: Cash Flow and 401(k) defaults follow the offer; paydays on business days (Jan 1 check lands Dec 31) |
| #75 | Grok briefs replaced by a weekday Claude routine (Money, AI News, Markets); API-key runner built but switched off (`docs/BRIEFS_RUNNER.md`) |
| #71–72 | Master Plan at `/finance/plan` on strategic plan v17 (plan vs live balances, cash ledger, card payoff tracker), reloaded from the fixed workbook. Replaced PR #67 (closed) |
| #70 | Audit Phase 2: runway cash-gap fix, November docs, `/job-search` redirect, Grok pilot removed |
| #69 | Security: Next.js 16.4.6, owner check in every server page, guarded import (allowlist, typed Replace confirm) |
| #63–66 | Calculators (debt payoff, car, 401(k), bills, lease vs buy), plan as data, 2026 Tax Center, live Cash Flow plan, HELOC tracker fixes, working Scenarios |
| #47–50 | Vitest suite + CI, overdue promos (#44), MCP tool registry, single briefs hub at `/briefs` |
| #31 | Health: daily check-in, Overview, lab + InBody uploads, 583 real lab results, grouped Labs tab |
| #30 | Live bank balances in debts (Live/Manual/Stale); Google SSO + TOTP MFA; security headers |
| #29 | Statements pipeline (Plaid Statements → Claude → reviewed promo findings) |
| #27–28 | Plaid Liabilities + Investments; *Add details* update mode |
| — | os.brandonmicci.com custom domain (Oct 20) |
| earlier | Briefs hub, Micci Finance MCP connector, Southwest job in runway, finance intake |

## Key docs
`CLAUDE.md` (rules) · `docs/CLAUDE.md` (structure) · `docs/SECURITY.md` ·
`docs/DATA_REFRESH_LOG.md` · `docs/MCP_CONNECTOR.md` · `docs/MCP_LAYER_PROPOSAL.md` ·
`docs/prds/07-HEALTH-DATA.md` · `docs/TRUEUP_PHASE1_AUDIT.md` ·
`docs/FINANCE_INTAKE.md`
