# Product Specification

This application is a task manager that supports multiple workspaces.

Users must be able to access the system from anywhere.

Two workspace types must exist:

Household workspace
Used for household tasks


Work workspace
Used for work related tasks

Anyone signed in can create a workspace. Only an invited person can join an existing one: a member enters
their email on the Workspaces screen, and they accept there after signing in with that address. No email is
sent. The last member cannot leave, because nobody could be invited back.

A user can switch between workspaces or view all workspaces together. A user can assign the task to themselves or to another user in the workspace. Alternatively, the user can indicate that the task is shared.

## Task Types

Tasks may be:

Personal tasks
Shared tasks
Recurring tasks
Tasks with deadlines
Tasks without deadlines
Subtasks within tasks

## Visibility and Views

A user must only see tasks that are relevant to them.

Relevant means
A task is assigned to the current user.

Views within the selected workspace scope:

Relevant Tasks
All tasks assigned to the current user

Shared Tasks
Subset of Relevant Tasks that are assigned to more than one member

Tasks not assigned to the current user must not be shown.

## Board View

A kanban view of the same tasks the list view shows, at /board.

The board shows root tasks only, as cards carrying title, deadline and workspace. Subtasks,
descriptions and updates stay out of the card body. Pressing an open card opens the existing task
editor in a modal. The card menu offers edit, complete/reopen, delete and “Move to column…”.
The move dialog can reach columns outside the visible board and uses the same completion rules as
dragging, while preserving personal priority. Titles wrap so they remain readable on a phone.

In a single-workspace view, active columns offer “Add task” prefilled with that column and workspace.

Columns are defined per workspace and shared by that workspace's members. Any member may add,
rename, recolour or delete a column from Settings → Board, and the change applies to everyone in
that workspace. The all-workspaces board merges columns of the same name across workspaces.

Moving a task between columns moves it for every assignee. Vertical order within a column stays per
user — the same member_sort_key ordering the list view uses.

The seeded Completed column is the workspace's completed column. Settings can rename, recolor,
reorder or delete it; changing which column has this role is not currently available.
Dragging a task there completes it,
with the existing subtask rules; dragging it out reopens it. A completed task always appears in that
column, whichever column it was in before.

The completed column shows the last 7 days by default and expands on request.

Columns can be dragged into a different order from Settings → Board, including the completed column:
the board renders whatever order the columns are given.

Deleting a column asks where each of its tasks should go, one destination per task. Renaming a
column never moves a task.

Default columns for a new workspace: Not Started, In Progress, Blocked, Follow-up, Completed.

## Task Properties

Tasks contain:

title
description
due_at optional
completed_at
assigned users
parent task for subtasks

## Task Priority

Each user maintains their own consistent priority list.

Ordering is per user.

Shared tasks may have different priority for different users.

Tasks can be moved up or down the priority list.

Ordering must work:

within top level tasks
within subtasks of a parent

## Deadline Colors

Red
Task is overdue

Yellow
Task due within 24 hours

Green
Task has sufficient time remaining

Completed tasks appear neutral or grey colored. A task is completed when the entire task and all its subtasks are marked as complete.

Tasks without deadlines appear green.

## Updates and Speech to Text

Tasks support updates.

Updates are stored as text only with the date stamp.

Users can create updates by typing or by using speech to text dictation.

Speech to text happens during input and users can edit the text before saving.

Audio must never be stored.

On /groceries, "Dictate items" has its own Record button, which works in the installed iPhone app
where the browser's speech recognition does not. The clip is held in memory, sent once to OpenAI
(`gpt-transcribe`) for transcription with the workspace's item names plus a fixed list of common
Hindi grocery words (daal, naan, atta, …) as keyword hints, and dropped;
it is never written to the database, storage or logs. OpenAI may retain API inputs for up to 30
days for abuse monitoring unless the account has zero data retention — the product rule is about
this app not storing audio. The text lands in the editable textarea and nothing is parsed until the
user taps Parse. Recordings stop at two minutes.

When transcribing or parsing fails, the sheet says why rather than "Something went wrong": dictation
is unavailable (key missing or rejected, quota exhausted — type items instead), busy (rate limited —
try again in a minute), or took too long (each OpenAI call gives up after 30 seconds). Dictation is
only offered in household workspaces, and both actions refuse any other workspace.

