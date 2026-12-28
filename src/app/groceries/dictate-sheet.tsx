"use client";

import { useCallback, useEffect, useId, useReducer, useRef, useState } from "react";
import { Camera, LoaderCircle, Mic, Square, TriangleAlert, Trash2 } from "lucide-react";

import { toast } from "@/components/toaster";
import { GENERIC_ERROR } from "@/app/tasks/action-result";
import { addGroceryItem, setNeeded } from "./actions";
import { parseGroceryDictation, parseGroceryReceipt } from "./dictate-actions";
import { GROCERY_CATEGORIES, isCategorySlug } from "./categories";
import type { ReviewGroceryItem } from "./dictate-schema";
import { INITIAL_SHEET, sheetReducer, type ReviewRow } from "./dictate-sheet-state";
import { shrinkPhoto } from "./shrink-photo";
import { transcribeGroceryAudio } from "./transcribe-actions";
import { MAX_RECORDING_MS, RECORDING_BITS_PER_SECOND } from "./transcribe-schema";
import { useAudioRecorder, type RecorderStatus } from "@/lib/use-audio-recorder";

function toRows(items: ReviewGroceryItem[]): ReviewRow[] {
  return items.map((item) => ({ ...item, id: crypto.randomUUID() }));
}

const inputClass =
  "block w-full min-w-0 min-h-11 rounded-lg border border-(--color-border) bg-(--color-surface) px-3 text-base disabled:opacity-50";

const entryClass =
  "inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full border border-(--color-border) bg-(--color-surface) text-sm text-(--color-text-secondary)";

/**
 * Dictation and receipt-scan entry point for one grocery view (shopping list or pantry).
 *
 * Speech-to-text is a recorded clip sent to OpenAI (`transcribeGroceryAudio`), not the browser's
 * `SpeechRecognition`, which does not work in the installed iPhone app (docs/ios.md). The returned
 * text is appended to the editable textarea — typing and the OS keyboard's own dictation still
 * work there too — and nothing is parsed until the user taps Parse. Parsing never inserts anything
 * by itself — every accepted row goes
 * through `addGroceryItem`, the same action the plain add row uses, so there is one insert path
 * whether an item was typed one at a time or dictated as a list.
 */
