import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../../access-helpers";

// decision-21 (DIAAT-538, D33, D39): the Help topic "Decisions and Word documents" follows the real
// registry (`useShippedScreens`, not a replaced one): absent with the Decision flag off, absent for a
// user without `hearing.own`, present with the flags and the permission. And it never carries the
// sentence about documents being available for 24 hours (D39: untrue of a stored decision, and D38
// has not decided retention).

const OWNER: MeResponse = {
  ...ME.judge,
  permissions: [...ME.judge.permissions, "hearing.own"],
};
let persona: MeResponse = OWNER;

vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ resolved: true, hasHearingRecordings: true }),
}));
vi.mock("@/providers/runtime-flags", async () => ({
  ...(await vi.importActual<typeof import("@/providers/runtime-flags")>(
    "@/providers/runtime-flags"
  )),
  useDictationEnabled: () => true,
  useRecordingLimitSeconds: () => 4 * 3600,
}));
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: vi.fn(
    async () =>
      new Response(JSON.stringify({ max_upload_bytes: 1024 ** 3 }), {
        status: 200,
      })
  ),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import HelpPage from "@/app/help/page";
import { HELP_TOPICS } from "@/components/help/help-topics";

const TITLE = "Decisions and Word documents";
const DAY_SENTENCE = /available to download for 24 hours/i;

function topicShown(): boolean {
  return screen
    .queryAllByRole("heading", { level: 2 })
    .some((heading) => heading.textContent === TITLE);
}

beforeEach(() => {
  persona = OWNER;
});
afterEach(() => vi.unstubAllEnvs());

describe("the Decisions topic in Help", () => {
  it("is absent with the flags off", () => {
    render(<HelpPage />);
    expect(topicShown()).toBe(false);
  });

  it("is absent with hearing_workspace on and decision_tab off", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    render(<HelpPage />);
    expect(topicShown()).toBe(false);
  });

  it("is absent for a user without hearing.own, flags on", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    persona = ME.judge;
    render(<HelpPage />);
    expect(topicShown()).toBe(false);
  });

  it("is present with both flags and hearing.own", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    render(<HelpPage />);
    expect(topicShown()).toBe(true);
  });

  it("never says documents are available to download for 24 hours (D39)", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    const { container } = render(<HelpPage />);
    expect(container.textContent ?? "").not.toMatch(DAY_SENTENCE);
    const topic = HELP_TOPICS.find((entry) => entry.title === TITLE);
    expect(topic?.claims.map((claim) => claim.about).join(" ")).not.toMatch(
      /24 hours/
    );
  });
});
