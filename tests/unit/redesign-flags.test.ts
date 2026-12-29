import { afterEach, describe, expect, it, vi } from "vitest";
import { getEnv } from "@/lib/env";
import {
  REDESIGN_FLAG,
  REDESIGN_FLAGS,
  REDESIGN_PAGES,
  redesignDefault,
  SIGN_OFF_FLAGS,
  setRedesignRootClass,
} from "@/lib/flags/redesign-flags";
import { resolveNamedFlag } from "@/lib/flags/runtime-flags";

// DIAAT-547 (D18): the deploy-time defaults of the redesign flags. One switch, NEXT_PUBLIC_REDESIGN; the
// nine pages follow it; each of the six that need a sign-off is its own variable AND the redesign.

afterEach(() => {
  vi.unstubAllEnvs();
  document.documentElement.className = "";
});

const OLDER = [
  "dictation_enabled",
  "async_upload_preparation",
  "long_recordings_enabled",
  "multi_day_hearings",
  "transcript_announcements",
  "feedback_reports",
  "not_a_flag",
];
// The per-page variables that no longer exist: setting one must change nothing.
const REMOVED_VARIABLES = [
  "NEXT_PUBLIC_REDESIGN_SHELL",
  "NEXT_PUBLIC_REDESIGN_FRONT_DOOR",
  "NEXT_PUBLIC_REDESIGN_HEARINGS",
  "NEXT_PUBLIC_REDESIGN_TODAY",
  "NEXT_PUBLIC_REDESIGN_ADD_RECORDING",
  "NEXT_PUBLIC_REDESIGN_NEW_HEARING",
  "NEXT_PUBLIC_REDESIGN_MANAGE",
  "NEXT_PUBLIC_HEARING_WORKSPACE",
  "NEXT_PUBLIC_TEMPLATES_REDESIGN",
] as const;

describe("the sets", () => {
  it("are the redesign switch, the nine pages and the six that need a sign-off, each name once", () => {
    expect(REDESIGN_FLAG).toBe("redesign");
    expect(REDESIGN_PAGES).toHaveLength(9);
    expect(SIGN_OFF_FLAGS).toHaveLength(6);
    expect(new Set([...REDESIGN_PAGES, ...SIGN_OFF_FLAGS]).size).toBe(15);
    expect(REDESIGN_PAGES).not.toContain(REDESIGN_FLAG);
    for (const name of [...REDESIGN_PAGES, ...SIGN_OFF_FLAGS])
      expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
  });

  it("REDESIGN_FLAGS (the typo guard) names only flags of the 15", () => {
    for (const name of REDESIGN_FLAGS)
      expect([...REDESIGN_PAGES, ...SIGN_OFF_FLAGS]).toContain(name);
  });
});

