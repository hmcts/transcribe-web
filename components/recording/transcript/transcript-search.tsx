"use client";

import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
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
  lines: (count: number) => SearchResultLine[];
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
    if (searching && draft === query && total > 0) {
      onStep(1);
      return;
    }
    setShown(RESULTS_PER_PAGE);
    onSearch(draft);
  };

  const stepBack = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || !event.shiftKey) return;
    event.preventDefault();
    if (searching && draft === query && total > 0) onStep(-1);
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

  const listed = listOpen ? lines(Math.min(shown, total)) : [];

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
          onKeyDown={stepBack}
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
                onClick={() => setListOpen((open) => !open)}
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
          <ol
            ref={list}
            // biome-ignore lint/a11y/noRedundantRoles: Safari leaves a list out for VoiceOver once its markers are styled away, as Tailwind's reset does
            role="list"
            aria-label="Search results"
            className="divide-y divide-border rounded-md border border-border"
          >
            {listed.map((line) => (
              <li key={line.key}>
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
          {total > listed.length && (
            <Button type="button" size="sm" variant="link" onClick={showMore}>
              Show {Math.min(RESULTS_PER_PAGE, total - listed.length)} more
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
