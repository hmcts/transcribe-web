import type { TranslationLanguage } from "@/lib/translation/languages";
import type {
  ServerMessage,
  ServerStatusState,
} from "@/lib/translation/protocol";

export interface Statement {
  id: string;
  detectedLanguage: string;
  source: string;
  translation: string;
  final: boolean;
}

export type Phase =
  | "idle"
  | "starting"
  | "live"
  | "paused"
  | "reconnecting"
  | "ended"
  | "failed";

export type Failure =
  | "unavailable"
  | "switched_off"
  | "microphone_blocked"
  | "no_microphone";

export interface TranslationSessionState {
  phase: Phase;
  paused: boolean;
  failure: Failure | null;
  status: ServerStatusState | null;
  speechInput: boolean;
  language: TranslationLanguage | null;
  /** Oldest first. Held in memory only, and capped. */
  statements: Statement[];
  startedAt: number | null;
  endedAt: number | null;
}

export type TranslationAction =
  | { type: "starting"; language: TranslationLanguage; at: number }
  | { type: "session"; language: TranslationLanguage }
  | { type: "server"; message: ServerMessage; at: number }
  | { type: "paused" }
  | { type: "resumed" }
  | { type: "reconnecting" }
  | { type: "failed"; failure: Failure; at: number }
  | { type: "ended"; at: number }
  | { type: "reset" };

export const MAX_STATEMENTS = 200;

export const initialTranslationState: TranslationSessionState = {
  phase: "idle",
  paused: false,
  failure: null,
  status: null,
  speechInput: true,
  language: null,
  statements: [],
  startedAt: null,
  endedAt: null,
};

const isOver = (state: TranslationSessionState) =>
  state.phase === "ended" || state.phase === "failed" || state.phase === "idle";

function upsert(statements: Statement[], next: Statement): Statement[] {
  const index = statements.findIndex((s) => s.id === next.id);
  if (index === -1) return [...statements, next].slice(-MAX_STATEMENTS);
  if (statements[index].final && !next.final) return statements;
  const copy = statements.slice();
  copy[index] = next;
  return copy;
}

function onServer(
  state: TranslationSessionState,
  message: ServerMessage,
  at: number
): TranslationSessionState {
  switch (message.type) {
    case "ready":
      return {
        ...state,
        phase: state.paused ? "paused" : "live",
        status: state.paused ? "paused" : "listening",
        speechInput: message.speechInput,
      };
    case "partial":
    case "final":
      return {
        ...state,
        statements: upsert(state.statements, {
          id: message.id,
          detectedLanguage: message.detectedLanguage,
          source: message.source,
          translation: message.translation,
          final: message.type === "final",
        }),
      };
    case "status":
      if (message.state === "paused") {
        return { ...state, status: "paused", paused: true, phase: "paused" };
      }
      if (message.state === "listening" && state.phase === "paused") {
        return { ...state, status: "listening", paused: false, phase: "live" };
      }
      return { ...state, status: message.state };
    case "ended":
      return { ...state, phase: "ended", endedAt: state.endedAt ?? at };
  }
}

export function translationReducer(
  state: TranslationSessionState,
  action: TranslationAction
): TranslationSessionState {
  switch (action.type) {
    case "starting":
      return {
        ...initialTranslationState,
        phase: "starting",
        language: action.language,
        speechInput: action.language.speechInput,
        startedAt: action.at,
      };
    case "session":
      return { ...state, language: action.language };
    case "server":
      if (isOver(state)) return state;
      return onServer(state, action.message, action.at);
    case "paused":
      if (isOver(state)) return state;
      return {
        ...state,
        paused: true,
        phase: state.phase === "live" ? "paused" : state.phase,
      };
    case "resumed":
      if (isOver(state)) return state;
      return {
        ...state,
        paused: false,
        phase: state.phase === "paused" ? "live" : state.phase,
        status: state.status === "paused" ? "listening" : state.status,
      };
    case "reconnecting":
      if (isOver(state)) return state;
      return { ...state, phase: "reconnecting" };
    case "failed":
      if (state.phase === "ended") return state;
      return {
        ...state,
        phase: "failed",
        failure: action.failure,
        endedAt: state.endedAt ?? action.at,
      };
    case "ended":
      if (state.phase === "failed") return state;
      return { ...state, phase: "ended", endedAt: state.endedAt ?? action.at };
    case "reset":
      return initialTranslationState;
  }
}

/** Newest first: the order both halves show the statements in. */
export function newestFirst(statements: readonly Statement[]): Statement[] {
  return statements.slice().reverse();
}

export function latestFinal(
  statements: readonly Statement[]
): Statement | undefined {
  for (let i = statements.length - 1; i >= 0; i--) {
    if (statements[i].final) return statements[i];
  }
  return undefined;
}

export type Indicator =
  | "starting"
  | "live"
  | "paused"
  | "reconnecting"
  | "no_audio"
  | "ended";

export function indicatorFor(state: TranslationSessionState): Indicator {
  switch (state.phase) {
    case "ended":
    case "failed":
      return "ended";
    case "reconnecting":
      return "reconnecting";
    case "paused":
      return "paused";
    case "idle":
    case "starting":
      return "starting";
    case "live":
      return state.status === "no_audio" ? "no_audio" : "live";
  }
}

export type StatusBarKind =
  | "connecting"
  | "ok"
  | "paused"
  | "no_audio"
  | "translation_slow"
  | "reconnecting"
  | "error"
  | null;

export function statusBarFor(state: TranslationSessionState): StatusBarKind {
  if (state.phase === "failed") {
    return state.failure === "unavailable" ? "error" : null;
  }
  if (state.phase === "ended" || state.phase === "idle") return null;
  if (state.status === "error") return "error";
  if (state.phase === "reconnecting") return "reconnecting";
  if (state.phase === "paused") return "paused";
  if (state.phase === "starting") return "connecting";
  if (state.status === "no_audio") return "no_audio";
  if (state.status === "translation_slow") return "translation_slow";
  return "ok";
}
