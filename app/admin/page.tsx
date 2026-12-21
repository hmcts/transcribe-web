"use client";

import {
  BookOpen,
  Building2,
  Flag,
  History,
  Inbox,
  MessageSquareWarning,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApprovalsPanel } from "@/components/admin/approvals-panel";
import { ContentListEditor } from "@/components/admin/content-list-editor";
import { FeatureFlagsPanel } from "@/components/admin/feature-flags-panel";
import { FeedbackPanel } from "@/components/admin/feedback-panel";
import { JurisdictionsPanel } from "@/components/admin/jurisdictions-panel";
import { LegalTextHistory } from "@/components/admin/legal-text-history";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import { UserAccountsPanel } from "@/components/admin/user-accounts-panel";
import { SuperAdministratorsPanel } from "@/components/admin/super-administrators-panel";
import { UsersPanel } from "@/components/admin/users-panel";
import { AppSidebar, type Selection } from "@/components/app-sidebar";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Permission } from "@/lib/access/types";
import type { ContentList } from "@/lib/admin-api";
import {
  describeLegalWordingError,
  fetchContentLists,
  isLegalWordingRefusal,
} from "@/lib/admin-api";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";

/**
 * The Admin tabs (DIAAT-384). Each shows only to a context holding one of its
 * permissions, which the API returns; no role names are involved. The API
 * enforces the same permissions on every call behind them.
 */
interface AdminTab {
  value: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  anyOf: Permission[];
}

const ADMIN_TABS: AdminTab[] = [
  {
    value: "document-content",
    label: "Document Content",
    anyOf: ["legal_text.manage"],
  },
  { value: "templates", label: "Templates", anyOf: ["templates.manage"] },
  { value: "users", label: "Users", icon: Users, anyOf: ["users.manage"] },
  {
    value: "approvals",
    label: "Approvals",
    icon: Inbox,
    anyOf: ["access.approve"],
  },
  {
    value: "jurisdictions",
    label: "Jurisdictions",
    icon: Building2,
    anyOf: ["jurisdictions.manage", "jurisdiction.create"],
  },
  {
    value: "user-accounts",
    label: "User accounts",
    icon: UserCog,
    anyOf: ["accounts.manage"],
  },
  {
    value: "super-admins",
    label: "Super administrators",
    icon: ShieldCheck,
    anyOf: ["jurisdiction_super_admin.assign"],
  },
  {
    value: "feature-flags",
    label: "Feature flags",
    icon: Flag,
    anyOf: ["feature_flags.manage"],
  },
  {
    value: "feedback",
    label: "Feedback",
    icon: MessageSquareWarning,
    anyOf: ["feedback.read"],
  },
];

const TAB_TRIGGER_CLASS =
  "rounded-none border-b-2 border-transparent px-1 pb-0 pt-0 h-10 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none font-medium";

export default function AdminPage() {
  // useSearchParams needs a Suspense boundary for the page to build.
  return (
    <Suspense fallback={<LoadingState />}>
      <AdminTabs />
    </Suspense>
  );
}

/**
 * `/admin?tab=approvals&request=<id>` (the link in the approvers' email,
 * DIAAT-398) opens that tab, and the approvals queue highlights that request. The
 * link carries only the id: what the person may see is decided by the API.
 */
