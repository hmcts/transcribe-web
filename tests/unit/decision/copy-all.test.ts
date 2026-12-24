import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ copy: vi.fn() }));
vi.mock("@/lib/dictation-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dictation-copy")>()),
  copyToClipboard: h.copy,
}));

import type { SectionedTranscript } from "@/components/audio/dictation/types";
import { allText, copyAllText } from "@/lib/decision/copy-all";
import { dictationHtml, dictationText } from "@/lib/dictation-copy";

// DIAAT-539 AC 1.4.1: Copy all text copies what the dock's Copy text copies.

const entry = (text: string) => ({ speaker: "J", text, timestamp: "0" });
const TRANSCRIPT: SectionedTranscript = {
  "box:Evidence": [entry("Saw it.")],
  "box:Reasons": [entry("Accepted it.")],
};
const NOTES = "<p>Typed <b>notes</b></p>";

beforeEach(() => {
  h.copy.mockReset();
});

describe("copyAllText", () => {
  it("copies exactly what the dock's Copy text does, as text and as formatted text", async () => {
    h.copy.mockResolvedValue(undefined);
    const result = await copyAllText({
      transcript: TRANSCRIPT,
      notesHtml: NOTES,
    });
    expect(result).toBe("copied");
    expect(h.copy).toHaveBeenCalledWith(
      dictationText(TRANSCRIPT, NOTES),
      dictationHtml(TRANSCRIPT, NOTES)
    );
    expect(h.copy.mock.calls[0][0]).toBe(
      "Saw it.\nAccepted it.\n\nTyped notes"
    );
  });

  it("writes nothing for nothing", async () => {
    const result = await copyAllText({ transcript: {}, notesHtml: "<p></p>" });
    expect(result).toBe("empty");
    expect(h.copy).not.toHaveBeenCalled();
  });

  it("rejects when the browser refuses, so the caller can show the text instead", async () => {
    h.copy.mockImplementation(async () => {
      throw new Error("denied");
    });
    await expect(
      copyAllText({ transcript: TRANSCRIPT, notesHtml: NOTES })
    ).rejects.toThrow("denied");
  });
});

describe("allText", () => {
  it("is the plain text that is copied", () => {
    expect(allText({ transcript: TRANSCRIPT, notesHtml: "" })).toBe(
      "Saw it.\nAccepted it."
    );
  });
});
