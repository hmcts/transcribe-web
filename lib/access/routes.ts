import type { Permission } from "@/lib/access/types";
import {
  canUseSection,
  hasAnyManageSection,
  manageSegments,
  sectionById,
} from "@/lib/manage/sections";
import { ROUTES } from "@/lib/routes";
import { templatesHref } from "@/lib/template-routes";

/**
 * Which permission each area of the app needs. The one place that says it:
 * the route guards (components/access/require-permission.tsx) and the redirect
 * after a context switch both read this table. The API enforces the same
 * permissions on its routes; this only decides what the UI shows.
 */
export interface RoutePermission {
  /** The path and everything below it. */
  prefix: string;
  /** Any one of these opens the area. */
  anyOf: Permission[];
  /** Pages that make sense to stay on after a context switch (a list-level page). */
  staysAfterSwitch?: boolean;
}

export const ROUTE_PERMISSIONS: RoutePermission[] = [
  // Today (DIAAT-552a): for a judge, who dictates or owns recordings
  // (shell-4-route-map adds the same row; keep them identical).
  {
    prefix: "/today",
    anyOf: ["dictation.use", "recording.own"],
    staysAfterSwitch: true,
  },
  { prefix: "/decisions", anyOf: ["dictation.use"], staysAfterSwitch: true },
  { prefix: "/record", anyOf: ["dictation.use"], staysAfterSwitch: true },
  { prefix: "/upload", anyOf: ["dictation.use"], staysAfterSwitch: true },
  // The judge's name on hearing documents: for those who record hearings.
  { prefix: "/your-details", anyOf: ["dictation.use"], staysAfterSwitch: true },
  { prefix: "/recording", anyOf: ["recording.own"], staysAfterSwitch: true },
  { prefix: "/admin", anyOf: ["admin.access"], staysAfterSwitch: true },
  // DIAAT-564: the Manage area, behind `redesign_manage`. The area opens with
  // `admin.access`; each section then asks for its own permission (lib/manage/sections.ts).
  { prefix: "/manage", anyOf: ["admin.access"], staysAfterSwitch: true },
  // DIAAT-553: the Hearings list. Only the list itself stays after a switch
  // (the "exact prefix" rule of landingAfterSwitch); a page below it never does.
  {
    prefix: "/hearings",
    anyOf: ["dictation.use", "recording.own"],
    staysAfterSwitch: true,
  },
  {
    prefix: "/translation",
    anyOf: ["translation.use"],
    staysAfterSwitch: true,
  },
  // The hearing workspace is a page about one item: it never carries over a
  // switch, so no `staysAfterSwitch`.
  { prefix: "/hearing", anyOf: ["recording.own", "dictation.use"] },
];

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** The rule for a path, or undefined if it is open to anyone who can see the app. */
export function ruleFor(pathname: string): RoutePermission | undefined {
  return ROUTE_PERMISSIONS.find((rule) => under(pathname, rule.prefix));
}

export function isPathAllowed(
  pathname: string,
  can: (permission: Permission) => boolean
): boolean {
  const rule = ruleFor(pathname);
  return !rule || rule.anyOf.some(can);
}

/**
 * Where to land after a switch: the same list-level page if the new context may
 * use it, else the home page. Pages about one item (a job, a draft) never carry
 * over, as that item belongs to the context that was left.
 *
 * `search` (the page's query, with its `?`) is kept with the page when the page stays: pass it for the
 * first choice of a context, when someone arrived on a link (the approval link in an email, `?tab=approvals&request=...`)
 * and has nothing to leave behind, and leave it out when switching from one context to another.
 */
export function landingAfterSwitch(
  pathname: string,
  can: (permission: Permission) => boolean,
  search = ""
): string {
  const rule = ruleFor(pathname);
  if (rule?.prefix === ROUTES.manage) {
    return landingFromManage(pathname, can, search);
  }
  if (under(pathname, templatesHref())) {
    return landingFromTemplates(pathname, can, search);
  }
  const stays =
    rule?.staysAfterSwitch && pathname === rule.prefix && rule.anyOf.some(can);
  return stays ? `${pathname}${search}` : "/";
}

/**
 * A switch from the Templates pages (DIAAT-563, SD-2, P-13): the list stays, as the live
 * Templates tab does, and works in the new jurisdiction; a page about one template (its
 * steps, the upload page) goes to the list, as the template belongs to the jurisdiction that
 * was left. A context that does not hold `templates.manage` has no list to land on: the Admin
 * page says what it can manage (the home page without `admin.access`).
 */
function landingFromTemplates(
  pathname: string,
  can: (permission: Permission) => boolean,
  search: string
): string {
  if (!can("admin.access")) return "/";
  if (!can("templates.manage")) return ROUTES.admin;
  return pathname === templatesHref()
    ? `${pathname}${search}`
    : templatesHref();
}

/**
 * A switch from the Manage area (DIAAT-564): `/manage` and `/manage/<section>` stay if the
 * new context may use them (the section table, not only `admin.access`); a page about one
 * item (`/manage/requests/<id>`) goes to its section's list page if that is allowed, as the
 * item belonged to the context that was left. Otherwise `/manage`, which says what the new
 * context can manage; when it can manage nothing, the home page.
 */
function landingFromManage(
  pathname: string,
  can: (permission: Permission) => boolean,
  search: string
): string {
  const segments = manageSegments(pathname);
  const section = segments[0] ? sectionById(segments[0]) : undefined;
  if (segments.length === 0 && can("admin.access"))
    return `${pathname}${search}`;
  if (section && can("admin.access") && canUseSection(section, can)) {
    return segments.length === 1 ? `${pathname}${search}` : section.href;
  }
  return hasAnyManageSection(can) ? ROUTES.manage : "/";
}
