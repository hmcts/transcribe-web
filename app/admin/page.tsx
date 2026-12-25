"use client";

import {
  Building2,
  Flag,
  Inbox,
  MessageSquareWarning,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  AdminPlaceholder,
  LoadingState,
  TAB_TRIGGER_CLASS,
} from "@/components/admin/admin-states";
import { ApprovalsPanel } from "@/components/admin/approvals-panel";
import { DocumentContentTab } from "@/components/admin/document-content-tab";
import { FeatureFlagsPanel } from "@/components/admin/feature-flags-panel";
import { FeedbackPanel } from "@/components/admin/feedback-panel";
import { JurisdictionsPanel } from "@/components/admin/jurisdictions-panel";
import { SuperAdministratorsPanel } from "@/components/admin/super-administrators-panel";
import { TemplatesRedirect } from "@/components/admin/templates/template-redirect";
import { UserAccountsPanel } from "@/components/admin/user-accounts-panel";
import { UsersPanel } from "@/components/admin/users-panel";
import { AdminToManage } from "@/components/manage/admin-to-manage";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePageTitle } from "@/hooks/use-page-title";
import type { Permission } from "@/lib/access/types";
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

export default function AdminPage() {
  // useSearchParams needs a Suspense boundary for the page to build. With `redesign_manage`
  // on, this page only sends the person to /manage (DIAAT-564); off, the tabs are as they were.
  return (
    <Suspense fallback={<LoadingState />}>
      <AdminToManage>
        <AdminTabs />
      </AdminToManage>
    </Suspense>
  );
}

/**
 * `/admin?tab=approvals&request=<id>` (the link in the approvers' email,
 * DIAAT-398) opens that tab, and the approvals queue highlights that request. The
 * link carries only the id: what the person may see is decided by the API.
 */
function AdminTabs() {
  // Only the tabs set the title; with redesign_manage on, this page sends the person on.
  usePageTitle("Admin");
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
                  <DocumentContentTab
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
      // the only one the API lets a jurisdiction administrator manage. With templates_redesign
      // on (DIAAT-563) the tab sends the person to /admin/templates; off, it is the live editor.
      if (currentCode === undefined) return <LoadingState />;
      return currentCode ? (
        <TemplatesRedirect code={currentCode} jurisdictionName={currentName} />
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
