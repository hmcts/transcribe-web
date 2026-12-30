"use client";

import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DICTATION_DISABLED,
  FEEDBACK_REPORTS_DISABLED,
  HEARING_ASSISTANT_DISABLED,
  TRANSLATION_DISABLED,
  watchRefusals,
} from "@/lib/access/refusals";
import { isDictationEnabled } from "@/lib/environment";
import {
  DEFAULT_MAX_RECORDING_SECONDS,
  fetchRuntimeFlags,
  pinRedesignNamed,
  type RuntimeFlags,
  resolveDictationEnabled,
  resolveMaxRecordingSeconds,
  resolveNamedFlag,
} from "@/lib/flags/runtime-flags";
import { setUnionRoles, UNION_ROLES_FLAG } from "@/lib/flags/union-roles";
import { useAccess } from "@/providers/access";

/**
 * The runtime feature flags (DIAAT-392), read from `GET /api/flags` once the
 * user is known and again when the tab comes back into view, so a change made
 * in Admin reaches an open tab without a redeploy.
 *
 * Until they load, and if they cannot be read, the deploy-time value stands
 * (lib/environment.ts `isDictationEnabled`).
 */
interface RuntimeFlagsValue {
  dictationEnabled: boolean;
  /** DIAAT-408: the longest recording the API accepts now (4 hours until it says otherwise). */
  maxRecordingSeconds: number;
  /** DIAAT-460: the same, but null until the flags have been read: a limit to refuse a recording by. */
  recordingLimitSeconds: number | null;
  /** DIAAT-428: whether hearings can have days added, deleted and redated (off until read). */
  multiDayHearings: boolean;
  /** DIAAT-458: whether a transcript section can be marked as an automated announcement (off until read). */
  transcriptAnnouncements: boolean;
  /** DIAAT-461: whether a report of a problem, or feedback, can be sent from inside BenchNotes (off until read). */
  feedbackReports: boolean;
  /** DIAAT-564: whether the redesigned Manage area is shown: the API's value, else the deploy default (`NEXT_PUBLIC_REDESIGN`), so off unless it is set. */
  redesignManage: boolean;
  /**
   * DIAAT-564: true once a read of the flags has succeeded, or an administrator has saved the
   * redesign switch here (`pinRedesign`). Until then `redesignManage` is only the default, so a screen that branches on it waits (shows its loading state) and never flashes
   * the old Admin page or a not-found page. A later failed read does not clear it.
   */
  redesignManageLoaded: boolean;
  /**
   * DIAAT-564: true once a read has succeeded or has failed. After a failed first read the flags
   * are unknown and the deploy default stands, so a screen that must not wait forever on an API
   * that is down (the live `/admin`) goes by `redesignManageSettled`, not `redesignManageLoaded`.
   */
  redesignManageSettled: boolean;
  /**
   * DIAAT-556: whether the hearing workspace replaces the old hearing and record pages. The API's
   * value, else the deploy default (`NEXT_PUBLIC_REDESIGN`), else off (the legacy pages).
   * Act on it only once `flagsRead` is true, and once per page load (SD-23).
   */
  hearingWorkspace: boolean;
  /** DIAAT-558: whether the workspace has a Decision tab (D33). API, else `NEXT_PUBLIC_DECISION_TAB` with `NEXT_PUBLIC_REDESIGN`, else off. */
  decisionTab: boolean;
  /** DIAAT-561: whether a transcript can be exported from the workspace. API, else `NEXT_PUBLIC_TRANSCRIPT_EXPORT` with `NEXT_PUBLIC_REDESIGN`, else off. */
  transcriptExport: boolean;
  /**
   * DIAAT-531, 532: whether a judge can ask about a hearing. True only when the API said
   * `hearing_assistant: true`: off until the flags have been read, when they cannot be, for an API that
   * does not send it, and with no provider. A System administrator sets it in Admin > Feature flags, on
   * its own: it works on the old hearing page and in the redesigned workspace.
   */
  hearingAssistant: boolean;
  /**
   * DIAAT-563 (D18): whether the redesigned Templates pages replace the Templates tab editor. The
   * API's value, else the deploy default (`NEXT_PUBLIC_REDESIGN`), else off: off until the flags have been
   * read (the deploy default only), and for an API that does not send it. Branch on it only once
   * `flagsRead` is true, so a screen never flashes the other editor.
   */
  templatesRedesign: boolean;
  /**
   * DIAAT-563 (D32, provisional): whether changing a Live template makes a new version in draft.
   * The API's value, else `NEXT_PUBLIC_TEMPLATE_VERSIONING` with `NEXT_PUBLIC_REDESIGN`, else off, and off while
   * `templatesRedesign` is off (it does nothing without it, as the API's description says), so a
   * caller checks this one flag.
   */
  templateVersioning: boolean;
  /**
   * DIAAT-556 (SD-23): false until the first read of the flags has finished, true after it
   * succeeded or failed (a failed read leaves the deploy default, which is off unless set), and
   * never false again: `reload()` does not reset it. A screen that redirects by
   * `hearingWorkspace` waits for this, so it never moves a page on a default.
   */
  flagsRead: boolean;
  /**
   * DIAAT-547: every boolean the API sent, by name (empty until read). Read one with
   * `useRuntimeFlag(name)` / `useRedesignFlag(name)`, which fall back to the deploy default.
   */
  named: Record<string, boolean>;
  /** Read the flags again now (after an administrator changes one). */
  reload: () => Promise<void>;
  /**
   * DIAAT-547: the administrator has just saved the redesign switch as `value`. The redesign and the
   * page flags read `value`, whatever the API says, for as long as another replica may still hold the
   * old value (`PIN_HELD_MS`), then until the API agrees or 30 seconds have passed. So the screen the
   * person is taken to next does not send them straight back. The flags are read again when that time is
   * over, which also brings the sign-off flags up to date. It works before any read has succeeded.
   * Saved values only: nothing is pinned on a failed save.
   */
  pinRedesign: (value: boolean) => void;
  /**
   * DIAAT-547: the value just saved with `pinRedesign`, for the one render that follows the save, else
   * null. The page gate that the new value sends away (`AdminToManage`, `ManageFlagGate`) reads it to
   * know that this is a save and not a visit. If neither is on the page nobody is moved, and it is gone.
   */
  redesignJustSaved: boolean | null;
}

