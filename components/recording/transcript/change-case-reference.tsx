"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { checkCaseReference } from "@/lib/recording/case-reference";
import { cn } from "@/lib/recording/utils";

interface ChangeCaseReferenceProps {
  caseReference: string;
  // Rejects with an Error whose message is for the user.
  onSave: (caseReference: string) => Promise<void>;
  /**
   * "workspace": the control under the hearing workspace's title (DIAAT-556). Escape cancels and
   * gives focus back to the opener, and the opener is at least 24 px high (WCAG 2.5.8). The
   * default, "page", is the live control on the old hearing page, unchanged.
   */
  variant?: "page" | "workspace";
}

/** "Change case reference", then the reference and Save (DIAAT-459). */
export function ChangeCaseReference({
  caseReference,
  onSave,
  variant = "page",
}: ChangeCaseReferenceProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(caseReference);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A new alert each time, so the same message is read out again.
  const [errorShown, setErrorShown] = useState(0);
  const inputId = useId();
  const errorId = useId();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // Where focus goes once the control opens or closes: the field, or back to
  // the button that opened it.
  const focusNext = useRef<"input" | "opener" | null>(null);

  useEffect(() => {
    if (saving) return;
    const target = focusNext.current;
    focusNext.current = null;
    // Not when the person has moved to another control while it was saving.
    const active = document.activeElement;
    if (active && active !== document.body && !form.current?.contains(active)) {
      return;
    }
    if (target === "input" && editing) input.current?.focus();
    if (target === "opener" && !editing) opener.current?.focus();
  }, [editing, saving]);

  const close = () => {
    focusNext.current = "opener";
    setEditing(false);
  };

  const fail = (message: string) => {
    setError(message);
    setErrorShown((shown) => shown + 1);
  };

  if (!editing) {
    return (
      <button
        ref={opener}
        type="button"
        className={cn(
          "text-sm text-primary hover:underline",
          variant === "workspace" && "inline-flex min-h-6 items-center"
        )}
        onClick={() => {
          setValue(caseReference);
          setError(null);
          focusNext.current = "input";
          setEditing(true);
        }}
      >
        Change case reference
      </button>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const checked = checkCaseReference(value);
    if (!checked.ok) {
      fail(checked.error);
      input.current?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(checked.caseReference);
      close();
    } catch (err) {
      fail(
        err instanceof Error
          ? err.message
          : "The case reference could not be changed."
      );
      focusNext.current = "input";
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      ref={form}
      onSubmit={submit}
      onKeyDown={
        variant === "workspace"
          ? (e) => {
              // Escape cancels (the old page has no such key). Not while saving: the field and
              // the buttons are disabled then, and the save has been sent. Stopped here so an
              // open drawer or menu around the header does not also close.
              if (e.key !== "Escape" || saving) return;
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          : undefined
      }
      noValidate
      className="flex flex-wrap items-end gap-2 text-sm"
    >
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
        <label htmlFor={inputId} className="font-medium">
          Case reference
        </label>
        <input
          id={inputId}
          ref={input}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={saving}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            "w-full max-w-md rounded-md border px-2 py-1 focus:outline-none focus:ring-2 focus:ring-primary",
            error ? "border-destructive" : "border-border"
          )}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={saving}
          onClick={close}
        >
          Cancel
        </Button>
      </div>
      {error && (
        <p
          key={errorShown}
          id={errorId}
          role="alert"
          className="w-full text-destructive dark:text-red-400"
        >
          {error}
        </p>
      )}
    </form>
  );
}
