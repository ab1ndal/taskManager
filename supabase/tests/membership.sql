-- Two households, one member each, and a stranger. Every check raises on failure.
-- Run on the dev project only, after migration 038, inside a transaction that is rolled back:
--   psql "$DEV_DB_URL" -v ON_ERROR_STOP=1 -c begin -f supabase/tests/membership.sql -c rollback
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'expected % from: %', want, q;
exception when others then
  if sqlstate <> want then raise exception 'expected %, got % (%) from: %', want, sqlstate, sqlerrm, q; end if;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated, anon;

insert into auth.users (id, email) values
 ('a0000000-0000-4000-8000-000000000001','invite-a@example.com'),
 ('a0000000-0000-4000-8000-000000000002','invite-b@example.com'),
 ('a0000000-0000-4000-8000-000000000003','invite-c@example.com');
create temp table ws as select
  public.create_workspace('a0000000-0000-4000-8000-000000000001','T invite A','household','A') as a,
  public.create_workspace('a0000000-0000-4000-8000-000000000002','T invite B','household','B') as b;
grant select on ws to authenticated, anon;
insert into public.workspace_invites (id, workspace_id, email)
  select 'e0000000-0000-4000-8000-000000000001', a, 'invite-c@example.com' from ws;

-- A stranger sees no workspace and cannot get in, create one directly, or read invites. The insert
-- has no "returning": that fails on the select policy instead and would hide an open insert.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ begin
  if exists (select 1 from public.workspaces) then raise exception 'stranger sees workspaces'; end if;
  if exists (select 1 from public.workspace_members) then raise exception 'stranger sees members'; end if;
end $$;
select pg_temp.fails($q$insert into public.workspace_members (workspace_id,auth_user_id,display_name) select a,'a0000000-0000-4000-8000-000000000003','C' from ws$q$, '42501');
select pg_temp.fails($q$insert into public.workspaces (name,kind) values ('x','household')$q$, '42501');
select pg_temp.fails($q$select * from public.workspace_invites$q$, '42501');
select pg_temp.fails($q$select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','invite-c@example.com','C')$q$, '42501');
select pg_temp.fails($q$select public.create_workspace('a0000000-0000-4000-8000-000000000003','x','household','C')$q$, '42501');

-- A member sees their own workspace only, and cannot move their membership to another.
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ begin
  if (select count(*) from public.workspaces) <> 1 then raise exception 'member must see one workspace'; end if;
end $$;
select pg_temp.fails($q$update public.workspace_members set workspace_id = (select b from ws)$q$, '42501');
reset role;

-- The wrong address is refused; the right one joins once.
select pg_temp.fails($q$select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','invite-b@example.com','B')$q$, 'P0002');
select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','Invite-C@example.com','C');
select pg_temp.fails($q$select public.accept_workspace_invite('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000003','invite-c@example.com','C')$q$, 'P0002');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ begin
  if (select count(*) from public.workspace_members) <> 2 then raise exception 'joined member must see both members'; end if;
end $$;
reset role;
select 'MEMBERSHIP PASSED';
