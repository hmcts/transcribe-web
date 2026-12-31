"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { TemplateForm } from "@/components/audio/dictation/template-form";
import {
  type DictationSection,
  fitTranscript,
  notPrintedSections,
  SECTION_COLORS,
  type SectionedTranscript,
  SINGLE_SECTION,
  type SpeechSessionReport,
  sectionEntries,
  type TranscriptSection,
  transcriptSize,
  wordsIn,
} from "@/components/audio/dictation/types";
import submitHearingToast from "@/components/notifications/submitting-hearing";
import {
  AnswerNotStoredError,
  type DecisionAnswers,
  type DecisionInputsState,
  type WorkSaved,
} from "@/components/workspace/dictation/dictation-context";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { useLiveDraftAutosave } from "@/hooks/use-live-draft-autosave";
import { useMediaQuery } from "@/hooks/use-media-query";
import { getAuthToken } from "@/lib/auth-utils";
import {
  describeAutosaveAlert,
  describeDraftExpiryAlert,
  describeDraftRestoreAlert,
  describeSaveStatus,
  formatHoursRemaining,
} from "@/lib/autosave-alerts";
import { millisecondsUntilDraftExpiry } from "@/lib/autosave-state";
import { buildDecisionInputs } from "@/lib/decision/inputs";
import {
  copyToClipboard,
  dictationHtml,
  dictationText,
} from "@/lib/dictation-copy";
import {
  dictationSessionTelemetry,
  trackDictationPage,
} from "@/lib/dictation-session";
import {
  SUBMISSION_CONTENT_TYPE,
  SUBMISSION_PATH,
} from "@/lib/dictation-submission";
import {
  liveTranscriptionSubmissionResponseSchema,
  normalizeOptionalEditorText,
  submissionErrorResponseSchema,
} from "@/lib/editor-contracts";
import { judgeDisplayName, YOUR_DETAILS_HREF } from "@/lib/judge-name";
import { jurisdictionHeaders } from "@/lib/jurisdiction-session";
import {
  isLeavingForJurisdictionSwitch,
  JurisdictionSwitchError,
  onBeforeJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { LiveDraftError, liveDraftFailureKind } from "@/lib/live-draft-errors";
import { liveDraftTelemetry } from "@/lib/live-draft-telemetry";
import { DECISIONS_HREF } from "@/lib/navigation";
import { type RecordAlert, selectMostSevereAlert } from "@/lib/record-alerts";
import {
  type DraftTemplate,
  draftFormData,
  fitToTemplate,
  fromDraftFormData,
  hasRestorableWork,
  hasTranscript,
  hasWork,
  inOneSection,
  type RecordDraftWork,
} from "@/lib/record-draft";
import { ROUTES } from "@/lib/routes";
import {
  SPEECH_FAILED_EARLIER_ALERT,
  SPEECH_NO_CONTENT_EARLIER_ALERT,
} from "@/lib/speech-alerts";
import {
  type AvailableTemplate,
  fetchAvailableTemplates,
  fetchTemplateRevision,
  hasAnswers,
  missingValues,
  ownValue,
  TemplateRefusedError,
  type TemplateValue,
  type TemplateValues,
  valuesToSend,
  withPrefills,
} from "@/lib/templates-api";
import { nextStep } from "@/lib/step";
import { toast } from "@/lib/toast";
import {
  answersFollowingReference,
  referenceToStore,
} from "@/lib/workspace/case-reference";
import { NO_TEMPLATE_ID } from "@/lib/workspace/details";
import {
  type DraftStore,
  hearingWorkspaceStore,
  liveDraftStore,
} from "@/lib/workspace/draft-store";
import {
  planTemplateChange,
  type TemplateChangePlan,
} from "@/lib/workspace/template-change";

const TEMPLATES_FAILED_TOAST = "templates-failed";
const RESTORED_TEMPLATE_GONE_TOAST = "restored-template-gone";
const STARTED_TEMPLATE_TOAST = "started-template";
/** How soon after the judge stops typing their hearing details or notes the
 * draft is saved (DIAAT-414); while recording, the 3-second interval saves. */
const EDIT_SAVE_DELAY_MS = 1_000;
/** How long after the judge stops typing the case number answer it is stored on the hearing (D41). */
const CASE_REFERENCE_SAVE_DELAY_MS = 2_000;
const LEAVE_BEFORE_RESTORE =
  "Leave this page? What you have entered is not saved until you restore or discard the unsaved work found from earlier.";
/** A hearing's own notes (workspace-26): no earlier draft, and nothing said of how long they are kept (D38). */
const LEAVE_BEFORE_HEARING_NOTES =
  "Leave this page? What you have entered is not saved until this hearing's saved notes have loaded and been restored or discarded.";
const LEAVE_HEARING_NOTES_NOT_LOADED =
  "Leave this page? This hearing's notes could not be loaded, so what you have entered is not being saved.";
/** Whether the page may save its work over the draft on the server (DIAAT-414):
 * not while the lookup for an earlier draft is unanswered, nor while that draft
 * is offered for restore. */
type DraftLookup = "pending" | "offered" | "settled";

/**
 * An earlier draft found on the server and offered for restore (workspace-27). In the workspace
 * it is drawn as the "Unsaved dictation" banner (D24: it stays until answered and its words are on
 * the page); `/record` keeps its toast.
 */
export interface RestoreOffer {
  /** What was found, in the words the live toast used. */
  found: "Unsaved transcript" | "Unsaved work";
  /** When it was saved, as the live toast said it ("today at 14:05"). */
  when: string;
  /** Words dictated in it (the notes and answers are not counted). */
  words: number;
  /** "19 hours" left before the server deletes it; null when that point has passed. */
  deletedIn: string | null;
  /**
   * `"hearing"` when what was found is the hearing's own saved notes (workspace-26), not an
   * earlier draft: the banner and its Discard confirm say so. Absent for the live draft.
   */
  store?: "hearing";
}

import { useJurisdiction } from "@/providers/jurisdiction";
import { useTranscripts } from "@/providers/transcripts";
import { useUserSettings } from "@/providers/user-settings";

function wordsInTranscript(transcript: SectionedTranscript | null): number {
  return Object.values(transcript ?? {}).reduce(
    (total, entries) => total + wordsIn(entries ?? []),
    0
  );
}

function formatDraftDate(isoString: string): string {
  const savedDate = new Date(isoString);
  const now = new Date();
  const time = savedDate.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (savedDate.toDateString() === now.toDateString())
    return `today at ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (savedDate.toDateString() === yesterday.toDateString())
    return `yesterday at ${time}`;
  const date = savedDate.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return `${date} at ${time}`;
}

/**
 * A message about the draft's template that stays on the Details tab (D24: a restored-draft
 * message never auto-dismisses, and its words are on the page, not only in a toast).
 */
export interface TemplateNotice {
  id: "gone" | "started" | "failed";
  kind: "info" | "error";
  text: string;
  /** "Try again", for the template that could not be loaded. */
  retry?: () => void;
}

export interface UseDictationOptions {
  /**
   * "legacy" (`/record`): the form is a toast away from its answers and keeps every behaviour it
   * has. "workspace" (the hearing workspace's Details tab, DIAAT-559): a failed Submit shows the
   * error summary on Details, restored-draft messages are notices on the page, and a judge may
   * choose no template (SD-23: the legacy page is unchanged).
   */
  variant?: "legacy" | "workspace";
  /**
   * The hearing workspace's rule (DIAAT-547, workspace-13): dictation left under another
   * template's box when the template changes stays where it is, is listed as "Not printed" and
   * is not in what is submitted or counted. Never deleted. Off, as the dictation page has always
   * done: it joins the first section and is printed.
   */
  keepOtherTemplateSections?: boolean;
  /**
   * The hearing entity the workspace is open on (DIAAT-554, D30, workspace-26), or none for the live
   * dictation draft. With one, the judge's work is kept in the hearing's own store (no 24-hour
   * expiry, so no restore offer and no expiry warning: it is simply the hearing's), the hearing's
   * pinned template starts the form, the case reference is the one stored field (D41), and a
   * submission is made into the hearing.
   */
  hearing?: HearingEntityLink | null;
}

/** What the dictation needs of the hearing entity it is open on (see `UseDictationOptions.hearing`). */
export interface HearingEntityLink {
  id: string;
  /** The template the hearing is pinned to, or none. */
  template: { id: string; revision: string | null } | null;
  /** The one stored case reference (D41), or null when it has none. */
  caseReference: string | null;
  /** Store a new case reference; rejects with the API's words when it is refused. */
  saveCaseReference: (caseReference: string) => Promise<void>;
  /** Pin the hearing to the template the judge chose; rejects when the API refuses. */
  saveTemplate: (templateId: string, revision: string | null) => Promise<void>;
}

type RecordView = "form" | "tiptap" | "transcript";
type LayoutMode = "mobile" | "wide";

const EMPTY_SECTIONED_TRANSCRIPT: SectionedTranscript = {
  background: [],
  evidence: [],
  facts: [],
};

/** Blank notes (DIAAT-333). */
const DEFAULT_NOTES = "<p></p>";

const RECORD_NOTES_EDITOR_ID = "record-notes-editor";

/** Said once: what was saved in the other window is kept, and is not on this page yet. */
export const CHANGED_ELSEWHERE =
  "This hearing was also changed in another window. Your changes are saved. Reload this page to see the others.";

/**
 * Everything the dictation page keeps and does (DIAAT-296, 297, 301, 332, 333, 339, 340, 344,
 * 414, 416, 441), moved out of `app/record/page.tsx` unchanged: templates, the restored draft,
 * sections, autosave, alerts, submitting, copying and clearing, and the leave guards. The
 * legacy `/record` layout and the hearing workspace's tabs both draw from what it returns, so
 * there is one session whichever draws it (SD-22).
 */
export function useDictation(options: UseDictationOptions = {}) {
  const {
    variant = "legacy",
    keepOtherTemplateSections = false,
    hearing = null,
  } = options;
  const isWorkspace = variant === "workspace";
  // Where the work is kept: the hearing's own store, or the user's one live draft.
  const hearingId = hearing?.id ?? null;
  const store = useMemo<DraftStore>(
    () =>
      hearingId
        ? hearingWorkspaceStore(hearingId, () =>
            toast.warning(CHANGED_ELSEWHERE, {
              id: "hearing-changed-elsewhere",
            })
          )
        : liveDraftStore,
    [hearingId]
  );
  const storeRef = useRef(store);
  storeRef.current = store;
  const hearingRef = useRef(hearing);
  hearingRef.current = hearing;
  const storedCaseReference = hearing?.caseReference ?? null;
  const { wording } = useJurisdiction();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setIsRecording } = useTranscripts();
  // From the URL: only the known modes (anything else is the default, mic).
  const requestedMode = searchParams?.get("mode");
  const mode =
    requestedMode === "screen" || requestedMode === "upload"
      ? requestedMode
      : "mic";
  const [isRecordingActive, setIsRecordingActive] = useState(false);
  const [activeSection, setActiveSection] =
    useState<TranscriptSection>("background");
  const [activeView, setActiveView] = useState<RecordView>("transcript");
  // DIAAT-344: the jurisdiction's uploaded templates; the judge chooses one and
  // fills its own Hearing Details form.
  const [templates, setTemplates] = useState<AvailableTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [templateValues, setTemplateValues] = useState<TemplateValues>({});
  // DIAAT-340: fields that start with the judge's name, as the IAC's form does.
  const { user } = useUserSettings();
  // The name the judge saved (Your details), else the one from their email.
  const judgeName = judgeDisplayName(user);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  // DIAAT-414: a restored template's answers, as saved, until the templates have
  // loaded and they are fitted to it; or, if it is no longer offered, until the
  // judge answers another. Meanwhile the draft keeps them as they were.
  const [restoredTemplate, setRestoredTemplate] =
    useState<DraftTemplate | null>(null);
  // DIAAT-339: a restored draft's template as it was started with, once it has
  // changed or been switched off: offered in its place (or as well) for this draft
  // alone, until the judge chooses another.
  const [startedTemplate, setStartedTemplate] =
    useState<AvailableTemplate | null>(null);
  // While that version loads, or after it could not be loaded: the form waits for
  // it, so nothing is answered or submitted with another version meanwhile.
  const [startedPending, setStartedPending] = useState<
    "loading" | "failed" | null
  >(null);
  const [templateErrors, setTemplateErrors] = useState<Record<string, string>>(
    {}
  );
  // SD-15: answers for questions the template in use does not ask (kept when the judge changed
  // template, so none is deleted), by box tag. Saved in the draft beside the template, never in
  // what is submitted. Named apart from DIAAT-414's `keptAnswers` below (answers for a template
  // no longer offered), which is a different thing.
  const [otherTemplateAnswers, setOtherTemplateAnswers] =
    useState<TemplateValues>({});
  // Workspace only. "None. Dictate and copy the text out" (BD-workspace-16-2): the draft keeps
  // the template and its answers, so choosing the template again brings them back; only what is
  // shown and what Submit does change.
  const [noTemplate, setNoTemplate] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<TemplateNotice | null>(
    null
  );
  // Counts the Submits that stopped on missing answers: the Details tab focuses its summary.
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const choosableTemplates = useMemo(() => {
    if (!startedTemplate) return templates;
    return templates.some((t) => t.id === startedTemplate.id)
      ? templates.map((t) =>
          t.id === startedTemplate.id ? startedTemplate : t
        )
      : [startedTemplate, ...templates];
  }, [templates, startedTemplate]);
  const answeringTemplate =
    choosableTemplates.find((t) => t.id === templateId) ??
    choosableTemplates[0] ??
    null;
  const chosenTemplate = noTemplate ? null : answeringTemplate;
  // A form to fill and a hearing to submit, rather than text to copy out.
  // DIAAT-339: also while a restored draft's template loads, which may be one no
  // longer offered: its status shows where Hearing details goes.
  const hasHearingForm = chosenTemplate !== null || startedPending !== null;
  // DIAAT-416: the sections the judge dictates into: an uploaded template's
  // dictated boxes when it has several, each by its box (so it keeps its
  // dictation if the admin reorders them); else one, as before. What is dictated
  // before the templates load joins the first (fitTranscript).
  const templateSections = hasHearingForm
    ? chosenTemplate?.sections
    : undefined;
  const [restoredTranscript, setRestoredTranscript] = useState<
    SectionedTranscript | undefined
  >();
  const dictationSections = useMemo<DictationSection[]>(() => {
    // DIAAT-339: while the draft's template version loads (or could not be
    // loaded), the sections its dictation was kept in, so nothing is moved out of
    // them meanwhile. Named by their boxes until the template has loaded.
    const kept = startedPending
      ? Object.keys(restoredTranscript ?? {}).filter((key) =>
          key.startsWith("box:")
        )
      : [];
    if (kept.length > 0) {
      return kept.map((key, index) => ({
        key,
        label: key.slice("box:".length),
        color: SECTION_COLORS[index % SECTION_COLORS.length],
      }));
    }
    if (!templateSections || templateSections.length < 2) return SINGLE_SECTION;
    return templateSections.map((section, index) => ({
      key: `box:${section.tag}`,
      label: section.label,
      color: SECTION_COLORS[index % SECTION_COLORS.length],
    }));
  }, [templateSections, startedPending, restoredTranscript]);
  const hasSectionChoice = dictationSections.length > 1;
  const [sectionedTranscript, setSectionedTranscript] =
    useState<SectionedTranscript>(EMPTY_SECTIONED_TRANSCRIPT);
  // What was dictated in the page's sections, for copying out and submitting:
  // anything kept under another section (a draft from before the template
  // changed, say) joins the first rather than being left out.
  // Dictation under another template's box, once the template in use is known (workspace only).
  const templateTags = useMemo(
    () => new Set((chosenTemplate?.sections ?? []).map((s) => s.tag)),
    [chosenTemplate]
  );
  const notPrinted = useMemo<DictationSection[]>(
    () =>
      keepOtherTemplateSections && chosenTemplate !== null && !startedPending
        ? notPrintedSections(
            sectionedTranscript,
            dictationSections,
            templateTags
          )
        : [],
    [
      keepOtherTemplateSections,
      chosenTemplate,
      startedPending,
      sectionedTranscript,
      dictationSections,
      templateTags,
    ]
  );
  const fittedTranscript = useMemo(
    () =>
      fitTranscript(
        sectionedTranscript,
        dictationSections,
        notPrinted.length > 0
          ? new Set(notPrinted.map((s) => s.key))
          : undefined
      ),
    [sectionedTranscript, dictationSections, notPrinted]
  );
  /** Words in each section the judge sees, printed or not, by section key. */
  const sectionWordCounts = useMemo(() => {
    const counts: Record<TranscriptSection, number> = {};
    for (const { key } of dictationSections) {
      counts[key] = wordsIn(sectionEntries(fittedTranscript, key));
    }
    for (const { key } of notPrinted) {
      counts[key] = wordsIn(sectionEntries(sectionedTranscript, key));
    }
    return counts;
  }, [dictationSections, notPrinted, fittedTranscript, sectionedTranscript]);
  // The section dictated into is one of the page's: its first when they change.
  useEffect(() => {
    if (!dictationSections.some((section) => section.key === activeSection)) {
      setActiveSection(dictationSections[0].key);
    }
  }, [dictationSections, activeSection]);
  const [speechDemoKey, setSpeechDemoKey] = useState(0);
  const [notesEditorKey, setNotesEditorKey] = useState(0);
  // Reported up from the dictation component, which owns the Speech SDK
  // session. Without this the footer indicator could only reflect what the user
  // asked for, not what was actually happening (DIAAT-297).
  const [speechReport, setSpeechReport] = useState<SpeechSessionReport | null>(
    null
  );
  const [sessionHadFailure, setSessionHadFailure] = useState(false);
  const [sessionHadNoContent, setSessionHadNoContent] = useState(false);
  const [postSessionNoticeDismissed, setPostSessionNoticeDismissed] =
    useState(false);
  // DIAAT-296: a restore lookup that failed is not the same fact as "you have
  // no draft", and the two must never look alike on screen again.
  const [restoreFailureAlert, setRestoreFailureAlert] =
    useState<RecordAlert | null>(null);
  const [draftExpiryAlert, setDraftExpiryAlert] = useState<RecordAlert | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editorContent, setEditorContent] = useState(DEFAULT_NOTES);
  const restoreToastIdRef = useRef<string | number | undefined>(undefined);
  // The workspace's offer (workspace-27): state for the banner, the ref for what its buttons do.
  const [restoreOffer, setRestoreOffer] = useState<RestoreOffer | null>(null);
  const offerActionsRef = useRef<{
    restore: () => void;
    discard: () => Promise<void>;
  } | null>(null);
  // State for what the page shows and does, the ref for the save and switch
  // handlers; set together.
  const [draftLookup, setDraftLookupState] = useState<DraftLookup>("pending");
  const draftLookupRef = useRef<DraftLookup>("pending");
  const setDraftLookup = useCallback((next: DraftLookup) => {
    draftLookupRef.current = next;
    setDraftLookupState(next);
  }, []);
  const draftSettled = draftLookup === "settled";
  const hadDraftContentRef = useRef(false);
  // DIAAT-414: everything of the judge's the draft keeps. The template answers
  // are the restored ones while those are not yet fitted to their template.
  // The draft keeps the template and its answers while "none" is chosen.
  const chosenTemplateId = answeringTemplate?.id ?? null;
  const chosenTemplateRevision = answeringTemplate?.revision;
  const work = useMemo<RecordDraftWork>(() => {
    const template: DraftTemplate | null =
      restoredTemplate ??
      (chosenTemplateId === null
        ? null
        : {
            id: chosenTemplateId,
            values: templateValues,
            revision: chosenTemplateRevision,
          });
    return {
      transcript: sectionedTranscript,
      notes: editorContent,
      defaultNotes: DEFAULT_NOTES,
      templateId: template?.id ?? null,
      templateValues: template?.values ?? {},
      templateRevision: template?.revision,
      keptAnswers: otherTemplateAnswers,
    };
  }, [
    sectionedTranscript,
    editorContent,
    restoredTemplate,
    chosenTemplateId,
    chosenTemplateRevision,
    templateValues,
    otherTemplateAnswers,
  ]);
  const pageHasWork = hasWork(work);
  // DIAAT-441: the work as submitted, once the API saved it. Leaving loses nothing
  // while the page still holds just that, not edits made during the submission.
  const submittedWorkRef = useRef<string | null>(null);
  const workRef = useRef(work);
  const prevIsRecordingRef = useRef(false);
  const isDirtyRef = useRef(false);
  // True for 2s after recording stops — lets us catch transcript content
  // that arrives late from the Azure SDK's async finalisation.
  const lateFinalisationWindowRef = useRef(false);
  const isSmUp = useMediaQuery("(min-width: 640px)");

  /**
   * The current draft, or null when there is nothing worth saving.
   *
   * DIAAT-414: the draft holds all of the judge's work: the transcript, the
   * notes and a template's answers, so none is lost when they leave the page or
   * switch jurisdiction. An earlier draft is not written over until the lookup
   * for it has answered and, if one was found, the judge restores or discards it
   * (or starts recording, which leaves it behind, as before).
   */
  const getAutosavePayload = useCallback(() => {
    const current = workRef.current;
    if (draftLookupRef.current !== "settled" || !hasWork(current)) return null;
    return { transcript: current.transcript, formData: draftFormData(current) };
  }, []);

  const {
    saveNow: saveDraftNow,
    state: autosaveState,
    runExclusive: runWithoutDraftSaves,
    stop: stopDraftSaves,
    flush: flushDraft,
    savedStep,
    saves,
  } = useLiveDraftAutosave({ getPayload: getAutosavePayload, store });

  // DIAAT-332: before the tab switches jurisdiction, this jurisdiction's draft is
  // saved (nothing once submitted); a failed save, or a submission in progress,
  // stops the switch.
  const isSubmittingRef = useRef(false);
  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);
  // DIAAT-414: the draft holds all of the judge's work, so the switch saves it
  // and goes ahead. Only work typed before an earlier draft is answered for is
  // not saved (it would write over that draft): the switch waits for the lookup,
  // and for the judge to restore or discard a draft it found.
  useEffect(
    () =>
      onBeforeJurisdictionSwitch(async () => {
        const checkNothingIsLost = () => {
          if (isSubmittingRef.current)
            throw new JurisdictionSwitchError("busy");
          const lookup = draftLookupRef.current;
          if (lookup !== "settled" && hasWork(workRef.current)) {
            throw new JurisdictionSwitchError(
              lookup === "offered" ? "restore_pending" : "busy"
            );
          }
        };
        // The page stays editable while the draft is saved: anything typed during
        // the save is checked, and saved, again. The reload follows this handler
        // with nothing awaited between, so nothing can be typed after the last check.
        for (let saves = 0; saves < 3; saves += 1) {
          checkNothingIsLost();
          const saving = JSON.stringify(getAutosavePayload());
          await flushDraft();
          checkNothingIsLost();
          if (JSON.stringify(getAutosavePayload()) === saving) return;
        }
        throw new JurisdictionSwitchError("busy"); // still changing: try again
      }),
    [flushDraft, getAutosavePayload]
  );

  /**
   * Delete the server draft with no autosave write before or alongside it, so
   * a write can neither bring deleted content back nor be deleted itself.
   * Clears the expiry warning, which described that draft.
   */
  // When the saved work was last deleted: what is stored changed, as on a save (DIAAT-539 AC 1.1.7).
  const [deletedAt, setDeletedAt] = useState<number | null>(null);
  const [deletions, setDeletions] = useState(0);
  const deletedStep = useRef(0);
  const deleteDraft = useCallback(async () => {
    await runWithoutDraftSaves(() => store.delete());
    deletedStep.current = nextStep();
    setDeletedAt(Date.now());
    setDeletions((count) => count + 1);
    setDraftExpiryAlert(null);
  }, [runWithoutDraftSaves, store]);

  // A confirmed save renews the draft's 24 hours (and replaces any older draft),
  // so an expiry warning from the initial lookup no longer applies.
  useEffect(() => {
    if (autosaveState.lastSavedAt !== null) setDraftExpiryAlert(null);
  }, [autosaveState.lastSavedAt]);

  const layoutMode = useMemo<LayoutMode>(() => {
    if (isSmUp) return "wide";
    return "mobile";
  }, [isSmUp]);
  const previousLayoutModeRef = useRef<LayoutMode>(layoutMode);

  const recordingModeDescription = useMemo(
    () =>
      mode === "screen"
        ? "Capturing your virtual meeting from this device"
        : "Listening through your microphone for live notes",
    [mode]
  );

  useEffect(() => {
    if (previousLayoutModeRef.current === layoutMode) return;

    if (layoutMode === "mobile" && hasHearingForm) {
      setActiveView("form");
    } else {
      setActiveView("transcript");
    }

    previousLayoutModeRef.current = layoutMode;
  }, [layoutMode, hasHearingForm]);

  // An answer still on its way is for a page left behind or an earlier attempt.
  const templatesRequest = useRef(0);
  const loadTemplates = useCallback(async () => {
    const request = ++templatesRequest.current;
    try {
      const list = await fetchAvailableTemplates();
      if (request !== templatesRequest.current) return;
      toast.dismiss(TEMPLATES_FAILED_TOAST);
      setTemplates(list);
      setTemplateId((id) =>
        list.some((t) => t.id === id) ? id : (list[0]?.id ?? "")
      );
      setTemplatesLoaded(true);
    } catch (error) {
      if (request !== templatesRequest.current) return;
      // An API from before DIAAT-344 has no templates: the page works as before,
      // dictate and copy the text out.
      if (error instanceof TemplateRefusedError && error.status === 404) {
        setTemplatesLoaded(true);
        return;
      }
      // Anything else is not "no templates": say so, with a way to try again. The
      // page still lets the judge dictate and copy the text out meanwhile.
      console.error("Failed to load templates", error);
      toast.error(
        "This jurisdiction's templates could not be loaded, so Hearing details is not shown.",
        {
          id: TEMPLATES_FAILED_TOAST,
          duration: Number.POSITIVE_INFINITY,
          action: { label: "Try again", onClick: () => void loadTemplates() },
        }
      );
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
    return () => {
      // A switch of jurisdiction reloads the page (providers/jurisdiction.tsx).
      templatesRequest.current += 1;
    };
  }, [loadTemplates]);

  // Keep the Easy Auth session alive during idle/paused recording — the token is only
  // refreshed on API calls, so a long pause would otherwise expire the 1-hour Azure AD token.
  useEffect(() => {
    void getAuthToken(); // check on mount in case the token is already near expiry
    const interval = setInterval(
      () => {
        void getAuthToken();
      },
      30 * 60 * 1000
    );
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    setIsRecording(isRecordingActive);
    return () => setIsRecording(false);
  }, [isRecordingActive, setIsRecording]);

  // When the user starts a new recording, the restore offer is no longer relevant:
  // the recording is saved over the earlier draft, as before DIAAT-414.
  useEffect(() => {
    if (!isRecordingActive) return;
    if (restoreToastIdRef.current !== undefined) {
      toast.dismiss(restoreToastIdRef.current);
      restoreToastIdRef.current = undefined;
    }
    offerActionsRef.current = null;
    setRestoreOffer(null);
    setDraftLookup("settled");
  }, [isRecordingActive, setDraftLookup]);

  // A hearing's saved work is read before anything is recorded into it: a recording that began
  // first would be saved over it, and the work read afterwards would replace the recording. The
  // dock's Record asks for this (`setIsRecordingActive`), so it is refused with the reason.
  const requestRecording = useCallback(
    (active: SetStateAction<boolean>) => {
      if (
        store.kind === "hearing" &&
        active !== false &&
        draftLookupRef.current !== "settled"
      ) {
        toast.info(
          restoreFailureAlert
            ? "This hearing's notes could not be loaded, so nothing you type will be saved. Reload the page."
            : "This hearing's saved notes are still loading. Wait a moment, then press Record."
        );
        return;
      }
      setIsRecordingActive(active);
    },
    [store, restoreFailureAlert]
  );

  // OBS-4: one dictation-session journey per visit; ends when the page is left.
  useEffect(() => trackDictationPage(), []);

  // Offer to restore a draft left by an interrupted session (e.g. forced logout mid-recording).
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        console.debug(
          store.kind === "hearing"
            ? "[hearing-workspace] GET workspace"
            : "[live-draft] GET /api/live-draft"
        );
        const draft = await store.get();
        console.debug(
          "[live-draft] GET result:",
          draft ? `found (saved_at: ${draft.saved_at})` : "not found"
        );
        if (cancelled) return;
        // A hearing starts on the template it is pinned to (D30, DIAAT-539 AC 1.3.2): through the
        // same path as a restored draft's, so a version that has changed since, or one no longer
        // offered, is said in the live words. Not over answers the hearing's store already has.
        const startOnPin = () => {
          const pin = hearingRef.current?.template;
          if (pin) {
            setRestoredTemplate({
              id: pin.id,
              values: {},
              ...(pin.revision ? { revision: pin.revision } : {}),
            });
          }
        };
        // None, or a recording started meanwhile and is saved over it. A draft
        // the page can restore nothing of (the retired IAC hearing form's
        // details alone) is not offered: it is saved over, or expires.
        if (
          !draft ||
          draftLookupRef.current === "settled" ||
          !hasRestorableWork(draft.transcript, draft.form_data)
        ) {
          if (
            store.kind === "hearing" &&
            draftLookupRef.current !== "settled"
          ) {
            startOnPin();
          }
          setDraftLookup("settled");
          return;
        }
        // The backend hard-deletes a draft 24h after its last save, on read.
        // A judge who cannot get back in within a day loses the work
        // permanently, so say so while it can still be acted on (DIAAT-296).
        // (A hearing's own store has no expiry: nothing to warn of.)
        // TODO(DPO): D38. How long a hearing's saved notes are kept is not decided, so nothing is
        // said of it here or anywhere in the workspace; the retention sentence goes here once the
        // information governance lead, the DPO and the judicial lead have agreed it.
        if (store.kind === "live") {
          setDraftExpiryAlert(
            describeDraftExpiryAlert({
              savedAt: draft.saved_at,
              now: Date.now(),
            })
          );
        }
        const found = hasTranscript(draft.transcript)
          ? "Unsaved transcript"
          : "Unsaved work";
        /** The offer is answered: closed, and the page's own work saved from now. */
        const closeOffer = () => {
          if (restoreToastIdRef.current !== undefined)
            toast.dismiss(restoreToastIdRef.current);
          restoreToastIdRef.current = undefined;
          offerActionsRef.current = null;
          setRestoreOffer(null);
          setDraftLookup("settled");
        };
        const restore = () => {
          closeOffer();
          const restored = fromDraftFormData(draft.form_data);
          // Without a template, one section: a retired IAC draft's three are
          // joined in their order (fitting would put the other two first).
          const transcript = restored.template
            ? draft.transcript
            : inOneSection(draft.transcript ?? {});
          setSectionedTranscript(transcript);
          setRestoredTranscript(transcript);
          setSpeechDemoKey((k) => k + 1);
          if (restored.notes !== null) {
            setEditorContent(restored.notes);
            setNotesEditorKey((k) => k + 1);
          }
          // Fitted to its template once the templates have loaded (below).
          if (restored.template) setRestoredTemplate(restored.template);
          else if (store.kind === "hearing") startOnPin();
          // Answers kept from other templates come back with it (SD-15).
          if (restored.keptAnswers) {
            setOtherTemplateAnswers(restored.keptAnswers);
          }
          // Only now has a draft been restored (not when one was found).
          if (store.kind === "live") liveDraftTelemetry.restoreSucceeded();
        };
        // The hearing's own work is not an earlier draft: it is the page's, with nothing to offer,
        // unless the judge has already typed something here, which it must not replace unasked.
        if (store.kind === "hearing" && !hasWork(workRef.current)) {
          restore();
          return;
        }
        setDraftLookup("offered");
        if (isWorkspace) {
          // The banner (workspace-27). Discard is answered in a named confirm, and the offer
          // stays, and nothing is saved over the draft, until the server has deleted it: a
          // failed delete is told to the judge (the confirm stays open), not claimed as done.
          const remainingMs = millisecondsUntilDraftExpiry(
            draft.saved_at,
            Date.now()
          );
          offerActionsRef.current = {
            restore,
            discard: async () => {
              await deleteDraft();
              closeOffer();
            },
          };
          setRestoreOffer({
            found,
            when: formatDraftDate(draft.saved_at),
            words: wordsInTranscript(draft.transcript),
            // A hearing's own store has no 24 hours: nothing to say of a time (D38).
            deletedIn:
              store.kind === "live" && remainingMs > 0
                ? formatHoursRemaining(remainingMs)
                : null,
            ...(store.kind === "hearing" ? { store: "hearing" as const } : {}),
          });
          return;
        }
        restoreToastIdRef.current = toast(
          `${found} found from ${formatDraftDate(draft.saved_at)}`,
          {
            action: { label: "Restore", onClick: restore },
            cancel: {
              label: "Discard",
              onClick: () => {
                // What was typed while the draft was offered is saved once it
                // is deleted: saves wait for the delete.
                closeOffer();
                void deleteDraft().catch(console.warn);
              },
            },
            // Swiped away: no longer offered, so the page's own work is saved.
            onDismiss: closeOffer,
            duration: Infinity,
          }
        );
      } catch (error) {
        // DIAAT-296: this used to be a bare `catch {}` commented "API
        // unavailable — skip restore silently", which made a failed lookup
        // indistinguishable from "you have no draft". A judge coming back for
        // their transcript would have been told, in effect, that it never
        // existed. Say what actually happened instead.
        if (cancelled) return;
        const kind = liveDraftFailureKind(error);
        liveDraftTelemetry.restoreFailed({
          kind,
          status: error instanceof LiveDraftError ? error.status : undefined,
        });
        setRestoreFailureAlert(
          describeDraftRestoreAlert({ kind, store: store.kind })
        );
        // A hearing's saved work is durable and may be there: nothing is saved over it until it
        // has been read, so the lookup stays unanswered (the alert says to reload). The live
        // draft is as it was: whether there is an earlier draft is not known, and the judge's work
        // is saved rather than held back with nothing to answer.
        if (store.kind === "live") setDraftLookup("settled");
      }
    })();

    return () => {
      cancelled = true;
      // Dismiss on unmount so React Strict Mode's mount→unmount→remount cycle
      // doesn't show the same toast twice.
      if (restoreToastIdRef.current !== undefined) {
        toast.dismiss(restoreToastIdRef.current);
        restoreToastIdRef.current = undefined;
      }
    };
  }, [deleteDraft, setDraftLookup, isWorkspace, store]);

  // DIAAT-414: restored answers are fitted to their template, once the templates
  // have loaded: only answers its form can show and the API takes. DIAAT-339: the
  // template as the draft started with it, even if it has changed or been switched
  // off since; else (a draft from before then, or a version the API no longer
  // gives) as it is now.
  useEffect(() => {
    if (!restoredTemplate || !templatesLoaded) return;
    const restored = restoredTemplate;
    const listed = templates.find((t) => t.id === restored.id);
    const answerWith = (template: AvailableTemplate) => {
      setTemplateId(template.id);
      setTemplateValues(fitToTemplate(template, restored.values));
      setRestoredTemplate(null);
    };
    const asItIsNow = () => {
      if (!listed && !hasAnswers(restored.values)) {
        // Only its dictation was kept: that is in the first section now.
        setRestoredTemplate(null);
        return;
      }
      if (!listed) {
        const text =
          "The template your saved answers were for is no longer offered. They stay saved until you answer another template.";
        if (isWorkspace) {
          setTemplateNotice({ id: "gone", kind: "info", text });
        } else {
          toast.info(text, { id: RESTORED_TEMPLATE_GONE_TOAST });
        }
        return;
      }
      answerWith(listed);
    };
    // The listed one is the version it started with; or an API with no versions.
    if (
      !restored.revision ||
      (listed && (!listed.revision || listed.revision === restored.revision))
    ) {
      asItIsNow();
      return;
    }
    const revision = restored.revision;
    let cancelled = false;
    setStartedPending("loading");
    fetchTemplateRevision(restored.id, revision).then(
      (fetched) => {
        if (cancelled) return;
        const started = { ...fetched, revision: fetched.revision ?? revision };
        setStartedPending(null);
        setStartedTemplate(started);
        answerWith(started);
        const text = listed
          ? `${started.name} has changed since you started this draft. It keeps the version you started with.`
          : `${started.name} is no longer offered for new documents. You can still finish this draft with it.`;
        if (isWorkspace) {
          setTemplateNotice({ id: "started", kind: "info", text });
        } else {
          toast.info(text, { id: STARTED_TEMPLATE_TOAST });
        }
      },
      (error) => {
        if (cancelled) return;
        if (error instanceof TemplateRefusedError && error.status === 404) {
          setStartedPending(null);
          // Not a version the judge may use (or an API with none): as it is now.
          asItIsNow();
          return;
        }
        // Not known: the draft keeps its version and answers until it loads.
        setStartedPending("failed");
        console.error(
          "The draft's template version could not be loaded",
          error
        );
        const text =
          "The template this draft was started with could not be loaded, so Hearing details is not shown.";
        const retry = () => setRestoredTemplate({ ...restored });
        if (isWorkspace) {
          setTemplateNotice({ id: "failed", kind: "error", text, retry });
        } else {
          toast.error(text, {
            id: STARTED_TEMPLATE_TOAST,
            duration: Number.POSITIVE_INFINITY,
            action: { label: "Try again", onClick: retry },
          });
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [restoredTemplate, templatesLoaded, templates, isWorkspace]);

  // "Saved answers for a template no longer offered" is only true until they are answered for
  // another (or cleared): then its notice goes.
  useEffect(() => {
    if (restoredTemplate === null) {
      setTemplateNotice((notice) => (notice?.id === "gone" ? null : notice));
    }
  }, [restoredTemplate]);

  // A hearing made by an upload has no template of its own: the form starts on the first on offer,
  // which the judge never "chooses" (with one template there is no chooser). The Decision tab reads
  // the hearing's template, so once there are answers or dictation for the one on show, the hearing
  // is given it; so is one whose answers were saved before this. Never for "None", nor before what
  // is saved has been read. Asked once: a refusal is said, and the Decision tab offers it again.
  const pinAskedRef = useRef<string | null>(null);
  const hasWorkForTemplate =
    hasAnswers(templateValues) || transcriptSize(sectionedTranscript) > 0;
  const unpinned = hearing !== null && hearing.template === null;
  const pinTo =
    unpinned &&
    hasWorkForTemplate &&
    draftSettled &&
    templatesLoaded &&
    restoredTemplate === null &&
    startedPending === null
      ? chosenTemplate
      : null;
  const pinToId = pinTo?.id ?? null;
  const pinToRevision = pinTo?.revision ?? null;
  useEffect(() => {
    const link = hearingRef.current;
    if (!link || pinToId === null || pinAskedRef.current === link.id) return;
    pinAskedRef.current = link.id;
    void link.saveTemplate(pinToId, pinToRevision).catch(() => {
      toast.error(
        "This hearing's template could not be saved, so its decision is not made yet. Your work is not affected. Open the Decision tab to try again."
      );
    });
  }, [pinToId, pinToRevision]);

  // Delete the server draft as soon as the page holds nothing of the judge's
  // (the transcript cleared, the answers cleared), so stale drafts don't
  // reappear on the next visit.
  useEffect(() => {
    if (!pageHasWork) {
      if (hadDraftContentRef.current) {
        void deleteDraft().catch((err) =>
          console.warn("Failed to delete draft:", err)
        );
      }
      hadDraftContentRef.current = false;
      return;
    }
    // Not before an earlier draft is answered for: this page's work is not saved
    // over it until then.
    if (draftSettled) hadDraftContentRef.current = true;
  }, [pageHasWork, draftSettled, deleteDraft]);

  // Keep the ref in sync so interval/pause handlers always read latest values
  // without restarting the interval on every change.
  useEffect(() => {
    workRef.current = work;
    isDirtyRef.current = true;
  }, [work]);

  // DIAAT-414: the page's work is saved shortly after it last changed (typed,
  // or a transcript edited while paused), as the transcript is while recording.
  const editSavePendingRef = useRef(false);
  useEffect(() => {
    editSavePendingRef.current = false;
    // While recording the interval below saves; until an earlier draft is
    // answered for, nothing is saved over it.
    if (isRecordingActive || !draftSettled) return;
    if (!isDirtyRef.current || !hasWork(work)) return;
    editSavePendingRef.current = true;
    const timer = setTimeout(() => {
      editSavePendingRef.current = false;
      if (!isDirtyRef.current || getAutosavePayload() === null) return;
      isDirtyRef.current = false;
      saveDraftNow("interval");
    }, EDIT_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [work, isRecordingActive, draftSettled, getAutosavePayload, saveDraftNow]);
  // The page left (in the app) before that moment had passed: saved as it closes.
  useEffect(
    () => () => {
      if (editSavePendingRef.current) saveDraftNow("interval");
    },
    [saveDraftNow]
  );

  // Save immediately when recording transitions from active → paused/stopped.
  useEffect(() => {
    if (isRecordingActive) {
      prevIsRecordingRef.current = true;
      return;
    }
    if (!prevIsRecordingRef.current) return;
    prevIsRecordingRef.current = false;

    if (getAutosavePayload() !== null) {
      isDirtyRef.current = false;
      saveDraftNow("pause");
    } else {
      console.debug(
        "[live-draft] no content at pause — opening late-finalisation window"
      );
    }
    // Always open the window regardless of whether we saved — the Azure SDK
    // finalises the last in-progress utterance asynchronously after
    // stopTranscribingAsync, so content that arrives within 2s should overwrite
    // the pause save with the more complete version.
    lateFinalisationWindowRef.current = true;
    const t = setTimeout(() => {
      lateFinalisationWindowRef.current = false;
    }, 2000);
    return () => clearTimeout(t);
  }, [isRecordingActive, getAutosavePayload, saveDraftNow]);

  // Catch transcript content that arrives after recording stopped (Azure SDK
  // finalises the last utterance asynchronously after stopTranscribingAsync).
  useEffect(() => {
    if (!lateFinalisationWindowRef.current) return;
    if (transcriptSize(sectionedTranscript) === 0) return;
    lateFinalisationWindowRef.current = false;
    isDirtyRef.current = false;
    saveDraftNow("late-finalisation");
  }, [sectionedTranscript, saveDraftNow]);

  // Throttle: save every 3 seconds while actively recording, but only if the
  // page's work changed since the last save.
  useEffect(() => {
    if (!isRecordingActive) return;

    const timer = setInterval(() => {
      if (!isDirtyRef.current || getAutosavePayload() === null) return;
      isDirtyRef.current = false;
      saveDraftNow("interval");
    }, 3_000);
    return () => clearInterval(timer);
  }, [isRecordingActive, getAutosavePayload, saveDraftNow]);

  // Closing the tab could cut off a save still to be made, so the browser asks.
  // Leaving the page in the app needs no asking: the draft is saved as it goes,
  // and once more as the page closes (DIAAT-414).
  useEffect(() => {
    if (!pageHasWork) return;
    const handler = (e: BeforeUnloadEvent) => {
      // Switching jurisdiction (DIAAT-332) saved the draft first, and a submitted
      // hearing is saved (DIAAT-441): nothing is lost.
      if (isLeavingForJurisdictionSwitch()) return;
      if (submittedWorkRef.current === JSON.stringify(workRef.current)) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [pageHasWork]);

  // Until an earlier draft is restored or discarded, what is typed is not saved
  // (it would be saved over that draft): a link in the app asks first. Not Back:
  // its guard entry would outlive this short wait, and the recording's own.
  useLeaveGuard(
    !draftSettled && pageHasWork,
    store.kind === "hearing"
      ? restoreFailureAlert
        ? LEAVE_HEARING_NOTES_NOT_LOADED
        : LEAVE_BEFORE_HEARING_NOTES
      : LEAVE_BEFORE_RESTORE,
    { history: false }
  );

  const handleCitationClick = useCallback((citationIndex: number) => {
    void citationIndex;
  }, []);

  const focusNotesEditor = useCallback(() => {
    const notesEditor = document.getElementById(RECORD_NOTES_EDITOR_ID);
    if (notesEditor instanceof HTMLElement) {
      notesEditor.focus();
    }
  }, []);

  const handleWorkspaceViewChange = useCallback((value: string) => {
    setActiveView(value as RecordView);
  }, []);

  const handleNotesTabKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== "Tab" || event.shiftKey || activeView !== "tiptap") {
        return;
      }

      event.preventDefault();
      focusNotesEditor();
    },
    [activeView, focusNotesEditor]
  );

  /** The text last copied out (DIAAT-333): clearing is only for what was copied. */
  const copiedTextRef = useRef<string | null>(null);
  /** Something has been copied out and not cleared since: the dock offers "Clear dictation". */
  const [hasCopiedText, setHasCopiedText] = useState(false);
  /** The workspace's named "Clear the dictation?" dialog is open (workspace-27). */
  const [clearDialogOpen, setClearDialogOpen] = useState(false);

  /** DIAAT-333: done with this dictation (its text copied out): clear it, and the
   * draft this page saved of it, so it is not offered for restore next time. */
  const handleClearDictation = useCallback(async () => {
    if (isRecordingActive) {
      toast.info("Pause recording before you clear the dictation.");
      return;
    }
    if (
      dictationText(fittedTranscript, editorContent) !== copiedTextRef.current
    ) {
      toast.info(
        "You have added to the dictation since you copied it. Copy it again before you clear it."
      );
      return;
    }
    // The draft of this page's dictation, if it had any. An earlier draft still
    // offered for restore is left for the judge.
    const hadDraft = hadDraftContentRef.current;
    // Deleted once, here, so a failure can be told: not by the emptied-transcript
    // effect as well.
    hadDraftContentRef.current = false;
    copiedTextRef.current = null;
    setHasCopiedText(false);
    // The page first, so no save can write it back; then its draft.
    setSectionedTranscript(EMPTY_SECTIONED_TRANSCRIPT);
    setRestoredTranscript(EMPTY_SECTIONED_TRANSCRIPT);
    setSpeechDemoKey((k) => k + 1);
    setEditorContent(DEFAULT_NOTES);
    setNotesEditorKey((k) => k + 1);
    setSessionHadFailure(false);
    setSessionHadNoContent(false);
    setPostSessionNoticeDismissed(false);
    if (!hadDraft) return;
    try {
      await deleteDraft();
    } catch {
      toast.error(
        "The dictation is cleared from this page, but its saved copy could not be deleted. If it is offered again, discard it."
      );
    }
  }, [isRecordingActive, fittedTranscript, editorContent, deleteDraft]);

  // The toast's button outlives the render that showed it: it must judge the page
  // as it is when clicked, not as it was when copied.
  // In the workspace the button asks first, in a named dialog; `/record` clears at once, as live.
  const clearDictationRef = useRef(handleClearDictation);
  useEffect(() => {
    clearDictationRef.current = isWorkspace
      ? async () => setClearDialogOpen(true)
      : handleClearDictation;
  }, [handleClearDictation, isWorkspace]);

  /** DIAAT-333: the text, to paste into the judge's own document. */
  const handleCopyText = useCallback(async () => {
    const text = dictationText(fittedTranscript, editorContent);
    if (!text) {
      toast.info("There is nothing to copy yet.");
      return;
    }
    try {
      await copyToClipboard(
        text,
        dictationHtml(fittedTranscript, editorContent)
      );
      copiedTextRef.current = text;
      setHasCopiedText(true);
      toast.success("Copied. Paste it into your document.", {
        description: "When you have, you can clear this dictation.",
        action: {
          label: "Clear dictation",
          onClick: () => void clearDictationRef.current(),
        },
      });
    } catch {
      toast.error("Could not copy. Select the text and copy it instead.");
    }
  }, [fittedTranscript, editorContent]);

  const handleSubmitHearing = useCallback(async () => {
    // What this submission sends: the page's work as of this render (DIAAT-441).
    const submittingWork = JSON.stringify(work);
    // DIAAT-344: the chosen template, filled with the judge's values. Not while
    // a restored draft's answers wait for their template (DIAAT-339).
    if (startedPending) {
      toast.error(
        "Hearing details are not ready yet: wait for the draft's template to load, then submit again."
      );
      // Submit is in the header, so the judge may be on Notes: Details says what is happening.
      if (isWorkspace)
        router.push(ROUTES.workspace(hearingId ?? "current", "details"));
      return;
    }
    if (!chosenTemplate) return;
    const answers = withPrefills(
      chosenTemplate,
      templateValues,
      judgeName,
      storedCaseReference
    );
    const missing = missingValues(chosenTemplate, answers);
    setTemplateErrors(missing);
    if (Object.keys(missing).length > 0) {
      if (isWorkspace) {
        // The error summary on Details, which takes focus there (S-4.1); not a toast of three.
        setSubmitAttempt((n) => n + 1);
        router.push(ROUTES.workspace(hearingId ?? "current", "details"));
      } else {
        toast.error(
          `Please review the highlighted fields: ${Object.values(missing).slice(0, 3).join("; ")}`
        );
      }
      return;
    }
    // DIAAT-416: with several sections, each one's dictation by its box, so it
    // goes in that box alone; and all of it, in order, as before.
    const sectionsByBox =
      hasSectionChoice && templateSections
        ? Object.fromEntries(
            templateSections.map((section, index) => [
              section.tag,
              sectionEntries(fittedTranscript, dictationSections[index].key),
            ])
          )
        : undefined;
    const buildBody = () =>
      JSON.stringify({
        template_id: chosenTemplate.id,
        // DIAAT-339: the version the work was started with makes the document.
        ...(chosenTemplate.revision && {
          template_revision: chosenTemplate.revision,
        }),
        values: valuesToSend(chosenTemplate, answers),
        messages: {
          background: dictationSections.flatMap((section) =>
            sectionEntries(fittedTranscript, section.key)
          ),
        },
        ...(sectionsByBox && { sections: sectionsByBox }),
        notes: normalizeOptionalEditorText(editorContent),
        // Into the hearing the workspace is open on: the judge's own submission is the link (D2,
        // D20). Sent only for a hearing entity, which exists only behind `hearing_records`: the
        // API refuses the key at once (404 `hearing_records_off`) while that is off, and a pod
        // from before backend-14 answers 422 to it during a rolling deploy (BD-backend-14-7).
        ...(hearingId && { hearing_id: hearingId }),
      });

    const submissionPromise = (async () => {
      // OBS-4: the submission's outcome and timing, in the dictation session.
      const submittedAt = Date.now();
      let failedStatus: number | undefined;
      let failureCode: string | undefined;
      let submissionReported = false;
      let dictationSessionId: string | null = null;
      try {
        setIsSubmitting(true);
        const authToken = await getAuthToken();
        dictationSessionId = dictationSessionTelemetry.currentSessionId();

        const body = buildBody();

        let response: Response;
        try {
          response = await fetch(SUBMISSION_PATH, {
            method: "POST",
            headers: {
              // Not application/json: see SUBMISSION_CONTENT_TYPE.
              "Content-Type": SUBMISSION_CONTENT_TYPE,
              ...(authToken && { Authorization: `Bearer ${authToken}` }),
              // DIAAT-322: made in the jurisdiction this tab works in.
              ...jurisdictionHeaders(),
              // Relates this dictation session to the submission, server-side.
              ...(dictationSessionId && {
                "X-Dictation-Session-Id": dictationSessionId,
              }),
            },
            body,
          });
        } catch (error) {
          failureCode = "network"; // the request itself failed
          throw error;
        }

        if (!response.ok) {
          failedStatus = response.status;
          const errorBody = await response.json().catch(() => null);
          const errorResult =
            submissionErrorResponseSchema.safeParse(errorBody);
          // A refusal with a code (e.g. values that do not fit the template)
          // carries its message inside detail.
          const detailMessage = errorBody?.detail?.message;
          const message = errorResult.success
            ? errorResult.data.error
            : typeof detailMessage === "string" && detailMessage
              ? detailMessage
              : "Failed to save submission.";
          throw new Error(message);
        }

        // A 2xx that is not JSON (e.g. a sign-in page from a proxy) is an
        // invalid response too, not a browser error.
        const responseBody = await response.json().catch(() => undefined);
        const parsedResponse =
          liveTranscriptionSubmissionResponseSchema.safeParse(responseBody);
        if (!parsedResponse.success) {
          failureCode = "submission.invalid_response";
          throw new Error(
            "Submission succeeded but returned an invalid response."
          );
        }
        const data = parsedResponse.data;
        dictationSessionTelemetry.submissionFinished({
          ok: true,
          mode,
          durationMs: Date.now() - submittedAt,
          sessionId: dictationSessionId,
        });
        submissionReported = true;
        // Saved: going on to Decisions must not ask "Leave site?" (DIAAT-441).
        submittedWorkRef.current = submittingWork;
        dictationSessionTelemetry.sessionEnded("submitted");
        setIsRecordingActive(false);
        // Stop autosave for good first: a pending retry or the flush on leaving
        // the page would otherwise write the submitted transcript back as a
        // draft, to be offered for restore on the next visit.
        if (hearingId) {
          // The hearing keeps its notes and answers: they are the hearing's, not a draft that the
          // submission replaces. The last edits are written, then no more (the page is left).
          await flushDraft().catch(console.warn);
          await stopDraftSaves();
        } else {
          await stopDraftSaves();
          await store.delete().catch(console.warn);
        }
        router.push(DECISIONS_HREF);
        return data;
      } catch (error) {
        // Not after a reported success (clean-up after it failed instead).
        if (!submissionReported) {
          dictationSessionTelemetry.submissionFinished({
            ok: false,
            status: failedStatus,
            errorCode: failureCode,
            mode,
            durationMs: Date.now() - submittedAt,
            sessionId: dictationSessionId,
          });
        }
        throw error;
      } finally {
        setIsSubmitting(false);
      }
    })();

    submitHearingToast(submissionPromise);
  }, [
    fittedTranscript,
    dictationSections,
    hasSectionChoice,
    templateSections,
    router,
    editorContent,
    mode,
    stopDraftSaves,
    flushDraft,
    store,
    hearingId,
    storedCaseReference,
    chosenTemplate,
    templateValues,
    judgeName,
    startedPending,
    work,
    isWorkspace,
  ]);

  // Only "healthy" counts as recording. `isRecordingActive` is intent; a
  // session can be collapsing behind it.
  const isCapturingSpeechNow = Boolean(
    isRecordingActive && speechReport?.isCapturing
  );

  // Live warnings clear with the session, so remember that this one went wrong.
  // See SPEECH_FAILED_EARLIER_ALERT: the incident ended with the judge pausing,
  // seeing a clean screen, and submitting three empty sections.
  useEffect(() => {
    const kind = speechReport?.alert?.kind;
    if (kind === "speech-failed" || kind === "speech-recovering") {
      setSessionHadFailure(true);
    }
    if (kind === "speech-no-content") {
      setSessionHadNoContent(true);
    }
  }, [speechReport?.alert]);
  useEffect(() => {
    if (!isRecordingActive) return;
    setSessionHadFailure(false);
    setSessionHadNoContent(false);
    setPostSessionNoticeDismissed(false);
  }, [isRecordingActive]);
  const transcriptIsEmpty = transcriptSize(sectionedTranscript) === 0;
  const showPostSessionNotice =
    !isRecordingActive && !postSessionNoticeDismissed;

  // One banner for the whole page. DIAAT-296 adds its autosave alerts to this
  // list rather than rendering a second banner.
  const recordAlert = selectMostSevereAlert([
    speechReport?.alert,
    describeAutosaveAlert({
      state: autosaveState,
      recordName: wording("autosave.record_name"),
    }),
    restoreFailureAlert,
    draftExpiryAlert,
    sessionHadFailure && showPostSessionNotice
      ? SPEECH_FAILED_EARLIER_ALERT
      : null,
    // Only while the transcript is still empty: speech that came through after
    // the warning answers it.
    sessionHadNoContent && transcriptIsEmpty && showPostSessionNotice
      ? SPEECH_NO_CONTENT_EARLIER_ALERT
      : null,
  ]);
  const dismissRecordAlert = (() => {
    switch (recordAlert?.kind) {
      case "speech-failed-earlier":
      case "speech-no-content-earlier":
        return () => setPostSessionNoticeDismissed(true);
      case "draft-restore-failed":
        return () => setRestoreFailureAlert(null);
      case "draft-expiring":
        return () => setDraftExpiryAlert(null);
      default:
        return speechReport?.dismissAlert;
    }
  })();

  const speechStatusLabel = useMemo(() => {
    if (!isRecordingActive) return null;
    switch (speechReport?.session.health) {
      case "healthy":
        return "Recording";
      case "starting":
        return "Connecting\u2026";
      case "recovering":
        return "Reconnecting \u2014 not recording";
      case "failed":
        return "Not recording";
      default:
        return "Starting\u2026";
    }
  }, [isRecordingActive, speechReport?.session.health]);

  // Only a speech alert is put in the tab title.
  const isSpeechAlert =
    recordAlert?.kind === "speech-failed" ||
    recordAlert?.kind === "speech-recovering" ||
    recordAlert?.kind === "speech-no-content";

  const hasTranscriptContent = transcriptSize(sectionedTranscript) > 0;

  const saveStatus = describeSaveStatus({
    state: autosaveState,
    hasContent: hasTranscriptContent,
  });

  // The chosen template's form (DIAAT-344).
  /**
   * What changing to the template `id` does to the answers and the dictation (workspace only):
   * the Details tab shows it in a dialog before it asks for the change (S-4.3). Null when `id`
   * is not a template to change to.
   */
  const planChange = (id: string): TemplateChangePlan | null => {
    const to = choosableTemplates.find((t) => t.id === id);
    if (!to) return null;
    // Answers kept for a template no longer offered (DIAAT-414) are the page's answers until
    // answered for another: they carry by tag like any others.
    const fromRestored = restoredTemplate !== null;
    return planTemplateChange(
      fromRestored ? null : answeringTemplate,
      to,
      fromRestored ? restoredTemplate.values : templateValues,
      otherTemplateAnswers,
      sectionWordCounts
    );
  };
  // D41 (workspace-26): the case number answer and the hearing's stored case reference are one value.
  // What the judge types in the answer is stored once they pause (a validated, changed value only);
  // and the answer follows the stored reference when it changes elsewhere (the header).
  const caseSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const caseSavePending = useRef<string | null>(null);
  // The values this page has sent and the header has not yet superseded (oldest first). A stored
  // reference that comes back equal to one of them is the page's own write: the answer already says
  // it (or the judge has typed on), so it is not copied back. Any other stored reference is the
  // header's or another unit's change: it supersedes them all, so a later change back to a value
  // that was once sent is followed too (X, Y, X). Writes go one after another, so an earlier one
  // that answers late cannot land after a later one.
  const caseSent = useRef<string[]>([]);
  const caseSendChain = useRef<Promise<void>>(Promise.resolve());
  const sendCaseReference = useCallback((next: string) => {
    const link = hearingRef.current;
    if (!link) return;
    const sent = caseSent.current;
    if (next === (sent.at(-1) ?? link.caseReference)) return;
    sent.push(next);
    caseSendChain.current = caseSendChain.current.then(() =>
      link.saveCaseReference(next).catch(() => {
        caseSent.current = caseSent.current.filter((value) => value !== next);
        toast.error("The case reference could not be changed. Try again.");
      })
    );
  }, []);
  const storeCaseReference = (
    template: AvailableTemplate,
    values: TemplateValues
  ) => {
    if (caseSaveTimer.current) clearTimeout(caseSaveTimer.current);
    caseSaveTimer.current = null;
    caseSavePending.current = null;
    const next = referenceToStore(
      template,
      values,
      hearingRef.current?.caseReference ?? null
    );
    if (next === null) return;
    caseSavePending.current = next;
    caseSaveTimer.current = setTimeout(() => {
      caseSaveTimer.current = null;
      caseSavePending.current = null;
      sendCaseReference(next);
    }, CASE_REFERENCE_SAVE_DELAY_MS);
  };
  // Leaving the page with a change still waiting: it is sent now, not dropped.
  useEffect(
    () => () => {
      if (caseSaveTimer.current) clearTimeout(caseSaveTimer.current);
      if (caseSavePending.current !== null) {
        sendCaseReference(caseSavePending.current);
      }
    },
    [sendCaseReference]
  );
  const isHearingEntity = hearingId !== null;
  useEffect(() => {
    if (
      !isHearingEntity ||
      draftLookup !== "settled" ||
      restoredTemplate !== null ||
      startedPending !== null ||
      !answeringTemplate
    ) {
      return;
    }
    if (storedCaseReference && caseSent.current.includes(storedCaseReference)) {
      return;
    }
    caseSent.current = [];
    // A typed value still waiting is older than this stored reference, which the answer now
    // follows: sending it later would store it over the header's and leave the answer saying
    // something else (D41).
    if (caseSaveTimer.current) clearTimeout(caseSaveTimer.current);
    caseSaveTimer.current = null;
    caseSavePending.current = null;
    setTemplateValues((current) =>
      answersFollowingReference(answeringTemplate, current, storedCaseReference)
    );
  }, [
    isHearingEntity,
    storedCaseReference,
    draftLookup,
    restoredTemplate,
    startedPending,
    answeringTemplate,
  ]);
  const handleTemplateChange = (id: string) => {
    // "None. Dictate and copy the text out" (workspace only): nothing is cleared.
    if (isWorkspace && id === NO_TEMPLATE_ID) {
      setNoTemplate(true);
      return;
    }
    // From "none" back to the template the draft holds: its answers are still there.
    if (noTemplate && id === answeringTemplate?.id) {
      setNoTemplate(false);
      return;
    }
    const plan = isWorkspace ? planChange(id) : null;
    // The workspace changes only to a template it offers.
    if (isWorkspace && !plan) return;
    if (plan) {
      // The workspace (SD-15, S-4.3): nothing is cleared and nothing asked here (the Details
      // tab's dialog has said what happens). Answers the new template asks are carried by box
      // tag; the rest are kept, and come back when a template asks them again.
      setNoTemplate(false);
      setTemplateId(id);
      setTemplateValues(plan.nextValues);
      setOtherTemplateAnswers(plan.nextKept);
    } else {
      // Another template's fields differ: its answers start empty. So do
      // answers kept for a template no longer offered (DIAAT-414).
      const keptAnswers =
        restoredTemplate !== null && hasAnswers(restoredTemplate.values);
      if (
        (hasAnswers(templateValues) || keptAnswers) &&
        !window.confirm(
          keptAnswers
            ? "Choose another template? Your saved answers for a template no longer offered will be cleared."
            : "Choose another template? Your answers to this one will be cleared."
        )
      )
        return;
      setNoTemplate(false);
      setTemplateId(id);
      setTemplateValues({});
    }
    // A hearing is pinned to the template its answers are for (backend-16 reads the pin to
    // protect what they chose), so the pin follows the judge's choice.
    if (hearing) {
      const chosen = choosableTemplates.find((t) => t.id === id);
      pinAskedRef.current = hearing.id;
      void hearing.saveTemplate(id, chosen?.revision ?? null).catch(() => {
        toast.error(
          "The hearing could not be moved to that template. Your answers are saved, but the hearing still shows the old template. Choose it again to try again."
        );
      });
    }
    setTemplateErrors({});
    setRestoredTemplate(null);
    // Another template: the draft's earlier version is no longer offered.
    setStartedTemplate(null);
    toast.dismiss(STARTED_TEMPLATE_TOAST);
    setTemplateNotice(null);
  };
  const handleValuesChange = (values: TemplateValues) => {
    if (!answeringTemplate) return;
    // Answering this template: answers kept for one no longer offered go.
    setRestoredTemplate(null);
    // A field the judge changed is no longer what the last submit said of it
    // (DIAAT-340: a date corrected); a typed date is checked as they move on.
    // As the form shows it: a copy of a question changes with its question.
    const before = withPrefills(
      answeringTemplate,
      templateValues,
      judgeName,
      storedCaseReference
    );
    const after = withPrefills(
      answeringTemplate,
      values,
      judgeName,
      storedCaseReference
    );
    setTemplateErrors((errors) =>
      Object.fromEntries(
        Object.entries(errors).filter(
          ([tag]) => ownValue(after, tag) === ownValue(before, tag)
        )
      )
    );
    setTemplateValues(values);
    // D41: the case number answer is the hearing's case reference; what the judge typed there is
    // stored too, after they pause (see `storeCaseReference`).
    if (hearing) storeCaseReference(answeringTemplate, values);
  };
  const handleClearAnswers = () => {
    setTemplateValues({});
    setTemplateErrors({});
    // Clearing is the one way answers kept from other templates are deleted (SD-15); the
    // workspace asks first, naming what goes.
    setOtherTemplateAnswers({});
  };
  const hearingForm = startedPending ? (
    // DIAAT-339: the draft's answers are for the version it started with.
    <p role="status" className="text-sm text-muted-foreground">
      {startedPending === "loading"
        ? "Loading the template this draft was started with"
        : "The template this draft was started with could not be loaded."}
    </p>
  ) : chosenTemplate ? (
    <TemplateForm
      templates={choosableTemplates}
      templateId={chosenTemplate.id}
      onTemplateChange={handleTemplateChange}
      values={templateValues}
      judgeName={judgeName}
      yourDetailsHref={YOUR_DETAILS_HREF}
      onValuesChange={handleValuesChange}
      errors={templateErrors}
      onClear={handleClearAnswers}
    />
  ) : null;

  /**
   * What the workspace's Details tab draws (workspace-16): the same state `hearingForm` draws
   * from, as data. `template` is the one the draft holds even while "none" is chosen.
   */
  const details = {
    templates: choosableTemplates,
    template: answeringTemplate,
    noTemplate,
    /** The chooser's value: a template's id, or `NO_TEMPLATE_ID`. */
    selectedId: noTemplate ? NO_TEMPLATE_ID : (answeringTemplate?.id ?? ""),
    values: templateValues,
    errors: templateErrors,
    judgeName,
    /** The hearing's stored case reference (D41), or null: the case number answer starts as it. */
    caseReference: storedCaseReference,
    yourDetailsHref: YOUR_DETAILS_HREF,
    startedPending,
    notice: templateNotice,
    /** Counts the Submits that stopped on missing answers (the tab focuses its summary). */
    submitAttempt,
    /** Answers kept from other templates (SD-15): how many, for the Clear answers confirm. */
    keptAnswerCount: Object.values(otherTemplateAnswers).filter((value) =>
      hasAnswers({ answer: value })
    ).length,
    planChange,
    onTemplateChange: handleTemplateChange,
    onValuesChange: handleValuesChange,
    onClear: handleClearAnswers,
  };

  // The Add dialog of the Decision tab answers one question here (decision-13b, DIAAT-541). It goes
  // through `handleValuesChange`, Details' own change of answers, and then writes the draft now
  // (`flushDraft`: the live draft, or the hearing's own store), so there is one save path and the
  // dialog can tell a judge when it failed. The write waits for the render that holds the new answer,
  // because the draft is built from what the page holds (`workRef`, set by an effect above).
  // Details is ready for answers once it has its template and the saved work is on the page (the
  // lookup has settled): answers put in before that would be merged into values not yet loaded.
  // Ready for answers: the saved work has been looked for, and a saved template has been fitted (its
  // version, if it started on an older one, read): answers put in before would be put on the wrong form.
  const answersReady =
    Boolean(answeringTemplate) &&
    draftLookup === "settled" &&
    restoredTemplate === null &&
    startedPending === null;
  const answersRef = useRef({
    templateValues,
    handleValuesChange,
    ready: answersReady,
  });
  answersRef.current = {
    templateValues,
    handleValuesChange,
    ready: answersReady,
  };
  const answerWaiters = useRef<Array<() => void>>([]);
  const [answerTick, setAnswerTick] = useState(0);
  // Leaving the page runs no further render: whoever waits for one (a restore holding Details' saves)
  // is let go, so the hold is released and the last save is not kept waiting.
  const answersMounted = useRef(true);
  useEffect(() => {
    answersMounted.current = true;
    return () => {
      answersMounted.current = false;
      const waiting = answerWaiters.current;
      answerWaiters.current = [];
      for (const resume of waiting) resume();
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the tick is the trigger
  useEffect(() => {
    const waiting = answerWaiters.current;
    answerWaiters.current = [];
    for (const resume of waiting) resume();
  }, [answerTick]);
  const setAnswer = useCallback(
    async (tag: string, value: TemplateValue | undefined) => {
      const { templateValues: held, handleValuesChange: change } =
        answersRef.current;
      change({ ...held, [tag]: value });
      await new Promise<void>((resolve) => {
        answerWaiters.current.push(resolve);
        setAnswerTick((tick) => tick + 1);
      });
      // `flushDraft` writes nothing when there is no payload (an earlier draft not yet restored or
      // discarded, the lookup not answered) or saving has stopped: say so, never "stored".
      if (await flushDraft()) return;
      const lookup = draftLookupRef.current;
      if (lookup === "offered")
        throw new AnswerNotStoredError("restore_pending");
      if (lookup === "pending") throw new AnswerNotStoredError("checking");
      // Settled and nothing to keep (the last answer was cleared and the page holds no other work):
      // there is nothing to write. A payload that was not written means saving has stopped.
      if (getAutosavePayload() !== null) {
        throw new AnswerNotStoredError("stopped");
      }
    },
    [flushDraft, getAutosavePayload]
  );
  // A decision restore stored the version's answers (DIAAT-543 AC 5.1.3): Details shows them now,
  // as its own change of answers (so the case reference follows the first text answer, as when the
  // judge types it). The draft is not written here: the hearing's store finds the workspace saved
  // since and keeps them. While Details has no template yet the answers wait for it.
  const waitingAnswers = useRef<Record<string, unknown> | null>(null);
  // Resolves once the page holds them (the render that takes them has run, as `setAnswer` waits), so
  // a caller holding Details' saves releases them only after: a save then carries the restored ones.
  const applyStoredAnswers = useCallback(
    (changes: Record<string, unknown>): Promise<void> => {
      const {
        templateValues: held,
        handleValuesChange: change,
        ready,
      } = answersRef.current;
      if (!ready) {
        waitingAnswers.current = { ...waitingAnswers.current, ...changes };
        return Promise.resolve();
      }
      // Own properties for every tag (`Object.fromEntries`), whatever its name.
      const overlay = Object.fromEntries(
        Object.entries(changes).map(([tag, value]) => [
          tag,
          value === null ? undefined : value,
        ])
      );
      change({ ...held, ...overlay } as typeof held);
      // Stored already (the restore wrote them): the hearing's store takes them as its own baseline, so
      // they are not saved again as this page's change over an answer another window has changed since.
      storeRef.current.adoptAnswers?.(changes);
      // What the next save writes holds them now, without waiting for the render: the last save made
      // when the page goes (before any render) carries the restored answers too.
      workRef.current = {
        ...workRef.current,
        templateValues: {
          ...workRef.current.templateValues,
          ...overlay,
        } as typeof workRef.current.templateValues,
      };
      isDirtyRef.current = true;
      // Gone already: no render will come, and the last save reads `workRef`.
      if (!answersMounted.current) return Promise.resolve();
      return new Promise<void>((resolve) => {
        answerWaiters.current.push(resolve);
        setAnswerTick((tick) => tick + 1);
      });
    },
    []
  );
  useEffect(() => {
    if (!answersReady || waitingAnswers.current === null) return;
    const waiting = waitingAnswers.current;
    waitingAnswers.current = null;
    void applyStoredAnswers(waiting);
  }, [answersReady, applyStoredAnswers]);
  // Before a restore: save what Details holds. Nothing to save (a settled, empty workspace) is saved.
  const flushAnswers = useCallback(async () => {
    if (await flushDraft()) return true;
    return (
      draftLookupRef.current === "settled" && getAutosavePayload() === null
    );
  }, [flushDraft, getAutosavePayload]);
  const shownValues = useMemo(
    () =>
      answeringTemplate
        ? withPrefills(
            answeringTemplate,
            templateValues,
            judgeName,
            storedCaseReference
          )
        : templateValues,
    [answeringTemplate, templateValues, judgeName, storedCaseReference]
  );
  const answers = useMemo<DecisionAnswers>(
    () => ({
      template: noTemplate ? null : answeringTemplate,
      values: shownValues,
      yourDetailsHref: YOUR_DETAILS_HREF,
      setAnswer,
      applyStoredAnswers,
      flush: flushAnswers,
      holdSaves: runWithoutDraftSaves,
    }),
    [
      noTemplate,
      answeringTemplate,
      shownValues,
      setAnswer,
      applyStoredAnswers,
      flushAnswers,
      runWithoutDraftSaves,
    ]
  );

  // What the hearing workspace's shell shows of this dictation (workspace-12): the template's
  // name, how many required answers are still missing, and how much was dictated.
  const templateName = chosenTemplate?.name ?? null;
  const missingCount = useMemo(
    () =>
      chosenTemplate === null
        ? 0
        : Object.keys(
            missingValues(
              chosenTemplate,
              withPrefills(
                chosenTemplate,
                templateValues,
                judgeName,
                storedCaseReference
              )
            )
          ).length,
    [chosenTemplate, templateValues, judgeName, storedCaseReference]
  );
  // What the Decision tab builds its preview from, and what it copies out when there is no template
  // (decision-11). Read only; the same shape of work as the submission, so the document is the one
  // Submit would make. Nothing here starts a request: the tab does, while it is on show.
  // Details and Notes as stored, for the Decision tab (DIAAT-539 AC 1.1.7).
  const workSaved = useMemo<WorkSaved>(
    () => ({
      flush: flushDraft,
      savedAt: autosaveState.lastSavedAt,
      deletedAt,
      storedStep: () => Math.max(savedStep(), deletedStep.current),
      changes: saves + deletions,
    }),
    [
      flushDraft,
      autosaveState.lastSavedAt,
      deletedAt,
      savedStep,
      saves,
      deletions,
    ]
  );
  const decisionInputs = useMemo<DecisionInputsState>(() => {
    const copy = { transcript: fittedTranscript, notesHtml: editorContent };
    if (startedPending === "failed") {
      return { phase: "template-unavailable", inputs: null, ...copy };
    }
    if (startedPending === "loading" || !templatesLoaded) {
      return { phase: "loading", inputs: null, ...copy };
    }
    if (chosenTemplate === null) {
      return { phase: "no-template", inputs: null, ...copy };
    }
    return {
      phase: "ready",
      inputs: buildDecisionInputs({
        template: chosenTemplate,
        values: templateValues,
        judgeName,
        caseReference: storedCaseReference,
        dictationSections,
        hasSectionChoice,
        transcript: fittedTranscript,
        notesHtml: editorContent,
      }),
      ...copy,
    };
  }, [
    startedPending,
    templatesLoaded,
    chosenTemplate,
    templateValues,
    judgeName,
    storedCaseReference,
    dictationSections,
    hasSectionChoice,
    fittedTranscript,
    editorContent,
  ]);
  /** Words dictated, in all sections (the notes are not counted). */
  const wordCount = useMemo(
    () =>
      dictationSections
        .flatMap((section) => sectionEntries(fittedTranscript, section.key))
        .reduce(
          (total, entry) =>
            total + entry.text.split(/\s+/).filter(Boolean).length,
          0
        ),
    [fittedTranscript, dictationSections]
  );

  /**
   * Throw away what this page holds of the judge's (the dictation, the notes and the hearing
   * answers) and the draft saved of it. The workspace's header offers it; the confirmation
   * ("Discard the unsaved dictation?") belongs to the caller. As `handleClearDictation`, not
   * while recording, and an earlier draft still offered for restore is left for the judge.
   */
  const discardDraft = useCallback(async () => {
    if (isRecordingActive) {
      toast.info("Pause recording before you discard the dictation.");
      return;
    }
    const hadDraft = hadDraftContentRef.current;
    // Deleted once, here, so a failure can be told: not by the emptied-page effect as well.
    hadDraftContentRef.current = false;
    copiedTextRef.current = null;
    setHasCopiedText(false);
    // The page first, so no save can write it back; then its draft.
    setSectionedTranscript(EMPTY_SECTIONED_TRANSCRIPT);
    setRestoredTranscript(EMPTY_SECTIONED_TRANSCRIPT);
    setSpeechDemoKey((k) => k + 1);
    setEditorContent(DEFAULT_NOTES);
    setNotesEditorKey((k) => k + 1);
    setTemplateValues({});
    setOtherTemplateAnswers({});
    setTemplateErrors({});
    setRestoredTemplate(null);
    setNoTemplate(false);
    setTemplateNotice(null);
    setSessionHadFailure(false);
    setSessionHadNoContent(false);
    setPostSessionNoticeDismissed(false);
    if (!hadDraft) return;
    try {
      await deleteDraft();
    } catch {
      toast.error(
        "The dictation is discarded from this page, but its saved copy could not be deleted. If it is offered again, discard it."
      );
    }
  }, [isRecordingActive, deleteDraft]);

  return {
    // Where the work is kept: the page's words about how long it is kept follow this (D38).
    storeKind: store.kind,
    mode,
    isRecordingActive,
    setIsRecordingActive: requestRecording,
    activeSection,
    setActiveSection,
    activeView,
    layoutMode,
    handleWorkspaceViewChange,
    handleNotesTabKeyDown,
    dictationSections,
    hasSectionChoice,
    notPrinted,
    sectionWordCounts,
    hasHearingForm,
    hearingForm,
    details,
    recordAlert,
    dismissRecordAlert,
    isSpeechAlert,
    speechStatusLabel,
    isCapturingSpeechNow,
    saveStatus,
    recordingModeDescription,
    speechDemoKey,
    restoredTranscript,
    setSectionedTranscript,
    setSpeechReport,
    notesEditorKey,
    editorContent,
    setEditorContent,
    handleCitationClick,
    handleSubmitHearing,
    handleCopyText,
    handleClearDictation,
    hasCopiedText,
    clearDialogOpen,
    setClearDialogOpen,
    restoreOffer,
    /** Restore the offered draft (the banner's Restore). */
    restoreOfferedDraft: () => offerActionsRef.current?.restore(),
    /** Delete the offered draft; rejects when the server could not, and the offer stays. */
    discardOfferedDraft: async () => {
      await offerActionsRef.current?.discard();
    },
    isSubmitting,
    startedPending,
    templateName,
    missingCount,
    wordCount,
    hasDictation: hasTranscriptContent,
    decisionInputs,
    answers,
    workSaved,
    pageHasWork,
    /** Whether the live draft has been looked for, and offered for restore, or settled. */
    draftLookup,
    discardDraft,
  };
}

export type Dictation = ReturnType<typeof useDictation>;
