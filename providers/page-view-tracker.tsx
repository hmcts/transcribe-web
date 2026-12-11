"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { track } from "@/lib/analytics";

/** Page views for product analytics (OBS-3), sent only with analytics consent.
 * The route is the page's (`/recording/jobs/:id`), or `/:not-found`. */
export default function PageViewTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) track("$pageview", { $current_url: pathname });
  }, [pathname]);

  return null;
}
