"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  History,
  Megaphone,
  Pencil,
  RotateCcw,
  UserPen,
  X,
} from "lucide-react";
import {
  type ComponentPropsWithRef,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { LowConfidencePopup } from "@/components/recording/transcript/low-confidence-popup";
import { LowConfidenceResolveMenu } from "@/components/recording/transcript/low-confidence-resolve-menu";
import { Button } from "@/components/recording/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useFocusBackAfterFailure } from "@/hooks/use-focus-back-after-failure";
import { diagnoseLowConfidenceWord } from "@/lib/recording/alternatives";
import { confidencePercent, formatTime } from "@/lib/recording/mock-data";
import { historyKindLabel } from "@/lib/recording/modification-history";
import type {
  NBestCandidate,
  TranscriptSegment as TranscriptSegmentType,
} from "@/lib/recording/types";
import { cn } from "@/lib/recording/utils";
import {
  alignWordsToDisplayTokens,
  type DisplayToken,
  displayRangeForWordRange,
} from "@/lib/recording/word-alignment";

// Kept in sync with the backend's DEFAULT_CONFIDENCE_THRESHOLD
// (transcription_svc/audio/accuracy.py). Azure's per-word confidence often
// sits in the high 70s/low 80s for correctly-recognised but short/common
// words, purely from acoustic/language-model uncertainty rather than a real
// error — highlighting at 0.85 buried genuine issues in that noise. 0.65
// keeps highlighting meaningful without overwhelming reviewers (DIAAT-235).
const LOW_CONFIDENCE_THRESHOLD = 0.65;

type WordList = NonNullable<TranscriptSegmentType["words"]>;
type WordCorrectionList = NonNullable<TranscriptSegmentType["wordCorrections"]>;

// Runs are expressed in DISPLAY TOKEN indices (positions in the
// alignWordsToDisplayTokens() output) — never in the underlying lexical
// `words` array indices, since what's rendered is the properly-formatted
// phrase text, not the raw per-word recognition tokens. Corrections are
// still submitted to the backend in lexical indices (wordStart/wordEnd),
// since that's what the original words array — and any existing
// WordCorrection this run came from — are keyed on.
interface OriginalRun {
  kind: "original";
  start: number; // inclusive, display token index
  end: number; // inclusive, display token index
  lowConfidence: boolean;
}

interface CorrectedRun {
  kind: "corrected";
  start: number; // inclusive, display token index
  end: number; // inclusive, display token index
  text: string;
  wordStart: number; // the underlying WordCorrection's own lexical range —
  wordEnd: number; // used to re-edit the exact same correction.
}

type Run = OriginalRun | CorrectedRun;

// Groups tokens[from..to] (inclusive) into runs of consecutive
// below/above-threshold confidence. When `suppressHighlighting` is set
// (the segment has been accepted via the "accept all" action), every run
// renders as if above-threshold — clearing the low-confidence highlighting
// without touching the underlying text or per-word confidence data.
function groupByConfidence(
  tokens: DisplayToken[],
  from: number,
  to: number,
  threshold: number,
  suppressHighlighting = false
): OriginalRun[] {
  const runs: OriginalRun[] = [];
  for (let i = from; i <= to; i++) {
    const lowConfidence =
      !suppressHighlighting && tokens[i].confidence < threshold;
    const last = runs[runs.length - 1];
    if (last && last.lowConfidence === lowConfidence) {
      last.end = i;
    } else {
      runs.push({ kind: "original", start: i, end: i, lowConfidence });
    }
  }
  return runs;
}

// Splices active word_corrections (given in lexical word indices) into the
// display-token stream, so untouched tokens keep rendering with their own
// confidence/timing while corrected ranges render as a single replacement.
interface CorrectionRange {
  start: number; // display token index
  end: number; // display token index
  text: string;
  wordStart: number;
  wordEnd: number;
}

// Corrections are non-overlapping in *lexical* word indices (enforced by
// the backend), but a single display token can span many lexical words —
// so two otherwise-disjoint corrections can still map onto the same
// display-token range. Merge those into one, rather than rendering
// duplicate/overlapping corrected spans for the same tokens. Merely
// touching (adjacent, non-overlapping) ranges are left as separate runs —
// two adjacent corrected spans render fine and aren't a correctness issue.
function mergeOverlappingCorrectionRanges(
  ranges: CorrectionRange[]
): CorrectionRange[] {
  // Secondary sort on wordStart: when multiple corrections map onto the
  // same display-token start (coarse tokenisation), the backend's
  // word_corrections array isn't guaranteed to already be in lexical
  // order, so relying on array order alone could merge "Y X" instead of
  // "X Y".
  const sorted = [...ranges].sort(
    (a, b) => a.start - b.start || a.wordStart - b.wordStart
  );
  const merged: CorrectionRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
      last.wordStart = Math.min(last.wordStart, r.wordStart);
      last.wordEnd = Math.max(last.wordEnd, r.wordEnd);
      last.text = `${last.text} ${r.text}`;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

function buildRuns(
  tokens: DisplayToken[],
  corrections: WordCorrectionList | undefined,
  threshold: number,
  suppressHighlighting = false
): Run[] {
  const correctionRanges = mergeOverlappingCorrectionRanges(
    (corrections ?? [])
      .map((c) => {
        const range = displayRangeForWordRange(
          tokens,
          c.startWordIndex,
          c.endWordIndex
        );
        return range
          ? {
              start: range.start,
              end: range.end,
              text: c.text,
              wordStart: c.startWordIndex,
              wordEnd: c.endWordIndex,
            }
          : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
  );

  const runs: Run[] = [];
  let cursor = 0;
  for (const c of correctionRanges) {
    if (c.start > cursor) {
      runs.push(
        ...groupByConfidence(
          tokens,
          cursor,
          c.start - 1,
          threshold,
          suppressHighlighting
        )
      );
    }
    runs.push({
      kind: "corrected",
      start: c.start,
      end: c.end,
      text: c.text,
      wordStart: c.wordStart,
      wordEnd: c.wordEnd,
    });
    cursor = c.end + 1;
  }
  if (cursor < tokens.length) {
    runs.push(
      ...groupByConfidence(
        tokens,
        cursor,
        tokens.length - 1,
        threshold,
        suppressHighlighting
      )
    );
  }
  return runs;
}

interface EditPopoverProps {
  value: string;
  onChange: (value: string) => void;
  onAccept: () => void;
  onCancel: () => void;
  saving: boolean;
  // A change elsewhere on the page holds this one: it can be typed, not saved.
  paused?: boolean;
}

// The inline editor for a low-confidence phrase or an existing correction,
// rendered as a small popover anchored at the edited run (DIAAT-234 review).
// It mirrors the resolve menu's container so it visually sits at the word,
// leaving the rest of the transcript text in place instead of replacing the
// whole paragraph. Rendered as phrasing content (spans) since it lives inside
// the transcript <p>.
function EditPopover({
  value,
  onChange,
  onAccept,
  onCancel,
  saving,
  paused = false,
}: EditPopoverProps) {
  return (
    <span
      role="dialog"
      aria-label="Edit text"
      // Clicks inside the editor must not bubble to the trigger word's own
      // click handler (which would toggle the resolve menu / re-open editing).
      onClick={(e) => e.stopPropagation()}
      className="absolute left-0 top-full z-30 mt-1 flex w-64 flex-col gap-2 whitespace-normal rounded-md border border-border bg-popover p-2 text-left text-xs font-normal normal-case text-popover-foreground shadow-md"
    >
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Ignore keyboard shortcuts while a save is in flight — the buttons
          // are already disabled, and Enter/Escape here would otherwise trigger
          // a concurrent save or close the editor mid-request.
          if (saving) return;
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (!paused) onAccept();
          }
        }}
        readOnly={saving}
        className="w-full rounded border border-primary px-1 py-0.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        // biome-ignore lint/a11y/noAutofocus: opening the editor is an explicit user action
        autoFocus
      />
      <span className="flex gap-2">
        <Button size="sm" onClick={onAccept} disabled={saving || paused}>
          <Check className="size-3.5" />
          Accept
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          <X className="size-3.5" />
          Cancel
        </Button>
      </span>
    </span>
  );
}

interface WordsProps {
  text: string;
  words: WordList;
  wordCorrections?: WordCorrectionList;
  // Azure's nBest alternate readings for this entry (DIAAT-232), used to
  // explain a hovered low-confidence word (DIAAT-233). Undefined when Azure
  // returned only the top reading.
  alternatives?: TranscriptSegmentType["alternatives"];
  // Confidence cutoff (0-1) below which a word is highlighted for review.
  // Threaded from the backend-derived threshold so per-word highlights stay
  // consistent with the "needs review" list even under an env override.
  lowConfidenceThreshold: number;
  isActive?: boolean;
  getCurrentTime?: () => number;
  // When false, the per-word "spoken now" highlight is suppressed and its
  // polling loop doesn't run (DIAAT-246). Defaults on.
  syncHighlight?: boolean;
  // Corrects just the clicked run (a low-confidence phrase, or an existing
  // correction being re-edited). Indices are always in the original lexical
  // `words` array, matching the backend's word-range correction contract.
  onCorrectRange?: (
    startWordIndex: number,
    endWordIndex: number,
    correctedText: string
  ) => Promise<void> | void;
  // Whole-segment correction — used only as the fallback when applying a
  // suggested alternative whose phrase group lost its word-range alignment
  // during a speaker-turn merge (DIAAT-232 spike). Normally a suggestion
  // applies via onCorrectRange over the group's word-range.
  onCorrectSegment?: (correctedText: string) => Promise<void> | void;
  // Set while hovering a history entry (in lexical word indices), so its
  // range can be highlighted here to show the clerk exactly where that
  // change landed.
  highlightRange?: { start: number; end: number } | null;
  // True once the segment has been accepted as-is — suppresses the
  // low-confidence (orange) highlighting without touching the underlying
  // text or per-word confidence data.
  accepted?: boolean;
  // A mark or a combine is being saved: no editor opens and none saves.
  paused?: boolean;
  // An open word editor holds a draft, which a mark would lose (DIAAT-458).
  onEditingChange?: (editing: boolean) => void;
}

function Words({
  text,
  words,
  wordCorrections,
  alternatives,
  lowConfidenceThreshold,
  isActive,
  getCurrentTime,
  syncHighlight = true,
  onCorrectRange,
  onCorrectSegment,
  highlightRange,
  accepted,
  paused = false,
  onEditingChange,
}: WordsProps) {
  // The <audio> element's timeupdate event only fires a few times a
  // second — too coarse to track individual words, some of which are
  // shorter than the gap between events. Polling the real playback
  // position every animation frame instead keeps the highlight in sync
  // regardless of word length.
  const [liveTime, setLiveTime] = useState(0);
  const [editingRun, setEditingRun] = useState<{
    start: number; // display token index
    end: number; // display token index
    wordStart: number; // lexical index to submit on save
    wordEnd: number;
  } | null>(null);
  const [rangeDraft, setRangeDraft] = useState("");
  const [savingRange, setSavingRange] = useState(false);
  // Which low-confidence run's explanatory popup is currently open (keyed by
  // the run's start display-token index), driven purely by hover/focus.
  const [hoveredRun, setHoveredRun] = useState<number | null>(null);
  // Which low-confidence run's click-to-resolve menu is open (keyed by the
  // run's start display-token index). Distinct from hover: hover explains
  // (informational), click resolves (opens this menu). Only ever set for a
  // run that has alternatives — runs without them open Edit directly.
  const [menuRun, setMenuRun] = useState<number | null>(null);
  const [applyingCandidate, setApplyingCandidate] = useState(false);
  const popupBaseId = useId();

  const tokens = useMemo(
    () => alignWordsToDisplayTokens(text, words),
    [text, words]
  );

  useEffect(() => {
    // Skip the polling loop entirely while the sync highlight is off — no
    // point advancing liveTime when nothing consumes it (DIAAT-246).
    if (!isActive || !getCurrentTime || !syncHighlight) return;
    let frame: number;
    const tick = () => {
      setLiveTime(getCurrentTime());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isActive, getCurrentTime, syncHighlight]);

  const editingAny = editingRun !== null;
  useEffect(() => {
    if (!editingAny) return;
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [editingAny, onEditingChange]);

  const startEditingRun = (
    start: number,
    end: number,
    wordStart: number,
    wordEnd: number,
    initialText: string
  ) => {
    if (paused) return;
    setRangeDraft(initialText);
    setEditingRun({ start, end, wordStart, wordEnd });
    // Opening the editor closes any resolve menu (this run's or another run's),
    // so a stale menu can't linger while editing or reappear once editing ends.
    setMenuRun(null);
  };

  const saveRun = async () => {
    if (!editingRun) return;
    const trimmed = rangeDraft.trim();
    if (!trimmed) {
      setEditingRun(null);
      return;
    }
    setSavingRange(true);
    try {
      await onCorrectRange?.(editingRun.wordStart, editingRun.wordEnd, trimmed);
      setEditingRun(null);
    } finally {
      setSavingRange(false);
    }
  };

  // A run is being edited when its display-token range matches editingRun.
  // The inline editor now renders as an anchored popover at that run (see
  // EditPopover) rather than replacing the whole paragraph — so in a long
  // segment the controls sit right at the clicked word instead of scrolling
  // off-screen (DIAAT-234 stakeholder review).
  const isEditingRun = (run: Run) =>
    !!editingRun &&
    editingRun.start === run.start &&
    editingRun.end === run.end;

  const runs = buildRuns(
    tokens,
    wordCorrections,
    lowConfidenceThreshold,
    accepted
  );
  const highlightDisplayRange = highlightRange
    ? displayRangeForWordRange(tokens, highlightRange.start, highlightRange.end)
    : null;

  return (
    <p className="text-sm leading-relaxed">
      {runs.map((run) => {
        const overlapsHighlight =
          !!highlightDisplayRange &&
          run.start <= highlightDisplayRange.end &&
          run.end >= highlightDisplayRange.start;

        if (run.kind === "corrected") {
          const isSpoken =
            syncHighlight &&
            isActive &&
            liveTime >= tokens[run.start].startTime &&
            liveTime < tokens[run.end].endTime;
          const editing = isEditingRun(run);
          const triggerSpan = (
            <span
              key={`corrected-${run.wordStart}-${run.wordEnd}`}
              onClick={
                onCorrectRange
                  ? () =>
                      startEditingRun(
                        run.start,
                        run.end,
                        run.wordStart,
                        run.wordEnd,
                        run.text
                      )
                  : undefined
              }
              onKeyDown={
                onCorrectRange
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        startEditingRun(
                          run.start,
                          run.end,
                          run.wordStart,
                          run.wordEnd,
                          run.text
                        );
                      }
                    }
                  : undefined
              }
              role={onCorrectRange ? "button" : undefined}
              tabIndex={onCorrectRange ? 0 : undefined}
              aria-disabled={onCorrectRange && paused ? true : undefined}
              title={
                onCorrectRange ? "Click to edit this correction" : undefined
              }
              className={cn(
                "rounded bg-emerald-100 text-emerald-900",
                isSpoken && "bg-primary/30",
                onCorrectRange && "cursor-pointer hover:bg-emerald-200",
                overlapsHighlight && "ring-2 ring-amber-500"
              )}
            >
              {run.text}{" "}
            </span>
          );

          // When this correction is being re-edited, anchor the edit popover to
          // it via a relative wrapper (like the low-confidence runs below), so
          // the editor appears right at the word rather than replacing the
          // paragraph. Otherwise render the plain trigger span as before.
          if (editing) {
            return (
              <span
                key={`corrected-edit-${run.wordStart}-${run.wordEnd}`}
                className="relative"
              >
                {triggerSpan}
                <EditPopover
                  value={rangeDraft}
                  onChange={setRangeDraft}
                  onAccept={saveRun}
                  onCancel={() => setEditingRun(null)}
                  saving={savingRange}
                  paused={paused}
                />
              </span>
            );
          }
          return triggerSpan;
        }

        const runTokens = tokens
          .slice(run.start, run.end + 1)
          .map((token, offset) => {
            const i = run.start + offset;
            const isSpoken =
              syncHighlight &&
              isActive &&
              liveTime >= token.startTime &&
              liveTime < token.endTime;
            const isHighlighted =
              !!highlightDisplayRange &&
              i >= highlightDisplayRange.start &&
              i <= highlightDisplayRange.end;
            return (
              <span
                key={i}
                className={cn(
                  "rounded",
                  isSpoken && "bg-primary/30",
                  isHighlighted && "ring-2 ring-amber-500"
                )}
              >
                {token.text}{" "}
              </span>
            );
          });

        if (!run.lowConfidence) return runTokens;

        const initialText = tokens
          .slice(run.start, run.end + 1)
          .map((t) => t.text)
          .join(" ");
        const wordStart = tokens[run.start].startWordIndex;
        const wordEnd = tokens[run.end].endWordIndex;

        // The single weakest lexical word in the run drives the flag — use it
        // both to key into the alternatives lookup and as the representative
        // confidence shown in the popup.
        let worstWordIndex = wordStart;
        for (let i = wordStart + 1; i <= wordEnd; i++) {
          if (words[i].confidence < words[worstWordIndex].confidence) {
            worstWordIndex = i;
          }
        }
        const diagnosis = diagnoseLowConfidenceWord(
          { words, alternatives },
          worstWordIndex
        );
        // Suggested alternatives only exist when a phrase group with a known
        // word-range covers this word; when it does, matchedRange is present
        // (they come from the same group). No alternatives is common (many
        // phrases return a single candidate — DIAAT-232 spike), so in that
        // case clicking skips the menu and opens Edit directly, preserving
        // today's one-click-to-edit behaviour.
        const hasAlternatives = diagnosis.alternativeCandidates.length > 0;
        const isEditing = isEditingRun(run);
        const isMenuOpen = menuRun === run.start && !isEditing;
        // Hover popup (informational) and the resolve menu coexist, but never
        // both on screen at once — suppress every hover popup while *any*
        // resolve menu is open, so hovering another run can't overlap it. Also
        // suppress it while this run's edit popover is open, so the two don't
        // stack on the same word.
        const isPopupOpen =
          hoveredRun === run.start && menuRun === null && !isEditing;
        const popupId = `${popupBaseId}-lowconf-${run.start}`;
        const menuId = `${popupBaseId}-resolve-${run.start}`;

        const openResolve = () => {
          // While this run's editor is open, clicking the word must not toggle
          // the resolve menu underneath it — otherwise menuRun could be left
          // set and the menu would pop as soon as editing closes.
          if (isEditing) return;
          // Don't start a second correction while one is mid-flight — the
          // menu buttons disable themselves, but the underlying words stay
          // clickable, and concurrent PATCHes aren't supported.
          if (applyingCandidate || paused) return;
          if (hasAlternatives) {
            // Toggle: clicking the highlighted word again closes the menu
            // rather than churning it closed-then-open.
            setMenuRun((current) => (current === run.start ? null : run.start));
          } else {
            startEditingRun(
              run.start,
              run.end,
              wordStart,
              wordEnd,
              initialText
            );
          }
        };

        const editFromMenu = () => {
          setMenuRun(null);
          startEditingRun(run.start, run.end, wordStart, wordEnd, initialText);
        };

        const applyCandidate = async (candidate: NBestCandidate) => {
          setApplyingCandidate(true);
          try {
            if (diagnosis.matchedRange) {
              await onCorrectRange?.(
                diagnosis.matchedRange.startWordIndex,
                diagnosis.matchedRange.endWordIndex,
                candidate.text
              );
            } else {
              // Unreachable while alternatives come from diagnoseLowConfidenceWord
              // (candidates only exist when the group has a word-range). Kept as
              // the DIAAT-232 spike's prescribed whole-segment fallback for a
              // range-less (merge-broken) group.
              await onCorrectSegment?.(candidate.text);
            }
            setMenuRun(null);
          } finally {
            setApplyingCandidate(false);
          }
        };

        return (
          // Non-interactive positioning wrapper: the popup and resolve menu
          // are siblings of the interactive trigger, never nested inside it,
          // so interactive controls (the menu's buttons) don't live inside a
          // role="button" element.
          <span key={run.start} className="relative">
            <span
              onClick={onCorrectRange ? openResolve : undefined}
              onKeyDown={
                onCorrectRange
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openResolve();
                      }
                    }
                  : undefined
              }
              onMouseEnter={() => setHoveredRun(run.start)}
              onMouseLeave={() =>
                setHoveredRun((current) =>
                  current === run.start ? null : current
                )
              }
              onFocus={() => setHoveredRun(run.start)}
              onBlur={() =>
                setHoveredRun((current) =>
                  current === run.start ? null : current
                )
              }
              role={onCorrectRange ? "button" : undefined}
              tabIndex={onCorrectRange ? 0 : undefined}
              aria-disabled={onCorrectRange && paused ? true : undefined}
              aria-haspopup={
                onCorrectRange && hasAlternatives ? "menu" : undefined
              }
              aria-expanded={
                onCorrectRange && hasAlternatives ? isMenuOpen : undefined
              }
              aria-controls={
                onCorrectRange && hasAlternatives && isMenuOpen
                  ? menuId
                  : undefined
              }
              aria-describedby={isPopupOpen ? popupId : undefined}
              className={cn(
                "rounded bg-orange-100 text-orange-900",
                onCorrectRange && "cursor-pointer hover:bg-orange-200"
              )}
            >
              {runTokens}
            </span>
            {isPopupOpen && (
              <LowConfidencePopup
                id={popupId}
                confidence={diagnosis.wordConfidence}
                alternativeCandidates={diagnosis.alternativeCandidates}
              />
            )}
            {isMenuOpen && (
              <LowConfidenceResolveMenu
                id={menuId}
                candidates={diagnosis.alternativeCandidates}
                applying={applyingCandidate || paused}
                onEdit={editFromMenu}
                onPickCandidate={applyCandidate}
                onClose={() => setMenuRun(null)}
              />
            )}
            {isEditing && (
              <EditPopover
                value={rangeDraft}
                onChange={setRangeDraft}
                onAccept={saveRun}
                onCancel={() => setEditingRun(null)}
                saving={savingRange}
                paused={paused}
              />
            )}
          </span>
        );
      })}
    </p>
  );
}

