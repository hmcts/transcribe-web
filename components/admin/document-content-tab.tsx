"use client";

import { BookOpen, History, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  LoadingState,
  TAB_TRIGGER_CLASS,
} from "@/components/admin/admin-states";
import { ContentListEditor } from "@/components/admin/content-list-editor";
import { LegalTextHistory } from "@/components/admin/legal-text-history";
import { AppSidebar, type Selection } from "@/components/app-sidebar";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ContentList } from "@/lib/admin-api";
import {
  describeLegalWordingError,
  fetchContentLists,
  isLegalWordingRefusal,
} from "@/lib/admin-api";
import { toast } from "@/lib/toast";

type ListsState =
  | { status: "loading" }
  | { status: "loaded"; lists: ContentList[] }
  | { status: "error"; error: unknown };

/**
 * The jurisdiction's legal wording: its content lists, every one its own (legal
 * frameworks, hearing types, or anything else its Legal Text Manager keeps). None is
 * built in.
 */
export function DocumentContentTab({
  code,
  name,
}: {
  code: string | null;
  name: string | null;
}) {
  const [state, setState] = useState<ListsState>({ status: "loading" });
  const [selection, setSelection] = useState<Selection | null>(null);
  const [view, setView] = useState<"lists" | "history">("lists");
  const label = name ?? code ?? undefined;
  // Whether the lists have loaded once (the tab is keyed by jurisdiction).
  const loaded = useRef(false);

  const loadLists = useCallback(async () => {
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
    void loadLists().then((lists) => {
      const first = lists?.[0];
      setSelection(
        (current) =>
          current ??
          (first ? { category: "content-lists", id: first.id } : null)
      );
    });
  }, [code, loadLists]);

  if (!code) {
    return (
      <BlockedState message="You are not working in a jurisdiction yet. Choose one from the home page (or ask for access if you have none) before editing its legal wording." />
    );
  }

  if (state.status === "loading") return <LoadingState />;

  if (state.status === "error") {
    return (
      <BlockedState
        message={describeLegalWordingError(state.error, label)}
        // Trying again cannot change who you are or where you work.
        onRetry={
          isLegalWordingRefusal(state.error)
            ? undefined
            : () => {
                setState({ status: "loading" });
                void loadLists();
              }
        }
      />
    );
  }

  const { lists } = state;
  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b bg-muted/40 px-4 py-2 text-sm">
        <p>
          Editing the legal wording of <strong>{label}</strong>. Changes apply
          to this jurisdiction only.
        </p>
        <p className="mt-1 text-muted-foreground">
          Its content lists hold the wording its templates offer in their
          questions and print in their boxes: legal frameworks, hearing types or
          anything else. Add the lists {label} needs.
        </p>
      </div>
      {/* DIAAT-527: the lists, and who changed them. The lists stay mounted while
          the history is open, so unsaved edits survive a look at it. */}
      <Tabs
        value={view}
        onValueChange={(v) => setView(v as "lists" | "history")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="shrink-0 border-b px-4">
          <TabsList className="h-10 justify-start gap-4 rounded-none bg-transparent p-0">
            <TabsTrigger value="lists" className={TAB_TRIGGER_CLASS}>
              Content lists
            </TabsTrigger>
            <TabsTrigger value="history" className={TAB_TRIGGER_CLASS}>
              <History className="mr-1.5 h-4 w-4" aria-hidden />
              History
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent
          value="lists"
          forceMount
          className="mt-0 flex min-h-0 flex-1 data-[state=inactive]:hidden"
        >
          <div className="flex min-h-0 w-full flex-1 justify-center overflow-hidden">
            <div className="h-full w-full max-w-[1280px] min-w-0">
              <SidebarProvider
                className="h-full min-h-0"
                style={
                  {
                    "--sidebar-width": "360px",
                  } as React.CSSProperties
                }
              >
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 right-full w-[100vw] bg-sidebar"
                  />
                  <AppSidebar
                    contentLists={lists}
                    selection={selection}
                    onItemSelect={setSelection}
                  />
                </div>
                <SidebarInset className="relative overflow-y-auto bg-background">
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 left-full w-[100vw] bg-background"
                  />
                  {selection ? (
                    <ContentPanel
                      key={`${selection.id}-${selection.isNew}`}
                      lists={lists}
                      selection={selection}
                      onListsChanged={async (id) => {
                        const started = selection;
                        await loadLists();
                        // Only if nothing else was opened meanwhile.
                        setSelection((now) =>
                          now &&
                          now.id === started.id &&
                          !!now.isNew === !!started.isNew
                            ? id
                              ? { category: "content-lists", id }
                              : null
                            : now
                        );
                      }}
                    />
                  ) : (
                    <EmptyState />
                  )}
                </SidebarInset>
              </SidebarProvider>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="history" className="mt-0 flex-1 overflow-auto p-6">
          <LegalTextHistory label={label} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** Why there is no legal wording to edit (or why it did not load), in words. */
function BlockedState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div
        role="alert"
        className="mx-auto max-w-md rounded-lg border bg-card p-8 text-center shadow-sm"
      >
        <ShieldAlert className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
        <h2 className="mb-2 text-lg font-semibold">
          Legal wording is not available
        </h2>
        <p className="text-sm text-muted-foreground">{message}</p>
        {onRetry && (
          <Button variant="outline" className="mt-4" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <div className="max-w-sm space-y-2">
        <BookOpen
          className="mx-auto h-10 w-10 text-muted-foreground"
          aria-hidden
        />
        <h2 className="text-lg font-medium text-muted-foreground">
          Select a list
        </h2>
        <p className="text-sm text-muted-foreground">
          Choose a content list from the sidebar to edit it and its items, or
          add a list.
        </p>
      </div>
    </div>
  );
}

/** The open list's editor, or a new list's. */
function ContentPanel({
  lists,
  selection,
  onListsChanged,
}: {
  lists: ContentList[];
  selection: Selection;
  onListsChanged: (id: string | null) => Promise<void>;
}) {
  const list = selection.isNew
    ? undefined
    : lists.find((l) => l.id === selection.id);
  if (!selection.isNew && !list) return <EmptyState />;
  return (
    <ContentListEditor
      // Opened again with its saved name and parts after a save (new parts get ids).
      key={
        list
          ? `${list.name}:${list.parts.map((p) => `${p.id}${p.kind}${p.name}`).join("|")}`
          : "new"
      }
      list={list}
      onChanged={onListsChanged}
    />
  );
}
