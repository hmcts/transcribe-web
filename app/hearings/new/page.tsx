import type { Metadata } from "next";
import { NewHearingGate } from "@/components/hearings/new-hearing/new-hearing-gate";
import { NewHearingPage } from "@/components/hearings/new-hearing/new-hearing-page";

// DIAAT-560a. The title follows the repo's pattern: the root layout adds " – BenchNotes".
// `/hearings/new`, `/hearings/new/dictate` and `/hearings/new/later` are one page; the last two
// select the way to start first (Today's start cards link to them).
export const metadata: Metadata = {
  title: "New hearing",
};

export default function Page() {
  return (
    <NewHearingGate>
      <NewHearingPage initialMode="dictate" />
    </NewHearingGate>
  );
}
