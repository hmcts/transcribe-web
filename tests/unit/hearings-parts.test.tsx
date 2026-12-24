import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  HearingParts,
  hearingPartViews,
} from "@/components/hearings/hearing-parts";
import type { HearingListItem } from "@/lib/hearings/types";

type Input = Pick<HearingListItem, "recording" | "notes" | "decision">;

const base: Input = {
  recording: { state: "none" },
  notes: { words: null, present: false },
  decision: { state: "none", hasDocument: false },
};

const make = (over: Partial<Input>): Input => ({ ...base, ...over });

const names = (input: Input) => hearingPartViews(input).map((p) => p.name);
const states = (input: Input) => hearingPartViews(input).map((p) => p.state);

describe("recording icon", () => {
  it.each([
    [{ state: "none" }, "off", "No recording"],
    [
      { state: "processing", progress: 42 },
      "busy",
      "Recording: transcribing 42%",
    ],
    [{ state: "processing" }, "busy", "Recording: transcribing"],
    [{ state: "ready", reviewCount: 0 }, "ok", "Recording: transcript ready"],
    [
      { state: "ready", reviewCount: null },
      "ok",
      "Recording: transcript ready",
    ],
    [
      { state: "ready", reviewCount: 6 },
      "warn",
      "Recording: 6 passages to check",
    ],
    [
      { state: "ready", reviewCount: 1 },
      "warn",
      "Recording: 1 passage to check",
    ],
    [{ state: "failed" }, "bad", "Recording: failed"],
    [
      { state: "failed", days: 3, daysComplete: 2, daysFailed: 1 },
      "warn",
      "Recording: 2 of 3 days complete, 1 failed",
    ],
    [
      { state: "processing", days: 3, daysComplete: 1, daysFailed: 1 },
      "warn",
      "Recording: 1 of 3 days complete, 1 failed",
    ],
    [
      { state: "failed", days: 2, daysComplete: 0, daysFailed: 2 },
      "bad",
      "Recording: failed",
    ],
  ] as const)("%j is %s, named %s", (recording, state, name) => {
    const input = make({ recording: recording as Input["recording"] });
    expect(states(input)[0]).toBe(state);
    expect(names(input)[0]).toBe(name);
  });
});

describe("recording icon, passage count not known yet", () => {
  it("says it is checking passages, in text, and is not 'transcript ready'", () => {
    const input = make({
      recording: { state: "ready", reviewCount: null, passagesPending: true },
    });
    expect(names(input)[0]).toBe("Recording: checking passages");
    expect(states(input)[0]).toBe("busy");
  });

  it("is plainly ready for a Phase 1 row, which never knows a count", () => {
    const input = make({ recording: { state: "ready", reviewCount: null } });
    expect(names(input)[0]).toBe("Recording: transcript ready");
  });
});

describe("notes icon", () => {
  it.each([
    [{ words: null, present: true }, "ok", "Notes: dictated"],
    [{ words: 240, present: true }, "ok", "Notes: 240 words"],
    [{ words: 1, present: true }, "ok", "Notes: 1 word"],
    [{ words: 0, present: false }, "off", "No notes yet"],
    [{ words: null, present: false }, "off", "No notes yet"],
  ] as const)("%j is %s, named %s", (notes, state, name) => {
    const input = make({ notes });
    expect(states(input)[1]).toBe(state);
    expect(names(input)[1]).toBe(name);
  });
});

describe("decision icon", () => {
  it.each([
    [{ state: "none", hasDocument: false }, "off", "No decision yet"],
    [{ state: "none", hasDocument: true }, "ok", "Decision document ready"],
    [{ state: "ready", hasDocument: true }, "ok", "Decision ready"],
    [{ state: "issued", hasDocument: true }, "ok", "Decision issued"],
    [{ state: "issued", hasDocument: false }, "ok", "Decision issued"],
    [
      { state: "draft", missing: 3, hasDocument: false },
      "busy",
      "Decision draft, 3 to finish",
    ],
    [
      { state: "draft", missing: 0, hasDocument: false },
      "busy",
      "Decision draft, nothing left to finish",
    ],
    [
      { state: "draft", missing: null, hasDocument: false },
      "busy",
      "Decision draft",
    ],
  ] as const)("%j is %s, named %s", (decision, state, name) => {
    const input = make({ decision });
    expect(states(input)[2]).toBe(state);
    expect(names(input)[2]).toBe(name);
  });
});

describe("HearingParts", () => {
  it("is a labelled group of three images in the order recording, notes, decision", () => {
    render(<HearingParts item={base} />);
    const group = screen.getByRole("group", {
      name: "Recording, notes, decision",
    });
    const images = within(group).getAllByRole("img");
    expect(images.map((i) => i.getAttribute("aria-label"))).toEqual([
      "No recording",
      "No notes yet",
      "No decision yet",
    ]);
    // The title equals the name, for sighted pointer users.
    for (const image of images) {
      expect(image.getAttribute("title")).toBe(
        image.getAttribute("aria-label")
      );
    }
  });

  it("shows a dictation row: no recording, dictated notes, a document", () => {
    render(
      <HearingParts
        item={make({
          notes: { words: null, present: true },
          decision: { state: "none", hasDocument: true },
        })}
      />
    );
    expect(screen.getByRole("img", { name: "No recording" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Notes: dictated" })).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Decision document ready" })
    ).toBeTruthy();
  });

  it("gives every state that is not off a corner glyph, and off none", () => {
    const glyphFor: Record<string, string> = {
      ok: "ok",
      busy: "busy",
      warn: "warn",
      bad: "bad",
    };
    const cases: Input[] = [
      base,
      make({ recording: { state: "processing", progress: 10 } }),
      make({ recording: { state: "ready", reviewCount: 2 } }),
      make({ recording: { state: "failed" } }),
      make({
        recording: { state: "ready", reviewCount: 0 },
        notes: { words: 50, present: true },
        decision: { state: "draft", missing: 2, hasDocument: false },
      }),
    ];
    for (const item of cases) {
      const { container, unmount } = render(<HearingParts item={item} />);
      for (const part of container.querySelectorAll<HTMLElement>(".hn-part")) {
        const state = part.dataset.state as string;
        const glyph = part.querySelector(".hn-part-glyph");
        if (state === "off") {
          expect(glyph).toBeNull();
        } else {
          expect(glyph?.getAttribute("data-glyph")).toBe(glyphFor[state]);
          expect(glyph?.getAttribute("aria-hidden")).toBe("true");
          expect(glyph?.querySelector("svg")).toBeTruthy();
        }
      }
      unmount();
    }
  });

  it("does not animate", () => {
    const { container } = render(
      <HearingParts item={make({ recording: { state: "processing" } })} />
    );
    expect(container.innerHTML).not.toMatch(/animate-|pulse/);
  });
});
