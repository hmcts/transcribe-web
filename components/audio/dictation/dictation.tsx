"use client";

import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AnimatedMicrophone from "@/components/audio/animated-microphone";
import RecordAlertBanner from "@/components/audio/recording/record-alert-banner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useNoSpeechWatchdog } from "@/hooks/use-no-speech-watchdog";
import {
  type TranscriptionSegment,
  useRealtimeTranscription,
} from "@/hooks/use-realtime-transcription";
import { shouldPrepopulateLocalDemoData } from "@/lib/environment";
import { judgeSpeakerLabel } from "@/lib/judge-name";
import { type SectionSwitch, splitBySection } from "@/lib/section-switches";
import { describeSpeechAlert } from "@/lib/speech-alerts";
import { isCapturingSpeech } from "@/lib/speech-session-health";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";
import { useWording } from "@/providers/jurisdiction";
import { useUserSettings } from "@/providers/user-settings";
import TranscriptEditor, { type InterimPart } from "./transcript-editor";
import {
  fitTranscript,
  IAC_SECTIONS,
  type SectionedTranscript,
  type SpeechDemoProps,
  sectionEntries,
  type TranscriptEntry,
  type TranscriptSection,
  transcriptSize,
} from "./types";

// Dummy conversation for local dev - organized by section with 2 messages each
const DEV_SECTIONED_TRANSCRIPT: SectionedTranscript = {
  background: [
    {
      speaker: "Judge",
      text: "Good morning. This is the appeal hearing in the case of Smith versus the Secretary of State. Could I have appearances please?",
      timestamp: new Date(Date.now() - 300000).toLocaleTimeString(),
      timestampMs: Date.now() - 300000,
    },
    {
      speaker: "Counsel",
      text: "Good morning, Your Honour. Sarah Williams appearing on behalf of the appellant.",
      timestamp: new Date(Date.now() - 280000).toLocaleTimeString(),
      timestampMs: Date.now() - 280000,
    },
  ],
  evidence: [
    {
      speaker: "Counsel",
      text: "I would like to draw the court's attention to the medical evidence at tab 3 of the bundle.",
      timestamp: new Date(Date.now() - 200000).toLocaleTimeString(),
      timestampMs: Date.now() - 200000,
    },
    {
      speaker: "Judge",
      text: "Yes, I have read that report. The scarring is described as highly consistent with the account given.",
      timestamp: new Date(Date.now() - 180000).toLocaleTimeString(),
      timestampMs: Date.now() - 180000,
    },
  ],
  facts: [
    {
      speaker: "Judge",
      text: "Having considered all the evidence, I find the appellant's account to be credible.",
      timestamp: new Date(Date.now() - 100000).toLocaleTimeString(),
      timestampMs: Date.now() - 100000,
    },
    {
      speaker: "Judge",
      text: "The appeal is allowed on asylum grounds and on human rights grounds under Article 3.",
      timestamp: new Date(Date.now() - 80000).toLocaleTimeString(),
      timestampMs: Date.now() - 80000,
    },
  ],
};

const EMPTY_SECTIONED_TRANSCRIPT: SectionedTranscript = {
  background: [],
  evidence: [],
  facts: [],
};

const DEFAULT_SPEAKER_NAME = "Judge";
// DIAAT-417: the utterance being said, and for each switch made while saying it, how
// much of its text was said in the section before (``section``). Speech delivers text
// after it is said, so a switch's ``upTo`` follows the text while the audio results
// cover ends before the switch (``at``); the first result covering more settles it.
interface LiveUtterance {
  id: string;
  speaker: string;
  text: string;
  splits: {
    section: TranscriptSection;
    at: number;
    upTo: number;
    settled: boolean;
  }[];
}

/**
 * DIAAT-417: an utterance first heard after switches made while it was being said:
 * those switches, from the audio Speech says it covers. A switch after all it covers
 * waits for more; one within it splits its text by time, as near as can be told.
 */
function splitsSince(
  segment: TranscriptionSegment,
  switches: readonly SectionSwitch[],
  first: TranscriptSection
): LiveUtterance["splits"] {
  const { heardFromMs: from, heardUntilMs: until, text } = segment;
  if (from === undefined || until === undefined) return [];
  return switches.flatMap((change, i): LiveUtterance["splits"] => {
    if (change.at <= from) return [];
    const section = (
      i > 0 ? switches[i - 1].section : first
    ) as TranscriptSection;
    if (until <= change.at) {
      return [{ section, at: change.at, upTo: text.length, settled: false }];
    }
    const share = until > from ? (change.at - from) / (until - from) : 0;
    return [
      {
        section,
        at: change.at,
        upTo: atWordStart(text, Math.round(share * text.length)),
        settled: true,
      },
    ];
  });
}

