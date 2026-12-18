# Data Refresh Log — what needs uploading/refreshing, per section

Living document. Updated every time a build changes how a section gets its
data. Three categories:
- 🔴 **OWED** — data Brandon needs to provide (one-time or overdue)
- 🔁 **ROUTINE** — recurring refresh, with cadence and method
- ⚙️ **AUTO** — refreshes itself; listed so nobody re-builds it

_Last updated: Dec 5, 2026_

---

## ⚡ Nov 23, 2026 — Briefs after Grok (`/briefs`)

- **What changed:** the Grok bots are cancelled. Today and Jobs tabs are
  retired (old rows stay). Money, AI News and Markets come from one weekday
  routine at about 6 AM Central (`docs/BRIEFS_RUNNER.md`).
- 🔁 **ROUTINE:** weekdays ~6 AM CT, Claude routine via the Supabase and
  Micci Finance connectors. Money reads the new `micci_money_brief_inputs`
  tool (cash, payday, bills due in 14 days, big charges, spend pace).
- ⚙️ **Off:** an API-key runner (`/api/briefs/run`) with spend caps, behind
  `BRIEFS_API_ENABLED`. Needs the `brief_runs` migration before it can run.

## ⚡ Dec 11, 2026 — Checking plan: month by month and what-ifs

- **Month-by-month view:** `/finance/cashflow` now opens with the checking plan
  card (also on the `/financial` Cash Flow tab): each month's start, money in,
  money out, end and lowest day, plus a day-by-day list with what moved each
  day (`planMonths`, walk `daily[].lines`).
