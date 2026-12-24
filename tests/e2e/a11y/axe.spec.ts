import { expect, test } from "@playwright/test";
import { A11Y_EXCEPTIONS } from "../../a11y/exceptions";
import { A11Y_ROUTES, a11yPath } from "../../a11y/routes";
import {
  applyExceptions,
  baselineKey,
  compareToBaseline,
  describeViolations,
  SCHEMES,
  SIZES,
  strayedFrom,
  violationCount,
} from "../../a11y/scan-rules";
import {
  AXE_MISSING,
  AXE_REQUIRED,
  type AxeBuilderConstructor,
  loadAxeBuilder,
  readBaseline,
  recordBaseline,
  SIGNED_OUT_NEEDS_LOGIN,
  SIGNED_OUT_SERVED,
  scan,
  seedPage,
  signInAs,
  UPDATE_BASELINE,
  visit,
} from "./support";

// yarn test:a11y:scan (DIAAT-566a, S-0.3, AC-X1): axe over every route in
// tests/a11y/routes.ts, light and dark, at 1280x800 and 320x640, with
// wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa.
//
// The server under test must run with the redesign on (NEXT_PUBLIC_REDESIGN=true,
// which turns on every page of the redesign; there is no variable for one page),
// and with seeded personas (NEXT_PUBLIC_DEV_LOGIN=true) or as a preview.
//
// strict routes: no violations once tests/a11y/exceptions.ts is applied.
// ratchet routes: no more than tests/a11y/legacy-baseline.json records for
// route|scheme|width. A11Y_UPDATE_BASELINE=1 writes the file.
//
// @axe-core/playwright is not installed yet: without it every test here skips
// (AXE_MISSING), and with A11Y_REQUIRE_AXE=1 it fails instead, so the gate
// cannot be silently off.

let AxeBuilder: AxeBuilderConstructor | undefined;

test.beforeAll(async () => {
  AxeBuilder = await loadAxeBuilder();
});

test.beforeEach(() => {
  if (AxeBuilder) return;
  if (AXE_REQUIRED) {
    throw new Error(`A11Y_REQUIRE_AXE=1 and ${AXE_MISSING}`);
  }
  test.skip(true, AXE_MISSING);
});

for (const scheme of SCHEMES) {
  for (const size of SIZES) {
    test.describe(`${scheme}, ${size.width}px`, () => {
      test.use({ colorScheme: scheme, viewport: size });

      for (const entry of A11Y_ROUTES) {
        test(`${entry.route}${entry.seed ? ` with ${entry.seed}` : ""} as ${entry.persona} (${entry.status})`, async ({
          page,
        }) => {
          if (entry.persona === "signed-out") {
            test.skip(!SIGNED_OUT_SERVED, SIGNED_OUT_NEEDS_LOGIN);
          }
          const cannot = await signInAs(page, entry.persona);
          test.skip(cannot !== undefined, cannot);

          if (entry.seed) await seedPage(page, entry.seed);
          await visit(page, a11yPath(entry));
          if (entry.stays) {
            expect(strayedFrom(page.url(), a11yPath(entry)), "stays").toBe("");
          }
          const found = applyExceptions(
            // Checked in beforeEach: never undefined here.
            await scan(page, AxeBuilder as AxeBuilderConstructor),
            entry.route,
            A11Y_EXCEPTIONS
          );

          if (entry.status === "strict") {
            expect(found, describeViolations(found)).toEqual([]);
            return;
          }
          const key = baselineKey(entry.route, scheme, size.width);
          const count = violationCount(found);
          if (UPDATE_BASELINE) {
            recordBaseline(key, count);
            return;
          }
          const result = compareToBaseline(key, count, readBaseline());
          expect(
            result.ok,
            `${result.message}\n${describeViolations(found)}`
          ).toBe(true);
        });
      }
    });
  }
}
