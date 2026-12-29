"use client";

import { UNION_ROLES_FLAG } from "@/lib/flags/union-roles";
import { useAccess } from "@/providers/access";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * Whether the person works as the union of their roles in a jurisdiction (DIAAT-555, D1): the
 * `union_roles` flag, or an API answer that already lists more than one active role (so a web
 * that has not read the flag yet, or could not, still does not offer a role choice the API no
 * longer honours). Off for everyone with the flag off and one active role, which is exactly
 * today's header. Not for screens drawn above `RuntimeFlagsProvider`: `ChooseWhere` reads the
 * flag itself (`usePreContextFlags`).
 */
export function useUnionRoles(): boolean {
  const flag = useRedesignFlag(UNION_ROLES_FLAG);
  const { me } = useAccess();
  return flag || (me?.active_roles?.length ?? 0) > 1;
}

/**
 * The union as it applies to the context the person is in now. The union covers the roles held
 * in one jurisdiction; global roles stay separate (D1 point 3), and a null jurisdiction needs an
 * exact role (BD-11-4). So under "All jurisdictions" the role is still chosen with the role
 * control and `useUnionHere` is false; in a jurisdiction it is `useUnionRoles()`.
 */
export function useUnionHere(): boolean {
  const union = useUnionRoles();
  const { active } = useAccess();
  return union && active !== null && active.jurisdiction !== null;
}
