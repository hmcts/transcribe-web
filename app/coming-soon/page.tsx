"use client";

import type React from "react";
import LicenseCheckFail from "@/components/onboarding/license-check-fail";
import { usePageTitle } from "@/hooks/use-page-title";

export default function ComingSoonPage(): React.JSX.Element {
  usePageTitle("Coming soon");

  // The layout supplies the one <main>.
  return (
    <div className="flex min-h-[calc(100vh-50px)] items-center justify-center p-4">
      <div className="mx-auto max-w-2xl">
        <h1 className="sr-only">Coming soon</h1>
        <LicenseCheckFail />
      </div>
    </div>
  );
}
