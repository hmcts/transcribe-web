"use client";

import * as React from "react";

/**
 * The form-side half of the error pattern (AC-X7, P:1686-1696; the view is `Field` and
 * `ErrorSummary` in components/ui). Validate on submit, put the result in here:
 *
 *   const { errors, idFor, show, clear, summary, attempt, focusFirstInvalid } =
 *     useFieldErrors<"ref" | "date">();
 *   const onSubmit = (e) => { e.preventDefault(); const found = validate(values); show(found); ... };
 *   <ErrorSummary errors={summary} focusKey={attempt} />
 *   <Field id={idFor("ref")} label="Case reference" error={errors.ref}>...</Field>
 *
 * A form with an `ErrorSummary` lets the summary take focus (it does on mount and on every
 * `attempt`) and each of its links focus its field. A form with only one or two fields and
 * no summary calls `focusFirstInvalid()` right after `show(...)` in the same handler. It
 * does not focus at once (the new errors are not in the DOM yet); it asks for focus, and an
 * effect moves it to the first invalid control, in the order the names were given, once the
 * re-render with the new errors has committed.
 *
 * The page title starts "Error: " while `hasErrors` is true (`useErrorTitle`, or
 * `usePageTitle(..., { error: true })` once shell-10 lands). No submit button is ever
 * disabled to stop submission.
 */
export type FieldErrors<Name extends string> = Partial<Record<Name, string>>;

export interface SummaryItem {
  /** The id of the control (or fieldset) the link goes to. */
  id: string;
  message: string;
}

export interface UseFieldErrors<Name extends string> {
  errors: FieldErrors<Name>;
  hasErrors: boolean;
  /** A stable id for a field, to pass to `Field` as `id` and to link the summary to. */
  idFor: (name: Name) => string;
  /** Replace all errors with what validation found. Empty values are dropped. */
  show: (next: FieldErrors<Name>) => void;
  /** Clear one field's error (on change), or all of them. */
  clear: (name?: Name) => void;
  /** Errors as summary links, in the order the names were given to the hook (else insertion). */
  summary: SummaryItem[];
  /** Counts `show(...)` calls that found an error; pass to `ErrorSummary` as `focusKey`. */
  attempt: number;
  /**
   * Move focus to the first invalid control once the current state has rendered, so it
   * can be called straight after `show(...)` in a submit handler.
   */
  focusFirstInvalid: () => void;
}

/** The first thing inside `el` that can take focus, or `el` itself if it can. */
export function focusableWithin(el: HTMLElement): HTMLElement | null {
  const selector =
    'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';
  if (el.matches(selector)) return el;
  return el.querySelector<HTMLElement>(selector);
}

/** Focus a field by the id of its control or fieldset. */
export function focusField(id: string): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  const target = focusableWithin(el);
  if (!target) return false;
  target.focus();
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ block: "center" });
  }
  return true;
}

export function useFieldErrors<Name extends string>(
  order?: readonly Name[]
): UseFieldErrors<Name> {
  const base = React.useId().replace(/:/g, "");
  const [errors, setErrors] = React.useState<FieldErrors<Name>>({});
  const [attempt, setAttempt] = React.useState(0);
  const [focusRequest, setFocusRequest] = React.useState(0);
  const lastFocused = React.useRef(0);

  const idFor = React.useCallback(
    (name: Name) => `field-${base}-${name}`,
    [base]
  );

  const show = React.useCallback((next: FieldErrors<Name>) => {
    const kept: FieldErrors<Name> = {};
    for (const [name, message] of Object.entries(next) as [Name, unknown][]) {
      if (typeof message === "string" && message !== "") kept[name] = message;
    }
    setErrors(kept);
    if (Object.keys(kept).length > 0) setAttempt((n) => n + 1);
  }, []);

  const clear = React.useCallback((name?: Name) => {
    if (name === undefined) {
      setErrors({});
      return;
    }
    setErrors((current) => {
      if (!(name in current)) return current;
      const { [name]: _removed, ...rest } = current;
      return rest as FieldErrors<Name>;
    });
  }, []);

  const names = React.useMemo(() => {
    const present = Object.keys(errors) as Name[];
    if (!order) return present;
    const known = order.filter((name) => name in errors);
    return [...known, ...present.filter((name) => !order.includes(name))];
  }, [errors, order]);

  const summary = React.useMemo(
    () =>
      names.map((name) => ({
        id: idFor(name),
        message: errors[name] as string,
      })),
    [names, errors, idFor]
  );

  // Focus follows the committed state: `focusFirstInvalid()` only bumps a counter, and this
  // runs after the render that has the new errors (and their `aria-invalid` fields) in the DOM.
  React.useEffect(() => {
    if (focusRequest === lastFocused.current) return;
    lastFocused.current = focusRequest;
    for (const item of summary) {
      if (focusField(item.id)) return;
    }
  }, [focusRequest, summary]);

  const focusFirstInvalid = React.useCallback(() => {
    setFocusRequest((n) => n + 1);
  }, []);

  return {
    errors,
    hasErrors: names.length > 0,
    idFor,
    show,
    clear,
    summary,
    attempt,
    focusFirstInvalid,
  };
}
