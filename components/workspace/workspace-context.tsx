"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type HearingRecord,
  patchHearingRecord,
} from "@/lib/hearings/records-api";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { formatHearingDate } from "@/lib/recording/hearing-date";
import { withJob } from "@/lib/recording/hearing-days";
import type { Hearing, TranscriptionJob } from "@/lib/recording/types";
import { useFeedbackAbout } from "@/providers/feedback";

/**
 * The state of the hearing the workspace is open on (DIAAT-556), moved out of `HearingDetailView`
 * so the header, the tab badges and the tab bodies all read one hearing: the day a transcript
 * load or a poll brings in is the day the badge counts.
 *
 * `hearing` is the hearing as the API gave it, without transcripts (DIAAT-457); each day's
 * transcript is added as it is loaded.
 */
export interface HearingState {
  hearing: Hearing;
  /** Always the latest, for callbacks that must not wait for a render. */
  hearingRef: React.MutableRefObject<Hearing>;
  applyHearing: (next: Hearing) => void;
  /** A job read from the API (a poll, a transcript load): the day takes it. */
  applyJob: (job: TranscriptionJob) => void;
  /** Days read in full: one of them without segments has an empty transcript, not one still to load. */
  loadedDayIds: ReadonlySet<string>;
  setLoadedDayIds: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  /** Days whose transcript could not be loaded. */
  failedDayIds: ReadonlySet<string>;
  setFailedDayIds: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
}