export function DictateSheet({ workspaceId, target }: { workspaceId: string; target: "stock" | "list" }) {
  const [sheet, dispatch] = useReducer(sheetReducer, INITIAL_SHEET);
  const { session } = sheet;
  const headingId = useId();
  const photoInput = useRef<HTMLInputElement>(null);

  const onRecorded = useCallback(
    async (audio: Blob) => {
      dispatch({ type: "clipSent" });
      const formData = new FormData();
      formData.append("workspaceId", workspaceId);
      formData.append("audio", audio);
      try {
        const result = await transcribeGroceryAudio(formData);
        if (!result.ok) {
          dispatch({ type: "requestFailed", session, error: result.error });
        } else if (result.text === "") {
          dispatch({
            type: "requestFailed",
            session,
            error: "Didn't catch anything — try again a little closer to the mic.",
          });
        } else {
          dispatch({ type: "transcribed", session, text: result.text });
        }
      } catch (error) {
        console.error("grocery transcription call rejected", error);
        dispatch({ type: "requestFailed", session, error: GENERIC_ERROR });
      }
    },
    [session, workspaceId],
  );

  const recorder = useAudioRecorder({
    onRecorded,
    maxDurationMs: MAX_RECORDING_MS,
    audioBitsPerSecond: RECORDING_BITS_PER_SECOND,
  });

  function cancel() {
    recorder.cancel();
    dispatch({ type: "closed" });
  }

  async function parse(transcript: string) {
    dispatch({ type: "parseSent" });
    try {
      const result = await parseGroceryDictation({ workspaceId, transcript });
      if (!result.ok) {
        dispatch({ type: "requestFailed", session, error: result.error });
      } else if (result.items.length === 0) {
        dispatch({
          type: "requestFailed",
          session,
          error: "Couldn't make out any items in that — try rephrasing.",
        });
      } else {
        dispatch({ type: "parsed", session, rows: toRows(result.items) });
      }
    } catch (error) {
      console.error("grocery dictation parse call rejected", error);
      dispatch({ type: "requestFailed", session, error: GENERIC_ERROR });
    }
  }

  async function scan(photo: File) {
    dispatch({ type: "scanSent" });
    // The reducer numbers this scan one past the closed sheet's session.
    const scanSession = session + 1;
    try {
      const formData = new FormData();
      formData.append("workspaceId", workspaceId);
      formData.append("image", await shrinkPhoto(photo));
      const result = await parseGroceryReceipt(formData);
      if (!result.ok) {
        dispatch({ type: "requestFailed", session: scanSession, error: result.error });
      } else if (result.items.length === 0) {
        dispatch({
          type: "requestFailed",
          session: scanSession,
          error: "Couldn't find any groceries in that photo — try again closer and in good light.",
        });
      } else {
        dispatch({ type: "parsed", session: scanSession, rows: toRows(result.items) });
      }
    } catch (error) {
      console.error("grocery receipt scan failed", error);
      dispatch({ type: "requestFailed", session: scanSession, error: GENERIC_ERROR });
    }
  }

  /** The row is already in the pantry, so a failure here must not offer it for adding again. */
  async function takeOffList(itemId: string, name: string) {
    try {
      const result = await setNeeded({ itemId, needed: false });
      if (result.ok) return;
    } catch (error) {
      console.error("grocery receipt list update rejected", error);
    }
    toast(`${name} was added but is still on your shopping list`, "error");
  }

  async function commit(rows: ReviewRow[]) {
    dispatch({ type: "commitSent" });
    const outcomes = await Promise.all(
      rows.map(async (row) => {
        try {
          const result = await addGroceryItem({
            workspaceId,
            name: row.name,
            // A blank expiry is omitted, not sent as null: omitted means "estimate from the
            // category", which is what every dictated row got before expiry could be spoken.
            ...(target === "stock"
              ? { category: row.category, quantity: row.quantity, ...(row.expiresOn ? { expiresOn: row.expiresOn } : {}) }
              : {}),
            target,
          });
          if (result.ok && row.onList && row.name === row.existingName) await takeOffList(result.itemId, row.name);
          return { row, ok: result.ok, error: result.ok ? undefined : result.error };
        } catch (error) {
          console.error("grocery dictation commit call rejected", error);
          return { row, ok: false, error: GENERIC_ERROR };
        }
      }),
    );

    const failed = outcomes.filter((outcome) => !outcome.ok);
    if (failed.length === 0) {
      toast(`Added ${outcomes.length} item${outcomes.length === 1 ? "" : "s"}`);
      dispatch({ type: "closed" });
      return;
    }

    dispatch({ type: "commitFailed", rows: failed.map(({ row, error }) => ({ ...row, error })) });
    toast(
      failed.length === outcomes.length
        ? GENERIC_ERROR
        : `Added ${outcomes.length - failed.length}, ${failed.length} need another look`,
      "error",
    );
  }

  if (sheet.phase === "closed") {
    return (
      <>
        <button type="button" onClick={() => dispatch({ type: "opened" })} className={entryClass}>
          <Mic size={16} aria-hidden />
          Dictate items
        </button>
        {target === "stock" && (
          <>
            <button type="button" onClick={() => photoInput.current?.click()} className={entryClass}>
              <Camera size={16} aria-hidden />
              Scan receipt
            </button>
            {/* No `capture`: without it iOS offers the camera and the photo library both. */}
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              hidden
              aria-label="Receipt photo"
              onChange={(event) => {
                const photo = event.target.files?.[0];
                event.target.value = "";
                if (photo) void scan(photo);
              }}
            />
          </>
        )}
        {sheet.error && (
          <p role="alert" className="basis-full text-sm text-(--color-danger-text)">
            {sheet.error}
          </p>
        )}
      </>
    );
  }

  if (sheet.phase === "scanning") {
    return (
      <div className="basis-full flex items-center justify-between gap-2 rounded-lg border border-(--color-border) bg-(--color-surface) p-3">
        <p role="status" className="inline-flex items-center gap-1.5 text-sm">
          <LoaderCircle size={16} aria-hidden className="motion-safe:animate-spin" />
          Reading receipt…
        </p>
        <button type="button" onClick={cancel} className="min-h-11 px-2 text-sm text-(--color-text-secondary)">
          Cancel
        </button>
      </div>
    );
  }

  const committing = sheet.phase === "committing";
  const isReceipt = (sheet.phase === "reviewing" || committing) && sheet.transcript === null;

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="basis-full space-y-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-sm font-medium">
          {isReceipt ? "Review receipt" : "Dictate items"}
        </h2>
        {/* Disabled while committing: those inserts are already in flight and cannot be called
            back, and closing the sheet under them would hide any row that failed. */}
        <button
          type="button"
          onClick={cancel}
          disabled={committing}
          className="min-h-11 px-2 text-sm text-(--color-text-secondary) disabled:opacity-50"
        >
          Cancel
        </button>
      </div>

      {sheet.phase !== "reviewing" && sheet.phase !== "committing" ? (
        <>
          <textarea
            value={sheet.transcript}
            onChange={(event) => dispatch({ type: "transcriptEdited", transcript: event.target.value })}
            aria-label="Dictated grocery list"
            placeholder={
              recorder.isSupported
                ? "Tap Record and say your list, e.g. “milk, dozen eggs, couple lemons, we're low on olive oil”"
                : "Tap the keyboard mic and say your list, e.g. “milk, dozen eggs, couple lemons, we're low on olive oil”"
            }
            rows={4}
            className={`${inputClass} py-2 resize-y`}
          />
          {recorder.isSupported && (
            <RecordControl
              status={recorder.status}
              phase={sheet.phase}
              onStart={() => {
                dispatch({ type: "recordingStarted" });
                void recorder.start();
              }}
              onStop={recorder.stop}
            />
          )}
          {recorder.error && (
            <p role="alert" className="text-sm text-(--color-danger-text)">
              {recorder.error}
            </p>
          )}
          {sheet.phase === "composing" && sheet.error && (
            <p role="alert" className="text-sm text-(--color-danger-text)">
              {sheet.error}
            </p>
          )}
          <button
            type="button"
            onClick={() => void parse(sheet.transcript)}
            disabled={sheet.phase !== "composing" || recorder.status !== "idle" || sheet.transcript.trim() === ""}
            className="min-h-11 px-4 rounded-full bg-(--color-accent) text-(--color-text-on-accent) text-sm font-medium disabled:opacity-50"
          >
            {sheet.phase === "parsing" ? "Parsing…" : "Parse"}
          </button>
        </>
      ) : (
        <>
          <ul className="space-y-2">
            {sheet.rows.map((row) => (
              <li
                key={row.id}
                className={`space-y-2 rounded-lg border p-2 ${
                  row.lowConfidence
                    ? "border-(--color-warning-text) bg-(--color-warning-surface)"
                    : "border-(--color-border)"
                }`}
              >
                {row.lowConfidence && (
                  <p className="flex items-start gap-1.5 text-xs text-(--color-warning-text)">
                    <TriangleAlert size={14} aria-hidden className="shrink-0 mt-0.5" />
                    <span>Not sure about this one — {isReceipt ? "receipt says" : "heard"} “{row.sourceText}”</span>
                  </p>
                )}
                {isReceipt && (
                  <p className="text-xs text-(--color-text-secondary) break-words">
                    {!row.lowConfidence && `${row.sourceText} · `}
                    {row.name === row.existingName ? `adds to your ${row.existingName}` : "new item"}
                    {row.name === row.existingName && row.onList && " · comes off your shopping list"}
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <input
                    value={row.name}
                    onChange={(event) => dispatch({ type: "rowEdited", id: row.id, patch: { name: event.target.value } })}
                    disabled={committing}
                    aria-label="Item name"
                    className={`${inputClass} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => dispatch({ type: "rowRemoved", id: row.id })}
                    disabled={committing}
                    aria-label={`Remove ${row.name}`}
                    className="shrink-0 inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg text-(--color-text-secondary) disabled:opacity-50"
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
                {target === "stock" && (
                  <div className="flex items-center gap-2">
                    <input
                      value={row.quantity ?? ""}
                      onChange={(event) =>
                        dispatch({
                          type: "rowEdited",
                          id: row.id,
                          patch: { quantity: event.target.value === "" ? null : Number(event.target.value) },
                        })
                      }
                      disabled={committing}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={999}
                      step={1}
                      aria-label="Quantity"
                      // Blank saves as 1 (migration 031), so the placeholder says so.
                      placeholder="1"
                      className={`${inputClass} w-24`}
                    />
                    <select
                      value={row.category}
                      onChange={(event) => {
                        if (!isCategorySlug(event.target.value)) return;
                        dispatch({ type: "rowEdited", id: row.id, patch: { category: event.target.value } });
                      }}
                      disabled={committing}
                      aria-label="Category"
                      className={`${inputClass} h-11`}
                    >
                      {GROCERY_CATEGORIES.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {target === "stock" && (
                  <label className="flex items-center gap-2 text-sm text-(--color-text-secondary)">
                    <span className="shrink-0">Expires</span>
                    <input
                      value={row.expiresOn ?? ""}
                      onChange={(event) =>
                        dispatch({ type: "rowEdited", id: row.id, patch: { expiresOn: event.target.value || null } })
                      }
                      disabled={committing}
                      type="date"
                      min="2020-01-01"
                      max="2100-01-01"
                      className={`${inputClass} h-11 text-(--color-text-primary)`}
                    />
                  </label>
                )}
                {row.error && (
                  <p role="alert" className="text-xs text-(--color-danger-text)">
                    {row.error}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {target === "stock" && (
            <p className="text-xs text-(--color-text-secondary)">
              Leave expiry blank to use the category’s usual shelf life.
            </p>
          )}
          <div className="flex justify-end gap-2">
            {!isReceipt && (
              <button
                type="button"
                onClick={() => dispatch({ type: "backPressed" })}
                disabled={committing}
                className="min-h-11 px-3 text-sm text-(--color-text-secondary)"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => void commit(sheet.rows)}
              disabled={committing}
              className="min-h-11 px-4 rounded-full bg-(--color-accent) text-(--color-text-on-accent) text-sm font-medium disabled:opacity-50"
            >
              {committing ? "Adding…" : `Add ${sheet.rows.length} item${sheet.rows.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function formatElapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Record / Stop / Transcribing button with an elapsed-time readout. Text labels, not icon-only, so
 * the state is never conveyed by colour or a pulsing dot alone; motion is `motion-safe` only.
 */
function RecordControl({
  status,
  phase,
  onStart,
  onStop,
}: {
  status: RecorderStatus;
  phase: "composing" | "transcribing" | "parsing";
  onStart: () => void;
  onStop: () => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const transcribing = phase === "transcribing";

  useEffect(() => {
    if (status !== "recording") return;
    const startedAt = Date.now();
    const interval = setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
    return () => {
      clearInterval(interval);
      setElapsedMs(0);
    };
  }, [status]);

  const announcement =
    status === "starting"
      ? "Waiting for microphone"
      : status === "recording"
        ? "Recording"
        : transcribing
          ? "Transcribing"
          : "";

  return (
    <div className="flex items-center gap-3">
      {status === "idle" ? (
        <button
          type="button"
          onClick={onStart}
          disabled={phase !== "composing"}
          className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-(--color-border) bg-(--color-surface) text-sm font-medium disabled:opacity-50"
        >
          {transcribing ? (
            <LoaderCircle size={16} aria-hidden className="motion-safe:animate-spin" />
          ) : (
            <Mic size={16} aria-hidden />
          )}
          {transcribing ? "Transcribing…" : "Record"}
        </button>
      ) : (
        <button
          type="button"
          onClick={onStop}
          className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-(--color-danger-text) text-(--color-danger-text) bg-(--color-surface) text-sm font-medium"
        >
          <Square size={14} aria-hidden fill="currentColor" />
          Stop
        </button>
      )}
      {status === "recording" && (
        <span className="inline-flex items-center gap-1.5 text-sm text-(--color-text-secondary) tabular-nums">
          <span aria-hidden className="size-2 rounded-full bg-(--color-danger-text) motion-safe:animate-pulse" />
          Recording {formatElapsed(elapsedMs)} / {formatElapsed(MAX_RECORDING_MS)}
        </span>
      )}
      {status === "starting" && (
        <span className="text-sm text-(--color-text-secondary)">Waiting for microphone…</span>
      )}
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
