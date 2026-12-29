import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The shared screens in each jurisdiction. DIAAT-331: an IAC judge sees what they
// saw before jurisdictions (transcribe-web 00ff378). DIAAT-330: an ET judge sees no
// IAC wording and nothing the ET does not use.

let mockCode: "IAC" | "ET" = "IAC";
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule(
    () => mockCode
  )
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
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
vi.mock("motion/react", () => ({
  motion: {
    header: ({ children, ...props }: { children: React.ReactNode }) => (
      <header {...props}>{children}</header>
    ),
  },
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isLoading: false,
    transcriptsMetadata: [],
    isRecording: false,
    selectedRecordingMode: null,
  }),
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: { email: "a@example.test" } }),
}));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
// DIAAT-373: as a judge, the role whose permissions these screens are for.
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    (await import("../access-helpers")).ME.judge
  )
);
vi.mock("@/hooks/use-media-query", () => ({ default: () => false }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/components/ui/start-new-recording-button", () => ({
  default: () => <button type="button">Start</button>,
}));
vi.mock("@/components/audio/upload/backup-recovery", () => ({
  default: () => null,
}));
vi.mock("@/components/audio/upload/backup-uploader", () => ({
  default: () => null,
}));

import HelpPage from "@/app/help/page";
import RecordingLayout from "@/app/recording/layout";
import Header from "@/components/layout/header";
import { MeetingsDataTable } from "@/components/meetings-table/data-table";
import WelcomePage from "@/components/welcome-page";

function renderDocumentsList() {
  return render(
    <MeetingsDataTable
      data={[]}
      onOpenMeeting={vi.fn()}
      onRenameMeeting={vi.fn()}
      onDeleteMeeting={vi.fn()}
      onDownloadDocument={vi.fn()}
      onToggleDone={vi.fn()}
      onBulkDelete={vi.fn()}
      onBulkMarkDone={vi.fn()}
      isBulkDeleting={false}
      isBulkMarkingDone={false}
    />
  );
}

function renderRecordingsArea() {
  return render(
    <RecordingLayout>
      <p>jobs table</p>
    </RecordingLayout>
  );
}

afterEach(() => {
  mockCode = "IAC";
});

describe("as an IAC judge, nothing changes (DIAAT-331)", () => {
  it("the home page says what it said", () => {
    render(<WelcomePage />);
    expect(
      screen.getByText(
        "Supporting judicial work through live transcription and enablement of judges to focus on proceedings and engage with the parties."
      )
    ).toBeTruthy();
  });

  it("the documents list keeps its wording", () => {
    renderDocumentsList();
    expect(screen.getByPlaceholderText("Search hearings or dates")).toBeTruthy();
    expect(
      screen.getByText("Search recent recordings by hearing title or date.")
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Filter recent recordings by hearing type")
    ).toBeTruthy();
    expect(
      screen.getByText("No hearings matched your current search or filters.")
    ).toBeTruthy();
    expect(screen.getAllByText("All hearing types").length).toBeGreaterThan(0);
    const headings = screen
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent?.trim());
    expect(headings).toEqual(expect.arrayContaining(["Hearing", "Hearing type"]));
  });

  it("the help page has a neutral intro, and no hearing form or IAC wording", () => {
    render(<HelpPage />);
    expect(
      screen.getByText(
        "Getting started with BenchNotes. If you’re stuck, contact the BenchNotes team."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Hearing Details Form")).toBeNull();
    expect(document.body.textContent).not.toMatch(/immigration|asylum/i);
  });

  it("the hearing recordings area is still there", () => {
    renderRecordingsArea();
    expect(screen.getByText("jobs table")).toBeTruthy();
  });
});

describe("as an ET judge (DIAAT-330)", () => {
  const IAC_WORDS = /hearing|immigration|asylum|tribunal|appeal/i;

  it("the header has no hearing recordings link", () => {
    mockCode = "ET";
    render(<Header />);
    expect(
      screen.getAllByRole("link", { name: /go to decisions/i }).length
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /recordings/i })).toBeNull();
    // The switcher names the jurisdiction the judge works in ("Employment
    // Tribunal"), so the check is for IAC wording other than that.
    expect(document.body.textContent).not.toMatch(
      /hearing|immigration|asylum|appeal/i
    );
  });

  it("the home page has no IAC wording and no hearing recordings button", () => {
    mockCode = "ET";
    render(<WelcomePage />);
    expect(screen.getByText(/so you can focus on the proceedings/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /recordings/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(IAC_WORDS);
  });

  it("the documents list uses neutral wording", () => {
    mockCode = "ET";
    renderDocumentsList();
    expect(screen.getByPlaceholderText("Search titles or dates")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(IAC_WORDS);
  });

  it("the help page has no IAC wording", () => {
    mockCode = "ET";
    render(<HelpPage />);
    expect(screen.getByRole("heading", { name: "Help", level: 1 })).toBeTruthy();
    expect(screen.queryByText("Hearing Details Form")).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /immigration|asylum|appellant|tribunal/i
    );
  });

  it("cannot open the hearing recordings area, even from a typed address", () => {
    mockCode = "ET";
    renderRecordingsArea();
    expect(screen.queryByText("jobs table")).toBeNull();
    expect(
      screen.getByRole("heading", {
        name: "This is not available in your jurisdiction",
      })
    ).toBeTruthy();
  });
});

// DIAAT-565a (shell-18-states-core): under `redesign_shell` the same refusal is the new state.
describe("an ET judge, with redesign_shell on (DIAAT-565a)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is told hearing recordings are not used here, and may dictate instead", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    mockCode = "ET";
    renderRecordingsArea();

    expect(screen.queryByText("jobs table")).toBeNull();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Hearing recordings aren’t used in this jurisdiction",
      })
    ).toBeTruthy();
    expect(
      screen.getByText("Switch jurisdiction at the top of the page, or dictate instead.")
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to your home page" }).getAttribute("href")).toBe("/");
  });

  it("still opens the area in a jurisdiction that uses it", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    renderRecordingsArea();
    expect(screen.getByText("jobs table")).toBeTruthy();
  });
});
