import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
const flagState = vi.hoisted(() => ({
  dictationEnabled: true,
  hearingWorkspace: false,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => flagState.dictationEnabled,
  useHearingWorkspace: () => flagState.hearingWorkspace,
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isLoading: false,
    transcriptsMetadata: [{ id: "t-1" }],
  }),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/components/meetings-list", () => ({
  default: () => {
    return <div data-testid="meetings-list" />;
  },
}));
vi.mock("@/components/audio/upload/backup-recovery", () => ({
  default: () => <div data-testid="backup-recovery" />,
}));
vi.mock("@/components/audio/upload/backup-uploader", () => ({
  default: () => null,
}));

import DecisionsPage from "@/app/decisions/page";

describe("the Decisions page (DIAAT-400)", () => {
  beforeEach(() => {
    flagState.dictationEnabled = true;
    flagState.hearingWorkspace = false;
  });
  afterEach(() => {
    push.mockReset();
  });

  it("lists the decisions, with a button that starts a new one", () => {
    flagState.dictationEnabled = true;
    render(<DecisionsPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Decisions" })
    ).toBeTruthy();
    expect(screen.getByTestId("meetings-list")).toBeTruthy();
    expect(screen.getByTestId("backup-recovery")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Record a decision" }));
    expect(push).toHaveBeenCalledWith("/record?mode=mic");
  });

  it("starts the new decision in the hearing workspace with hearing_workspace on (DIAAT-556)", () => {
    flagState.hearingWorkspace = true;
    render(<DecisionsPage />);

    fireEvent.click(screen.getByRole("button", { name: "Record a decision" }));
    expect(push).toHaveBeenCalledWith("/hearing/current/notes");
  });

  it("offers neither the list nor a new decision with dictation off: the API refuses both", () => {
    flagState.dictationEnabled = false;
    render(<DecisionsPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Decisions" })
    ).toBeTruthy();
    expect(screen.queryByTestId("meetings-list")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Record a decision" })
    ).toBeNull();
  });
  // The redirect to Hearings (redesign_hearings) is in the layout: see
  // tests/unit/decisions-layout.test.tsx.
});
