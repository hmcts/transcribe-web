import type { Metadata } from "next";
import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";
import { HearingsFlagGate } from "@/components/hearings/hearings-flag-gate";

// DIAAT-548a. The page title follows the repo's pattern (app/today/layout.tsx):
// the root layout adds " – BenchNotes". No `DictationSwitchedOff` banner here:
// its text is about a dictation page, and is wrong on a list that still shows
// recordings (spec 2.3.3); the list says it in a notice of its own.
export const metadata: Metadata = {
  title: "Hearings",
};

export default function HearingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RequireRoute prefix="/hearings">
      <HearingsFlagGate>{children}</HearingsFlagGate>
    </RequireRoute>
  );
}
