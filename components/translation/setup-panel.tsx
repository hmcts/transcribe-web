"use client";

import { Loader2, Mic } from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { TranslationKey } from "@/components/translation/translation-notices";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/focus";
import { Notice } from "@/components/ui/notice";
import {
  fetchTranslationLanguages,
  type LanguagesResult,
} from "@/lib/translation/api";
import { failureText, TRANSLATION_COPY } from "@/lib/translation/copy";
import {
  SORANI_NOTE,
  type TranslationLanguage,
} from "@/lib/translation/languages";
import type { Failure } from "@/lib/translation/state";
import { cn } from "@/lib/utils";

export interface SetupPanelProps {
  onStart: (language: TranslationLanguage) => void;
  onSwitchedOff: () => void;
  /** Why the last attempt stopped, shown above the form. */
  failure?: Failure | null;
  initialLanguage?: string;
}

export function SetupPanel({
  onStart,
  onSwitchedOff,
  failure,
  initialLanguage = "",
}: SetupPanelProps) {
  const selectId = useId();
  const errorId = useId();
  const noteId = useId();
  const [result, setResult] = useState<LanguagesResult | null>(null);
  const [code, setCode] = useState(initialLanguage);
  const [problem, setProblem] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setResult(null);
    const next = await fetchTranslationLanguages();
    if (current !== request.current) return;
    setResult(next);
    if (!next.ok && next.switchedOff) onSwitchedOff();
  }, [onSwitchedOff]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: load once on mount
  useEffect(() => {
    void load();
    return () => {
      request.current++;
    };
  }, []);

  const languages = result?.ok ? result.languages : [];
  const chosen = languages.find((language) => language.code === code);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!chosen) {
      setProblem(true);
      document.getElementById(selectId)?.focus();
      return;
    }
    onStart(chosen);
  };

  const describedBy =
    [
      problem && !chosen ? errorId : null,
      chosen && !chosen.speechInput ? noteId : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      <h1
        id="translation-title"
        className="text-2xl font-semibold text-foreground"
      >
        {TRANSLATION_COPY.title}
      </h1>
      <p className="mt-2 text-muted-foreground">
        Live captions of the hearing in English and the other language, shown
        alongside the interpreter.
      </p>

      {failure ? (
        <Notice variant="red" className="mt-6">
          {failureText(failure)}
        </Notice>
      ) : null}

      {result === null ? (
        <p
          className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
        >
          <Loader2
            aria-hidden="true"
            className="size-4 motion-safe:animate-spin"
          />
          Loading languages…
        </p>
      ) : !result.ok ? (
        <Notice
          variant="red"
          className="mt-6"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load()}
            >
              Try again
            </Button>
          }
        >
          {TRANSLATION_COPY.unavailable}
        </Notice>
      ) : (
        <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={selectId}
              className="text-sm font-medium text-foreground"
            >
              Language
            </label>
            {problem && !chosen ? (
              <p id={errorId} className="text-sm font-medium text-destructive">
                {TRANSLATION_COPY.chooseLanguage}
              </p>
            ) : null}
            <select
              id={selectId}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setProblem(false);
              }}
              aria-invalid={problem && !chosen ? true : undefined}
              aria-describedby={describedBy}
              className={cn(
                "h-10 w-full max-w-sm rounded-md border border-input bg-background px-3 text-base text-foreground",
                problem && !chosen && "border-destructive",
                FOCUS_RING
              )}
            >
              <option value="">Choose a language</option>
              {languages.map((language) => (
                <option key={language.code} value={language.code}>
                  {language.name} ({language.nativeName})
                </option>
              ))}
            </select>
          </div>
          {chosen && !chosen.speechInput ? (
            <Notice variant="amber" id={noteId} role="note">
              {SORANI_NOTE}
            </Notice>
          ) : null}
          <div>
            <Button type="submit">
              <Mic aria-hidden="true" />
              {TRANSLATION_COPY.start}
            </Button>
          </div>
        </form>
      )}

      <TranslationKey className="mt-8" />
    </div>
  );
}
