import type { Metadata } from "next";
import { LegacyPrivacyNotice } from "@/components/privacy/legacy-notice";
import { PrivacyNotice } from "@/components/privacy/privacy-notice";
import { PRIVACY_NOTICE, privacyView } from "@/lib/content/privacy-notice";
import { publicationMode } from "@/lib/content/publication";

// PRIVACY_NOTICE is read from the environment when the page is requested, not
// when it is built: one image serves every environment (see proxy.ts).
export const dynamic = "force-dynamic";

function currentView() {
  return privacyView(publicationMode("privacy"), PRIVACY_NOTICE);
}

// Shown as "Privacy notice – BenchNotes" (title template in app/layout.tsx).
// Kept out of search engines in every view: the draft is for reviewers, and the legacy
// notice (the default) names the Cabinet Office and its data protection address, which this
// service's own notice must not be found under until the DPO has signed the wording off.
export function generateMetadata(): Metadata {
  return { title: "Privacy notice", robots: { index: false, follow: false } };
}

export default function PrivacyPage() {
  const view = currentView();
  if (view === "legacy") return <LegacyPrivacyNotice />;
  return <PrivacyNotice notice={PRIVACY_NOTICE} draft={view === "draft"} />;
}
