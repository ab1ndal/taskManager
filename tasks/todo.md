# Open work

## Speed, state bugs and UX for iPhone and desktop (started 2026-12-27) — RESUME HERE

What the owner asked for, in their words: find optimization and latency improvements using pstack
skills; "optimize the app for iphone and for desktop applications"; "Merge PRs as they are
independently verified. Look for implicit state machines. UI/UX problems"; "When I try to tap
something in the grocery list (inc or decrease quantity), the reaction is very slow"; and on
2026-12-27, "Keep going on issues and merge as needed by pstack". Merging to `main` deploys.

Rule in use (pstack `playbooks/shipping.md`): each PR needs PASS from an agent that did not write
it, on its current head. Merge with a merge commit, one at a time, then check the production deploy
and Vercel runtime errors. After a merge, the next PR needs its conflicts and tests rechecked.

| PR | Branch | State when written |
| --- | --- | --- |
| #15 server round trips | `perf/server-round-trips` | merged, in production, no runtime errors |
| #16 text typed before hydration | `fix/typed-before-hydration` | verified, merged |
| #17 implicit state machines | `fix/implicit-state-machines` | verified, merged |
| #18 about 100 KB less JS | `perf/less-javascript` | verified, merged |
| #19 small visual defects | `fix/small-ui-defects` | merged, in production, no runtime errors |
| #21 instant grocery taps | `perf/grocery-optimistic-taps` | merged on the owner's request |
| #20 instant tabs | `perf/instant-tabs` | merged on the owner's request before its independent browser check, which is still running |
| #22 stale count after a reload or lost reply | `fix/stale-grocery-count` | verified, merged |

Worktrees are in `.worktrees/<track>`; `verify-b`, `verify-c`, `verify-d` belong to verifiers of
#16, #17, #18. Remove them all with `git worktree remove` once everything is merged. Shared rules
and `e2e.sh` (three parallel slots, each with its own seeded user) are in `.superpowers/cos/`.

### For the owner to decide

- Grocery dialogs use pill buttons, other dialogs rectangles.
- Some phone dialogs touch the screen edges, others keep a margin.
- Grocery menu labels wrap; category pills barely show in dark mode.
- A session revoked on another device can still view pages for up to an hour (it cannot write).

### Known and not fixed

- `/login` probably ignores text entered before hydration, as the grocery field did. From reading.
- The iPhone subtasks screenshot fails at random: seeded subtasks share `created_at`. Give them
  distinct times in `e2e/fixtures.ts`.
- `recurring.spec` can lose a race with another parallel run, because `run_due_recurrences` is global.
- The local OpenAI key is out of credit (429), so category suggestions fail in dev. Check production.
- From reading only: `/tasks` drag does not handle a dropped connection; switching Stock/List with
  dictation open changes where parsed rows go; a move that fails after its dialog closes is silent.
- Dropped connection, mostly older than this work: card menu Complete (`board-card.tsx:80`) and
  creating a task on /tasks (`new-task-modal.tsx:192`) show the error page; saving an edit on the
  board shows no error (`edit-task-modal.tsx:412`).
- Three quick Escapes in Chromium close the edit window mid-save (`dialog.tsx:61`).
- `/api/push-subscription` answers 500 where 401 is right when the session was revoked elsewhere
  (`requireUser` throws). Nothing is written.
- Rare: tapping Need twice and hiding the app while the first save is in flight can save the wrong
  Need, because `saveAllTapsNow` in `pending-taps.ts` sends the second without waiting. Seen only
  with the first request held 600 ms. Counts are not affected.
- `instant-tabs.spec.ts:150` fails on desktop WebKit (cmd-click opens no tab); cause being checked.
- Firefox e2e has not been run; it cannot launch from the agent sandbox.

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
