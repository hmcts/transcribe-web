"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type DecisionDownload,
  useDecisionDownload,
} from "@/components/workspace/decision/download-button";
import {
  createDecision,
  getDecision,
  listVersions,
  setDecisionStatus,
} from "@/lib/decision/api";
import { DecisionError } from "@/lib/decision/errors";
import {
  ISSUED_DONE_TEXT,
  NO_LONGER_READY_TEXT,
  newVersionDoneText,
  READY_DONE_TEXT,
} from "@/lib/decision/status-actions";
import type {
  DecisionDocument,
  DecisionSource,
  DecisionState,
} from "@/lib/decision/types";
import { mayHaveCommitted } from "@/lib/decision/use-autosave";
import { type DecisionLoad, useDecision } from "@/lib/decision/use-decision";
import { toast } from "@/lib/toast";

// DIAAT-542 (AC 4.2.1, 4.3.1 to 4.3.4), D28, DA-13, DA-19 (decision-14): the decision's state for the
// whole workspace, so the header reads it on every tab and the Decision tab's rail acts on it.
//
// - One read (`GET /api/decisions/{h}`) per workspace load, when `decision_tab` is on and the hearing has
//   a real id and a template; it is read again when the template changes, when the page comes back to
//   the foreground (`useDecision`), when the Decision tab opens (so Details' changes show), and after
//   every action here (the answer of each call is the new document).
// - The page never decides readiness by itself: Mark as ready with gaps in the document the server
//   sent shows the error summary and calls nothing; with none it asks the server, which applies the
//   same rule (409 `decision_not_ready` carries the gaps again).
// - Nothing here logs, tracks or reports judge text (DIAAT-298): the failure the page shows holds the
//   API's own words and the error reference only.
//
// TODO(content): the sentences are the spec's or plain stand-ins; the content area owns the final wording.

export type DecisionAction = "ready" | "issued" | "new-version";

/** A failure of a status action: persistent on the page (D24), never a toast. */
export interface ActionFailure {
  text: string;
  /** The error reference of the response, when it carried one (DIAAT-565). */
  requestId?: string;
}

export const SAVED_LINE_ID = "decision-saved-line";

export interface DecisionStateValue {
  hearingId: string;
  source: DecisionSource;
  load: DecisionLoad;
  /** The decision as the server last sent it; null until it has been read (or when it is not available). */
  document: DecisionDocument | null;
  /** Its effective state; null while unknown. */
  state: DecisionState | null;
  /** The action in flight, if one is. */
  busy: DecisionAction | null;
  failure: ActionFailure | null;
  /** The page's own sentence for the last change of state (D24: a toast is never the only copy). */
  statusText: string;
  /** The error summary is on show (Mark as ready was pressed with gaps left) and the key that refocuses it. */
  showErrorSummary: boolean;
  errorSummaryFocusKey: number;
  markReady: () => Promise<boolean>;
  markIssued: () => Promise<boolean>;
  makeNewVersion: () => Promise<boolean>;
  /** Forget the last action's failure (the new-version dialog opens without an old one in it). */
  clearFailure: () => void;
  /** The header's Download decision (the toolbar's Download Word shares its state). */
  download: DecisionDownload;
  /** Put focus on the toolbar's saved line (after Make a new version). */
  focusSavedLine: () => void;
  /**
   * The Decision tab hands its autosave's `flush` here while it is on the page (and `null` when it
   * leaves). The provider sits above the tab, so this is how Mark as ready, Mark as issued, New version
   * and Download, whichever button they are pressed from, save the words still waiting for their 2 s
   * first (S-5.4, D10, AC-X15).
   */
  registerFlush: (flush: (() => Promise<boolean>) | null) => void;
  /**
   * Save what is typed and still waiting, before something other than a link leaves the tab (Ask going
   * to a passage). False: it could not be saved. True at once when the tab is not on the page.
   */
  flushWaiting: () => Promise<boolean>;
  /** The Decision tab hands its autosave's `hold` here while it is on the page (`null` when it leaves). */
  registerHold: (
    hold: (<T>(operation: () => Promise<T>) => Promise<T>) | null
  ) => void;
  /** Run an operation with the Decision tab's saves held until it ends; at once when the tab is not open. */
  holdSaves: <T>(operation: () => Promise<T>) => Promise<T>;
}

