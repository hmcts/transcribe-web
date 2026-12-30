"use client";

import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/focus";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { splitLatinRuns } from "@/lib/translation/bidi";
import { spokenTooltip, TRANSLATION_COPY } from "@/lib/translation/copy";
import {
  halfLabel,
  htmlLang,
  isLanguage,
  RTL_FONT_STACK,
  type TranslationLanguage,
} from "@/lib/translation/languages";
import {
  latestFinal,
  newestFirst,
  type Statement,
} from "@/lib/translation/state";
import { cn } from "@/lib/utils";

const FOLLOW_THRESHOLD_PX = 8;

const SIZE_CLASS = [
  "text-[30px] font-semibold leading-[1.2] text-foreground",
  "text-[18px] leading-snug text-muted-foreground",
  "text-[15.5px] leading-snug text-muted-foreground",
];

const CHIP_CLASS =
  "ms-2 inline-flex translate-y-[-0.15em] items-center rounded px-1.5 py-px align-middle font-sans text-[11px] font-semibold uppercase leading-4 tracking-wide";

const CHIP_TONE = {
  spoken:
    "bg-muted text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))] ring-1 ring-inset ring-border",
  ai: "bg-[color:var(--bn-accent-soft,#dbeafe)] text-[color:var(--bn-accent-text,#1e40af)]",
} as const;

function Chip({
  kind,
  tooltip,
  interactive,
}: {
  kind: "spoken" | "ai";
  tooltip: string;
  interactive: boolean;
}) {
  const label = kind === "ai" ? "AI" : "Spoken";
  const className = cn(CHIP_CLASS, CHIP_TONE[kind]);
  if (!interactive) {
    return (
      <span className={className} dir="ltr" lang="en-GB" data-chip={kind}>
        {label}
      </span>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className={cn(className, "cursor-help", FOCUS_RING)}
          dir="ltr"
          lang="en-GB"
          data-chip={kind}
        >
          {label}
        </button>
      </TooltipTrigger>
      <TooltipContent lang="en-GB" dir="ltr" className="max-w-xs">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

function StatementText({ text, rtl }: { text: string; rtl: boolean }) {
  if (!rtl) return <>{text}</>;
  return (
    <>
      {splitLatinRuns(text).map((run, index) =>
        run.latin ? <bdi key={index}>{run.text}</bdi> : run.text
      )}
    </>
  );
}

function Caret() {
  return (
    <span
      aria-hidden="true"
      data-caret
      className="ms-0.5 inline-block h-[0.9em] w-[2px] translate-y-[0.1em] bg-current motion-safe:animate-pulse"
    />
  );
}

interface HalfProps {
  language: TranslationLanguage;
  english: TranslationLanguage;
  foreign: TranslationLanguage;
  statements: Statement[];
  position: "top" | "bottom";
  live: boolean;
}

function LanguageHalf({
  language,
  english,
  foreign,
  statements,
  position,
  live,
}: HalfProps) {
  const labelId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const [following, setFollowing] = useState(true);
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const label = halfLabel(language);
  const lang = htmlLang(language);

  const captureAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    for (const item of el.querySelectorAll<HTMLElement>(
      "[data-statement-id]"
    )) {
      if (item.offsetTop + item.offsetHeight > el.scrollTop) {
        anchor.current = {
          id: item.dataset.statementId ?? "",
          offset: item.offsetTop - el.scrollTop,
        };
        return;
      }
    }
    anchor.current = null;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-anchor whenever the statements change
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (followingRef.current) {
      el.scrollTop = 0;
    } else if (anchor.current) {
      const id = anchor.current.id;
      const item = Array.from(
        el.querySelectorAll<HTMLElement>("[data-statement-id]")
      ).find((node) => node.dataset.statementId === id);
      if (item) el.scrollTop = item.offsetTop - anchor.current.offset;
    }
    captureAnchor();
  }, [statements, captureAnchor]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const atTop = el.scrollTop <= FOLLOW_THRESHOLD_PX;
    followingRef.current = atTop;
    setFollowing(atTop);
    captureAnchor();
  };

  const backToLatest = () => {
    const el = scrollRef.current;
    followingRef.current = true;
    setFollowing(true);
    if (el) el.scrollTop = 0;
  };

  return (
    <section
      aria-labelledby={labelId}
      lang={lang}
      dir={language.rtl ? "rtl" : "ltr"}
      data-half={position}
      className={cn(
        "relative flex min-h-0 flex-col px-4 pt-3 sm:px-6",
        position === "bottom" && "border-t border-border bg-muted/50"
      )}
      style={language.rtl ? { fontFamily: RTL_FONT_STACK } : undefined}
    >
      <h2
        id={labelId}
        className="mb-2 font-sans text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground"
      >
        <bdi>{label}</bdi>
      </h2>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-label={`${label} captions`}
        className={cn(
          "relative min-h-0 flex-1 overflow-y-auto pb-6 [overflow-anchor:none]",
          FOCUS_RING,
          following &&
            "[mask-image:linear-gradient(to_bottom,#000_65%,transparent)]"
        )}
      >
        {statements.length === 0 ? (
          <p
            lang="en-GB"
            dir="ltr"
            className="text-[15.5px] text-muted-foreground"
          >
            Captions appear here when someone speaks.
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {statements.map((statement, index) => {
              const spoken = isLanguage(language, statement.detectedLanguage);
              const text = spoken ? statement.source : statement.translation;
              const speaker = spoken
                ? language
                : isLanguage(english, statement.detectedLanguage)
                  ? english
                  : foreign;
              return (
                <li
                  key={statement.id}
                  data-statement-id={statement.id}
                  data-final={statement.final}
                  className={SIZE_CLASS[Math.min(index, SIZE_CLASS.length - 1)]}
                >
                  {text ? (
                    <StatementText text={text} rtl={language.rtl} />
                  ) : (
                    <span className="text-muted-foreground">…</span>
                  )}
                  {live && !statement.final ? <Caret /> : null}
                  <Chip
                    kind={spoken ? "spoken" : "ai"}
                    tooltip={
                      spoken
                        ? spokenTooltip(speaker)
                        : TRANSLATION_COPY.aiTooltip
                    }
                    interactive={index === 0}
                  />
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {following ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={backToLatest}
          lang="en-GB"
          dir="ltr"
          className="absolute bottom-3 end-4 shadow-sm sm:end-6"
        >
          Back to latest
        </Button>
      )}
    </section>
  );
}

export interface SplitViewProps {
  english: TranslationLanguage;
  foreign: TranslationLanguage;
  englishFirst: boolean;
  statements: readonly Statement[];
  /** False once the session is over: a partial that never settled loses its caret. */
  live: boolean;
}

export function SplitView({
  english,
  foreign,
  englishFirst,
  statements,
  live,
}: SplitViewProps) {
  const ordered = newestFirst(statements);
  const [top, bottom] = englishFirst ? [english, foreign] : [foreign, english];
  const announced = latestFinal(statements);

  const textIn = (language: TranslationLanguage, statement: Statement) =>
    isLanguage(language, statement.detectedLanguage)
      ? statement.source
      : statement.translation;

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[1fr_1fr]">
      <LanguageHalf
        language={top}
        english={english}
        foreign={foreign}
        statements={ordered}
        position="top"
        live={live}
      />
      <LanguageHalf
        language={bottom}
        english={english}
        foreign={foreign}
        statements={ordered}
        position="bottom"
        live={live}
      />
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announced ? (
          <div key={announced.id}>
            {[top, bottom].map((language) => (
              <p key={language.code} lang={htmlLang(language)}>
                {textIn(language, announced)}
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
