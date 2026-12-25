import type React from "react";
import { HearingWorkspace } from "@/components/workspace/hearing-workspace";

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ hearingId: string }>;
}

/**
 * One hearing's workspace (DIAAT-556, SD-22). The layout does not remount when the tab changes
 * (each tab's page file renders nothing and only gives its address), so the workspace, and a
 * dictation under way in it, stays up while the tab changes. The id is a hearing's, or the word
 * `current` for the live dictation draft; never a case reference. The title is set in the
 * browser (the reference is loaded there), so there is no `generateMetadata`.
 */
export default async function Layout({ children, params }: LayoutProps) {
  const { hearingId } = await params;
  return <HearingWorkspace hearingId={hearingId}>{children}</HearingWorkspace>;
}