function AdminTabs() {
  const { current, resolved } = useJurisdiction();
  const { can } = useAccess();
  const params = useSearchParams();
  const tabs = ADMIN_TABS.filter((tab) => tab.anyOf.some(can));
  const wanted = params?.get("tab") ?? null;
  const requestId = params?.get("request") ?? null;
  const initial = tabs.find((tab) => tab.value === wanted) ?? tabs[0];
  const [active, setActive] = useState(initial?.value);
  // A link followed while the page is open (same page, new query) moves the tab.
  const wantedIsAvailable = tabs.some((tab) => tab.value === wanted);
  useEffect(() => {
    if (wanted && wantedIsAvailable) setActive(wanted);
  }, [wanted, wantedIsAvailable]);

  if (tabs.length === 0) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <p role="status" className="text-muted-foreground">
          There is nothing to manage here in your role.
        </p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 top-[var(--chrome-top)] flex flex-col bg-background">
      <Tabs
        value={
          tabs.some((tab) => tab.value === active) ? active : tabs[0].value
        }
        onValueChange={setActive}
        className="flex flex-col h-full min-h-0"
      >
        <div className="shrink-0 border-b px-4">
          <TabsList className="h-10 max-w-full justify-start overflow-x-auto rounded-none bg-transparent p-0 gap-4">
            {tabs.map((tab) => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className={TAB_TRIGGER_CLASS}
              >
                {tab.icon && <tab.icon className="mr-1.5 h-4 w-4" />}
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {tabs.map((tab) => {
          if (tab.value === "document-content") {
            return (
              <TabsContent
                key={tab.value}
                value={tab.value}
                className="flex-1 min-h-0 overflow-hidden mt-0 data-[state=inactive]:hidden"
              >
                {/* DIAAT-342: the legal wording of the jurisdiction this tab works in.
                    Keyed by it, so nothing of another jurisdiction's carries over. */}
                {resolved ? (
                  <LegalWordingTab
                    key={current?.code ?? "none"}
                    code={current?.code ?? null}
                    name={current?.name ?? null}
                  />
                ) : (
                  <LoadingState />
                )}
              </TabsContent>
            );
          }
          return (
            <TabsContent
              key={tab.value}
              value={tab.value}
              // Kept mounted while another tab is open: unsaved jurisdiction or template
              // edits survive a look at another tab (DIAAT-344).
              forceMount={tab.value === "jurisdictions" ? true : undefined}
              className="flex-1 overflow-auto mt-0 p-6 data-[state=inactive]:hidden"
            >
              <AdminTabContent
                tab={tab.value}
                requestId={requestId}
                currentCode={resolved ? (current?.code ?? null) : undefined}
                currentName={current?.name}
              />
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}

function AdminTabContent({
  tab,
  requestId,
  currentCode,
  currentName,
}: {
  tab: string;
  requestId: string | null;
  /** The jurisdiction this tab works in: null, none; undefined, not loaded yet. */
  currentCode: string | null | undefined;
  /** Its name, as people know it. */
  currentName?: string;
}) {
  switch (tab) {
    case "templates":
      // DIAAT-344, DIAAT-406: the Word templates of the jurisdiction this tab works in,
      // the only one the API lets a jurisdiction administrator manage.
      if (currentCode === undefined) return <LoadingState />;
      return currentCode ? (
        <TemplatesEditor
          key={`templates:${currentCode}`}
          code={currentCode}
          jurisdictionName={currentName}
        />
      ) : (
        <AdminPlaceholder
          title="Templates"
          text="Choose a jurisdiction to work in from the top of the page to manage its templates."
        />
      );
    case "users":
      return <UsersPanel />;
    case "approvals":
      return <ApprovalsPanel highlightRequestId={requestId} />;
    case "jurisdictions":
      // DIAAT-356, DIAAT-394: jurisdictions, and who administers each.
      return <JurisdictionsPanel />;
    case "user-accounts":
      return <UserAccountsPanel />;
    case "super-admins":
      return <SuperAdministratorsPanel />;
    case "feature-flags":
      return <FeatureFlagsPanel />;
    case "feedback":
      return <FeedbackPanel />;
    default:
      return null;
  }
}

function AdminPlaceholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-4xl space-y-2">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-muted-foreground">{text}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Legal wording tab (one jurisdiction's: the one this tab works in)
// ---------------------------------------------------------------------------

function LoadingState() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
    </div>
  );
}

type ListsState =
  | { status: "loading" }
  | { status: "loaded"; lists: ContentList[] }
  | { status: "error"; error: unknown };

/**
 * The jurisdiction's legal wording: its content lists, every one its own (legal
 * frameworks, hearing types, or anything else its Legal Text Manager keeps). None is
 * built in.
 */
function LegalWordingTab({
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
      setSelection((current) =>
        current ?? (first ? { category: "content-lists", id: first.id } : null)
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
        <BookOpen className="mx-auto h-10 w-10 text-muted-foreground/40" />
        <h2 className="text-lg font-medium text-muted-foreground">
          Select a list
        </h2>
        <p className="text-sm text-muted-foreground/70">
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
