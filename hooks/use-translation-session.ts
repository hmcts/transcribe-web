"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { getEnv } from "@/lib/env";
import { createTranslationSession } from "@/lib/translation/api";
import { startAudioCapture } from "@/lib/translation/audio";
import {
  type SocketLike,
  TranslationClient,
  type TranslationClientDeps,
} from "@/lib/translation/client";
import type { TranslationLanguage } from "@/lib/translation/languages";
import { translationSocketUrl } from "@/lib/translation/protocol";
import {
  initialTranslationState,
  type TranslationSessionState,
  translationReducer,
} from "@/lib/translation/state";

export function defaultTranslationDeps(
  onSwitchedOff?: () => void
): TranslationClientDeps {
  return {
    createSession: createTranslationSession,
    openSocket: (url, protocols) =>
      new WebSocket(url, protocols) as unknown as SocketLike,
    startAudio: startAudioCapture,
    socketUrl: (path) =>
      translationSocketUrl(
        path,
        window.location,
        getEnv("NEXT_PUBLIC_TRANSLATION_WS_URL") || undefined
      ),
    onSwitchedOff,
  };
}

export interface TranslationSessionControls {
  state: TranslationSessionState;
  start: (language: TranslationLanguage) => void;
  pause: () => void;
  resume: () => void;
  end: () => void;
  reset: () => void;
}

/**
 * A live translation session for the page. Everything (microphone, audio
 * context, socket) is released when the session ends or the page unmounts.
 */
export function useTranslationSession({
  onSwitchedOff,
  deps,
}: {
  onSwitchedOff?: () => void;
  deps?: TranslationClientDeps;
} = {}): TranslationSessionControls {
  const [state, dispatch] = useReducer(
    translationReducer,
    initialTranslationState
  );
  const switchedOffRef = useRef(onSwitchedOff);
  switchedOffRef.current = onSwitchedOff;
  const depsRef = useRef(deps);
  const clientRef = useRef<TranslationClient | null>(null);

  const client = useCallback(() => {
    if (!clientRef.current) {
      const onSwitched = () => switchedOffRef.current?.();
      clientRef.current = new TranslationClient(
        dispatch,
        depsRef.current
          ? { ...depsRef.current, onSwitchedOff: onSwitched }
          : defaultTranslationDeps(onSwitched)
      );
    }
    return clientRef.current;
  }, []);

  useEffect(
    () => () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    },
    []
  );

  const start = useCallback(
    (language: TranslationLanguage) => void client().start(language),
    [client]
  );
  const pause = useCallback(() => client().pause(), [client]);
  const resume = useCallback(() => client().resume(), [client]);
  const end = useCallback(() => client().end(), [client]);
  const reset = useCallback(() => {
    client().dispose();
    dispatch({ type: "reset" });
  }, [client]);

  return { state, start, pause, resume, end, reset };
}
