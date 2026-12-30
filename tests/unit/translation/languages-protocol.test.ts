import { describe, expect, it } from "vitest";
import { splitLatinRuns } from "@/lib/translation/bidi";
import {
  ENGLISH,
  halfLabel,
  htmlLang,
  isLanguage,
  parseLanguages,
  type TranslationLanguage,
} from "@/lib/translation/languages";
import {
  parseServerMessage,
  translationSocketUrl,
} from "@/lib/translation/protocol";

const lang = (
  code: string,
  extra: Partial<TranslationLanguage> = {}
): TranslationLanguage => ({
  code,
  name: code,
  nativeName: code,
  speechLocale: null,
  textCode: code,
  rtl: false,
  speechInput: true,
  ...extra,
});

describe("languages", () => {
  it.each([
    ["en", "en-GB"],
    ["sq", "sq"],
    ["ro", "ro"],
    ["pl", "pl"],
    ["ar", "ar"],
    ["ku", "ckb"],
    ["ckb", "ckb"],
  ])("gives %s the lang attribute %s", (code, expected) => {
    expect(htmlLang(code === "en" ? ENGLISH : lang(code))).toBe(expected);
  });

  it("labels a half by its native name and English name", () => {
    expect(halfLabel(ENGLISH)).toBe("English");
    expect(
      halfLabel(lang("sq", { name: "Albanian", nativeName: "Shqip" }))
    ).toBe("Shqip · Albanian");
  });

  it("matches a detected language by code or text code", () => {
    const sorani = lang("ckb", { textCode: "ku" });
    expect(isLanguage(sorani, "ku")).toBe(true);
    expect(isLanguage(sorani, "ckb")).toBe(true);
    expect(isLanguage(sorani, "en")).toBe(false);
  });

  it("parses the languages list, dropping malformed entries", () => {
    const arabic = lang("ar", { rtl: true, speechLocale: "ar-SA" });
    expect(
      parseLanguages({ languages: [arabic, { code: "x" }, null] })
    ).toEqual([arabic]);
    expect(parseLanguages({})).toBeNull();
    expect(parseLanguages(null)).toBeNull();
  });
});

describe("splitLatinRuns", () => {
  it("isolates Latin runs inside Arabic text", () => {
    expect(splitLatinRuns("اسمي أحمد، وأعيش في Leeds City.")).toEqual([
      { text: "اسمي أحمد، وأعيش في ", latin: false },
      { text: "Leeds City", latin: true },
      { text: ".", latin: false },
    ]);
  });

  it("keeps numbers as their own run, and text with no Latin as one run", () => {
    expect(splitLatinRuns("وصلت في 2023")).toEqual([
      { text: "وصلت في ", latin: false },
      { text: "2023", latin: true },
    ]);
    expect(splitLatinRuns("سوپاس")).toEqual([{ text: "سوپاس", latin: false }]);
  });
});

describe("parseServerMessage", () => {
  it.each([
    [{ type: "ready", language: "sq", speechInput: false }],
    [
      {
        type: "partial",
        id: "u3",
        detectedLanguage: "en",
        source: "Hello",
        translation: "Përshëndetje",
      },
    ],
    [
      {
        type: "final",
        id: "u3",
        detectedLanguage: "sq",
        source: "Po",
        translation: "Yes",
        offsetMs: 1234,
        durationMs: 2300,
      },
    ],
    [{ type: "status", state: "no_audio", message: "quiet" }],
    [{ type: "ended" }],
  ])("reads %o", (message) => {
    expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
  });

  it.each([
    ["not json"],
    [JSON.stringify({ type: "mystery" })],
    [JSON.stringify({ type: "status", state: "exploded" })],
    [JSON.stringify({ type: "partial", source: "no id" })],
    [JSON.stringify(null)],
    [new ArrayBuffer(2)],
  ])("ignores %s", (data) => {
    expect(parseServerMessage(data)).toBeNull();
  });
});

describe("translationSocketUrl", () => {
  it("uses this origin, wss on https", () => {
    expect(
      translationSocketUrl("/translation/ws", {
        protocol: "https:",
        host: "benchnotes.aat.platform.hmcts.net",
      })
    ).toBe("wss://benchnotes.aat.platform.hmcts.net/translation/ws");
    expect(
      translationSocketUrl("translation/ws", {
        protocol: "http:",
        host: "localhost:3000",
      })
    ).toBe("ws://localhost:3000/translation/ws");
  });

  it("uses the local override when there is one", () => {
    expect(
      translationSocketUrl(
        "/translation/ws",
        { protocol: "http:", host: "localhost:3000" },
        "ws://127.0.0.1:8001/translation/ws"
      )
    ).toBe("ws://127.0.0.1:8001/translation/ws");
  });
});
