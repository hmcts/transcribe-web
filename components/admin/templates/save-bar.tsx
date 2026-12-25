"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { versionSaveBarText } from "@/lib/template-versioning";

/**
 * The sticky Save bar of the Fields step (DIAAT-563, AC-X16, AC-X3, templates-16): drawn while
 * there are unsaved edits, with Discard and the page's one primary action, Save changes.
 *
 * The bar sits over the bottom of the page, so while it is on screen the page's
 * `scroll-padding-bottom` is at least its height (a control that takes focus and was out of view
 * is scrolled clear of it), and a control that takes focus while the bar covers part of it is
 * scrolled up past the bar (WCAG 2.4.11, AC-X3; the browser does not scroll a control it finds
 * partly in view). The height is measured, so a bar that wraps on a narrow screen is still
 * cleared; before it can be measured the padding is a safe 6rem. The padding also counts the
 * dictation dock and the bottom banner, as the redesign's own page rule does.
 */
export const SAVE_BAR_FALLBACK_HEIGHT_PX = 96;

/** The sentence at the left of the bar. A Draft also needs moving to Test or Live. */
export function saveBarText(stage: "draft" | "test" | "live"): string {
  return `Unsaved changes. Judges see them once you save${
    stage === "draft" ? " and move this template to Test or Live" : ""
  }.`;
}

/** Room left between a focused control and the bar, in px. */
const CLEARANCE_PX = 8;

function usePageClearsBar(bar: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.scrollPaddingBottom;
    const apply = () => {
      const height = bar.current?.getBoundingClientRect().height || 0;
      const clear = Math.max(height + 16, SAVE_BAR_FALLBACK_HEIGHT_PX);
      // The page may already keep more clear (the redesign's own rule does): never less.
      root.style.scrollPaddingBottom = before;
      const kept =
        Number.parseFloat(getComputedStyle(root).scrollPaddingBottom) || 0;
      if (kept < clear) {
        root.style.scrollPaddingBottom = `calc(${Math.ceil(clear)}px + var(--dock-h, 0px) + var(--banner-bottom-h, 0px))`;
      }
    };
    apply();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined" && bar.current) {
      observer = new ResizeObserver(apply);
      observer.observe(bar.current);
    }

    // `scroll-padding-bottom` only decides where a scroll stops. A control the browser finds
    // partly in view (the bar covers its lower edge) is not scrolled at all, so the focus ring
    // would sit under the bar. After focus moves, scroll the page just far enough to clear it.
    let frame = 0;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      const element = bar.current;
      if (!(target instanceof HTMLElement) || !element) return;
      if (element.contains(target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== target) return;
        const covered = element.getBoundingClientRect();
        const box = target.getBoundingClientRect();
        if (box.bottom > covered.top && box.top < covered.bottom) {
          window.scrollBy({
            top: box.bottom - covered.top + CLEARANCE_PX,
            behavior: "instant",
          });
        }
      });
    };
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      cancelAnimationFrame(frame);
      observer?.disconnect();
      root.style.scrollPaddingBottom = before;
    };
  }, [bar]);
}

export function SaveBar({
  stage,
  judgesKeep,
  saving,
  onDiscard,
  onSave,
}: {
  /** The saved copy's stage: it decides the second clause of the sentence. */
  stage: "draft" | "test" | "live";
  /** Under `template_versioning`, for a Live template: the version judges keep (the API's
   * `live_version`, or the live version's own number) while a new one is made; the sentence then
   * says so (unit 25). */
  judgesKeep?: number | null;
  /** A save is in flight: it cannot be sent twice (the buttons are `aria-disabled`, still focusable). */
  saving: boolean;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  usePageClearsBar(bar);
  return (
    <div
      ref={bar}
      data-slot="save-bar"
      className="sticky bottom-[calc(var(--dock-h,0px)+var(--banner-bottom-h,0px))] z-10 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-background px-[18px] py-3 shadow-md forced-colors:border-[CanvasText]"
    >
      <p className="min-w-0 flex-1 basis-60 text-sm">
        {typeof judgesKeep === "number"
          ? versionSaveBarText(judgesKeep)
          : saveBarText(stage)}
      </p>
      {/* `aria-disabled` and an ignored click, not `disabled`: a disabled button drops the focus
          of the person who pressed Save, and they would land on the page's start (WCAG 2.4.3). */}
      <Button
        variant="outline"
        size="sm"
        aria-disabled={saving || undefined}
        onClick={() => {
          if (!saving) onDiscard();
        }}
      >
        Discard
      </Button>
      <Button
        size="sm"
        aria-disabled={saving || undefined}
        onClick={() => {
          if (!saving) onSave();
        }}
      >
        Save changes
      </Button>
    </div>
  );
}
