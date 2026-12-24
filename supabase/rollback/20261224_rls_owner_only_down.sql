-- Rollback for 20261224_rls_owner_only.sql: restores every public-schema
-- policy exactly as it was on Dec 24, 2026 (captured from pg_policies), then
-- removes the owner check. Run only if the owner-only migration breaks
-- something; it reopens the tables to any signed-in user.

begin;

do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

create policy authenticated_all on public.action_items as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users can insert own snapshots" on public.balance_snapshots as PERMISSIVE for INSERT to public with check ((auth.uid() = user_id));
create policy "Users can view own snapshots" on public.balance_snapshots as PERMISSIVE for SELECT to public using ((auth.uid() = user_id));
create policy "Auth users manage bills" on public.bills as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Authenticated users access body_metrics" on public.body_metrics as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Auth users read budget_categories" on public.budget_categories as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write budget_categories" on public.budget_categories as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users manage burn_rate_items" on public.burn_rate_items as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users own their chat messages" on public.chat_messages as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Auth users read daily_schedule" on public.daily_schedule as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write daily_schedule" on public.daily_schedule as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users read debt_accounts" on public.debt_accounts as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write debt_accounts" on public.debt_accounts as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Users own their chunks" on public.document_chunks as PERMISSIVE for ALL to public using ((document_id IN ( SELECT documents.id
   FROM documents
  WHERE (documents.user_id = auth.uid()))));
create policy "Users own their documents" on public.documents as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own estate documents" on public.estate_documents as PERMISSIVE for ALL to authenticated using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Auth users read financial_modules" on public.financial_modules as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write financial_modules" on public.financial_modules as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users manage financial_settings" on public.financial_settings as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Auth users read goal_categories" on public.goal_categories as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write goal_categories" on public.goal_categories as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users read goals" on public.goals as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write goals" on public.goals as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users read hormone_protocols" on public.hormone_protocols as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write hormone_protocols" on public.hormone_protocols as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Authenticated users access hormone_protocols" on public.hormone_protocols as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users manage own bids" on public.house_contractor_bids as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own contractors" on public.house_contractors as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own materials" on public.house_materials as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own payments" on public.house_payments as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own photos" on public.house_photos as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own milestones" on public.house_project_milestones as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own projects" on public.house_projects as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users can manage own investment accounts" on public.investment_accounts as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users can manage own investment transactions" on public.investment_transactions as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users manage own IRS notices" on public.irs_notices as PERMISSIVE for ALL to authenticated using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy authenticated_all on public.job_content as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy authenticated_all on public.job_outreach as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy authenticated_all on public.job_pipeline as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy authenticated_all on public.job_recruiters as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy authenticated_all on public.job_weekly_kpis as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Authenticated users access lab_markers" on public.lab_markers as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy authenticated_all on public.life_plan_foundation as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy auth_life_plan_foundation_edits on public.life_plan_foundation_edits as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy auth_life_plan_goals on public.life_plan_goals as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy auth_life_plan_sections on public.life_plan_sections as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Auth read markets_bot_briefs" on public.markets_bot_briefs as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth write markets_bot_briefs" on public.markets_bot_briefs as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text)) with check ((auth.role() = 'authenticated'::text));
create policy authenticated_full_access on public.perk_credits as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy authenticated_all on public.portfolio_history as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Auth read positions" on public.portfolio_positions as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth write positions" on public.portfolio_positions as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth read targets" on public.portfolio_targets as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth write targets" on public.portfolio_targets as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Users manage own photos" on public.progress_photos as PERMISSIVE for ALL to public using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Auth users manage promo_deadlines" on public.promo_deadlines as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users manage own property tax comps" on public.property_tax_comps as PERMISSIVE for ALL to authenticated using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Users manage own property tax disputes" on public.property_tax_disputes as PERMISSIVE for ALL to authenticated using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Users manage own compliance" on public.protocol_compliance as PERMISSIVE for ALL to public using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Authenticated users access protocol_logs" on public.protocol_logs as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users manage own supplies" on public.protocol_supplies as PERMISSIVE for ALL to public using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Users manage own completions" on public.routine_completions as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own routines" on public.routines as PERMISSIVE for ALL to public using ((auth.uid() = user_id));
create policy "Users manage own savings accounts" on public.savings_accounts as PERMISSIVE for ALL to authenticated using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Auth users manage schedule_blocks" on public.schedule_blocks as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Auth users manage schedule_completions" on public.schedule_completions as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users manage own skincare" on public.skincare_routine as PERMISSIVE for ALL to public using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Auth users read subscriptions" on public.subscriptions as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write subscriptions" on public.subscriptions as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users read supplements" on public.supplements as PERMISSIVE for SELECT to public using ((auth.role() = 'authenticated'::text));
create policy "Auth users write supplements" on public.supplements as PERMISSIVE for ALL to public using ((auth.role() = 'authenticated'::text));
create policy "Authenticated users access supplements" on public.supplements as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users can manage own tax lots" on public.tax_lots as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users manage own tax returns" on public.tax_returns as PERMISSIVE for ALL to authenticated using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));
create policy "Auth users manage tax_snapshots" on public.tax_snapshots as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Users can delete own transactions" on public.transactions as PERMISSIVE for DELETE to public using ((auth.uid() = user_id));
create policy "Users can insert own transactions" on public.transactions as PERMISSIVE for INSERT to public with check ((auth.uid() = user_id));
create policy "Users can update own transactions" on public.transactions as PERMISSIVE for UPDATE to public using ((auth.uid() = user_id));
create policy "Users can view own transactions" on public.transactions as PERMISSIVE for SELECT to public using ((auth.uid() = user_id));
create policy "Auth users manage wealth_scenarios" on public.wealth_scenarios as PERMISSIVE for ALL to authenticated using (true) with check (true);
create policy "Authenticated users access workouts" on public.workouts as PERMISSIVE for ALL to authenticated using (true) with check (true);

drop function if exists private.is_owner();
drop table if exists private.app_owners;
drop schema if exists private;

commit;
