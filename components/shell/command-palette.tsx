"use client";

import { Command as CommandPrimitive } from "cmdk";
import {
  CircleHelp,
  Layers,
  List,
  type LucideIcon,
  Mic,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { announce } from "@/lib/announce";
import {
  type HearingIndexItem,
  useHearingIndex,
} from "@/lib/hearings/use-hearing-index";
import {
  filterActions,
  hearingDetail,
  matchHearings,
  type PALETTE_FLAGS,
  type PaletteAction,
  type PaletteActionId,
  paletteActionsFor,
  resultsAnnouncement,
  showParties,
} from "@/lib/shell/palette-actions";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDictationEnabled,
  useRedesignFlag,
} from "@/providers/runtime-flags";

// DIAAT-550c (shell-14, P:243-247, 1662-1679, 1797-1799): the command palette. cmdk inside
// the kit Dialog: the input is a combobox, the results a listbox, and the highlighted result
// is `aria-activedescendant`, so the prototype's hand-rolled "arrow into separate buttons" is
// not copied (BD-shell-14-1). The palette filters its own results (`shouldFilter={false}`):
// the rules (case reference plus title, action labels) are in lib/shell/palette-actions.ts.

export const PALETTE_NAME = "Find a hearing or action";
const PALETTE_HELP =
  "Results appear below. Use the down arrow to move to them.";
/** How long after typing stops the number of results is announced (P:1797). */
export const ANNOUNCE_AFTER_TYPING_MS = 400;

const ACTION_ICONS: Record<PaletteActionId, LucideIcon> = {
  "new-hearing": Plus,
  dictate: Mic,
  upload: Upload,
  "all-hearings": List,
  help: CircleHelp,
};

const ITEM_CLASS = cn(
  "min-h-9 gap-2.5 rounded-lg px-3 py-[9px] text-[14px] text-[color:var(--bn-text)]",
  "data-[selected=true]:bg-[color:var(--bn-surface-3)] data-[selected=true]:text-[color:var(--bn-text)]",
  // The highlighted row also has a line down its left edge, so it does not rely on the tint.
  "data-[selected=true]:shadow-[inset_3px_0_0_currentColor]",
  "forced-colors:data-[selected=true]:bg-[Highlight] forced-colors:data-[selected=true]:text-[HighlightText] forced-colors:data-[selected=true]:shadow-none"
);

const GROUP_CLASS = cn(
  "p-1.5",
  "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5",
  "[&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-[color:var(--bn-text-3)]"
);

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * What had focus when the palette opened: the trigger, or whatever the page had (the
   * shortcut works from anywhere). Escape gives focus back to it. The kit dialog has no
   * trigger of its own to return to, so the caller says where.
   */
  restoreFocusTo?: RefObject<HTMLElement | null>;
}

/**
 * The palette dialog. It fetches the hearings only while it is open (`useHearingIndex(open)`):
 * it is global and must not poll the list on every page. Escape closes it and focus goes
 * back to what had it (`restoreFocusTo`: the trigger, or the page); choosing a result navigates, closes,
 * and leaves focus to the new page's heading (`RouteFocus`).
 */
export function CommandPalette({
  open,
  onOpenChange,
  restoreFocusTo,
}: CommandPaletteProps) {
  const router = useRouter();
  const { can } = useAccess();
  const { hasHearingRecordings } = useJurisdiction();
  const dictationEnabled = useDictationEnabled();
  const newHearing = useRedesignFlag("redesign_new_hearing");
  const hearingRecords = useRedesignFlag("hearing_records");
  const workspace = useRedesignFlag("hearing_workspace");
  const addRecording = useRedesignFlag("redesign_add_recording");
  const hearings = useRedesignFlag("redesign_hearings");
  const named: Record<(typeof PALETTE_FLAGS)[number], boolean> = {
    redesign_new_hearing: newHearing,
    hearing_records: hearingRecords,
    hearing_workspace: workspace,
    redesign_add_recording: addRecording,
    redesign_hearings: hearings,
  };
  const actions = paletteActionsFor({
    can,
    dictationEnabled,
    hasHearingRecordings,
    flag: (name) => (named as Record<string, boolean>)[name] ?? false,
  });
  const index = useHearingIndex(open);
  const navigated = useRef(false);

  const go = (href: string) => {
    navigated.current = true;
    onOpenChange(false);
    router.push(href);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-command-palette=""
        aria-label={PALETTE_NAME}
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          navigated.current = false;
        }}
        onCloseAutoFocus={(event) => {
          // After a result is chosen the new page takes focus (RouteFocus); otherwise focus goes
          // back to what had it. Radix's own return needs a `Dialog.Trigger`, which this does not
          // have, so it is always replaced here.
          event.preventDefault();
          if (navigated.current) {
            navigated.current = false;
            return;
          }
          restoreFocusTo?.current?.focus();
        }}
        className={cn(
          // 620 px wide, 12vh from the top, radius 20, no panel padding (the rows have their
          // own), never taller than the screen (P:243-247). The kit panel's custom properties
          // are overridden under `.bn`, as the kit does for its own widths.
          "gap-0 overflow-hidden p-0",
          "[.bn_&]:top-[12vh] [.bn_&]:overflow-hidden",
          "[.bn_&]:[--dlg-w:min(620px,calc(100vw-32px))] [.bn_&]:[--dlg-px:0px] [.bn_&]:[--dlg-pt:0px] [.bn_&]:[--dlg-pb:0px]",
          "[.bn_&]:[--dlg-max-h:calc(100vh-12vh-16px)]"
        )}
      >
        <DialogTitle className="sr-only">{PALETTE_NAME}</DialogTitle>
        <PaletteBody
          actions={actions}
          items={index.items}
          loading={index.loading}
          failed={index.failed ?? false}
          onChoose={go}
        />
      </DialogContent>
    </Dialog>
  );
}

