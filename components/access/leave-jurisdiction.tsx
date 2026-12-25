"use client";

import { useId, useRef, useState } from "react";
import { switchFailedMessage } from "@/components/access/context-switcher";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { describeRefusal } from "@/lib/access/refusal-messages";
import { jurisdictionsOf } from "@/lib/access/types";
import { JurisdictionSwitchError } from "@/lib/jurisdiction-switch";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

const SELECT_CLASS =
  "h-10 w-full max-w-sm min-w-0 rounded-md border border-input bg-background px-2 text-base text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Why a leave stopped, in words: the API's refusal if it refused, else what to do about the tab's work. */
export function leaveFailedMessage(error: unknown): string {
  const step = error instanceof JurisdictionSwitchError ? error.step : "switch";
  if (step === "switch") {
    return describeRefusal(
      error instanceof JurisdictionSwitchError ? error.cause : error,
      {},
      "Could not leave the jurisdiction. You still have your roles there. Try again."
    );
  }
  if (step === "save") {
    return "Your work could not be saved, so you have not left. Try again.";
  }
  return switchFailedMessage(error, "where you are");
}

/**
 * The danger zone on Your access (prototype `views.account`, content-9): one button that opens a
 * confirm naming the jurisdiction, then leaves with the live action. It is the last thing on the
 * page, so it is never next to Ask for access, Check again or Sign out (AC-X13).
 *
 * The confirm is the kit's `ConfirmDialog` (AC-X13). No jurisdiction is chosen when the dialog
 * opens, and Leave is refused until one is, so a stray Enter cannot leave: `confirm` throws,
 * which keeps the dialog open with the refusal on screen (AC-X7). Other failures are handled
 * here (a toast and the same words on the page), so the dialog closes on them. While a leave is
 * in flight, and after it worked until the tab reloads, the dialog stays open with both buttons
 * ignoring presses.
 */
export function LeaveJurisdiction() {
  const { assignments, leaveJurisdiction } = useAccess();
  const jurisdictions = jurisdictionsOf(assignments);
  const headingId = useId();
  const selectId = useId();
  const select = useRef<HTMLSelectElement>(null);
  const [code, setCode] = useState("");
  const [refused, setRefused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Why the last leave failed: the dialog has closed, so the words stay on the page too (D24).
  const [failure, setFailure] = useState<string | null>(null);

  const chosen = jurisdictions.find((j) => j.code === code);

  // However the dialog closes (Cancel, Escape, done), the next time starts with nothing chosen.
  const onOpenChange = (next: boolean) => {
    if (next) return;
    setCode("");
    setRefused(false);
  };

  const confirm = async () => {
    if (!chosen) {
      setRefused(true);
      select.current?.focus();
      // Stays open: ConfirmDialog keeps the dialog for a confirm that throws.
      throw new Error("Choose a jurisdiction");
    }
    setLeaving(true);
    setFailure(null);
    try {
      await leaveJurisdiction(chosen.code);
    } catch (error) {
      // The leave failed: the dialog closes (this returns, so `ConfirmDialog` closes it) and the
      // person is back on the page. An error toast does not time out: the person may be reading
      // elsewhere (D24). The same words are on the page, under the button.
      setLeaving(false);
      const words = leaveFailedMessage(error);
      setFailure(words);
      toast.error(words);
      return;
    }
    // The leave worked and the tab is reloading. Until it does the dialog stays open, with
    // "Leaving..." showing and both buttons ignoring presses (as before the kit's dialog): a
    // `ConfirmDialog` stays busy for as long as `onConfirm` has not settled, so this does not.
    await new Promise<never>(() => undefined);
  };

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-card p-6 text-card-foreground shadow-sm"
    >
      <h2 id={headingId} className="text-xl font-semibold">
        Leave a jurisdiction
      </h2>
      <p className="text-sm text-muted-foreground">
        You'll lose every role you have there straight away. You'd need to ask
        again to come back.
      </p>
      <div>
        <ConfirmDialog
          title="Leave a jurisdiction"
          description={
            chosen
              ? `You will lose every role you hold in ${chosen.name}. An administrator would have to add you again, or you would have to ask for access.`
              : "Choose the jurisdiction you want to leave. You will lose every role you hold there."
          }
          confirmLabel={chosen ? `Leave ${chosen.name}` : "Leave"}
          destructive
          onConfirm={confirm}
          onOpenChange={onOpenChange}
          trigger={
            <Button
              type="button"
              variant="outline"
              className="border-destructive/60 text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={jurisdictions.length === 0}
            >
              Leave a jurisdiction…
            </Button>
          }
        >
          <Field
            id={selectId}
            label="Jurisdiction"
            error={refused && !chosen ? "Choose a jurisdiction" : undefined}
          >
            {(control) => (
              <select
                {...control}
                ref={select}
                className={cn(
                  SELECT_CLASS,
                  refused && !chosen && "border-destructive"
                )}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              >
                <option value="">Choose a jurisdiction</option>
                {jurisdictions.map((j) => (
                  <option key={j.code} value={j.code}>
                    {j.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {/* On the page before it says anything: a status inserted with its text is often not
              announced. */}
          <p role="status" className="text-sm text-muted-foreground">
            {leaving ? "Leaving..." : ""}
          </p>
        </ConfirmDialog>
      </div>
      {failure && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {failure}
        </p>
      )}
    </section>
  );
}
