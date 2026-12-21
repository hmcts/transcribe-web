"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SIGNED_OUT } from "@/lib/ask/answer";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";

/**
 * Reaches Speech as dictation does (hooks/use-realtime-transcription.ts), so the
 * microphone's permission and the service's errors are the same (DIAAT-536).
 */

export type Listening = "off" | "starting" | "on";

export const BLOCKED =
  "Your browser or computer is blocking the microphone. Allow it, then try again.";
export const NO_MICROPHONE =
  "No microphone was found. Type your question instead.";
export const NOT_WORKING =
  "Asking by voice isn't working. Type your question instead.";
export const NOTHING_HEARD =
  "Nothing was heard. Select the microphone to try again.";

export const NOTHING_HEARD_MS = 10_000;
// The same as dictation's.
const SEGMENTATION_SILENCE_MS = 1800;
const TOKEN_PATH = "/api/v1/ask/speech-token";

interface Options {
  onHeard: (said: string) => void;
  onDone: (said: string) => void;
  onFinalAfterStop: (said: string) => void;
  onProblem: (message: string) => void;
}

interface Transcriber {
  stopTranscribingAsync: (
    done: () => void,
    failed: (error: string) => void
  ) => void;
  close: () => void;
}

interface Attempt {
  stream?: MediaStream;
  transcriber?: Transcriber;
  timer?: ReturnType<typeof setTimeout>;
  said: string;
  saying: string;
  finishing?: boolean;
}

/** "dropped": typing or sending took over. "quiet": the question box has gone. */
type Ending = "done" | "stopped" | "dropped" | "quiet" | { problem: string };

type Token = { token: string; endpoint: string };

function joined(...parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

function problemOf(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return BLOCKED;
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return NO_MICROPHONE;
  }
  return NOT_WORKING;
}

/** Signed out is said, never a move to sign-in, which would lose the conversation. */
async function speechToken(): Promise<Token | { problem: string }> {
  try {
    const response = await recordingFetch(apiPath(TOKEN_PATH), {
      method: "GET",
    });
    if (response.status === 401) return { problem: SIGNED_OUT };
    if (!response.ok) return { problem: NOT_WORKING };
    const body: unknown = await response.json();
    const { token, endpoint } = (body ?? {}) as Record<string, unknown>;
    if (typeof token !== "string" || typeof endpoint !== "string") {
      return { problem: NOT_WORKING };
    }
    return { token, endpoint };
  } catch {
    return { problem: NOT_WORKING };
  }
}

export function canDictate(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

export function useAskDictation(options: Options) {
  const [listening, setListening] = useState<Listening>("off");
  const told = useRef(options);
  told.current = options;
  const current = useRef<Attempt | null>(null);
  const stopped = useRef<Attempt | null>(null);

  const dropFinal = useCallback(() => {
    if (stopped.current) stopped.current.finishing = false;
    stopped.current = null;
  }, []);

  const end = useCallback((attempt: Attempt, ending: Ending) => {
    if (current.current !== attempt) return;
    current.current = null;
    clearTimeout(attempt.timer);
    const transcriber = attempt.transcriber;
    if (transcriber) {
      if (ending === "stopped") {
        attempt.finishing = true;
        stopped.current = attempt;
      }
      const close = () => {
        attempt.finishing = false;
        transcriber.close();
      };
      transcriber.stopTranscribingAsync(close, close);
    }
    for (const track of attempt.stream?.getTracks() ?? []) track.stop();
    if (ending === "quiet") return;
    setListening("off");
    const said = joined(attempt.said, attempt.saying);
    if (ending === "done" && said) told.current.onDone(said);
    else if (ending === "done") told.current.onProblem(NOTHING_HEARD);
    else if (typeof ending === "object") told.current.onProblem(ending.problem);
  }, []);

  const start = useCallback(async () => {
    if (current.current) return;
    dropFinal();
    const attempt: Attempt = { said: "", saying: "" };
    current.current = attempt;
    setListening("starting");
    const going = () => current.current === attempt;

    const token = await speechToken();
    if (!going()) return;
    if ("problem" in token) {
      end(attempt, { problem: token.problem });
      return;
    }

    try {
      attempt.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (error) {
      if (going()) end(attempt, { problem: problemOf(error) });
      return;
    }
    if (!going()) {
      for (const track of attempt.stream.getTracks()) track.stop();
      return;
    }

    try {
      const sdk = await import("microsoft-cognitiveservices-speech-sdk");
      if (!going()) {
        for (const track of attempt.stream.getTracks()) track.stop();
        return;
      }
      const config = sdk.SpeechConfig.fromEndpoint(new URL(token.endpoint));
      config.authorizationToken = token.token;
      config.speechRecognitionLanguage = "en-GB";
      config.enableDictation();
      config.setProfanity(sdk.ProfanityOption.Raw);
      config.setProperty(
        "Speech_SegmentationSilenceTimeoutMs",
        String(SEGMENTATION_SILENCE_MS)
      );
      const transcriber = new sdk.ConversationTranscriber(
        config,
        sdk.AudioConfig.fromStreamInput(attempt.stream)
      );
      attempt.transcriber = transcriber;

      const quietFor = () => {
        clearTimeout(attempt.timer);
        attempt.timer = setTimeout(
          () => end(attempt, "done"),
          NOTHING_HEARD_MS
        );
      };
      transcriber.transcribing = (_sender, event) => {
        if (!going()) return;
        attempt.saying = event.result.text ?? "";
        told.current.onHeard(joined(attempt.said, attempt.saying));
        quietFor();
      };
      transcriber.transcribed = (_sender, event) => {
        const finishing = !going() && attempt.finishing === true;
        if (!going() && !finishing) return;
        const text = event.result.text?.trim() ?? "";
        if (
          event.result.reason !== sdk.ResultReason.RecognizedSpeech ||
          !text
        ) {
          return;
        }
        attempt.said = joined(attempt.said, text);
        attempt.saying = "";
        if (finishing) {
          attempt.finishing = false;
          told.current.onFinalAfterStop(attempt.said);
          return;
        }
        told.current.onHeard(attempt.said);
        end(attempt, "done");
      };
      transcriber.canceled = (_sender, event) => {
        if (!going()) return;
        end(
          attempt,
          event.reason === sdk.CancellationReason.Error
            ? { problem: NOT_WORKING }
            : "done"
        );
      };
      transcriber.sessionStopped = () => {
        if (going()) end(attempt, "done");
      };
      transcriber.startTranscribingAsync(
        () => {
          if (!going()) return;
          setListening("on");
          quietFor();
        },
        () => end(attempt, { problem: NOT_WORKING })
      );
    } catch {
      end(attempt, { problem: NOT_WORKING });
    }
  }, [end, dropFinal]);

  const stop = useCallback(() => {
    const attempt = current.current;
    if (attempt) end(attempt, "stopped");
  }, [end]);

  const drop = useCallback(() => {
    dropFinal();
    const attempt = current.current;
    if (attempt) end(attempt, "dropped");
  }, [end, dropFinal]);

  useEffect(
    () => () => {
      dropFinal();
      const attempt = current.current;
      if (attempt) end(attempt, "quiet");
    },
    [end, dropFinal]
  );

  return { listening, start, stop, drop };
}
