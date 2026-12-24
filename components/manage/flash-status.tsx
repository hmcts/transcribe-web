"use client";

import { useEffect, useState } from "react";
import { takeFlash } from "@/lib/manage/flash";

/**
 * The status line of a page that was reached by a save ("ET added as a Draft. Appoint its
 * administrators next."). It takes the message left for `at`, its address, once, when it mounts. A live region that
 * is on the page empty and given its words afterwards is announced (WCAG 4.1.3); this one is
 * given them in the effect that takes the message.
 */
export function FlashStatus({ at }: { at: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    // Strict Mode runs this twice: only the run that finds the message sets it.
    const taken = takeFlash(at);
    if (taken) setText(taken);
  }, [at]);
  return (
    <p
      role="status"
      data-slot="flash-status"
      className={`text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))] ${text ? "mb-4 min-h-5" : ""}`}
    >
      {text}
    </p>
  );
}
