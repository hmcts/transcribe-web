import { describe, expect, it } from "vitest";
import type { AdminJurisdiction } from "@/lib/admin-jurisdictions-api";
import {
  CASE_REFERENCE_REQUIRED,
  EMPTY_SETTINGS,
  isUnshortenedLegacyName,
  listSettingsSupported,
  requiredWordingKeys,
  settingsSupported,
  settingsToSend,
  settingsValuesOf,
  validateSettings,
} from "@/lib/manage/jurisdiction-settings";
import {
  CUTOVER_NOTE,
  fateVariant,
  SETTINGS_CUTOVER_SHIPPED,
  WORDING_MAP,
} from "@/lib/manage/wording-map";

// manageother-22: the settings form's rules, without the pages.

const ROW: AdminJurisdiction = {
  code: "ET",
  name: "Employment Tribunal",
  stage: "draft",
  enabled: true,
  settings: {},
  resolved_settings: {},
  member_count: 0,
  version: "v1",
};

describe("settingsValuesOf", () => {
  it("is blank for a jurisdiction that sets nothing: no neutral default is filled in", () => {
    expect(settingsValuesOf(ROW)).toEqual(EMPTY_SETTINGS);
  });

  it("takes the new setting first, then what the API resolved from the old key, then the old key", () => {
    expect(
      settingsValuesOf({
        ...ROW,
        settings: {
          case_reference: { name: " Appeal number ", example: "PA/01234/2026" },
          dictation_stop_guidance: "Ask the clerk",
          wording: { "records.column_title": "Title" },
        },
        resolved_settings: { case_reference_name: "Other" },
      })
    ).toEqual({
      caseReferenceName: "Appeal number",
      caseReferenceExample: "PA/01234/2026",
      dictationStopGuidance: "Ask the clerk",
    });
    expect(
      settingsValuesOf({
        ...ROW,
        settings: { wording: { "records.column_title": "Title" } },
        resolved_settings: { case_reference_name: "Claim number" },
      }).caseReferenceName
    ).toBe("Claim number");
    expect(
      settingsValuesOf({
        ...ROW,
        settings: {
          wording: {
            "records.column_title": "Title",
            "alerts.speech_lost_guidance": "Use the Tascam",
          },
        },
      })
    ).toMatchObject({
      caseReferenceName: "Title",
      dictationStopGuidance: "Use the Tascam",
    });
  });

  it("reads the old keys, and no example, from an API that does not send resolved settings", () => {
    const { resolved_settings: _gone, ...before } = ROW;
    expect(settingsSupported(before)).toBe(false);
    expect(
      settingsValuesOf({
        ...before,
        settings: {
          wording: {
            "records.column_title": "Appeal number",
            "alerts.speech_lost_guidance": "Use the Tascam",
          },
          case_reference: { example: "ignored" },
        },
      })
    ).toEqual({
      caseReferenceName: "Appeal number",
      caseReferenceExample: "",
      dictationStopGuidance: "Use the Tascam",
    });
  });

  it("learns the API from every listed row, and keeps the older way for an empty list", () => {
    const { resolved_settings: _gone, ...before } = ROW;
    expect(listSettingsSupported([ROW, ROW])).toBe(true);
    expect(listSettingsSupported([ROW, before])).toBe(false);
    expect(listSettingsSupported([])).toBe(false);
  });
});

