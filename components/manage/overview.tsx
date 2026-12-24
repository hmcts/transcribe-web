"use client";

import { NotAvailableInRole } from "@/components/access/require-permission";
import { OverviewTile } from "@/components/manage/overview-tile";
import { useManageJurisdiction } from "@/hooks/use-manage-jurisdiction";
import {
  type ManageSource,
  type ManageSourceState,
  useManageSummary,
} from "@/hooks/use-manage-summary";
import {
  hasAnyManageSection,
  type ManageSection,
  sectionsFor,
} from "@/lib/manage/sections";
import {
  flagsTile,
  jurisdictionsTile,
  listsTile,
  peopleTile,
  requestsTile,
  type TileText,
  templatesTile,
} from "@/lib/manage/summary";
import { useAccess } from "@/providers/access";

/** The line of the Templates tile while there is no jurisdiction to read (as the Templates page says). */
const CHOOSE_JURISDICTION =
  "Choose a jurisdiction to work in from the top of the page.";

/** What a tile shows once its source has an answer; `null` leaves the tile out. */
function textOf<T>(
  source: ManageSource<T>,
  toText: (data: T) => TileText | null
): TileText | null | undefined {
  return source.status === "ready" ? toText(source.data) : undefined;
}

function Tile<T>({
  section,
  source,
  toText,
  idleText,
}: {
  section: ManageSection;
  source: ManageSourceState<T>;
  toText: (data: T) => TileText | null;
  /** What to show when nothing is being read (no source to ask). */
  idleText?: TileText;
}) {
  if (source.status === "idle") {
    return idleText ? (
      <OverviewTile
        section={section}
        status="ready"
        heading={idleText.heading}
        line={idleText.line}
        attention={idleText.attention}
      />
    ) : null;
  }
  if (source.status === "loading" || source.status === "error") {
    return (
      <OverviewTile
        section={section}
        status={source.status}
        onRetry={source.retry}
      />
    );
  }
  const text = textOf(source, toText);
  // An API from before content lists: no tile.
  if (!text) return null;
  return (
    <OverviewTile
      section={section}
      status="ready"
      heading={text.heading}
      line={text.line}
      attention={text.attention}
    />
  );
}

/**
 * `/manage`: the Overview (S-6.1, M-1, D37; P:3317-3329). The page's one `h1`, a subtitle,
 * and a tile for each section the caller may use that has something to say, each a link to the
 * fix with real counts from the live endpoints (BD-5). Each tile loads on its own, so one that
 * cannot load does not hide the others.
 *
 * No tile for Accounts, Super administrators or Feedback (the prototype has none). With
 * `admin.access` and no section it is "not available in your role".
 */
export function ManageOverview() {
  const { can } = useAccess();
  const jurisdiction = useManageJurisdiction();
  const sections = sectionsFor(can);
  const ids = new Set<string>(sections.map((section) => section.id));
  const summary = useManageSummary(ids);
  if (!hasAnyManageSection(can)) return <NotAvailableInRole />;

  const section = (id: string) => sections.find((s) => s.id === id);
  const requests = section("requests");
  const templates = section("templates");
  const lists = section("lists");
  const people = section("people");
  const jurisdictions = section("jurisdictions");
  const flags = section("flags");

  // The prototype tests `has('ja') || has('ltm')`; the sections table says the same without
  // a role name: any section of "this jurisdiction".
  const where =
    jurisdiction && sections.some((s) => s.scope === "jurisdiction")
      ? jurisdiction.name
      : "BenchNotes";

  return (
    <div className="space-y-[22px]">
      <div>
        <h1
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight focus:outline-none"
        >
          Manage
        </h1>
        <p className="mt-1.5 max-w-[660px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          What needs your attention in {where}.
        </p>
      </div>
      <ul
        data-slot="manage-overview-tiles"
        className="grid list-none grid-cols-2 gap-3.5 p-0 max-[760px]:grid-cols-1"
      >
        {requests ? (
          <Tile
            section={requests}
            source={summary.requests}
            toText={requestsTile}
          />
        ) : null}
        {templates ? (
          <Tile
            section={templates}
            source={summary.templates}
            toText={templatesTile}
            idleText={{
              heading: templates.label,
              line: CHOOSE_JURISDICTION,
              attention: false,
            }}
          />
        ) : null}
        {lists ? (
          <Tile
            section={lists}
            source={summary.lists}
            toText={(data) => (data === null ? null : listsTile(data))}
          />
        ) : null}
        {people ? (
          <Tile section={people} source={summary.people} toText={peopleTile} />
        ) : null}
        {jurisdictions ? (
          <Tile
            section={jurisdictions}
            source={summary.jurisdictions}
            toText={jurisdictionsTile}
          />
        ) : null}
        {flags ? (
          <Tile section={flags} source={summary.flags} toText={flagsTile} />
        ) : null}
      </ul>
    </div>
  );
}
