export interface TranslationLanguage {
  code: string;
  name: string;
  nativeName: string;
  speechLocale: string | null;
  textCode: string;
  rtl: boolean;
  speechInput: boolean;
}

export const ENGLISH: TranslationLanguage = {
  code: "en",
  name: "English",
  nativeName: "English",
  speechLocale: "en-GB",
  textCode: "en",
  rtl: false,
  speechInput: true,
};

// BCP 47 tags for the `lang` attribute. The API's text code for Sorani is the
// macrolanguage `ku`, but the script and dialect are Central Kurdish (`ckb`).
const HTML_LANG: Record<string, string> = {
  en: "en-GB",
  sq: "sq",
  ro: "ro",
  pl: "pl",
  ar: "ar",
  ku: "ckb",
  ckb: "ckb",
};

export function htmlLang(language: TranslationLanguage): string {
  return (
    HTML_LANG[language.code] ?? HTML_LANG[language.textCode] ?? language.code
  );
}

export const RTL_FONT_STACK =
  '"Noto Naskh Arabic", "Noto Sans Arabic", "Geeza Pro", "Segoe UI", Tahoma, sans-serif';

export function halfLabel(language: TranslationLanguage): string {
  return language.nativeName && language.nativeName !== language.name
    ? `${language.nativeName} · ${language.name}`
    : language.name;
}

export function isLanguage(
  language: TranslationLanguage,
  detected: string
): boolean {
  return detected === language.code || detected === language.textCode;
}

function isLanguageObject(value: unknown): value is TranslationLanguage {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.code === "string" &&
    typeof v.name === "string" &&
    typeof v.nativeName === "string" &&
    (typeof v.speechLocale === "string" || v.speechLocale === null) &&
    typeof v.textCode === "string" &&
    typeof v.rtl === "boolean" &&
    typeof v.speechInput === "boolean"
  );
}

export function parseLanguage(value: unknown): TranslationLanguage | null {
  return isLanguageObject(value) ? { ...value } : null;
}

/** The body of `GET /api/translation/languages`, keeping only well-formed entries. */
export function parseLanguages(body: unknown): TranslationLanguage[] | null {
  const list = (body as { languages?: unknown } | null)?.languages;
  if (!Array.isArray(list)) return null;
  return list.flatMap((entry) => {
    const language = parseLanguage(entry);
    return language ? [language] : [];
  });
}

export const SORANI_NOTE =
  "Kurdish Sorani speech can't be captured yet. English is translated into Sorani; rely on the interpreter for what the speaker says.";