const DecisionStateContext = createContext<DecisionStateValue | null>(null);

/** The decision's state and actions; null when there is no provider (the flag is off, or no stored decision can exist). */
export function useDecisionState(): DecisionStateValue | null {
  return useContext(DecisionStateContext);
}

/** Said when what the judge typed could not be saved first: nothing was sent. The tab's own notice says why. */
const NOT_SAVED: Record<DecisionAction, string> = {
  ready:
    "Your latest changes haven't been saved yet, so the decision wasn't marked as ready to issue. Check the notice on the decision, then try again.",
  issued:
    "Your latest changes haven't been saved yet, so the decision wasn't marked as issued. Check the notice on the decision, then try again.",
  "new-version":
    "Your latest changes haven't been saved yet, so no new version was made. Check the notice on the decision, then try again.",
};

const COULD_NOT: Record<DecisionAction, string> = {
  ready: "The decision couldn't be marked as ready to issue. Try again.",
  issued: "The decision couldn't be marked as issued. Try again.",
  "new-version": "The new version couldn't be made. Try again.",
};

/**
 * No answer came back (a timeout, a dropped connection, or a gateway's 502 or 504) and the decision read back
 * does not show it done, or could not be read: the server may still be doing it (a request the browser
 * gave up on can commit after), so the page never says "Nothing was changed" here.
 */
const OUTCOME_UNKNOWN: Record<DecisionAction, string> = {
  ready:
    "The decision couldn't be reached, so we can't tell yet if it was marked as ready to issue. Reload the page to check before trying again.",
  issued:
    "The decision couldn't be reached, so we can't tell yet if it was marked as issued. Reload the page to check before trying again.",
  "new-version":
    "The decision couldn't be reached, so we can't tell yet if a new version was made. Reload the page to check before trying again.",
};

/**
 * Whether a decision read back shows the action done, also when another tab has moved it on since:
 * an issued decision was ready first, and a new version (made only from issued) is anything but
 * issued, or issued again after it: an issued decision is only ever written by its reopen, so one
 * whose token is past the one the request was sent with (`sent`) was reopened.
 */
const DONE: Record<
  DecisionAction,
  (document: DecisionDocument, sent: number | null) => boolean
> = {
  ready: (document) =>
    document.state === "ready" || document.state === "issued",
  issued: (document) => document.state === "issued",
  "new-version": (document, sent) =>
    document.state !== "issued" ||
    (sent !== null && (document.version ?? -1) > sent),
};

/**
 * The number of the decision's newest version, from the list: the document's `version` is its save
 * token, not a version number. Null when the list cannot be read (the message then leaves it out).
 */
async function newestVersionNumber(hearingId: string): Promise<number | null> {
  try {
    const page = await listVersions(hearingId, { limit: 1 });
    return page.versions.find((item) => item.current)?.number ?? null;
  } catch {
    return null;
  }
}

/**
 * The newer of two documents of one stored decision, by its token (`version` goes up on every write).
 * Equal: the one already shown. Null: none.
 */
function newerOf(
  shown: DecisionDocument | null,
  read: DecisionDocument | null
): DecisionDocument | null {
  if (!read) return shown;
  if (!shown) return read;
  return (read.version ?? -1) > (shown.version ?? -1) ? read : shown;
}

/**
 * A failure the server may have succeeded behind: no answer at all, or a gateway's 502 or 504 (Front
 * Door or Caddy gave up waiting). The API's own 500 rolled back, so it is said as a failure.
 */
function outcomeUnknown(error: unknown): error is DecisionError {
  return (
    error instanceof DecisionError &&
    (error.status === 0 || error.status === 502 || error.status === 504)
  );
}

/** The words of a refusal. `null`: nothing to add (the page already says it another way). */
function failureText(
  error: DecisionError | null,
  action: DecisionAction
): string {
  if (!error) return COULD_NOT[action];
  switch (error.code) {
    case "decision_changed":
      return "This decision was changed somewhere else, so nothing was changed here. It now shows the latest version. Try again.";
    case "decision_issued":
      return "This decision has already been issued.";
    case "decision_not_ready":
      return action === "issued"
        ? "This decision isn't ready to issue. Check it, then mark it ready again."
        : "This decision can't be marked as ready yet. Finish what is listed first.";
    case "template_file_missing":
      return "The Word file this decision was made from can't be found, so it can't be marked as issued.";
    case "no_template":
      return "This hearing has no template, so there is no decision to mark.";
    default:
      break;
  }
  if (error.status === 401) {
    return "You've been signed out. Nothing was changed.";
  }
  if (error.status === 0) {
    return "The decision couldn't be reached. Nothing was changed. Try again.";
  }
  return COULD_NOT[action];
}

