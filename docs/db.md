# Database Design

Database: Supabase Postgres

## Concepts

Workspace
A tenant container for tasks. A workspace may be of kind household or work.

Membership
Users gain access to a workspace through workspace_members.
Joining is by invitation only (migration 038). Clients cannot write workspaces or workspace_members, except to
delete their own membership. create_workspace and accept_workspace_invite do the writes and only the service role
can call them.

Task visibility
A task is visible to a user only if there is a task_assignments row for that user.

Per user priority
Priority is stored per user per task via task_assignments.member_sort_key.
Shared tasks may have different priority for different users.

## Tables

### workspaces

id uuid primary key
name text not null
kind text not null, household or work
created_at timestamptz not null

### workspace_invites

id uuid primary key
workspace_id uuid not null references workspaces(id)
email text not null, lowercase; unique per workspace
invited_by_member_id uuid nullable references workspace_members(id)
created_at timestamptz not null

No RLS policy on purpose: only server actions read or write it. Accepting deletes the invite. Tests:
supabase/tests/membership.sql.

### workspace_members

id uuid primary key
workspace_id uuid not null
auth_user_id uuid not null
display_name text not null
role text nullable
created_at timestamptz not null

Notes
auth_user_id refers to auth.users id logically
Unique auth_user_id within a workspace
Unique display_name within a workspace

### task_rules

id uuid primary key
task_id uuid not null unique, references tasks(id) on delete cascade

frequency text not null          daily | weekly | monthly
interval_count int not null      > 0
next_run_at timestamptz not null
is_active boolean not null

default_due_offset_hours int nullable
created_at timestamptz not null

Notes
One rule per task, one task per rule. A recurring task is a single permanent tasks row.
A scheduled function clears completed_at and re-dates the task when next_run_at is reached,
then rolls next_run_at forward by whole intervals. Nothing is inserted, so a repeated run
cannot double-create.
Deleting the task deletes the rule. That is how a recurrence is stopped for good.
All schedule arithmetic runs in America/Los_Angeles.

### board_columns

id uuid primary key
workspace_id uuid not null, references workspaces(id) on delete cascade

name text not null
color text not null                tab20 slug, e.g. tab20-blue
position numeric not null
is_done boolean not null

created_at timestamptz not null

Notes
Columns belong to a workspace and are shared by everyone in it. Any member may add, rename,
recolour or delete one, and the change is immediately everyone's.

At most one is_done column per workspace, enforced by a partial unique index. That column is the
terminal one: a task dragged there is completed, and a completed task always renders there.

Names are unique per workspace case-insensitively (board_columns_workspace_name_key over
(workspace_id, lower(name))). The all-workspaces board merges columns across workspaces by
lower(name), so two workspaces both having "In Progress" produce one column on screen — the
uniqueness rule is what keeps that merge unambiguous within a workspace.

color is checked against the twenty tab20 slugs. That list is duplicated in
src/app/board/colors.ts (TAB20_SLUGS) and in the check constraint; the two must change together.

position orders the columns and is spaced by 1000 so a column can be inserted between two others
without renumbering. Positions need not be unique; the board sorts by (position, name).

A new workspace gets five columns from a seed trigger: Not Started, In Progress, Blocked,
Follow-up, Completed (the last is_done).

### grocery_items

Migrations 026–030 define one product per workspace and normalized name. Products own `name`,
`category`, `needed`, `times_added`, membership attribution and timestamps. The unique name index is
`(workspace_id, lower(btrim(name)))`. `in_stock` defaults false and a lot insert/delete trigger keeps
it synchronized with stock-row existence. The existing state-change trigger maintains `state_changed_at`.

| in_stock | needed | State |
| --- | --- | --- |
| true | false | Pantry |
| true | true | Low stock: pantry and shopping |
| false | true | Out, shopping list |
| false | false | Archived, autocomplete only |

### grocery_lots

Migration 030 moved quantity and expiry off products into purchase batches; migration 031 merged
those into one stock row per product (`grocery_lots_one_per_item`, unique on `item_id`):