/** ``upTo`` moved back to the start of a word it would cut through. */
function atWordStart(text: string, upTo: number): number {
  let at = Math.min(upTo, text.length);
  while (
    at > 0 &&
    at < text.length &&
    /\S/.test(text[at - 1]) &&
    /\S/.test(text[at])
  )
    at--;
  return at;
}

const formatTimestamp = () => {
  return new Date().toLocaleTimeString();
};

export default function LiveDictation({
  className = "",
  initialTranscript,
  onExit,
  headerSubtitle,
  recordingActive,
  onToggleRecording,
  activeSection: controlledActiveSection,
  onActiveSectionChange,
  showRecordingControls = true,
  showSectionTabs = true,
  showSectionNames = true,
  embedded = false,
  onTranscriptChange,
  initialSectionedTranscript,
  onSpeechSessionChange,
  sections = IAC_SECTIONS,
  visibleSection,
  reflow = false,
}: SpeechDemoProps) {
  const wording = useWording();
  const { user } = useUserSettings();
  const { segments, error, session, connect, disconnect } =
    useRealtimeTranscription();
  // `isListening` drives every "we are recording you" affordance, so it is
  // derived from session health rather than from the raw SDK connection state.
  // A session in a reconnect loop reports `connected` between every collapse
  // (DIAAT-297) and must never be allowed to present as recording.
  const isCapturing = isCapturingSpeech(session.health);
  const isListening = isCapturing;
  /** The user has asked for a session, whatever state it is actually in. */
  const isSessionRequested = session.health !== "idle";
  // The name the judge saved (Your details), else "Judge" and the one from their email.
  const defaultSpeakerName = useMemo(
    () =>
      judgeSpeakerLabel(
        { email: user?.email ?? "", preferred_name: user?.preferred_name },
        DEFAULT_SPEAKER_NAME
      ),
    [user?.email, user?.preferred_name]
  );
  // Sectioned transcript state
  const [sectionedTranscript, setSectionedTranscript] =
    useState<SectionedTranscript>(() => {
      if (initialSectionedTranscript) return initialSectionedTranscript;
      if (initialTranscript && initialTranscript.length > 0)
        return { background: initialTranscript, evidence: [], facts: [] };
      if (shouldPrepopulateLocalDemoData()) return DEV_SECTIONED_TRANSCRIPT;
      return EMPTY_SECTIONED_TRANSCRIPT;
    });
  // Current active section for new messages
  const [internalActiveSection, setInternalActiveSection] =
    useState<TranscriptSection>("background");
  const activeSection = controlledActiveSection ?? internalActiveSection;
  const [interimText, setInterimText] = useState<string>("");
  // Track which section the current interim speech will be saved to (synced from messageStartSectionRef)
  const [interimTargetSection, setInterimTargetSection] =
    useState<TranscriptSection | null>(null);
  // DIAAT-417: of what is being said, the parts said before the judge switched
  // section, shown under the sections they were said in until Speech finishes it.
  const [interimEarlier, setInterimEarlier] = useState<InterimPart[]>([]);
  const speakerLabelMapRef = useRef<Record<string, string>>({});
  const sessionSpeakerNameRef = useRef<string>(DEFAULT_SPEAKER_NAME);
  // Ref to track active section for use in speech callbacks (avoids stale closure)
  const activeSectionRef = useRef<TranscriptSection>(activeSection);
  // Ref to track which section a message started recording in
  const messageStartSectionRef = useRef<TranscriptSection | null>(null);
  // Track already-finalized realtime segments to avoid duplicate appends.
  const processedFinalSegmentIdsRef = useRef<Set<string>>(new Set());
  // The section each segment's interim speech started in: where a final without
  // Speech's timing goes, as before DIAAT-417.
  const segmentSectionMapRef = useRef<Record<string, TranscriptSection>>({});
  // DIAAT-417: the sections the judge chose, and when, so speech is split where they
  // switched; and the section chosen before any of them.
  const sectionSwitchesRef = useRef<SectionSwitch[]>([]);
  const firstSectionRef = useRef<TranscriptSection>(activeSection);
  // The utterance being said, and how much of its text had been heard at each switch
  // made while saying it.
  const liveUtteranceRef = useRef<LiveUtterance | null>(null);
  const previousIsCapturingRef = useRef(false);
  const shouldRenderHeader = Boolean(onExit || headerSubtitle);

  /** The in-progress line: what was said before each switch under the section it was
   * said in, and the rest under the section now chosen. */
  const showLiveUtterance = useCallback((live: LiveUtterance) => {
    let from = 0;
    const earlier: InterimPart[] = [];
    for (const split of live.splits) {
      const text = live.text.slice(from, split.upTo).trim();
      if (text) earlier.push({ section: split.section, text });
      from = Math.max(from, split.upTo);
    }
    setInterimEarlier(earlier);
    setInterimTargetSection(activeSectionRef.current);
    setInterimText(`${live.speaker}: ${live.text.slice(from).trim()}`);
  }, []);

  const clearLiveUtterance = useCallback(() => {
    liveUtteranceRef.current = null;
    setInterimEarlier([]);
    setInterimTargetSection(null);
    setInterimText("");
  }, []);

  // Keep the ref in sync with state
  useEffect(() => {
    const previous = activeSectionRef.current;
    activeSectionRef.current = activeSection;
    if (previous === activeSection) return;
    sectionSwitchesRef.current.push({ at: Date.now(), section: activeSection });
    const live = liveUtteranceRef.current;
    if (live) {
      // What was heard so far was said in the previous section; what follows goes
      // to this one, and shows there as Speech delivers it.
      live.splits.push({
        section: previous,
        at: Date.now(),
        upTo: live.text.length,
        settled: false,
      });
      showLiveUtterance(live);
    }
  }, [activeSection, showLiveUtterance]);

  // Notify parent whenever transcript changes
  useEffect(() => {
    onTranscriptChange?.(sectionedTranscript);
  }, [sectionedTranscript, onTranscriptChange]);

  const mapSpeakerLabel = useCallback((rawSpeakerId?: string) => {
    const incomingId = rawSpeakerId?.trim() || "Unknown";

    // Reuse existing mapping if we've seen this speaker ID before.
    if (speakerLabelMapRef.current[incomingId]) {
      return speakerLabelMapRef.current[incomingId];
    }

    speakerLabelMapRef.current[incomingId] = sessionSpeakerNameRef.current;
    return sessionSpeakerNameRef.current;
  }, []);

  const startContinuousRecognition = useCallback(() => {
    // The hook owns reconnection once a session exists. Anything other than
    // "idle" means it is already connecting, connected, or retrying, and
    // starting again from here would race it â€” that render-effect restart loop
    // is what produced 37 sessions in 44 minutes (DIAAT-297).
    if (isSessionRequested) return;
    speakerLabelMapRef.current = {};
    sessionSpeakerNameRef.current = defaultSpeakerName;
    messageStartSectionRef.current = null;
    processedFinalSegmentIdsRef.current.clear();
    segmentSectionMapRef.current = {};
    clearLiveUtterance();
    connect().catch((connectError) => {
      console.error("Exception in startContinuousRecognition:", connectError);
      toast.error(
        connectError instanceof Error
          ? connectError.message
          : "Failed to start transcription."
      );
    });
  }, [connect, defaultSpeakerName, isSessionRequested, clearLiveUtterance]);

  const stopContinuousRecognition = useCallback(() => {
    messageStartSectionRef.current = null;
    clearLiveUtterance();
    disconnect();
  }, [disconnect, clearLiveUtterance]);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  // DIAAT-297: `error` used to be surfaced here with `toast.error(error)`. A
  // toast auto-dismisses, so a judge speaking to a courtroom never saw it, and
  // a collapsing session re-raised the same string until it was deduplicated
  // into invisibility. The error is now logged for diagnostics and reported
  // through the persistent banner below instead.
  useEffect(() => {
    if (!error) return;
    console.error("[speech] session error:", error);
  }, [error]);

  const totalTranscriptEntries = transcriptSize(sectionedTranscript);
  // DIAAT-416: shown in the page's sections; anything kept under another joins the first.
  const shownTranscript = useMemo(
    () => fitTranscript(sectionedTranscript, sections),
    [sectionedTranscript, sections]
  );
  const shownTranscriptRef = useRef(shownTranscript);
  shownTranscriptRef.current = shownTranscript;

  // An embedder that takes the transcript (the record page) saves its work
  // before a switch itself. Standalone, nothing here is saved, so a switch
  // would lose it.
  const ownsUnsavedWork = onTranscriptChange === undefined;
  useJurisdictionSwitchGuard({
    busy: false,
    unsaved:
      ownsUnsavedWork && (isSessionRequested || totalTranscriptEntries > 0),
  });

  const entriesAtSessionStartRef = useRef<number | null>(null);
  const [hasCapturedSpeech, setHasCapturedSpeech] = useState(false);

  // "Captured anything" is measured from the point recording started, not from
  // an empty transcript â€” otherwise a restored draft would mask a dead session
  // and the no-speech watchdog would never arm.
  useEffect(() => {
    if (!isSessionRequested) {
      entriesAtSessionStartRef.current = null;
      setHasCapturedSpeech(false);
      return;
    }
    if (entriesAtSessionStartRef.current === null) {
      entriesAtSessionStartRef.current = totalTranscriptEntries;
    }
    if (totalTranscriptEntries > entriesAtSessionStartRef.current) {
      setHasCapturedSpeech(true);
    }
  }, [isSessionRequested, totalTranscriptEntries]);

  const { shouldWarn: noSpeechWarning, thresholdMs: noSpeechThresholdMs } =
    useNoSpeechWatchdog({
      active: isSessionRequested,
      hasCapturedSpeech,
    });

  const [resumedNoticeDismissed, setResumedNoticeDismissed] = useState(false);
  useEffect(() => {
    if (!isSessionRequested) setResumedNoticeDismissed(false);
  }, [isSessionRequested]);
  const dismissAlert = useCallback(() => setResumedNoticeDismissed(true), []);

  const speechAlert = useMemo(() => {
    const alert = describeSpeechAlert({
      health: session.health,
      totalCollapses: session.totalCollapses,
      hasCapturedSpeech,
      noSpeechWarning,
      noSpeechThresholdSeconds: Math.round(noSpeechThresholdMs / 1000),
      speechLostGuidance: wording("alerts.speech_lost_guidance"),
    });
    if (alert?.kind === "speech-interrupted" && resumedNoticeDismissed) {
      return null;
    }
    return alert;
  }, [
    session.health,
    session.totalCollapses,
    hasCapturedSpeech,
    noSpeechWarning,
    noSpeechThresholdMs,
    resumedNoticeDismissed,
    wording,
  ]);

  // Detection lives here, in the one component that owns both the SDK session
  // and the transcript. An embedder gets the finished verdict rather than
  // re-deriving it â€” running the watchdog twice would double-report it.
  useEffect(() => {
    onSpeechSessionChange?.({
      session,
      alert: speechAlert,
      isCapturing,
      dismissAlert,
    });
  }, [onSpeechSessionChange, session, speechAlert, isCapturing, dismissAlert]);

  // When an embedder is listening it renders the banner itself, in a location
  // where it cannot be scrolled out of view.
  const speechAlertBanner = onSpeechSessionChange ? null : (
    <RecordAlertBanner alert={speechAlert} onDismiss={dismissAlert} />
  );

  useEffect(() => {
    if (segments.length === 0) return;

    const latestSegment = segments[segments.length - 1];

    for (const segment of segments) {
      if (!segmentSectionMapRef.current[segment.id]) {
        const startSection = activeSectionRef.current;
        segmentSectionMapRef.current[segment.id] = startSection;
      }

      const targetSection: TranscriptSection =
        segmentSectionMapRef.current[segment.id] ?? activeSectionRef.current;
      const incomingId = segment.speaker?.trim() || "Unknown";

      if (!segment.isFinal) {
        if (segment.id === latestSegment.id) {
          messageStartSectionRef.current = targetSection;
          const live: LiveUtterance =
            liveUtteranceRef.current?.id === segment.id
              ? liveUtteranceRef.current
              : {
                  id: segment.id,
                  speaker: "",
                  text: "",
                  splits: splitsSince(
                    segment,
                    sectionSwitchesRef.current,
                    firstSectionRef.current
                  ),
                };
          live.speaker = mapSpeakerLabel(incomingId);
          live.text = segment.text;
          for (const split of live.splits) {
            if (split.settled) continue;
            const heardUntil = segment.heardUntilMs;
            if (heardUntil !== undefined && heardUntil <= split.at) {
              // All of it was said before the switch.
              split.upTo = segment.text.length;
            } else {
              split.settled = true;
              split.upTo = atWordStart(segment.text, split.upTo);
            }
          }
          liveUtteranceRef.current = live;
          showLiveUtterance(live);
        }
        continue;
      }

      if (processedFinalSegmentIdsRef.current.has(segment.id)) {
        continue;
      }
      processedFinalSegmentIdsRef.current.add(segment.id);

      const text = segment.text.trim();
      if (!text) {
        delete segmentSectionMapRef.current[segment.id];
        continue;
      }

      const speakerLabel = mapSpeakerLabel(incomingId);

      const now = Date.now();
      const timestamp = formatTimestamp();
      // DIAAT-417: split where the judge switched section while saying it; without
      // Speech's timing, all of it where it started, as before.
      const parts = segment.timing
        ? splitBySection(
            text,
            segment.timing,
            firstSectionRef.current,
            sectionSwitchesRef.current
          )
        : [{ section: targetSection, text }];

      setSectionedTranscript((prev: SectionedTranscript) => {
        let next = prev;
        for (const part of parts) {
          const section = part.section as TranscriptSection;
          const entry: TranscriptEntry = {
            speaker: speakerLabel,
            text: part.text,
            timestamp,
            timestampMs: now,
          };
          next = {
            ...next,
            [section]: [...sectionEntries(next, section), entry],
          };
        }
        return next;
      });

      delete segmentSectionMapRef.current[segment.id];

      if (segment.id === latestSegment.id) {
        messageStartSectionRef.current = null;
        clearLiveUtterance();
      }
    }
  }, [segments, mapSpeakerLabel, showLiveUtterance, clearLiveUtterance]);

  // Drop the in-flight interim line as soon as capture stops for any reason.
  // Keyed on capture rather than on the raw connection status so a collapsed
  // session does not leave a half-spoken sentence on screen looking live.
  useEffect(() => {
    if (previousIsCapturingRef.current && !isCapturing) {
      messageStartSectionRef.current = null;
      clearLiveUtterance();
    }

    previousIsCapturingRef.current = isCapturing;
  }, [isCapturing, clearLiveUtterance]);

  // The editor is shown the transcript in the page's sections (shownTranscript):
  // only the sections it changed are written back. What is kept under a section
  // not on the page stays there unless the first section, where it is shown, is
  // edited, which then takes it in.
  const handleTranscriptUpdate = useCallback(
    (updatedTranscript: SectionedTranscript) => {
      const shown = shownTranscriptRef.current;
      const first = sections[0].key;
      setSectionedTranscript((previous) => {
        const next: SectionedTranscript = { ...previous };
        for (const { key } of sections) {
          if (updatedTranscript[key] === shown[key]) continue;
          next[key] = updatedTranscript[key] ?? [];
          if (key === first) {
            for (const other of Object.keys(next)) {
              if (!sections.some((section) => section.key === other)) {
                delete next[other];
              }
            }
          }
        }
        return next;
      });
    },
    [sections]
  );

  // Handle section tab change
  const handleSectionChange = useCallback(
    (section: string) => {
      const nextSection = section as TranscriptSection;
      if (controlledActiveSection === undefined) {
        setInternalActiveSection(nextSection);
      }
      onActiveSectionChange?.(nextSection);
    },
    [controlledActiveSection, onActiveSectionChange]
  );

  const handleMicButtonClick = useCallback(() => {
    if (onToggleRecording) {
      onToggleRecording();
      return;
    }

    // Pause must stay available while a session is unhealthy â€” that is exactly
    // when the user most needs to stop it.
    if (isSessionRequested) {
      stopContinuousRecognition();
    } else {
      startContinuousRecognition();
    }
  }, [
    isSessionRequested,
    onToggleRecording,
    startContinuousRecognition,
    stopContinuousRecognition,
  ]);

  useEffect(() => {
    if (recordingActive === undefined) return;

    if (recordingActive && !isSessionRequested) {
      startContinuousRecognition();
      return;
    }

    if (!recordingActive && isSessionRequested) {
      stopContinuousRecognition();
    }
  }, [
    isSessionRequested,
    recordingActive,
    startContinuousRecognition,
    stopContinuousRecognition,
  ]);

  const transcriptSectionPadding = shouldRenderHeader ? "py-4" : "py-8";

  if (embedded) {
    return (
      <div className={cn("min-h-0 w-full", className)}>
        <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
          {speechAlertBanner}
          <div className={`min-h-0 flex-1 ${transcriptSectionPadding}`}>
            <TranscriptEditor
              sectionedTranscript={shownTranscript}
              sections={sections}
              activeSection={activeSection}
              interimTargetSection={interimTargetSection}
              interimText={interimText}
              interimEarlier={interimEarlier}
              isListening={isListening}
              onTranscriptUpdate={handleTranscriptUpdate}
              showSectionNames={showSectionNames}
              visibleSection={visibleSection}
              reflow={reflow}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full w-full justify-center overflow-hidden",
        className
      )}
    >
      <div className="flex h-full w-full max-w-[1280px] min-w-0">
        {/* Main Content - Transcript */}
        <div className="relative h-full min-w-0 flex-1 bg-white dark:bg-neutral-950">
          <div className="flex h-full w-full min-w-0 flex-col overflow-hidden px-4 py-6 sm:px-6">
            {speechAlertBanner && (
              <div className="-mx-4 -mt-6 mb-4 sm:-mx-6">
                {speechAlertBanner}
              </div>
            )}
            <div className="flex-1 overflow-y-auto mb-2">
              <div className={`h-full ${transcriptSectionPadding}`}>
                <TranscriptEditor
                  sectionedTranscript={shownTranscript}
                  sections={sections}
                  activeSection={activeSection}
                  interimTargetSection={interimTargetSection}
                  interimText={interimText}
                  interimEarlier={interimEarlier}
                  isListening={isListening}
                  onTranscriptUpdate={handleTranscriptUpdate}
                  showSectionNames={showSectionNames}
                  visibleSection={visibleSection}
                />
              </div>
            </div>

            <Separator className="mb-6" />

            <div className="flex w-full flex-wrap items-center gap-3 sm:gap-4 min-[960px]:flex-nowrap">
              <div className="flex w-full items-center justify-between gap-3 min-[960px]:w-auto min-[960px]:justify-start min-[960px]:gap-4">
                {showRecordingControls && (
                  <div className="ml-auto flex items-center gap-3 sm:ml-0">
                    {/* Mic icon */}
                    <div className="flex size-8 shrink-0 items-center justify-center">
                      <AnimatedMicrophone size={32} isActive={isListening} />
                    </div>

                    {/* Start/Pause button */}
                    <Button
                      onClick={handleMicButtonClick}
                      // Only the very first connect blocks the control. Pause
                      // must stay reachable while a session is unhealthy â€”
                      // that is when the user most needs to stop it.
                      disabled={session.health === "starting"}
                      variant="outline"
                      size="lg"
                      className="w-min shrink-0 border-neutral-200 bg-white hover:bg-neutral-100 hover:border-neutral-200 dark:border-neutral-700 dark:bg-neutral-700 dark:hover:border-neutral-900 dark:hover:bg-neutral-900 [&>svg]:text-neutral-900 dark:[&>svg]:text-neutral-100"
                    >
                      {isSessionRequested ? (
                        <Pause className="size-4" />
                      ) : (
                        <Play className="size-4" />
                      )}
                      <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                        {session.health === "starting"
                          ? "Preparing..."
                          : isSessionRequested
                            ? "Pause recording"
                            : "Start recording"}
                      </span>
                    </Button>
                  </div>
                )}
              </div>

              {/* Section Tabs */}
              {showSectionTabs && (
                <Tabs
                  value={activeSection}
                  onValueChange={handleSectionChange}
                  className="order-3 w-full min-[960px]:order-none min-[960px]:ml-auto min-[960px]:w-auto"
                >
                  <TabsList className="inline-flex h-11 w-full overflow-hidden rounded-md border-2 border-neutral-200 bg-neutral-100 px-0 dark:border-neutral-800 dark:bg-neutral-700 min-[960px]:w-auto">
                    {sections.map(({ key: section, ...config }) => {
                      const count = sectionEntries(
                        shownTranscript,
                        section
                      ).length;
                      return (
                        <TabsTrigger
                          key={section}
                          value={section}
                          className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-none px-3 py-2.5 text-xs hover:bg-neutral-200 dark:hover:bg-neutral-900 sm:px-4 sm:text-sm min-[960px]:w-40 min-[960px]:flex-none"
                        >
                          <span
                            className={cn(
                              "size-2 rounded-full",
                              config.color,
                              activeSection === section
                                ? "animate-pulse"
                                : "opacity-60"
                            )}
                          />
                          <span className="truncate font-medium">
                            {config.label}
                          </span>
                          {count > 0 && (
                            <span className="ml-0.5 rounded-full bg-neutral-300 dark:bg-neutral-600 px-1.5 py-0.5 text-xs">
                              {count}
                            </span>
                          )}
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>
                </Tabs>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
