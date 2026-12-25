import { describe, expect, it } from "vitest";
import { switchFailedMessage as liveMessage } from "@/components/access/context-switcher";
import {
  jurisdictionCards,
  pairAfterChoosingJurisdiction,
  switcherParts,
} from "@/lib/access/choices";
import { JurisdictionSwitchError } from "@/lib/jurisdiction-switch";
import {
  BLOCK_MESSAGES,
  stepMessage,
  switchBlockFor,
  switchFailedMessage,
} from "@/lib/shell/switch-reasons";
import { ME } from "../access-helpers";

// shell-16-switcher-role: the words for a refused switch, and the pure rules the header controls use.

const STEPS = [
  "save",
  "switch",
  "busy",
  "restore_pending",
  "unsaved_changes",
  "recording",
  "dictating",
] as const;

describe("switch reasons", () => {
  it("gives the live words for each of the six guard steps and the screen recording", () => {
    expect(stepMessage("busy", "X")).toBe(
      "Wait for what you are submitting, uploading or saving to finish, then switch."
    );
    expect(stepMessage("unsaved_changes", "X")).toBe(
      "Save or discard your changes, then switch."
    );
    expect(stepMessage("recording", "X")).toBe(
      "Stop or discard your screen recording, then switch."
    );
    // A recording under way whose judge chose to keep it (the dictation dock, DIAAT-547).
    expect(stepMessage("dictating", "X")).toBe("Pause dictation, then switch.");
    expect(stepMessage("restore_pending", "X")).toBe(
      "Restore or discard the unsaved work found from earlier, then switch."
    );
    expect(stepMessage("switch", "Employment Tribunal: Judge")).toBe(
      "Your work is saved, but the change did not work, so you are still working in Employment Tribunal: Judge. Try again."
    );
    expect(stepMessage("save", "Employment Tribunal: Judge")).toBe(
      "Your work could not be saved, so you are still working in Employment Tribunal: Judge. Try again."
    );
  });

  it("is what the live header's switchFailedMessage says, so the two headers never disagree", () => {
    for (const step of STEPS) {
      const error = new JurisdictionSwitchError(step);
      expect(liveMessage(error, "Here")).toBe(
        switchFailedMessage(error, "Here")
      );
    }
    expect(liveMessage(new Error("boom"), "Here")).toBe(
      switchFailedMessage(new Error("boom"), "Here")
    );
  });

  it("treats anything that is not a guard refusal as a failed save", () => {
    expect(switchFailedMessage(new Error("boom"), "Here")).toBe(
      stepMessage("save", "Here")
    );
    expect(switchFailedMessage(undefined, "Here")).toBe(
      stepMessage("save", "Here")
    );
  });

  it("names the action for the two reasons the header shows up front", () => {
    expect(BLOCK_MESSAGES.dictation_live).toBe("Pause dictation, then switch.");
    expect(BLOCK_MESSAGES.busy_upload).toBe(stepMessage("busy", ""));
  });
});

describe("switchBlockFor", () => {
  const idle = {
    isRecording: false,
    selectedRecordingMode: null,
    isProcessingTranscription: false,
  };
  it("is null when nothing is happening", () => {
    expect(switchBlockFor(idle)).toBeNull();
  });
  it("is a live dictation while recording or while a mode is chosen", () => {
    expect(switchBlockFor({ ...idle, isRecording: true })).toBe(
      "dictation_live"
    );
    expect(switchBlockFor({ ...idle, selectedRecordingMode: "mic" })).toBe(
      "dictation_live"
    );
  });
  it("is an upload being processed, and a live dictation wins over it", () => {
    expect(switchBlockFor({ ...idle, isProcessingTranscription: true })).toBe(
      "busy_upload"
    );
    expect(
      switchBlockFor({
        ...idle,
        isRecording: true,
        isProcessingTranscription: true,
      })
    ).toBe("dictation_live");
  });
});

describe("pairAfterChoosingJurisdiction", () => {
  const cards = jurisdictionCards(ME.manyJurisdictions.assignments);
  it("keeps the role when it is held there, else takes the first role there", () => {
    expect(pairAfterChoosingJurisdiction(cards, "IAC", "Judge")?.role).toBe(
      "Judge"
    );
    expect(pairAfterChoosingJurisdiction(cards, "SSCS", "Judge")?.role).toBe(
      "JurisdictionAdministrator"
    );
    expect(
      pairAfterChoosingJurisdiction(cards, "ET", "LegalTextManager")?.role
    ).toBe("LegalTextManager");
  });
  it("picks the global pair for the All jurisdictions key", () => {
    const pair = pairAfterChoosingJurisdiction(cards, "-", "Judge");
    expect(pair?.jurisdiction).toBeNull();
    expect(pair?.role).toBe("JurisdictionSuperAdministrator");
  });
  it("is null where the user holds nothing (the web never invents a pair)", () => {
    expect(pairAfterChoosingJurisdiction(cards, "XX", "Judge")).toBeNull();
  });
});

describe("switcherParts", () => {
  const parts = (me: (typeof ME)[keyof typeof ME]) =>
    switcherParts(me.assignments, me.active);
  it("shows neither control for one jurisdiction and one role", () => {
    const p = parts(ME.judge);
    expect([p.showJurisdiction, p.showRole]).toEqual([false, false]);
  });
  it("shows the role control, not the jurisdiction control, for several roles in one jurisdiction", () => {
    const p = switcherParts(
      [
        {
          jurisdiction: ME.judge.assignments[0]?.jurisdiction ?? null,
          role: "Judge",
        },
        {
          jurisdiction: ME.judge.assignments[0]?.jurisdiction ?? null,
          role: "LegalTextManager",
        },
      ],
      ME.judge.active
    );
    expect([p.showJurisdiction, p.showRole]).toEqual([false, true]);
  });
  it("shows the jurisdiction control for two jurisdictions, or one plus a global role", () => {
    expect(parts(ME.multiAsAdministrator).showJurisdiction).toBe(true);
    expect(parts(ME.sysadminMultiAsJudge).showJurisdiction).toBe(true);
  });
  it("shows the global roles under All jurisdictions", () => {
    const p = parts(ME.sysadminMultiAsSystem);
    expect(p.key).toBe("-");
    expect(p.roles.map((a) => a.role)).toEqual([
      "JurisdictionSuperAdministrator",
      "SystemAdministrator",
    ]);
    expect(p.showRole).toBe(true);
  });
  it("shows nothing with no active pair", () => {
    const p = switcherParts(ME.judge.assignments, null);
    expect([p.showJurisdiction, p.showRole]).toEqual([false, false]);
  });
});
