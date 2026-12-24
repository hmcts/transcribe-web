"use client";

import { Download } from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { downloadDecision } from "@/lib/decision/download";
import type { DecisionDocument, DecisionSource } from "@/lib/decision/types";

// DIAAT-544 AC 6.1.1 to 6.1.4 (decision-15): Download Word, in the toolbar in every state.
//
// - While the file is being made the button is `aria-disabled` (not `disabled`: it keeps focus and a
//   second activation does nothing) and a polite status line says so, then names the file (D24: a toast
//   would be a second copy; the line is the page's own).
// - A failure is a persistent alert under the toolbar with Try again and the error reference when
//   the response carried one (DIAAT-565). Nothing was saved. Focus stays on the button (or goes back
//   to it when Try again, which then disappears, is used).
// - Nothing is logged, tracked or announced beyond the page: no file name or case text leaves it.
//
// TODO(content): the wording below is the spec's; the content area owns the final text and the support
// contact link (D21).

export const PREPARING_TEXT = "Preparing the Word document…";
export const FAILED_TEXT =
  "The Word document couldn't be made, so nothing was downloaded. Try again.";
/** The words the judge typed could not be saved first, so the file would have left them out. */
export const UNSAVED_TEXT =
  "Your latest changes haven't been saved yet, so nothing was downloaded. Try again once they are saved.";

type DownloadState =
  | { phase: "idle" }
  | { phase: "preparing" }
  | { phase: "done"; fileName: string }
  | { phase: "failed"; requestId?: string; unsaved?: boolean };

export interface DecisionDownload {
  state: DownloadState;
  start: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}

/** The state of one download, shared by the button and the feedback under the toolbar. */
export function useDecisionDownload({
  source,
  documentState,
  onStored,
  flush,
}: {
  source: DecisionSource;
  /** The document's state: a stored hearing with `none` is stored first. */
  documentState: DecisionDocument["state"];
  onStored?: (document: DecisionDocument) => void;
  /**
   * Saves what the judge has typed (the Decision tab's autosave) and says whether nothing is left
   * unsaved. The file is made from the stored decision, so it is asked for first (S-5.4, D10): a false
   * answer stops the download with a notice.
   */
  flush?: () => Promise<boolean>;
}): DecisionDownload {
  const [state, setState] = useState<DownloadState>({ phase: "idle" });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  // What the click reads is the latest, not what the first render closed over.
  const latest = useRef({ source, documentState, onStored, flush });
  latest.current = { source, documentState, onStored, flush };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const start = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setState({ phase: "preparing" });
    void (async () => {
      try {
        const saved = (await latest.current.flush?.()) ?? true;
        if (!saved) {
          if (alive.current) setState({ phase: "failed", unsaved: true });
          return;
        }
        // Read after the save: it may have stored the decision and changed its state.
        const { source, documentState, onStored } = latest.current;
        const fileName = await downloadDecision(source, {
          state: documentState,
          onStored,
        });
        if (alive.current) setState({ phase: "done", fileName });
      } catch (caught) {
        const requestId = (caught as { requestId?: unknown } | null)?.requestId;
        if (alive.current) {
          setState({
            phase: "failed",
            requestId:
              typeof requestId === "string" && requestId
                ? requestId
                : undefined,
          });
        }
      } finally {
        busy.current = false;
      }
    })();
  }, []);

  return { state, start, buttonRef };
}

export function DownloadButton({ download }: { download: DecisionDownload }) {
  const preparing = download.state.phase === "preparing";
  return (
    <Button
      ref={download.buttonRef}
      type="button"
      variant="outline"
      size="sm"
      aria-disabled={preparing || undefined}
      onClick={() => download.start()}
    >
      <Download aria-hidden="true" />
      Download Word
    </Button>
  );
}

/** The polite status line and, after a failure, the alert with Try again. Sits under the toolbar. */
export function DownloadFeedback({ download }: { download: DecisionDownload }) {
  const { state } = download;
  const text =
    state.phase === "preparing"
      ? PREPARING_TEXT
      : state.phase === "done"
        ? `Downloaded ${state.fileName}.`
        : "";
  return (
    <div className="w-full" data-slot="decision-download-feedback">
      {/* Always on the page, so a change in it is announced. */}
      <p
        role="status"
        aria-live="polite"
        data-slot="decision-download-status"
        className="text-sm text-muted-foreground"
      >
        {text}
      </p>
      {state.phase === "failed" ? (
        <Notice
          variant="red"
          data-slot="decision-download-failed"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                download.start();
                download.buttonRef.current?.focus();
              }}
            >
              Try again
            </Button>
          }
        >
          {state.unsaved ? UNSAVED_TEXT : FAILED_TEXT}
          {state.requestId ? (
            <>
              {" "}
              <span className="whitespace-nowrap">
                Reference {state.requestId}
              </span>
            </>
          ) : null}
        </Notice>
      ) : null}
    </div>
  );
}
