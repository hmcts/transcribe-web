import { redesignDefault } from "@/lib/flags/redesign-flags";

/**
 * The union of roles (DIAAT-551b, DIAAT-555, D1): the API system flag `union_roles`.
 *
 * On, a person chooses a jurisdiction, not a jurisdiction and a role, and holds every role they
 * have there at once. The web then sends `PUT /api/me/context` with the jurisdiction only and
 * names no role in `X-Role` (the API ignores a role it is sent for a jurisdiction, BD-11-5, and
 * treats a stale one as advisory, BD-11-8). Off, nothing changes.
 *
 * The value is read from `GET /api/flags` like any other (see `useUnionRoles` for components);
 * this module holds it for the code that is not a component: building a request, which happens
 * outside React (`lib/access/api.ts`, `lib/jurisdiction-session.ts`). The two providers that
 * read the flags (`RuntimeFlagsProvider` and the picker's `ChooseWhere`) keep it up to date.
 * Until the flags have been read it is the deploy-time default, `NEXT_PUBLIC_UNION_ROLES`
 * (off unless "true"), as for every other flag.
 *
 * TODO(security): Security confirms the policy note for the union (D1 point 2: the audit record
 * keeps the set of roles that applied and the role that authorised the action; PROVISIONAL)
 * before `union_roles` is switched on anywhere real. Nothing here says it in words for a user;
 * no policy text was written in this unit, and it does not block the build.
 */
export const UNION_ROLES_FLAG = "union_roles";

let override: boolean | null = null;

/** Record what the API said (or null to go back to the deploy-time default). */
export function setUnionRoles(value: boolean | null): void {
  override = value;
}

/** Whether requests should be built for the union of roles. */
export function unionRolesOn(): boolean {
  return override ?? redesignDefault(UNION_ROLES_FLAG);
}
