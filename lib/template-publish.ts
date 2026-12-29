import type { AdminTemplate, TemplateStage } from "@/lib/templates-api";

/**
 * The words of the Publish step (DIAAT-563 T-10, S-6.9; prototype lines 3645 to 3711), and the
 * small decisions the step makes, kept out of the component so they can be tested on their own.
 */

const STAGE_WORDS: Record<TemplateStage, string> = {
  draft: "Draft",
  test: "Test",
  live: "Live",
};

/** What each stage means, in plain words (S-6.9: "each is described in plain words"). */
export function stageChoices(
  jurisdictionName: string
): { stage: TemplateStage; title: string; text: string }[] {
  return [
    {
      stage: "draft",
      title: "Draft",
      text: "No judge can choose it. Use this while you set it up.",
    },
    {
      stage: "test",
      title: "Test",
      text: "This jurisdiction’s test group and administrators can choose it. The test group is chosen in",
    },
    {
      stage: "live",
      title: "Live",
      text: `All ${jurisdictionName} judges can choose it.`,
    },
  ];
}

/** The toast after Save (prototype line 3707). */
export function savedToast(stage: TemplateStage): string {
  switch (stage) {
    case "live":
      return "Saved. Every judge can now choose it.";
    case "test":
      return "Saved. Your test group can now choose it.";
    default:
      return "Saved. It’s a draft.";
  }
}

export const SIGN_OFF_NAME_MISSING =
  "Enter the name of the service lead who signed it off";
export const SIGN_OFF_TICK_MISSING =
  "Confirm the service lead has signed off this version";

/** A Live template taken away from judges asks first (prototype line 3709). */
export function isMoveBack(from: TemplateStage, to: TemplateStage): boolean {
  return from === "live" && to !== "live";
}

export function moveBackTitle(name: string, to: TemplateStage): string {
  return `Move “${name}” to ${STAGE_WORDS[to]}?`;
}

/** No count of hearings: there is no data for one (SD-6). */
export function moveBackText(to: TemplateStage): string {
  return `${
    to === "test" ? "Only the test group and administrators" : "No judge"
  } will be able to choose it for new hearings. Hearings that already use it keep it.`;
}

/**
 * What stops the template being tested or going live, in the API's own words: `problem_items`
 * (unit 4: one per problem, then the content-list problems a save also checks) when the API
 * sends them, else `problems`. Not on the typed `AdminTemplate` until the list unit adds the
 * key, so it is read here without a cast at the call site.
 */
export function problemMessages(template: AdminTemplate): string[] {
  const items = (
    template as AdminTemplate & {
      problem_items?: { message?: unknown }[];
    }
  ).problem_items;
  if (Array.isArray(items)) {
    return items
      .map((item) => item.message)
      .filter(
        (message): message is string =>
          typeof message === "string" && message !== ""
      );
  }
  return template.problems;
}

/**
 * The service lead's sign-off is needed when the template goes Live, not when one that is
 * already Live is saved (the live rule and test "does not ask again", P-7).
 */
export function needsSignOff(
  saved: AdminTemplate,
  chosen: TemplateStage
): boolean {
  return chosen === "live" && saved.stage !== "live";
}