/**
 * How long a saved redesign value stands whatever the API answers. Each API process caches the flags for
 * 5 seconds, so one answer that agrees says nothing about the next, from another process.
 */
export const PIN_HELD_MS = 6_000;

/** How long a saved redesign value is kept over an API answer that disagrees. */
export const PIN_REDESIGN_MS = 30_000;

interface Pin {
  value: boolean;
  /** Only a read started after this can release it. */
  heldUntil: number;
  /** A read started after this releases it even if it disagrees. */
  until: number;
}

const RuntimeFlagsContext = createContext<RuntimeFlagsValue | null>(null);

export function RuntimeFlagsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { me } = useAccess();
  const signedIn = me !== null;
  const [flags, setFlags] = useState<RuntimeFlags | null>(null);
  // A read has failed (the API is down or sent something unreadable): the flags stay as last
  // known, else the deploy default (DIAAT-564).
  const [readFailed, setReadFailed] = useState(false);

  // The reads started so far. Only the latest may update the flags: an earlier read (the first
  // one, or one when the tab came back into view) can finish after the reload that followed a
  // save, and would put the old value back.
  const latestRead = useRef(0);

  // The redesign value an administrator has just saved, until the API is known to say the same (or it expires).
  const pinRef = useRef<Pin | null>(null);
  const [pin, setPin] = useState<boolean | null>(null);

  const reload = useCallback(async () => {
    const read = ++latestRead.current;
    const startedAt = Date.now();
    const next = await fetchRuntimeFlags();
    // A failed read keeps what was last known, then the deploy default.
    if (next && read === latestRead.current) {
      setFlags(next);
      const pinned = pinRef.current;
      if (
        pinned &&
        startedAt >= pinned.heldUntil &&
        (next.named?.redesign === pinned.value || startedAt >= pinned.until)
      ) {
        pinRef.current = null;
        setPin(null);
      }
    } else if (!next) setReadFailed(true);
  }, []);

  const [redesignJustSaved, setRedesignJustSaved] = useState<boolean | null>(
    null
  );
  const pinTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pinRedesign = useCallback(
    (value: boolean) => {
      const now = Date.now();
      const saved: Pin = {
        value,
        heldUntil: now + PIN_HELD_MS,
        until: now + PIN_REDESIGN_MS,
      };
      pinRef.current = saved;
      setPin(value);
      setRedesignJustSaved(value);
      // Read again when every process has the new value, and once more if that did not settle it.
      clearTimeout(pinTimer.current);
      pinTimer.current = setTimeout(async () => {
        await reload();
        if (pinRef.current !== saved) return;
        pinTimer.current = setTimeout(
          () => void reload(),
          Math.max(0, saved.until - Date.now())
        );
      }, PIN_HELD_MS);
    },
    [reload]
  );
  useEffect(() => () => clearTimeout(pinTimer.current), []);
  // Children's effects run before this one, so a gate has read it by now. Nobody else may later.
  useEffect(() => {
    if (redesignJustSaved !== null) setRedesignJustSaved(null);
  }, [redesignJustSaved]);

  // The booleans by name, with a saved redesign value over them. Every redesign flag is read from here.
  const named = useMemo(() => {
    const fromApi = flags?.named ?? {};
    return pin === null ? fromApi : pinRedesignNamed(fromApi, pin);
  }, [flags, pin]);
  // The redesign's value is known: the API has said, or it was just saved.
  const redesignKnown = flags !== null || pin !== null;

  useEffect(() => {
    if (!signedIn) return;
    void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [signedIn, reload]);

  // The union of roles (DIAAT-555, D1) changes what requests the web builds, outside React:
  // `lib/access/api.ts` and `lib/jurisdiction-session.ts` read it from `lib/flags/union-roles.ts`.
  // Until the flags are read, and when they cannot be, that is the deploy-time default.
  const unionRoles = redesignKnown
    ? resolveNamedFlag({ named }, UNION_ROLES_FLAG)
    : null;
  useEffect(() => {
    setUnionRoles(unionRoles);
  }, [unionRoles]);

  // The API refuses a dictation route with 403 `dictation_disabled` when an
  // administrator switched dictation off after this page loaded: read the flag
  // again, so the screens hide dictation instead of showing a failing one. Once
  // per few seconds, however many calls were refused.
  const lastReloadRef = useRef(0);
  useEffect(() => {
    if (!signedIn) return;
    return watchRefusals((code) => {
      if (
        code !== DICTATION_DISABLED &&
        code !== FEEDBACK_REPORTS_DISABLED &&
        code !== HEARING_ASSISTANT_DISABLED &&
        code !== TRANSLATION_DISABLED
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastReloadRef.current < 3000) return;
      lastReloadRef.current = now;
      void reload();
    });
  }, [signedIn, reload]);

  const value = useMemo<RuntimeFlagsValue>(
    () => ({
      dictationEnabled: resolveDictationEnabled(flags, isDictationEnabled()),
      maxRecordingSeconds: resolveMaxRecordingSeconds(flags),
      recordingLimitSeconds:
        flags === null ? null : resolveMaxRecordingSeconds(flags),
      multiDayHearings: flags?.multi_day_hearings ?? false,
      transcriptAnnouncements: flags?.transcript_announcements ?? false,
      feedbackReports: flags?.feedback_reports ?? false,
      redesignManage: resolveNamedFlag({ named }, "redesign_manage"),
      redesignManageLoaded: redesignKnown,
      redesignManageSettled: redesignKnown || readFailed,
      hearingWorkspace: resolveNamedFlag({ named }, "hearing_workspace"),
      decisionTab: resolveNamedFlag({ named }, "decision_tab"),
      transcriptExport: resolveNamedFlag({ named }, "transcript_export"),
      hearingAssistant: named.hearing_assistant === true,
      templatesRedesign: resolveNamedFlag({ named }, "templates_redesign"),
      templateVersioning: resolveTemplateVersioning({ named }),
      // A read has finished: it succeeded (flags are set, and stay set) or it failed (readFailed
      // is set and never cleared), so this flips once and reload() cannot reset it.
      flagsRead: flags !== null || readFailed,
      named,
      reload,
      pinRedesign,
      redesignJustSaved,
    }),
    [
      flags,
      named,
      redesignKnown,
      readFailed,
      reload,
      pinRedesign,
      redesignJustSaved,
    ]
  );

  return (
    <RuntimeFlagsContext.Provider value={value}>
      {children}
    </RuntimeFlagsContext.Provider>
  );
}

