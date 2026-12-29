import { describe, expect, it } from "vitest";
import { accessValueFor } from "@/lib/access/permissions";
import {
  addRecordingHref,
  HEARINGS_HREF,
  NEW_HEARING_DICTATE_HREF,
  NEW_HEARING_HREF,
  NEW_HEARING_LATER_HREF,
  NEW_HEARING_RECORDING_HREF,
} from "@/lib/hearings/routes";
import {
  DECISIONS_HREF,
  DICTATION_HREF,
  HEARING_RECORDINGS_HREF,
} from "@/lib/navigation";
import { ROUTES, WORKSPACE_BASE } from "@/lib/routes";
import { homeFor } from "@/lib/shell/nav";
import { ME } from "../access-helpers";

// DIAAT-553: the one route table, as the coordinator confirmed it.

describe("ROUTES", () => {
  it("holds the confirmed table", () => {
    expect(ROUTES.home).toBe("/");
    expect(ROUTES.today).toBe("/today");
    expect(ROUTES.hearings).toBe("/hearings");
    expect(ROUTES.newHearing).toBe("/hearings/new");
    expect(ROUTES.addRecording).toBe("/hearings/add-recording");
    expect(ROUTES.yourDetails).toBe("/your-details");
    expect(ROUTES.yourAccess).toBe("/account");
    expect(ROUTES.help).toBe("/help");
    expect(ROUTES.cookies).toBe("/cookies");
    expect(ROUTES.privacy).toBe("/privacy");
    expect(ROUTES.accessibility).toBe("/accessibility");
    expect(ROUTES.signedOut).toBe("/signed-out");
    expect(ROUTES.manage).toBe("/manage");
  });

  it("keeps Today apart from the welcome page, and the hearings spec's name for Add a recording", () => {
    expect(ROUTES.today).not.toBe(ROUTES.home);
    expect(ROUTES.newHearingRecording).toBe(ROUTES.addRecording);
  });

  it("holds the two New hearing start addresses, which the hearings routes alias", () => {
    expect(ROUTES.newHearingDictate).toBe("/hearings/new/dictate");
    expect(ROUTES.newHearingLater).toBe("/hearings/new/later");
    expect(NEW_HEARING_DICTATE_HREF).toBe(ROUTES.newHearingDictate);
    expect(NEW_HEARING_LATER_HREF).toBe(ROUTES.newHearingLater);
  });

  it("points the legacy entries at the live constants, not copies", () => {
    expect(ROUTES.admin).toBe("/admin");
    expect(ROUTES.decisions).toBe(DECISIONS_HREF);
    expect(ROUTES.recordings).toBe(HEARING_RECORDINGS_HREF);
    expect(ROUTES.dictate).toBe(DICTATION_HREF);
    expect(ROUTES.dictate).toBe("/record?mode=mic");
  });

  it("is read by the hearings routes, so there is one value", () => {
    expect(HEARINGS_HREF).toBe(ROUTES.hearings);
    expect(NEW_HEARING_HREF).toBe(ROUTES.newHearing);
    expect(NEW_HEARING_RECORDING_HREF).toBe(ROUTES.addRecording);
    expect(addRecordingHref()).toBe(ROUTES.addRecording);
  });

  it("never gives two areas the same address", () => {
    const fixed = [
      ROUTES.home,
      ROUTES.today,
      ROUTES.hearings,
      ROUTES.newHearing,
      ROUTES.addRecording,
      ROUTES.yourDetails,
      ROUTES.yourAccess,
      ROUTES.help,
      ROUTES.cookies,
      ROUTES.privacy,
      ROUTES.accessibility,
      ROUTES.signedOut,
      ROUTES.manage,
      ROUTES.admin,
      ROUTES.decisions,
      ROUTES.recordings,
      ROUTES.dictate,
    ];
    expect(new Set(fixed).size).toBe(fixed.length);
  });
});

