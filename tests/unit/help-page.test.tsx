import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import type { ShippedScreens } from "@/lib/help-screens";
import { ME } from "../access-helpers";

// content-3 (DIAAT-567c): the Help topics follow the role, the dictation flag, the
// jurisdiction's material and the shipped screens, and the Recordings facts come from
// live config.

let persona: MeResponse = ME.judge;
let hasHearingRecordings = true;
let resolved = true;
let screens: ShippedScreens;
let limitSeconds: number | null = 4 * 3600;

const NONE: ShippedScreens = {
  hearings: false,
  details: false,
  notes: false,
  transcript: false,
  decision: false,
  ask: false,
};

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ resolved, hasHearingRecordings }),
}));
vi.mock("@/lib/help-screens", async () => ({
  ...(await vi.importActual<typeof import("@/lib/help-screens")>(
    "@/lib/help-screens"
  )),
  useShippedScreens: () => screens,
}));
vi.mock("@/providers/runtime-flags", async () => ({
  ...(await vi.importActual<typeof import("@/providers/runtime-flags")>(
    "@/providers/runtime-flags"
  )),
  useRecordingLimitSeconds: () => limitSeconds,
}));
const recordingFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/recording/browser-fetch", () => ({ recordingFetch }));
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
import {
  HELD_BACK,
  HELP_TOPICS,
  type HelpContext,
  visibleTopics,
} from "@/components/help/help-topics";
import { describeSpeechAlert } from "@/lib/speech-alerts";

function uploadAnswers(maxBytes: number | null) {
  recordingFetch.mockImplementation(async () =>
    maxBytes === null
      ? new Response("{}", { status: 500 })
      : new Response(JSON.stringify({ max_upload_bytes: maxBytes }), {
          status: 200,
        })
  );
}

beforeEach(() => {
  persona = ME.judge;
  hasHearingRecordings = true;
  resolved = true;
  screens = NONE;
  limitSeconds = 4 * 3600;
  recordingFetch.mockReset();
  uploadAnswers(1024 ** 3);
});

afterEach(() => vi.unstubAllEnvs());

const TITLES = {
  details: "Hearing details",
  dictating: "Dictating",
  recordings: "Recordings and transcripts",
  decisions: "Decisions and Word documents",
  privacy: "Privacy",
  mic: "Troubleshooting: the microphone isn’t working",
  accuracy: "Troubleshooting: the transcription is inaccurate",
};

function shownTitles(): string[] {
  return screen
    .queryAllByRole("heading", { level: 2 })
    .filter((h) => h.querySelector("button"))
    .map((h) => h.textContent ?? "");
}

describe("the topics, by role and shipped screens", () => {
  it("shows a judge only what exists today: the screens registry is all false", () => {
    render(<HelpPage />);
    expect(shownTitles()).toEqual([
      TITLES.dictating,
      TITLES.recordings,
      TITLES.privacy,
      TITLES.mic,
      TITLES.accuracy,
    ]);
  });

  it("describes a screen once it ships, and only then", () => {
    screens = { ...NONE, details: true };
    const { unmount } = render(<HelpPage />);
    expect(shownTitles()).toContain(TITLES.details);
    expect(shownTitles()).not.toContain(TITLES.decisions);
    unmount();

    screens = { ...NONE, decision: true };
    render(<HelpPage />);
    expect(shownTitles()).toContain(TITLES.decisions);
    expect(shownTitles()).not.toContain(TITLES.details);
  });

  it("shows an administrator Privacy and the contact card only", () => {
    persona = ME.jurisdictionAdministrator;
    screens = { ...NONE, details: true, notes: true, decision: true };
    render(<HelpPage />);
    expect(shownTitles()).toEqual([TITLES.privacy]);
    expect(
      screen.getAllByRole("heading", { name: "Contact the BenchNotes team" })
    ).toHaveLength(1);
  });

  it("takes the dictation topics away when dictation is switched off, keeping Recordings", () => {
    vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "false");
    screens = { ...NONE, details: true, decision: true };
    render(<HelpPage />);
    expect(shownTitles()).toEqual([TITLES.recordings, TITLES.privacy]);
  });

  it("leaves Recordings out where the jurisdiction has none, or before its material is known", () => {
    hasHearingRecordings = false;
    const { unmount } = render(<HelpPage />);
    expect(shownTitles()).not.toContain(TITLES.recordings);
    unmount();

    hasHearingRecordings = true;
    resolved = false;
    render(<HelpPage />);
    expect(shownTitles()).not.toContain(TITLES.recordings);
  });

  it("leaves Recordings out for a judge without recording.own", () => {
    persona = {
      ...ME.judge,
      permissions: ME.judge.permissions.filter((p) => p !== "recording.own"),
    };
    render(<HelpPage />);
    expect(shownTitles()).not.toContain(TITLES.recordings);
  });

  const base: HelpContext = {
    can: () => true,
    dictationEnabled: true,
    resolved: true,
    hasHearingRecordings: true,
    screens: NONE,
  };

  it.each([
    ["no permissions", { can: () => false }, ["privacy"]],
    ["dictation off", { dictationEnabled: false }, ["recordings", "privacy"]],
    [
      "every screen shipped",
      { screens: { ...NONE, details: true, decision: true } as ShippedScreens },
      [
        "hearing-details",
        "dictating",
        "recordings",
        "decisions",
        "privacy",
        "troubleshooting-microphone",
        "troubleshooting-transcription",
      ],
    ],
  ])("registry gating: %s", (_name, over, ids) => {
    expect(visibleTopics({ ...base, ...over }).map((t) => t.id)).toEqual(ids);
  });

  it("tags every claim L, V or S and holds the O claims back", () => {
    for (const topic of HELP_TOPICS) {
      expect(topic.claims.length, topic.id).toBeGreaterThan(0);
      for (const claim of topic.claims) {
        expect(["L", "V", "S"], topic.id).toContain(claim.tag);
      }
    }
    expect(HELD_BACK.every((c) => c.tag === "O")).toBe(true);
  });
});

