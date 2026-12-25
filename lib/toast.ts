import type { MouseEvent, ReactNode } from "react";

/**
 * The toast engine (DIAAT-550a, D24, shell-8-toasts).
 *
 * A small project-owned store with the call shape the app already uses from sonner
 * (`toast.success(...)`, `toast.error(...)`, `toast.promise(...)`, `toast.dismiss(id)`),
 * so a call site changes only its import. `components/ui/toast-host.tsx` renders it.
 *
 * Timing rules (D24, accessibility lead to confirm):
 * - success, info and plain messages time out after 7 s, or 12 s when there is an action
 *   (or a cancel button), and the timer pauses while the toast is hovered or focused
 *   (WCAG 2.2.1; the pausing itself is in the host, which owns the DOM events);
 * - `error` and `warning` never auto-dismiss, and neither does a loading toast;
 * - `persistent: true` forces "never", an explicit `duration` wins over everything
 *   (`Infinity` is allowed, and is what the restored-draft offer and the submitted
 *   hearing toast pass), and `persistent: false` gives an error or warning the timed
 *   default.
 *
 * `onDismiss` runs once when the user presses Dismiss or code calls `toast.dismiss(id)`.
 * It does not run when a toast times out, nor when `action` or `cancel` closes it.
 * It is called after the toast has left the store, so an `onDismiss` that calls
 * `toast.dismiss` on its own id does nothing.
 */

export type ToastId = string | number;

export type ToastKind =
  | "success"
  | "info"
  | "message"
  | "warning"
  | "error"
  | "loading";

export interface ToastButton {
  label: ReactNode;
  /** The toast closes after this returns, unless it calls `event.preventDefault()`. */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
}

export interface ToastOptions {
  id?: ToastId;
  description?: ReactNode;
  action?: ToastButton;
  cancel?: ToastButton;
  /** Milliseconds. `Number.POSITIVE_INFINITY` never expires. Wins over `persistent`. */
  duration?: number;
  /** `true` never expires (the default for `error` and `warning`). */
  persistent?: boolean;
  /** Called once on Dismiss or `toast.dismiss(id)`, never on expiry. */
  onDismiss?: (toast: ToastData) => void;
}

export interface ToastData {
  readonly id: ToastId;
  readonly kind: ToastKind;
  readonly message: ReactNode;
  readonly description?: ReactNode;
  readonly action?: ToastButton;
  readonly cancel?: ToastButton;
  /** Milliseconds until it goes away; `Infinity` is never. */
  readonly duration: number;
  readonly onDismiss?: (toast: ToastData) => void;
  /** Goes up each time the same id is shown again, so the host restarts the timer. */
  readonly version: number;
  /** Where focus was when the toast first appeared (null: the page's h1 gets it). */
  readonly returnFocusTo: HTMLElement | null;
}

/** D24. Exported so the tests and the decision file quote one source. */
export const TOAST_DURATION_MS = 7000;
export const TOAST_DURATION_WITH_ACTION_MS = 12_000;

const NEVER_BY_DEFAULT: ReadonlySet<ToastKind> = new Set([
  "error",
  "warning",
  "loading",
]);

export function resolveToastDuration(
  kind: ToastKind,
  options: Pick<ToastOptions, "duration" | "persistent" | "action" | "cancel">
): number {
  if (typeof options.duration === "number") return options.duration;
  if (options.persistent === true) return Number.POSITIVE_INFINITY;
  if (options.persistent !== false && NEVER_BY_DEFAULT.has(kind)) {
    return Number.POSITIVE_INFINITY;
  }
  return options.action || options.cancel
    ? TOAST_DURATION_WITH_ACTION_MS
    : TOAST_DURATION_MS;
}

// ---- The store ---------------------------------------------------------------

const EMPTY: readonly ToastData[] = [];
let toasts: readonly ToastData[] = EMPTY;
let counter = 0;
const listeners = new Set<() => void>();

function set(next: readonly ToastData[]) {
  toasts = next;
  for (const listener of [...listeners]) listener();
}

function rememberFocus(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  // Focus inside a toast (its own button) is not a place to come back to.
  if (active.closest("#toasts")) return null;
  return active;
}

