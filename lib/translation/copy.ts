import type { TranslationLanguage } from "@/lib/translation/languages";
import type { Failure, StatusBarKind } from "@/lib/translation/state";

export const TRANSLATION_COPY = {
  title: "Live translation",
  start: "Start live captions",
  chooseLanguage: "Choose the language the interpreter is working in",
  listening: "Listening · audio clear",
  connecting: "Connecting…",
  paused: "Captions are paused. Nothing is being captured.",
  noAudio: "No audio is reaching the captions. Check the microphone.",
  translationSlow: "Translation is taking longer than expected.",
  reconnecting: "Connection interrupted. Waiting to reconnect.",
  unavailable:
    "Translation is unavailable. Continue using the approved interpretation arrangements.",
  microphoneBlocked:
    "BenchNotes cannot use the microphone. Allow microphone access for this site in your browser, then start again.",
  noMicrophone:
    "No microphone was found. Connect a microphone, then start again.",
  keyAiAfterChip:
    "marks machine translation, which can be wrong. The interpreter is the official interpretation.",
  keyDraft:
    "Translations are drafts that no qualified translator has reviewed. Nothing is saved. Not approved for court use.",
  aiTooltip:
    "Machine translation. No person has checked it. The interpreter’s interpretation is what counts.",
  spokenEnglishTooltip:
    "Transcribed automatically from what was said. Not yet checked.",
  switchedOffTitle: "Live translation is switched off.",
  switchedOff:
    "It is not available at the moment. Continue using the approved interpretation arrangements.",
  endTitle: "End live captions?",
  endDescription:
    "The captions stop and the microphone is switched off. Nothing is saved.",
  endConfirm: "End captions",
} as const;

export function spokenTooltip(language: TranslationLanguage): string {
  return language.code === "en"
    ? TRANSLATION_COPY.spokenEnglishTooltip
    : `Transcribed automatically from what was said in ${language.name}.`;
}

export function statusBarText(kind: Exclude<StatusBarKind, null>): string {
  switch (kind) {
    case "connecting":
      return TRANSLATION_COPY.connecting;
    case "ok":
      return TRANSLATION_COPY.listening;
    case "paused":
      return TRANSLATION_COPY.paused;
    case "no_audio":
      return TRANSLATION_COPY.noAudio;
    case "translation_slow":
      return TRANSLATION_COPY.translationSlow;
    case "reconnecting":
      return TRANSLATION_COPY.reconnecting;
    case "error":
      return TRANSLATION_COPY.unavailable;
  }
}

export function failureText(failure: Failure): string {
  switch (failure) {
    case "microphone_blocked":
      return TRANSLATION_COPY.microphoneBlocked;
    case "no_microphone":
      return TRANSLATION_COPY.noMicrophone;
    case "switched_off":
      return TRANSLATION_COPY.switchedOff;
    case "unavailable":
      return TRANSLATION_COPY.unavailable;
  }
}
