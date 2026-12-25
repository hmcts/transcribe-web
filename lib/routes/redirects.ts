import { ROUTES } from "@/lib/routes";

// DIAAT-553, D18: the one record of every legacy address, where it goes, under
// which flag, and who redirects it. Old addresses are never removed without a
// row here, so a bookmark or an email link (the approvers' link in GOV.UK Notify
// emails is `/admin?tab=approvals&request=<id>`) keeps working.
//
// Two ways a row is applied (`via`):
//  - "proxy": `proxy.ts` answers it with a 307. Only static rows (`when: null`)
//    are ever applied there: the proxy reads flags only for its dictation check, and a
//    runtime flag per row would be a second flag reader on the request path.
//  - "page": the owner of the page calls `useLegacyRedirect({ to, when })`
//    (hooks/use-legacy-redirect.ts), which waits for the flags, then replaces.
//    Turning the flag off is the rollback: no deploy.
//
// The table is also written out for people in docs/route-map.md.

export interface LegacyRoute {
  /** The legacy path. A segment written `:id` stands for any one segment. */
  from: string;
  /**
   * Where it goes. `null` when the owner works the target out (`/admin` goes to
   * the Manage section that the query names, and which the person may see).
   */
  to: string | null;
  /** The redesign flag that switches the row on, or `null` for a row that is always on. */
  when: string | null;
  via: "proxy" | "page";
  /** The unit (or area) that applies a "page" row, or that retires the page of a "proxy" row. */
  owner: string;
  /** What the table cannot say in its columns. */
  note?: string;
}

/**
 * Every legacy address that goes somewhere else. Order does not matter: the
 * `from` values do not overlap.
 */
export const LEGACY_ROUTES: readonly LegacyRoute[] = [
  {
    from: "/support",
    to: ROUTES.help,
    when: null,
    via: "proxy",
    owner: "shell-17",
  },
  {
    from: "/unauthorised",
    to: ROUTES.home,
    when: null,
    via: "proxy",
    owner: "shell-17",
  },
  {
    from: "/speech-demo",
    to: ROUTES.home,
    when: null,
    via: "proxy",
    owner: "shell-17",
  },
  {
    from: "/upload",
    to: ROUTES.addRecording,
    when: "redesign_add_recording",
    via: "page",
    owner: "shell-23 (app/upload/page.tsx), ships with hearings-11",
    note: "Not applied yet: app/upload/page.tsx has no LegacyRedirect until /hearings/add-recording exists. BD-shell-23-3: /upload is the dictation-from-a-file upload; a person must confirm it may go before the flag is switched on.",
  },
  {
    from: "/decisions",
    to: "/hearings?type=dictation",
    when: "redesign_hearings",
    via: "page",
    owner: "hearings-10",
  },
  {
    from: "/recording",
    to: "/hearings?type=recording",
    // The hearings spec names redesign_add_recording: the row waits until Add a
    // recording exists, or the old page's own "add" link would lead nowhere.
    when: "redesign_add_recording",
    via: "page",
    owner: "hearings-10 / hearings-11",
    note: "BD-shell-23-2: waits for redesign_add_recording, not redesign_hearings. Applied by app/recording/page.tsx (hearings-11); the target needs redesign_hearings on too, as redesign_add_recording is documented to require it.",
  },
  {
    from: "/record",
    to: ROUTES.workspaceCurrent("notes"),
    when: "hearing_workspace",
    via: "page",
    owner: "workspace-23",
    note: "Only `mode=mic` or no mode; `mode=screen` and `mode=upload` stay on the legacy page. In-flight drafts finish on the old flow (D18).",
  },
  {
    from: "/recording/jobs/:id",
    to: "/hearing/:id/transcript",
    when: "hearing_workspace",
    via: "page",
    owner: "workspace-23",
  },
  {
    from: "/admin",
    to: null,
    when: "redesign_manage",
    via: "page",
    owner:
      "manageother-3 (app/admin/page.tsx, not the layout: /admin/templates/** is not redirected)",
    note: "Never removed: the approvers' email link `/admin?tab=approvals&request=<id>` must keep working for the life of the service. The target is `manageHrefFor(search)`.",
  },
  {
    from: "/request-access",
    to: ROUTES.yourAccess,
    when: null,
    via: "page",
    owner: "content-8 (redirect() in app/request-access/page.tsx)",
  },
];

