"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SIGNED_OUT } from "@/lib/ask/answer";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";

/**
 * Asking by voice (DIAAT-536): the question box's microphone. It reaches the
 * speech service as dictation does (hooks/use-realtime-transcription.ts): a
 * token from the API, the microphone, then a conversation transcriber on the
 * endpoint the token came with, so the microphone's permission and the
 * service's errors are dictation's. What's said is given as it's heard; it
 * ends when the judge stops speaking, or stops it, and never sends. Stopped
 * part way, it still gives Speech's final form of the words being said, as
 * dictation keeps them; typing or sending drops it.
 */

export type Listening = "off" | "starting" | "on";

export const BLOCKED =
  "Your browser is blocking the microphone. Allow it for this site, then try again.";
export const NO_MICROPHONE =
  "No microphone was found. Type your question instead.";
export const NOT_WORKING =
  "Dictation isn't working right now. Type your question instead.";
export const NOTHING_HEARD =
  "Nothing was heard. Select the microphone to try again.";

/** Listening stops when nothing has been heard for this long. */
export const NOTHING_HEARD_MS = 10_000;
/** As dictation's: a pause this long ends what was said. */
const SEGMENTATION_SILENCE_MS = 1800;
const TOKEN_PATH = "/api/v1/ask/speech-token";

interface Options {
  /** Everything said so far, as it's heard. */
  onHeard: (said: string) => void;
  /** The judge stopped speaking: everything they said. */
  onDone: (said: string) => void;
  /** The judge stopped listening part way: everything said, as Speech finally made it out. */
  onFinalAfterStop: (said: string) => void;
  /** Listening couldn't start, or failed: what to tell the judge. */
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
  /** What's been said and finished with, and what's being said now. */
  said: string;
  saying: string;
  /** Stopped by the judge while Speech finishes the words being said. */
  finishing?: boolean;
}

/** "stopped": by the judge; "dropped": typing or sending took over; "quiet": the box went. */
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

/** The speech token, as Ask's other calls are made: signed out is said, never a move to sign-in. */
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

/** Whether this browser can be asked for the microphone at all. */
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

  /** The judge stopped listening: what was heard stays, and Speech's final form of it follows. */
  const stop = useCallback(() => {
    const attempt = current.current;
    if (attempt) end(attempt, "stopped");
  }, [end]);

  /** Typing or sending took over: nothing more is given, not even what Speech is finishing. */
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
