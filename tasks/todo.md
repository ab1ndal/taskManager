# Open work

## Speed, state bugs and UX for iPhone and desktop (started 2026-12-27) — RESUME HERE

What the owner asked for, in their words: find optimization and latency improvements using pstack
skills; "optimize the app for iphone and for desktop applications"; "Merge PRs as they are
independently verified. Look for implicit state machines. UI/UX problems"; "Use taste
skills/impeccable as needed"; "When I try to tap something in the grocery list (inc or decrease
quantity), the reaction is very slow". Merging to `main` deploys to production.

pstack lives in `~/.claude/skills`; the entry point is `poteto-mode/SKILL.md` with
`playbooks/perf-issue.md`. Impeccable is at
`~/.claude/plugins/marketplaces/impeccable/.claude/skills/impeccable`.

### PR 1, server round trips — branch `perf/server-round-trips`, committed locally

Not pushed, no PR opened, no independent review yet. Session checks are local (`getClaims`), each
page loads its data in parallel or embedded queries, `/` goes straight to `/tasks`, the proxy
forwards a refreshed cookie, `/tasks` and `/board` raise load errors instead of showing an empty
list, and subtasks have a stable order.

Verified: tsc and eslint clean, jest 1013/1013, build passes, and the visible text of seven page
views is identical to `main` on seeded dev data. Not run: Playwright e2e. Medians of 5 alternating
runs, production build on the laptop against dev Supabase:

| Page | Before | After | Supabase calls | Longest sequential chain |
| --- | --- | --- | --- | --- |
| /tasks | 1010 ms | 220 ms | 10 to 2 | 10 to 1 |
| /board | 884 ms | 144 ms | 9 to 3 | 9 to 1 |
| /groceries | 526 ms | 220 ms | 5 to 2 | 5 to 2 |
| /settings board tab | 482 ms | 216 ms | 5 to 3 | 5 to 2 |
| /workspaces | 358 ms | 128 ms | 5 to 3 | 4 to 1 |

The milliseconds include laptop-to-us-east-2 latency. In production Vercel (iad1) and Supabase
(us-east-1) are close together, so expect a smaller absolute gain; the call counts carry over.

### PR 2, slow grocery taps — not started, the owner's reported problem

Cause, from reading the code: `PantryRow` in `src/app/groceries/item-row.tsx` renders
`item.quantity` from the server and sets `disabled={pending}` on both buttons. A tap therefore shows
nothing until the session check, `assertItemMember` (two sequential queries), the
`grocery_adjust_quantity` RPC and the re-rendered page have all finished, and further taps are
ignored meanwhile. "Need" and the other row actions share the pattern through `useActionCall`.

Likely fix: `useOptimistic` for quantity and needed, buttons left enabled, rapid taps combined into
one delta because Next runs server actions one at a time. Check what the RPC does at quantity 1
minus 1 and at the 999 cap before predicting it. PR 1 shortens the re-render but not this wait.

### PR 3, instant tabs — not started

Tasks/Shared/workspace tabs and Shopping/Pantry only filter data already in the browser, yet each
does a server round trip: 1.36 s and 0.85 s before PR 1, on both desktop Chromium and iPhone WebKit.
Idea: `history.pushState` in `TabPill` and `SidebarLink` with the clients reading `useSearchParams`.
`TabPill` is also used by /settings, whose tabs do need the server.

### PR 4, implicit state machines — not started; found by reading, none reproduced yet

- `board-client.tsx` `openTask`: opening card A then B before A loads can leave `EditTaskModal`
  mounted with A's title, description and assignees but B's id, so Save would overwrite B. The modal
  has no `key`, and its reset-on-new-task block only resets updates and recurrence.
- `dictate-sheet.tsx`: Record stays enabled while parsing. When parsing succeeds the review screen
  replaces the Stop button while the microphone is still recording. Also, Cancel during a parse
  leaves Parse disabled on reopening until the old request ends. Phases are spread over `open`,
  `rows`, `parsing`, `committing`, `transcribing` and a session ref; a reducer fits.
- `board-client.tsx` `olderDone`: separate from `localTasks`, so reopening a task loaded by "Show
  older" does not move it, and after the refresh it can appear in two columns.
- `item-row.tsx`: `editing`, `purchasing` and `forgetting` are exclusive but stored as three booleans.

### PR 5, less JavaScript — not started

Gzipped JS per route: tasks 318 KB, board 318 KB, groceries 288 KB, login 210 KB. A 55 KB chunk on
every route is probably supabase-js, needed by `NavUser` only for sign-out, so import it on click. A
65 KB chunk on the three main routes is probably zod; try `import * as z from "zod"` first. Neither
chunk's contents were confirmed. `PushUpkeep` also sends a write on every foreground, which can queue
ahead of the user's first tap.

### PR 6, small UI defects — not started

"1 members" on /workspaces; the people icon in board settings is squashed at 393px (probably missing
`shrink-0`); Join is a circle beside rectangular buttons. Screens otherwise looked sound at 393px and
1280px in light mode; dark mode and open dialogs were not looked at.

### Facts for the next session

- task-manager-dev is at migration 036 (032-036 applied 2026-12-27; `run-grocery-lots.mjs` passes),
  so grocery writes and grocery e2e work on dev again. The benchmark still strips
  `grocery_lots.version` from reads; that workaround can go.
- In flight since 2026-12-27: one agent per PR, each in `.worktrees/<track>` on its own branch from
  `perf/server-round-trips` (`grocery-taps`, `instant-tabs`, `state-machines`, `lean-js`), plus
  `verify-pr1` checking PR 1. Shared brief, file ownership and the e2e lock script are in
  `.superpowers/cos/`. Agents commit locally only. To resume: `git worktree list`, then
  `git log perf/server-round-trips..<branch>` for each.