describe("the page", () => {
  it("has one h1, and no second main, second #main-content or skip link of its own (the layout's)", () => {
    const { container } = render(<HelpPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Help");
    expect(container.querySelector("#main-content")).toBeNull();
    expect(container.querySelector("main")).toBeNull();
    expect(screen.queryByText("Skip to main content")).toBeNull();
  });

  it("keeps the heading order: the topics are h2s under the h1, not h3s that skip a level", () => {
    render(<HelpPage />);
    const levels = screen
      .getAllByRole("heading")
      .map((h) => Number(h.tagName.slice(1)));
    expect(levels[0]).toBe(1);
    for (let i = 1; i < levels.length; i++) {
      expect(
        levels[i],
        `heading ${i} follows level ${levels[i - 1]}`
      ).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1);
    }
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    // The trigger is still inside the heading, so it is the one button that names the topic.
    expect(
      screen.getAllByRole("heading", { level: 2 })[0]?.querySelector("button")
    ).not.toBeNull();
  });

  it("says one thing about the team and nothing about reply times", () => {
    render(<HelpPage />);
    expect(
      screen.getByText(
        "Getting started with BenchNotes. If you’re stuck, contact the BenchNotes team."
      )
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(
      /reply|within a working day/i
    );
  });

  it("has no search box that does nothing and no table of contents", () => {
    render(<HelpPage />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("navigation", { name: /contents/i })).toBeNull();
  });

  it("does not render the privacy claims awaiting an owner", () => {
    screens = {
      ...NONE,
      details: true,
      notes: true,
      transcript: true,
      decision: true,
    };
    render(<HelpPage />);
    // Open everything, so every body is in the document.
    for (const button of screen.getAllByRole("button")) {
      if (button.hasAttribute("aria-expanded")) button.click();
    }
    const text = document.body.textContent ?? "";
    for (const held of [
      /private to you/i,
      /audio is processed/i,
      /Ministry of Justice infrastructure/i,
      /available to download for 24 hours/i,
      /corrections help us improve/i,
      /usually reply/i,
    ]) {
      expect(text).not.toMatch(held);
    }
  });
});

describe("the Dictating and troubleshooting copy", () => {
  async function open(title: string) {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: title }));
  }

  it("keeps the live wording until Notes ships", async () => {
    render(<HelpPage />);
    await open(TITLES.dictating);
    expect(
      screen.getByText(/restored within 24 hours if you leave the page/)
    ).toBeTruthy();
    expect(screen.queryByText(/Alt \+ a number/)).toBeNull();
    await open(TITLES.mic);
    expect(
      screen.getByText(
        "Check browser permissions and system settings, then refresh the page."
      )
    ).toBeTruthy();
  });

  it("uses the Notes wording once Notes ships, and the Reconnecting line agrees with the alert", async () => {
    screens = { ...NONE, notes: true };
    render(<HelpPage />);
    await open(TITLES.dictating);
    expect(
      screen.getByText("Switch section with Alt + a number.")
    ).toBeTruthy();
    await open(TITLES.mic);
    const alert = describeSpeechAlert({
      health: "recovering",
      totalCollapses: 1,
      hasCapturedSpeech: true,
      noSpeechWarning: false,
      noSpeechThresholdSeconds: 90,
    });
    expect(alert?.heading).toBeTruthy();
    expect(screen.getByText(new RegExp(alert?.heading ?? "x"))).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/default microphone/i);
    await open(TITLES.accuracy);
    expect(screen.getByText("Reduce background noise.")).toBeTruthy();
  });
});

