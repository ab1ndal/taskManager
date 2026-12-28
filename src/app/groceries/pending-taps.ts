"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

import { toast } from "@/components/toaster";
import { GENERIC_ERROR, type ActionResult } from "@/app/tasks/action-result";
import type { GroceryItem } from "./types";

/**
 * Taps on −, + and Need, shown at once and saved in the background.
 *
 * Each tapped item keeps the server row it started from and the taps made since. What the page
 * shows is that row with the taps replayed on it, until refreshed props that contain them arrive.
 * Props that land in between are ignored for that item: they may or may not include a tap still on
 * its way, so adding taps to them could count one twice.
 *
 * This lives in the module rather than in a row or a transition because the row can unmount at any
 * moment (tab switch, search, filter, leaving the page) and a pending async transition would hold
 * back those very navigations.
 */

type Tap = { delta: number } | { needed: boolean };

type Entry = {
  /** The server's row when the first of these taps was made. */
  base: GroceryItem;
  /** In the order they must be saved. Taps before `sent` are fixed; later ones still combine. */
  taps: readonly Tap[];
  sent: number;
  saved: number;
  /** The props on screen when the latest save finished, which cannot contain it yet. */
  propsAtSave: readonly GroceryItem[] | null;
  /** Whether one set of props has arrived since that save. */
  refreshed: boolean;
};

type Entries = ReadonlyMap<string, Entry>;

/** A burst waits for this much quiet and is saved as one change. */
export const TAP_QUIET_MS = 400;

/** The limits grocery_adjust_quantity enforces (migration 035). */
const MAX_DELTA = 99;
const MAX_QUANTITY = 999;

/** When to re-read the list after a save whose outcome this page cannot see. */
const RECHECK_MS = [1_000, 4_000];
/** Set when the page is hidden with taps on their way, for the page a reload brings up next. */
const LEFT_WITH_TAPS_KEY = "grocery-taps-left-at";

const NO_ENTRIES: Entries = new Map();
let entries: Entries = NO_ENTRIES;
let latestProps: readonly GroceryItem[] | null = null;
/** Set while the grocery page is mounted; anywhere else its next visit loads fresh rows anyway. */
let refreshPage: (() => void) | null = null;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const saving = new Map<string, Promise<boolean>>();

function setEntry(id: string, entry: Entry | null) {
  const next = new Map(entries);
  if (entry) next.set(id, entry);
  else next.delete(id);
  entries = next;
  listeners.forEach((listener) => listener());
}

/**
 * What one saved tap does to a row, mirroring grocery_adjust_quantity and grocery_set_needed.
 * Reaching zero deletes the stock row and asks for more. `lotVersion` follows every write, so an
 * action sent after these taps carries the version it will find rather than a stale one.
 */
function applyTap(item: GroceryItem, tap: Tap): GroceryItem {
  if ("needed" in tap) return { ...item, needed: tap.needed };
  if (item.lotId === null || item.quantity === null) return item;

  const quantity = Math.max(0, Math.min(item.quantity + tap.delta, MAX_QUANTITY));
  const next = { ...item, quantity, lotVersion: (item.lotVersion ?? 0) + 1 };
  return quantity === 0 ? { ...next, lotId: null, needed: true } : next;
}

/**
 * A row tapped to zero stays put, still correctable with +, until the taps stop and the change is
 * sent. Leaving on the tap itself would slide the next row's − under a finger that is still going.
 */
function shownItem({ base, taps, sent }: Entry): GroceryItem {
  return taps.reduce<GroceryItem>((item, tap, index) => {
    const next = applyTap(item, tap);
    return "delta" in tap && next.lotId === null && index < sent ? { ...next, inStock: false } : next;
  }, base);
}

/** Whether `items` already contain every one of this entry's taps, so the server's row can show. */
function isCaughtUp(entry: Entry, items: readonly GroceryItem[], server: GroceryItem | undefined) {
  if (entry.saved < entry.taps.length || items === entry.propsAtSave) return false;
  if (!server || server.lotId !== entry.base.lotId) return true;
  // A refresh that read the database just before the save, such as another item's, delivers new
  // props with old values. The version gives that away for the count. Need has none, but Next runs
  // one refresh at a time, so only the first props after a save can be too old: after that, a
  // different Need is a later change, as it is when the version has moved on.
  const shown = shownItem(entry);
  const ahead = (server.lotVersion ?? 0) - (shown.lotVersion ?? 0);
  return ahead === 0 ? entry.refreshed || server.needed === shown.needed : ahead > 0;
}

