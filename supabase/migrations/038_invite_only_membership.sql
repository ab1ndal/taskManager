-- Membership becomes invite-only. Until now any signed-in user could read every workspace's name and
-- insert their own membership row, which opened all household data to anyone who could sign up.
drop policy if exists "workspace_members_insert_self" on public.workspace_members;
drop policy if exists "workspaces_insert" on public.workspaces;
drop policy if exists "workspaces_select" on public.workspaces;
create policy "workspaces_select" on public.workspaces
  for select to authenticated
  using ( private.is_workspace_member(id) );

revoke insert, update, delete on public.workspaces from anon, authenticated;
revoke insert, update on public.workspace_members from anon, authenticated;

create table public.workspace_invites (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces(id) on delete cascade,
  email                 text not null,
  invited_by_member_id  uuid null references public.workspace_members(id) on delete set null,
  created_at            timestamptz not null default now(),
  constraint workspace_invites_email_normalized check (email = lower(btrim(email)) and length(email) between 3 and 254),
  constraint workspace_invites_one_per_email unique (workspace_id, email)
);
create index workspace_invites_email_idx on public.workspace_invites (email);

-- No policy on purpose: an invite is read and written only by server actions, which check that the
-- caller is a member (to invite) or owns the verified address (to accept).
alter table public.workspace_invites enable row level security;
revoke all on public.workspace_invites from public, anon, authenticated;
grant select, insert, update, delete on public.workspace_invites to service_role;

-- Workspace and first member in one transaction, so a failure cannot leave a workspace nobody can open.
create function public.create_workspace(p_user_id uuid, p_name text, p_kind text, p_display_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.workspaces (name, kind) values (btrim(p_name), p_kind) returning id into v_id;
  insert into public.workspace_members (workspace_id, auth_user_id, display_name, role)
  values (v_id, p_user_id, p_display_name, 'owner');
  return v_id;
end;
$$;

-- Consumes the invite and adds the member together. p_email must come from the verified session.
create function public.accept_workspace_invite(p_invite_id uuid, p_user_id uuid, p_email text, p_display_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_workspace uuid;
begin
  delete from public.workspace_invites
  where id = p_invite_id and email = lower(btrim(p_email))
  returning workspace_id into v_workspace;
  if v_workspace is null then
    raise exception 'invite_not_found' using errcode = 'P0002';
  end if;
  insert into public.workspace_members (workspace_id, auth_user_id, display_name)
  values (v_workspace, p_user_id, p_display_name)
  on conflict (workspace_id, auth_user_id) do nothing;
  return v_workspace;
end;
$$;

revoke all on function public.create_workspace(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.accept_workspace_invite(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_workspace(uuid, text, text, text) to service_role;
grant execute on function public.accept_workspace_invite(uuid, uuid, text, text) to service_role;
