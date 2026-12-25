import "server-only";

/**
 * Whether a page that is not ready to publish may be shown (D16, D17).
 *
 * Read from the environment at request time, not build time: CNP builds one
 * image for every environment, so a value read at build would be frozen.
 *
 *  - "unset": the default. Nothing new is shown (the legacy privacy page stays;
 *    the accessibility statement is not found and not linked).
 *  - "preview": the draft is shown, marked as a draft, for reviewers.
 *  - "published": the page is live (the unit that owns the page also checks it
 *    is complete before it drops the draft notice).
 *
 * Any other value, including an empty one, is "unset": it fails closed.
 * Server-only: a client component is given the result as a prop.
 */
export type PublicationMode = "unset" | "preview" | "published";

export type PublicationName = "privacy" | "accessibility";

const ENV_NAME: Record<PublicationName, string> = {
  privacy: "PRIVACY_NOTICE",
  accessibility: "ACCESSIBILITY_STATEMENT",
};

export function publicationMode(name: PublicationName): PublicationMode {
  const value = process.env[ENV_NAME[name]]?.trim();
  return value === "preview" || value === "published" ? value : "unset";
}

/** The footer links to the accessibility statement only when it may be read. */
export function accessibilityStatementVisible(): boolean {
  return publicationMode("accessibility") !== "unset";
}
