// Every flag the API lists must have a readable name (DIAAT-547 gate, phase-2-manage).
//
// flagLabel falls back to the raw key, so a flag with no entry shows as its key on the Overview tile
// and the Feature flags page without anything failing. tests/fixtures/api-feature-flags.json is a
// pinned copy of the names of the flags the API lists (domain/feature_flags.py FLAG_DEFAULTS: the
// older flags and `redesign`; the commit is in api-feature-flags.source). When the API adds a flag,
// update the fixture and add the name to lib/manage/flag-names.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REDESIGN_PAGES, SIGN_OFF_FLAGS } from "@/lib/flags/redesign-flags";
import {
  dependencyNote,
  FLAG_NAMES,
  flagChangeMessage,
  flagConfirmText,
  flagLabel,
  REDESIGN_CONFIRM_OFF,
  REDESIGN_CONFIRM_ON,
  REDESIGN_DESCRIPTION,
} from "@/lib/manage/flag-names";

const apiFlags: string[] = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/api-feature-flags.json"),
    "utf8"
  )
);

describe("FLAG_NAMES covers the flags the API lists", () => {
  it("has a pinned list that is not empty or duplicated", () => {
    expect(apiFlags.length).toBeGreaterThan(0);
    expect(new Set(apiFlags).size).toBe(apiFlags.length);
  });

  it("is the six older flags and the redesign switch, none of the 16 that follow it", () => {
    expect(apiFlags).toEqual([
      "dictation_enabled",
      "async_upload_preparation",
      "long_recordings_enabled",
      "multi_day_hearings",
      "transcript_announcements",
      "feedback_reports",
      "redesign",
    ]);
    for (const name of [...REDESIGN_PAGES, ...SIGN_OFF_FLAGS])
      expect(apiFlags).not.toContain(name);
  });

  it("has an entry for every flag in the API list", () => {
    const missing = apiFlags.filter((key) => !Object.hasOwn(FLAG_NAMES, key));
    expect(missing).toEqual([]);
  });

  it("has no entry for a flag the API no longer lists (so none for the 16)", () => {
    const stale = Object.keys(FLAG_NAMES).filter(
      (key) => !apiFlags.includes(key)
    );
    expect(stale).toEqual([]);
  });

  it.each(apiFlags)("gives %s a readable name, not its key", (key) => {
    const label = flagLabel(key);
    expect(label.trim()).not.toBe("");
    expect(label).not.toBe(key);
    expect(label).not.toContain("_");
  });
});

describe("the redesign switch's words", () => {
  it("has the readable name and plain words, with no internals", () => {
    expect(flagLabel("redesign")).toBe("The redesign (all screens)");
    expect(REDESIGN_DESCRIPTION).toMatch(/redesigned screens/);
    expect(REDESIGN_DESCRIPTION).toMatch(/Nothing saved is deleted/);
    for (const name of [...REDESIGN_PAGES, ...SIGN_OFF_FLAGS])
      expect(REDESIGN_DESCRIPTION).not.toContain(name);
  });

  it("asks before turning it on or off, and says what it does to every user", () => {
    expect(flagConfirmText("redesign", true)).toBe(REDESIGN_CONFIRM_ON);
    expect(flagConfirmText("redesign", false)).toBe(REDESIGN_CONFIRM_OFF);
    for (const text of [REDESIGN_CONFIRM_ON, REDESIGN_CONFIRM_OFF])
      expect(text).toMatch(/every user in every jurisdiction/);
    expect(REDESIGN_CONFIRM_OFF).toMatch(/Nothing saved is deleted/);
    // any other flag keeps the usual words, both ways
    expect(flagConfirmText("dictation_enabled", true)).toBe(
      "This changes BenchNotes for every user in every jurisdiction."
    );
    expect(flagConfirmText("dictation_enabled", false)).toBe(
      "This changes BenchNotes for every user in every jurisdiction."
    );
  });

  it("says in the status line what is true now", () => {
    expect(
      flagChangeMessage("redesign", "The redesign (all screens)", true)
    ).toBe("The redesign is now on. Everyone gets the redesigned screens.");
    expect(
      flagChangeMessage("redesign", "The redesign (all screens)", false)
    ).toBe(
      "The redesign is now off. Everyone gets the app as it was before; nothing saved was deleted."
    );
    expect(flagChangeMessage("dictation_enabled", "Dictation", true)).toBe(
      "Dictation is now on"
    );
    expect(flagChangeMessage("dictation_enabled", "Dictation", false)).toBe(
      "Dictation is now off"
    );
  });
});

describe("dependencyNote", () => {
  const list = (asyncOn: boolean, longOn: boolean) => [
    { name: "async_upload_preparation", value: asyncOn },
    {
      name: "long_recordings_enabled",
      value: longOn,
      requires: ["async_upload_preparation"],
      in_effect: asyncOn && longOn,
    },
  ];

  it("names the flag it waits for by its readable name", () => {
    const flags = list(false, true);
    expect(dependencyNote(flags[1], flags)).toBe(
      "Has no effect until “Background upload preparation” is on."
    );
  });

  it("says nothing when it takes effect or when it is off", () => {
    expect(dependencyNote(list(true, true)[1], list(true, true))).toBeNull();
    expect(
      dependencyNote(list(false, false)[1], list(false, false))
    ).toBeNull();
  });

  it("gives a general note when the API says not in effect but not what it requires", () => {
    const flag = { name: "x", value: true, in_effect: false };
    expect(dependencyNote(flag, [flag])).toBe(
      "Has no effect: a flag it depends on is off."
    );
  });
});
