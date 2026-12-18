import { describe, expect, it } from "vitest";
import { followUpOf } from "@/lib/ask/follow-ups";

// DIAAT-535, 4.5.2: the follow-ups answered from what the panel already has.

describe("a follow-up", () => {
  it.each([
    ["play that", "play"],
    ["Play that.", "play"],
    ["  PLAY   it  again!", "play"],
    ["Could you play that again, please?", "play"],
    ["Can you please play it", "play"],
    ["Please can you play that again?", "play"],
    ["play that...", "play"],
    [`play that${String.fromCodePoint(0x2026)}`, "play"],
    ["again", "again"],
    ["Again?", "again"],
    ["Again, please.", "again"],
    ["please, again", "again"],
    ["show me it", "show"],
    ["Show me that", "show"],
    ["Would you show me that again?", "show"],
    ["Play his answer", "reply"],
    ["play her answer.", "reply"],
    ["play their answer", "reply"],
    ["Please play her answer again", "reply"],
    ["Please could you play his answer?", "reply"],
  ])("is %j", (question, kind) => {
    expect(followUpOf(question)).toBe(kind);
  });

  it.each([
    "play that clip from Tuesday",
    "show me it all",
    "show me where the appellant said that",
    "again, what did he say?",
    "play his answer about the lorry",
    "what was said again",
    "please",
    "can you",
    "",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
  ])("isn't %j, which is asked as a question", (question) => {
    expect(followUpOf(question)).toBeNull();
  });
});
