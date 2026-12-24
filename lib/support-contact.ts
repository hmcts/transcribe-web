import { getEnv } from "@/lib/env";

// The one support contact for the whole service (DIAAT-567c, D21).
//
// TODO(service owner): the service owner chooses the real value and confirms
// it is monitored (D21). DIAAT-353 says that before full rollout support goes
// through Halo, marked with the jurisdiction, not a shared inbox. Until then
// this is the address the live Help page and home page already used, set by
// NEXT_PUBLIC_SUPPORT_CONTACT (a bare email address, or an https:// link such
// as a Halo route).
export const DEFAULT_SUPPORT_EMAIL = "JudicialTranscribe@justice.gov.uk";

export type SupportContact = {
  /** `mailto:` link for an address, the URL itself for an https link. */
  href: string;
  /** The address for a `mailto:` contact, "Contact support" for a link. */
  label: string;
  /** True when `href` leaves the app (open in a new tab). */
  external: boolean;
};

// No query, fragment, path or escape characters (? & = % # /), so an address
// with "?cc=" or "?subject=" appended falls back to the default.
const EMAIL =
  /^[^\s@<>"',;:()[\]\\?&=%#/]+@[^\s@<>"',;:()[\]\\?&=%#/]+\.[^\s@<>"',;:()[\]\\?&=%#/]+$/;

function emailContact(address: string): SupportContact {
  return { href: `mailto:${address}`, label: address, external: false };
}

function parse(value: string): SupportContact | null {
  const raw = value.trim();
  if (!raw || /\s/.test(raw)) return null;

  const address = raw.replace(/^mailto:/i, "");
  if (EMAIL.test(address)) return emailContact(address);

  // Only https links: no http, javascript:, data: or other schemes.
  if (/^https:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" && url.hostname) {
        return { href: url.href, label: "Contact support", external: true };
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The single support contact, read at run time (not build time) from
 * NEXT_PUBLIC_SUPPORT_CONTACT. An unset, empty or unusable value falls back to
 * the default address rather than rendering a broken or unsafe link.
 */
export function supportContact(): SupportContact {
  return (
    parse(getEnv("NEXT_PUBLIC_SUPPORT_CONTACT") ?? "") ??
    emailContact(DEFAULT_SUPPORT_EMAIL)
  );
}
