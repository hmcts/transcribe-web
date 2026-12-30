import { describe, expect, it } from "vitest";
import type { TranslationLanguage } from "@/lib/translation/languages";
import type { ServerMessage } from "@/lib/translation/protocol";
import {
  indicatorFor,
  initialTranslationState,
  latestFinal,
  MAX_STATEMENTS,
  newestFirst,
  statusBarFor,
  type TranslationAction,
  type TranslationSessionState,
  translationReducer,
} from "@/lib/translation/state";

const ALBANIAN: TranslationLanguage = {
  code: "sq",
  name: "Albanian",
  nativeName: "Shqip",
  speechLocale: "sq-AL",
  textCode: "sq",
  rtl: false,
  speechInput: true,
};

const run = (...actions: TranslationAction[]): TranslationSessionState =>
  actions.reduce(translationReducer, initialTranslationState);
const server = (message: ServerMessage): TranslationAction => ({
  type: "server",
  message,
  at: 5000,
});
const starting: TranslationAction = {
  type: "starting",
  language: ALBANIAN,
  at: 1000,
};
const ready = server({ type: "ready", language: "sq", speechInput: true });
const partial = (id: string, source: string): TranslationAction =>
  server({
    type: "partial",
    id,
    detectedLanguage: "en",
    source,
    translation: "",
  });
const final = (id: string, source: string): TranslationAction =>
  server({
    type: "final",
    id,
    detectedLanguage: "en",
    source,
    translation: `${source} (sq)`,
  });

describe("translationReducer", () => {
  it("goes live on ready", () => {
    const state = run(starting, ready);
    expect(state).toMatchObject({
      phase: "live",
      status: "listening",
      startedAt: 1000,
      language: ALBANIAN,
    });
  });

  it("replaces a partial with the next partial and settles it with the final", () => {
    let state = run(starting, ready, partial("u1", "Please"));
    state = translationReducer(state, partial("u1", "Please tell"));
    expect(state.statements).toEqual([
      expect.objectContaining({
        id: "u1",
        source: "Please tell",
        final: false,
      }),
    ]);
    state = translationReducer(state, final("u1", "Please tell us."));
    expect(state.statements).toEqual([
      expect.objectContaining({
        id: "u1",
        source: "Please tell us.",
        translation: "Please tell us. (sq)",
        final: true,
      }),
    ]);
    state = translationReducer(state, partial("u1", "late"));
    expect(state.statements[0]).toMatchObject({ source: "Please tell us." });
  });

  it("keeps statements in arrival order and shows them newest first", () => {
    const state = run(
      starting,
      ready,
      final("u1", "one"),
      final("u2", "two"),
      partial("u3", "thr")
    );
    expect(newestFirst(state.statements).map((s) => s.id)).toEqual([
      "u3",
      "u2",
      "u1",
    ]);
    expect(latestFinal(state.statements)?.id).toBe("u2");
  });

  it("keeps at most MAX_STATEMENTS, dropping the oldest", () => {
    const actions = Array.from({ length: MAX_STATEMENTS + 5 }, (_, i) =>
      final(`u${i}`, `s${i}`)
    );
    const state = run(starting, ready, ...actions);
    expect(state.statements).toHaveLength(MAX_STATEMENTS);
    expect(state.statements[0].id).toBe("u5");
  });

  it("pauses and resumes, from the user or the server", () => {
    let state = run(starting, ready, { type: "paused" });
    expect(state).toMatchObject({ phase: "paused", paused: true });
    state = translationReducer(state, { type: "resumed" });
    expect(state).toMatchObject({ phase: "live", paused: false });
    state = translationReducer(
      state,
      server({ type: "status", state: "paused" })
    );
    expect(state.phase).toBe("paused");
    state = translationReducer(
      state,
      server({ type: "status", state: "listening" })
    );
    expect(state.phase).toBe("live");
  });

  it("stays paused across a reconnect", () => {
    const state = run(
      starting,
      ready,
      { type: "paused" },
      { type: "reconnecting" },
      ready
    );
    expect(state).toMatchObject({ phase: "paused", status: "paused" });
  });

  it("ends on the server's ended, and ignores anything after", () => {
    const state = run(
      starting,
      ready,
      server({ type: "ended" }),
      final("u9", "x")
    );
    expect(state).toMatchObject({ phase: "ended", endedAt: 5000 });
    expect(state.statements).toEqual([]);
  });

  it("records a failure, and a later end does not hide it", () => {
    const state = run(
      starting,
      { type: "failed", failure: "unavailable", at: 2000 },
      { type: "ended", at: 3000 }
    );
    expect(state).toMatchObject({
      phase: "failed",
      failure: "unavailable",
      endedAt: 2000,
    });
  });

  it("starts afresh, and resets", () => {
    const state = run(starting, ready, final("u1", "one"), starting);
    expect(state.statements).toEqual([]);
    expect(translationReducer(state, { type: "reset" })).toBe(
      initialTranslationState
    );
  });
});

describe("indicator and status bar", () => {
  it.each([
    [[starting], "starting", "connecting"],
    [[starting, ready], "live", "ok"],
    [
      [starting, ready, { type: "paused" } as TranslationAction],
      "paused",
      "paused",
    ],
    [
      [starting, ready, { type: "reconnecting" } as TranslationAction],
      "reconnecting",
      "reconnecting",
    ],
    [
      [starting, ready, server({ type: "status", state: "no_audio" })],
      "no_audio",
      "no_audio",
    ],
    [
      [starting, ready, server({ type: "status", state: "translation_slow" })],
      "live",
      "translation_slow",
    ],
    [
      [starting, ready, server({ type: "status", state: "error" })],
      "live",
      "error",
    ],
    [
      [
        starting,
        { type: "failed", failure: "unavailable", at: 1 } as TranslationAction,
      ],
      "ended",
      "error",
    ],
    [
      [
        starting,
        {
          type: "failed",
          failure: "microphone_blocked",
          at: 1,
        } as TranslationAction,
      ],
      "ended",
      null,
    ],
    [
      [starting, ready, { type: "ended", at: 2 } as TranslationAction],
      "ended",
      null,
    ],
  ] as const)("%#: %s / %s", (actions, indicator, bar) => {
    const state = run(...(actions as unknown as TranslationAction[]));
    expect(indicatorFor(state)).toBe(indicator);
    expect(statusBarFor(state)).toBe(bar);
  });
});
