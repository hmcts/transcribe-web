"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { FOCUS_RING } from "@/components/ui/focus";
import { cn } from "@/lib/utils";

interface InfoPopoverProps {
  /** The element that opens the popover — typically the visible label/text. */
  trigger: React.ReactNode;
  /** Popover body content. */
  children: React.ReactNode;
  /** Accessible name for the trigger button (announced by screen readers). */
  ariaLabel: string;
  triggerClassName?: string;
  panelClassName?: string;
}

const GAP_PX = 8;
const VIEWPORT_MARGIN_PX = 8;
const MIN_PANEL_HEIGHT_PX = 160;
// Long enough for the pointer to cross the GAP_PX between trigger and panel.
const HOVER_CLOSE_DELAY_MS = 150;
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function tabbablesIn(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE));
}

/**
 * The kit's info popover (DIAAT-550a, BD-shell-9-2). Its props and behaviour came from the
 * retired recording kit's `HoverPopover`; only the import of `cn`, the focus ring and the colours changed. Its tests
 * moved with it (tests/unit/ui-info-popover.test.tsx).
 *
 * A lightweight info popover that opens on hover *or* click — plain React
 * state rather than a UI library, since it only needs to render a small
 * metadata card next to its trigger.
 *
 * Visibility is derived from two independent inputs — `hovering` (mouse over
 * the trigger/panel) and `pinned` (toggled by activating the trigger) — so
 * the two interaction modes compose instead of fighting: hovering shows it,
 * moving away hides it again *unless* it has been pinned open. The trigger is
 * a real <button>, so keyboard users Tab to it and press Enter/Space to
 * toggle the pin (and Escape to close), getting the same information as mouse
 * users without needing hover.
 */
export function InfoPopover({
  trigger,
  children,
  ariaLabel,
  triggerClassName,
  panelClassName,
}: InfoPopoverProps) {
  const [hovering, setHovering] = useState(false);
  const [pinned, setPinned] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>();
  const panelId = useId();
  const hoverCloseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const open = hovering || pinned;

  const cancelHoverClose = () => clearTimeout(hoverCloseTimer.current);
  const hoverIn = () => {
    cancelHoverClose();
    setHovering(true);
  };
  const hoverOut = () => {
    cancelHoverClose();
    hoverCloseTimer.current = setTimeout(
      () => setHovering(false),
      HOVER_CLOSE_DELAY_MS
    );
  };

  useEffect(() => () => clearTimeout(hoverCloseTimer.current), []);

  // The panel is portalled out of the table: its overflow-x-auto wrapper
  // clips anything positioned inside it, horizontally and vertically.
  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - GAP_PX;
    const spaceAbove = rect.top - GAP_PX;
    const below = spaceBelow >= MIN_PANEL_HEIGHT_PX || spaceBelow >= spaceAbove;
    const left = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(
        rect.left,
        window.innerWidth - panel.offsetWidth - VIEWPORT_MARGIN_PX
      )
    );
    setPanelStyle({
      position: "fixed",
      left,
      ...(below
        ? { top: rect.bottom + GAP_PX }
        : { bottom: window.innerHeight - rect.top + GAP_PX }),
      maxHeight: Math.max(
        (below ? spaceBelow : spaceAbove) - VIEWPORT_MARGIN_PX,
        0
      ),
    });
  }, []);

  const close = () => {
    cancelHoverClose();
    setPinned(false);
    setHovering(false);
  };

  // The panel sits at the end of the body, out of the tab order around its
  // trigger, so keyboard focus is carried into and back out of it by hand.
  const focusAfterTrigger = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const order = tabbablesIn(document).filter(
      (el) => !panelRef.current?.contains(el)
    );
    order[order.indexOf(trigger) + 1]?.focus();
  };

  const onPanelKeyDown = (e: React.KeyboardEvent) => {
    const panel = panelRef.current;
    if (!panel) return;
    const items = tabbablesIn(panel);
    if (e.key === "Escape") {
      close();
      triggerRef.current?.focus();
    } else if (
      e.key === "Tab" &&
      e.shiftKey &&
      (e.target === panel || e.target === items[0])
    ) {
      e.preventDefault();
      triggerRef.current?.focus();
    } else if (
      e.key === "Tab" &&
      !e.shiftKey &&
      e.target === (items.at(-1) ?? panel)
    ) {
      e.preventDefault();
      close();
      focusAfterTrigger();
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  return (
    <div
      ref={containerRef}
      className="relative inline-flex min-w-0"
      onMouseEnter={hoverIn}
      onMouseLeave={hoverOut}
    >
      <button
        ref={triggerRef}
        type="button"
        className={cn(
          "min-w-0 truncate text-left underline decoration-dotted decoration-[color:var(--bn-text-3,hsl(var(--muted-foreground)))] underline-offset-2 rounded",
          FOCUS_RING,
          triggerClassName
        )}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={ariaLabel}
        onClick={(e) => {
          // Stops row-level onClick handlers (e.g. navigating to the
          // transcript) from firing when the user is just checking metadata.
          e.stopPropagation();
          setPinned((wasPinned) => !wasPinned);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            close();
          } else if (e.key === "Tab" && !e.shiftKey && open) {
            const panel = panelRef.current;
            // A text-only panel takes focus itself, so its content can be
            // scrolled from the keyboard.
            const first = panel && (tabbablesIn(panel)[0] ?? panel);
            if (first) {
              e.preventDefault();
              first.focus();
            }
          }
        }}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (
            !containerRef.current?.contains(next) &&
            !panelRef.current?.contains(next)
          ) {
            setPinned(false);
          }
        }}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            tabIndex={-1}
            // Reuse the trigger's descriptive name so screen readers announce
            // what the dialog is about (e.g. "Transcription run details for …").
            aria-label={ariaLabel}
            className={cn(
              "z-50 w-64 overflow-y-auto rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-md [.bn_&]:rounded-[var(--bn-r-lg)] [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:shadow-[var(--bn-shadow-2)]",
              panelClassName
            )}
            // Hidden until placed, so it never flashes at the page's corner.
            style={panelStyle ?? { position: "fixed", visibility: "hidden" }}
            onMouseEnter={hoverIn}
            onMouseLeave={hoverOut}
            onKeyDown={onPanelKeyDown}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (
                !containerRef.current?.contains(next) &&
                !panelRef.current?.contains(next)
              ) {
                close();
              }
            }}
            // React bubbles portal events through the component tree, so a
            // click in the panel would otherwise still reach the row.
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </div>,
          document.body
        )}
    </div>
  );
}
