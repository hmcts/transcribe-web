"use client";

import { Scale } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoadingState } from "@/components/admin/admin-states";
import {
  LEGAL_HISTORY_INTRO,
  LegalTextHistory,
} from "@/components/admin/legal-text-history";
import { AddListDialog } from "@/components/manage/add-list-dialog";
import { ContentListDetail } from "@/components/manage/content-list-detail";
import { ManageNotice } from "@/components/manage/manage-notice";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FOCUS_RING } from "@/components/ui/focus";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import {
  type ContentList,
  describeLegalWordingError,
  fetchContentLists,
  isLegalWordingRefusal,
} from "@/lib/admin-api";
import { leaveMessage, listRowLine } from "@/lib/manage/content-lists";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";

type State =
  | { status: "loading" }
  | { status: "loaded"; lists: ContentList[] }
  | { status: "error"; error: unknown };

/** An action that waits for the person to say they would lose their unsaved changes. */
type Pending = { action: () => void };

/**
 * The Content lists page (S-6.4, M-4; P:3792-3868): lists on the left, the chosen list on the
 * right. `listId` is the `<id>` of `/manage/lists/<id>`; `/manage/lists` shows the first list.
 *
 * This holds the lists (the live `fetchContentLists`, `null` from an API from before content
 * lists meaning none), the choice (a button per list, `aria-current`, the address follows), the
 * Add a list dialog and the one ask-before-leaving dialog: another list, Add a list, a link in
 * the app or the tab closing with unsaved changes asks (`useLeaveGuard`, BD-4 mechanism 1). What is
 * typed lives in `ContentListDetail`.
 */
