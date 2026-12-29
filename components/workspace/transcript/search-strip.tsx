"use client";

import type { ComponentProps } from "react";
import { TranscriptSearch } from "@/components/recording/transcript/transcript-search";

export {
  QUERY_TOO_SHORT,
  RESULTS_PER_PAGE,
  type SearchProblem,
  type SearchResultLine,
} from "@/components/recording/transcript/transcript-search";

/**
 * The search strip (DIAAT-462, 557): the live `TranscriptSearch`, with its live props and its
 * live logic (matching, paging, stepping, focus), drawn in the workspace's way
 * (`variant="workspace"`). The legacy hearing page does not pass the variant and is unchanged.
 */
export function TranscriptSearchStrip(
  props: Omit<ComponentProps<typeof TranscriptSearch>, "variant">
) {
  return <TranscriptSearch {...props} variant="workspace" />;
}