/**
 * `template_versioning` with its prerequisite applied (DIAAT-563, D32): on only while
 * `templates_redesign` is on too. Each is the API's value, else its `NEXT_PUBLIC_` deploy default.
 */
function resolveTemplateVersioning(
  flags: Pick<RuntimeFlags, "named"> | null
): boolean {
  return (
    resolveNamedFlag(flags, "templates_redesign") &&
    resolveNamedFlag(flags, "template_versioning")
  );
}

/** The flags, or the deploy-time default where there is no provider (tests, isolated renders). */
export function useRuntimeFlags(): RuntimeFlagsValue {
  const value = useContext(RuntimeFlagsContext);
  return (
    value ?? {
      dictationEnabled: isDictationEnabled(),
      maxRecordingSeconds: DEFAULT_MAX_RECORDING_SECONDS,
      recordingLimitSeconds: DEFAULT_MAX_RECORDING_SECONDS,
      multiDayHearings: false,
      transcriptAnnouncements: false,
      feedbackReports: false,
      redesignManage: resolveNamedFlag(null, "redesign_manage"),
      // No provider (tests, isolated renders): nothing has been read.
      redesignManageLoaded: false,
      redesignManageSettled: false,
      hearingWorkspace: resolveNamedFlag(null, "hearing_workspace"),
      decisionTab: resolveNamedFlag(null, "decision_tab"),
      transcriptExport: resolveNamedFlag(null, "transcript_export"),
      hearingAssistant: false,
      templatesRedesign: resolveNamedFlag(null, "templates_redesign"),
      templateVersioning: resolveTemplateVersioning(null),
      // No provider: nothing has been read, and nothing will be.
      flagsRead: false,
      named: {},
      reload: async () => undefined,
      pinRedesign: () => undefined,
      redesignJustSaved: null,
    }
  );
}

