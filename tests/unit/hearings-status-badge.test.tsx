import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  HEARING_STATUS_TONE,
  HearingStatusBadge,
  HearingStatusNotes,
} from "@/components/hearings/status-badge";
import {
  HEARING_STATUS_LABEL,
  HEARING_STATUS_ORDER,
} from "@/lib/hearings/status";

const CSS = readFileSync(
  path.join(process.cwd(), "components/hearings/status-badge.css"),
  "utf8"
);

const OLD_WORDS = [
  "Done",
  "To review",
  "Pending",
  "Processing",
  "Completed",
  "Failed",
];

describe("HearingStatusBadge", () => {
  it.each(HEARING_STATUS_ORDER)("shows the word for %s as text", (status) => {
    const { container } = render(<HearingStatusBadge status={status} />);
    const badge = container.firstElementChild as HTMLElement;
    expect(screen.getByText(HEARING_STATUS_LABEL[status])).toBeTruthy();
    // The accessible name is the status word, with the "Status:" lead-in.
    expect(badge.textContent).toBe(`Status: ${HEARING_STATUS_LABEL[status]}`);
    expect(badge.getAttribute("data-status")).toBe(status);
  });

  it("shows exactly the seven words and none of the old ones", () => {
    const words = HEARING_STATUS_ORDER.map((s) => HEARING_STATUS_LABEL[s]);
    expect(words).toEqual([
      "Draft",
      "Transcribing",
      "Needs review",
      "Drafting decision",
      "Ready to issue",
      "Issued",
      "Needs attention",
    ]);
    for (const status of HEARING_STATUS_ORDER) {
      const { container, unmount } = render(
        <HearingStatusBadge status={status} />
      );
      for (const old of OLD_WORDS) {
        expect(container.textContent).not.toContain(old);
      }
      unmount();
    }
  });

  it("keeps the dot decorative and never animates it", () => {
    for (const status of HEARING_STATUS_ORDER) {
      const { container, unmount } = render(
        <HearingStatusBadge status={status} />
      );
      const dot = container.querySelector('[data-slot="badge-dot"]');
      expect(dot?.getAttribute("aria-hidden")).toBe("true");
      expect(container.innerHTML).not.toMatch(/animate-|pulse/);
      unmount();
    }
    expect(CSS.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(
      /animation|@keyframes|pulse/
    );
  });

  it("gives the variants the prototype's tones", () => {
    expect(HEARING_STATUS_TONE).toEqual({
      draft: "neutral",
      transcribing: "blue",
      review: "amber",
      drafting: "blue",
      ready: "green",
      issued: "outline",
      attention: "red",
    });
  });

  it("falls back to Draft for a value outside the seven, never blank", () => {
    const { container } = render(
      <HearingStatusBadge status={"unknown" as never} />
    );
    expect(container.textContent).toBe("Status: Draft");
  });

  it("is the kit's StatusBadge, not a second implementation", () => {
    const { container } = render(<HearingStatusBadge status="ready" />);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.getAttribute("data-slot")).toBe("badge");
    expect(badge.querySelector(".sr-only")?.textContent).toBe("Status: ");
    expect(container.querySelector(".hn-badge")).toBeNull();
  });
});

describe("HearingStatusNotes", () => {
  it("renders nothing for no notes", () => {
    const { container } = render(<HearingStatusNotes notes={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows a progress note as plain text and a failure with an icon", () => {
    const { container } = render(
      <HearingStatusNotes
        notes={[
          { text: "2 of 3 days complete", tone: "neutral" },
          { text: "1 day failed", tone: "error" },
        ]}
      />
    );
    expect(screen.getByText("2 of 3 days complete")).toBeTruthy();
    expect(screen.getByText("1 day failed")).toBeTruthy();
    const notes = container.querySelectorAll(".hn-status-note");
    expect(notes[0].querySelector("svg")).toBeNull();
    expect(notes[1].querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
  });
});

describe("status-badge.css", () => {
  it("keeps a border under forced colours for the state icons (the badge border is the kit's)", () => {
    const block = CSS.slice(CSS.indexOf("@media (forced-colors: active)"));
    expect(block).toMatch(/\.hn-part\s*\{[^}]*border: 1px solid CanvasText/);
  });

  it("does not edit the shell's stylesheet or define unprefixed tokens", () => {
    for (const name of CSS.matchAll(/(--[a-z0-9-]+)\s*:/g)) {
      expect(name[1].startsWith("--hn-status-")).toBe(true);
    }
  });

  // 4.5:1 for the badge text on its background, in light and dark (AC-X11).
  function tokens(selector: string): Record<string, string> {
    const start = CSS.indexOf(`${selector} {`);
    const body = CSS.slice(start, CSS.indexOf("}", start));
    const out: Record<string, string> = {};
    for (const m of body.matchAll(
      /(--hn-status-[a-z0-9-]+):\s*(#[0-9a-f]{6})/g
    )) {
      out[m[1]] = m[2];
    }
    return out;
  }
  function luminance(hex: string): number {
    const channel = (i: number) => {
      const v = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
  }
  function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  const PAIRS: [string, string, string][] = [
    ["draft", "--hn-status-text-2", "--hn-status-surface-2"],
    ["blue", "--hn-status-accent-text", "--hn-status-accent-soft"],
    ["green", "--hn-status-success", "--hn-status-success-soft"],
    ["amber", "--hn-status-warning", "--hn-status-warning-soft"],
    ["red", "--hn-status-danger", "--hn-status-danger-soft"],
    // Outline badge and note text sit on the page surface.
    ["outline", "--hn-status-text-2", "--hn-status-surface"],
    ["note", "--hn-status-text-3", "--hn-status-surface"],
    ["error note", "--hn-status-danger", "--hn-status-surface"],
  ];

  for (const [mode, selector] of [
    ["light", ":root"],
    ["dark", ".dark"],
  ] as const) {
    it.each(PAIRS)(`${mode}: %s text is at least 4.5:1`, (_name, fg, bg) => {
      const t = tokens(selector);
      expect(t[fg]).toBeTruthy();
      expect(t[bg]).toBeTruthy();
      expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
    });
  }
});
