-- Household recipes. Ingredients live in the row as jsonb rather than a child table: they are only
-- ever read and written with their recipe, so one row makes every save all-or-nothing. They refer to
-- pantry items by name, not id, so a match appears by itself once the item is added to the pantry.
create table public.recipes (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces(id) on delete cascade,
  name                text not null,
  servings            text null,
  note                text null,
  -- [{ "name": text, "amount": text | null, "staple": boolean }], validated in recipe-schema.ts.
  ingredients         jsonb not null,
  steps               text null,
  added_by_member_id  uuid null references public.workspace_members(id) on delete set null,
  created_at          timestamptz not null default now(),

  constraint recipes_name_len check (length(btrim(name)) between 1 and 120),
  constraint recipes_ingredients_array check (
    jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) between 1 and 60
  )
);

create index recipes_workspace_idx on public.recipes (workspace_id);

alter table public.recipes enable row level security;

create policy "recipes_select" on public.recipes
  for select to authenticated
  using ( private.is_workspace_member(workspace_id) );

-- Members read directly; writes go through server actions, which check membership and household kind.
revoke all on table public.recipes from public, anon, authenticated;
grant select on table public.recipes to authenticated;
grant select, insert, update, delete on table public.recipes to service_role;
