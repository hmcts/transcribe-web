import type { Metadata } from "next";
import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";
import { TodayFlagGate } from "@/components/hearings/today/today-flag-gate";

// DIAAT-552a. Page titles follow the repo's pattern (app/recording/layout.tsx):
// the root layout adds " – BenchNotes".
export const metadata: Metadata = {
  title: "Today",
};

export default function TodayLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RequireRoute prefix="/today">
      <TodayFlagGate>{children}</TodayFlagGate>
    </RequireRoute>
  );
}
