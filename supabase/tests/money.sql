-- Needs migrations 038 and 039. Dev project only, inside a transaction that is rolled back:
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -c begin -f supabase/tests/money.sql -c rollback
-- Two households, one member each, and a stranger. Every check raises on failure.
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'expected % from: %', want, q;
exception when others then
  if sqlstate <> want then raise exception 'expected %, got % (%) from: %', want, sqlstate, sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated, anon;
insert into auth.users (id, email) values
 ('a0000000-0000-4000-8000-000000000001','money-a@example.com'),
 ('a0000000-0000-4000-8000-000000000002','money-b@example.com'),
 ('a0000000-0000-4000-8000-000000000003','money-c@example.com');
create temp table ws as select
  public.create_workspace('a0000000-0000-4000-8000-000000000001','T money A','household','A') as a,
  public.create_workspace('a0000000-0000-4000-8000-000000000002','T money B','household','B') as b,
  public.create_workspace('a0000000-0000-4000-8000-000000000001','T money W','work','A') as w;
grant select on ws to authenticated, anon;
insert into public.money_cards (id, workspace_id, name) select 'c0000000-0000-4000-8000-00000000000a', a, 'Card A' from ws;
insert into public.money_cards (id, workspace_id, name) select 'c0000000-0000-4000-8000-00000000000b', b, 'Card B' from ws;
insert into public.money_entries (workspace_id, kind, entry_date, amount_cents, description, category, card_id, batch_id, batch_index)
  select a, 'expense', date '2026-01-05', 1000, 'x', 'groceries', 'c0000000-0000-4000-8000-00000000000a'::uuid, 'd0000000-0000-4000-8000-000000000001'::uuid, 0 from ws
  union all select w, 'expense', date '2026-01-05', 1000, 'work', 'other', null, 'd0000000-0000-4000-8000-000000000001'::uuid, 0 from ws;
-- shape rules
insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,income_source,claim,batch_id,batch_index)
  select b,'income',date '2026-01-05',1,'x','salary',null,'d0000000-0000-4000-8000-000000000002'::uuid,0 from ws
  union all select b,'income',date '2026-01-05',1,'x','reimbursement','medical','d0000000-0000-4000-8000-000000000002'::uuid,1 from ws;
insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,category,subscription_type,batch_id,batch_index)
  select b,'expense','2026-01-05',1,'x','subscriptions','streaming',gen_random_uuid(),0 from ws;
select pg_temp.fails($q$insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,category,subscription_type,batch_id,batch_index) select b,'expense','2026-01-05',1,'x','rent','streaming',gen_random_uuid(),0 from ws$q$, '23514');
select pg_temp.fails($q$insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,category,card_id,batch_id,batch_index) select a,'expense','2026-01-05',1,'x','other','c0000000-0000-4000-8000-00000000000b',gen_random_uuid(),0 from ws$q$, '23503');
select pg_temp.fails($q$insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,batch_id,batch_index) select a,'expense','2026-01-05',1,'x',gen_random_uuid(),0 from ws$q$, '23514');
select pg_temp.fails($q$insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,income_source,is_major,batch_id,batch_index) select a,'income','2026-01-05',1,'x','salary',true,gen_random_uuid(),0 from ws$q$, '23514');
select pg_temp.fails($q$insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,category,batch_id,batch_index) select a,'expense','2026-01-05',1,'x','other','d0000000-0000-4000-8000-000000000001',0 from ws$q$, '23505');
select pg_temp.fails($q$insert into public.money_entries (workspace_id,kind,entry_date,amount_cents,description,income_source,claim,batch_id,batch_index) select a,'income','2026-01-05',1,'x','salary','medical',gen_random_uuid(),0 from ws$q$, '23514');
select pg_temp.fails($q$insert into public.money_cards (workspace_id,name) select a,'Visa 4111 1111 1111 1111' from ws$q$, '23514');
select pg_temp.fails($q$insert into public.money_card_rewards (workspace_id,card_id,rate_bp,starts_on,cap_cents) select a,'c0000000-0000-4000-8000-00000000000a',100,'2026-01-01',5 from ws$q$, '23514');
select pg_temp.fails($q$insert into public.money_budgets select a,'total','2026-01-02',5 from ws$q$, '23514');
-- member of A: sees A, not B, and not the work workspace's row; cannot write
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  if (select count(*) from public.money_entries) <> 1 then raise exception 'member A entries: %', (select count(*) from public.money_entries); end if;
  if (select count(*) from public.money_cards) <> 1 then raise exception 'member A cards'; end if;
  if (select sum(amount_cents) from public.money_month_totals) <> 1000 then raise exception 'member A totals'; end if;
end $$;
select pg_temp.fails($q$update public.money_entries set amount_cents = 1$q$, '42501');
select pg_temp.fails($q$delete from public.money_entries$q$, '42501');
-- stranger: sees nothing and cannot get in
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}';
do $$ begin
  if exists (select 1 from public.money_entries) or exists (select 1 from public.money_month_totals) or exists (select 1 from public.money_cards) then raise exception 'stranger sees money'; end if;
  if exists (select 1 from public.workspaces) then raise exception 'stranger sees workspaces'; end if;
end $$;
select pg_temp.fails($q$insert into public.workspace_members (workspace_id,auth_user_id,display_name) select a,'a0000000-0000-4000-8000-000000000003','Mallory' from ws$q$, '42501');
select pg_temp.fails($q$select public.create_workspace('a0000000-0000-4000-8000-000000000003','x','household','x')$q$, '42501');
select pg_temp.fails($q$select * from public.workspace_invites$q$, '42501');
set local role anon;
select pg_temp.fails($q$select * from public.money_entries$q$, '42501');
select pg_temp.fails($q$select * from public.money_month_totals$q$, '42501');
-- invites: wrong address refused, right address joins once
reset role;
insert into public.workspace_invites (id, workspace_id, email) select 'e0000000-0000-4000-8000-000000000001', a, 'money-c@example.com' from ws;
select pg_temp.fails($q$select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','money-b@example.com','B')$q$, 'P0002');
select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','Money-C@example.com','C') is not null as joined;
select pg_temp.fails($q$select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','money-c@example.com','C')$q$, 'P0002');
-- a member who leaves keeps the household's entries
update public.money_entries e set member_id = m.id from public.workspace_members m, ws where m.workspace_id = ws.a and m.auth_user_id = 'a0000000-0000-4000-8000-000000000001' and e.workspace_id = ws.a;
delete from public.workspace_members m using ws where m.workspace_id = ws.a and m.auth_user_id = 'a0000000-0000-4000-8000-000000000001';
do $$ begin if (select count(*) from public.money_entries e, ws where e.workspace_id = ws.a and member_id is null) <> 1 then raise exception 'leaving lost an entry'; end if; end $$;
-- deleting a household deletes its money even when a card is in use
delete from public.workspaces where id in (select a from ws);
select 'ALL PASSED';
