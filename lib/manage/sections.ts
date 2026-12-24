import {
  FileText,
  Flag,
  Globe,
  Inbox,
  type LucideIcon,
  MessageSquareWarning,
  Scale,
  Shield,
  Users,
} from "lucide-react";
import type { Permission } from "@/lib/access/types";
import { ROUTES } from "@/lib/routes";

// DIAAT-564 M-1, S-6.1: the sections of the Manage area, and who sees each.
// The one place that says it, as `ROUTE_PERMISSIONS` (lib/access/routes.ts) is for routes.
// Permissions only: no role name decides anything here (`no-role-strings.test.ts`), so
// the sidebar follows the union of roles by itself when DIAAT-555 ships (D1).
// The API refuses every call a section makes without the permission: this table decides
// what the UI shows, never what is allowed.

type Can = (permission: Permission) => boolean;

export type ManageSectionId =
  | "templates"
  | "lists"
  | "people"
  | "requests"
  | "jurisdictions"
  | "accounts"
  | "admins"
  | "flags"
  | "feedback";

export interface ManageSection {
  id: ManageSectionId;
  /** The label in the sidebar and the page title (prototype P:3286-3287, P:5435). */
  label: string;
  icon: LucideIcon;
  /** `jurisdiction`: works in the jurisdiction the person is acting in. `service`: the whole service. */
  scope: "jurisdiction" | "service";
  /** Any one of these shows the section. */
  anyOf: Permission[];
  /** The section's own page (the list page, for a section with item pages). */
  href: string;
}

const at = (segment: string) => `${ROUTES.manage}/${segment}`;

/**
 * In sidebar order (P:1526-1534): the jurisdiction's own sections, then the whole
 * service's (jurisdictions, accounts), then super administrators, flags and feedback.
 */
export const MANAGE_SECTIONS: readonly ManageSection[] = [
  {
    id: "templates",
    label: "Templates",
    icon: FileText,
    scope: "jurisdiction",
    anyOf: ["templates.manage"],
    href: at("templates"),
  },
  {
    id: "lists",
    label: "Content lists",
    icon: Scale,
    scope: "jurisdiction",
    anyOf: ["legal_text.manage"],
    href: at("lists"),
  },
  {
    id: "people",
    label: "People",
    icon: Users,
    scope: "jurisdiction",
    anyOf: ["users.manage"],
    href: at("people"),
  },
  {
    id: "requests",
    label: "Access requests",
    icon: Inbox,
    scope: "jurisdiction",
    anyOf: ["access.approve"],
    href: at("requests"),
  },
  {
    id: "jurisdictions",
    label: "Jurisdictions",
    icon: Globe,
    scope: "service",
    anyOf: ["jurisdictions.manage", "jurisdiction.create"],
    href: at("jurisdictions"),
  },
  {
    id: "accounts",
    label: "All accounts",
    icon: Users,
    scope: "service",
    anyOf: ["accounts.manage"],
    href: at("accounts"),
  },
  {
    id: "admins",
    label: "Super administrators",
    icon: Shield,
    scope: "service",
    anyOf: ["jurisdiction_super_admin.assign"],
    href: at("admins"),
  },
  {
    id: "flags",
    label: "Feature flags",
    icon: Flag,
    scope: "service",
    anyOf: ["feature_flags.manage"],
    href: at("flags"),
  },
  {
    id: "feedback",
    label: "Feedback",
    icon: MessageSquareWarning,
    scope: "service",
    anyOf: ["feedback.read"],
    href: at("feedback"),
  },
];

export function sectionById(id: string): ManageSection | undefined {
  return MANAGE_SECTIONS.find((section) => section.id === id);
}

/** Whether the caller's permissions show this section. */
export function canUseSection(section: ManageSection, can: Can): boolean {
  return section.anyOf.some(can);
}

/** The sections the caller sees, in sidebar order. */
export function sectionsFor(can: Can): ManageSection[] {
  return MANAGE_SECTIONS.filter((section) => canUseSection(section, can));
}

/** Manage has something to show: `admin.access` and at least one section. */
export function hasAnyManageSection(can: Can): boolean {
  return can("admin.access") && sectionsFor(can).length > 0;
}

/**
 * The section an address under `/manage` belongs to (`/manage/requests/<id>` is
 * Access requests), or undefined for `/manage` itself and for anything that is not a
 * section (`/manage/wording`, a typed address). The Templates pages are at `/admin/templates`
 * and are a section too.
 */
export function sectionOfPath(pathname: string): ManageSection | undefined {
  if (/^\/admin\/templates(\/|$)/.test(pathname))
    return sectionById("templates");
  const [first] = manageSegments(pathname);
  return first ? sectionById(first) : undefined;
}

/** The parts of an address after `/manage`; empty for `/manage` and for any address outside it. */
export function manageSegments(pathname: string): string[] {
  const path = pathname.split(/[?#]/)[0];
  if (path !== ROUTES.manage && !path.startsWith(`${ROUTES.manage}/`))
    return [];
  return path.slice(ROUTES.manage.length).split("/").filter(Boolean);
}