/** The hearing's state, as `HearingDetailView` held it (same behaviour, now shareable). */
export function useHearingState(initialHearing: Hearing): HearingState {
  const [hearing, setHearing] = useState(initialHearing);
  const hearingRef = useRef(hearing);
  hearingRef.current = hearing;
  const applyHearing = useCallback((next: Hearing) => {
    hearingRef.current = next;
    setHearing(next);
  }, []);
  const [loadedDayIds, setLoadedDayIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [failedDayIds, setFailedDayIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const applyJob = useCallback(
    (job: TranscriptionJob) => {
      if (job.status === "COMPLETED") {
        setLoadedDayIds((ids) =>
          ids.has(job.id) ? ids : new Set(ids).add(job.id)
        );
      }
      applyHearing(withJob(hearingRef.current, job));
    },
    [applyHearing]
  );
  // Memoised: the workspace context value depends on this object, so every consumer would
  // otherwise re-render on each render of the provider.
  return useMemo(
    () => ({
      hearing,
      hearingRef,
      applyHearing,
      applyJob,
      loadedDayIds,
      setLoadedDayIds,
      failedDayIds,
      setFailedDayIds,
    }),
    [hearing, applyHearing, applyJob, loadedDayIds, failedDayIds]
  );
}

/** The two drawers of the workspace (workspace-8): facts about the recording, and its history. */
export type WorkspaceDrawer = "about" | "history";

export interface WorkspaceValue {
  /** The id in the address: a hearing's, or `current`. */
  hearingId: string;
  /** The hearing, or null for the live draft, which has no hearing record yet (SD-2). */
  hearing: Hearing | null;
  /** The shared state when there is a hearing. */
  state: HearingState | null;
  /**
   * The hearing entity (DIAAT-554, D30; workspace-26) when the workspace is open on one: the stored
   * case reference, the date and the template it is pinned to. Null on the live draft and on a
   * recording hearing opened without `hearing_records`.
   */
  record: HearingRecord | null;
  /**
   * The one stored case reference (D41): the record's when there is one, else the recording
   * hearing's. The header, the Details answer and the title read it; null on the live draft.
   */
  caseReference: string | null;
  /**
   * Store a new case reference on the hearing entity (`PATCH /api/hearing-records/<id>`), and the
   * workspace's hearing and record take the answer. Rejects with the API's words when it is
   * refused (the API records the refusal in the hearing's history too). Absent without a record.
   */
  saveCaseReference?: (caseReference: string) => Promise<void>;
  /** Pin the hearing entity to the template the judge chose (D30). Absent without a record. */
  saveTemplate?: (templateId: string, revision: string | null) => Promise<void>;
  /**
   * Goes up each time something changed the hearing through the API (the API writes a history row
   * whether the change was made or refused), so an open History reads its rows again. The header's
   * "Change case reference" calls `noteHistoryChange`; the History drawer (workspace-8) reads this.
   */
  historyRevision: number;
  noteHistoryChange: () => void;
  /** The drawer that is open, if one is. */
  drawer: WorkspaceDrawer | null;
  /**
   * Open the "About this recording" drawer (DIAAT-557, workspace-8). Anything that opens it (the
   * header menu, the toolbar button and the footer line of the Transcript tab) calls this. It
   * remembers what had focus, and focus goes back there when the drawer closes. Absent for the
   * live dictation, which has no recording to be about.
   */
  openAbout?: () => void;
  /** Open the History drawer (DIAAT-556); same rules as `openAbout`. */
  openHistory?: () => void;
  /**
   * Close the open drawer. `afterClose` runs once focus has been given back to the opener (an
   * export dialog that must be opened from where the drawer was opened).
   */
  closeDrawer: (afterClose?: () => void) => void;
  /** What had focus when the drawer was opened; the drawer host gives focus back to it. */
  drawerOpener: React.RefObject<HTMLElement | null>;
  /** Run once by the drawer host when it has closed (see `closeDrawer`). */
  takeAfterClose: () => (() => void) | null;
  /**
   * Open the Export transcript dialog (DIAAT-561, workspace-22). Anything that offers the export
   * (the header menu, the Transcript toolbar, the About drawer) calls this, once `transcript_export`
   * is on. It remembers what had focus. Absent for the live dictation, which has no transcript to
   * export.
   */
  exportTranscript?: () => void;
  /** Whether the export dialog is open; the host (`ExportTranscriptHost`) reads this. */
  exportOpen: boolean;
  setExportOpen: (open: boolean) => void;
  /** What had focus when the export was started; the dialog gives focus back to it. */
  exportOpener: React.RefObject<HTMLElement | null>;
  /**
   * "Show answers from Details" on the Decision tab (DIAAT-541, DA-16): a view only, kept here so it
   * survives a switch to another tab, and false again on a reload.
   */
  showAnswers: boolean;
  setShowAnswers: (on: boolean) => void;
}

const NO_CHANGE = (): void => undefined;
const NO_OPENER: React.RefObject<HTMLElement | null> = { current: null };
const NO_AFTER_CLOSE = (): null => null;

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

/**
 * Which drawer is open and where focus goes back to. One drawer at a time: opening the History
 * drawer from the About drawer replaces it, and the opener stays the one the first was opened from.
 */
function useDrawers() {
  const [drawer, setDrawer] = useState<WorkspaceDrawer | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const afterClose = useRef<(() => void) | null>(null);
  const shown = useRef<WorkspaceDrawer | null>(null);
  const open = useCallback((next: WorkspaceDrawer) => {
    // Only a drawer that is not open yet takes the focus it is opened from.
    if (shown.current === null) {
      const active = document.activeElement;
      opener.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
    }
    shown.current = next;
    setDrawer(next);
  }, []);
  const openAbout = useCallback(() => open("about"), [open]);
  const openHistory = useCallback(() => open("history"), [open]);
  const closeDrawer = useCallback((after?: () => void) => {
    afterClose.current = after ?? null;
    shown.current = null;
    setDrawer(null);
  }, []);
  const takeAfterClose = useCallback(() => {
    const run = afterClose.current;
    afterClose.current = null;
    return run;
  }, []);
  return useMemo(
    () => ({
      drawer,
      openAbout,
      openHistory,
      closeDrawer,
      drawerOpener: opener,
      takeAfterClose,
    }),
    [drawer, openAbout, openHistory, closeDrawer, takeAfterClose]
  );
}

/** Whether the export dialog is open, and where focus goes back to. */
function useExportDialog() {
  const [exportOpen, setExportOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const exportTranscript = useCallback(() => {
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    setExportOpen(true);
  }, []);
  return useMemo(
    () => ({
      exportTranscript,
      exportOpen,
      setExportOpen,
      exportOpener: opener,
    }),
    [exportTranscript, exportOpen]
  );
}

/** The Decision tab's view-only toggle; memoised so it adds no render of its own. */
function useShowAnswersState() {
  const [showAnswers, setShowAnswers] = useState(false);
  return useMemo(() => ({ showAnswers, setShowAnswers }), [showAnswers]);
}

/**
 * The hearing entity's record and what changes it (workspace-26). `onCaseReference` lets the
 * recording hearing, when there is one, take the new reference too, so the title, the breadcrumb and
 * the feedback label follow. Nothing here when the workspace has no record.
 */
function useEntityRecord(
  hearingId: string,
  initialRecord: HearingRecord | null,
  noteHistoryChange: () => void,
  onCaseReference?: (caseReference: string) => void
) {
  const [record, setRecord] = useState(initialRecord);
  const onCaseReferenceRef = useRef(onCaseReference);
  onCaseReferenceRef.current = onCaseReference;
  const saveCaseReference = useCallback(
    async (caseReference: string) => {
      try {
        // A language or jurisdiction switch waits for the change (DIAAT-458).
        const next = await holdJurisdictionSwitch(
          patchHearingRecord(hearingId, { case_reference: caseReference })
        );
        // Only what this save changed: the template can be saved at the same time (an upload's first
        // answer), and whichever reply comes last must not undo the other on the page.
        setRecord((held) =>
          held ? { ...held, case_reference: next.case_reference } : next
        );
        onCaseReferenceRef.current?.(next.case_reference ?? caseReference);
      } finally {
        // Made or refused, the API recorded it (`hearing.edit`, kind case_reference): an open
        // History reads its rows again.
        noteHistoryChange();
      }
    },
    [hearingId, noteHistoryChange]
  );
  const saveTemplate = useCallback(
    async (templateId: string, revision: string | null) => {
      const next = await holdJurisdictionSwitch(
        patchHearingRecord(hearingId, {
          template_id: templateId,
          ...(revision ? { template_revision: revision } : {}),
        })
      );
      setRecord((held) =>
        held
          ? {
              ...held,
              template: next.template,
              template_state: next.template_state,
            }
          : next
      );
    },
    [hearingId]
  );
  return { record, saveCaseReference, saveTemplate };
}

function LoadedProvider({
  hearingId,
  initialHearing,
  initialRecord,
  children,
}: {
  hearingId: string;
  initialHearing: Hearing;
  initialRecord: HearingRecord | null;
  children: React.ReactNode;
}) {
  const state = useHearingState(initialHearing);
  // DIAAT-461: the feedback form names the hearing the page is about; only ids are sent. This is
  // `HearingDetailView`'s call, moved here so every tab, not only the transcript, is covered. No
  // day is named when there are several.
  const { hearing } = state;
  const severalDays = hearing.days.length > 1;
  const onlyDay = hearing.days[0];
  useFeedbackAbout({
    hearingId: hearing.id,
    dayId: severalDays || !onlyDay ? null : onlyDay.id,
    label: [
      hearing.caseReference,
      severalDays
        ? `${hearing.days.length} days`
        : onlyDay
          ? formatHearingDate(onlyDay.hearingDate)
          : "",
    ]
      .filter(Boolean)
      .join(", "),
  });
  const [historyRevision, setHistoryRevision] = useState(0);
  const noteHistoryChange = useCallback(
    () => setHistoryRevision((revision) => revision + 1),
    []
  );
  const drawers = useDrawers();
  const exportDialog = useExportDialog();
  const showAnswers = useShowAnswersState();
  const { applyHearing, hearingRef } = state;
  const { record, saveCaseReference, saveTemplate } = useEntityRecord(
    hearingId,
    initialRecord,
    noteHistoryChange,
    useCallback(
      (caseReference: string) =>
        applyHearing({ ...hearingRef.current, caseReference }),
      [applyHearing, hearingRef]
    )
  );
  const value = useMemo<WorkspaceValue>(
    () => ({
      hearingId,
      hearing: state.hearing,
      state,
      record,
      caseReference: record?.case_reference ?? state.hearing.caseReference,
      ...(record ? { saveCaseReference, saveTemplate } : {}),
      historyRevision,
      noteHistoryChange,
      ...drawers,
      ...exportDialog,
      ...showAnswers,
    }),
    [
      hearingId,
      state,
      record,
      saveCaseReference,
      saveTemplate,
      historyRevision,
      noteHistoryChange,
      drawers,
      exportDialog,
      showAnswers,
    ]
  );
  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

/** A hearing entity that holds no recording, or the live draft: no days, so no drawers and no export. */
function RecordOnlyProvider({
  hearingId,
  initialRecord,
  children,
}: {
  hearingId: string;
  initialRecord: HearingRecord | null;
  children: React.ReactNode;
}) {
  const [historyRevision, setHistoryRevision] = useState(0);
  const noteHistoryChange = useCallback(
    () => setHistoryRevision((revision) => revision + 1),
    []
  );
  const { record, saveCaseReference, saveTemplate } = useEntityRecord(
    hearingId,
    initialRecord,
    noteHistoryChange
  );
  // D41: a case reference change is a `hearing.edit` row keyed on the hearing's id, so the History
  // drawer opens for a hearing entity with no days too (it shows "Who did what" only). Nothing
  // else of the drawers: no About (no recording), and none for the live draft (no hearing).
  const drawers = useDrawers();
  const showAnswers = useShowAnswersState();
  // DIAAT-461: the feedback form names the hearing the page is about (ids only), as a recording
  // hearing's does. Nothing for the live draft, which is no hearing.
  useFeedbackAbout(
    initialRecord
      ? {
          hearingId,
          dayId: null,
          label: [
            record?.case_reference,
            record?.hearing_date ? formatHearingDate(record.hearing_date) : "",
          ]
            .filter(Boolean)
            .join(", "),
        }
      : null
  );
  const value = useMemo<WorkspaceValue>(
    () => ({
      hearingId,
      hearing: null,
      state: null,
      record,
      caseReference: record?.case_reference ?? null,
      ...(record ? { saveCaseReference, saveTemplate } : {}),
      historyRevision,
      noteHistoryChange,
      drawer: initialRecord ? drawers.drawer : null,
      ...(initialRecord ? { openHistory: drawers.openHistory } : {}),
      closeDrawer: initialRecord ? drawers.closeDrawer : NO_CHANGE,
      drawerOpener: initialRecord ? drawers.drawerOpener : NO_OPENER,
      takeAfterClose: initialRecord ? drawers.takeAfterClose : NO_AFTER_CLOSE,
      exportOpen: false,
      setExportOpen: NO_CHANGE,
      exportOpener: NO_OPENER,
      ...showAnswers,
    }),
    [
      hearingId,
      initialRecord,
      record,
      saveCaseReference,
      saveTemplate,
      historyRevision,
      noteHistoryChange,
      drawers,
      showAnswers,
    ]
  );
  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

/**
 * Holds the workspace's hearing. Give it the hearing as first loaded (it then owns every later
 * change to it), or `null` for a workspace with no recording: the live draft, or a hearing entity
 * that has none yet. `initialRecord` is the hearing entity (workspace-26), when the workspace is
 * open on one.
 */
export function HearingWorkspaceProvider({
  hearingId,
  initialHearing,
  initialRecord = null,
  children,
}: {
  hearingId: string;
  initialHearing: Hearing | null;
  initialRecord?: HearingRecord | null;
  children: React.ReactNode;
}) {
  if (initialHearing) {
    return (
      <LoadedProvider
        hearingId={hearingId}
        initialHearing={initialHearing}
        initialRecord={initialRecord}
      >
        {children}
      </LoadedProvider>
    );
  }
  return (
    <RecordOnlyProvider hearingId={hearingId} initialRecord={initialRecord}>
      {children}
    </RecordOnlyProvider>
  );
}

/** The workspace around the caller; null on a page that is not in one. */
export function useWorkspace(): WorkspaceValue | null {
  return useContext(WorkspaceContext);
}

/**
 * For `HearingDetailView`: the workspace's state for the hearing, else a state of its own
 * (the old `/recording/jobs/<id>` page has no workspace and keeps working unchanged, SD-23).
 */
export function useSharedOrOwnHearingState(
  initialHearing: Hearing
): HearingState {
  const own = useHearingState(initialHearing);
  return useContext(WorkspaceContext)?.state ?? own;
}
