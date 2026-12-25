import { render, screen, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TemplateForm } from "@/components/audio/dictation/template-form";
import TranscriptEditor from "@/components/audio/dictation/transcript-editor";
import {
  type DictationSection,
  SECTION_COLORS,
  type SectionedTranscript,
} from "@/components/audio/dictation/types";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { DictationDock } from "@/components/workspace/dictation/dock";
import { NotesTab } from "@/components/workspace/dictation/notes-tab";
import { SectionNav } from "@/components/workspace/dictation/section-nav";
import type { Dictation } from "@/components/workspace/dictation/use-dictation";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { TabNav } from "@/components/workspace/tab-nav";
import { AnnouncementPassage } from "@/components/workspace/transcript/announcement-passage";
import { PassageRow } from "@/components/workspace/transcript/passage-row";
import { PlayerBar } from "@/components/workspace/transcript/player";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { TranscriptSegment } from "@/lib/recording/types";
import { announcements } from "../../recording/unit/announcement-fixtures";
import "./dom-matchers";

// DIAAT-547, workspace-24-reflow-mobile (S-3.13, AC-X10): one responsive layout per workspace tab
// down to 320 px, with no separate Form / Editor / Transcript tabs. jsdom does no layout, so these
// tests hold the switches that make it: the Tailwind classes at the 760 px breakpoint (prototype
// 523-543, 639, 687-689, 932-938), and the markup that has no hover-only control. The browser
// pass at 320 px is tests/e2e/workspace-reflow-320.spec.ts.

const h = vi.hoisted(() => ({
  speech: { current: null as null | Record<string, unknown> },
  decisionTab: false,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/hearing/current/notes",
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => true,
  useDecisionTab: () => h.decisionTab,
}));
vi.mock("@/components/audio/animated-microphone", () => ({
  default: () => null,
  useMicrophoneLevel: () => undefined,
}));
vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: (props: Record<string, unknown>) => {
    h.speech.current = props;
    return <div>Transcript area</div>;
  },
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: (props: { editorAriaLabel?: string }) => (
    <div aria-label={props.editorAriaLabel}>editor</div>
  ),
}));

beforeAll(() => {
  Element.prototype.scrollTo = vi.fn();
  Element.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        // No-op for jsdom.
      }
      unobserve() {
        // No-op for jsdom.
      }
      disconnect() {
        // No-op for jsdom.
      }
    }
  );
});
beforeEach(() => {
  h.speech.current = null;
  h.decisionTab = false;
});

/** The class names of `element` that start with the 760 px breakpoint. */
function narrow(element: Element | null | undefined): string[] {
  expect(element).toBeTruthy();
  return (element?.getAttribute("class") ?? "")
    .split(/\s+/)
    .filter((name) => name.startsWith("max-[761px]:"))
    .map((name) => name.slice("max-[761px]:".length));
}

describe("the tabs row (S-3.13: tabs scroll inside their own region)", () => {
  it("keeps the tabs on one line that scrolls sideways under 760 px, each link its own width", () => {
    render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <WorkspaceExtrasProvider>
          <TabNav
            hearingId="current"
            tabs={["notes", "details"]}
            current="notes"
          />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    const nav = screen.getByRole("navigation", {
      name: "Parts of this hearing",
    });
    expect(narrow(nav)).toEqual(
      // `relative`: the visually hidden badge text is positioned inside the scroll region, not
      // outside it, where it would widen the page.
      expect.arrayContaining(["flex-nowrap", "overflow-x-auto", "relative"])
    );
    for (const link of within(nav).getAllByRole("link")) {
      expect(link.className).toContain("shrink-0");
      // Still a real target: 44 px tall.
      expect(link.className).toContain("min-h-11");
    }
  });
});