describe("redesignDefault", () => {
  it("is false for every name when nothing is set", () => {
    for (const name of [
      ...REDESIGN_PAGES,
      ...SIGN_OFF_FLAGS,
      ...OLDER,
      REDESIGN_FLAG,
    ])
      expect(redesignDefault(name)).toBe(false);
  });

  it("the redesign's own default is NEXT_PUBLIC_REDESIGN, true in any case and false for any other value", () => {
    for (const value of ["true", "TRUE", "True"]) {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", value);
      expect(redesignDefault("redesign")).toBe(true);
    }
    for (const value of ["", "false", "1", "yes", "on", " true"]) {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", value);
      expect(redesignDefault("redesign")).toBe(false);
      for (const name of REDESIGN_PAGES)
        expect(redesignDefault(name)).toBe(false);
    }
  });

  it("with NEXT_PUBLIC_REDESIGN true the nine pages default on and nothing else does", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    for (const name of REDESIGN_PAGES) expect(redesignDefault(name)).toBe(true);
    for (const name of [...SIGN_OFF_FLAGS, ...OLDER])
      expect(redesignDefault(name)).toBe(false);
  });

  it("the nine follow NEXT_PUBLIC_REDESIGN only: the old per-page variables do nothing", () => {
    for (const key of REMOVED_VARIABLES) vi.stubEnv(key, "true");
    for (const name of REDESIGN_PAGES)
      expect(redesignDefault(name)).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
    for (const name of REDESIGN_PAGES)
      expect(redesignDefault(name)).toBe(false);
  });

  it("each of the seven is its own NEXT_PUBLIC_<NAME> AND NEXT_PUBLIC_REDESIGN", () => {
    for (const name of SIGN_OFF_FLAGS) {
      const key = `NEXT_PUBLIC_${name.toUpperCase()}` as const;
      vi.unstubAllEnvs();
      expect(redesignDefault(name)).toBe(false);
      vi.stubEnv(key, "true");
      expect(redesignDefault(name)).toBe(false); // its variable without the redesign
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      expect(redesignDefault(name)).toBe(true); // both
      vi.stubEnv(key, "false");
      expect(redesignDefault(name)).toBe(false); // the redesign without its variable
    }
  });

  it("with the redesign on and one of the seven's variables set, the others stay off", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    expect(redesignDefault("decision_tab")).toBe(true);
    for (const name of SIGN_OFF_FLAGS.filter((n) => n !== "decision_tab"))
      expect(redesignDefault(name)).toBe(false);
  });

  it("a name that is none of the 16 is its own NEXT_PUBLIC_<NAME> alone", () => {
    vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "true");
    expect(redesignDefault("dictation_enabled")).toBe(true);
    expect(redesignDefault("multi_day_hearings")).toBe(false);
  });

  it("reads window.__ENV first, as a deployed build does", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
    (window as unknown as { __ENV?: Record<string, string> }).__ENV = {
      NEXT_PUBLIC_REDESIGN: "true",
    };
    try {
      expect(redesignDefault("redesign_front_door")).toBe(true);
    } finally {
      delete (window as unknown as { __ENV?: unknown }).__ENV;
    }
  });

  it("a value the API sends always wins over the build default", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "true");
    expect(
      resolveNamedFlag({ named: { redesign_shell: false } }, "redesign_shell")
    ).toBe(false);
    expect(
      resolveNamedFlag({ named: { decision_tab: false } }, "decision_tab")
    ).toBe(false);
    // the API did not send it: the build default
    expect(resolveNamedFlag({ named: {} }, "redesign_shell")).toBe(true);
    expect(resolveNamedFlag({ named: {} }, "decision_tab")).toBe(true);
    expect(resolveNamedFlag(null, "redesign_shell")).toBe(true);
    vi.unstubAllEnvs();
    expect(
      resolveNamedFlag({ named: { redesign_shell: true } }, "redesign_shell")
    ).toBe(true);
  });
});

describe("the preset in lib/env.ts", () => {
  it("has no line for a removed per-page variable and one for each that is kept", async () => {
    // The preset is read when the module loads. Next.js inlines only literal process.env.NEXT_PUBLIC_*
    // references into browser code, so a kept variable needs its literal line; a removed one must not have one.
    const kept = [
      "NEXT_PUBLIC_REDESIGN",
      "NEXT_PUBLIC_UNION_ROLES",
      "NEXT_PUBLIC_DECISION_TAB",
      "NEXT_PUBLIC_HEARING_RECORDS",
      "NEXT_PUBLIC_TRANSCRIPT_EXPORT",
      "NEXT_PUBLIC_TEMPLATE_VERSIONING",
    ] as const;
    for (const key of kept) {
      vi.resetModules();
      vi.stubEnv(key, "true");
      const fresh = await import("@/lib/env");
      vi.unstubAllEnvs();
      expect(process.env[key], key).toBeUndefined();
      expect(fresh.getEnv(key), key).toBe("true");
    }
    for (const key of REMOVED_VARIABLES) {
      vi.resetModules();
      vi.stubEnv(key, "true");
      const fresh = await import("@/lib/env");
      vi.unstubAllEnvs();
      expect(fresh.getEnv(key), key).toBeUndefined();
    }
    expect(getEnv("NEXT_PUBLIC_REDESIGN")).toBeUndefined();
  });
});

describe("setRedesignRootClass", () => {
  it("sets and removes bn on <html> and leaves other classes alone", () => {
    document.documentElement.className = "scroll-smooth dark";
    setRedesignRootClass(true);
    expect(document.documentElement.classList.contains("bn")).toBe(true);
    setRedesignRootClass(true);
    expect(document.documentElement.className).toBe("scroll-smooth dark bn");
    setRedesignRootClass(false);
    expect(document.documentElement.className).toBe("scroll-smooth dark");
  });
});
