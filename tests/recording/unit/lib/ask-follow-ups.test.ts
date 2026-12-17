import { describe, expect, it } from "vitest";
import { followUpOf } from "@/lib/ask/follow-ups";

// DIAAT-535, 4.5.2: the follow-ups answered from what the panel already has.

describe("a follow-up", () => {
  it.each([
    ["play that", "play"],
    ["Play that.", "play"],
    ["  PLAY   it  again!", "play"],
    ["again", "play"],
    ["Again?", "play"],
    ["show me it", "show"],
    ["Show me that", "show"],
    ["Play his answer", "reply"],
    ["play her answer.", "reply"],
    ["play their answer", "reply"],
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
    "",
  ])("isn't %j, which is asked as a question", (question) => {
    expect(followUpOf(question)).toBeNull();
  });
});
