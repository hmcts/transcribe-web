"use client";

import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { markClassName } from "@/components/recording/transcript/search-marks";
import { Button } from "@/components/recording/ui/button";
import {
  MAX_QUERY_LENGTH,
  MIN_QUERY_LETTERS,
} from "@/lib/recording/transcript-search";
import { cn } from "@/lib/recording/utils";

export const RESULTS_PER_PAGE = 100;
export const QUERY_TOO_SHORT = `Enter at least ${MIN_QUERY_LETTERS} letters or numbers.`;

export interface SearchResultLine {
  // Which result a line shows, wherever results that arrive later put it.
  key: string;
  place: number;
  label: string;
  before: string;
  match: string;
  after: string;
}

interface LineInList {
  key: string;
  index: number;
}

// From the page, not from focus and blur events: a line keeps focus while
// its window is in the background, where those events say otherwise.
function lineWithFocus(list: HTMLOListElement | null): LineInList | null {
  const line = document.activeElement?.closest<HTMLElement>("[data-result]");
  const key = line?.dataset.result;
  if (!list || key === undefined) return null;
  return { key, index: Array.prototype.indexOf.call(list.children, line) };
}

export interface SearchProblem {
  key: string;
  text: string;
  onRetry?: () => void;
}

interface TranscriptSearchProps {
  query: string | null;
  valid: boolean;
  total: number;
  current: number | null;
  complete: boolean;
  progress?: string;
  problems: readonly SearchProblem[];
  announcement: string;
  lines: (from: number, count: number) => SearchResultLine[];
  placeOf: (key: string) => number | null;
  onSearch: (query: string) => void;
  onStep: (by: 1 | -1) => void;
  onChoose: (place: number) => void;
  onClear: () => void;
}

function countText({
  query,
  valid,
  total,
  current,
  complete,
}: Pick<
  TranscriptSearchProps,
  "query" | "valid" | "total" | "current" | "complete"
>): string {
  if (!valid) return QUERY_TOO_SHORT;
  const soFar = complete ? "" : " so far";
  if (total === 0) {
    return complete ? `No results found for “${query}”.` : "No results so far";
  }
  if (current === null) {
    return `${total} result${total === 1 ? "" : "s"}${soFar}`;
  }
  return `Result ${current + 1} of ${total}${soFar}`;
}