describe("the workspace builders", () => {
  it("builds /hearing/<id>/<tab>, the transcript by default", () => {
    expect(ROUTES.workspace("h1")).toBe("/hearing/h1/transcript");
    expect(ROUTES.workspace("h1", "notes")).toBe("/hearing/h1/notes");
    expect(ROUTES.workspace("h1", "decision")).toBe("/hearing/h1/decision");
    expect(ROUTES.workspace("h1", "details")).toBe("/hearing/h1/details");
  });

  it("builds a notes section under notes, and ignores a section on any other tab", () => {
    expect(ROUTES.workspace("h1", "notes", "background")).toBe(
      "/hearing/h1/notes/background"
    );
    expect(ROUTES.workspace("h1", "transcript", "background")).toBe(
      "/hearing/h1/transcript"
    );
  });

  it("encodes an id so it cannot add a path part or a query", () => {
    expect(ROUTES.workspace("a/b?c#d")).toBe(
      "/hearing/a%2Fb%3Fc%23d/transcript"
    );
    expect(ROUTES.workspace("a b", "notes", "x/y")).toBe(
      "/hearing/a%20b/notes/x%2Fy"
    );
  });

  it("builds the one live dictation draft under singular /hearing, never /hearings", () => {
    expect(ROUTES.workspaceCurrent()).toBe("/hearing/current/transcript");
    expect(ROUTES.workspaceCurrent("notes")).toBe("/hearing/current/notes");
    expect(ROUTES.workspaceCurrent().startsWith(`${ROUTES.hearings}/`)).toBe(
      false
    );
    expect(WORKSPACE_BASE).toBe("/hearing");
  });
});

describe("addRecordingFor", () => {
  it("is the bare page, or the page with the hearing it adds a day to", () => {
    expect(ROUTES.addRecordingFor()).toBe("/hearings/add-recording");
    expect(ROUTES.addRecordingFor("h 1")).toBe(
      "/hearings/add-recording?hearing=h%201"
    );
  });

  it("is not the orphan /upload", () => {
    expect(ROUTES.addRecordingFor("h1").startsWith("/upload")).toBe(false);
  });
});

describe("homeFor (551a)", () => {
  const home = (
    persona: (typeof ME)[keyof typeof ME],
    flags: string[] = []
  ) => {
    const { can, assignments } = accessValueFor(persona);
    return homeFor({ can, assignments, flag: (name) => flags.includes(name) });
  };

  it("sends anyone who can dictate or own recordings to / while Today is off", () => {
    expect(home(ME.judge)).toBe("/");
    expect(home(ME.multiAsJudge)).toBe("/");
    expect(home(ME.manyJurisdictions)).toBe("/");
    expect(home(ME.judge, ["redesign_manage"])).toBe("/");
  });

  it("sends anyone who can dictate or own recordings to /today when Today is on", () => {
    expect(home(ME.judge, ["redesign_today"])).toBe("/today");
    expect(home(ME.multiAsJudge, ["redesign_today"])).toBe("/today");
    expect(home(ME.manyJurisdictions, ["redesign_today"])).toBe("/today");
    expect(home(ME.judge, ["redesign_manage", "redesign_today"])).toBe(
      "/today"
    );
  });

  it("sends an administrator to /admin, or /manage when Manage is on", () => {
    for (const persona of [
      ME.legalTextManager,
      ME.jurisdictionAdministrator,
      ME.jurisdictionSuperAdministrator,
      ME.sysadminOnly,
      ME.multiAsAdministrator,
    ]) {
      expect(home(persona)).toBe("/admin");
      expect(home(persona, ["redesign_manage"])).toBe("/manage");
    }
  });

  it("prefers Today over Manage for someone who can do both", () => {
    expect(
      homeFor({
        can: () => true,
        assignments: [],
        flag: () => true,
      })
    ).toBe("/today");
  });

  it("sends someone with assignments but nothing to do to Your access", () => {
    const can = () => false;
    expect(
      homeFor({
        can,
        assignments: ME.judge.assignments,
        flag: () => false,
      })
    ).toBe("/account");
  });

  it("leaves a person with nothing at / (the no-access screen shows in place)", () => {
    expect(home(ME.noAccess)).toBe("/");
  });

  it("does not read a role name: the answer follows the permissions", () => {
    const { assignments } = accessValueFor(ME.judge);
    const asAdmin = accessValueFor(ME.jurisdictionAdministrator).can;
    expect(homeFor({ can: asAdmin, assignments, flag: () => false })).toBe(
      "/admin"
    );
  });
});
