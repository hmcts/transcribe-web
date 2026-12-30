"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useState } from "react";
import { LiveHeader } from "@/components/translation/live-header";
import { SetupPanel } from "@/components/translation/setup-panel";
import { SplitView } from "@/components/translation/split-view";
import { StatusBar } from "@/components/translation/status-bar";
import {
  TranslationKey,
  TranslationSwitchedOff,
} from "@/components/translation/translation-notices";
import { Segmented } from "@/components/ui/segmented";
import { TooltipProvider } from "@/components/ui/tooltip";
import { usePageTitle } from "@/hooks/use-page-title";
import {
  type TranslationSessionControls,
  useTranslationSession,
} from "@/hooks/use-translation-session";
import type { TranslationClientDeps } from "@/lib/translation/client";
import { ENGLISH } from "@/lib/translation/languages";
import { indicatorFor, statusBarFor } from "@/lib/translation/state";
import {
  useFlagsRead,
  useLiveTranslation,
  useRuntimeFlags,
} from "@/providers/runtime-flags";

type Lead = "en" | "other";

function LiveView({ session }: { session: TranslationSessionControls }) {
  const { state, pause, resume, end, reset } = session;
  const [lead, setLead] = useState<Lead>("en");
  const foreign = state.language;
  if (!foreign) return null;

  return (
    <section
      aria-labelledby="translation-title"
      className="flex h-[calc(100dvh-var(--chrome-top,3.5rem))] min-h-[32rem] flex-col"
    >
      <LiveHeader
        languageName={foreign.name}
        indicator={indicatorFor(state)}
        startedAt={state.startedAt}
        endedAt={state.endedAt}
        paused={state.paused}
        onPause={pause}
        onResume={resume}
        onEnd={end}
        onStartAgain={reset}
      />
      <StatusBar kind={statusBarFor(state)} />
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Segmented<Lead>
          aria-label="Which language comes first"
          value={lead}
          onValueChange={setLead}
          options={[
            { value: "en", label: "English first" },
            { value: "other", label: `${foreign.name} first` },
          ]}
        />
      </div>
      <SplitView
        english={ENGLISH}
        foreign={foreign}
        englishFirst={lead === "en"}
        statements={state.statements}
        live={state.phase !== "ended" && state.phase !== "failed"}
      />
      <TranslationKey className="border-t border-border px-4 py-3 sm:px-6" />
    </section>
  );
}

// Its own component so that switching the flag off unmounts it, which ends the session and
// releases the microphone and socket.
function TranslationWorkspace({
  deps,
  onSwitchedOff,
}: {
  deps?: TranslationClientDeps;
  onSwitchedOff: () => void;
}) {
  const session = useTranslationSession({ onSwitchedOff, deps });
  const { state } = session;
  const showSetup =
    state.phase === "idle" ||
    (state.phase === "failed" && state.statements.length === 0);

  return (
    <TooltipProvider delayDuration={200}>
      {showSetup ? (
        <SetupPanel
          onStart={session.start}
          onSwitchedOff={onSwitchedOff}
          failure={state.failure}
          initialLanguage={state.language?.code}
        />
      ) : (
        <LiveView session={session} />
      )}
    </TooltipProvider>
  );
}

export function TranslationPage({
  deps,
}: {
  deps?: TranslationClientDeps;
} = {}) {
  usePageTitle("Live translation");
  const enabled = useLiveTranslation();
  const flagsRead = useFlagsRead();
  const { reload } = useRuntimeFlags();
  const [switchedOff, setSwitchedOff] = useState(false);
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (enabled) setSwitchedOff(false);
  }
  const onSwitchedOff = useCallback(() => {
    setSwitchedOff(true);
    void reload();
  }, [reload]);

  if (!enabled && !flagsRead) {
    return (
      <p
        role="status"
        className="mx-auto flex max-w-2xl items-center gap-2 px-4 py-8 text-sm text-muted-foreground sm:px-6"
      >
        <Loader2
          aria-hidden="true"
          className="size-4 motion-safe:animate-spin"
        />
        Loading…
      </p>
    );
  }
  if (!enabled || switchedOff) return <TranslationSwitchedOff />;

  return <TranslationWorkspace deps={deps} onSwitchedOff={onSwitchedOff} />;
}