export function TranscriptSearch({
  query,
  valid,
  total,
  current,
  complete,
  progress,
  problems,
  announcement,
  lines,
  placeOf,
  onSearch,
  onStep,
  onChoose,
  onClear,
}: TranscriptSearchProps) {
  const fieldId = useId();
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const firstNewLine = useRef<number | null>(null);
  const [draft, setDraft] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [shown, setShown] = useState(RESULTS_PER_PAGE);
  const [listFrom, setListFrom] = useState(0);
  const [firstListed, setFirstListed] = useState<string | null>(null);
  const searching = query !== null;

  useEffect(() => {
    if (firstNewLine.current === null) return;
    list.current
      ?.querySelectorAll<HTMLButtonElement>(":scope > li > button")
      [firstNewLine.current]?.focus();
    firstNewLine.current = null;
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A click leaves focus where it was in Safari, and a line with focus
    // would hold the new search's list where the last one was.
    if (lineWithFocus(list.current)) field.current?.focus();
    setShown(RESULTS_PER_PAGE);
    setListFrom(0);
    setFirstListed(null);
    onSearch(draft);
  };

  // Enter in the field steps through the results of the query searched, as
  // Search always searches.
  const step = (event: KeyboardEvent<HTMLInputElement>) => {
    // Safari sends the Enter that ends a composition after it, as keyCode 229.
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    if (event.key !== "Enter" || composing) return;
    const stepping = searching && draft === query && total > 0;
    if (!stepping && !event.shiftKey) return;
    event.preventDefault();
    if (stepping) onStep(event.shiftKey ? -1 : 1);
  };

  // Clear, Try again and the last "Show more" take themselves away: focus goes
  // on, not back to the start of the page.
  const clear = () => {
    setDraft("");
    setListOpen(false);
    onClear();
    field.current?.focus();
  };

  const showMore = () => {
    firstNewLine.current = listed.length;
    setShown((count) => count + RESULTS_PER_PAGE);
  };

  // Results come in above the lines listed, or among them, as each day is
  // searched. The list keeps the line with focus where it is, or else its
  // first line, and offers those pushed above it: so focus never goes, and
  // it never lists more than the judge has asked to see.
  const anchor = listOpen
    ? (lineWithFocus(list.current) ??
      (firstListed === null ? null : { key: firstListed, index: 0 }))
    : null;
  const anchorPlace = anchor ? placeOf(anchor.key) : null;
  const unanchored = listFrom < total ? listFrom : 0;
  const from =
    anchor && anchorPlace !== null
      ? Math.max(0, anchorPlace - anchor.index)
      : unanchored;
  if (from !== listFrom) setListFrom(from);
  const listed = listOpen ? lines(from, Math.min(shown, total - from)) : [];
  const firstLine = listed[0]?.key ?? null;
  if (firstLine !== firstListed) setFirstListed(firstLine);

  const showEarlier = (event: MouseEvent<HTMLButtonElement>) => {
    // A click leaves focus where it was in Safari, and a line with focus
    // holds the list where it is.
    event.currentTarget.focus();
    const earlier = Math.min(RESULTS_PER_PAGE, from);
    firstNewLine.current = 0;
    setListFrom(from - earlier);
    setFirstListed(null);
    setShown(listed.length + earlier);
  };

  return (
    <div className="border-b border-border bg-background px-4 py-2">
      <form
        role="search"
        aria-label="Transcript"
        onSubmit={submit}
        className="flex flex-wrap items-center gap-2"
      >
        <label htmlFor={fieldId} className="text-sm font-medium">
          Search the transcript
        </label>
        <input
          ref={field}
          id={fieldId}
          type="search"
          value={draft}
          maxLength={MAX_QUERY_LENGTH}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={step}
          className="h-9 w-56 max-w-full rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <Button type="submit" size="sm">
          <Search className="size-4" />
          Search
        </Button>
        {searching && (
          <>
            <span className="min-w-0 text-sm wrap-anywhere">
              {countText({ query, valid, total, current, complete })}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onStep(-1)}
              disabled={total === 0}
            >
              <ChevronUp className="size-4" />
              Previous
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onStep(1)}
              disabled={total === 0}
            >
              <ChevronDown className="size-4" />
              Next
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={clear}>
              <X className="size-4" />
              Clear
            </Button>
            {total > 0 && (
              <Button
                type="button"
                size="sm"
                variant="link"
                aria-expanded={listOpen}
                aria-controls={listId}
                onClick={(event) => {
                  // A click leaves focus where it was in Safari: on a line,
                  // it would go with the list.
                  event.currentTarget.focus();
                  setListOpen((open) => !open);
                  setListFrom(0);
                }}
              >
                {listOpen ? "Hide results" : "Show all results"}
              </Button>
            )}
          </>
        )}
      </form>
      {searching && progress && (
        <p className="mt-1 text-sm text-muted-foreground">{progress}</p>
      )}
      {searching &&
        problems.map((problem) => (
          <p
            key={problem.key}
            className="mt-1 flex flex-wrap items-center gap-2 text-sm"
          >
            {problem.text}
            {problem.onRetry && (
              <Button
                type="button"
                size="sm"
                variant="link"
                className="h-auto p-0"
                onClick={() => {
                  field.current?.focus();
                  problem.onRetry?.();
                }}
              >
                Try again
              </Button>
            )}
          </p>
        ))}
      {listOpen && total > 0 && (
        <div
          id={listId}
          data-search-results=""
          className="mt-2 max-h-[min(18rem,40vh)] overflow-y-auto"
        >
          {from > 0 && (
            <Button
              type="button"
              size="sm"
              variant="link"
              onClick={showEarlier}
            >
              Show {Math.min(RESULTS_PER_PAGE, from)} earlier
            </Button>
          )}
          <ol
            ref={list}
            // biome-ignore lint/a11y/noRedundantRoles: Safari leaves a list out for VoiceOver once its markers are styled away, as Tailwind's reset does
            role="list"
            aria-label="Search results"
            className="divide-y divide-border rounded-md border border-border"
          >
            {listed.map((line) => (
              <li key={line.key} data-result={line.key}>
                <button
                  type="button"
                  onClick={() => onChoose(line.place)}
                  aria-current={line.place === current ? "true" : undefined}
                  className={cn(
                    "group block w-full px-3 py-2 text-left text-sm hover:bg-foreground/5 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary",
                    line.place === current &&
                      "bg-yellow-50 dark:bg-yellow-400/10"
                  )}
                >
                  <span className="block text-xs text-muted-foreground group-hover:text-foreground">
                    {line.label}
                  </span>
                  <span>
                    {line.before}
                    <mark
                      className={markClassName({
                        current: line.place === current,
                        opens: true,
                        closes: true,
                      })}
                    >
                      {line.match}
                    </mark>
                    {line.after}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {total > from + listed.length && (
            <Button type="button" size="sm" variant="link" onClick={showMore}>
              Show {Math.min(RESULTS_PER_PAGE, total - from - listed.length)}{" "}
              more
            </Button>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