describe("the header (actions move under the title)", () => {
  it("stacks the title block and the actions in a column under 760 px and lets the actions wrap", () => {
    render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <WorkspaceExtrasProvider>
          <WorkspaceHeader
            hearingId="current"
            subject="current"
            tab="notes"
            decisionTab={false}
          />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    const actions = document.querySelector('[data-slot="workspace-actions"]');
    const row = actions?.parentElement;
    expect(narrow(row)).toContain("flex-col");
    expect(narrow(actions)).toEqual(
      expect.arrayContaining(["w-full", "flex-wrap"])
    );
  });
});

describe("targets of at least 24 px", () => {
  it("makes the breadcrumb link 24 px tall", () => {
    render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <WorkspaceExtrasProvider>
          <WorkspaceHeader
            hearingId="current"
            subject="current"
            tab="notes"
            decisionTab={false}
          />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    expect(screen.getByRole("link", { name: "Hearings" }).className).toContain(
      "min-h-6"
    );
  });

  it("makes the player's highlight checkbox 24 px", () => {
    render(
      <PlayerBar
        duration={200}
        position={50}
        playing={false}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onSpeedChange={vi.fn()}
        syncHighlight
        onToggleSyncHighlight={vi.fn()}
      />
    );
    expect(
      screen.getByRole("checkbox", { name: /Highlight words with audio/ })
        .className
    ).toContain("size-6");
  });
});

describe("the sections list (a strip above the editor under 760 px)", () => {
  const items = [
    {
      key: "box:Summary",
      label: "Summary",
      color: SECTION_COLORS[0],
      words: 3,
    },
    {
      key: "box:Evidence",
      label: "Evidence",
      color: SECTION_COLORS[1],
      words: 0,
    },
  ];
  const nav = (over: Partial<ComponentProps<typeof SectionNav>> = {}) => (
    <SectionNav
      sections={items}
      activeKey="box:Summary"
      isRecording={false}
      onSelect={vi.fn()}
      notPrinted={[]}
      viewedNotPrintedKey={null}
      onSelectNotPrinted={vi.fn()}
      templateName="Judgment"
      {...over}
    />
  );

  it("lays the sections out in one row that scrolls inside its own region", () => {
    render(nav());
    const list = screen.getByRole("list");
    expect(narrow(list)).toEqual(
      expect.arrayContaining(["flex-row", "overflow-x-auto", "relative"])
    );
    for (const item of within(list).getAllByRole("listitem")) {
      expect(narrow(item)).toContain("shrink-0");
    }
    for (const button of within(list).getAllByRole("button")) {
      // Each button is its own width, on one line, and still at least 40 px tall.
      expect(narrow(button)).toEqual(
        expect.arrayContaining(["w-auto", "whitespace-nowrap"])
      );
      expect(button.className).toContain("min-h-10");
    }
  });

  it("does the same for the Not printed sections", () => {
    render(
      nav({
        notPrinted: [
          { key: "box:Old", label: "Old", color: "bg-neutral-400", words: 2 },
        ],
      })
    );
    for (const list of screen.getAllByRole("list")) {
      expect(narrow(list)).toContain("overflow-x-auto");
    }
  });
});

