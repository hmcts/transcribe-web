import type { Assignment, JurisdictionRef } from "@/lib/access/types";

/**
 * One place a person can work, with the roles they hold there (DIAAT-551a, shell-15).
 * `where` is null for the global roles (DIAAT-406, D1 point 3): they are one
 * "All jurisdictions" card, not a jurisdiction. Shared by the first sign-in picker and
 * the header switcher (shell-16).
 */
export interface JurisdictionCard {
  /** Stable key: the jurisdiction code, or "-" for the global roles. */
  key: string;
  where: JurisdictionRef | null;
  /** The pairs held there, in the order the API listed them. */
  roles: Assignment[];
}

/**
 * The assignments grouped by jurisdiction: jurisdictions in the order the API first
 * listed them, roles within one in API order, the global roles last. Nothing is
 * filtered: the API decides which contexts a person may act in.
 */
export function jurisdictionCards(
  assignments: Assignment[]
): JurisdictionCard[] {
  const cards = new Map<string, JurisdictionCard>();
  for (const assignment of assignments) {
    const key = assignment.jurisdiction?.code ?? "-";
    const card = cards.get(key);
    if (card) {
      card.roles.push(assignment);
    } else {
      cards.set(key, {
        key,
        where: assignment.jurisdiction,
        roles: [assignment],
      });
    }
  }
  const all = [...cards.values()];
  return [...all.filter((c) => c.where), ...all.filter((c) => !c.where)];
}

/**
 * The pair to work as after the person picks a jurisdiction in the header (the live rule,
 * DIAAT-406): the role they hold now if they hold it there too, else the first role they
 * hold there. Null when they hold nothing there (the API decides what they may act in; the
 * web never invents a pair). `where` is a card key: the jurisdiction code, or "-" for the
 * global roles.
 */
export function pairAfterChoosingJurisdiction(
  cards: JurisdictionCard[],
  where: string,
  currentRole: string
): Assignment | null {
  const roles = cards.find((card) => card.key === where)?.roles ?? [];
  return roles.find((a) => a.role === currentRole) ?? roles[0] ?? null;
}

/**
 * What the header's two controls have to show for this person (shell-16): the cards, the key
 * of the one they are working in, whether the jurisdiction control has anything to switch
 * (not with one jurisdiction and no global role), and the roles they hold where they are
 * working (the interim role control shows with more than one, D23).
 */
export function switcherParts(
  assignments: Assignment[],
  active: Assignment | null
): {
  cards: JurisdictionCard[];
  key: string;
  showJurisdiction: boolean;
  roles: Assignment[];
  showRole: boolean;
} {
  const cards = jurisdictionCards(assignments);
  const key = active?.jurisdiction?.code ?? "-";
  const hasGlobal = cards.some((card) => !card.where);
  const roles = cards.find((card) => card.key === key)?.roles ?? [];
  return {
    cards,
    key,
    showJurisdiction:
      active !== null &&
      cards.length > 0 &&
      !(cards.length === 1 && !hasGlobal),
    roles,
    showRole: active !== null && roles.length > 1,
  };
}
