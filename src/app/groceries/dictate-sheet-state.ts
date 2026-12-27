import type { ReviewGroceryItem } from "./dictate-schema";

export type ReviewRow = ReviewGroceryItem & { id: string; error?: string };

/**
 * The dictation sheet is in exactly one of these at a time. It used to be six separate flags, which
 * let it show the review screen while the microphone was still recording, and kept Parse disabled
 * after Cancel until a request nobody wanted had finished.
 *
 * Whether the microphone is live is not repeated here: `useAudioRecorder` owns that, and it can only
 * be started from `composing`.
 */
type Phase =
  | { phase: "closed" }
  | { phase: "composing"; transcript: string; error: string | null }
  /** A clip or a transcript is with the server. The text stays editable meanwhile. */
  | { phase: "transcribing" | "parsing"; transcript: string }
  /** `transcript` is kept so Back returns to it. */
  | { phase: "reviewing"; transcript: string; rows: ReviewRow[] }
  /** These rows are already being inserted, so they can be neither edited nor cancelled. */
  | { phase: "committing"; transcript: string; rows: ReviewRow[] };

/** `session` counts openings, so a reply to a request made before a Cancel can be recognised. */
export type SheetState = Phase & { session: number };

type SheetAction =
  | { type: "opened" }
  | { type: "closed" }
  | { type: "transcriptEdited"; transcript: string }
  | { type: "recordingStarted" }
  | { type: "clipSent" }
  | { type: "transcribed"; session: number; text: string }
  | { type: "parseSent" }
  | { type: "parsed"; session: number; rows: ReviewRow[] }
  | { type: "requestFailed"; session: number; error: string }
  | { type: "rowEdited"; id: string; patch: Partial<ReviewRow> }
  | { type: "rowRemoved"; id: string }
  | { type: "backPressed" }
  | { type: "commitSent" }
  | { type: "commitFailed"; rows: ReviewRow[] };

export const INITIAL_SHEET: SheetState = { phase: "closed", session: 0 };

/** An action that does not belong to the current phase, or answers an older session, does nothing. */
export function sheetReducer(state: SheetState, action: SheetAction): SheetState {
  const { session } = state;

  switch (action.type) {
    case "opened":
      return { phase: "composing", session: session + 1, transcript: "", error: null };
    case "closed":
      return { phase: "closed", session };
    case "transcriptEdited":
      return state.phase === "composing" || state.phase === "transcribing" || state.phase === "parsing"
        ? { ...state, transcript: action.transcript }
        : state;
    case "recordingStarted":
      return state.phase === "composing" ? { ...state, error: null } : state;
    case "clipSent":
      return state.phase === "composing"
        ? { phase: "transcribing", session, transcript: state.transcript }
        : state;
    case "transcribed": {
      if (state.phase !== "transcribing" || action.session !== session) return state;
      const { transcript } = state;
      return {
        phase: "composing",
        session,
        transcript: transcript.trim() === "" ? action.text : `${transcript.trimEnd()} ${action.text}`,
        error: null,
      };
    }
    case "parseSent":
      return state.phase === "composing" ? { phase: "parsing", session, transcript: state.transcript } : state;
    case "parsed":
      return state.phase === "parsing" && action.session === session
        ? { phase: "reviewing", session, transcript: state.transcript, rows: action.rows }
        : state;
    case "requestFailed":
      return (state.phase === "transcribing" || state.phase === "parsing") && action.session === session
        ? { phase: "composing", session, transcript: state.transcript, error: action.error }
        : state;
    case "rowEdited":
      return state.phase === "reviewing"
        ? { ...state, rows: state.rows.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)) }
        : state;
    case "rowRemoved": {
      if (state.phase !== "reviewing") return state;
      const rows = state.rows.filter((row) => row.id !== action.id);
      return rows.length > 0
        ? { ...state, rows }
        : { phase: "composing", session, transcript: state.transcript, error: null };
    }
    case "backPressed":
      return state.phase === "reviewing"
        ? { phase: "composing", session, transcript: state.transcript, error: null }
        : state;
    case "commitSent":
      return state.phase === "reviewing" ? { ...state, phase: "committing" } : state;
    case "commitFailed":
      return state.phase === "committing" ? { ...state, phase: "reviewing", rows: action.rows } : state;
  }
}
