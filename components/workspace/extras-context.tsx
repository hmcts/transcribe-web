"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

/**
 * What a tab's content tells the workspace's shell (DIAAT-556). The header (workspace-3), the tab
 * badges and the journey read it; the dictation workspace (workspace-12) fills it on
 * `/hearing/current`. It is empty by default, so the shell works and is tested without any
 * dictation code, and nothing in the shell imports from `components/workspace/dictation/`.
 */
export interface WorkspaceExtras {
  /** The header's one primary action (SD-19: Submit hearing for a dictation). */
  primaryAction?: {
    label: string;
    busyLabel: string;
    busy: boolean;
    onClick: () => void;
  };
  /**
   * Throw away the live draft. The header asks first, in a named confirm; the dialog stays open
   * if `onClick` throws or rejects.
   */
  discardAction?: { label: string; onClick: () => void | Promise<void> };
  /** The template of the live draft: the header's summary links its name to Details. */
  templateName?: string;
  /** Opens the History drawer (workspace-8): the menu offers "History" only when this is given. */
  openHistory?: () => void;
  /**
   * Opens the About this recording drawer (workspace-8). The Transcript tab's toolbar button and
   * footer link are drawn only when this is given; workspace-8 provides it.
   */
  openAbout?: () => void;
  /** Exports the transcript (workspace-22): offered only when this is given and `transcript_export` is on. */
  exportTranscript?: () => void;
  /** Added to the header's summary line. */
  summaryExtra?: string;
  /** Required answers still missing: the Details badge. */
  detailsMissing?: number;
  hasDictatedWords?: boolean;
  /** Any words or answers: the decision is being drafted (D3), as the Hearings list says. */
  hasWork?: boolean;
  /** Every required answer is given: the journey's Details step. */
  detailsDone?: boolean;
  /**
   * A speech alert is active (DIAAT-297): the page title is then the alarm title, whichever tab
   * is open (SD-22).
   */
  alarm?: boolean;
  /**
   * An error summary is on show (Details after a failed Submit): the page title starts "Error: "
   * (AC-X7). The alarm outranks it.
   */
  errorTitle?: boolean;
}

const EMPTY: WorkspaceExtras = Object.freeze({});

const ExtrasContext = createContext<WorkspaceExtras>(EMPTY);
const SetExtrasContext = createContext<(extras: WorkspaceExtras) => void>(
  () => undefined
);

/** The extras of the workspace around the caller; empty with no workspace. */
export function useWorkspaceExtras(): WorkspaceExtras {
  return useContext(ExtrasContext);
}

/** Holds the extras that the content under it publishes (`useProvideWorkspaceExtras`). */
export function WorkspaceExtrasProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [extras, setExtras] = useState<WorkspaceExtras>(EMPTY);
  const set = useCallback((next: WorkspaceExtras) => setExtras(next), []);
  const value = useMemo(() => extras, [extras]);
  return (
    <SetExtrasContext.Provider value={set}>
      <ExtrasContext.Provider value={value}>{children}</ExtrasContext.Provider>
    </SetExtrasContext.Provider>
  );
}

/**
 * Publish `extras` to the shell while the caller is mounted, and clear them when it goes.
 * `extras` must be memoised (a new object every render would publish every render).
 */
export function useProvideWorkspaceExtras(extras: WorkspaceExtras): void {
  const set = useContext(SetExtrasContext);
  useEffect(() => {
    set(extras);
    return () => set(EMPTY);
  }, [extras, set]);
}
