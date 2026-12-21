"use client";

import { Copy, Flag } from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { AskSource, AskTag } from "@/lib/ask/answer";
import { answerToCopy } from "@/lib/ask/copy";
import {
  type FeedbackReport,
  type SendResult,
  sendFeedback,
} from "@/lib/feedback/send-feedback";
import type { TechnicalDetails } from "@/lib/feedback/technical-details";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { useFeedback } from "@/providers/feedback";

/**
 * Copy and Report a problem, under a complete answer (DIAAT-537). Copy takes
 * the answer with its sources. A report goes to the Feedback reports store
 * (DIAAT-461) as a problem: what's wrong, the hearing, who sent it and the
 * page's details, never the question or the answer. It can be started only
 * while reports can be sent; one started, or being sent, is seen through.
 */

export const COPIED = "Answer copied, with its sources";
export const COPIED_ALONE = "Answer copied";
export const NOT_COPIED =
  "The answer couldn't be copied. Select its text and copy that instead.";
export const REPORT_SENT = "Report sent. Thank you.";
export const SAY_WHATS_WRONG = "Select what's wrong";

export const REASONS = [
  {
    value: "says_what_source_doesnt",
    label: "It says something the source doesn't",
  },
  { value: "missed_something", label: "It missed something that was said" },
  { value: "wrong_passage", label: "The source is the wrong passage" },
  { value: "something_else", label: "Something else" },
] as const;

type Reason = (typeof REASONS)[number]["value"];

export const NOT_SENT: Record<
  Exclude<SendResult, { sent: true }>["reason"],
  string
> = {
  too_many:
    "You've sent a lot of feedback and reports recently. Try again later.",
  too_large: "Your report couldn't be sent. Try again.",
  switched_off: "Reports can't be sent from BenchNotes at the moment.",
  hearing_not_found:
    "This hearing can't be found now, so the report can't be sent.",
  context_changed:
    "The jurisdiction or role you're working as has changed in another tab. Reload the page, then ask again and report the answer.",
  failed: "Your report couldn't be sent. Try again.",
};

type Outcome = (result: SendResult) => void;

/**
 * Each answer's report being sent, and what was last said by its Copy, kept
 * by the panel so that they outlast the view: Ask minimised, or moved between
 * column and sheet, while a report is sent. An answer's open Report dialog
 * takes how its report went; with none open, it's said by Copy.
 */
export function useAnswerReports(announce: (text: string) => void) {
  const [sending, setSending] = useState<ReadonlySet<number>>(() => new Set());
  const [said, setSaid] = useState<ReadonlyMap<number, string>>(
    () => new Map()
  );
  const inFlight = useRef(new Set<number>());
  const dialogs = useRef(new Map<number, Outcome>());

  const show = useCallback((turnId: number, words: string | null) => {
    setSaid((now) => {
      const next = new Map(now);
      if (words === null) next.delete(turnId);
      else next.set(turnId, words);
      return next;
    });
  }, []);

  const say = useCallback(
    (turnId: number, words: string) => {
      show(turnId, words);
      announce(words);
    },
    [announce, show]
  );

  const send = useCallback(
    async (turnId: number, report: FeedbackReport) => {
      if (inFlight.current.has(turnId)) return;
      inFlight.current.add(turnId);
      setSending((now) => new Set(now).add(turnId));
      let result: SendResult;
      try {
        result = await holdJurisdictionSwitch(sendFeedback(report));
      } catch {
        result = { sent: false, reason: "failed" };
      } finally {
        inFlight.current.delete(turnId);
        setSending((now) => {
          const next = new Set(now);
          next.delete(turnId);
          return next;
        });
      }
      const dialog = dialogs.current.get(turnId);
      if (dialog) dialog(result);
      else say(turnId, result.sent ? REPORT_SENT : NOT_SENT[result.reason]);
    },
    [say]
  );

  const takeOutcome = useCallback((turnId: number, take: Outcome) => {
    dialogs.current.set(turnId, take);
    return () => {
      if (dialogs.current.get(turnId) === take) dialogs.current.delete(turnId);
    };
  }, []);

  return { sending, said, show, say, send, takeOutcome };
}

export type AnswerReports = ReturnType<typeof useAnswerReports>;

interface AnswerActionsProps {
  hearingId: string;
  turnId: number;
  text: string;
  tag?: AskTag;
  sources: readonly AskSource[];
  severalDays: boolean;
  reports: AnswerReports;
  announce: (text: string) => void;
}

