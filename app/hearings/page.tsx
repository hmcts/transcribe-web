import { Suspense } from "react";
import { HearingsPage } from "@/components/hearings/hearings-page";

// `useSearchParams` (the `?type=` Source select) needs a Suspense boundary for
// the page to build.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <HearingsPage />
    </Suspense>
  );
}
