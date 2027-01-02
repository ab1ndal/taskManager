"use client";

import { useSyncExternalStore } from "react";

import { saveEntries } from "./actions";
import type { EntryInput } from "./entry-schema";
import type { Mode } from "./types";

/**
 * What was entered and is not confirmed saved. A row leaves only when the server answers or a person
 * discards it, and it is on the device until then, so a lost connection or a closed app loses nothing.
 * Each row has its own batch id, which makes sending it again harmless.
 */
type Base = { batchId: string; workspaceId: string; mode: Mode };
export type NewRow =
  | { state: "sending"; entry: EntryInput }
  /** Waiting for a person to pick the category. */
  | { state: "ask"; entry: EntryInput }
  /** A pasted line that could not be read. */
  | { state: "unread"; text: string; error: string };
export type Waiting = Base & (NewRow | { state: "failed"; entry: EntryInput; error: string });

const KEY = "money-outbox";
const NONE: readonly Waiting[] = [];
let rows: readonly Waiting[] | null = null;
let sending = false;
const listeners = new Set<() => void>();

function read(): readonly Waiting[] {
  if (rows) return rows;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    rows = Array.isArray(stored) ? (stored as Waiting[]) : NONE;
  } catch (error) {
    console.error("money: waiting rows could not be read", error);
    rows = NONE;
  }
  return rows;
}

function write(next: readonly Waiting[]) {
  rows = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch (error) {
    // The rows still show and still send; only closing the app before that would lose them.
    console.error("money: waiting rows could not be stored", error);
  }
  listeners.forEach((listener) => listener());
}

const replace = (batchId: string, row: Waiting) => write(read().map((r) => (r.batchId === batchId ? row : r)));

/** Sends one row at a time, in order. A row that fails keeps its reason and waits for `retryAll`. */
async function send() {
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      const next = read().find((r) => r.state === "sending");
      if (next?.state !== "sending") return;
      const { batchId, workspaceId, mode, entry } = next;
      const result = await saveEntries({ workspaceId, batchId, entries: [{ index: 0, entry }] }).catch((cause: unknown) => {
        console.error("money: saving a row failed", cause);
        return { ok: false as const, error: "No connection." };
      });
      if (result.ok) discard(batchId);
      else replace(batchId, { batchId, workspaceId, mode, state: "failed", entry, error: result.error.replace(/^Invalid input: /, "") });
    }
  } finally {
    sending = false;
  }
}

export function enqueue(workspaceId: string, mode: Mode, added: readonly NewRow[]) {
  write([...read(), ...added.map((row) => ({ ...row, batchId: crypto.randomUUID(), workspaceId, mode }))]);
  void send();
}

export function answer(row: Waiting, entry: EntryInput) {
  const { batchId, workspaceId, mode } = row;
  replace(batchId, { batchId, workspaceId, mode, state: "sending", entry });
  void send();
}

export function retryAll() {
  write(read().map((r) => {
    if (r.state !== "failed") return r;
    const { batchId, workspaceId, mode, entry } = r;
    return { batchId, workspaceId, mode, state: "sending", entry };
  }));
  void send();
}

export function discard(batchId: string) {
  write(read().filter((r) => r.batchId !== batchId));
}

/** Starts sending what an earlier visit left behind, then follows along. */
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("online", retryAll);
  void send();
  return () => {
    listeners.delete(listener);
    window.removeEventListener("online", retryAll);
  };
}

export function useOutbox(workspaceId: string, mode: Mode): Waiting[] {
  return useSyncExternalStore(subscribe, read, () => NONE).filter((r) => r.workspaceId === workspaceId && r.mode === mode);
}
