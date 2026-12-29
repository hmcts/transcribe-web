import { expect, test } from "@playwright/test";
import { A11Y_ROUTES, a11yPath } from "../../a11y/routes";
import {
  SIGNED_OUT_NEEDS_LOGIN,
  SIGNED_OUT_SERVED,
  seedPage,
  signInAs,
  visit,
} from "./support";

// Keyboard and layout basics, one browser, no axe (so it runs without it).
// On each page: the first Tab stop is "Skip to main content" and Enter moves
// focus to #main-content; focus shows an outline of 3 px or more; no sideways
// scroll at 320 px; every visible button, link, input and select is 24x24 px or
// more (2.5.8); with prefers-reduced-motion: reduce nothing animates.
//
// strict routes fail on a problem. ratchet routes (live pages not yet through
// their redesign unit, with no skip link on most of them today) record it as a
// "basics" annotation in the report and pass; flipping a route to strict in
// tests/a11y/routes.ts holds it to these too.

/** The recording indicator is the one thing allowed to animate (AC-X12). */
const RECORDING_INDICATOR = "[data-recording-indicator]";
const FOCUS_STOPS = 5;

type Status = "strict" | "ratchet";

function report(
  status: Status,
  problem: string,
  annotate: (annotation: { type: string; description: string }) => void
): void {
  if (status === "strict") expect.soft(problem, "basics").toBe("");
  else if (problem) annotate({ type: "basics", description: problem });
}

for (const entry of A11Y_ROUTES) {
  test.describe(`${entry.route}${entry.seed ? ` with ${entry.seed}` : ""} as ${entry.persona} (${entry.status})`, () => {
    test.beforeEach(async ({ page }) => {
      if (entry.persona === "signed-out") {
        test.skip(!SIGNED_OUT_SERVED, SIGNED_OUT_NEEDS_LOGIN);
      }
      const cannot = await signInAs(page, entry.persona);
      test.skip(cannot !== undefined, cannot);
      if (entry.seed) await seedPage(page, entry.seed);
    });

    test("the first Tab stop skips to the main content", async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await visit(page, a11yPath(entry));
      await page.keyboard.press("Tab");
      const first = await page.evaluate(() => {
        const active = document.activeElement;
        return (active?.textContent ?? "").trim();
      });
      let problem = /^skip to main content$/i.test(first)
        ? ""
        : `the first Tab stop is "${first}", not "Skip to main content"`;
      if (!problem) {
        await page.keyboard.press("Enter");
        const landed = await page.evaluate(
          () => document.activeElement?.id === "main-content"
        );
        if (!landed)
          problem =
            "Enter on the skip link did not move focus to #main-content";
      }
      report(entry.status, problem, (a) => info.annotations.push(a));
    });

    test(`focus shows an outline of 3 px or more (first ${FOCUS_STOPS} stops)`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await visit(page, a11yPath(entry));
      const thin: string[] = [];
      for (let stop = 1; stop <= FOCUS_STOPS; stop++) {
        await page.keyboard.press("Tab");
        const outline = await page.evaluate(() => {
          const active = document.activeElement;
          if (!active || active === document.body) return null;
          const style = getComputedStyle(active);
          return {
            name: `${active.tagName.toLowerCase()} "${(active.textContent ?? "").trim().slice(0, 30)}"`,
            width: Number.parseFloat(style.outlineWidth),
            style: style.outlineStyle,
          };
        });
        if (!outline) break;
        if (outline.style === "none" || !(outline.width >= 3)) {
          thin.push(
            `${outline.name} (outline ${outline.style} ${outline.width}px)`
          );
        }
      }
      report(
        entry.status,
        thin.length ? `focus outline under 3 px: ${thin.join("; ")}` : "",
        (a) => info.annotations.push(a)
      );
    });

    test("does not scroll sideways at 320 px", async ({ page }, info) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await visit(page, a11yPath(entry));
      const sizes = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      report(
        entry.status,
        sizes.scroll <= sizes.inner + 1
          ? ""
          : `the page is ${sizes.scroll} px wide in a ${sizes.inner} px window`,
        (a) => info.annotations.push(a)
      );
    });

    test("every visible control is at least 24 by 24 px", async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await visit(page, a11yPath(entry));
      const small = await page.evaluate(() => {
        const found: string[] = [];
        for (const element of document.querySelectorAll(
          "button, a[href], input:not([type='hidden']), select"
        )) {
          const box = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          // Not drawn, or hidden for everyone but a screen reader (an unfocused skip link).
          if (style.visibility === "hidden" || style.display === "none")
            continue;
          if (box.width <= 1 && box.height <= 1) continue;
          // 2.5.8 exempts a link inline in a sentence: it sits in a paragraph or
          // list item with words of its own around it.
          if (element.tagName === "A") {
            const parent = element.parentElement;
            const inSentence =
              parent !== null &&
              ["P", "LI", "DD", "TD"].includes(parent.tagName) &&
              Array.from(parent.childNodes).some(
                (node) =>
                  node.nodeType === Node.TEXT_NODE &&
                  (node.textContent ?? "").trim() !== ""
              );
            if (inSentence) continue;
          }
          if (box.width < 24 || box.height < 24) {
            const name = (element.textContent ?? "").trim().slice(0, 30);
            found.push(
              `${element.tagName.toLowerCase()} "${name}" ${Math.round(box.width)}x${Math.round(box.height)}`
            );
          }
        }
        return found;
      });
      report(
        entry.status,
        small.length ? `under 24x24 px: ${small.join("; ")}` : "",
        (a) => info.annotations.push(a)
      );
    });

    test("nothing animates with reduced motion", async ({ page }, info) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1280, height: 800 });
      await visit(page, a11yPath(entry));
      const running = () =>
        page.evaluate((exempt) => {
          return document
            .getAnimations()
            .filter((animation) => animation.playState === "running")
            .filter((animation) => {
              const target = (animation.effect as KeyframeEffect | null)
                ?.target;
              return !(target instanceof Element && target.closest(exempt));
            })
            .map((animation) => {
              const target = (animation.effect as KeyframeEffect | null)
                ?.target;
              return target instanceof Element
                ? `${target.tagName.toLowerCase()}.${String(target.className).slice(0, 40)}`
                : "unknown";
            });
        }, RECORDING_INDICATOR);
      // A transition that is finishing is not an animation that never stops.
      let still: string[] = await running();
      for (let tries = 0; still.length > 0 && tries < 10; tries++) {
        await page.waitForTimeout(200);
        still = await running();
      }
      report(
        entry.status,
        still.length ? `still animating: ${still.join("; ")}` : "",
        (a) => info.annotations.push(a)
      );
    });
  });
}