export function ManageLists({
  code,
  name,
  listId,
}: {
  code: string | null;
  name: string | null;
  listId?: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const loaded = useRef(false);
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState("");
  // What the open list would lose if it were left now (null: nothing).
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // Bumped when unsaved changes are given up, so the open list starts again from what is saved.
  const [generation, setGeneration] = useState(0);
  const focusNext = useRef(false);
  const [focusHeading, setFocusHeading] = useState(false);
  // The one "Add a list" button there is (under the lists, or in the empty state).
  const addButton = useRef<HTMLButtonElement>(null);
  const [focusAdd, setFocusAdd] = useState(false);

  const label = name ?? code ?? "This jurisdiction";

  const load = useCallback(async () => {
    try {
      // An API from before content lists has none to offer.
      const lists = (await fetchContentLists()) ?? [];
      loaded.current = true;
      setState({ status: "loaded", lists });
      return lists;
    } catch (err) {
      if (loaded.current) {
        // A failed reload keeps what was loaded: it is told, not hidden.
        toast.error(
          describeLegalWordingError(
            err,
            undefined,
            "The content lists could not be loaded"
          )
        );
      } else {
        setState({ status: "error", error: err });
      }
      return null;
    }
  }, []);

  useEffect(() => {
    if (!code) return;
    setState({ status: "loading" });
    void load();
  }, [code, load]);

  const lists = state.status === "loaded" ? state.lists : [];
  const found = listId ? lists.find((list) => list.id === listId) : undefined;
  const selected = listId ? found : lists[0];
  const unknown = Boolean(listId) && state.status === "loaded" && !found;

  const needsAsk = unsaved !== null;
  const ask = useCallback(
    (action: () => void) => {
      if (unsaved === null) action();
      else setPending({ action });
    },
    [unsaved]
  );

  useLeaveGuard(
    needsAsk,
    leaveMessage(unsaved ?? "", selected?.name ?? "this list"),
    {
      beforeUnload: true,
      ask: (href) => ask(() => router.push(href)),
    }
  );

  // A list was picked or added: focus goes to its heading once it shows (P:3868).
  useEffect(() => {
    if (!focusNext.current || !selected) return;
    focusNext.current = false;
    setFocusHeading(true);
  }, [selected]);

  // The last list was deleted: there is no heading to go to, so focus goes to Add a list.
  useEffect(() => {
    if (!focusAdd || selected || state.status !== "loaded") return;
    addButton.current?.focus();
    setFocusAdd(false);
  }, [focusAdd, selected, state.status]);

  const go = (id: string) => {
    focusNext.current = true;
    setFocusHeading(false);
    router.push(`/manage/lists/${encodeURIComponent(id)}`);
  };

  const say = useCallback((message: string) => setStatus(message), []);

  if (!code) {
    return (
      <ManageNotice className="mb-0">
        You are not working in a jurisdiction yet. Choose one from the top of
        the page (or ask for access if you have none) before editing its content
        lists.
      </ManageNotice>
    );
  }

  if (state.status === "loading") return <LoadingState />;

  if (state.status === "error") {
    return (
      <div
        role="alert"
        className="max-w-xl rounded-lg border p-6"
        data-slot="lists-error"
      >
        <h2 className="mb-1 text-base font-semibold">
          Content lists are not available
        </h2>
        <p className="text-sm text-muted-foreground">
          {describeLegalWordingError(state.error, label)}
        </p>
        {isLegalWordingRefusal(state.error) ? null : (
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => {
              setState({ status: "loading" });
              void load();
            }}
          >
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    // `data-keep-focus`: choosing a list moves the address, and `RouteFocus` would take focus to
    // the page's `h1`; here focus goes to the chosen list's heading instead (P:3868).
    <div data-slot="manage-lists" data-keep-focus>
      <div className="-mt-3 mb-5 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[720px] text-sm text-muted-foreground">
          The wording <b className="font-semibold text-foreground">{label}</b>{" "}
          templates offer in their questions and print in their boxes: legal
          frameworks, hearing types or anything else. Changes apply to this
          jurisdiction only, and to new drafts straight away.
        </p>
        {/* DIAAT-527: who changed the wording. Read afresh each time it is opened. */}
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm">
              History
            </Button>
          </SheetTrigger>
          <SheetContent side="right">
            <SheetHeader>
              <SheetTitle>{`Content lists history · ${label}`}</SheetTitle>
              <SheetDescription>{LEGAL_HISTORY_INTRO}</SheetDescription>
            </SheetHeader>
            <SheetBody>
              <LegalTextHistory label={label} heading={false} />
            </SheetBody>
          </SheetContent>
        </Sheet>
      </div>
      {/* What the toasts say, on the page (D24). */}
      <p
        role="status"
        data-slot="lists-status"
        className={cn("mb-4 text-sm", status ? "" : "sr-only")}
      >
        {status}
      </p>

      <div className="grid grid-cols-[260px_minmax(0,1fr)] gap-6 max-[760px]:grid-cols-1">
        <div className="min-w-0">
          <ul
            aria-label="Lists"
            className="m-0 list-none divide-y rounded-lg border p-0"
          >
            {lists.length === 0 ? (
              <li className="px-4 py-2 text-xs text-muted-foreground">
                No lists yet
              </li>
            ) : null}
            {lists.map((list) => {
              const current = selected?.id === list.id;
              const line = listRowLine(list);
              return (
                <li key={list.id}>
                  <button
                    type="button"
                    aria-current={current ? "true" : undefined}
                    onClick={() => {
                      if (current && !unknown) return;
                      ask(() => go(list.id));
                    }}
                    className={cn(
                      "flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-muted",
                      "first:rounded-t-lg last:rounded-b-lg",
                      // In forced colours the background goes: app/bn-tokens.css outlines
                      // `[aria-current]` (2 px Highlight), which is what marks the current list.
                      current && "bg-muted font-semibold",
                      FOCUS_RING
                    )}
                  >
                    <span className="min-w-0 flex-1 break-words">
                      {list.name}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {line.items}
                        {line.withoutWording ? ` · ${line.withoutWording}` : ""}
                      </span>
                    </span>
                    {line.withoutWording ? (
                      // Decoration: the words above say the same.
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full bg-[color:var(--bn-warning,#854d0e)] forced-colors:bg-[CanvasText]"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {lists.length > 0 ? (
            <Button
              ref={addButton}
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => ask(() => setAdding(true))}
            >
              Add a list
            </Button>
          ) : null}
        </div>

        <div className="min-w-0">
          {unknown ? (
            <ManageNotice className="mb-0">
              There’s no list at that address. Choose one from the lists.
            </ManageNotice>
          ) : selected ? (
            <ContentListDetail
              key={`${selected.id}:${generation}`}
              list={selected}
              focusHeading={focusHeading}
              say={say}
              onUnsaved={setUnsaved}
              onChanged={async () => {
                await load();
              }}
              onDeleted={async (deleted) => {
                setStatus(`Deleted the list “${deleted.name}”`);
                // Gone from the page at once, then loaded again: the address moves on to the
                // first list that is left, and focus goes to its heading.
                const left = lists.filter((l) => l.id !== deleted.id);
                setState((now) =>
                  now.status === "loaded"
                    ? {
                        status: "loaded",
                        lists: now.lists.filter((l) => l.id !== deleted.id),
                      }
                    : now
                );
                if (left.length === 0) {
                  focusNext.current = false;
                  setFocusAdd(true);
                } else {
                  focusNext.current = true;
                  setFocusHeading(false);
                }
                router.push("/manage/lists");
                await load();
              }}
            />
          ) : (
            <EmptyState
              icon={<Scale />}
              title={`${label} has no content lists yet`}
              description="A list holds wording its templates offer in their questions and print in their boxes: legal frameworks, hearing types or anything else."
              action={
                <Button ref={addButton} onClick={() => setAdding(true)}>
                  Add a list
                </Button>
              }
            />
          )}
        </div>
      </div>

      <AddListDialog
        open={adding}
        onOpenChange={setAdding}
        lists={lists}
        onAdded={async (list) => {
          const message = `Added “${list.name}”. Add its items, and more parts if it needs them.`;
          toast.success(message);
          setStatus(message);
          // Open it only if the lists came back with it: after a failed reload (toasted by
          // `load`) the address would name a list this page cannot show, and say there is none.
          const now = await load();
          if (now?.some((l) => l.id === list.id)) go(list.id);
          else addButton.current?.focus();
        }}
      />

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={`Leave “${selected?.name ?? "this list"}” without saving?`}
        description={leaveMessage(unsaved ?? "", selected?.name ?? "this list")}
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        destructive
        onConfirm={() => {
          const action = pending?.action;
          setPending(null);
          // Start the open list again from what is saved, then do what was asked.
          setUnsaved(null);
          setGeneration((n) => n + 1);
          action?.();
        }}
      />
    </div>
  );
}