function PaletteBody({
  actions,
  items,
  loading,
  failed,
  onChoose,
}: {
  actions: PaletteAction[];
  items: HearingIndexItem[];
  loading: boolean;
  failed: boolean;
  onChoose: (href: string) => void;
}) {
  const helpId = useId();
  const [query, setQuery] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const parties = showParties();

  const shownHearings = matchHearings(items, query, parties);
  const shownActions = filterActions(actions, query);
  const count = shownHearings.length + shownActions.length;
  const latestCount = useRef(count);
  latestCount.current = count;

  // 400 ms after typing stops: "N results" or "No results" (P:1797). Said on typing, not on
  // opening, and the count is read when the timer fires so the last keystroke decides it.
  const onQueryChange = (next: string) => {
    setQuery(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => announce(resultsAnnouncement(latestCount.current)),
      ANNOUNCE_AFTER_TYPING_MS
    );
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const waiting = loading && shownHearings.length === 0;

  // The highlight follows the list. cmdk keeps its selection when rows are added above it, so
  // when hearings arrive after the palette opened it would stay on the first action. Whenever
  // the first row changes (hearings arrive, or the query changes what comes first) the
  // highlight goes back to it, so Enter opens the first result. Adjusted while rendering, not
  // in an effect, so there is no frame with the wrong row highlighted.
  const firstValue = shownHearings[0]
    ? `hearing:${shownHearings[0].id}`
    : shownActions[0]
      ? `action:${shownActions[0].id}`
      : "";
  const [selected, setSelected] = useState(firstValue);
  const [seenFirst, setSeenFirst] = useState(firstValue);
  if (seenFirst !== firstValue) {
    setSeenFirst(firstValue);
    setSelected(firstValue);
  }

  return (
    // `vimBindings` off: its Ctrl+N, P, J and K would take the shortcut that closes the
    // palette and clash with screen reader and dictation commands.
    <Command
      shouldFilter={false}
      value={selected}
      onValueChange={setSelected}
      vimBindings={false}
      loop
      label={PALETTE_NAME}
      className="max-h-[inherit] rounded-none bg-transparent"
    >
      <div
        cmdk-input-wrapper=""
        className="flex items-center gap-3 border-b border-[color:var(--bn-border)] py-1 pl-5 pr-12"
      >
        <Search
          aria-hidden="true"
          className="size-[18px] shrink-0 text-[color:var(--bn-text-3)]"
        />
        <CommandPrimitive.Input
          value={query}
          onValueChange={onQueryChange}
          aria-label={PALETTE_NAME}
          aria-describedby={helpId}
          placeholder="Search hearings, or type a command…"
          autoComplete="off"
          autoFocus
          className="h-14 w-full min-w-0 bg-transparent text-[16px] text-[color:var(--bn-text)] outline-none placeholder:text-[color:var(--bn-text-3)]"
        />
      </div>
      <span id={helpId} className="sr-only">
        {PALETTE_HELP}
      </span>

      <CommandList className="max-h-none min-h-0 flex-1 overflow-y-auto p-1.5">
        {waiting && (
          // Not a result: no role, never highlighted. Shown whatever the actions are, so the
          // list changing under the user's hands is explained.
          <div className="px-4 pb-1 pt-3 text-[13.5px] text-[color:var(--bn-text-3)]">
            Loading hearings…
          </div>
        )}
        {shownHearings.length > 0 && (
          <CommandGroup heading="Hearings" className={GROUP_CLASS}>
            {shownHearings.map((item) => (
              <CommandItem
                key={item.id}
                value={`hearing:${item.id}`}
                onSelect={() => onChoose(item.href)}
                className={ITEM_CLASS}
              >
                <Layers
                  aria-hidden="true"
                  className="size-4 shrink-0 text-[color:var(--bn-text-3)]"
                />
                <span className="min-w-0 flex-1 truncate">
                  <b className="font-[weight:580]">{item.reference}</b>
                  {hearingDetail(item, parties) && (
                    <span className="text-[color:var(--bn-text-2)]">
                      {" "}
                      · {hearingDetail(item, parties)}
                    </span>
                  )}
                </span>
                <StatusBadge status={item.status} srPrefix="Status: " />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {shownActions.length > 0 && (
          <CommandGroup heading="Actions" className={GROUP_CLASS}>
            {shownActions.map((action) => {
              const Icon = ACTION_ICONS[action.id];
              return (
                <CommandItem
                  key={action.id}
                  value={`action:${action.id}`}
                  onSelect={() => onChoose(action.href)}
                  className={ITEM_CLASS}
                >
                  <Icon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-[color:var(--bn-text-3)]"
                  />
                  <span>{action.label}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        )}

        {failed && !loading && (
          <div className="px-4 py-3 text-[13.5px] text-[color:var(--bn-text-3)]">
            Some hearings could not be loaded, so this list may be incomplete.
          </div>
        )}
        {!waiting && (
          <CommandEmpty className="px-4 py-6 text-center text-[13.5px] text-[color:var(--bn-text-3)]">
            Nothing matches “{query}”.
          </CommandEmpty>
        )}
      </CommandList>
    </Command>
  );
}
