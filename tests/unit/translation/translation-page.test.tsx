import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALBANIAN, ARABIC, fakeDeps, SORANI } from "./fakes";

const flags = vi.hoisted(() => ({
  enabled: true,
  read: true,
  reload: vi.fn(async () => undefined),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useLiveTranslation: () => flags.enabled,
  useFlagsRead: () => flags.read,
  useRuntimeFlags: () => ({ reload: flags.reload }),
}));

const languages = vi.hoisted(() => ({
  result: { ok: true, languages: [] as unknown[] } as
    | { ok: true; languages: unknown[] }
    | { ok: false; switchedOff: boolean },
}));
vi.mock("@/lib/translation/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/translation/api")>()),
  fetchTranslationLanguages: vi.fn(async () => languages.result),
}));

import { TranslationPage } from "@/components/translation/translation-page";
import { fetchTranslationLanguages } from "@/lib/translation/api";

beforeEach(() => {
  flags.enabled = true;
  flags.read = true;
  flags.reload.mockClear();
  languages.result = { ok: true, languages: [ALBANIAN, ARABIC, SORANI] };
});
afterEach(() => vi.useRealTimers());

async function startLive(language = "sq") {
  const fake = fakeDeps();
  const user = userEvent.setup();
  const view = render(<TranslationPage deps={fake.deps} />);
  await user.selectOptions(await screen.findByLabelText("Language"), language);
  await user.click(screen.getByRole("button", { name: "Start live captions" }));
  await waitFor(() => expect(fake.sockets).toHaveLength(1));
  act(() => {
    fake.last().open();
    fake.last().receive({ type: "ready", language, speechInput: true });
  });
  return { fake, user, view };
}