describe("the Notes tab layout", () => {
  const SECTIONS: DictationSection[] = [
    { key: "box:Summary", label: "Summary", color: SECTION_COLORS[0] },
    { key: "box:Evidence", label: "Evidence", color: SECTION_COLORS[1] },
  ];
  function Tab({ sections = SECTIONS }: { sections?: DictationSection[] }) {
    const [activeSection, setActiveSection] = useState(sections[0].key);
    const dictation = {
      dictationSections: sections,
      hasSectionChoice: sections.length > 1,
      notPrinted: [],
      sectionWordCounts: {},
      activeSection,
      setActiveSection,
      isCapturingSpeechNow: false,
      isRecordingActive: false,
      templateName: "Judgment",
      recordingModeDescription: "",
      speechDemoKey: 0,
      restoredTranscript: undefined,
      setSectionedTranscript: vi.fn(),
      setSpeechReport: vi.fn(),
      notesEditorKey: 0,
      editorContent: "",
      setEditorContent: vi.fn(),
      handleCitationClick: vi.fn(),
    } as unknown as Dictation;
    return <NotesTab dictation={dictation} visible />;
  }

  it("is one column to 760 px and a 220 px list beside the editor above it (not at Tailwind's 768 px)", () => {
    const { container } = render(<Tab />);
    const grid = screen.getByRole("navigation", {
      name: "Sections to dictate",
    }).parentElement?.parentElement;
    expect(grid?.className).toContain("grid-cols-[minmax(0,1fr)]");
    expect(grid?.className).toContain(
      "min-[761px]:grid-cols-[220px_minmax(0,1fr)]"
    );
    expect(container.innerHTML).not.toMatch(/(^|[\s"])md:/);
  });

  it("has no separate Form, Editor or Transcript tabs: the tab bar of the live record page is not here", () => {
    render(<Tab />);
    for (const name of ["Form", "Editor", "Transcript"]) {
      expect(screen.queryByRole("tab", { name })).toBeNull();
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("asks the editor for controls that need no hover", () => {
    render(<Tab />);
    expect(h.speech.current?.reflow).toBe(true);
  });
});

describe("the dictation dock", () => {
  const dictation = {
    isRecordingActive: true,
    setIsRecordingActive: vi.fn(),
    isCapturingSpeechNow: true,
    speechStatusLabel: "Recording",
    saveStatus: { tone: "ok", label: "Saved 10:42" },
    dictationSections: [
      { key: "box:a", label: "Background", color: "bg-blue-500" },
      { key: "box:b", label: "Reasons", color: "bg-amber-500" },
    ],
    activeSection: "box:a",
    hasSectionChoice: true,
    hasHearingForm: false,
    hasDictation: true,
    wordCount: 4,
  } as unknown as Dictation;
  const context: DictationContextValue = {
    templateName: null,
    canSubmit: false,
    isSubmitting: false,
    submitHearing: vi.fn(),
    discardDraft: vi.fn(),
    missingCount: 0,
    wordCount: 4,
    isRecordingActive: true,
    hasDictation: true,
    copyText: vi.fn().mockResolvedValue(undefined),
    clearDictation: vi.fn().mockResolvedValue(undefined),
    hasCopiedText: false,
  };
  const dock = () => {
    render(
      <DictationContextProvider value={context}>
        <DictationDock dictation={dictation} />
      </DictationContextProvider>
    );
    return screen.getByRole("region", { name: "Dictation controls" });
  };

  it("spans the width under 760 px: 16 px in from each edge, not centred, not capped", () => {
    const region = dock();
    expect(narrow(region)).toEqual(
      expect.arrayContaining([
        "right-4!",
        "left-4!",
        "max-w-none!",
        "translate-x-0",
      ])
    );
    // Above 760 px the inline centring that allows for the Ask panel is kept.
    expect(region.style.left).toBe("calc((100% - var(--ask-w, 0px)) / 2)");
  });

  it("is as wide as its contents above 760 px (a fixed box centred with left: 50% is otherwise at most half the screen)", () => {
    expect(dock().className).toContain("min-[761px]:w-max");
  });

  it("stays above the browser's bottom inset, which a phone's home bar can cover", () => {
    expect(narrow(dock())).toContain(
      "bottom-[max(1rem,env(safe-area-inset-bottom))]"
    );
  });

  it("lets the status text wrap on its own full-width line, and keeps it on one line when wide", () => {
    dock();
    const status = screen.getByTestId("dock-status");
    expect(narrow(status)).toContain("basis-full");
    expect(status.className).toContain("flex-wrap");
    for (const part of [
      screen.getByTestId("speech-status-label"),
      screen.getByTestId("save-status-label"),
    ]) {
      expect(part.className).not.toMatch(/(^|\s)whitespace-nowrap/);
      expect(part.className).toContain("min-[761px]:whitespace-nowrap");
    }
  });
});

describe("the transcript player (wraps)", () => {
  it("puts the slider on a row of its own under 760 px; the bar itself wraps", () => {
    render(
      <PlayerBar
        duration={200}
        position={50}
        playing={false}
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onSpeedChange={vi.fn()}
        syncHighlight
        onToggleSyncHighlight={vi.fn()}
      />
    );
    const bar = screen.getByRole("region", { name: "Recording player" });
    expect(bar.className).toContain("flex-wrap");
    const slider = screen.getByRole("slider", {
      name: "Position in recording",
    });
    expect(narrow(slider)).toContain("basis-full");
    // A slider that is a plain track, not a waveform (SD-9), and 24 px tall.
    expect(slider.className).toContain("h-6");
    expect(slider.querySelector("canvas, svg")).toBeNull();
  });
});

describe("a passage (the timestamp stacks above the text)", () => {
  const SEGMENT: TranscriptSegment = {
    id: "s1",
    speaker: "Judge",
    speakerColor: "#6d28d9",
    text: "Good morning. We are on the record.",
    startTime: 75,
    duration: 19,
    confidence: 0.98,
    flaggedForReview: false,
  };

  it("is two columns (text and actions) on two rows under 760 px: time and menu above, text below", () => {
    render(<PassageRow segment={SEGMENT} onSeek={vi.fn()} />);
    const row = document.querySelector('[data-slot="passage-row"]');
    expect(narrow(row)).toContain("grid-cols-[minmax(0,1fr)_auto]");
    // Time, then text, then actions in the document (the reading order is unchanged) ...
    const [time, text, actions] = Array.from(row?.children ?? []);
    expect(time.textContent).toContain("1:15");
    expect(text.textContent).toContain("Good morning");
    expect(actions.getAttribute("data-slot")).toBe("passage-actions");
    // ... and the grid puts the text on the second row across both columns.
    expect(narrow(text)).toEqual(
      expect.arrayContaining(["col-span-2", "row-start-2"])
    );
    expect(narrow(actions)).toEqual(
      expect.arrayContaining(["col-start-2", "row-start-1"])
    );
    expect(narrow(time)).toContain("flex");
  });

  it("shows the passage menu button all the time: no hover-only control, no opacity-0", () => {
    render(
      <PassageRow segment={SEGMENT} onSeek={vi.fn()} onCorrect={vi.fn()} />
    );
    const row = document.querySelector('[data-slot="passage-row"]') as Element;
    const trigger = screen.getByRole("button", {
      name: /^More for passage at /,
    });
    for (let el: Element | null = trigger; el; el = el.parentElement) {
      expect(el.className).not.toMatch(
        /opacity-0|invisible|group-hover|hidden/
      );
      if (el === row) break;
    }
    expect(row.className).not.toMatch(/opacity-0|group-hover/);
  });
});

describe("an announcement row (the time stacks above the line)", () => {
  it("is a column under 760 px", () => {
    render(
      <AnnouncementPassage
        segments={[announcements("run", 12, 3)]}
        onSeek={vi.fn()}
      />
    );
    const row = document.querySelector("[data-announcement-row]");
    expect(narrow(row)).toContain("flex-col");
  });
});

describe("the dictation editor's controls (no hover-only control on a touch screen)", () => {
  const TRANSCRIPT: SectionedTranscript = {
    background: [
      {
        speaker: "Judge",
        text: "The hearing starts now.",
        timestamp: "09:00",
        timestampMs: 1000,
      },
    ],
    evidence: [],
    facts: [],
  };
  const editor = (reflow?: boolean) =>
    render(
      <TranscriptEditor
        sectionedTranscript={TRANSCRIPT}
        activeSection="background"
        interimTargetSection={null}
        interimText=""
        isListening={false}
        onTranscriptUpdate={vi.fn()}
        reflow={reflow}
      />
    );
  const deleteButton = () =>
    screen.getByRole("button", {
      name: /^(Delete message|Click again to delete)/,
    });

  it("keeps the legacy output with no prop: the delete button shows on hover or focus only", () => {
    editor();
    expect(deleteButton().className).toContain("opacity-0");
    expect(deleteButton().className).toContain(
      "group-hover/message:opacity-100"
    );
  });

  it("shows the delete button all the time with reflow", () => {
    editor(true);
    const button = deleteButton();
    expect(button.className).toContain("opacity-100");
    expect(button.className).not.toMatch(/(^|\s)opacity-0/);
    expect(button.className).toContain("size-9");
  });

  it("wraps a long unbroken word with reflow, so it cannot push the delete button off a narrow screen", () => {
    editor(true);
    const text = screen.getByRole("button", { name: /^Judge: The hearing/ });
    expect(text.className).toContain("min-w-0");
    expect(text.className).toContain("[overflow-wrap:anywhere]");
  });

  it("leaves the legacy message button as it was", () => {
    editor();
    const text = screen.getByRole("button", { name: /^Judge: The hearing/ });
    expect(text.className).not.toContain("overflow-wrap");
  });
});

describe("the Details form (one column)", () => {
  const template = {
    id: "t1",
    name: "Judgment",
    service: null,
    fields: [
      {
        tag: "Reference",
        label: "Case number",
        type: "text",
        required: true,
        options: [],
      },
    ],
  } as unknown as ComponentProps<typeof TemplateForm>["templates"][number];
  const form = (variant?: "legacy" | "workspace") =>
    render(
      <TemplateForm
        variant={variant}
        templates={[template]}
        templateId="t1"
        onTemplateChange={() => undefined}
        values={{ Reference: "PA/1" }}
        onValuesChange={() => undefined}
        errors={{}}
        onClear={() => undefined}
      />
    );
  const headingRow = () =>
    screen.getByRole("heading", { name: "Hearing details" }).parentElement;

  it("lets the heading and Clear answers wrap in the workspace, so a 320 px screen never scrolls sideways", () => {
    form("workspace");
    expect(headingRow()?.className).toContain("flex-wrap");
    // The questions are one per row at 760 px and below, two a row above it (workspace-18,
    // prototype form-grid), and a cell may shrink rather than widen the page.
    expect(document.querySelector("form")?.className).toContain("space-y-6");
    const grid = document.querySelector("form [data-slot=details-grid]");
    expect(grid?.className).toContain("grid-cols-1");
    expect(grid?.className).toContain("min-[761px]:grid-cols-2");
    expect(grid?.className).toContain("[&>*]:min-w-0");
  });

  it("leaves the legacy form's output as it was", () => {
    form();
    expect(headingRow()?.className).not.toContain("flex-wrap");
  });

  describe("yes/no and legal-issue controls", () => {
    const withControls = {
      ...template,
      fields: [
        {
          tag: "Agreed",
          label: "Agreed",
          type: "yes_no",
          required: false,
          options: [],
        },
        {
          tag: "Issues",
          label: "Legal issues",
          type: "legal_issues",
          required: false,
          options: [{ value: "unfair", label: "Unfair dismissal" }],
        },
      ],
    } as unknown as typeof template;
    const controls = (variant?: "legacy" | "workspace") => {
      render(
        <TemplateForm
          variant={variant}
          templates={[withControls]}
          templateId="t1"
          onTemplateChange={() => undefined}
          values={{}}
          onValuesChange={() => undefined}
          errors={{}}
          onClear={() => undefined}
        />
      );
      return [
        screen.getByRole("radio", { name: "Yes" }),
        screen.getByRole("radio", { name: "No" }),
        screen.getByRole("checkbox", { name: "Unfair dismissal" }),
      ];
    };

    it("are 24 px in the workspace", () => {
      for (const control of controls("workspace")) {
        expect(control.className).toContain("size-6");
      }
    });

    it("keep their own size in the legacy form", () => {
      for (const control of controls()) {
        expect(control.className).not.toContain("size-6");
      }
    });
  });
});
