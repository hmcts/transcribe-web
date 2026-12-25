import type { Metadata } from "next";
import { CookieSettingsForm } from "@/components/cookies/cookie-settings-form";
import { getAuthConfig } from "@/lib/auth/config";

// Shown as "Cookie settings – BenchNotes" (title template in app/layout.tsx).
export const metadata: Metadata = { title: "Cookie settings" };

// The session lifetime is read from the environment at request time: one image
// is built and used for every environment, so it must not be frozen at build.
export const dynamic = "force-dynamic";

export default function CookiesPage() {
  const sessionHours = getAuthConfig().sessionTtlSeconds / 3600;
  return <CookieSettingsForm sessionHours={sessionHours} />;
}