/** Pages that stay where they are. A legacy address is a row above or is listed here. */
export const KEPT_ROUTES: readonly {
  path: string;
  owner: string;
  note?: string;
}[] = [
  {
    path: "/coming-soon",
    owner: "shell-18",
    note: "Reachable by address only once shell-18 removes the error redirect; retiring it needs a product owner's yes.",
  },
  { path: "/", owner: "content" },
  { path: "/help", owner: "content" },
  { path: "/cookies", owner: "content" },
  { path: "/privacy", owner: "content" },
  { path: "/your-details", owner: "content" },
];

/** A pathname without a trailing slash (`/support/` is `/support`); the root stays `/`. */
function trimSlash(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
}

/**
 * Whether `pathname` is the row's `from`, and the value each `:id` stood for.
 * `null` when it is not.
 */
function match(from: string, pathname: string): string[] | null {
  const wanted = from.split("/").filter(Boolean);
  const parts = trimSlash(pathname).split("/").filter(Boolean);
  if (wanted.length !== parts.length) return null;
  const ids: string[] = [];
  for (const [at, part] of wanted.entries()) {
    if (part === ":id") ids.push(parts[at]);
    else if (part !== parts[at]) return null;
  }
  return ids;
}

/** The row for a legacy pathname, or undefined. */
export function legacyRouteOf(pathname: string): LegacyRoute | undefined {
  return LEGACY_ROUTES.find((row) => match(row.from, pathname) !== null);
}

/**
 * The row whose `from` is exactly `from`. Throws when there is none, so a page that
 * reads its own row fails loudly in its test, never redirects to a default.
 */
export function legacyRow(from: string): LegacyRoute & { to: string } {
  const row = LEGACY_ROUTES.find((each) => each.from === from);
  if (!row || row.to === null) {
    throw new Error(`No legacy redirect row with a target for ${from}`);
  }
  return row as LegacyRoute & { to: string };
}

/**
 * `to` with the query of the old address carried over. A parameter `to` names
 * itself wins over one of the same name in the old address
 * (`/decisions?type=x` still lands on `?type=dictation`). `search` is a query
 * string with or without its `?`.
 */
export function carryQuery(to: string, search: string): string {
  const carried = new URLSearchParams(search.replace(/^\?/, ""));
  if ([...carried.keys()].length === 0) return to;
  const [path, own = ""] = to.split("?");
  const merged = new URLSearchParams(own);
  for (const [key, value] of carried) {
    if (!merged.has(key)) merged.append(key, value);
  }
  const query = merged.toString();
  return query ? `${path}?${query}` : path;
}

/** `row.to` with its `:id` filled in from the address that matched. */
export function targetOf(row: LegacyRoute, pathname: string): string | null {
  if (row.to === null) return null;
  const ids = match(row.from, pathname) ?? [];
  let at = 0;
  return row.to.replace(/:id/g, () => encodeURIComponent(ids[at++] ?? ""));
}

/**
 * What the proxy does with a request: the row, and the path and query to
 * redirect to, for a static `via: "proxy"` row. `null` for anything else,
 * including a proxy row that names a flag (the proxy cannot read it, so it
 * never applies one).
 */
export function redirectFor(
  pathname: string,
  search = ""
): { row: LegacyRoute; location: string } | null {
  const row = legacyRouteOf(pathname);
  if (!row || row.via !== "proxy" || row.when !== null) return null;
  const to = targetOf(row, pathname);
  if (to === null) return null;
  return { row, location: carryQuery(to, search) };
}
