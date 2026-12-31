\pset format unaligned
\pset tuples_only on
create or replace function pg_temp.probe(claims text, r text) returns text language plpgsql as $$
declare out text := ''; n int; t text;
begin
  execute format('set local role %I', r);
  perform set_config('request.jwt.claims', claims, true);
  foreach t in array array['action_items','transactions','estate_documents','balance_snapshots','documents','document_chunks','perk_credits','tax_lots','plaid_items'] loop
    execute format('select count(*) from public.%I', t) into n;
    out := out || t || '=' || n || ' ';
  end loop;
  begin insert into public.action_items(note) values ('x'); out := out || 'ins_action=ok '; exception when others then out := out || 'ins_action=DENIED '; end;
  begin insert into public.transactions(user_id,note) values (auth.uid(),'x'); out := out || 'ins_txn_own=ok '; exception when others then out := out || 'ins_txn_own=DENIED '; end;
  begin insert into public.transactions(user_id,note) values ('2ae5eb2e-f44a-4351-9a40-00430af2fe22','x'); out := out || 'ins_txn_other=ok '; exception when others then out := out || 'ins_txn_other=DENIED '; end;
  execute 'update public.balance_snapshots set note = note'; get diagnostics n = row_count; out := out || 'upd_bs=' || n;
  reset role;
  return out;
end $$;
begin; select 'owner aal2   : ' || pg_temp.probe('{"sub":"f78acf02-20ac-42fb-8654-44876239c26d","role":"authenticated","aal":"aal2"}','authenticated'); rollback;
begin; select 'owner aal1   : ' || pg_temp.probe('{"sub":"f78acf02-20ac-42fb-8654-44876239c26d","role":"authenticated","aal":"aal1"}','authenticated'); rollback;
begin; select 'old login    : ' || pg_temp.probe('{"sub":"2ae5eb2e-f44a-4351-9a40-00430af2fe22","role":"authenticated","aal":"aal2"}','authenticated'); rollback;
begin; select 'stranger     : ' || pg_temp.probe('{"sub":"00000000-0000-0000-0000-0000000000ee","role":"authenticated","aal":"aal1"}','authenticated'); rollback;
begin; select 'anon         : ' || pg_temp.probe('{"role":"anon"}','anon'); rollback;
begin; select 'service_role : ' || pg_temp.probe('{"role":"service_role"}','service_role'); rollback;
