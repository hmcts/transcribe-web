import { describe, expect, it } from "vitest";
import { goesTo } from "@/lib/ask/navigation";

// DIAAT-535: a question that asks to be taken somewhere in the hearing.

describe("a question that asks to go somewhere in the hearing", () => {
  it.each([
    ["Play the break", "play"],
    ["  LISTEN   TO the appellant", "play"],
    ["play", "play"],
    ["Play, from the break", "play"],
    ["Go to the break", "show"],
    ["Take me to Day 2", "show"],
    ["Jump to the end", "show"],
    ["Skip to the evidence", "show"],
    ["Show me the break", "show"],
    ["Playback is slow", null],
    ["Going to the break", null],
    ["Show the break", null],
    ["Can you play the break?", null],
    ["When was the break?", null],
  ])("%s: %s", (question, goes) => {
    expect(goesTo(question)).toBe(goes);
  });
});