- **What-ifs, never counted in the headline:** `checking_plan.scenarios`
  (`[{ id, label, note, editable, add: [{date, amount, label}], remove: [itemId] }]`;
  `remove` names an item's `id`). Seeded Dec 11: the doc's late-refund path
  (drops the Dec 18 BCBS refund and the Dec 31 Freedom payoff, adds a $40
  minimum Jan 9 and a $2,693 payoff Jan 29), trade-in +$8,000, Citi extra
  −$7,110, car lease −$850 (all placeholders dated Feb 28 per plan v17, editable
  in the card), and Christmas money (amount to set). The app adds "paychecks at
  your real net" when the accepted offer's pay-stub figure differs from
  `net_per_check`. Ticking one in the card changes only the view; nothing is
  saved. The MCP runway text lists each with its lowest day.
- 🔁 **ROUTINE:** when the doc changes, keep `id` on the BCBS refund and the
  Dec 31 Freedom payoff items, or the late-refund what-if drops those removes.

## ⚡ Dec 5, 2026 — Checking plan from the Cash Flow doc

- **Source of truth:** Brandon's "Checking Cash Flow" Claude Doc, kept by his
  finances channel, lists every dated in and out of Chase checking from Dec 5
  2026 through Feb 28 2027. It lives in the app as
  `financial_settings.checking_plan`
  (`{ source, as_of, starting_balance, through, net_per_check, items: [{date, amount, label}] }`,
  paychecks are not items; set `enabled: false` to switch it off).
- **What it changes:** while a day is inside the plan, the runway walk uses
  only the plan's items, no smoothed daily spend, no auto promo payoffs or
  `planned_cash_events`, and paychecks at `net_per_check` (the doc's $6,207
  after the 401(k)/W-4 change). After `through` the app's own model resumes.
  The `/financial` Cash Flow tab shows a "Checking plan" card with the lowest
  day each month, and the MCP runway text says it follows the plan.
- 🔁 **ROUTINE:** when the doc changes, replace `checking_plan` with the new
  items and dates (finances channel). The walk starts from live checking +
  savings, so if an item clears earlier than its date and the balance
  refreshes, move or drop that item or it counts twice.
- **Not in the plan:** car lease, trade-in, Citi extra $7,110, Christmas
  money, the doc's "refund late" alternate path. Since Dec 11 they are
  what-ifs (see above).

## ⚡ Dec 4, 2026 — Real Schwab take-home

- **First check landed Dec 4: net $6,376.90** (Brandon). The accepted offer in
  `financial_settings.job_offers` now carries `actualNetPerCheck: 6376.90` and
  `actualNetAsOf: "2026-12-04"`. When set, it replaces the tax-math estimate
  (~$6,207/check) in the runway, dashboard role card, Cash Flow, Master Plan
  inputs and the Micci Finance MCP; averages move by the same per-check gap.
  Remove or update the field if a later stub differs (e.g. after the SS cap,
  a benefits or 401(k) change).

## ⚡ Nov 21, 2026 — Schwab pay every other Friday

- **Data (Brandon's OK, Nov 21):** the accepted Schwab offer in
  `financial_settings.job_offers` is now `payFrequency` 26 with
  `firstPayday` 2026-12-04 (was 24 and Nov 30). Undo:
  `financial_settings.job_offers_backup_2026_11_21`.
- **Code (PR #74):** Cash Flow and the 401(k) defaults follow the offer's
  schedule; a payday on a weekend or bank holiday lands the business day
  before, so the Jan 1, 2027 check counts on Dec 31 (plan v17).
- **Tax plan (Brandon's OK, Nov 24):** `financial_settings.tax_plan_2026`
  now has three $9,230.77 Schwab checks in 2026 (taxable $25,691, withheld
  ~$4,911, was $27,883 and $5,336). Undo:
  `financial_settings.tax_plan_2026_backup_2026_11_24`.

## ⚡ Nov 17, 2026 — Master Plan (`/finance/plan`), plan v17

- **What it is:** the plan against live balances: headline numbers, the
  dated cash ledger (Nov 15 to Jan 31, both gift cases), a card payoff
  tracker, deadlines, milestones, month by month, trade-offs.
- **Where the plan comes from:** `financial_settings.strategic_plan`
  (`master_plan` holds the workbook's CF_A/B/C month ends and the Cash
  Ledger sheet). It is generated, never hand-edited:
  `python3 scripts/export-strategic-plan.py <workbook.xlsx>
  scripts/strategic-plan-v17.meta.json <out.sql> --scenario no_car=… car_50k=…
  car_75k=…` writes the migration (the scenario files are the workbook
  recalculated with LibreOffice for each car choice).
  The meta file carries what the workbook doesn't (trade-offs, deadlines,
  next steps, risks from the plan document).
- 🔁 **When the plan changes:** re-run the export on the new workbook with
  a new meta file, review the SQL, apply it with Brandon's approval.
- **Live side:** debts from `debt_accounts` (bank-synced where linked),
  checking from Plaid, savings from `financial_settings.assets` (manual).
- **Pay is every other Friday** from v17 (first check Dec 4; three-paycheck
  months July and December 2027). The ledger and month table reflect it.
- **Manual balances set Nov 17 to the plan's Nov 30 start** (Brandon's
  call): HELOC $185,950 (the plan's $189,950 adds the $4,000 bridge draw if
  it is taken), Virginia FCU $17,280, RH $13,542.18, UT Southwestern
  $1,112.04, Apple installments $733.19, Citi Best Buy $610.40. 🔁 Update
  from statements monthly.
- **Undo:** `financial_settings.strategic_plan_backup_2026_11_17` holds the
  v8 plan and the six balances as they were.
- **Reloaded Nov 17 from Brandon's fixed workbook:** CFU paid off in January,
  BofA and all cards clear Oct 2027, Strategy A ends 2029 at $61,541. The
  first v17 load is backed up as `strategic_plan_backup_2026_11_17b`.

## ⚡ Nov 15, 2026 — audit Phase 2

- **Runway: cash gap vs cash-out.** With an accepted job whose pay covers
  spend, a dip below $0 before a paycheck (or after a dated payment) is now
  reported as a **cash gap** (`runwayProjection.shortfall`: days short,
  deepest balance, recovery date) instead of a cash-out date. A cash-out
  date still shows when pay does not cover spend. Paydays before today are
  no longer added again on day one. Shown on `/financial` header, dashboard
  and the MCP runway tool.
- **Import:** Merge is the default; Replace all needs the table name typed
  and only works on debts, subscriptions and budget categories (PR #69).
- `/job-search` redirects to `/pipeline`. The `job_*` tables are untouched.
- Grok edge-function pilot removed from the repo (never deployed to the DB).

---

## ⚡ Nov 6, 2026 — audit Phases 1–3

- **Cash out / runway basis changed:** monthly outflow = living spend
  (transaction categories, Debt Service swapped out) + every debt minimum
  from the debt list (cards paid in full excluded). HELOC, family loan and
  card minimums are paid by transfer and were missing from the old
  "real spend" runway. Same basis on the dashboard, `/financial`, Cash Flow
  page (`/finance/cashflow`) and the MCP.
- **Spend exclusions:** `financial_settings.spend_exclusions` (merchant
  match, optional dates) drops ended bills / one-offs from the forward
  average only — BCBS (ends Nov, Schwab benefits replace it) and the
  Aug 13 BMW service. Add a row when a bill ends or a big one-off skews it.
- **Schwab pay:** semi-monthly, $205.70 benefits/check ($105.70 premiums +
  $100 HSA) in `job_offers`; confirm the first payday (assumed Nov 30).
- **New tables/settings:** `paycheck_settings`, `financial_scenarios`,
  `tax_plan_2026`, `investment_targets` (year-end target moved out of code).
- **Bills table refreshed Nov 6** to live minimums; RH, Apple, UTSW and
  BofA 1205 rows added. 🔁 Refresh when a minimum changes.
- 🔴 **Owed:** Freedom Unlimited per-promo split (Nov 9 statement); BofA
  cash advance posting (fee/end date unverified); KBB car value.
- ℹ️ `top_actions`, `spending_summary`, `subscription_summary` settings are
  from Apr 10 and are not displayed anywhere — safe to ignore.

---

## ⚡ Sep 17, 2026 — status addendum

- **Plaid sync fix deployed Sep 7** (PR #18): both banks (Chase ×6 accounts,
  Amex ×2) had been in `status='error'` since their first backfill Jul 25 —
  a `transactions_dedup_idx` collision aborted every batch. Fixed via
  `plaid_insert_transactions()` RPC (insert-or-skip on any unique index);
  both items reset for a full re-backfill. Daily cron: 11:00 UTC.
- ✅ **Sep 18: Plaid VERIFIED WORKING** — root cause of the frozen data was
  that `CRON_SECRET` never existed in Vercel, so BOTH crons (plaid sync +
  price refresh) had silently 401'd on every invocation since launch; all
  apparent freshness had come from manual sessions. Fixed: `CRON_SECRET`
  added (Production) + redeploy; manual sync then succeeded for both banks
  (last_synced_at 2026-09-18 23:32 UTC, no errors). Cron self-run pending
  first 11:00 UTC window; price cron (21:00 UTC weekdays) should also now
  produce its first-ever automatic `portfolio_history` snapshots.
- 🔴 **Apply `supabase/migrations/20260917_security_hardening.sql`** in the
  SQL editor (fixes both advisor ERRORs + 4 WARNs; safe, reasons inline),
  and enable "Leaked password protection" in dashboard > Authentication.
- Once Plaid is confirmed flowing: **stop CSV-importing Chase + Amex
  accounts** (cross-source account names differ; dedup can't match them).
- Aug 26 note: the gmail auth user's password was reset (goals-dashboard
  session; that standalone dashboard is superseded by /goals here and its
  repo should be archived). App sign-in (magic link + Google OAuth) is
  unaffected.

---

## 💰 Financial — transactions & balances

| Item | Type | How | Status |
|---|---|---|---|
| Checking + 6 card CSVs (2yr) | done | `/import` or `scripts/ingest_txns.mjs` | ✅ 4,112 txns imported (Jun) |
| Citi Diamond transactions | ⚙️ AUTO | Confirmed via Jun statement: $0 purchases/fees/interest this cycle — only txn is the autopay, already captured on the Chase Checking side | ✅ balance $11,879, limit $14,800, BT 0% thru 6/18/27 |
| Citi Best Buy (4802) transactions | ⚙️ AUTO | Confirmed via Jul statement: $0 purchases this cycle — Promo 1 ($962.44) fully paid off, only Promo 2 remains | ✅ balance $860.40, limit $10,000, Promo 2 0% expires 12/27/26 ($342.12 deferred-interest risk — new action item added) |
| Monthly CSV re-import | 🔁 only if needed | Superseded for Chase + Amex by Plaid auto-sync (Sep 18). `/import` remains for the 2 Citi cards if their activity resumes and for any account Plaid drops. Amber "data N days old" pill still guards freshness | Plaid now keeps the pill green |
| **Apple Card statement** | 🔁 monthly | Not on Plaid. Wallet → Apple Card → Card Balance → Statements → Export Transactions (CSV) → `/import` Apple Card card; type Wallet's Card Balance. Re-imports skip lines already there. The Apple Card dot on the dashboard turns amber after 35 days | added Dec 12, 2026 |
| **Plaid bank auto-sync** | ⚙️ AUTO | Chase (×6 accts incl. checking + IRA) and Amex (×2) sync daily (11:00 UTC cron) + on demand from Import Center. Do NOT CSV-import these accounts anymore. Requires `PLAID_*` + `CRON_SECRET` env vars in Vercel (all present as of Sep 18) | ✅ working — verified Sep 18 |
| Checking balance | 🔁 as-provided | Tell Claude or update settings `assets.cash` | ✅ $2,911.92 as of Jul 14 (Chase5332 CSV; 28 txns 6/23–7/14 imported) |
| Wealthfront balance | 🔁 monthly | Settings `assets.savings` | ✅ $12,186.53 as of Jul 8 — down $8K from 3 draws to checking (6/24, 6/25, 7/8) |
| **Exact HELOC draw amounts** (Best Buy + CFU payoffs) | 🔴 OWED | From Texas CU statement → true-up `debt_accounts` | Estimated at $962.44 + $8,453.66 |
| Debt balances (cards/HELOC) | 🔁 as-paid | Tell Claude when payments/payoffs happen | Current as of Jul 7 payoffs |
| Chase Prime Visa (...9313) | ⚙️ AUTO | Wasn't tracked at all — added via Jun statement. Bad action item ($1,398 "pay from HELOC") deleted: card is 6 Equal Pay 0% installments (no deferred-interest cliff, unlike Citi), already on autopay | ✅ added — balance $1,677.54, $556.13/mo autopay covers it, no HELOC action needed |
| TWC unemployment end date | ✅ confirmed | TWC portal → `income_bridge.benefits_end_date` | Final benefit week Oct 4–10, 2026 (14 wks × $605 left) |
| Cliff-aware runway | ⚙️ AUTO | `computeRunwayProjection()` walks day-by-day: current burn until `benefits_end_date`, full spend (no income) after — real cash-out date, not a flat liquid÷burn guess | ✅ built Jul 17 — cash-out ≈ Oct 17, 2026 (liquid cash and benefits both run out within ~a week of each other) |
| Burn rate / spend categories | ⚙️ AUTO | Derives from imported transactions | — |
| Action items | ⚙️ AUTO | Check off in Overview Action Center | — |
| Subscriptions tab | ⚙️ AUTO | Detected live from imported transactions (cadence + stable amount → `lib/finance/recurring.ts`); zombie flags cross-check the 2025 audit cancel list. Refreshes on every CSV re-import | ✅ built Jul 24 — replaced the frozen 2025 audit list |
| Promo schedule (`promo_deadlines`) | ⚙️ AUTO-PROPOSED (Oct 18, 2026) | Statement PDFs (Plaid Statements daily, or upload in /import) are read by Claude; balance / APR / promo-end-date changes appear as **Statement findings** in /import and only change `promo_deadlines` when confirmed. Paid promos are marked `paid` (hidden from deadlines, never deleted); confirmed rows get `verified_at` + `verified_source`. **Manual path (Oct 26, 2026, #44):** an `active` promo past its expiry shows red *PAST EXPIRY* everywhere (Debt Payoff, Up Next, dashboard, MCP) with the live card balance as evidence; **✓ Mark paid** on the Debt Payoff card sets `paid` + `verified_source = 'manual'` (Undo available) | Next real deferred-interest deadline: Best Buy Promo 2, Dec 27 |

## 📈 Investments

| Item | Type | How | Status |
|---|---|---|---|
| IRA tax lots (portfolio_positions) | 🔁 as-provided | Chase export → send to Claude (import route is upsert-only, doesn't drop sold positions — reconciled by hand this time) | ✅ Jul 22 lots — value ≈$170,282. Sold IAU/SLV/SLVP/XLV, bought ITA/DTCR/VXUS |
| **Employer plan positions/balance** | 🔴 OWED | Chase export, or just tell Claude the balance | Manual $29,467 supplement (June) |
| Prices + day-change + history | ⚙️ AUTO | Daily cron 4pm ET + manual refresh button | Working |
| Portfolio value in Net Worth | ⚙️ AUTO | Derives from positions + employer supplement | — |

## 🏠 Home value

| Item | Type | How | Status |
|---|---|---|---|
| **Market value (vs DCAD assessed)** | 🔴 OWED | Glance at Zillow → tell Claude (sets `home_market`) — or sign up for free RentCast API key for auto-daily | Net worth uses assessed $850K |

## 💎 Perks & Points

| Item | Type | How | Status |
|---|---|---|---|
| Credit periods | ⚙️ AUTO | Auto-roll on page load (Jul periods live) | ✅ |
| Credit used/unused | 🔁 as-used | Click rows in the tracker | Fresh period — all unused |
| **MR points balance** | 🔁 monthly | "Update Balance" button (persists now) | 342,286 unconfirmed since Apr 7 |

## 🚀 Job Search

| Item | Type | How | Status |
|---|---|---|---|
| Pipeline opportunities | 🔁 as-happens | Pipeline tab → + Add / edit / status | Empty (rebuild mode) — add real ones |
| Weekly KPI actuals (apps/outreach/posts) | 🔁 weekly | KPIs tab — editable, row auto-creates Mondays | Week of 7/6 at zeros |
| Outreach log / content ideas | 🔁 as-happens | Tabs write to their tables | Empty (fiction purged) |
| Recruiter statuses | 🔁 as-contacted | Recruiters tab | Korn Ferry + Spencer Stuart seeded `to_contact` |

## 🏋️ Health

| Item | Type | How | Status |
|---|---|---|---|
| Protocol compliance (daily checkboxes) | 🔁 daily | Protocols tab checklist | Unused (streak 0) |
| **Daily check-in** (`health_checkins`) — added Oct 21, 2026 | 🔁 daily | `/health/checkin` (one screen, one tap). Weigh-ins also write `body_metrics` (source `manual`) | Feeds Health → Overview + the Health brief via `health_daily` |
| **Lab results** | 🔴 timely | Labs tab → **Upload lab results** (Quest/Labcorp PDF → Claude → review → `lab_markers`), or Add Result by hand | **Backfilled Oct 22, 2026:** 482 Labcorp results (9 draws, Jun 2023 → Sep 29, 2026, Dr. M. Padilla) + 101 Function Health / Quest results (Jun 9/13, 2025). The 8 original placeholder rows are tagged `source='seed'` and hidden |
| **InBody scans** | 🔁 per scan | Fitness tab → **Upload InBody scan** (PDF or photo → Claude → review → `body_metrics` source `inbody`) | Jun 2026 + Sep 13, 2026 scans entered from the health build spec |
| Workouts / body metrics | 🔁 as-done | Fitness tab forms | Sparse. The 5 manual weigh-ins from Feb 24–Mar 8 (198→195 lb) look like seed values |
| WHOOP / Withings | ⚙️ AUTO (planned) | Phase 2 of `docs/prds/07-HEALTH-DATA.md` | Not connected |

## 🎯 Goals + Vision

| Item | Type | How | Status |
|---|---|---|---|
| Goals add/edit/complete | 🔁 as-lived | Fully self-service in UI | 480 goals, 0 checked |
| Foundation (values/affirmations/etc.) | 🔁 as-desired | Hover pencil → edit | Migrated + verified |
| Quarterly review | 🔁 quarterly | Banner in Goals tab | Due |

## 📅 Planner / ✅ Tasks

| Item | Type | How | Status |
|---|---|---|---|
| This Week schedule | ⚙️ AUTO | Regenerates from `LIVE_TEMPLATE` + today's date every load | ✅ rebuilt Jul 14 |
| Daily block completions | 🔁 daily | Tap a block in This Week — keyed by real date, not week #  | Fresh, 0 checked |
| Custom/edited blocks (This Week) | 🔁 as-desired | Edit mode → ✏/✕/add — persists to `schedule_blocks` (`week=0`) | Empty |
| Battle Plan (Feb 27–Mar 31) | — | Archived read-only under Planner → Archive tab | 🔒 frozen, preserved |
| Unified actions (all life areas) | 🔁 as-happens | /tasks Action Center — add/edit/check off; Financial Overview rail shows money-scoped view of the same list | ✅ merged Jul 14 (13 items, `action_items` + category) |

---

## Briefs (`/briefs`) — added Oct 15, 2026

| Data | Category | How |
|---|---|---|
| Brief editions (`briefs`) | ⚙️ AUTO | 7 claude.ai Routines write via `upsert_brief()` (schedules in `docs/prds/06-DAILY-BRIEFS-PROMPTS.md`) |
| Brief inputs (`brief_config`) — holdings + ADD/CUT rules, job targets, health check-in, home claims | 🔁 ROUTINE | Edit in `/briefs` → Inputs. Health: refresh the Sunday check-in weekly. Markets: update holdings after trades |
| Feedback (`brief_tweaks`) | 🔁 ROUTINE | Note button on any brief section; the next run applies and marks it applied |
| Money tab | 🔴 OWED | No routine writes it yet |

## Markets (`/briefs?tab=markets`; `/markets` redirects) — added Nov 1, 2026

| Data | Category | How |
|---|---|---|
| Markets briefs (`markets_bot_briefs`) | ⚙️ AUTO | Stocks & ETFs **Grok bot** upserts one row per `(brief_type, brief_date)`: `pre_market` ~7:00 AM CT and `close` ~3:30 PM CT, weekdays. The Markets tab in `/briefs` is read-only on this table (session client, RLS authenticated SELECT) and never reads portfolio/plaid/finance tables. Rows titled `Test…` or `status = 'failed'` are hidden unless `?tests=1` |
| `portfolio_snapshot` JSON | ⚙️ AUTO | Loose by design: tickers live under `prices` keys, so holdings rotate without migrations. UI tolerates both documented keys and the bot's early variants (bare-number prices, `vs_cost_pct`, `fri_change_pct`) |

Overlap to resolve: the claude.ai Markets Routine still writes `briefs` tab `markets`; those rows are no longer shown — pause it. The Grok edge-function pilot (`supabase/functions`, `grok_briefs`) was removed from the repo Nov 15, 2026 (its migration was never applied; the code is in git history before that date).

**Morning hub (Nov 1, 2026):** `/briefs` opens on an Overview (one headline card per brief, freshness + flag counts, `src/lib/briefsOverview.ts`). The dashboard shows a compact "This morning" strip; `/financial` (money), `/pipeline` (jobs) and `/health` show their own headline linking into `/briefs`.

## Job income (`financial_settings.job_offers`) — added Oct 18, 2026

| Data | Category | How |
|---|---|---|
| Job offers (JSON array: employer, hourly/salary, rate, hours, pay frequency, start date, first payday, status) | 🔁 ROUTINE | Edit when an offer changes. `status: "accepted"` feeds real net paychecks (pre-SS-cap) into the runway walk on each payday; `offer`/`prospect` entries are kept for side-by-side comparison. Seeded: Southwest, W-2 contract via agency, $120/hr × 40, biweekly, start Nov 2, first check Nov 13 (to confirm) |

## Statements (`statements`, `statement_findings`) — added Oct 18, 2026
- **Source:** Plaid Statements for connected banks (grant via "Add details" on each bank in /import), manual PDF upload for the rest (Citi, CUTX, etc.). PDFs live in the private `statements` storage bucket.
- **Cadence:** daily cron (11:00 UTC) downloads new statements (first pass: last 6 months) and asks Plaid to refresh when the newest is >33 days old; then reads the newest unread statement per account (3 per cron run, 2 per manual "Sync now"). Older months can be read on demand from "Statements on file".
- **Extraction:** Claude (claude-opus-5-5, structured output) reads the PDF directly: closing date, new balance, minimum due, due date, interest charged, and one segment per row of the interest-charge table (balance, APR, promo end date, deferred interest).
- **Review:** `lib/finance/statementDiff.ts` matches segments to `promo_deadlines` on the card's last 4 digits and the promo end date (±20 days). Findings: update / new promo / mark paid / FYI. Nothing is written until confirmed; values are editable before confirming.