describe("validateSettings", () => {
  const ok = { ...EMPTY_SETTINGS, caseReferenceName: "Appeal number" };

  it("requires the case reference name only when asked, with the spec's words", () => {
    expect(validateSettings(EMPTY_SETTINGS, { requireName: true })).toEqual({
      caseReferenceName: "Enter what a case reference is called",
    });
    expect(CASE_REFERENCE_REQUIRED).toBe(
      "Enter what a case reference is called"
    );
    expect(
      validateSettings(
        { ...EMPTY_SETTINGS, caseReferenceName: "   " },
        { requireName: true }
      )
    ).toHaveProperty("caseReferenceName");
    expect(validateSettings(EMPTY_SETTINGS, { requireName: false })).toEqual(
      {}
    );
    expect(validateSettings(ok, { requireName: true })).toEqual({});
  });

  it("holds each setting to the API's length, so a long migrated value is told, not refused by the API", () => {
    const found = validateSettings(
      {
        caseReferenceName: "x".repeat(41),
        caseReferenceExample: "y".repeat(41),
        dictationStopGuidance: "z".repeat(501),
      },
      { requireName: false }
    );
    expect(Object.keys(found)).toEqual([
      "caseReferenceName",
      "caseReferenceExample",
      "dictationStopGuidance",
    ]);
    expect(found.caseReferenceName).toBe(
      "What a case reference is called must be 40 characters or fewer"
    );
    expect(
      validateSettings(
        {
          caseReferenceName: "x".repeat(40),
          caseReferenceExample: "y".repeat(40),
          dictationStopGuidance: "z".repeat(500),
        },
        { requireName: true }
      )
    ).toEqual({});
  });
});

describe("settingsToSend", () => {
  const known = {
    "records.column_title": "What a case reference is called",
    "alerts.speech_lost_guidance": "What to do if dictation stops",
    "help.subtitle": "Under the service name",
  };

  it("sends the old wording keys back unchanged beside the new settings, trimmed", () => {
    expect(
      settingsToSend(
        {
          caseReferenceName: " Appeal number ",
          caseReferenceExample: " PA/01234/2026 ",
          dictationStopGuidance: " Ask the clerk ",
        },
        {
          "records.column_title": "Title",
          "alerts.speech_lost_guidance": "Old guidance",
          "help.subtitle": "Subtitle ET",
        },
        true,
        known
      )
    ).toEqual({
      wording: {
        "records.column_title": "Title",
        "alerts.speech_lost_guidance": "Old guidance",
        "help.subtitle": "Subtitle ET",
      },
      case_reference: { name: "Appeal number", example: "PA/01234/2026" },
      dictation_stop_guidance: "Ask the clerk",
    });
  });

  it("drops blank lines and keys the API no longer lists, as the live editor did", () => {
    expect(
      settingsToSend(
        { ...EMPTY_SETTINGS, caseReferenceName: "Appeal number" },
        { "help.subtitle": "  ", "retired.key": "x", "records.open": "Open" },
        true,
        known
      ).wording
    ).toEqual({});
  });

  it("leaves out the old key of a setting that was cleared, so the clearing is not undone", () => {
    const sent = settingsToSend(
      EMPTY_SETTINGS,
      {
        "records.column_title": "Title",
        "alerts.speech_lost_guidance": "Old guidance",
        "help.subtitle": "Subtitle ET",
      },
      true,
      known
    );
    expect(sent.wording).toEqual({ "help.subtitle": "Subtitle ET" });
    expect(sent.case_reference).toEqual({ name: "", example: "" });
    expect(sent.dictation_stop_guidance).toBe("");
  });

  it("filters nothing without a key list (Add has none)", () => {
    expect(
      settingsToSend(EMPTY_SETTINGS, { "records.open": "Open" }, true).wording
    ).toEqual({ "records.open": "Open" });
  });

  it("for an API without the new settings, sends the values in the old keys and no new key", () => {
    const sent = settingsToSend(
      {
        caseReferenceName: "Appeal number",
        caseReferenceExample: "PA/01234/2026",
        dictationStopGuidance: "",
      },
      {
        "records.column_title": "Title",
        "alerts.speech_lost_guidance": "Old guidance",
        "help.subtitle": "Subtitle ET",
      },
      false,
      known
    );
    expect(sent).toEqual({
      wording: {
        "records.column_title": "Appeal number",
        "help.subtitle": "Subtitle ET",
      },
    });
    expect(sent).not.toHaveProperty("case_reference");
  });

  it("never sends party names or Welsh", () => {
    const sent = JSON.stringify(
      settingsToSend({ ...EMPTY_SETTINGS }, {}, true, known)
    );
    expect(sent).not.toMatch(/party|welsh|show_party_names/i);
  });
});