describe("TranslationPage gating", () => {
  it("says live translation is switched off when the flag is off", () => {
    flags.enabled = false;
    render(<TranslationPage deps={fakeDeps().deps} />);
    expect(
      screen.getByTestId("translation-switched-off")?.textContent
    ).toContain("Live translation is switched off.");
    expect(screen.queryByLabelText("Language")).toBeNull();
  });

  it("waits for the flags before deciding", () => {
    flags.enabled = false;
    flags.read = false;
    render(<TranslationPage deps={fakeDeps().deps} />);
    expect(screen.getByRole("status")?.textContent).toContain("Loading");
  });

  it("shows switched off, and reads the flags again, when the API refuses the languages", async () => {
    languages.result = { ok: false, switchedOff: true };
    render(<TranslationPage deps={fakeDeps().deps} />);
    expect(await screen.findByTestId("translation-switched-off")).toBeTruthy();
    expect(flags.reload).toHaveBeenCalled();
  });

  it("ignores a languages refusal that arrives after the setup screen has gone", async () => {
    let answer: (value: { ok: false; switchedOff: boolean }) => void = () =>
      undefined;
    vi.mocked(fetchTranslationLanguages).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve))
    );
    const deps = fakeDeps().deps;
    const view = render(<TranslationPage deps={deps} />);
    flags.enabled = false;
    view.rerender(<TranslationPage deps={deps} />);
    flags.enabled = true;
    view.rerender(<TranslationPage deps={deps} />);
    await act(async () => answer({ ok: false, switchedOff: true }));
    expect(screen.queryByTestId("translation-switched-off")).toBeNull();
    expect(flags.reload).not.toHaveBeenCalled();
  });

  it("shows the unavailable banner with a retry when the languages cannot be read", async () => {
    languages.result = { ok: false, switchedOff: false };
    render(<TranslationPage deps={fakeDeps().deps} />);
    expect((await screen.findByRole("alert"))?.textContent).toContain(
      "Translation is unavailable. Continue using the approved interpretation arrangements."
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("TranslationPage setup", () => {
  it("lists the languages and asks for one before starting", async () => {
    const fake = fakeDeps();
    const user = userEvent.setup();
    render(<TranslationPage deps={fake.deps} />);
    const select = await screen.findByLabelText("Language");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent)
    ).toEqual([
      "Choose a language",
      "Albanian (Shqip)",
      "Arabic (العربية)",
      "Kurdish Sorani (کوردیی ناوەندی)",
    ]);
    await user.click(
      screen.getByRole("button", { name: "Start live captions" })
    );
    expect(
      screen.getByText("Choose the language the interpreter is working in")
    ).toBeTruthy();
    expect(select?.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(select);
    expect(fake.deps.startAudio).not.toHaveBeenCalled();
  });

  it("explains that Sorani speech cannot be captured", async () => {
    const user = userEvent.setup();
    render(<TranslationPage deps={fakeDeps().deps} />);
    await user.selectOptions(await screen.findByLabelText("Language"), "ku");
    expect(
      screen.getByText(/Kurdish Sorani speech can't be captured yet\./)
        ?.textContent
    ).toContain(
      "English is translated into Sorani; rely on the interpreter for what the speaker says."
    );
  });

  it("carries the disclaimers", async () => {
    render(<TranslationPage deps={fakeDeps().deps} />);
    await screen.findByLabelText("Language");
    expect(
      screen.getByText(
        "Translations are drafts that no qualified translator has reviewed. Nothing is saved. Not approved for court use."
      )
    ).toBeTruthy();
    expect(
      screen.getByText(/marks machine translation, which can be wrong/)
    ).toBeTruthy();
  });

  it("says why the microphone could not start, on the setup screen", async () => {
    const fake = fakeDeps({
      startAudio: vi.fn(async () => {
        throw Object.assign(new Error("x"), { kind: "microphone_blocked" });
      }),
    });
    const user = userEvent.setup();
    render(<TranslationPage deps={fake.deps} />);
    await user.selectOptions(await screen.findByLabelText("Language"), "sq");
    await user.click(
      screen.getByRole("button", { name: "Start live captions" })
    );
    expect(await screen.findByText(/cannot use the microphone/)).toBeTruthy();
  });
});

describe("TranslationPage live", () => {
  it("shows the live header, the status and both halves in step", async () => {
    const { fake } = await startLive();
    expect(
      screen.getByRole("heading", { level: 1, name: "Live translation" })
    ).toBeTruthy();
    expect(screen.getByText("Albanian · interpreter present")).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByRole("status", { name: "" })).toBeDefined();
    expect(screen.getByText("Listening · audio clear")).toBeTruthy();

    act(() =>
      fake.last().receive({
        type: "final",
        id: "u1",
        detectedLanguage: "en",
        source: "Please sit down.",
        translation: "Ju lutem uluni.",
      })
    );
    const top = screen.getByRole("region", { name: "English captions" });
    const bottom = screen.getByRole("region", {
      name: "Shqip · Albanian captions",
    });
    expect(top?.textContent).toContain("Please sit down.");
    expect(within(top).getByRole("button", { name: "Spoken" })).toBeTruthy();
    expect(bottom?.textContent).toContain("Ju lutem uluni.");
    expect(within(bottom).getByRole("button", { name: "AI" })).toBeTruthy();
    expect(top.closest("section")?.getAttribute("lang")).toBe("en-GB");
    expect(bottom.closest("section")?.getAttribute("lang")).toBe("sq");
  });

  it("puts the newest statement first, at the large size, with a caret while it is partial", async () => {
    const { fake } = await startLive();
    act(() => {
      fake.last().receive({
        type: "final",
        id: "u1",
        detectedLanguage: "en",
        source: "One.",
        translation: "Një.",
      });
      fake.last().receive({
        type: "final",
        id: "u2",
        detectedLanguage: "sq",
        source: "Dy.",
        translation: "Two.",
      });
      fake.last().receive({
        type: "partial",
        id: "u3",
        detectedLanguage: "en",
        source: "Thr",
        translation: "",
      });
    });
    const top = screen.getByRole("region", { name: "English captions" });
    const items = within(top).getAllByRole("listitem");
    expect(items.map((li) => li.dataset.statementId)).toEqual([
      "s1:u3",
      "s1:u2",
      "s1:u1",
    ]);
    expect(items[0].className).toContain("text-[30px]");
    expect(items[1].className).toContain("text-[18px]");
    expect(items[2].className).toContain("text-[15.5px]");
    expect(items[0].querySelector("[data-caret]")).not.toBeNull();
    expect(items[1].querySelector("[data-caret]")).toBeNull();
    expect(
      items[1].querySelector("[data-chip]")?.getAttribute("data-chip")
    ).toBe("ai");
  });

  it("announces finals only, in the live region", async () => {
    const { fake } = await startLive();
    const region = document.querySelector('[aria-live="polite"]');
    act(() =>
      fake.last().receive({
        type: "partial",
        id: "u1",
        detectedLanguage: "en",
        source: "Hel",
        translation: "",
      })
    );
    expect(region?.textContent).toBe("");
    act(() =>
      fake.last().receive({
        type: "final",
        id: "u1",
        detectedLanguage: "en",
        source: "Hello.",
        translation: "Përshëndetje.",
      })
    );
    expect(region?.textContent).toContain("Hello.Përshëndetje.");
  });

  it("swaps the halves with the segmented control", async () => {
    const { user } = await startLive();
    const group = screen.getByRole("group", {
      name: "Which language comes first",
    });
    expect(
      within(group)
        .getByRole("button", { name: "English first" })
        ?.getAttribute("aria-pressed")
    ).toBe("true");
    await user.click(
      within(group).getByRole("button", { name: "Albanian first" })
    );
    const halves = document.querySelectorAll("[data-half]");
    expect(halves[0]?.getAttribute("lang")).toBe("sq");
    expect(halves[1]?.getAttribute("lang")).toBe("en-GB");
  });

  it("lays Arabic out right to left, with Latin runs isolated", async () => {
    const { fake } = await startLive("ar");
    act(() =>
      fake.last().receive({
        type: "final",
        id: "u1",
        detectedLanguage: "ar",
        source: "أعيش في Leeds.",
        translation: "I live in Leeds.",
      })
    );
    const arabic = document.querySelector('[data-half][lang="ar"]');
    expect(arabic?.getAttribute("dir")).toBe("rtl");
    expect(arabic?.getAttribute("style")).toContain("Noto Naskh Arabic");
    expect(arabic?.querySelector("bdi:not(h2 bdi)")?.textContent).toBe("Leeds");
  });

  it("pauses and resumes", async () => {
    const { fake, user } = await startLive();
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(fake.last().controls()).toEqual(["pause"]);
    expect(screen.getByText("Paused")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Resume" }));
    expect(fake.last().controls()).toEqual(["pause", "resume"]);
  });

  it.each([
    ["no_audio", "No audio is reaching the captions. Check the microphone."],
    ["translation_slow", "Translation is taking longer than expected."],
  ])("shows the amber %s status", async (state, text) => {
    const { fake } = await startLive();
    act(() => fake.last().receive({ type: "status", state }));
    expect(screen.getByRole("status", { name: "" }).textContent).toContain(
      text
    );
  });

  it("shows the red banner when the service reports an error", async () => {
    const { fake } = await startLive();
    act(() => fake.last().receive({ type: "status", state: "error" }));
    expect(screen.getByRole("alert")?.textContent).toContain(
      "Translation is unavailable. Continue using the approved interpretation arrangements."
    );
  });

  it("shows reconnecting after an unexpected close", async () => {
    const { fake } = await startLive();
    act(() => fake.last().drop(1006));
    expect(screen.getByText("Reconnecting")).toBeTruthy();
    expect(
      screen.getByText("Connection interrupted. Waiting to reconnect.")
    ).toBeTruthy();
  });

  it("asks before ending, then offers to start again", async () => {
    const { fake, user } = await startLive();
    act(() =>
      fake.last().receive({
        type: "partial",
        id: "u1",
        detectedLanguage: "en",
        source: "Unfin",
        translation: "",
      })
    );
    expect(document.querySelector("[data-caret]")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "End" }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(fake.last().controls()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "End" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "End captions",
      })
    );
    expect(fake.last().controls()).toEqual(["end"]);
    expect(fake.stopAudio).toHaveBeenCalled();
    expect(screen.getByText("Ended")).toBeTruthy();
    expect(document.querySelector("[data-caret]")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Start again" }));
    expect(await screen.findByLabelText("Language")).toBeTruthy();
  });

  it("ends the session and releases the microphone when the flag is switched off mid-session", async () => {
    const { fake, view } = await startLive();
    const socket = fake.last();
    flags.enabled = false;
    view.rerender(<TranslationPage deps={fake.deps} />);
    expect(screen.getByTestId("translation-switched-off")).toBeTruthy();
    expect(fake.stopAudio).toHaveBeenCalled();
    expect(socket.closedWith).toBe(1000);
  });

  it("shows switched off when the service closes with 4403", async () => {
    const { fake } = await startLive();
    act(() => fake.last().drop(4403));
    expect(screen.getByTestId("translation-switched-off")).toBeTruthy();
    expect(flags.reload).toHaveBeenCalled();
  });

  it("offers setup again once the flag is switched back on after a 4403", async () => {
    const { fake, view } = await startLive();
    act(() => fake.last().drop(4403));
    flags.enabled = false;
    view.rerender(<TranslationPage deps={fake.deps} />);
    expect(screen.getByTestId("translation-switched-off")).toBeTruthy();
    flags.enabled = true;
    view.rerender(<TranslationPage deps={fake.deps} />);
    expect(screen.queryByTestId("translation-switched-off")).toBeNull();
    expect(await screen.findByRole("button", { name: /start/i })).toBeTruthy();
  });

  it("releases the microphone and socket when the page is left", async () => {
    const { fake, view } = await startLive();
    const socket = fake.last();
    view.unmount();
    expect(fake.stopAudio).toHaveBeenCalled();
    expect(socket.closedWith).toBe(1000);
  });
});