/** Whether dictation is switched on, by the runtime flag, else the deploy default. */
export function useDictationEnabled(): boolean {
  return useRuntimeFlags().dictationEnabled;
}

/** The longest recording, in seconds, as the API says (4 hours until it has been read). */
export function useMaxRecordingSeconds(): number {
  return useRuntimeFlags().maxRecordingSeconds;
}

/** The longest recording, in seconds, as the API has said, or null until the flags have been read (DIAAT-460). */
export function useRecordingLimitSeconds(): number | null {
  return useRuntimeFlags().recordingLimitSeconds;
}

/** Whether hearings can have days added, deleted one at a time and redated (DIAAT-428). */
export function useMultiDayHearings(): boolean {
  return useRuntimeFlags().multiDayHearings;
}

export function useTranscriptAnnouncements(): boolean {
  return useRuntimeFlags().transcriptAnnouncements;
}

/** Whether a report of a problem, or feedback, can be sent from inside BenchNotes (DIAAT-461). */
export function useFeedbackReports(): boolean {
  return useRuntimeFlags().feedbackReports;
}

/**
 * Whether the hearing workspace replaces the old hearing and record pages (DIAAT-556, SD-12).
 * Off until the flags have been read (check `useFlagsRead()` before redirecting by it), and off
 * when they cannot be, unless `NEXT_PUBLIC_REDESIGN=true`.
 */
export function useHearingWorkspace(): boolean {
  return useRuntimeFlags().hearingWorkspace;
}

/** Whether the workspace has a Decision tab (DIAAT-558, D33). */
export function useDecisionTab(): boolean {
  return useRuntimeFlags().decisionTab;
}

/** Whether a transcript can be exported from the workspace (DIAAT-561). */
export function useTranscriptExport(): boolean {
  return useRuntimeFlags().transcriptExport;
}

/**
 * Whether the Ask about this hearing panel may be shown (DIAAT-532, D14, D15). Off until the flags
 * have been read, when they cannot be, and whenever the API does not say true. Combine it with
 * `useHearingWorkspace()`: the panel is part of the workspace.
 */
export function useHearingAssistant(): boolean {
  return useRuntimeFlags().hearingAssistant;
}

/**
 * Whether live translation is switched on (`live_translation`, Admin > Feature flags): the API's value,
 * else `NEXT_PUBLIC_LIVE_TRANSLATION`, else off. The header reads the same through `useRedesignFlag`.
 */
export function useLiveTranslation(): boolean {
  return useRuntimeFlag("live_translation");
}

/** Whether the redesigned Templates pages in Admin are shown (DIAAT-563, D18). Off until read. */
export function useTemplatesRedesign(): boolean {
  return useRuntimeFlags().templatesRedesign;
}

/** Whether changing a Live template makes a new version in draft (DIAAT-563, D32): needs templates_redesign too. */
export function useTemplateVersioning(): boolean {
  return useRuntimeFlags().templateVersioning;
}

/**
 * Whether the first read of the flags has finished, successfully or not (SD-23). Never goes back
 * to false. False with no provider.
 */
export function useFlagsRead(): boolean {
  return useRuntimeFlags().flagsRead;
}

/**
 * Whether the redesigned Manage area is shown (DIAAT-564), and whether the flags have been read
 * yet. Branch on `enabled` only once `loaded` is true.
 */
export function useRedesignManage(): { enabled: boolean; loaded: boolean } {
  const { redesignManage, redesignManageLoaded } = useRuntimeFlags();
  return { enabled: redesignManage, loaded: redesignManageLoaded };
}

/**
 * A named flag (DIAAT-547, D18): the runtime value from the API once the flags have
 * loaded, else the deploy-time default `NEXT_PUBLIC_<NAME>` (lib/flags/redesign-flags.ts),
 * which also stands whenever they cannot be read, and with no provider (tests). A failed
 * read keeps what was last known. Off for every name when nothing is set anywhere.
 * Not for screens drawn above the provider: use `usePreContextRedesign`.
 */
export function useRuntimeFlag(name: string): boolean {
  return resolveNamedFlag(useRuntimeFlags(), name);
}

/** Whether a per-surface redesign flag is on, for example `useRedesignFlag("redesign_shell")`. */
export const useRedesignFlag = useRuntimeFlag;