describe("Recordings and transcripts", () => {
  async function openRecordings() {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: TITLES.recordings }));
  }

  it("takes the formats, the size and the length from live config", async () => {
    uploadAnswers(1.5 * 1024 ** 3);
    limitSeconds = 20 * 3600;
    render(<HelpPage />);
    await openRecordings();
    await waitFor(() =>
      expect(
        screen.getByText(
          "Upload MP3, WAV, MP4, M4A, OGG or FLAC files, up to 1.5 GB. A recording can be up to 20 hours long."
        )
      ).toBeTruthy()
    );
    expect(recordingFetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/upload"),
      expect.anything()
    );
  });

  it("omits the size and the length when they are not known", async () => {
    uploadAnswers(null);
    limitSeconds = null;
    render(<HelpPage />);
    await openRecordings();
    await act(async () => undefined);
    expect(
      screen.getByText("Upload MP3, WAV, MP4, M4A, OGG or FLAC files.")
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/up to|hours long/);
  });

  it("describes the transcript only when that screen ships", async () => {
    render(<HelpPage />);
    await openRecordings();
    expect(screen.queryByText(/dotted underline/)).toBeNull();
  });

  it("describes the transcript once it ships", async () => {
    screens = { ...NONE, transcript: true };
    render(<HelpPage />);
    await openRecordings();
    expect(screen.getByText(/dotted underline/)).toBeTruthy();
  });

  it.each([
    ["an administrator", ME.jurisdictionAdministrator],
    ["a user with no role", ME.noAccess],
  ])("never reads the upload limit for %s", async (_who, who) => {
    persona = who;
    render(<HelpPage />);
    await act(async () => undefined);
    expect(recordingFetch).not.toHaveBeenCalled();
  });
});

describe("the accordion by keyboard", () => {
  it("toggles with Enter and Space, and focus stays on the trigger", async () => {
    const user = userEvent.setup();
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    render(<HelpPage />);
    const trigger = screen.getByRole("button", { name: TITLES.dictating });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    trigger.focus();
    await user.keyboard("{Enter}");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(trigger);

    await user.keyboard(" ");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("lets more than one topic stay open", async () => {
    const user = userEvent.setup();
    render(<HelpPage />);
    const a = screen.getByRole("button", { name: TITLES.dictating });
    const b = screen.getByRole("button", { name: TITLES.privacy });
    await user.click(a);
    await user.click(b);
    expect(a.getAttribute("aria-expanded")).toBe("true");
    expect(b.getAttribute("aria-expanded")).toBe("true");
  });

  it("moves between triggers with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<HelpPage />);
    const first = screen.getByRole("button", { name: TITLES.dictating });
    first.focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: TITLES.recordings })
    );
  });
});

describe("words Help must not carry", () => {
  const BANNED = [
    /Bench Notes/,
    /Judicial Transcribe/,
    /Subtitle ET/,
    /Cabinet/,
    /Batch Audio Transcription/,
    /ET Hearing/,
  ];

  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : [full];
    });
  }

  it.each(
    [
      ...files("components/help"),
      "lib/help-screens.ts",
      "app/help/page.tsx",
    ].map((f) => [f])
  )("%s", (file) => {
    const source = readFileSync(file, "utf8");
    for (const word of BANNED) expect(source, file).not.toMatch(word);
  });

  it("has no IAC wording for a judge in a jurisdiction without hearing recordings", () => {
    hasHearingRecordings = false;
    screens = {
      ...NONE,
      details: true,
      notes: true,
      transcript: true,
      decision: true,
    };
    render(<HelpPage />);
    for (const button of screen.getAllByRole("button")) {
      if (button.hasAttribute("aria-expanded")) button.click();
    }
    expect(document.body.textContent).not.toMatch(
      /immigration|asylum|appellant|tribunal/i
    );
  });
});
