import { describe, expect, it } from "vitest";
import { jurisdictionContextValue, NEUTRAL } from "@/lib/jurisdiction-context";
import {
  caseReferenceExample,
  caseReferenceName,
  DEFAULT_CASE_REFERENCE_NAME,
  dictationStopGuidance,
  jurisdictionSettings,
} from "@/lib/jurisdiction-settings";
import { WORDING_DEFAULTS, wordingFor } from "@/lib/jurisdiction-wording";
import { ET, IAC } from "../jurisdiction-helpers";

// manageother-21 (DIAAT-564, D36): one read side for the four settings. The API's resolved
// value, else the old wording key (a page newer than its API), else a neutral default.

const NEUTRAL_GUIDANCE = WORDING_DEFAULTS["alerts.speech_lost_guidance"];

const only = (current: Parameters<typeof jurisdictionContextValue>[0]) =>
  jurisdictionContextValue(current, []);

describe("neutral defaults", () => {
  it("the case reference is called 'Case reference'", () => {
    expect(DEFAULT_CASE_REFERENCE_NAME).toBe("Case reference");
  });

  it("outside a jurisdiction: the defaults, no example", () => {
    expect(caseReferenceName(NEUTRAL)).toBe("Case reference");
    expect(caseReferenceExample(NEUTRAL)).toBe("");
    expect(dictationStopGuidance(NEUTRAL)).toBe(NEUTRAL_GUIDANCE);
    expect(NEUTRAL.settings).toEqual({
      caseReferenceName: "Case reference",
      caseReferenceExample: "",
      dictationStopGuidance: NEUTRAL_GUIDANCE,
    });
  });

  it("a jurisdiction with neither the new nor the old keys gets the defaults, not 'Title'", () => {
    expect(ET.wording).toEqual({});
    const ctx = only(ET);
    expect(caseReferenceName(ctx)).toBe("Case reference");
    expect(caseReferenceExample(ctx)).toBe("");
    expect(dictationStopGuidance(ctx)).toBe(NEUTRAL_GUIDANCE);
    expect(ctx.settings.caseReferenceName).toBe("Case reference");
  });

  it("never shows another jurisdiction's wording (the IAC's text does not leak to ET)", () => {
    const iacTitle = IAC.wording["records.column_title"];
    expect(iacTitle).toBeTruthy();
    expect(caseReferenceName(only(ET))).not.toBe(iacTitle);
    expect(wordingFor(ET.wording, "alerts.speech_lost_guidance")).toBe(
      NEUTRAL_GUIDANCE
    );
  });
});

describe("a jurisdiction with only the old keys (an API from before)", () => {
  const current = {
    ...ET,
    wording: {
      "records.column_title": "Appeal number",
      "alerts.speech_lost_guidance": "Use the Tascam.",
    },
  };

  it("gives the old values", () => {
    const ctx = only(current);
    expect(caseReferenceName(ctx)).toBe("Appeal number");
    expect(dictationStopGuidance(ctx)).toBe("Use the Tascam.");
    expect(caseReferenceExample(ctx)).toBe("");
    expect(ctx.settings).toEqual({
      caseReferenceName: "Appeal number",
      caseReferenceExample: "",
      dictationStopGuidance: "Use the Tascam.",
    });
  });

  it("ignores a blank old value", () => {
    const ctx = only({
      ...ET,
      wording: {
        "records.column_title": "   ",
        "alerts.speech_lost_guidance": "",
      },
    });
    expect(caseReferenceName(ctx)).toBe("Case reference");
    expect(dictationStopGuidance(ctx)).toBe(NEUTRAL_GUIDANCE);
  });
});

describe("a jurisdiction with the new settings", () => {
  const resolved = {
    case_reference_name: "Claim number",
    case_reference_example: "PA/01234/2026",
    dictation_stop_guidance: "Ask the clerk.",
  };

  it("gives the API's resolved values", () => {
    const ctx = only({ ...ET, settings: resolved });
    expect(ctx.settings).toEqual({
      caseReferenceName: "Claim number",
      caseReferenceExample: "PA/01234/2026",
      dictationStopGuidance: "Ask the clerk.",
    });
  });

  it("the new value wins over the old key if both are present", () => {
    const ctx = only({
      ...ET,
      settings: resolved,
      wording: {
        "records.column_title": "Appeal number",
        "alerts.speech_lost_guidance": "Use the Tascam.",
      },
    });
    expect(caseReferenceName(ctx)).toBe("Claim number");
    expect(dictationStopGuidance(ctx)).toBe("Ask the clerk.");
  });

  it("a blank resolved value falls back to the old key, then the default", () => {
    const blank = {
      case_reference_name: "",
      case_reference_example: "",
      dictation_stop_guidance: " ",
    };
    expect(
      caseReferenceName(
        only({
          ...ET,
          settings: blank,
          wording: { "records.column_title": "Appeal number" },
        })
      )
    ).toBe("Appeal number");
    expect(caseReferenceName(only({ ...ET, settings: blank }))).toBe(
      "Case reference"
    );
    expect(dictationStopGuidance(only({ ...ET, settings: blank }))).toBe(
      NEUTRAL_GUIDANCE
    );
  });

  it("trims what it reads", () => {
    const ctx = only({
      ...ET,
      settings: {
        case_reference_name: "  Claim number ",
        case_reference_example: " X/1 ",
      },
    });
    expect(caseReferenceName(ctx)).toBe("Claim number");
    expect(caseReferenceExample(ctx)).toBe("X/1");
  });

  it("settings missing some keys give defaults for those only", () => {
    const ctx = only({
      ...ET,
      settings: { case_reference_name: "Claim number" },
    });
    expect(jurisdictionSettings(ctx)).toEqual({
      caseReferenceName: "Claim number",
      caseReferenceExample: "",
      dictationStopGuidance: NEUTRAL_GUIDANCE,
    });
  });
});

describe("the old keys stay readable through wording() for screens not yet moved", () => {
  it("wording() still answers the old keys unchanged", () => {
    const ctx = only({
      ...ET,
      settings: { case_reference_name: "Claim number" },
      wording: { "records.column_title": "Appeal number" },
    });
    expect(ctx.wording("records.column_title")).toBe("Appeal number");
    expect(ctx.wording("alerts.speech_lost_guidance")).toBe(NEUTRAL_GUIDANCE);
  });
});
