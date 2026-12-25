"use client";

import { useEffect, useState } from "react";
import cn from "@/lib/utils";

/** How long the count waits for a quiet moment before it shows (and is read) as new. */
export const WORD_COUNT_DEBOUNCE_MS = 1000;

/** A section as the list shows it. */
export interface SectionNavItem {
  key: string;
  label: string;
  /** The section's colour class (`SECTION_COLORS`, shared with the Decision tab). */
  color: string;
  words: number;
}

/**
 * ``value`` once it has stopped changing for ``delay``; its first value at once. Dictation
 * changes a count every few words, and a count that was read out for each would flood a screen
 * reader (workspace-13).
 */
export function useDebouncedValue<T>(value: T, delay: number): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (Object.is(shown, value)) return;
    const timer = setTimeout(() => setShown(value), delay);
    return () => clearTimeout(timer);
  }, [value, shown, delay]);
  return shown;
}

function WordCount({ words }: { words: number }) {
  const shown = useDebouncedValue(words, WORD_COUNT_DEBOUNCE_MS);
  return (
    <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
      <span aria-hidden="true">{shown}</span>
      {/* What the button's name carries: "Summary, 10 words". */}
      <span className="sr-only">
        , {shown} {shown === 1 ? "word" : "words"}
      </span>
    </span>
  );
}

// `relative` makes the strip the containing block of the visually hidden word counts inside it
// (`sr-only` is absolutely positioned): without it they sit outside the scroll region's clip and
// make the whole page scroll sideways (found in a 320 px browser check).
const LIST_CLASS =
  "m-0 flex list-none flex-col gap-1 p-0 max-[761px]:flex-row max-[761px]:relative max-[761px]:overflow-x-auto max-[761px]:overscroll-x-contain max-[761px]:p-1";

// Up to 760 px the list is a strip above the editor (S-3.13, AC-X10): one row that scrolls
// inside its own region, each section a button of its own width.
// The chosen section has a 2 px border as well as the tint and shadow (1.4.11: they are 1.2:1 alone);
// all have a transparent one so choosing does not move the text.
const buttonClass =
  "flex min-h-10 w-full items-center gap-2.5 max-[761px]:w-auto max-[761px]:whitespace-nowrap rounded-lg border-2 border-transparent px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:border-[color:var(--bn-accent-text,currentColor)] aria-pressed:bg-background aria-pressed:shadow-sm";

/**
 * The sections the judge dictates into, one button each, in the template's order, with the words
 * in each (DIAAT-547, workspace-13). `Alt+<n>` chooses the nth (the Notes tab listens for it).
 * Dictation kept under another template's box is listed apart under "Not printed": chosen to
 * read, never to dictate into.
 */
export function SectionNav({
  sections,
  activeKey,
  isRecording,
  onSelect,
  notPrinted,
  viewedNotPrintedKey,
  onSelectNotPrinted,
  templateName,
}: {
  sections: SectionNavItem[];
  /** The section dictated into. */
  activeKey: string;
  /** Speech is being captured now, into `activeKey`. */
  isRecording: boolean;
  onSelect: (key: string) => void;
  notPrinted: SectionNavItem[];
  /** The "Not printed" section being read, if one is. */
  viewedNotPrintedKey: string | null;
  onSelectNotPrinted: (key: string) => void;
  /** The template in use; null for none. */
  templateName: string | null;
}) {
  return (
    <nav aria-label="Sections to dictate" className="flex flex-col gap-1">
      {/* With one printed box the list is still drawn when there are Not
          printed sections, so there is a control to return to the box. */}
      {sections.length > 1 || notPrinted.length > 0 ? (
        <>
          <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Sections
          </p>
          <ul className={LIST_CLASS}>
            {sections.map((section, index) => {
              const pressed =
                viewedNotPrintedKey === null && section.key === activeKey;
              return (
                <li key={section.key} className="max-[761px]:shrink-0">
                  <button
                    type="button"
                    aria-pressed={pressed}
                    // Alt+1 to Alt+9 only: there is no ninth-plus key.
                    aria-keyshortcuts={
                      index < 9 ? `Alt+${index + 1}` : undefined
                    }
                    onClick={() => onSelect(section.key)}
                    className={buttonClass}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-2.5 shrink-0 rounded-[3px]",
                        section.color,
                        isRecording &&
                          section.key === activeKey &&
                          "motion-safe:animate-pulse"
                      )}
                    />
                    <span className="min-w-0 break-words">{section.label}</span>
                    <WordCount words={section.words} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {notPrinted.length > 0 ? (
        <>
          <p className="px-3 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Not printed
          </p>
          <ul className={LIST_CLASS}>
            {notPrinted.map((section) => (
              <li key={section.key} className="max-[761px]:shrink-0">
                <button
                  type="button"
                  aria-pressed={viewedNotPrintedKey === section.key}
                  onClick={() => onSelectNotPrinted(section.key)}
                  className={buttonClass}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2.5 shrink-0 rounded-[3px]",
                      section.color
                    )}
                  />
                  <span className="min-w-0 break-words">{section.label}</span>
                  <WordCount words={section.words} />
                </button>
              </li>
            ))}
          </ul>
          <p className="px-3 pt-1 text-xs text-muted-foreground">
            {templateName
              ? `These are not in the ${templateName} template, so they are kept here and not printed.`
              : "These are kept here and not printed."}
          </p>
        </>
      ) : null}

      {sections.length > 1 ? (
        <p className="px-3 pt-3 text-xs text-muted-foreground">
          {templateName ? (
            <>
              These sections are the dictated boxes in the{" "}
              <strong className="font-semibold">{templateName}</strong>{" "}
              template.
            </>
          ) : (
            "No template: dictate here and copy the text into your own document."
          )}
        </p>
      ) : null}
    </nav>
  );
}
