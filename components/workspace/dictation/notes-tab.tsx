"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SpeechDemo } from "@/components/audio/dictation";
import {
  BOX_KEY_PREFIX,
  type SectionedTranscript,
  sectionEntries,
} from "@/components/audio/dictation/types";
import { announce } from "@/lib/announce";
import cn from "@/lib/utils";
import { MyNotes } from "./my-notes";
import { SectionNav, type SectionNavItem } from "./section-nav";
import type { Dictation } from "./use-dictation";

type NotesView = "dictation" | "mine";

const SEGMENT_CLASS =
  // The chosen view has a 2 px border as well as the tint and shadow (1.4.11: the tint alone is 1.05:1);
  // every segment has a transparent one, so choosing does not move the text.
  "inline-flex min-h-10 items-center justify-center rounded-md border-2 border-transparent px-4 text-sm font-medium hover:bg-background/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:border-[color:var(--bn-accent-text,currentColor)] aria-pressed:bg-background aria-pressed:shadow-sm";

/** The digit an `Alt+<digit>` key press names (1 to 9), or null. By `code`, so Option on a Mac works. */
export function altDigit(event: KeyboardEvent): number | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  const match = /^Digit([1-9])$/.exec(event.code);
  return match ? Number(match[1]) : null;
}

/**
 * The body of the Notes tab on `/hearing/current` (DIAAT-547, workspace-13): Dictation and My
 * notes, the template's sections with their word counts, and Alt+1 to Alt+9.
 *
 * It only draws and chooses: the dictation, its speech session and the notes are the hook's,
 * kept above the tabs (SD-22). So it stays mounted while Details is on show, and so does each
 * view here (the speech session lives in the Dictation view), and it listens for Alt+<n> only
 * while Notes is the tab on show.
 */
