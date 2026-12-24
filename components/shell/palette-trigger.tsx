"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  CommandPalette,
  PALETTE_NAME,
} from "@/components/shell/command-palette";
import { useShellNav } from "@/components/shell/nav-links";
import { FOCUS_RING } from "@/components/ui/focus";
import { Kbd } from "@/components/ui/kbd";
import {
  isOtherModalOpen,
  useGlobalShortcut,
} from "@/hooks/use-global-shortcut";
import { isJudgeCapable } from "@/lib/shell/nav";
import { shortcutHint } from "@/lib/shell/palette-actions";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

// DIAAT-550c (shell-14, P:200-202, 529-530, 676, 1566): the palette's button in the top bar
// (`data-slot="palette"`), its dialog, and the Ctrl or Cmd + K shortcut that toggles it.

/** The platform for the key hint: `userAgentData` first, the older property where it is missing. */
function currentPlatform(): string | undefined {
  if (typeof navigator === "undefined") return undefined;
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  return nav.userAgentData?.platform ?? nav.platform;
}

/**
 * Renders for someone who is judge-capable (dictates or owns recordings), and only then: for
 * anyone else there is no button and the shortcut is left to the browser. It is also absent
 * while a session is live (a dictation or recording in progress, an upload being handled):
 * choosing a result would navigate away and unmount the session, which is why the live links
 * vanish then too (`hideNavLinks`, BD-shell-14-3).
 *
 * The shortcut does nothing while another modal is open (the feedback dialog among them, found
 * as any other open dialog); while the palette itself is open it closes it.
 */
export function PaletteTrigger() {
  const { can } = useAccess();
  const { hideNavLinks } = useShellNav();
  const [open, setOpen] = useState(false);
  // "Ctrl K" on the server and for the first paint; "⌘K" after mount on Apple platforms.
  const [hint, setHint] = useState("Ctrl K");
  const button = useRef<HTMLButtonElement>(null);
  // What had focus when the palette opened, so Escape can give it back (BD-shell-14-4).
  const restoreFocusTo = useRef<HTMLElement | null>(null);
  const enabled = isJudgeCapable(can) && !hideNavLinks;

  const remember = (from: Element | null) => {
    // Focus on <body> (nothing focused) goes back to the trigger rather than nowhere.
    restoreFocusTo.current =
      from instanceof HTMLElement && from !== document.body
        ? from
        : button.current;
  };

  // A session going live unmounts the dialog (the trigger renders nothing); the open state
  // must not outlive it, or the palette would reappear already open when the session ends.
  useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);

  useEffect(() => {
    setHint(shortcutHint(currentPlatform()));
  }, []);

  useGlobalShortcut({
    key: "k",
    enabled,
    // The palette's own panel is not "another modal": the key closes it.
    ignore: () =>
      isOtherModalOpen(document.querySelector("[data-command-palette]")),
    onTrigger: () => {
      if (!open) remember(document.activeElement);
      setOpen(!open);
    },
  });

  if (!enabled) return null;

  return (
    <div data-slot="palette" className="shrink-0">
      <button
        ref={button}
        type="button"
        // The visible text is the name and the key hint, so the name carries both (WCAG 2.5.3,
        // axe label-content-name-mismatch): a voice user saying what they see is understood.
        aria-label={`${PALETTE_NAME} ${hint}`}
        aria-keyshortcuts="Meta+K Control+K"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          // Safari does not focus a button when it is clicked, so name the button itself.
          remember(button.current);
          setOpen(true);
        }}
        className={cn(
          "flex h-[34px] min-w-[230px] items-center gap-2 rounded-[9px] border border-[color:var(--bn-border)] bg-[color:var(--bn-surface)] pl-[11px] pr-2 text-[13.5px] text-[color:var(--bn-text-3)]",
          "hover:bg-[color:var(--bn-surface-2)]",
          // 761 to 1100 px, and under 761 px: only the icon shows; the name stays (P:529-530, 676).
          "max-[1100px]:min-w-0 max-[1100px]:justify-center max-[1100px]:px-[9px]",
          FOCUS_RING
        )}
      >
        <Search className="size-[15px] shrink-0" aria-hidden="true" />
        <span className="max-[1100px]:hidden">{PALETTE_NAME}</span>
        {/* A space in the text, so the visible words read "… action Ctrl K" as the name does. */}
        {" "}
        {/* aria-hidden: the button carries aria-keyshortcuts, so the hint is not read twice. */}
        <Kbd aria-hidden="true" className="ml-auto max-[1100px]:hidden">
          {hint}
        </Kbd>
      </button>
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        restoreFocusTo={restoreFocusTo}
      />
    </div>
  );
}