function clearTimer(id: string) {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

function startQuietTimer(id: string) {
  clearTimer(id);
  timers.set(id, setTimeout(() => void saveTaps(id), TAP_QUIET_MS));
}

function updateTaps(item: GroceryItem, change: (entry: Entry, shown: GroceryItem) => readonly Tap[]) {
  const entry = entries.get(item.id) ?? { base: item, taps: [], sent: 0, saved: 0, propsAtSave: null, refreshed: false };
  const taps = change(entry, shownItem(entry));
  if (taps !== entry.taps) setEntry(item.id, { ...entry, taps });
  // Re-armed even when a tap at zero changes nothing: it means the finger is still there.
  startQuietTimer(item.id);
}

export function tapQuantity(item: GroceryItem, step: 1 | -1) {
  updateTaps(item, ({ taps, sent }, shown) => {
    const quantity = (shown.quantity ?? 0) + step;
    if (quantity < 0 || quantity > MAX_QUANTITY) return taps;

    const emptied = shown.lotId === null;
    const unsent = taps.findLastIndex((tap, index) => index >= sent && "delta" in tap);
    // The stock row is already being deleted, and the RPC refuses to step a row that is gone.
    if (emptied && unsent === -1) return taps;

    const last = taps[unsent];
    // Only a neighbouring step combines, so a Need tap keeps its place, except that + after an
    // unsent zero has to take back the very step that emptied the row.
    if (last && "delta" in last && (emptied || unsent === taps.length - 1)) {
      const delta = last.delta + step;
      if (delta === 0) return taps.toSpliced(unsent, 1);
      if (Math.abs(delta) <= MAX_DELTA) return taps.with(unsent, { delta });
    }
    return [...taps, { delta: step }];
  });
}

export function tapNeeded(item: GroceryItem, needed: boolean) {
  updateTaps(item, ({ taps, sent }) => {
    const last = taps.length - 1;
    return last >= sent && "needed" in taps[last] ? taps.with(last, { needed }) : [...taps, { needed }];
  });
}

/**
 * Re-reads the list soon, for when the server may hold more than the page shows. Each attempt first
 * proves the connection with a request that is free to fail: a failed refresh makes Next leave the
 * page. If every attempt fails, the foreground poll and the `online` refresh are left.
 */
function recheck(): () => void {
  const attempts = RECHECK_MS.map((delay) =>
    setTimeout(() => {
      fetch("/api/build-id", { cache: "no-store" }).then(() => refreshPage?.(), () => {});
    }, delay)
  );
  return () => attempts.forEach(clearTimeout);
}

async function postTaps(id: string, taps: readonly Tap[]): Promise<ActionResult> {
  try {
    const response = await fetch("/api/grocery-taps", {
      method: "POST",
      // The taps already show as done, so a reload or a closed tab must not cancel the request.
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: id, taps }),
    });
    const result = (await response.json()) as ActionResult;
    refreshPage?.();
    return result;
  } catch (error) {
    // The save may have landed with only its reply lost, so the row now shown can be out of date.
    console.error("grocery taps rejected", error);
    recheck();
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Sends every unsent tap in one request. Resolves to false, once reported, when that failed. */
async function sendUnsent(id: string): Promise<boolean> {
  const before = entries.get(id);
  const taps = before?.taps.slice(before.sent) ?? [];
  if (!before || taps.length === 0) return true;

  setEntry(id, { ...before, sent: before.taps.length });
  const result = await postTaps(id, taps);

  if (!result.ok) {
    // Later taps were aimed at a count that turned out wrong, so they go too.
    clearTimer(id);
    setEntry(id, null);
    toast(result.error, "error");
    return false;
  }
  const after = entries.get(id);
  if (after) setEntry(id, { ...after, saved: after.saved + taps.length, propsAtSave: latestProps, refreshed: false });
  return true;
}

function track(id: string, run: Promise<boolean>): Promise<boolean> {
  const tracked = run.finally(() => {
    if (saving.get(id) === tracked) saving.delete(id);
  });
  saving.set(id, tracked);
  return tracked;
}

/**
 * Sends this item's taps now instead of after the quiet period, and resolves once they are saved:
 * false when saving failed, which has already been reported. Anything else that writes the item
 * waits for this first, so the server sees the changes in the order they were made.
 */
export function saveTaps(id: string): Promise<boolean> {
  clearTimer(id);
  const running = saving.get(id);
  if (!running) return track(id, sendUnsent(id));
  // A timer running by then belongs to a tap that arrived meanwhile, and will send the rest itself.
  return track(id, running.then((ok) => ok && (timers.has(id) || sendUnsent(id))));
}

/**
 * For a page that is being hidden: how a reload or a closed tab begins, and on iOS the last moment
 * the app can count on. There is no waiting for a save that is already running.
 */
function saveAllTapsNow() {
  if ([...entries.values()].some((entry) => entry.saved < entry.taps.length)) {
    sessionStorage.setItem(LEFT_WITH_TAPS_KEY, String(Date.now()));
  }
  for (const id of [...entries.keys()]) {
    clearTimer(id);
    const both = Promise.all([saving.get(id) ?? true, sendUnsent(id)]);
    void track(id, both.then((results) => results.every(Boolean)));
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The server's items with unsaved taps applied. Untouched items keep their identity. */
export function usePendingItems(serverItems: GroceryItem[]): GroceryItem[] {
  const router = useRouter();
  const pending = useSyncExternalStore(subscribe, () => entries, () => NO_ENTRIES);

  useEffect(() => {
    latestProps = serverItems;
    for (const [id, entry] of entries) {
      if (isCaughtUp(entry, serverItems, serverItems.find((item) => item.id === id))) setEntry(id, null);
      else if (entry.saved === entry.taps.length && serverItems !== entry.propsAtSave) {
        setEntry(id, { ...entry, propsAtSave: serverItems, refreshed: true });
      }
    }
  }, [serverItems, pending]);

  useEffect(() => {
    refreshPage = router.refresh;
    return () => {
      refreshPage = null;
    };
  }, [router]);

  // A reload reads its rows while the last page's save may still be running, and nothing in this
  // page knows about those taps.
  useEffect(() => {
    const leftAt = Number(sessionStorage.getItem(LEFT_WITH_TAPS_KEY));
    sessionStorage.removeItem(LEFT_WITH_TAPS_KEY);
    if (Date.now() - leftAt < 10_000) return recheck();
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") saveAllTapsNow();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      saveAllTapsNow();
    };
  }, []);

  return useMemo(() => {
    if (pending.size === 0) return serverItems;
    return serverItems.map((item) => {
      const entry = pending.get(item.id);
      return entry && !isCaughtUp(entry, serverItems, item) ? shownItem(entry) : item;
    });
  }, [serverItems, pending]);
}
