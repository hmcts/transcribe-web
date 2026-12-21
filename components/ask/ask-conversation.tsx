"use client";

import {
  ArrowUp,
  ChevronDown,
  CircleStop,
  LoaderCircle,
  Mic,
  Plus,
  Scale,
  Square,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  AnswerActions,
  type AnswerReports,
} from "@/components/ask/answer-actions";
import { AskSources } from "@/components/ask/ask-sources";
import { Button } from "@/components/ui/button";
import { useMatches } from "@/components/ask/use-matches";
import { type AskSource, TAG_LABELS } from "@/lib/ask/answer";
import {
  type AnswerBlock,
  type AnswerPart,
  blocksOf,
  provisionalNumbers,
  sourcesCited,
  whenSaid,
} from "@/lib/ask/citations";
import type { FollowedUp } from "@/lib/ask/follow-ups";
import type { Turn, useAskConversation } from "@/lib/ask/use-ask-conversation";
import { canDictate, useAskDictation } from "@/lib/ask/use-ask-dictation";
import { cn } from "@/lib/utils";
import { useJurisdiction } from "@/providers/jurisdiction";

const MAX_QUESTION_CHARS = 500;
const TOO_LONG = "Enter a question of 500 characters or fewer";
const BOX_MAX_HEIGHT_PX = 140;
const DICTATE = "Dictate your question";

/** What was in the box before the judge spoke, then what they said. */
function withSpoken(before: string, said: string): string {
  if (said === "") return before;
  return before.trim() === "" ? said : `${before.trimEnd()} ${said}`;
}

function dictated(said: string, answering: boolean): string {
  const stop = /[.?!]$/.test(said) ? "" : ".";
  const then = answering
    ? "Press Enter to send it once this answer has finished."
    : "Press Enter to send.";
  return `Dictated: ${said}${stop} ${then}`;
}

/** Questions to try before the first, as the Immigration and Asylum Chamber or any other jurisdiction puts them. */
const SUGGESTIONS: Record<"IAC" | "other", readonly string[]> = {
  IAC: [
    "Summarise the appellant's evidence",
    "Where was the date discrepancy raised?",
    "Play the break",
    "Which words need checking?",
  ],
  other: [
    "Summarise the evidence",
    "When did the hearing break?",
    "Play the break",
    "Which words need checking?",
  ],
};

export interface AskConversationProps {
  heading: ReactNode;
  hearingId: string;
  caseReference: string;
  transcriptReady: boolean;
  severalDays: boolean;
  conversation: ReturnType<typeof useAskConversation>;
  reports: AnswerReports;
  draft: string;
  onDraftChange: (draft: string) => void;
  boxRef: RefObject<HTMLTextAreaElement | null>;
  savedScroll: MutableRefObject<number>;
  /** The turns the judge has seen, kept while the panel is closed: one added then is scrolled to when it opens. */
  turnsSeen: MutableRefObject<number>;
  /** Whether the panel is open: while it closes, a new turn waits to be scrolled to. */
  open: boolean;
  /** Whether the judge is dictating, for the panel: it then goes nowhere when an answer comes. */
  dictating: MutableRefObject<boolean>;
  /** The source last shown on the page: which answer's, and its place in that answer's list. */
  shown: { turnId: number; place: number } | null;
  announce: (text: string) => void;
  onShowPassage: (
    turnId: number,
    place: number,
    source: AskSource,
    play: boolean
  ) => void;
  /** Answers a follow-up here, if the question is one (DIAAT-535). */
  onFollowUp: (question: string) => FollowedUp;
  onMinimise: () => void;
  onStartAgain: () => void;
}

