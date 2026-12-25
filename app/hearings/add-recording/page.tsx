import type { Metadata } from "next";
import { Suspense } from "react";
import { AddRecordingGate } from "@/components/hearings/add-recording/add-recording-gate";
import { AddRecordingRoute } from "@/components/hearings/add-recording/add-recording-page";

// DIAAT-560b. The title follows the repo's pattern: the root layout adds
// " – BenchNotes". The hearing to add to is `?hearing=<id>`
// (ROUTES.addRecordingFor), so the page reads the query, which needs a
// Suspense boundary for the page to build.
export const metadata: Metadata = {
  title: "Add a recording",
};

export default function Page() {
  return (
    <AddRecordingGate>
      <Suspense fallback={null}>
        <AddRecordingRoute />
      </Suspense>
    </AddRecordingGate>
  );
}
