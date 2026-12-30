import type { Assignment, Permission } from "@/lib/access/types";
import {
  isDictationPathActive,
  isHearingRecordingsPathActive,
  isPathActive,
} from "@/lib/navigation";
import { ROUTES, WORKSPACE_BASE } from "@/lib/routes";

// DIAAT-550b, DIAAT-551a: what the top bar offers and where a person lands,
// from permissions and flags only. A role name never decides anything here
// (DIAAT-384, `no-role-strings.test.ts`): "judge" is `judgeCapable` below.
//
// Pure code. The header (shell-11) renders what `navItemsFor` returns; the
// brand link, the Not found page and "Go to your home page" buttons use `homeFor`.

type Can = (permission: Permission) => boolean;
type Flag = (name: string) => boolean;

export type NavItemId =
  | "today"
  | "hearings"
  | "decisions"
  | "recordings"
  | "translation"
  | "manage";

/**
 * A slot for a count shown beside the label. `waitingRequests` is filled by the
 * Manage area (manageother-6) with the number of access requests waiting; the
 * item only says it may carry one. No count, no badge.
 */
export type NavBadge = "waitingRequests";

export interface NavItem {
  id: NavItemId;
  label: string;
  href: string;
  /** Whether the item is the current one for this pathname (`aria-current="page"`). */
  matches: (pathname: string | null) => boolean;
  badge?: NavBadge;
}

export interface NavInput {
  can: Can;
  /** The runtime or deploy-time dictation flag (`useDictationEnabled`). */
  dictationEnabled: boolean;
  /** Whether the jurisdiction uses hearing recordings. */
  hasHearingRecordings: boolean;
  /** The jurisdiction's word for hearing recordings (`wording("nav.recordings")`). */
  recordingsLabel: string;
  /** A per-surface redesign flag, by its API name (`useRedesignFlag`). */
  flag: Flag;
}

/** Whoever can dictate or own recordings: the people the Today and Hearings pages are for. */
export function isJudgeCapable(can: Can): boolean {
  return can("dictation.use") || can("recording.own");
}

export function navItemsFor({
  can,
  dictationEnabled,
  hasHearingRecordings,
  recordingsLabel,
  flag,
}: NavInput): NavItem[] {
  const items: NavItem[] = [];
  const judgeCapable = isJudgeCapable(can);

  if (flag("redesign_today") && judgeCapable) {
    items.push({
      id: "today",
      label: "Today",
      href: ROUTES.today,
      // Only the exact address Today is served at (`/today`).
      matches: (pathname) => pathname === ROUTES.today,
    });
  }

  if (flag("redesign_hearings") && judgeCapable) {
    items.push({
      id: "hearings",
      label: "Hearings",
      href: ROUTES.hearings,
      // The workspace (`/hearing/...`) is part of Hearings.
      matches: (pathname) =>
        isPathActive(pathname, ROUTES.hearings) ||
        isPathActive(pathname, WORKSPACE_BASE),
    });
  } else if (!flag("redesign_hearings")) {
    // The live conditions of components/layout/header.tsx, so the shell can
    // ship before the Hearings list does.
    if (dictationEnabled && can("dictation.use")) {
      items.push({
        id: "decisions",
        label: "Decisions",
        href: ROUTES.decisions,
        matches: (pathname) =>
          isPathActive(pathname, ROUTES.decisions) ||
          isDictationPathActive(pathname),
      });
    }
    if (can("recording.own") && hasHearingRecordings) {
      items.push({
        id: "recordings",
        label: recordingsLabel,
        href: ROUTES.recordings,
        matches: (pathname) => isHearingRecordingsPathActive(pathname),
      });
    }
  }

  if (flag("live_translation") && can("translation.use")) {
    items.push({
      id: "translation",
      label: "Live translation",
      href: ROUTES.translation,
      matches: (pathname) => isPathActive(pathname, ROUTES.translation),
    });
  }

  if (can("admin.access")) {
    const redesigned = flag("redesign_manage");
    items.push({
      id: "manage",
      label: "Manage",
      href: redesigned ? ROUTES.manage : ROUTES.admin,
      matches: (pathname) =>
        isPathActive(pathname, ROUTES.manage) ||
        isPathActive(pathname, ROUTES.admin),
      ...(can("access.approve") ? { badge: "waitingRequests" as const } : {}),
    });
  }

  return items;
}

export interface HomeInput {
  can: Can;
  assignments: readonly Assignment[];
  flag: Flag;
}

/**
 * Where a person's home page is (551a): judge-capable gives Today (`/today`)
 * when `redesign_today` is on, else the welcome page at `/`; else an
 * administrator gives Manage (or the legacy admin area); else anyone who has
 * an assignment gives Your access; else `/`, where the no-access screen shows
 * in place of the page.
 */
export function homeFor({ can, assignments, flag }: HomeInput): string {
  if (isJudgeCapable(can)) {
    return flag("redesign_today") ? ROUTES.today : ROUTES.home;
  }
  if (can("admin.access")) {
    return flag("redesign_manage") ? ROUTES.manage : ROUTES.admin;
  }
  if (assignments.length > 0) return ROUTES.yourAccess;
  return ROUTES.home;
}