export function NotesTab({
  dictation,
  section,
  visible,
}: {
  dictation: Dictation;
  /** The section tag in the address (`/notes/<tag>`). An unknown one leaves the first. */
  section?: string;
  /** Notes is the tab on show. */
  visible: boolean;
}) {
  const {
    dictationSections,
    hasSectionChoice,
    notPrinted,
    sectionWordCounts,
    activeSection,
    setActiveSection,
    isCapturingSpeechNow,
    templateName,
    recordingModeDescription,
    isRecordingActive,
    speechDemoKey,
    restoredTranscript,
    setSectionedTranscript,
    setSpeechReport,
    notesEditorKey,
    editorContent,
    setEditorContent,
    handleCitationClick,
    storeKind,
  } = dictation;

  const [view, setView] = useState<NotesView>("dictation");
  const [viewedNotPrintedKey, setViewedNotPrintedKey] = useState<string | null>(
    null
  );
  // A "Not printed" section that is gone (its text was deleted) is no longer being read.
  const viewedNotPrinted =
    notPrinted.find((s) => s.key === viewedNotPrintedKey) ?? null;
  const active =
    dictationSections.find((s) => s.key === activeSection) ??
    dictationSections[0];
  const shown = viewedNotPrinted ?? active;

  const chooseSection = useCallback(
    (key: string) => {
      setViewedNotPrintedKey(null);
      setActiveSection(key);
    },
    [setActiveSection]
  );

  // The section in the address (`/notes/<tag>`) opens, once, when it is one the template has;
  // the templates may load after the page does, so it waits for them. Not one: nothing changes.
  // It is done when the section is seen to be the one dictated into, not when asked for: the
  // dictation sets the first section when the template's sections arrive, and that comes after.
  const appliedSection = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!section || appliedSection.current === section) return;
    const wanted = dictationSections.find(
      (s) => s.key === `${BOX_KEY_PREFIX}${section}`
    );
    if (!wanted) return;
    setView("dictation");
    if (activeSection === wanted.key) {
      appliedSection.current = section;
      return;
    }
    chooseSection(wanted.key);
  }, [section, dictationSections, activeSection, chooseSection]);

  // Alt+1 to Alt+9 (SD-17) choose a section, while typing and while recording: focus stays where
  // it is, the record control or the editor. Not in the Ask panel, which has its own keys.
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const digit = altDigit(event);
      if (digit === null) return;
      if (event.target instanceof Element && event.target.closest("#ask-panel"))
        return;
      const chosen = dictationSections[digit - 1];
      if (!chosen) return;
      event.preventDefault();
      chooseSection(chosen.key);
      announce(`Dictating into ${chosen.label}`);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [visible, dictationSections, chooseSection]);

  // The text just confirmed is said once, not each interim word (the interim words are hidden
  // from a screen reader): when a section has one more entry than before, in the section shown.
  const entryCounts = useRef<Record<string, number> | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new speech component starts again
  useEffect(() => {
    entryCounts.current = null;
  }, [speechDemoKey]);
  const shownKey = useRef(shown.key);
  shownKey.current = shown.key;
  const onTranscriptChange = useCallback(
    (transcript: SectionedTranscript) => {
      setSectionedTranscript(transcript);
      const before = entryCounts.current;
      const counts: Record<string, number> = {};
      for (const key of Object.keys(transcript)) {
        counts[key] = sectionEntries(transcript, key).length;
      }
      entryCounts.current = counts;
      if (before === null) return;
      const key = shownKey.current;
      const entries = sectionEntries(transcript, key);
      if (entries.length > (before[key] ?? 0)) {
        announce(entries[entries.length - 1].text);
      }
    },
    [setSectionedTranscript]
  );

  const navSections = useMemo<SectionNavItem[]>(
    () =>
      dictationSections.map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        words: sectionWordCounts[s.key] ?? 0,
      })),
    [dictationSections, sectionWordCounts]
  );
  const navNotPrinted = useMemo<SectionNavItem[]>(
    () =>
      notPrinted.map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        words: sectionWordCounts[s.key] ?? 0,
      })),
    [notPrinted, sectionWordCounts]
  );
  // The speech component keeps every section, the printed ones and the others, so none is lost
  // from what it holds (and what is edited or deleted in the one on show is saved as before).
  const allSections = useMemo(
    () => [...dictationSections, ...notPrinted],
    [dictationSections, notPrinted]
  );
  const showNav = hasSectionChoice || notPrinted.length > 0;
  // With one section there is nothing to name (its IAC name, "Background", would mean nothing).
  const named = hasSectionChoice || viewedNotPrinted !== null;
  const headingText = named ? shown.label : "Dictation";
  const isRecordingHere = isCapturingSpeechNow && viewedNotPrinted === null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Show"
          className="inline-flex rounded-lg border bg-muted p-1"
        >
          <button
            type="button"
            aria-pressed={view === "dictation"}
            onClick={() => setView("dictation")}
            className={SEGMENT_CLASS}
          >
            Dictation
          </button>
          <button
            type="button"
            aria-pressed={view === "mine"}
            onClick={() => setView("mine")}
            className={SEGMENT_CLASS}
          >
            My notes
          </button>
        </div>
        <p className="text-xs text-muted-foreground">
          {view === "mine"
            ? "Your notes are added after the last dictated section."
            : templateName
              ? "Printed in the decision, in the matching section."
              : "Copy this into your own document."}
        </p>
      </div>

      {/* Both views stay mounted: the speech session is the Dictation view's (SD-22). */}
      <div
        hidden={view !== "dictation"}
        className="grid grid-cols-[minmax(0,1fr)] gap-5 min-[761px]:grid-cols-[220px_minmax(0,1fr)] min-[761px]:items-start"
      >
        {showNav ? (
          <div className="min-w-0 min-[761px]:sticky min-[761px]:top-[calc(6rem_+_var(--record-alert-h,0px))]">
            <SectionNav
              sections={navSections}
              activeKey={active.key}
              isRecording={isCapturingSpeechNow}
              onSelect={chooseSection}
              notPrinted={navNotPrinted}
              viewedNotPrintedKey={viewedNotPrinted?.key ?? null}
              onSelectNotPrinted={setViewedNotPrintedKey}
              templateName={templateName}
            />
          </div>
        ) : null}
        <div className={cn("min-w-0", !showNav && "min-[761px]:col-span-2")}>
          <div className="flex flex-col gap-3 rounded-xl border bg-background p-4 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="flex items-center gap-2.5 text-lg font-semibold">
                <span
                  aria-hidden="true"
                  className={cn("size-2.5 shrink-0 rounded-[3px]", shown.color)}
                />
                {headingText}
              </h2>
              {isRecordingHere ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
                  />
                  Recording into this section
                </span>
              ) : null}
              {viewedNotPrinted ? (
                <span className="rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  Not printed
                </span>
              ) : null}
            </div>
            {viewedNotPrinted ? (
              <p className="text-sm text-muted-foreground">
                {templateName
                  ? `This section is not in the ${templateName} template, so it is kept here and not printed. `
                  : "This section is kept here and not printed. "}
                {isRecordingActive
                  ? `Recording continues into ${active.label}: choose it in the list to see it.`
                  : "Choose a section in the list to dictate."}
              </p>
            ) : null}
            <div
              role="group"
              aria-label={named ? `${shown.label} dictation` : "Dictation"}
              className="flex h-[60vh] min-h-64 flex-col overflow-hidden"
            >
              <SpeechDemo
                key={speechDemoKey}
                initialTranscript={[]}
                initialSectionedTranscript={restoredTranscript}
                headerSubtitle={recordingModeDescription}
                recordingActive={isRecordingActive}
                activeSection={active.key}
                onActiveSectionChange={chooseSection}
                onTranscriptChange={onTranscriptChange}
                onSpeechSessionChange={setSpeechReport}
                showRecordingControls={false}
                showSectionTabs={false}
                showSectionNames={false}
                sections={allSections}
                visibleSection={shown.key}
                embedded
                reflow
                className="min-h-0 flex-1"
              />
            </div>
          </div>
          {storeKind === "hearing" ? (
            // PROPOSED COPY (not product-approved). A hearing's own store has no 24-hour rule, and no
            // period may be stated before D38 (BD-workspace-26-2): so no time is named.
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Your transcript, hearing details and notes are saved automatically
              with this hearing.
            </p>
          ) : (
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Your transcript, hearing details and notes are saved automatically
              and can be restored within 24 hours if you leave this page.
            </p>
          )}
        </div>
      </div>

      <div hidden={view !== "mine"} className="max-w-3xl">
        <MyNotes
          editorKey={notesEditorKey}
          content={editorContent}
          onChange={setEditorContent}
          onCitationClick={handleCitationClick}
        />
      </div>
    </div>
  );
}