| Column | Meaning |
| --- | --- |
| id | uuid primary key |
| item_id | product FK, cascade on delete; unique |
| quantity | positive integer, not null, default 1; RPCs clamp it at 999 (035) |
| expires_on | nullable date between 2020-01-01 and 2100-01-01 |
| expiry_is_estimate | true requires a date |
| created_at | timestamp the row was first created |
| version | int, not null, default 1; every write bumps it (035) |

031's backfill summed each product's batches (uncounted as 1) and kept the earliest-expiring
batch's date and estimate flag. The table keeps its name so RLS, grants and RPCs carry over.

Stock RPCs lock the parent before touching its stock row. `grocery_mark_bought` and a `stock`
`grocery_upsert` merge through `private.grocery_stock_add`: a null quantity counts as 1,
quantities add, and the earlier date wins (a date beats none) with its estimate flag; on a tie a
printed date beats an estimate. `grocery_adjust_quantity` steps the count and the final decrement
deletes the row and sets needed. `grocery_lot_extend` touches only date/estimate;
`grocery_lot_edit` sets quantity/date; `grocery_lot_discard` removes the row.
`grocery_finish` deletes it; `grocery_forget` deletes the product and cascades.

`grocery_mark_bought(…, p_only_if_needed boolean default false)` (034): the shopping list's Bought
passes true, and once the item is no longer needed the call returns the row without adding stock,
so a second phone's tap or a retry counts once. Record purchase on a pantry row passes nothing and
always adds.

Optimistic concurrency (035): the merge, the stepper, edit and extend each bump `version`.
`grocery_lot_edit`, `grocery_lot_extend` and `grocery_lot_discard` take a trailing
`p_expected_version int default null`; under the parent lock, a non-null value that differs from the
row raises `grocery_conflict: …`, which the app shows as "Changed on the other phone — reopen to see
the latest." Null skips the check. Quantities written by `private.grocery_stock_add` and
`grocery_adjust_quantity` are clamped at 999, the form limit.

Authenticated clients can read products and stock under workspace-membership RLS. Direct table
writes are revoked; authenticated callers cannot execute the stock RPCs. Server actions independently
authorize the stored workspace, then call service-role-only RPCs with empty search paths.
Product name/category edits use an authorized admin table update. Shopping name edits omit category.
Category slugs remain duplicated in `categories.ts` and the SQL check constraint (latest: migration
032, which added `dals`, `grains`, `condiments`, `nuts`); `categories.test.ts` parses the newest
constraint and fails on drift. Slugs are only ever added — renaming one would break the deployed app
and stored rows during the window a migration auto-applies. Migration 033 is a one-time data fix that
moved existing household items out of the pantry default; it changes categories only, never stock.
`grocery_category_suggestions` (036) caches a Decisions API category by household and normalized
name. It has no authenticated policy: only membership-checked server actions use the service role
to read or insert, and the primary key makes concurrent suggestions converge on one saved row.

### recipes

Household recipes (037): name, servings, note, steps (one per line) and `ingredients`, a jsonb array
of `{ name, amount, staple }` validated by `recipe-schema.ts`. Ingredients are not a child table
because they are only read and written with their recipe. They refer to pantry items by name, with no
foreign key. Members can select through RLS; direct writes are revoked and go through
membership-checked server actions.

### tasks

id uuid primary key
workspace_id uuid nullable, set on root tasks only

parent_task_id uuid nullable

title text not null
description text nullable

due_at timestamptz nullable
completed_at timestamptz nullable

board_column_id uuid nullable, references board_columns(id) on delete restrict

created_by_member_id uuid nullable
created_at timestamptz not null

Notes
Subtasks are rows with parent_task_id set.

Every root task sits in a board column and no subtask does:
check ((parent_task_id is null) = (board_column_id is not null)). Subtasks appear only inside their
parent, so the board never has to place one.

The board_column_id FK is on delete restrict, deliberately: a column can only be removed through
delete_board_column, which reassigns every task in it first. There is no path that silently drops a
task's column, and no cascade that would delete tasks along with a column.

