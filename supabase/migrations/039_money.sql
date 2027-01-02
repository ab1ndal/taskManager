-- Household money: what came in, what went out, budgets, and which card earns most where.
-- Amounts are integer cents. Category slugs are duplicated in src/app/money/categories.ts;
-- categories.test.ts fails on drift.

-- Target for the composite foreign keys below, which make a cross-household reference impossible.
alter table public.workspace_members
  add constraint workspace_members_workspace_id_id_key unique (workspace_id, id);

create function private.is_household(ws uuid)
returns boolean language sql security definer stable set search_path = '' as $$
  select exists (select 1 from public.workspaces w where w.id = ws and w.kind = 'household');
$$;
revoke all on function private.is_household(uuid) from public, anon;
grant execute on function private.is_household(uuid) to authenticated, service_role;

create table public.money_cards (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  name             text not null,
  owner_member_id  uuid null,
  archived_at      timestamptz null,
  created_at       timestamptz not null default now(),
  constraint money_cards_name_len check (length(btrim(name)) between 1 and 60),
  -- A name, never a number: seven or more digits in a row is a card number being typed in.
  constraint money_cards_no_number check (regexp_replace(name, '[ -]', '', 'g') !~ '[0-9]{7,}'),
  constraint money_cards_workspace_id_id_key unique (workspace_id, id),
  constraint money_cards_owner_fk foreign key (workspace_id, owner_member_id)
    references public.workspace_members (workspace_id, id) on delete set null (owner_member_id)
);
create unique index money_cards_workspace_name_key on public.money_cards (workspace_id, lower(btrim(name)));

-- One earning rule. Neither category nor merchant = the card's base rate on everything.
create table public.money_card_rewards (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null,
  card_id       uuid not null,
  category      text null,
  merchant      text null,
  rate_bp       int  not null,
  starts_on     date not null,
  ends_on       date null,
  cap_cents     int  null,
  cap_period    text null,
  constraint money_card_rewards_card_fk foreign key (workspace_id, card_id)
    references public.money_cards (workspace_id, id) on delete cascade,
  constraint money_card_rewards_one_target check (category is null or merchant is null),
  constraint money_card_rewards_category check (category in (
    'rent','groceries','restaurants','car','transit','utilities','subscriptions','medical','wellness','shopping',
    'home','entertainment','gifts','education','travel','fees','office','other')),
  constraint money_card_rewards_merchant_len check (length(btrim(merchant)) between 1 and 60),
  constraint money_card_rewards_rate check (rate_bp between 1 and 10000),
  constraint money_card_rewards_dates check (ends_on is null or ends_on >= starts_on),
  constraint money_card_rewards_cap check (
    (cap_cents is null) = (cap_period is null) and cap_cents > 0 and cap_period in ('month','quarter','year'))
);
create index money_card_rewards_card_idx on public.money_card_rewards (workspace_id, card_id);

create table public.money_entries (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces(id) on delete cascade,
  kind                  text not null,
  entry_date            date not null,
  amount_cents          int  not null,
  description           text not null,
  category              text null,
  income_source         text null,
  subscription_type     text null,
  -- Money to get back: on an expense, who should repay it; on an income, which claim it repays.
  claim                 text null,
  is_unplanned          boolean not null default false,
  is_major              boolean not null default false,
  card_id               uuid null,
  member_id             uuid null,
  entered_by_member_id  uuid null,
  batch_id              uuid not null,
  batch_index           int  not null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint money_entries_date check (entry_date between '2000-01-01' and '2100-01-01'),
  constraint money_entries_amount check (amount_cents between 1 and 100000000),
  constraint money_entries_description_len check (length(btrim(description)) between 1 and 200),
  constraint money_entries_category check (category in (
    'rent','groceries','restaurants','car','transit','utilities','subscriptions','medical','wellness','shopping',
    'home','entertainment','gifts','education','travel','fees','office','other')),
  constraint money_entries_income_source check (income_source in ('salary','reimbursement','refund','other')),
  constraint money_entries_claim check (claim is null or claim in ('office','medical') and (kind = 'expense' or income_source = 'reimbursement')),
  constraint money_entries_subscription_type check (subscription_type is null or
    subscription_type in ('streaming','software','storage','news_learning','wellness','other') and category = 'subscriptions'),
  constraint money_entries_kind_shape check (
    (kind = 'expense' and category is not null and income_source is null)
    or (kind = 'income' and category is null and income_source is not null
        and card_id is null and not is_unplanned and not is_major)),
  -- A retried save finds its own rows instead of adding them twice.
  constraint money_entries_batch_key unique (workspace_id, batch_id, batch_index),
  constraint money_entries_card_fk foreign key (workspace_id, card_id)
    references public.money_cards (workspace_id, id) on delete restrict,
  constraint money_entries_member_fk foreign key (workspace_id, member_id)
    references public.workspace_members (workspace_id, id) on delete set null (member_id),
  constraint money_entries_entered_by_fk foreign key (workspace_id, entered_by_member_id)
    references public.workspace_members (workspace_id, id) on delete set null (entered_by_member_id)
);
create index money_entries_workspace_date_idx on public.money_entries (workspace_id, entry_date desc);
create index money_entries_card_idx on public.money_entries (workspace_id, card_id) where card_id is not null;
create index money_entries_member_idx on public.money_entries (workspace_id, member_id);
create index money_entries_entered_by_idx on public.money_entries (workspace_id, entered_by_member_id);

-- A budget holds from its month until a later row for the same slot. Null amount = no budget from here.
create table public.money_budgets (
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  slot          text not null,
  month         date not null,
  amount_cents  int  null,
  primary key (workspace_id, slot, month),
  constraint money_budgets_slot check (slot in ('total',
    'rent','groceries','restaurants','car','transit','utilities','subscriptions','medical','wellness','shopping',
    'home','entertainment','gifts','education','travel','fees','office','other')),
  constraint money_budgets_month check (extract(day from month) = 1),
  constraint money_budgets_amount check (amount_cents between 0 and 100000000)
);

-- Entries arrive a month or two late, so averages count only months up to this one.
create table public.money_progress (
  workspace_id      uuid primary key references public.workspaces(id) on delete cascade,
  finished_through  date not null check (extract(day from finished_through) = 1)
);

-- Members of the household read. Nobody writes directly, not even a member: writes go through server
-- actions that check membership and validate. restrictive = also required, whatever policy is added later.
do $$
declare t text;
begin
  foreach t in array array['money_cards','money_card_rewards','money_entries','money_budgets','money_progress'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_workspace_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (private.is_workspace_member(workspace_id) and private.is_household(workspace_id))', t || '_household_only', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select on table public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

-- Summed in Postgres because the API returns at most 1000 rows, which the entries already exceed.
-- security_invoker makes the reader's own row security apply.
create view public.money_month_totals with (security_invoker = true) as
select workspace_id,
       date_trunc('month', entry_date)::date as month,
       kind, category, income_source, is_major,
       sum(amount_cents)::bigint as amount_cents,
       coalesce(sum(amount_cents) filter (where claim = 'office'), 0)::bigint as office_cents,
       coalesce(sum(amount_cents) filter (where claim = 'medical'), 0)::bigint as medical_cents,
       coalesce(sum(amount_cents) filter (where is_unplanned), 0)::bigint as unplanned_cents,
       count(*)::int as entries
from public.money_entries
group by 1, 2, 3, 4, 5, 6;
revoke all on public.money_month_totals from public, anon, authenticated;
grant select on public.money_month_totals to authenticated, service_role;