describe("the wording map", () => {
  const SIXTEEN = [
    "home.intro",
    "help.subtitle",
    "nav.recordings",
    "records.column_title",
    "records.column_type",
    "records.search_placeholder",
    "records.search_hint",
    "records.filter_label",
    "records.filter_placeholder",
    "records.filter_all",
    "records.no_match",
    "records.open",
    "records.rename_hint",
    "records.no_transcript",
    "autosave.record_name",
    "alerts.speech_lost_guidance",
  ];

  it("has an entry for each of the 16 keys and no other", () => {
    expect(Object.keys(WORDING_MAP).sort()).toEqual([...SIXTEEN].sort());
  });

  it("copies the prototype's words for the keys that went to a setting or were generated", () => {
    expect(WORDING_MAP["records.column_title"]).toEqual([
      "Case reference",
      "The list’s column is the case reference setting",
    ]);
    expect(WORDING_MAP["alerts.speech_lost_guidance"]).toEqual([
      "What to do if dictation stops",
      "Now a named setting",
    ]);
    expect(WORDING_MAP["records.search_placeholder"][0]).toBe("Generated");
    expect(WORDING_MAP["nav.recordings"][0]).toBe("Removed");
  });

  it("uses only the five words the spec names", () => {
    expect(
      [...new Set(Object.values(WORDING_MAP).map(([fate]) => fate))].sort()
    ).toEqual(
      [
        "Case reference",
        "Fixed text",
        "Generated",
        "Removed",
        "What to do if dictation stops",
      ].sort()
    );
  });

  it("styles Removed plain, Fixed text an outline and the rest blue; the cutover note is on until 23 ships", () => {
    expect(fateVariant("Removed")).toBe("neutral");
    expect(fateVariant("Fixed text")).toBe("outline");
    expect(fateVariant("Generated")).toBe("blue");
    expect(SETTINGS_CUTOVER_SHIPPED).toBe(false);
    expect(CUTOVER_NOTE).toBe(
      "These changes take effect as each screen moves to the new settings."
    );
  });
});

describe("a migrated name too long for the new setting (BD-22-6)", () => {
  const long = "x".repeat(45);
  const values = { ...EMPTY_SETTINGS, caseReferenceName: long };

  it("is a notice, not an error, while untouched; an error once it is a different long value", () => {
    expect(isUnshortenedLegacyName(values, long)).toBe(true);
    expect(
      validateSettings(values, { requireName: true, baseName: long })
    ).toEqual({});
    const changed = { ...EMPTY_SETTINGS, caseReferenceName: `${long}y` };
    expect(isUnshortenedLegacyName(changed, long)).toBe(false);
    expect(
      validateSettings(changed, { requireName: true, baseName: long })
        .caseReferenceName
    ).toMatch(/40 characters or fewer/);
    // Without a base (Add) it is always an error.
    expect(
      validateSettings(values, { requireName: true }).caseReferenceName
    ).toMatch(/40 characters or fewer/);
  });

  it("is sent as a blank new name with the old key unchanged", () => {
    const sent = settingsToSend(
      values,
      { "records.column_title": long },
      true,
      undefined,
      long
    );
    expect(sent.case_reference?.name).toBe("");
    expect(sent.wording).toEqual({ "records.column_title": long });
  });
});

describe("requiredWordingKeys", () => {
  const known = {
    "home.intro": "a",
    "help.subtitle": "b",
    "records.column_type": "c",
    "autosave.record_name": "d",
    "nav.recordings": "e",
    "records.open": "f",
  };
  it("is the four still-required keys, plus the recordings name only when recordings are on", () => {
    expect(requiredWordingKeys(known, false)).toEqual([
      "home.intro",
      "help.subtitle",
      "records.column_type",
      "autosave.record_name",
    ]);
    expect(requiredWordingKeys(known, true)).toContain("nav.recordings");
  });
  it("offers only keys the API lists", () => {
    expect(requiredWordingKeys({ "home.intro": "a" }, true)).toEqual([
      "home.intro",
    ]);
    expect(requiredWordingKeys({}, true)).toEqual([]);
  });
});
