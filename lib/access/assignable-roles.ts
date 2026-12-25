/**
 * The two role values the Admin screens must name (authz contract, section 3).
 *
 * Everything else about roles comes from the API: what a caller may assign is
 * `GET /api/admin/roles`, what a user holds is in the lists the API returns, and
 * what the UI shows is decided by permissions. These two are the roles the
 * Jurisdictions screen and the Super administrators screen are about, and those
 * screens have to say which role they assign, because the API lists roles and
 * tells the web nothing about which one is which.
 *
 * This is not an authorisation decision: the API enforces who may assign what
 * (403 `assignment_not_allowed`), and the screens are shown by permission
 * (`jurisdiction_admin.assign`, `jurisdiction_super_admin.assign`). It is the web's
 * second list of role values, beside lib/access/requestable-roles.ts, and goes
 * away if the API ever labels the roles it returns.
 */

/** Assigned per jurisdiction, from the Jurisdictions screen. */
export const JURISDICTION_ADMINISTRATOR = "JurisdictionAdministrator";

/** Global (no jurisdiction), from the Super administrators screen. */
export const JURISDICTION_SUPER_ADMINISTRATOR =
  "JurisdictionSuperAdministrator";

/**
 * A plain-English line under each role the Add or give roles drawer offers (manageother-9,
 * P:4010-4031). Keyed by the role value the API lists; a role with no line here (the API may
 * list more than the web knows) is shown without one, never with a guess. This is copy, not an
 * authorisation decision: what a caller may give is `GET /api/admin/roles`. The legal text
 * manager line leaves out the prototype's "and draft decisions": decisions are not built (D39).
 */
export const ROLE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  Judge: "Dictate, upload recordings and see their own work",
  LegalTextManager: "Edit the jurisdiction\u2019s content lists",
};

/**
 * What a role gives, as the end of "You’ll lose access to ... straight away", for the
 * dialog that asks before someone removes a role of their own (manageother-32, D35). Keyed by
 * the role value the API lists. A role with no line here is described without one, never with
 * a guess (`grantsText`). Copy, not an authorisation decision: the API decides who may remove
 * what (it refuses the role the caller is acting in).
 */
export const ROLE_GRANTS: Readonly<Record<string, string>> = {
  Judge: "dictating, uploading recordings and your own work",
  LegalTextManager: "editing the content lists",
};

/** What `role` gives, for the own-role dialog; a role the web has no line for gets a plain one. */
export function grantsText(role: string): string {
  return ROLE_GRANTS[role] ?? "what that role lets you do";
}
