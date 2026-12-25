import { getTabJurisdiction } from "@/lib/jurisdiction-session";

// DIAAT-554, D2, D5, D20 (workspace-26): which hearing the live dictation draft has been linked to.
//
// A draft is linked to a hearing only when the judge confirms a match suggestion or creates the
// hearing (DIAAT-560's units); nothing here links, and `/hearing/current` follows a link only if one
// exists. The pointer is the hearing's id and nothing else (no reference, no words), held in this
// browser for this jurisdiction. The API stores no hearing for a live draft (backend-14 links a
// submitted dictation, not a draft), so a pointer is the whole of what "linked" can mean until the
// tech lead confirms the hearing model (D30); see BD-workspace-26-4.

const PREFIX = "bn:draft-hearing:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function keyFor(jurisdiction: string | null): string {
  return `${PREFIX}${jurisdiction ?? "-"}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The hearing this browser's live draft was linked to in the tab's jurisdiction, or null. */
export function readDraftLink(
  jurisdiction = getTabJurisdiction()
): string | null {
  try {
    const value = storage()?.getItem(keyFor(jurisdiction)) ?? null;
    return value && UUID.test(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Remember that the draft was linked to `hearingId`. For the flows that link on the judge's
 * confirmation (match suggestion, New hearing); never called by the workspace itself. A value
 * that is not an id is refused.
 */
export function rememberDraftLink(
  hearingId: string,
  jurisdiction = getTabJurisdiction()
): boolean {
  if (!UUID.test(hearingId)) return false;
  try {
    storage()?.setItem(keyFor(jurisdiction), hearingId);
    return storage() !== null;
  } catch {
    return false;
  }
}

/** Forget the link (the hearing is gone, or is not this user's). */
export function forgetDraftLink(jurisdiction = getTabJurisdiction()): void {
  try {
    storage()?.removeItem(keyFor(jurisdiction));
  } catch {
    // Nothing to forget where nothing can be stored.
  }
}
