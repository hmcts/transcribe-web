import { TRANSLATION_DISABLED } from "@/lib/access/refusals";
import { apiClient } from "@/lib/api-client";
import {
  parseLanguage,
  parseLanguages,
  type TranslationLanguage,
} from "@/lib/translation/languages";

export interface TranslationSession {
  sessionId: string;
  ticket: string;
  websocketPath: string;
  language: TranslationLanguage;
}

export class TranslationSessionError extends Error {
  constructor(
    readonly kind: "switched_off" | "unavailable",
    message: string
  ) {
    super(message);
    this.name = "TranslationSessionError";
  }
}

export async function createTranslationSession(
  language: string
): Promise<TranslationSession> {
  const response = await apiClient.request<unknown>("/translation/sessions", {
    method: "POST",
    body: JSON.stringify({ language }),
  });
  if (response.error) {
    throw new TranslationSessionError(
      response.code === TRANSLATION_DISABLED ? "switched_off" : "unavailable",
      response.error
    );
  }
  const body = response.data as Record<string, unknown> | undefined;
  const parsedLanguage = parseLanguage(body?.language);
  if (
    typeof body?.sessionId !== "string" ||
    typeof body.ticket !== "string" ||
    typeof body.websocketPath !== "string" ||
    !parsedLanguage
  ) {
    throw new TranslationSessionError(
      "unavailable",
      "The translation session response was not the expected shape"
    );
  }
  return {
    sessionId: body.sessionId,
    ticket: body.ticket,
    websocketPath: body.websocketPath,
    language: parsedLanguage,
  };
}

export type LanguagesResult =
  | { ok: true; languages: TranslationLanguage[] }
  | { ok: false; switchedOff: boolean };

export async function fetchTranslationLanguages(): Promise<LanguagesResult> {
  const response = await apiClient.request<unknown>("/translation/languages", {
    method: "GET",
    cache: "no-store",
  });
  if (response.error) {
    return { ok: false, switchedOff: response.code === TRANSLATION_DISABLED };
  }
  const languages = parseLanguages(response.data);
  return languages
    ? { ok: true, languages }
    : { ok: false, switchedOff: false };
}