When adding to the pantry, an expiry said for an item ("milk expiring Friday", "paneer good till
the 5th", "bread lasts three more days") is resolved to a date against today in the app's timezone
and prefilled in that item's review row, where it can be changed or cleared. An item with no spoken
expiry — or a cleared one — gets the category's shelf-life estimate, exactly as a typed pantry add
does. The shopping list never stores expiry, so it is ignored there.

In the pantry, "Scan receipt" takes or picks a photo of a grocery receipt. The phone shrinks it, it is
sent once to OpenAI (`gpt-6-luna`) with the household's item names, and it is never stored. Each line
is matched to an existing item where one fits, ignoring brand, variety, size and "organic" (red onions
add to Onions) but not across different products (coconut milk is not Milk). The same review screen as
dictation shows every match; nothing is added until it is confirmed. A matched item that was on the
shopping list comes off it. Receipts carry no expiry, so the category estimate applies, and an item
already in stock keeps the earlier of the two dates.

## Recurring Tasks

Users can create recurring tasks.

Supported frequencies:

daily
weekly
monthly

Any interval of these is allowed, so "every 3 days" and "every 2 weeks" are both expressible.

A recurring task is a single permanent task that automatically reactivates at each occurrence.

Switching Repeats off pauses the schedule rather than deleting it: the task stops reactivating, but
its cadence is kept and switching Repeats back on resumes it unchanged. Deleting the task is what
ends a recurrence for good.

## Subtasks

Tasks may contain subtasks.

Subtasks behave like tasks and can be viewed within the parent task.

Subtasks can:

have deadlines
have assignees
have updates
be reordered

## Groceries

`/groceries` opens the shopping list by default; Pantry is the other view of the same household
workspace's items. View navigation retains the selected workspace. Grocery visibility is workspace
membership, not task assignment: every member can read, add, edit, archive, and permanently forget
any item. This is the deliberate exception to task assignment visibility.

Need adds an item to the shopping list without removing it from the pantry (low stock). Bought
returns it to the pantry and removes it from the list. Finished clears pantry details and puts
the item on the list; removing it from there archives it. Archived names remain available for autocomplete.

Each item has one stock record: a quantity and an optional expiry. A purchase merges into it —
quantities add, and the earlier of the old and new expiry is kept (a date beats no date). Quantity
defaults to 1 whenever none is given, typed or dictated, so every pantry item has a count and a
−/+ stepper. Reaching zero removes it from the pantry and adds it to the shopping list.
Steps and Need show at once and save in the background, a quick run of steps as one change. A row
stepped to zero stays until the tapping stops, so + can still correct it. A failed save puts the row
back and says so.

Adding a name in the pantry opens a dialog asking for quantity (prefilled 1), expiry (none, a
printed date, or a category estimate) and category (the stored one for a known name). Bought and
Record purchase open the same quantity and expiry fields. Shopping-list adds save immediately.
Adding to the pantry by typing, dictating or scanning a receipt takes the item off the shopping
list, as Bought does. If only that last step fails, the stock is kept and a message says so.

Recipes is the third view. "Add recipe" takes up to three screenshots of one recipe and an optional
note; they are read in one OpenAI call (`gpt-6-luna`, with the household's item names) and never
stored. The result is corrected on a review screen before anything is saved. A recipe lists what to
Buy and what You have by comparing names with what is in stock, never amounts. Singular and plural
names match, and the list receives the pantry's own name, without amounts. Missing ingredients start
ticked, except staples (salt, oil, dry spices); items already on the shopping list cannot be added
twice. Every household member can add, edit and delete recipes.

A new name nobody has categorised gets a silent keyword guess (category-suggest.ts) instead of
defaulting to pantry: it prefills the pantry dialog's selector and is stored for a shopping-list add.
The vocabulary covers a vegetarian Indian household in the US, Hindi and English names alike. When
no keyword matches, OpenAI's Decisions API chooses from the same 13 slugs; the normalized name and
answer are cached per household so it is never asked twice. An answer below 60% confidence is
discarded: the item goes to pantry and nothing is cached. A known product always keeps its stored
category, and an unavailable or invalid model answer still falls back to pantry without blocking Add.
The 13 categories are Fruits & vegetables, Dairy, eggs & tofu, Bread & bakery, Frozen, Dals, beans &
lentils, Atta, rice & grains, Masalas & spices, Sauces, pickles & chutneys, Dry fruits, nuts & seeds,
Snacks, namkeen & sweets, Chai, coffee & drinks, Baking & other pantry, and Household.

Product editing changes name, category, quantity and expiry in the pantry and name only in shopping. Shopping has no
category controls, tags, filters or category ordering; it sorts alphabetically. Pantry retains
category filtering above 15 items, expiry/name sorting, and a search field. Search matches any part
of the name, ignoring case, spaces and hyphens; typo matches (one slip from 4 letters, two from 8)
follow under a "Similar" heading, and queries under 4 letters match exactly only. An expired item
appears once, in the list, with an amber badge and inline Still good and Gone. Estimates use a
muted `~` and expired stock uses amber, never task-deadline red.

The pantry is laid out for a phone. Only the name field and Add stay pinned (below the nav) while
scrolling; dictation scrolls away with the page. Expiry reads as time
left ("today", "tomorrow", "3 days left") inside a week and as a short date ("Oct 4") beyond it.
Forget this item asks for
confirmation first, because it is permanent and sits one menu slot from Remove from list.

Foreground polling refreshes shared data every 20 seconds. Failed reads show a retryable error
screen instead of a misleading empty list.

## Money

A household logs what came in and what went out, by month. Only its members can see it. Any past month can be opened
and added to, because entry often happens a month or two late.

Entry works like a spreadsheet. One panel adds both expenses and money in: date, amount,
where or what, card. The category shows inside the panel as soon as it is known. On a wide screen saved expenses are a
table edited in its cells (date, amount, category, description, card); on a phone each is one row to tap. Enter saves it in the background and
starts the next row. Rows can be pasted from Excel, and saved cells are edited in place. The card is set once and stays.
Expenses are pooled, so none has a person; only money in says who received it. Who entered a row is logged from their sign-in and not shown. An amount can be a sum, and a minus is a refund.

The category comes from what the household bought before, so a known place fills itself in. When that says too little, the
app asks with one tap and remembers the answer.

No expense may be lost. A row stays on the device until the server confirms it, a pasted line that cannot be read stays
with its reason, and a possible duplicate is added and pointed out, never dropped.

Office costs count in the month and are also totalled for claiming. Medical costs are marked to claim the same way.
Costs paid from savings are listed but not counted in the month. Months are tabs, each with its own colour; labels and icons carry
the meaning.

**Overview** shows the household's spending over time. It has the total saved since the first entry, money in beside money
spent for the last 12 months, each category against what is usual, and what the office still owes. Costs paid from savings
count in the total saved and are named beside a month, never added to its spending.

The household says which month it has **finished entering through**. Only months up to that one are compared, so a
half-entered month never looks like a saving. Usual is the median of up to six finished months before, and needs at least
three. **Where to save** lists at most five amounts, largest first: categories above usual, and unplanned spending in a
usual month. It is arithmetic, and no AI reads the data. Office costs are left out because they are paid back.
