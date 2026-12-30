"use client";

import { CircleAlert, TriangleAlert } from "lucide-react";
import { SOFT_TONE_CLASS } from "@/components/ui/tone";
import { statusBarText } from "@/lib/translation/copy";
import type { StatusBarKind } from "@/lib/translation/state";
import { cn } from "@/lib/utils";

const WARNING_KINDS: readonly StatusBarKind[] = [
  "no_audio",
  "translation_slow",
  "reconnecting",
];

export function StatusBar({ kind }: { kind: StatusBarKind }) {
  const warning = WARNING_KINDS.includes(kind);
  return (
    <div className="px-4 pt-3 sm:px-6">
      <div role="status" data-status={kind ?? "none"}>
        {kind && kind !== "error" ? (
          <p
            className={cn(
              "flex items-center gap-2 rounded-lg text-[13.5px]",
              warning
                ? cn(SOFT_TONE_CLASS.amber, "px-3.5 py-2.5")
                : "text-muted-foreground"
            )}
          >
            {warning ? (
              <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  kind === "ok"
                    ? "bg-[color:var(--bn-success,#15803d)]"
                    : "bg-muted-foreground"
                )}
              />
            )}
            {statusBarText(kind)}
          </p>
        ) : null}
      </div>
      {kind === "error" ? (
        <p
          role="alert"
          className={cn(
            "flex items-start gap-2 rounded-lg px-3.5 py-3 text-[13.5px] font-medium",
            SOFT_TONE_CLASS.red
          )}
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {statusBarText("error")}
        </p>
      ) : null}
    </div>
  );
}
