"use client";

import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  type FocusEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";

import {
  type ToastButton,
  type ToastData,
  type ToastKind,
  toast,
  toastStore,
} from "@/lib/toast";
import { cn } from "@/lib/utils";

/**
 * Renders the toasts from `lib/toast.ts` (DIAAT-550a, D24, shell-8-toasts).
 *
 * Mounted once in `app/layout.tsx` as a direct child of `<body>`, beside the provider tree,
 * so a re-render of the app never touches it (S-0.2). The two live regions are in the
 * markup from first paint and stay there: `role="status"` for success, information and
 * plain messages, `role="alert"` for `error` and `warning` (P:1682, 1703). A toast is a plain
 * element added inside the matching region, so it is announced.
 *
 * Both regions are `aria-atomic="false"`: `role="alert"` is atomic by default, and a second
 * error would otherwise make a screen reader read the first one again. The alert region
 * also carries an explicit `aria-live`, so that when a modal dialog hides its siblings
 * from assistive technology the library that does it still leaves this region readable.
 *
 * The toast uses the five `--bn-toast-*` tokens, which are on `:root` and `.dark`, so it
 * looks the same whether or not the redesign is on. Dark in both themes (P:251-255).
 */

const ICON_CLASS = "mt-0.5 h-4 w-4 flex-none";

function KindIcon({ kind }: { kind: ToastKind }) {
  switch (kind) {
    case "success":
      return (
        <CircleCheck
          aria-hidden="true"
          className={cn(ICON_CLASS, "text-[color:var(--bn-toast-ok)]")}
        />
      );
    case "warning":
      return (
        <TriangleAlert
          aria-hidden="true"
          className={cn(ICON_CLASS, "text-[color:var(--bn-toast-warn)]")}
        />
      );
    case "error":
      return <OctagonX aria-hidden="true" className={ICON_CLASS} />;
    case "info":
      return <Info aria-hidden="true" className={ICON_CLASS} />;
    case "loading":
      return (
        <LoaderCircle
          aria-hidden="true"
          className={cn(ICON_CLASS, "motion-safe:animate-spin")}
        />
      );
    default:
      return null;
  }
}

/** Focus ring that reads on the dark toast surface in both themes (AC-X3: 3 px). */
const BUTTON_FOCUS =
  "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--bn-toast-action)]";

const TEXT_BUTTON =
  "inline-flex min-h-7 min-w-7 flex-none items-center justify-center rounded-md px-2 text-sm font-medium hover:underline";

/** Back to where focus was when the toast appeared, else the page's h1. */
function returnFocus(from: HTMLElement | null) {
  if (from?.isConnected) {
    from.focus();
    return;
  }
  const heading =
    document.querySelector<HTMLElement>("main h1") ??
    document.querySelector<HTMLElement>("h1");
  if (!heading) return;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  heading.focus();
}