Completion is not stored twice. completed_at remains the single fact; the board derives a completed
task's placement from it, which is why a completed task shows in the terminal column whatever
board_column_id it still carries.

A workspace is recorded once per task tree, on the root task. Migration 011 enforces
check ((parent_task_id is null) = (workspace_id is not null)), so a subtask cannot carry a workspace
and therefore cannot disagree with its parent. A subtask's workspace is resolved through
parent_task_id — private.task_workspace(task_id) does this for the RLS policies.

Subtasks are one level deep. Nothing in the schema enforces the depth; addSubtask rejects a parent
that is itself a subtask, and private.task_workspace walks up to the root regardless.

A task may be moved to another workspace only through move_task_workspace (migration 011). The
workspace write is one row, but member ids are workspace-scoped, so the assignments of the root task
and every subtask are deleted and rebuilt for members of the destination — all in one transaction.

### task_assignments

task_id uuid not null
member_id uuid not null

member_sort_key numeric not null
assigned_at timestamptz not null

Primary key
task_id, member_id

Notes
Defines both visibility and ordering for a given user.
My tasks are tasks with an assignment row for the current member.
Shared tasks are tasks with more than one assignment row.
Ordering for the current user uses member_sort_key.

### task_updates

id uuid primary key
task_id uuid not null
member_id uuid not null
created_at timestamptz not null
update_text text not null

Notes
Updates are text only.
Speech to text is performed at input time in the client or via a transcription API.
Audio is never stored.

## Indexing

Indexes should exist on:

tasks.workspace_id, tasks.parent_task_id, tasks.board_column_id
board_columns.(workspace_id, position)
task_assignments.member_id, task_assignments.member_sort_key
task_rules.next_run_at (partial, where is_active)
task_updates.task_id, task_updates.created_at
workspace_members.workspace_id, workspace_members.auth_user_id


## Daily reminders (migrations 022–025)

`notification_prefs` is keyed by auth user and stores email/push opt-ins, work and personal email
addresses, digest time, IANA timezone, and soon-window days. Owner-only RLS covers reads and writes.
`digest_time` is constrained to a quarter hour (migration 025) because the dispatcher only ticks
every 15 minutes. Workspace `kind` routes `work` tasks to work email and every other kind to
personal email, independent of workspace names. Assignment membership still determines task visibility and priority.

`push_subscriptions` stores each user's browser endpoint and encryption keys with owner-only RLS.
`notification_log` is service-role-only, unique on `(user_id, period_key, channel)`. Channels are
`email_work`, `email_personal`, and `push`; period keys are local dates. Rows hold a frozen payload,
claim token/time, attempted/sent timestamps, and delivered push endpoints. `claim_notification` is a
service-role-only invoker RPC that atomically inserts or reclaims an expired ten-minute lease.
An ambiguous email attempt is not reclaimable, avoiding automatic duplicate SMTP delivery.

`private.dispatch_daily_reminders` reads the URL and cron secret from Vault and uses `pg_net` to call
the reminder route every fifteen minutes. Without both Vault values the scheduled function is inert.
See [Daily reminders](reminders.md) for claim and retry semantics, and
[reminder setup](reminders-setup.md) for deployment and recipient configuration.

## Money (migration 039)

`money_entries` holds household income and expenses in integer cents. `money_cards` holds nicknames, never numbers;
`money_card_rewards` what each card earns; `money_budgets` the amount per category from a month on; `money_progress`
the last month a household finished entering. `money_month_totals` is a view that sums entries under the reader's own RLS.

Members of the household can read. Nobody writes directly: `src/app/money/actions.ts` checks membership and that the
workspace is a household. Composite foreign keys refuse a card or member of another household. `batch_id` and
`batch_index` make a repeated save add nothing. Tests: `supabase/tests/money.sql`.

`is_major` marks a cost paid from running savings, which never counts against the month. `claim` marks an expense to get
back from the office or for medical, and on a repayment says which of the two it repays.