export function AskConversation({
  heading,
  hearingId,
  caseReference,
  transcriptReady,
  severalDays,
  conversation,
  reports,
  draft,
  onDraftChange,
  boxRef,
  savedScroll,
  turnsSeen,
  open,
  dictating,
  shown,
  announce,
  onShowPassage,
  onFollowUp,
  onMinimise,
  onStartAgain,
}: AskConversationProps) {
  const { turns, answering, ask, stop } = conversation;
  const [problem, setProblem] = useState<string | null>(null);
  const jurisdiction = useJurisdiction().current?.code;
  const reducedMotion = useMatches("(prefers-reduced-motion: reduce)");
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastTurnRef = useRef<HTMLElement>(null);
  const boxId = useId();
  const hintId = useId();
  const problemId = useId();
  const voiceProblemId = useId();
  const dictable = canDictate();
  const typedBefore = useRef("");
  // What the box held when listening began, then what dictation last put there: Speech's final
  // form replaces it only while it's still there.
  const dictatedText = useRef<string | null>(null);
  const draftNow = useRef(draft);
  draftNow.current = draft;
  const [voiceProblem, setVoiceProblem] = useState<string | null>(null);
  const heard = (said: string) => {
    const text = withSpoken(typedBefore.current, said);
    dictatedText.current = text;
    onDraftChange(text);
  };
  const dictation = useAskDictation({
    onHeard: heard,
    onDone: (said) => {
      heard(said);
      // Focus comes back to the box only from within Ask, or from nowhere.
      const focused = document.activeElement;
      const panel = scrollerRef.current?.parentElement;
      if (!focused || focused === document.body || panel?.contains(focused)) {
        boxRef.current?.focus();
      }
      announce(dictated(said, answering));
    },
    onFinalAfterStop: (said) => {
      if (draftNow.current === dictatedText.current) heard(said);
    },
    onProblem: (message) => {
      setVoiceProblem(message);
      announce(message);
    },
  });
  const listening = dictation.listening !== "off";
  dictating.current = listening;
  useEffect(
    () => () => {
      dictating.current = false;
    },
    [dictating]
  );
  const heardBefore = useRef(dictation.listening);
  useEffect(() => {
    if (dictation.listening === "on" && heardBefore.current !== "on") {
      announce("Listening");
    }
    heardBefore.current = dictation.listening;
  });
  const describedBy = [
    problem && problemId,
    voiceProblem && voiceProblemId,
    hintId,
  ]
    .filter(Boolean)
    .join(" ");

  // Back where the judge left it, however the panel was shown then, or at a
  // turn added while it was closed. Either, however often it's run.
  const unseen = useRef(turns.length > turnsSeen.current);
  useLayoutEffect(() => {
    if (unseen.current) lastTurnRef.current?.scrollIntoView({ block: "start" });
    else if (scrollerRef.current) {
      scrollerRef.current.scrollTop = savedScroll.current;
    }
  }, [savedScroll]);

  useEffect(() => {
    if (!open) return;
    if (turns.length > turnsSeen.current) {
      lastTurnRef.current?.scrollIntoView({
        block: "start",
        behavior: reducedMotion ? "auto" : "smooth",
      });
    }
    turnsSeen.current = turns.length;
  }, [open, turns.length, reducedMotion, turnsSeen]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `draft` is not read here, it only says the box must be measured again
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, BOX_MAX_HEIGHT_PX)}px`;
  }, [draft, boxRef]);

  const send = () => {
    if (answering) return;
    const question = draft.trim();
    if (question === "") {
      setProblem(null);
      announce("Type a question first");
      return;
    }
    // Counted as the API counts it: characters, not UTF-16 code units.
    if (Array.from(question).length > MAX_QUESTION_CHARS) {
      setProblem(TOO_LONG);
      announce(TOO_LONG);
      return;
    }
    const followed = onFollowUp(question);
    if (followed?.problem) {
      setProblem(followed.problem);
      announce(followed.problem);
      return;
    }
    setProblem(null);
    setVoiceProblem(null);
    if (listening) dictation.drop();
    onDraftChange("");
    if (!followed) void ask(question);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // An Enter that ends a composition (Japanese, Chinese, Korean input) isn't a send.
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return;
    }
    event.preventDefault();
    send();
  };

  const onStop = () => {
    stop();
    boxRef.current?.focus();
  };

  const onDictate = () => {
    if (listening) {
      dictation.stop();
      announce("Stopped dictating");
      return;
    }
    setVoiceProblem(null);
    typedBefore.current = draft;
    dictatedText.current = draft;
    void dictation.start();
  };

  return (
    <>
      <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          {heading}
          <p className="text-sm text-muted-foreground wrap-anywhere">
            Answers come only from the transcript of {caseReference}.
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {turns.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9"
              aria-label="Start a new conversation"
              title="Start a new conversation"
              onClick={onStartAgain}
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label="Minimise Ask"
            title="Minimise Ask"
            onClick={onMinimise}
          >
            <ChevronDown aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onScroll={(event) => {
          savedScroll.current = event.currentTarget.scrollTop;
        }}
      >
        {turns.length === 0 ? (
          <EmptyState
            canSay={dictable}
            suggestions={
              transcriptReady
                ? SUGGESTIONS[jurisdiction === "IAC" ? "IAC" : "other"]
                : []
            }
            onAsk={(question) => {
              setProblem(null);
              setVoiceProblem(null);
              if (listening) dictation.drop();
              void ask(question);
              boxRef.current?.focus();
            }}
          />
        ) : (
          turns.map((turn, index) => (
            <TurnView
              key={turn.id}
              ref={index === turns.length - 1 ? lastTurnRef : undefined}
              hearingId={hearingId}
              turn={turn}
              severalDays={severalDays}
              reducedMotion={reducedMotion}
              shownPlace={shown?.turnId === turn.id ? shown.place : null}
              reports={reports}
              announce={announce}
              onShowPassage={(place, source, play) =>
                onShowPassage(turn.id, place, source, play)
              }
            />
          ))
        )}
      </div>

      <form className="border-t border-border px-4 py-3" onSubmit={onSubmit}>
        <label htmlFor={boxId} className="sr-only">
          Your question about this hearing
        </label>
        <div className="flex items-end gap-2">
          <textarea
            ref={boxRef}
            id={boxId}
            rows={1}
            value={draft}
            placeholder={
              dictation.listening === "on"
                ? "Listening\u2026"
                : dictation.listening === "starting"
                  ? "Connecting\u2026"
                  : "Ask about this hearing"
            }
            aria-describedby={describedBy}
            aria-invalid={problem ? true : undefined}
            onChange={(event) => {
              // Typing takes over from the microphone.
              if (listening) {
                dictation.drop();
                announce("Stopped dictating");
              }
              onDraftChange(event.target.value);
              if (problem) setProblem(null);
              if (voiceProblem) setVoiceProblem(null);
            }}
            onKeyDown={onKeyDown}
            className={cn(
              "min-h-10 w-full resize-none overflow-y-auto rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              problem && "border-destructive"
            )}
            style={{ maxHeight: BOX_MAX_HEIGHT_PX }}
          />
          {dictable && (
            <Button
              type="button"
              size="icon"
              variant={listening ? "default" : "outline"}
              className="shrink-0"
              aria-pressed={listening}
              aria-label={DICTATE}
              title={DICTATE}
              onClick={onDictate}
            >
              {listening ? (
                <CircleStop aria-hidden="true" className="size-4" />
              ) : (
                <Mic aria-hidden="true" className="size-4" />
              )}
            </Button>
          )}
          {answering ? (
            <Button
              type="button"
              size="icon"
              variant="outline"
              className="shrink-0"
              aria-label="Stop answering"
              title="Stop answering"
              onClick={onStop}
            >
              <Square aria-hidden="true" className="size-4" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="shrink-0"
              aria-label="Send"
              title="Send"
            >
              <ArrowUp aria-hidden="true" className="size-4" />
            </Button>
          )}
        </div>
        {problem && (
          <p id={problemId} className="mt-2 text-sm text-destructive">
            {problem}
          </p>
        )}
        {voiceProblem && (
          <p id={voiceProblemId} className="mt-2 text-sm text-destructive">
            {voiceProblem}
          </p>
        )}
        <p id={hintId} className="mt-2 text-xs text-muted-foreground">
          Enter sends, Shift+Enter adds a line. Answers can be wrong, so check
          the source.
        </p>
      </form>
    </>
  );
}

function EmptyState({
  canSay,
  suggestions,
  onAsk,
}: {
  canSay: boolean;
  suggestions: readonly string[];
  onAsk: (question: string) => void;
}) {
  const tryId = useId();
  return (
    <div className="space-y-3 text-sm">
      <h3 className="text-base font-semibold">Find anything in this hearing</h3>
      <p>
        Ask in your own words{canSay ? ", or say it" : ""}. Every answer links
        to the moment in the recording, so you can listen before you rely on it.
      </p>
      {suggestions.length === 0 ? (
        <p>The transcript isn't ready yet. You can ask once it is.</p>
      ) : (
        <div role="group" aria-labelledby={tryId}>
          <p
            id={tryId}
            className="mb-2 text-xs font-semibold text-muted-foreground"
          >
            Try
          </p>
          <ul className="flex flex-col items-start gap-2">
            {suggestions.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  onClick={() => onAsk(question)}
                  className="rounded-full border border-border px-3 py-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {question}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-muted-foreground">
        It finds and summarises what was said. It doesn't make findings or
        suggest an outcome.
      </p>
    </div>
  );
}

interface TurnViewProps {
  ref?: RefObject<HTMLElement | null>;
  hearingId: string;
  turn: Turn;
  severalDays: boolean;
  reducedMotion: boolean;
  shownPlace: number | null;
  reports: AnswerReports;
  announce: (text: string) => void;
  onShowPassage: (place: number, source: AskSource, play: boolean) => void;
}

function TurnView({
  ref,
  hearingId,
  turn,
  severalDays,
  reducedMotion,
  shownPlace,
  reports,
  announce,
  onShowPassage,
}: TurnViewProps) {
  const headingId = useId();
  const writing = turn.state === "searching" || turn.state === "answering";
  // With reduced motion an answer isn't written out as it comes: it's shown when it's complete.
  const showText =
    turn.text !== "" && (turn.state !== "answering" || !reducedMotion);
  const complete = turn.state === "done";
  const blocks = showText ? blocksOf(turn.text, complete) : [];

  return (
    <section
      ref={ref}
      aria-labelledby={headingId}
      className="mb-6 scroll-mt-2 last:mb-0 last:min-h-full"
    >
      <h3 id={headingId} className="mb-2 text-sm font-semibold wrap-anywhere">
        <span className="sr-only">You asked:</span> {turn.question}
      </h3>
      {writing && !showText && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle
            aria-hidden="true"
            className={cn("size-4", !reducedMotion && "animate-spin")}
          />
          Searching the transcript
        </p>
      )}
      {turn.tag && blocks.length > 0 && (
        <p className="mb-2 inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium">
          {turn.tag === "for_you_to_decide" && (
            <Scale aria-hidden="true" className="size-3.5" />
          )}
          {TAG_LABELS[turn.tag]}
        </p>
      )}
      {blocks.length > 0 && (
        <AnswerText
          blocks={blocks}
          sources={complete ? turn.sources : null}
          severalDays={severalDays}
          onCite={(place, source) => onShowPassage(place, source, false)}
        />
      )}
      {turn.state === "stopped" && (
        <p className="mt-2 text-sm text-muted-foreground">
          You stopped this answer.
        </p>
      )}
      {turn.state === "failed" && (
        <p className="mt-2 text-sm text-destructive">{turn.problem}</p>
      )}
      {complete && turn.sources.length > 0 && (
        <AskSources
          sources={turn.sources}
          severalDays={severalDays}
          noteWordsToCheck={turn.tag !== "for_you_to_decide"}
          shownPlace={shownPlace}
          onShowPassage={onShowPassage}
        />
      )}
      {complete && (
        <AnswerActions
          hearingId={hearingId}
          turnId={turn.id}
          text={turn.text}
          tag={turn.tag}
          sources={turn.sources}
          severalDays={severalDays}
          reports={reports}
          announce={announce}
        />
      )}
    </section>
  );
}

interface AnswerTextProps {
  blocks: AnswerBlock[];
  /** The answer's sources once it's complete; null while it's being written. */
  sources: AskSource[] | null;
  severalDays: boolean;
  onCite: (place: number, source: AskSource) => void;
}

function AnswerText({ blocks, sources, severalDays, onCite }: AnswerTextProps) {
  const provisional = sources ? null : provisionalNumbers(blocks);
  const partsOf = (parts: AnswerPart[]) =>
    parts.map((part, index) => {
      const key = `${index}`;
      if (part.kind === "text") return <span key={key}>{part.text}</span>;
      if (provisional) {
        const numbers = part.ranges.flatMap(([first, last]) =>
          first === last ? [first] : [first, last]
        );
        return (
          <span
            key={key}
            aria-hidden="true"
            className="mx-0.5 text-xs text-muted-foreground"
          >
            {numbers.map((n) => provisional.get(n)).join(", ")}
          </span>
        );
      }
      const named = sourcesCited(part.ranges, sources ?? []);
      // A number in brackets that names no source is the answer's own text: a year, say.
      if (named.length === 0) return <span key={key}>{part.written}</span>;
      return (
        <span key={key}>
          {named.map((source) => {
            const place = (sources ?? []).indexOf(source);
            return (
              <button
                key={source.n}
                type="button"
                aria-label={`Source ${place + 1}: ${source.speaker} at ${whenSaid(source, severalDays)}`}
                onClick={() => onCite(place, source)}
                className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1 align-baseline text-xs font-medium text-foreground hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {place + 1}
              </button>
            );
          })}
        </span>
      );
    });

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((block, index) => {
        const key = `${index}`;
        if (block.kind === "paragraph") {
          return <p key={key}>{partsOf(block.parts)}</p>;
        }
        const List = block.ordered ? "ol" : "ul";
        return (
          <List
            key={key}
            className={cn(
              "space-y-1 pl-5",
              block.ordered ? "list-decimal" : "list-disc"
            )}
          >
            {block.items.map((item, at) => (
              <li key={`${at}`}>{partsOf(item)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
