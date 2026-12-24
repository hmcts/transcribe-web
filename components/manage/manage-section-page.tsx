"use client";

import type React from "react";
import { AdminPlaceholder } from "@/components/admin/admin-states";
import { FeedbackPanel } from "@/components/admin/feedback-panel";
import { TemplatesRedirect } from "@/components/admin/templates/template-redirect";
import { AccountsPage } from "@/components/manage/accounts/accounts-page";
import { SuperAdministratorsPage } from "@/components/manage/admins/super-administrators-page";
import { ManageLists } from "@/components/manage/content-lists";
import { FeatureFlagsPage } from "@/components/manage/feature-flags-page";
import { ManageFeedback } from "@/components/manage/feedback-table";
import { JurisdictionAddPage } from "@/components/manage/jurisdictions/jurisdiction-add-page";
import { JurisdictionEditPage } from "@/components/manage/jurisdictions/jurisdiction-edit-page";
import { JurisdictionsListPage } from "@/components/manage/jurisdictions/jurisdictions-list-page";
import { PeoplePage } from "@/components/manage/people/people-page";
import { RequestsPage } from "@/components/manage/requests/requests-page";
import { SectionGate } from "@/components/manage/section-gate";
import { LoadingState } from "@/components/states";
import { FEEDBACK_RESTYLE_CONFIRMED } from "@/lib/manage/feedback-restyle";
import { type ManageSectionId, sectionById } from "@/lib/manage/sections";
import { useJurisdiction } from "@/providers/jurisdiction";

/**
 * One Manage page: the section gate, then the live Admin panel of that section, unchanged
 * (DIAAT-564 M-1). Each later unit replaces its panel with the redesigned one. This adds
 * no copy of its own beyond the page heading; the sidebar, the body column and the "no
 * access" notice belong to the shell (`ManageShell`, `SectionGate`).
 *
 * The page's one `h1` is the section's name. It takes focus after a client navigation
 * (`RouteFocus` finds it), hence `tabIndex={-1}`.
 *
 * `itemId` is the `<id>` of an item page (`/manage/requests/<id>`, `/manage/lists/<id>`,
 * `/manage/jurisdictions/<code>`). Access requests (it highlights that request, as the email
 * link did), Content lists (the list shown) and Jurisdictions (the Edit page) use it; the
 * others show their list page until the unit that builds the item page lands.
 *
 * `mode="new"` is the Add page (`/manage/jurisdictions/new`).
 *
 * A page that has its own heading block (People, All accounts, Super administrators, the Jurisdictions list,
 * Add and Edit pages, the restyled Feedback page: the `h1` with a subtitle and an action, a breadcrumb) says so in
 * `ownsHeading`, and this draws none.
 */
export function ManageSectionPage({
  id,
  itemId,
  mode,
}: {
  id: ManageSectionId;
  itemId?: string;
  mode?: "new";
}) {
  const section = sectionById(id);
  if (!section) return null;
  // Access requests is re-skinned (manageother-11): it draws its own h1 and subtitle.
  if (id === "requests") {
    return (
      <SectionGate section={section}>
        <RequestsPage requestId={itemId} />
      </SectionGate>
    );
  }
  const ownsHeading =
    id === "people" ||
    // All accounts and Super administrators are re-skinned (manageother-12): each draws its own h1 and subtitle.
    id === "accounts" ||
    id === "admins" ||
    id === "jurisdictions" ||
    // The restyled Feedback page (manageother-27) carries its own h1, subtitle and button.
    (id === "feedback" && FEEDBACK_RESTYLE_CONFIRMED);
  return (
    <SectionGate section={section}>
      {ownsHeading ? null : (
        <h1
          tabIndex={-1}
          className="mb-6 text-2xl font-semibold tracking-tight focus:outline-none"
        >
          {section.label}
        </h1>
      )}
      <SectionBody id={id} itemId={itemId} mode={mode} />
    </SectionGate>
  );
}

function SectionBody({
  id,
  itemId,
  mode,
}: {
  id: ManageSectionId;
  itemId?: string;
  mode?: "new";
}): React.ReactNode {
  const { current, resolved } = useJurisdiction();
  switch (id) {
    case "templates":
      // The Word templates of the jurisdiction this page works in (DIAAT-344, DIAAT-406).
      // `templates_redesign` on: the Templates pages (/admin/templates); off, or the flags
      // unreadable: the live editor, as before (DIAAT-563, D18). Until the flags are read it
      // shows a "Loading templates" line (BD-gate-b5-1).
      if (!resolved) return <LoadingState label="Loading…" />;
      return current?.code ? (
        <TemplatesRedirect
          key={`templates:${current.code}`}
          code={current.code}
        />
      ) : (
        <AdminPlaceholder
          title="Templates"
          text="Choose a jurisdiction to work in from the top of the page to manage its templates."
        />
      );
    case "lists":
      // DIAAT-342: the wording of this jurisdiction, keyed by it so nothing of another's
      // carries over.
      // The lists and the chosen one (manageother-14); `itemId` is `/manage/lists/<id>`.
      return resolved ? (
        <ManageLists
          key={current?.code ?? "none"}
          code={current?.code ?? null}
          name={current?.name ?? null}
          listId={itemId}
        />
      ) : (
        <LoadingState label="Loading…" />
      );
    case "people":
      return <PeoplePage />;
    case "requests":
      // Drawn by `ManageSectionPage` itself (it has its own heading).
      return null;
    case "jurisdictions":
      if (mode === "new") return <JurisdictionAddPage />;
      if (!itemId) return <JurisdictionsListPage />;
      // Edit {CODE} (manageother-18); another code is another page, so its form is new.
      return <JurisdictionEditPage key={itemId} code={itemId} />;
    case "accounts":
      return <AccountsPage />;
    case "admins":
      return <SuperAdministratorsPage />;
    case "flags":
      return <FeatureFlagsPage />;
    case "feedback":
      // TODO(D13): the live panel stays until information governance confirms who may read
      // recordings; see lib/manage/feedback-restyle.ts.
      return FEEDBACK_RESTYLE_CONFIRMED ? (
        <ManageFeedback />
      ) : (
        <FeedbackPanel />
      );
  }
}
