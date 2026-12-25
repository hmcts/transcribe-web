// DIAAT-560a, SD-hearings-10: the template a judge last started a hearing with, remembered in this
// browser for each jurisdiction. A per-viewer convenience, not shared state: it never reaches the
// server or another browser, and the page works the same without it. Every read and write is
// guarded, because storage can be absent or refuse in a private window, with site data blocked, or
// when it is full.

const KEY_PREFIX = "bn:last-template:";

/** The storage key for a jurisdiction (`bn:last-template:{jurisdiction code}`). */
export function lastTemplateKey(jurisdictionCode: string): string {
  return `${KEY_PREFIX}${jurisdictionCode}`;
}

/** The template id remembered for the jurisdiction, or null (nothing stored, or storage unavailable). */
export function readLastTemplate(
  jurisdictionCode: string | null | undefined
): string | null {
  if (!jurisdictionCode) return null;
  try {
    const value = window.localStorage.getItem(
      lastTemplateKey(jurisdictionCode)
    );
    return value && value.trim() !== "" ? value : null;
  } catch {
    return null;
  }
}

/** Remember `templateId` for the jurisdiction; `null` (a hearing with no template) forgets it. Never throws. */
export function writeLastTemplate(
  jurisdictionCode: string | null | undefined,
  templateId: string | null
): void {
  if (!jurisdictionCode) return;
  try {
    const key = lastTemplateKey(jurisdictionCode);
    if (templateId === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, templateId);
  } catch {
    // Storage is a convenience: not remembering is not an error.
  }
}