export function DecisionStateProvider({
  enabled,
  hearingId,
  templateId,
  children,
}: {
  /** `decision_tab` on, the judge may use it, the hearing has a real id and a template. */
  enabled: boolean;
  hearingId: string;
  /** The pinned template's id: a change reads the decision again. */
  templateId?: string | null;
  children: ReactNode;
}) {
  const source = useMemo<DecisionSource>(
    () => ({ kind: "hearing", hearingId }),
    [hearingId]
  );
  const load = useDecision(enabled ? source : null);
  const document = enabled ? load.document : null;
  const state = document?.state ?? null;

  const documentRef = useRef(document);
  documentRef.current = document;
  // The Decision tab's autosave flush while the tab is on the page (`registerFlush`).
  const flushRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerFlush = useCallback(
    (flush: (() => Promise<boolean>) | null) => {
      flushRef.current = flush;
    },
    []
  );
  const flushWaiting = useCallback(
    () => flushRef.current?.() ?? Promise.resolve(true),
    []
  );
  const holdRef = useRef<
    (<T>(operation: () => Promise<T>) => Promise<T>) | null
  >(null);
  // Requests made with no Decision tab on the page (a quote from the Transcript tab): a tab that opens
  // while one is out waits for it before it saves anything.
  const outstanding = useRef<Set<Promise<unknown>>>(new Set());
  const registerHold = useCallback(
    (hold: (<T>(operation: () => Promise<T>) => Promise<T>) | null) => {
      holdRef.current = hold;
      if (!hold || outstanding.current.size === 0) return;
      // One hold for every request still out: the saves wait for all of them, and go on from the newest
      // decision any of them answered with.
      const requests = [...outstanding.current];
      void hold(async () => {
        const answers = await Promise.allSettled(requests);
        // One that got no answer may have been done: its error goes to the hold, which reads the decision
        // before the saves go on (they are not sent with a token it may have moved past).
        const unanswered = answers.find(
          (answer) =>
            answer.status === "rejected" && mayHaveCommitted(answer.reason)
        );
        if (unanswered?.status === "rejected") throw unanswered.reason;
        let newest: { version?: unknown } | null = null;
        for (const answer of answers) {
          const value = answer.status === "fulfilled" ? answer.value : null;
          const version = (value as { version?: unknown } | null)?.version;
          if (
            typeof version === "number" &&
            (typeof newest?.version !== "number" || version > newest.version)
          ) {
            newest = value as { version?: unknown };
          }
        }
        return newest;
      }).catch(() => undefined);
    },
    []
  );
  const holdSaves = useCallback(
    <T,>(operation: () => Promise<T>): Promise<T> => {
      // Every request is kept until it is answered, held or not: a Decision tab that opens meanwhile
      // (the judge went to another tab and back) waits for it too.
      const request = holdRef.current
        ? holdRef.current(operation)
        : operation();
      outstanding.current.add(request);
      const done = () => {
        outstanding.current.delete(request);
      };
      request.then(done, done);
      return request;
    },
    []
  );
  // What the page holds now: after a save has answered, the render that draws it has not happened yet.
  const latestOf = load.latest;
  const [busy, setBusy] = useState<DecisionAction | null>(null);
  const busyRef = useRef(false);
  const [failure, setFailure] = useState<ActionFailure | null>(null);
  const [statusText, setStatusText] = useState("");
  const [summaryOn, setSummaryOn] = useState(false);
  const [summaryKey, setSummaryKey] = useState(0);

  // The template changed (Details): the decision is made from another file now.
  const lastTemplate = useRef(templateId);
  const refresh = load.refresh;
  useEffect(() => {
    if (lastTemplate.current === templateId) return;
    lastTemplate.current = templateId;
    if (enabled) void refresh();
  }, [templateId, enabled, refresh]);

  // A ready decision whose content changed reads back as draft (DA-13): say so once.
  const lastState = useRef<DecisionState | null>(null);
  useEffect(() => {
    if (lastState.current === "ready" && state === "draft") {
      setStatusText(NO_LONGER_READY_TEXT);
    }
    lastState.current = state;
  }, [state]);

  const apply = load.apply;
  const fail = useCallback(
    (error: unknown, action: DecisionAction) => {
      const refusal = error instanceof DecisionError ? error : null;
      // The server's own document (a 409 carries it) is the truth now.
      if (refusal?.document) apply(refusal.document);
      if (
        refusal?.code === "decision_not_ready" &&
        action === "ready" &&
        (refusal.document?.gaps.length ?? 0) > 0
      ) {
        // The same summary the page shows for a gap it already knew of.
        setFailure(null);
        setSummaryOn(true);
        setSummaryKey((key) => key + 1);
        return;
      }
      if (
        refusal?.code === "decision_not_ready" &&
        action === "issued" &&
        refusal.document &&
        refusal.document.state !== "ready"
      ) {
        // The status line already says "No longer ready".
        setFailure(null);
        return;
      }
      setFailure({
        text: failureText(refusal, action),
        requestId: refusal?.requestId || undefined,
      });
    },
    [apply]
  );

  /**
   * No answer came back (DIAAT-542): the server may have done it, so the decision is read again and
   * the page says what it shows. True when it shows the action done, said as for an answer.
   */
  const settle = useCallback(
    async (
      action: DecisionAction,
      error: DecisionError,
      sent: number | null
    ): Promise<boolean> => {
      const requestId = error.requestId || undefined;
      // The page's own reads and saves may answer while this one is out, in any order (one may have
      // shown it done before the request gave up): whichever document is newest (its token goes up
      // on every write) is the truth, whatever arrived last. The one the request was sent from is
      // never taken for done: no action's test passes on it.
      let read: DecisionDocument | null = null;
      try {
        read = await getDecision(hearingId);
      } catch {
        // Nothing read here; what the page holds may still show it.
      }
      const now = newerOf(latestOf(), read);
      if (now && now === read) {
        apply(read);
        // Taking it drops any page read still out, which may be newer still (another tab moved it on
        // meanwhile): read once more, so the page ends on the newest.
        void refresh();
      }
      if (!now || !DONE[action](now, sent)) {
        setFailure({ text: OUTCOME_UNKNOWN[action], requestId });
        return false;
      }
      const text =
        action === "ready"
          ? READY_DONE_TEXT
          : action === "issued"
            ? ISSUED_DONE_TEXT
            : newVersionDoneText(await newestVersionNumber(hearingId));
      if (action === "ready") setSummaryOn(false);
      setStatusText(text);
      toast.success(text);
      return true;
    },
    [hearingId, apply, latestOf, refresh]
  );

  const clearFailure = useCallback(() => setFailure(null), []);

  // Every gap fixed without pressing the button: the summary is over, so it does not come back by
  // itself if a later change brings gaps back (it is opened only by a press, or a refused answer).
  const gapCount = document?.gaps.length;
  useEffect(() => {
    if (gapCount === 0) setSummaryOn(false);
  }, [gapCount]);

  const begin = useCallback((action: DecisionAction): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(action);
    setFailure(null);
    return true;
  }, []);
  const end = useCallback(() => {
    busyRef.current = false;
    setBusy(null);
  }, []);

  /** Save what is waiting, then read the decision as that left it. Null (with the notice) when it could not be saved. */
  const saveFirst = useCallback(
    async (action: DecisionAction): Promise<DecisionDocument | null> => {
      if (!(await flushWaiting())) {
        // Nothing is sent; the tab says which box (a notice, or the conflict's two choices).
        setFailure({ text: NOT_SAVED[action] });
        return null;
      }
      return latestOf();
    },
    [flushWaiting, latestOf]
  );

  const markReady = useCallback(async (): Promise<boolean> => {
    if (!documentRef.current || busyRef.current) return false;
    if (!begin("ready")) return false;
    let sent: number | null = null;
    try {
      // The words typed in the last 2 s are saved first: the version sent below is the one they make.
      const current = await saveFirst("ready");
      if (!current) return false;
      // The document's own gaps are the server's: pressing with some left shows the summary and calls nothing.
      if (current.gaps.length > 0) {
        setStatusText("");
        setSummaryOn(true);
        setSummaryKey((key) => key + 1);
        return false;
      }
      let from = current;
      // Reading stored nothing (DA-7): the stored draft is made now, idempotently.
      if (from.state === "none") {
        from = await createDecision(hearingId);
        apply(from);
      }
      sent = from.version ?? null;
      const next = await setDecisionStatus(hearingId, "ready", from.version);
      apply(next);
      setSummaryOn(false);
      setStatusText(READY_DONE_TEXT);
      toast.success(READY_DONE_TEXT);
      return true;
    } catch (error) {
      if (outcomeUnknown(error)) return await settle("ready", error, sent);
      fail(error, "ready");
      return false;
    } finally {
      end();
    }
  }, [hearingId, apply, fail, settle, begin, end, saveFirst]);

  const markIssued = useCallback(async (): Promise<boolean> => {
    const before = documentRef.current;
    if (!before || before.state !== "ready") return false;
    if (!begin("issued")) return false;
    let sent: number | null = null;
    try {
      const current = await saveFirst("issued");
      // What was typed last may have made it a draft again (DA-13): the status line says so, nothing is issued.
      if (!current || current.state !== "ready") return false;
      sent = current.version ?? null;
      const next = await setDecisionStatus(
        hearingId,
        "issued",
        current.version
      );
      apply(next);
      setStatusText(ISSUED_DONE_TEXT);
      toast.success(ISSUED_DONE_TEXT);
      return true;
    } catch (error) {
      if (outcomeUnknown(error)) return await settle("issued", error, sent);
      fail(error, "issued");
      return false;
    } finally {
      end();
    }
  }, [hearingId, apply, fail, settle, begin, end, saveFirst]);

  const makeNewVersion = useCallback(async (): Promise<boolean> => {
    const before = documentRef.current;
    if (!before || before.state !== "issued") return false;
    if (!begin("new-version")) return false;
    let sent: number | null = null;
    try {
      const current = await saveFirst("new-version");
      if (!current || current.state !== "issued") return false;
      // `draft` from `issued` is reopen: the issued version is kept, version N+1 is a draft copy.
      sent = current.version ?? null;
      const next = await setDecisionStatus(hearingId, "draft", current.version);
      apply(next);
      // The document's `version` is its save token: the new version's number is read from the list.
      const text = newVersionDoneText(await newestVersionNumber(hearingId));
      setStatusText(text);
      toast.success(text);
      return true;
    } catch (error) {
      if (outcomeUnknown(error))
        return await settle("new-version", error, sent);
      fail(error, "new-version");
      return false;
    } finally {
      end();
    }
  }, [hearingId, apply, fail, settle, begin, end, saveFirst]);

  const download = useDecisionDownload({
    source,
    documentState: state ?? "none",
    onStored: apply,
    flush: flushWaiting,
  });

  const focusSavedLine = useCallback(() => {
    // After the dialog has gone and the toolbar has drawn its new line.
    setTimeout(() => {
      globalThis.document.getElementById(SAVED_LINE_ID)?.focus();
    }, 0);
  }, []);

  const value = useMemo<DecisionStateValue | null>(
    () =>
      enabled
        ? {
            hearingId,
            source,
            load,
            document,
            state,
            busy,
            failure,
            statusText,
            showErrorSummary: summaryOn && (document?.gaps.length ?? 0) > 0,
            errorSummaryFocusKey: summaryKey,
            markReady,
            markIssued,
            makeNewVersion,
            clearFailure,
            download,
            focusSavedLine,
            registerFlush,
            flushWaiting,
            registerHold,
            holdSaves,
          }
        : null,
    [
      enabled,
      hearingId,
      source,
      load,
      document,
      state,
      busy,
      failure,
      statusText,
      summaryOn,
      summaryKey,
      markReady,
      markIssued,
      makeNewVersion,
      clearFailure,
      download,
      focusSavedLine,
      registerFlush,
      flushWaiting,
      registerHold,
      holdSaves,
    ]
  );

  return (
    <DecisionStateContext.Provider value={value}>
      {children}
    </DecisionStateContext.Provider>
  );
}
