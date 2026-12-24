import type { Metadata } from "next";
import { NotFoundState } from "@/components/states";

// Shown as "Page not found – BenchNotes" (title template in app/layout.tsx). Next adds
// `noindex` to a 404 itself.
export const metadata: Metadata = { title: "Page not found" };

/**
 * An address that is no page's, and any page that throws `notFound()`. It renders inside the
 * root layout, so a signed-in person has the header, footer and skip link, and a signed-out
 * one the public shell. `app/recording/jobs/[jobId]/not-found.tsx` still answers for a missing job.
 */
export default function NotFound() {
  return <NotFoundState />;
}