function show(
  kind: ToastKind,
  message: ReactNode,
  options: ToastOptions = {}
): ToastId {
  counter += 1;
  const id = options.id ?? `bn-toast-${counter}`;
  const existing = toasts.find((t) => t.id === id);
  const data: ToastData = {
    id,
    kind,
    message,
    description: options.description,
    action: options.action,
    cancel: options.cancel,
    duration: resolveToastDuration(kind, options),
    onDismiss: options.onDismiss,
    version: existing ? existing.version + 1 : 0,
    returnFocusTo: existing ? existing.returnFocusTo : rememberFocus(),
  };
  // The same id turns the toast into the new one where it stands (a promise toast
  // goes from loading to done in place).
  set(
    existing ? toasts.map((t) => (t.id === id ? data : t)) : [...toasts, data]
  );
  return id;
}

/** Takes a toast out without calling `onDismiss` (expiry, action and cancel). */
function remove(id: ToastId) {
  if (!toasts.some((t) => t.id === id)) return;
  set(toasts.filter((t) => t.id !== id));
}

function dismiss(id?: ToastId): ToastId | undefined {
  const closing = id === undefined ? toasts : toasts.filter((t) => t.id === id);
  if (closing.length === 0) return id;
  set(toasts.filter((t) => !closing.includes(t)));
  for (const closed of closing) closed.onDismiss?.(closed);
  return id;
}

/** What `toast.promise` takes: a node, or a function of the result or the error. */
export type ToastPromiseText<Value> = ReactNode | ((value: Value) => ReactNode);

export interface ToastPromiseOptions<Result> {
  loading: ReactNode;
  success: ToastPromiseText<Result>;
  // `any`: a rejection can be anything, and callers read `error.message` (as with sonner).
  error: ToastPromiseText<any>;
  /** Applies to the finished toast (success or error). */
  duration?: number;
}

function settle<Value>(text: ToastPromiseText<Value>, value: Value): ReactNode {
  return typeof text === "function"
    ? (text as (v: Value) => ReactNode)(value)
    : text;
}

function promise<Result>(
  work: Promise<Result>,
  options: ToastPromiseOptions<Result>
): ToastId {
  const id = show("loading", options.loading);
  const finish = (kind: "success" | "error", message: ReactNode) => {
    show(kind, message, { id, duration: options.duration });
  };
  const stillShown = () => toasts.some((t) => t.id === id);
  work.then(
    (result) => {
      // Dismissed while loading: the person has put it away, do not bring it back.
      if (stillShown()) finish("success", settle(options.success, result));
    },
    (error: unknown) => {
      // A failure is always shown, even if the loading toast was dismissed (D24).
      finish("error", settle(options.error, error));
    }
  );
  return id;
}

type Show = (message: ReactNode, options?: ToastOptions) => ToastId;

interface ToastApi {
  (message: ReactNode, options?: ToastOptions): ToastId;
  success: Show;
  info: Show;
  message: Show;
  warning: Show;
  error: Show;
  dismiss: (id?: ToastId) => ToastId | undefined;
  promise: <Result>(
    work: Promise<Result>,
    options: ToastPromiseOptions<Result>
  ) => ToastId;
}

export const toast: ToastApi = Object.assign(
  (message: ReactNode, options?: ToastOptions) =>
    show("message", message, options),
  {
    success: (message: ReactNode, options?: ToastOptions) =>
      show("success", message, options),
    info: (message: ReactNode, options?: ToastOptions) =>
      show("info", message, options),
    message: (message: ReactNode, options?: ToastOptions) =>
      show("message", message, options),
    warning: (message: ReactNode, options?: ToastOptions) =>
      show("warning", message, options),
    error: (message: ReactNode, options?: ToastOptions) =>
      show("error", message, options),
    dismiss,
    promise,
  }
);

/** For the host (`useSyncExternalStore`) and for tests. Not for call sites. */
export const toastStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getSnapshot: (): readonly ToastData[] => toasts,
  getServerSnapshot: (): readonly ToastData[] => EMPTY,
  remove,
  /** Empties the store without calling `onDismiss`. Tests only. */
  reset() {
    counter = 0;
    set(EMPTY);
  },
};

export default toast;