interface HistoryPanelProps {
  history: NonNullable<TranscriptSegmentType["correctionHistory"]>;
  hasCorrections: boolean;
  onRollback?: () => Promise<void> | void;
  onRollbackToHistory?: (historyIndex: number) => Promise<void> | void;
  // Lets the transcript text highlight exactly where a hovered entry's
  // change landed.
  onHoverRange?: (range: { start: number; end: number } | null) => void;
  // A mark or a combine is being saved: nothing is rolled back meanwhile.
  paused?: boolean;
}

function HistoryPanel({
  history,
  hasCorrections,
  onRollback,
  onRollbackToHistory,
  onHoverRange,
  paused = false,
}: HistoryPanelProps) {
  const [pendingIndex, setPendingIndex] = useState<number | "all" | null>(null);

  const rollbackAll = async () => {
    setPendingIndex("all");
    try {
      await onRollback?.();
    } finally {
      setPendingIndex(null);
    }
  };

  const rollbackTo = async (index: number) => {
    setPendingIndex(index);
    try {
      await onRollbackToHistory?.(index);
    } finally {
      setPendingIndex(null);
    }
  };

  return (
    <div className="mt-2 border border-border rounded-md bg-muted/30 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted-foreground">
          Change history
        </p>
        {hasCorrections && onRollback && (
          <Button
            size="sm"
            variant="ghost"
            onClick={rollbackAll}
            disabled={pendingIndex !== null || paused}
          >
            <RotateCcw className="size-3.5" />
            Roll back whole section
          </Button>
        )}
      </div>
      <ul className="space-y-2">
        {history.map((entry, index) => (
          <li
            key={`${entry.timestamp}-${index}`}
            className="text-xs border-t border-border pt-2 first:border-t-0 first:pt-0"
            onMouseEnter={
              entry.startWordIndex !== undefined &&
              entry.endWordIndex !== undefined
                ? () =>
                    onHoverRange?.({
                      start: entry.startWordIndex as number,
                      end: entry.endWordIndex as number,
                    })
                : undefined
            }
            onMouseLeave={() => onHoverRange?.(null)}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">
                {historyKindLabel(entry.kind)}
              </span>
              {onRollbackToHistory && (
                <button
                  type="button"
                  onClick={() => rollbackTo(index)}
                  disabled={pendingIndex !== null || paused}
                  className="text-primary hover:underline disabled:opacity-50"
                >
                  Roll back to before this
                </button>
              )}
            </div>
            <p className="text-muted-foreground mt-0.5">
              <span className="line-through">
                {entry.previousPhrase ?? entry.previousText}
              </span>
              {" → "}
              <span className="text-foreground">
                {entry.newPhrase ?? entry.newText}
              </span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface SpeakerRenameFormProps {
  inputId: string;
  speaker: string;
  value: string;
  onChange: (value: string) => void;
  onReplace: (applyToAll: boolean) => void;
  onCancel: () => void;
  error: string | null;
  saving: boolean;
  // A mark or a combine is being saved: the name can be typed, not saved.
  paused?: boolean;
}

function SpeakerRenameForm({
  inputId,
  speaker,
  value,
  onChange,
  onReplace,
  onCancel,
  error,
  saving,
  paused = false,
}: SpeakerRenameFormProps) {
  const errorId = `${inputId}-error`;
  return (
    <fieldset
      aria-label={`Rename ${speaker}`}
      onKeyDown={(e) => {
        if (saving) return;
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      className="mb-2 flex flex-wrap items-center gap-2"
    >
      <label htmlFor={inputId} className="sr-only">
        New name for {speaker}
      </label>
      <input
        id={inputId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        readOnly={saving}
        maxLength={200}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="w-48 rounded border border-primary px-1 py-0.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        // biome-ignore lint/a11y/noAutofocus: opening the editor is an explicit user action
        autoFocus
      />
      <Button
        size="sm"
        onClick={() => onReplace(false)}
        disabled={saving || paused}
      >
        Replace one
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => onReplace(true)}
        disabled={saving || paused}
        title={`Rename every section spoken by ${speaker}`}
      >
        Replace all
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
        <X className="size-3.5" />
        Cancel
      </Button>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="w-full text-xs text-destructive"
        >
          {error}
        </p>
      )}
    </fieldset>
  );
}

interface TranscriptSegmentProps {
  segment: TranscriptSegmentType;
  onSeek?: (time: number) => void;
  onCorrect?: (correctedText: string) => Promise<void> | void;
  onCorrectRange?: (
    startWordIndex: number,
    endWordIndex: number,
    correctedText: string
  ) => Promise<void> | void;
  onRollback?: () => Promise<void> | void;
  onRollbackToHistory?: (historyIndex: number) => Promise<void> | void;
  // Marks the segment reviewed/accepted as-is (clears its low-confidence
  // highlighting) without editing the text. Distinct from onCorrect.
  onAccept?: () => Promise<void> | void;
  // Omitted on the first/last segment, which hides that button.
  onCombinePrevious?: () => Promise<void> | void;
  onCombineNext?: () => Promise<void> | void;
  combinePending?: boolean;
  onMarkAnnouncement?: () => Promise<void> | void;
  markPending?: boolean;
  // A mark or a combine is being saved on the page: nothing here is saved, and
  // no editor opened, until it is done.
  editsPaused?: boolean;
  // The backend still lists this segment under "needs review".
  needsReview?: boolean;
  onRenameSpeaker?: (
    speaker: string,
    applyToAll: boolean
  ) => Promise<void> | void;
  isActive?: boolean;
  // Reads live audio position on demand — only polled (via rAF) while
  // isActive, to highlight the word currently being spoken in sync with
  // playback without waiting on the coarser timeupdate event.
  getCurrentTime?: () => number;
  // Controls the per-word "spoken now" highlight (DIAAT-246). Defaults on so
  // existing call sites and tests are unaffected.
  syncHighlight?: boolean;
  // Confidence cutoff (0-1) below which a word is highlighted for review.
  // Defaults to LOW_CONFIDENCE_THRESHOLD; callers should pass the
  // backend-derived value so highlights match the "needs review" list.
  lowConfidenceThreshold?: number;
}

type IconButtonProps = Omit<ComponentPropsWithRef<"button">, "type"> & {
  label: string;
};

function IconButton({ label, children, ...props }: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} {...props}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function TranscriptSegment({
  segment,
  onSeek,
  onCorrect,
  onCorrectRange,
  onRollback,
  onRollbackToHistory,
  onAccept,
  onCombinePrevious,
  onCombineNext,
  combinePending = false,
  onMarkAnnouncement,
  markPending = false,
  editsPaused = false,
  needsReview = false,
  onRenameSpeaker,
  isActive,
  getCurrentTime,
  syncHighlight = true,
  lowConfidenceThreshold = LOW_CONFIDENCE_THRESHOLD,
}: TranscriptSegmentProps) {
  const [editing, setEditing] = useState(false);
  const [editingWords, setEditingWords] = useState(false);
  const [draft, setDraft] = useState(segment.correctedText ?? segment.text);
  const [saving, setSaving] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [marking, setMarking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [renamingSpeaker, setRenamingSpeaker] = useState(false);
  const [speakerDraft, setSpeakerDraft] = useState(segment.speaker);
  const [speakerError, setSpeakerError] = useState<string | null>(null);
  const [savingSpeaker, setSavingSpeaker] = useState(false);
  const speakerInputId = useId();
  const renameSpeakerButtonRef = useRef<HTMLButtonElement>(null);
  const restoreSpeakerFocus = useRef(false);
  const savingSpeakerRef = useRef(false);
  // While edits are paused the button is disabled and cannot take focus, so it
  // gets it back when they resume, unless focus has gone elsewhere by then.
  useEffect(() => {
    if (
      renamingSpeaker ||
      !restoreSpeakerFocus.current ||
      marking ||
      editsPaused
    ) {
      return;
    }
    restoreSpeakerFocus.current = false;
    if (document.activeElement === document.body) {
      renameSpeakerButtonRef.current?.focus();
    }
  }, [renamingSpeaker, marking, editsPaused]);
  // A "Replace all" saved from another section can rename this one, which
  // would leave an open editor here holding the old name as its draft.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs only when the speaker changes
  useEffect(() => {
    if (!savingSpeakerRef.current) {
      setRenamingSpeaker(false);
      setSpeakerError(null);
    }
  }, [segment.speaker]);
  const [highlightRange, setHighlightRange] = useState<{
    start: number;
    end: number;
  } | null>(null);

  const pct =
    segment.confidence !== undefined
      ? confidencePercent(segment.confidence)
      : undefined;
  const isLowConf = pct !== undefined && pct < 85;
  const displayText = segment.correctedText ?? segment.text;
  const hasCorrections =
    segment.correctedText !== undefined ||
    (segment.wordCorrections?.length ?? 0) > 0;
  const hasHistory = (segment.correctionHistory?.length ?? 0) > 0;
  const accepted = segment.accepted ?? false;
  const markedAsSpeech = segment.kind === "speech";
  // Whether the segment still shows at least one *un-reviewed* orange
  // highlight left to clear. Derived from the SAME pipeline the Words
  // component renders with — alignWordsToDisplayTokens() + buildRuns() — so
  // the checkmark's visibility tracks EXACTLY the orange runs shown in the
  // transcript, not the raw per-word confidence. This matters because a
  // display token's confidence is the MEAN across the lexical words it maps to
  // (DIAAT-249): a compressed multi-word token whose mean sits above the
  // threshold renders no highlight even if one sub-word is below it, and the
  // checkmark must not appear when nothing is highlighted. buildRuns() also
  // splices out corrected ranges (so a corrected word never counts) and
  // applies suppressHighlighting when accepted (so an accepted segment yields
  // no low-confidence runs). A whole-segment rewrite (correctedText) replaces
  // the per-word view entirely, so there's nothing to highlight then.
  const hasRemainingLowConfidenceHighlights = useMemo(() => {
    if (segment.correctedText !== undefined || !segment.words) return false;
    const tokens = alignWordsToDisplayTokens(segment.text, segment.words);
    const runs = buildRuns(
      tokens,
      segment.wordCorrections,
      lowConfidenceThreshold,
      accepted
    );
    return runs.some((r) => r.kind === "original" && r.lowConfidence);
  }, [
    segment.text,
    segment.words,
    segment.wordCorrections,
    segment.correctedText,
    lowConfidenceThreshold,
    accepted,
  ]);
  // Offer "accept as-is" while un-reviewed low-confidence highlights remain, so
  // a clerk can bulk-accept the rest of a section after correcting some of its
  // words (DIAAT-229 follow-up). It's hidden only when nothing is left to
  // accept: every low-confidence word has been corrected, the whole segment was
  // rewritten (correctedText), there's no per-word data, or it's already been
  // accepted. Deliberately independent of hasCorrections — the backend's accept
  // endpoint likewise allows accepting a segment that already has
  // word-corrections. Previously this was gated on the segment-level 85%
  // average confidence (isLowConf), a different threshold and granularity than
  // the per-word highlighting, so segments that showed highlighted words but
  // had a high segment average (or no segment-level confidence at all) never
  // offered the checkmark (DIAAT-229).
  // A section combined from an edited part and an unreviewed one shows as
  // edited with no highlights, but stays in "needs review" until accepted.
  const canAccept =
    !!onAccept &&
    !accepted &&
    (hasRemainingLowConfidenceHighlights || (needsReview && hasCorrections));

  const startEditing = () => {
    setDraft(displayText);
    setEditing(true);
  };

  const startRenamingSpeaker = () => {
    setSpeakerDraft(segment.speaker);
    setSpeakerError(null);
    setRenamingSpeaker(true);
  };

  const cancelRenamingSpeaker = () => {
    restoreSpeakerFocus.current = true;
    setRenamingSpeaker(false);
    setSpeakerError(null);
  };

  const renameSpeaker = async (applyToAll: boolean) => {
    const trimmed = speakerDraft.trim();
    if (!trimmed) {
      setSpeakerError("Enter a speaker name");
      return;
    }
    if (trimmed === segment.speaker) {
      cancelRenamingSpeaker();
      return;
    }
    setSavingSpeaker(true);
    savingSpeakerRef.current = true;
    try {
      await onRenameSpeaker?.(trimmed, applyToAll);
      cancelRenamingSpeaker();
    } catch {
      setSpeakerError("The speaker name could not be saved. Try again.");
    } finally {
      savingSpeakerRef.current = false;
      setSavingSpeaker(false);
    }
  };

  const accept = async () => {
    setAccepting(true);
    try {
      await onAccept?.();
    } catch {
      // The page reports the failure.
    } finally {
      setAccepting(false);
    }
  };

  const focusBack = useFocusBackAfterFailure(marking || markPending);
  const markAnnouncement = async (event: MouseEvent<HTMLButtonElement>) => {
    const control = event.currentTarget;
    setMarking(true);
    try {
      await onMarkAnnouncement?.();
    } catch {
      // The page reports the failure.
      focusBack(control);
    } finally {
      setMarking(false);
    }
  };

  // Marking replaces the section, and a draft open in it would go with it: no
  // mark is offered beside one, and none can be opened while a mark is saved.
  const canMark =
    Boolean(onMarkAnnouncement) &&
    !editing &&
    !editingWords &&
    !renamingSpeaker;

  const save = async () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === displayText) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onCorrect?.(trimmed);
      setEditing(false);
    } catch {
      // The page reports the failure; the editor stays open with the draft.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      id={segment.id}
      className={cn(
        "flex gap-4 py-4 border-b border-border last:border-b-0 transition-colors scroll-mt-20",
        isActive && "bg-primary/5 border-l-2 border-l-primary -ml-0.5 pl-0.5",
        segment.flaggedForReview && !isActive && "bg-yellow-50"
      )}
    >
      {/* Timestamp */}
      <div className="w-14 shrink-0 text-right">
        <span
          className={cn(
            "text-xs font-mono text-primary",
            onSeek && "hover:underline cursor-pointer"
          )}
          onClick={onSeek ? () => onSeek(segment.startTime) : undefined}
          onKeyDown={
            onSeek
              ? (e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSeek(segment.startTime);
                  }
                }
              : undefined
          }
          role={onSeek ? "button" : undefined}
          tabIndex={onSeek ? 0 : undefined}
        >
          {formatTime(segment.startTime)}
        </span>
        <div className="text-xs text-muted-foreground">
          {Math.round(segment.duration)}s
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {/* Speaker + confidence */}
        <TooltipProvider delayDuration={200}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
            <span
              className="inline-block w-3 h-3 rounded-sm shrink-0"
              style={{ backgroundColor: segment.speakerColor }}
            />
            <span className="font-semibold text-sm">{segment.speaker}</span>
            {onRenameSpeaker && !renamingSpeaker && (
              <IconButton
                ref={renameSpeakerButtonRef}
                onClick={startRenamingSpeaker}
                disabled={marking || editsPaused}
                label="Rename speaker"
                aria-label={`Rename speaker ${segment.speaker}`}
                className="text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <UserPen className="size-3.5" />
              </IconButton>
            )}
            {pct !== undefined && (
              <span
                className={cn(
                  "text-xs font-semibold px-1.5 py-0.5 rounded",
                  isLowConf
                    ? "bg-orange-100 text-orange-800"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {pct}% CONF
              </span>
            )}
            {hasCorrections && (
              <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                Edited
              </span>
            )}
            {accepted && !hasCorrections && (
              <span className="inline-flex items-center gap-1 text-xs font-medium px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                <Check className="size-3" />
                Accepted
              </span>
            )}
            {/* Darker than the muted grey, which is under 4.5:1 on the badge
                and on a playing section's tint in the light theme. */}
            {markedAsSpeech && (
              <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-muted text-foreground/70">
                Marked as speech
              </span>
            )}
            {markedAsSpeech && canMark && (
              <button
                type="button"
                onClick={markAnnouncement}
                disabled={marking || markPending}
                className="text-xs text-foreground/70 underline hover:text-foreground disabled:opacity-50"
              >
                Mark as announcement
              </button>
            )}
            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
              {hasHistory && (
                <IconButton
                  onClick={() => setShowHistory((v) => !v)}
                  label={
                    showHistory ? "Hide edit history" : "View edit history"
                  }
                  aria-expanded={showHistory}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <History className="size-3.5" />
                </IconButton>
              )}
              {canAccept && !editing && (
                <IconButton
                  onClick={accept}
                  disabled={accepting || editsPaused}
                  label="Accept as correct"
                  className="text-emerald-600 hover:text-emerald-700 disabled:opacity-50"
                >
                  <Check className="size-4" />
                </IconButton>
              )}
              {onCombinePrevious && !editing && (
                <IconButton
                  onClick={onCombinePrevious}
                  disabled={combinePending}
                  label="Combine with section above"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <ArrowUp className="size-3.5" />
                </IconButton>
              )}
              {onCombineNext && !editing && (
                <IconButton
                  onClick={onCombineNext}
                  disabled={combinePending}
                  label="Combine with section below"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <ArrowDown className="size-3.5" />
                </IconButton>
              )}
              {onCorrect && !editing && (
                <IconButton
                  onClick={startEditing}
                  disabled={marking || editsPaused}
                  label="Edit section"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <Pencil className="size-3.5" />
                </IconButton>
              )}
              {canMark && !markedAsSpeech && (
                <IconButton
                  onClick={markAnnouncement}
                  disabled={marking || markPending}
                  label="Mark as announcement"
                  className="text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <Megaphone className="size-3.5" />
                </IconButton>
              )}
            </div>
          </div>
        </TooltipProvider>

        {renamingSpeaker && (
          <SpeakerRenameForm
            inputId={speakerInputId}
            speaker={segment.speaker}
            value={speakerDraft}
            onChange={(value) => {
              setSpeakerDraft(value);
              setSpeakerError(null);
            }}
            onReplace={renameSpeaker}
            onCancel={cancelRenamingSpeaker}
            error={speakerError}
            saving={savingSpeaker}
            paused={editsPaused}
          />
        )}

        {/* Text / edit form */}
        {editing ? (
          <div className="space-y-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full text-sm leading-relaxed border border-border rounded-md p-2 focus:outline-none focus:ring-2 focus:ring-primary"
              rows={3}
              // biome-ignore lint/a11y/noAutofocus: opening the editor is an explicit user action
              autoFocus
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={save} disabled={saving || editsPaused}>
                <Check className="size-3.5" />
                Save
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing(false)}
                disabled={saving}
              >
                <X className="size-3.5" />
                Cancel
              </Button>
            </div>
          </div>
        ) : segment.correctedText === undefined && segment.words ? (
          <Words
            text={segment.text}
            words={segment.words}
            wordCorrections={segment.wordCorrections}
            alternatives={segment.alternatives}
            lowConfidenceThreshold={lowConfidenceThreshold}
            isActive={isActive}
            getCurrentTime={getCurrentTime}
            syncHighlight={syncHighlight}
            onCorrectRange={onCorrectRange}
            onCorrectSegment={onCorrect}
            highlightRange={highlightRange}
            accepted={accepted}
            paused={editsPaused}
            onEditingChange={setEditingWords}
          />
        ) : (
          <p className="text-sm leading-relaxed">{displayText}</p>
        )}

        {showHistory && segment.correctionHistory && (
          <HistoryPanel
            history={segment.correctionHistory}
            hasCorrections={hasCorrections}
            onRollback={onRollback}
            onRollbackToHistory={onRollbackToHistory}
            onHoverRange={setHighlightRange}
            paused={editsPaused}
          />
        )}

        {/* Flagged */}
        {segment.flaggedForReview && (
          <div className="flex items-center gap-1 mt-1 text-xs text-yellow-700">
            <AlertTriangle className="size-3" />
            Flagged for clerk review
          </div>
        )}
      </div>
    </div>
  );
}
