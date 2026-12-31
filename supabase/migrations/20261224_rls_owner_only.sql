-- RLS cleanup: owner-only access on every table the browser can reach.
--
-- Applied to production (project ptrcyxqybzqwwkridvze) on Dec 30, 2026 with
-- Brandon's approval, as migration rls_owner_only. Rollback:
-- supabase/rollback/20261224_rls_owner_only_down.sql
--
-- Why: about 40 tables let ANY signed-in Supabase user read and write
-- everything (`using (true)` or `auth.role() = 'authenticated'`). The app
-- itself only lets the owner in (Google SSO + authenticator code, see
-- src/lib/auth/owner.ts), but RLS is what protects the data if someone gets
-- a Supabase session another way: the unused email login, a sign-up while
-- sign-ups are still open, or a stolen anon key plus any account. Those
-- policies are replaced by one that mirrors the app's own rule: the owner's
-- account, with a second factor (aal2).
--
-- What stays the same for Brandon: every row he sees today he still sees.
-- Per-user tables keep `user_id = auth.uid()` (so rows owned by the old
-- email login stay hidden from the browser, exactly as now) and add the
-- owner check. Tables with RLS on and no policies (plaid_items, statements,
-- briefs, ...) stay deny-all: only the server's service client reads them.
-- The service client bypasses RLS, so server pages and crons are unaffected.
--
-- Also: merges duplicate policies (hormone_protocols and supplements had 3,
-- many tables had a redundant read + write pair), scopes every policy to the
-- `authenticated` role instead of `public`, adds the missing WITH CHECK
-- clauses, and wraps auth calls in (select ...) so Postgres evaluates them
-- once per query instead of once per row.
--
-- Not covered (needs the dashboard, not SQL: postgres can't alter
-- storage.objects): the `documents` storage bucket lets any signed-in user
-- upload. The app uploads through the service client, so that policy can
-- simply be deleted in Storage > Policies.

begin;

-- 1. Who the owner is ------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists private.app_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
revoke all on private.app_owners from public, anon, authenticated;

-- Same identity the app allows (DEFAULT_OWNER_EMAILS in src/lib/auth/owner.ts):
-- the Google SSO account, never the separate email/password login.
insert into private.app_owners (user_id)
select id from auth.users
where lower(email) = 'brandon@brandonmicci.com'
  and coalesce(raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google'
on conflict do nothing;

do $$
begin
  if (select count(*) from private.app_owners) <> 1 then
    raise exception 'expected exactly one owner in private.app_owners, found %',
      (select count(*) from private.app_owners);
  end if;
end $$;

-- True only for the owner's account with a verified second factor.
create or replace function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from private.app_owners o where o.user_id = auth.uid())
$$;
revoke all on function private.is_owner() from public, anon;
grant execute on function private.is_owner() to authenticated;

-- 2. Shared tables: owner only --------------------------------------------

do $$
declare
  t text;
  p record;
  shared text[] := array[
    'action_items', 'bills', 'body_metrics', 'budget_categories', 'burn_rate_items',
    'daily_schedule', 'debt_accounts', 'financial_modules', 'financial_settings',
    'goal_categories', 'goals', 'hormone_protocols',
    -- these three have a user_id column but were open to every signed-in
    -- user, and imports may leave user_id unset: keep "owner sees all rows"
    'investment_accounts', 'investment_transactions', 'tax_lots',
    'job_content', 'job_outreach', 'job_pipeline', 'job_recruiters', 'job_weekly_kpis',
    'lab_markers', 'life_plan_foundation', 'life_plan_foundation_edits', 'life_plan_goals',
    'life_plan_sections', 'markets_bot_briefs', 'perk_credits', 'portfolio_history',
    'portfolio_positions', 'portfolio_targets', 'promo_deadlines', 'protocol_logs',
    'schedule_blocks', 'schedule_completions', 'subscriptions', 'supplements',
    'tax_snapshots', 'wealth_scenarios', 'workouts'
  ];
begin
  foreach t in array shared loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated
         using ((select private.is_owner())) with check ((select private.is_owner()))', t);
  end loop;
end $$;

-- 3. Per-user tables: owner AND their own rows ----------------------------

do $$
declare
  t text;
  p record;
  own text[] := array[
    'chat_messages', 'documents', 'estate_documents',
    'house_contractor_bids', 'house_contractors', 'house_materials', 'house_payments',
    'house_photos', 'house_project_milestones', 'house_projects',
    'irs_notices', 'progress_photos',
    'property_tax_comps', 'property_tax_disputes', 'protocol_compliance',
    'protocol_supplies', 'routine_completions', 'routines', 'savings_accounts',
    'skincare_routine', 'tax_returns', 'transactions'
  ];
begin
  foreach t in array own loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy owner_own_rows on public.%I for all to authenticated
         using ((select private.is_owner()) and user_id = (select auth.uid()))
         with check ((select private.is_owner()) and user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- balance_snapshots only ever allowed read + insert; keep it that way.
-- document_chunks has no user_id: it follows its parent document.
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in ('balance_snapshots', 'document_chunks') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

create policy owner_read on public.balance_snapshots for select to authenticated
  using ((select private.is_owner()) and user_id = (select auth.uid()));
create policy owner_insert on public.balance_snapshots for insert to authenticated
  with check ((select private.is_owner()) and user_id = (select auth.uid()));

create policy owner_own_rows on public.document_chunks for all to authenticated
  using ((select private.is_owner()) and document_id in (
    select d.id from public.documents d where d.user_id = (select auth.uid())))
  with check ((select private.is_owner()) and document_id in (
    select d.id from public.documents d where d.user_id = (select auth.uid())));

-- 4. Guard: nothing in public may still be open to any signed-in user -----

do $$
declare bad text;
begin
  select string_agg(tablename || '.' || policyname, ', ') into bad
  from pg_policies
  where schemaname = 'public'
    and (coalesce(qual, '') ~* '^\(?true\)?$'
         or coalesce(with_check, '') ~* '^\(?true\)?$'
         or coalesce(qual, '') ilike '%auth.role()%'
         or coalesce(with_check, '') ilike '%auth.role()%'
         or not (coalesce(qual, '') || coalesce(with_check, '')) ilike '%is_owner()%');
  if bad is not null then
    raise exception 'policies still open to any signed-in user: %', bad;
  end if;

  select string_agg(c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if bad is not null then
    raise exception 'tables without RLS: %', bad;
  end if;
end $$;

commit;
