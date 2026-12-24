import { describe, expect, it } from "vitest";
import {
  availableModes,
  effectiveMode,
  initialTemplateId,
  NO_TEMPLATE,
  noModeReason,
  startOutcome,
  supportsNoTemplate,
  templateDescription,
} from "@/lib/hearings/hearing-start";
import type { AvailableTemplate } from "@/lib/templates-api";

// DIAAT-560a: the pure rules of New hearing: what is offered, where each way leads, the words.

const template = (
  over: Partial<AvailableTemplate> = {}
): AvailableTemplate => ({
  id: "t-1",
  name: "Decision",
  service: null,
  fields: [],
  ...over,
});

const ALL = {
  dictationEnabled: true,
  canDictate: true,
  canOwnRecordings: true,
  hasHearingRecordings: true,
};

describe("availableModes", () => {
  it.each([
    ["everything on", ALL, ["dictate", "upload", "later"]],
    ["dictation off", { ...ALL, dictationEnabled: false }, ["upload"]],
    ["no dictation.use", { ...ALL, canDictate: false }, ["upload"]],
    [
      "no recording.own",
      { ...ALL, canOwnRecordings: false },
      ["dictate", "later"],
    ],
    [
      "recordings not used",
      { ...ALL, hasHearingRecordings: false },
      ["dictate", "later"],
    ],
    [
      "nothing",
      { ...ALL, dictationEnabled: false, hasHearingRecordings: false },
      [],
    ],
  ])("%s", (_name, availability, expected) => {
    expect(availableModes(availability)).toEqual(expected);
  });
});

describe("effectiveMode", () => {
  it("keeps the wanted mode when it applies, else the first, else none", () => {
    expect(effectiveMode("later", ["dictate", "later"])).toBe("later");
    expect(effectiveMode("later", ["upload"])).toBe("upload");
    expect(effectiveMode("dictate", [])).toBeNull();
  });
});

describe("noModeReason", () => {
  it("states the facts that apply", () => {
    expect(
      noModeReason(
        { ...ALL, dictationEnabled: false, hasHearingRecordings: false },
        "the Tax Chamber"
      )
    ).toBe(
      "Dictation is switched off at the moment. Recordings aren't used in the Tax Chamber."
    );
  });

  it("does not blame a setting for a missing permission", () => {
    expect(
      noModeReason(
        {
          dictationEnabled: false,
          canDictate: false,
          canOwnRecordings: false,
          hasHearingRecordings: false,
        },
        "X"
      )
    ).toBe("Your role can't start a hearing in this way.");
  });
});

describe("supportsNoTemplate", () => {
  it("is only where there are no templates, until the workspace says otherwise", () => {
    expect(supportsNoTemplate([])).toBe(true);
    expect(supportsNoTemplate([template()])).toBe(false);
  });
});

describe("templateDescription", () => {
  it("is service, count and the dictated sections in lower case", () => {
    expect(
      templateDescription(
        template({
          service: "Immigration",
          fields: [{} as never, {} as never],
          sections: [
            { tag: "a", label: "Reasons" },
            { tag: "b", label: "Findings of Fact" },
          ],
        })
      )
    ).toBe("Immigration. 2 questions · dictate reasons, findings of fact.");
  });

  it("leaves out what it does not have, and counts one question as one", () => {
    expect(templateDescription(template({ fields: [{} as never] }))).toBe(
      "1 question."
    );
    expect(templateDescription(template())).toBe("0 questions.");
  });
});

describe("initialTemplateId", () => {
  const list = [template({ id: "a" }), template({ id: "b" })];
  it("is the remembered one if offered, else the first, else No template", () => {
    expect(initialTemplateId(list, "b")).toBe("b");
    expect(initialTemplateId(list, "gone")).toBe("a");
    expect(initialTemplateId(list, null)).toBe("a");
    expect(initialTemplateId([], "b")).toBe(NO_TEMPLATE);
  });
});

describe("startOutcome", () => {
  it("leads each way to its page, with the toast the prototype gives", () => {
    expect(startOutcome("dictate", "h1", "AB/1")).toEqual({
      href: "/hearing/h1/notes",
      toast: "AB/1 created. Press Record when you're ready.",
    });
    expect(startOutcome("upload", "h1", "AB/1")).toEqual({
      href: "/hearings/add-recording?hearing=h1",
      toast: null,
    });
    expect(startOutcome("later", "h1", "AB/1")).toEqual({
      href: "/hearing/h1/details",
      toast: "AB/1 created",
    });
  });

  it("encodes the hearing id", () => {
    expect(startOutcome("dictate", "a/b", "X").href).toBe(
      "/hearing/a%2Fb/notes"
    );
  });
});
