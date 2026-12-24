/** What every upload saved with its hearing, in any jurisdiction, until 23 December 2026. */
export const IAC_TRIBUNAL =
  "First-tier Tribunal — Immigration and Asylum Chamber";

/**
 * The tribunal a hearing's page names. A hearing belongs to one jurisdiction and is only shown in it,
 * so that jurisdiction's name is the answer; the name stored with it is not to be trusted when it is
 * the fixed one above (an Employment Tribunal hearing holds it too). The Immigration and Asylum
 * Chamber keeps its full name.
 */
export function tribunalName(
  stored: string | null | undefined,
  jurisdiction: { code: string; name: string } | null | undefined
): string | null {
  if (stored && stored !== IAC_TRIBUNAL) return stored;
  if (!jurisdiction) return stored || null;
  return jurisdiction.code === "IAC" ? IAC_TRIBUNAL : jurisdiction.name;
}
