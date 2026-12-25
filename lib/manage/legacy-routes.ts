import { ROUTES } from "@/lib/routes";

// DIAAT-564 M-1, D18, DIAAT-553: where an old Admin address goes. `/admin?tab=<tab>` is
// one page with tabs; Manage has a path for each. The registry row is in
// lib/routes/redirects.ts (`/admin`, owner manageother-3, page redirect behind
// `redesign_manage`); app/admin/page.tsx applies it.

/** The tab values of the live Admin page (app/admin/page.tsx `ADMIN_TABS`) and where each goes. */
const TAB_TO_PATH: Readonly<Record<string, string>> = {
  "document-content": `${ROUTES.manage}/lists`,
  templates: `${ROUTES.manage}/templates`,
  users: `${ROUTES.manage}/people`,
  approvals: `${ROUTES.manage}/requests`,
  jurisdictions: `${ROUTES.manage}/jurisdictions`,
  "user-accounts": `${ROUTES.manage}/accounts`,
  "super-admins": `${ROUTES.manage}/admins`,
  "feature-flags": `${ROUTES.manage}/flags`,
  feedback: `${ROUTES.manage}/feedback`,
};

/**
 * The Manage address for an old `/admin` address's query (with or without its `?`).
 *
 *  - `tab` names the section; no tab, or one that is not a tab, is the Manage start page.
 *  - `tab=approvals&request=<id>` (the link in the approvers' email, DIAAT-398) is
 *    `/manage/requests/<id>`. The id is opaque and grants nothing: the API decides what
 *    the person may see. It is encoded as one path segment, whatever it holds.
 *  - Nothing else in the query is carried: the new address has no query.
 */
export function manageHrefFor(search: string): string {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  const tab = params.get("tab");
  const path =
    tab && Object.hasOwn(TAB_TO_PATH, tab) ? TAB_TO_PATH[tab] : ROUTES.manage;
  const request = params.get("request");
  if (tab === "approvals" && request) {
    return `${path}/${encodeURIComponent(request)}`;
  }
  return path;
}