export function AnswerActions({
  hearingId,
  turnId,
  text,
  tag,
  sources,
  severalDays,
  reports,
  announce,
}: AnswerActionsProps) {
  const { enabled, pageDetails } = useFeedback();
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<Reason | "">("");
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const status = reports.said.get(turnId) ?? null;
  const sending = reports.sending.has(turnId);
  const details = useRef<TechnicalDetails | null>(null);
  // Said once focus is back on Report a problem, so that moving it there doesn't cut this short.
  const sentFromDialog = useRef(false);
  const copyButton = useRef<HTMLButtonElement>(null);
  const firstReason = useRef<HTMLButtonElement>(null);
  const reasonsId = useId();
  const problemId = useId();
  const { show, say, takeOutcome } = reports;

  useEffect(() => {
    if (!reporting) return;
    return takeOutcome(turnId, (result) => {
      if (result.sent) {
        sentFromDialog.current = true;
        show(turnId, REPORT_SENT);
        setReporting(false);
      } else {
        setFailure(NOT_SENT[result.reason]);
      }
    });
  }, [reporting, show, takeOutcome, turnId]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        answerToCopy(text, sources, severalDays, tag)
      );
      say(turnId, sources.length > 0 ? COPIED : COPIED_ALONE);
    } catch {
      say(turnId, NOT_COPIED);
    }
  };

  const openReport = (opening: boolean) => {
    if (opening && !sending) {
      details.current = pageDetails();
      setReason("");
      setProblem(null);
      setFailure(null);
      show(turnId, null);
    }
    setReporting(opening);
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const chosen = REASONS.find((option) => option.value === reason);
    if (!chosen) {
      setProblem(SAY_WHATS_WRONG);
      firstReason.current?.focus();
      return;
    }
    setProblem(null);
    setFailure(null);
    const report: FeedbackReport = {
      kind: "problem",
      description: `Ask about this hearing: ${chosen.label}.`,
      may_contact: false,
      technical: details.current ?? pageDetails(),
      hearing: { hearing_id: hearingId },
    };
    await reports.send(turnId, report);
  };

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          ref={copyButton}
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5 px-2 text-muted-foreground"
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" className="size-4" />
          Copy
        </Button>
        {(enabled || reporting || sending) && (
          <Dialog open={reporting} onOpenChange={openReport}>
            {enabled && (
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 px-2 text-muted-foreground"
                >
                  <Flag aria-hidden="true" className="size-4" />
                  Report a problem
                </Button>
              </DialogTrigger>
            )}
            <DialogContent
              className="max-h-[90dvh] overflow-y-auto"
              onCloseAutoFocus={(event) => {
                if (!enabled) {
                  event.preventDefault();
                  copyButton.current?.focus();
                }
                if (sentFromDialog.current) {
                  sentFromDialog.current = false;
                  announce(REPORT_SENT);
                }
              }}
            >
              <form onSubmit={send} className="grid gap-4">
                <DialogHeader>
                  <DialogTitle>Report a problem with this answer</DialogTitle>
                  <DialogDescription>
                    This tells the BenchNotes team what's wrong, which hearing
                    it was and who sent it, with the page's technical details.
                    It doesn't send your question or the answer, and it doesn't
                    change the transcript.
                  </DialogDescription>
                </DialogHeader>
                <fieldset className="flex flex-col gap-3">
                  <legend id={reasonsId} className="mb-3 font-semibold">
                    What's wrong?
                  </legend>
                  {problem && (
                    <p
                      id={problemId}
                      className="text-sm font-medium text-destructive dark:text-red-400"
                    >
                      <span className="sr-only">Error: </span>
                      {problem}
                    </p>
                  )}
                  <RadioGroup
                    value={reason}
                    onValueChange={(value) => {
                      setReason(value as Reason);
                      setProblem(null);
                    }}
                    aria-labelledby={reasonsId}
                    aria-describedby={problem ? problemId : undefined}
                    aria-invalid={problem ? true : undefined}
                    className="gap-3"
                  >
                    {REASONS.map((option, index) => (
                      <div
                        key={option.value}
                        className="flex items-center gap-3"
                      >
                        <RadioGroupItem
                          ref={index === 0 ? firstReason : undefined}
                          id={`${reasonsId}-${option.value}`}
                          value={option.value}
                        />
                        <Label htmlFor={`${reasonsId}-${option.value}`}>
                          {option.label}
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                </fieldset>
                {failure && (
                  <p
                    role="alert"
                    className="text-sm font-medium text-destructive dark:text-red-400"
                  >
                    {failure}
                  </p>
                )}
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openReport(false)}
                  >
                    Cancel
                  </Button>
                  {/* Not disabled: a disabled button loses focus, which would leave the dialog. */}
                  <Button
                    type="submit"
                    aria-disabled={sending || undefined}
                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  >
                    {sending ? "Sending..." : "Send report"}
                  </Button>
                </DialogFooter>
                <p className="sr-only" role="status">
                  {sending ? "Sending your report" : ""}
                </p>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {status && <p className="mt-1 text-xs text-muted-foreground">{status}</p>}
    </div>
  );
}