function ToastItem({ item }: { item: ToastData }) {
  const ref = useRef<HTMLDivElement>(null);
  // Timer state lives in a ref: it changes with the pointer and focus, not with renders.
  const timer = useRef<{
    left: number;
    started: number;
    handle: ReturnType<typeof setTimeout> | undefined;
    hovered: boolean;
    focused: boolean;
  }>({
    left: 0,
    started: 0,
    handle: undefined,
    hovered: false,
    focused: false,
  });
  const { id, duration, version } = item;

  const run = () => {
    const state = timer.current;
    if (state.handle !== undefined || !Number.isFinite(state.left)) return;
    state.started = Date.now();
    state.handle = setTimeout(() => {
      state.handle = undefined;
      toastStore.remove(id);
    }, state.left);
  };
  const pause = () => {
    const state = timer.current;
    if (state.handle === undefined) return;
    clearTimeout(state.handle);
    state.handle = undefined;
    state.left = Math.max(0, state.left - (Date.now() - state.started));
  };

  // A new toast, or the same id shown again: start the full time over (paused if the
  // pointer or focus is on it already).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `run` only reads refs and `id`; `version` is the restart signal.
  useEffect(() => {
    const state = timer.current;
    state.left = duration;
    if (!state.hovered && !state.focused) run();
    return () => {
      if (state.handle !== undefined) clearTimeout(state.handle);
      state.handle = undefined;
    };
  }, [id, duration, version]);

  const onMouseEnter = () => {
    timer.current.hovered = true;
    pause();
  };
  const onMouseLeave = () => {
    timer.current.hovered = false;
    if (!timer.current.focused) run();
  };
  const onFocus = () => {
    timer.current.focused = true;
    pause();
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    // Moving between the toast's own buttons is not leaving it.
    if (
      event.relatedTarget &&
      ref.current?.contains(event.relatedTarget as Node)
    ) {
      return;
    }
    timer.current.focused = false;
    if (!timer.current.hovered) run();
  };

  const onDismiss = () => {
    toast.dismiss(id);
    returnFocus(item.returnFocusTo);
  };

  const press =
    (button: ToastButton) => (event: MouseEvent<HTMLButtonElement>) => {
      button.onClick?.(event);
      if (event.defaultPrevented) return;
      toastStore.remove(id);
      // Focus was on the button that has just gone: put it back (unless the handler
      // moved it somewhere on purpose).
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        ref.current?.contains(active)
      ) {
        returnFocus(item.returnFocusTo);
      }
    };

  const prefix =
    item.kind === "error"
      ? "Error: "
      : item.kind === "warning"
        ? "Warning: "
        : null;

  return (
    <div
      ref={ref}
      data-toast=""
      data-toast-kind={item.kind}
      data-toast-id={String(id)}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      className={cn(
        "pointer-events-auto flex w-full items-start gap-3 rounded-xl py-2.5 pr-3 pl-4 text-sm shadow-lg",
        "bg-[color:var(--bn-toast-bg)] text-[color:var(--bn-toast-text)]",
        "min-[761px]:w-auto min-[761px]:max-w-[560px]",
        "motion-safe:animate-[bn-toast-rise_0.2s_ease-out]",
        // The toast surface is a background colour, which forced colours removes: an edge keeps it visible.
        "forced-colors:border forced-colors:border-[CanvasText]"
      )}
    >
      <KindIcon kind={item.kind} />
      <div className="min-w-0 flex-1 self-center break-words">
        <div>
          {prefix ? <span className="sr-only">{prefix}</span> : null}
          {item.message}
        </div>
        {item.description ? (
          <div className="mt-0.5 text-[color:var(--bn-toast-text)]/80">
            {item.description}
          </div>
        ) : null}
      </div>
      {item.cancel ? (
        <button
          type="button"
          onClick={press(item.cancel)}
          className={cn(TEXT_BUTTON, BUTTON_FOCUS)}
        >
          {item.cancel.label}
        </button>
      ) : null}
      {item.action ? (
        <button
          type="button"
          onClick={press(item.action)}
          className={cn(
            TEXT_BUTTON,
            BUTTON_FOCUS,
            "text-[color:var(--bn-toast-action)]"
          )}
        >
          {item.action.label}
        </button>
      ) : null}
      {/*
        No Dismiss on a loading toast: it is not a message to put away but the progress of
        work that will report back (for `toast.promise`, the success toast can carry the
        action, such as Download Document). It ends when the work does (BD-shell-8-toasts-4).
      */}
      {item.kind === "loading" ? null : (
        <button
          type="button"
          aria-label="Dismiss message"
          onClick={onDismiss}
          className={cn(
            "inline-flex h-7 w-7 flex-none items-center justify-center rounded-md hover:bg-white/10",
            BUTTON_FOCUS
          )}
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

const REGION_CLASS =
  "flex flex-col items-stretch gap-2 min-[761px]:items-center";

export function ToastHost() {
  const toasts = useSyncExternalStore(
    toastStore.subscribe,
    toastStore.getSnapshot,
    toastStore.getServerSnapshot
  );
  const alerts = toasts.filter(
    (t) => t.kind === "error" || t.kind === "warning"
  );
  const statuses = toasts.filter(
    (t) => t.kind !== "error" && t.kind !== "warning"
  );

  return (
    <div
      id="toasts"
      className={cn(
        "pointer-events-none fixed z-[90] flex flex-col",
        "bottom-[calc(24px_+_var(--dock-h,0px)_+_var(--banner-bottom-h,0px))] right-2 left-2",
        "min-[761px]:right-auto min-[761px]:left-1/2 min-[761px]:-translate-x-1/2 min-[761px]:items-center"
      )}
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        data-toast-region="status"
        className={REGION_CLASS}
      >
        {statuses.map((item) => (
          <ToastItem key={item.id} item={item} />
        ))}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="false"
        data-toast-region="alert"
        className={cn(REGION_CLASS, "[&:not(:empty)]:mt-2")}
      >
        {alerts.map((item) => (
          <ToastItem key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}
