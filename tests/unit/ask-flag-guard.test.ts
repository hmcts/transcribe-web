// DIAAT-532 (D14, D15): the Ask flag stays off everywhere until the governance sign-off is recorded.
// The API holds the switch (`hearing_assistant`, default false) and refuses every Ask route while it is
// off. The web app must not have a second way to turn it on: no deploy-time default, and nothing in
// a chart, compose file, workflow or env file that sets it.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REDESIGN_FLAGS } from "@/lib/flags/redesign-flags";

const ROOT = process.cwd();

function filesUnder(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(join(ROOT, dir));
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const path = join(dir, name);
    return statSync(join(ROOT, path)).isDirectory() ? filesUnder(path) : [path];
  });
}

const SETS_IT_ON =
  /hearing_assistant["']?\s*[:=]\s*["']?(?:true|yes|on|1)["']?(?![\w-])|hearing_assistant["']?\s*\n\s*(?:-\s*)?value\s*:\s*["']?(?:true|yes|on|1)["']?(?![\w-])/i;

describe("the Ask flag has no way on in the web app's configuration", () => {
  const files = [
    ...filesUnder("charts"),
    ...filesUnder(".github"),
    ...readdirSync(ROOT).filter((name) =>
      /^(docker-compose.*\.ya?ml|Dockerfile.*|\.env.*|Jenkinsfile.*)$/.test(
        name
      )
    ),
  ];

  it("scans the files it should", () => {
    expect(files.some((f) => f.endsWith("values.yaml"))).toBe(true);
  });

  it("sets it in none of them", () => {
    const offenders = files.filter((f) =>
      SETS_IT_ON.test(readFileSync(join(ROOT, f), "utf8"))
    );
    expect(offenders).toEqual([]);
  });

  it("is not in the deploy-time preset of lib/env.ts nor the redesign flag names", () => {
    expect(readFileSync(join(ROOT, "lib/env.ts"), "utf8")).not.toMatch(
      /HEARING_ASSISTANT/i
    );
    expect(REDESIGN_FLAGS as readonly string[]).not.toContain(
      "hearing_assistant"
    );
  });

  it("the pattern catches the usual ways a file would switch it on", () => {
    for (const text of [
      "NEXT_PUBLIC_HEARING_ASSISTANT: true",
      "HEARING_ASSISTANT=true",
      'HEARING_ASSISTANT: "True"',
      '- name: HEARING_ASSISTANT\n  value: "true"',
    ])
      expect(SETS_IT_ON.test(text)).toBe(true);
    for (const text of [
      "HEARING_ASSISTANT: false",
      "HEARING_ASSISTANT:",
      "x: true",
    ])
      expect(SETS_IT_ON.test(text)).toBe(false);
  });
});