- Benchmark: `.superpowers/perf-bench/` (untracked). `seed.mjs`, then
  `run.mjs bench|parity|shots base=<dir> new=<dir>`, then `teardown.mjs`; `HTTP_ONLY=1` skips the tab
  timings. Paths inside point at the old scratchpad,
  `/private/tmp/claude-501/s/834386792069/scratchpad`, whose `base/` is the built pre-change app; if
  a reboot cleared it, build `main` elsewhere and fix the paths. Seeded data was removed.
- `.claude/settings.local.json` was already modified before this work and is not part of it.

## Pantry search + single stock row (merged to `main` 2026-10-01)

Done: migration 031 (applied to dev 2026-09-30; production via deploy-migrations on the 2026-10-01
merge, owner confirmed the irreversible batch merge), SQL test rewritten, client moved
to one stock row (`lotId`), batch UI/expired section removed, inline Still good / Gone, Edit item
quantity+expiry, pantry add dialog (qty prefilled 1), fuzzy search, docs.
Verified: tsc, eslint, jest 892/892, `node supabase/tests/run-grocery-lots.mjs` on dev.

E2E: grocery + layout 121/121 on chromium, webkit, iphone, iphone-16-pro. Firefox not run (see
lessons — sandbox can't launch it).
- [ ] Run Firefox e2e from a normal terminal.
- [ ] Check on the installed iPhone: add dialog keyboard (qty selected on focus), search field.

## Grocery iPhone UX (branch `fix/grocery-iphone-ux`, 2026-09-27, uncommitted)

Done: add bar pinned below nav, only name + Add sticky; readable expiry; inline batch toggle;
filter chip selected state; Forget confirm; stacked purchase-dialog buttons; 40px qty input fixed.
Verified: jest 696/696, grocery + layout e2e 88/88 (iphone, iphone-16-pro, chromium).

- [ ] Discuss with owner before building (changes what a tap does, contradicts docs/product.md):
      one-tap Bought with undo toast instead of the purchase dialog; undo for Remove/Finished/Gone.
- [ ] Check on the installed iPhone: sticky add bar under the notch/nav, keyboard over the bar.

## Grocery dictation Record button (branch `feat/grocery-voice-transcription`, 2026-09-27)

- [ ] Add `OPENAI_API_KEY` to `.env.local` and to Vercel (Preview + Production).
- [ ] The grocery parser moved from Claude Haiku to `gpt-6-luna` on the same branch. Parse a real
      list once the key is in and compare categories/quantities against the old behaviour; then
      remove `ANTHROPIC_API_KEY` from Vercel and `.env.local` (nothing reads it any more).
- [ ] Verify on the installed iPhone app: mic permission prompt, a 10-second list round-trips into
      the textarea, backgrounding mid-recording delivers what was said. Note whether iOS re-asks
      for mic permission on every launch (docs/ios.md says unverified).
- [ ] Confirm OpenAI accepts `keywords[]` / `languages[]` as sent (never exercised against the live
      API — no key on this machine when it was built). A 400 naming either field means the
      multipart encoding in `transcribe-actions.ts` is wrong.

## Grocery: shopping list category mismatches (deferred)

7 items on the shopping list have wrong categories (Broccoli/Bell Pepper→produce, Chick
Patties→frozen, Bread→baked, shoes/lint roller/oil spray→household). Shopping list doesn't show or
need categories today — the issue is upstream, on add.

## Grocery-list branch follow-ups, none blocking (from the 2026-09-08 merge)

- [ ] `board.spec.ts:297` fails on `iphone-16-pro` on this machine and is **not** one of the two
      previously known pre-existing failures. Unrelated to grocery-list; confirm on a machine that is
      not under memory pressure.
- [ ] `029_grocery_expiry_and_category.sql:26-28` — the comment claims more than shipped. A
      perishable's user-asserted date is still replaced by a fresh estimate on every Bought, which is
      defensible behaviour; the comment should say so.
- [ ] `e2e/layout.spec.ts:115` leaks its seeded row if the test fails before reaching cleanup. The
      `E2E ` prefix and workspace scoping bound the damage.
- [ ] The canonicalizing redirect carries an invalid `?workspace=` through one pass before the
      validation rejects it. Cosmetic.

## Known exposure: the public workspace directory (accepted 2026-09-06)

`007_rls_security_definer.sql:134` makes `workspaces_select` `using (true)`, and
`workspace_members_insert_self` constrains only `auth_user_id`, not which workspace. Any
authenticated user can therefore join the Household workspace and read whatever membership alone
protects. Production has `disable_signup: false` with email and Google enabled, so account creation
is open to anyone.

Today that exposes workspace names and kinds plus member display names. The grocery feature will
make it household content, and because grocery authorization is membership, a self-joined outsider
would get the same full read, write and permanent-delete access as a real member.

The owner accepted this on 2026-09-06 after both the read and the write/delete scope were spelled
out: the app is login-gated and only household members hold accounts. Members having full CRUD over
the shared list is the intended design.

- [ ] Cheapest mitigation, no code: disable new signups in the Supabase dashboard
      (Authentication -> Sign In / Providers). Both users already have accounts.
- [ ] Proper fix, if the app ever gains a third user: narrow `workspaces_select` to
      `private.is_workspace_member(id)` and gate self-join behind an invite.

## iOS standalone: confirm resume event on device

Confirm on device whether an app-switcher resume fires `pageshow{persisted:true}` on current iOS.
Undocumented anywhere; `ResumeRefresh` listens to both `visibilitychange` and `pageshow` because of
it. If only one fires, the other listener can go.
