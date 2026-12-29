"use client";

import { Eye } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace/workspace-context";

// DIAAT-541 AC 3.1 (P:2877, P:2920): "Show answers from Details" / "Hide answers from Details". It is a
// view only: it marks the answers on the page and changes neither the document nor the Word file.
// The state is the workspace's (DA-16), so it survives a switch to another tab and resets on reload;
// where there is no workspace around the tab it is the toggle's own.

export function useShowAnswers(): [boolean, (on: boolean) => void] {
  const workspace = useWorkspace();
  const [own, setOwn] = useState(false);
  if (workspace && typeof workspace.setShowAnswers === "function") {
    return [workspace.showAnswers === true, workspace.setShowAnswers];
  }
  return [own, setOwn];
}

// The name changes with the state (Show / Hide), so the button has no aria-pressed: both together
// would say the state twice, and a name that flips on a pressed toggle reads as its own opposite.
export function ShowAnswersToggle() {
  const [on, setOn] = useShowAnswers();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => setOn(!on)}
    >
      <Eye aria-hidden="true" />
      {on ? "Hide" : "Show"} answers from Details
    </Button>
  );
}
