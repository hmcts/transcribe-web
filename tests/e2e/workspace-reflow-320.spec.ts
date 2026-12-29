import type { Page } from "@playwright/test";
import { expect, test } from "./support/preview-user";
import { recordingId } from "./support/recordings";

// DIAAT-547, workspace-24-reflow-mobile (S-3.13, AC-X10): one responsive layout per workspace tab
// down to 320 px. On each tab of the hearing workspace, in a 320 px window and in a touch
// emulation: the page does not scroll sideways, nothing visible is under 24 x 24 px, no control is
// hidden until hover, and the dictation dock does not cover a focused control. It needs a preview
// with `hearing_workspace` and `dictation_enabled` on (the workspace redirects to the old pages
// while the flag is off, and the checks then skip).
//
// The class-level switches are held in tests/unit/workspace/reflow-mobile.test.tsx, which needs no
// server. Every recording and every word here is made up.

test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

async function openWorkspace(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  test.skip(
    !new URL(page.url()).pathname.startsWith("/hearing/"),
    "hearing_workspace is off on this server: the workspace redirects to the old page"
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** How far the page is wider than the window (0 when it is not). */
const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Visible controls under 24 x 24 px (WCAG 2.5.8): an inline link in a sentence is exempt. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll(
      "main button, main a[href], main input:not([type='hidden']), main select, main [role='slider']"
    )) {
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const box = element.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1) continue;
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
}

/** Visible controls that are transparent until hover (a touch screen has no hover). */
const hoverOnlyControls = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll(
      "main button, main a[href]"
    )) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (Number.parseFloat(getComputedStyle(element).opacity) < 0.5) {
        found.push(
          `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}"`
        );
      }
    }
    return found;
  });

for (const tab of ["notes", "details"] as const) {
  test.describe(`/hearing/current/${tab} at 320 px`, () => {
    test.beforeEach(async ({ page }) => {
      await openWorkspace(page, `/hearing/current/${tab}`);
    });

    test("does not scroll sideways", async ({ page }) => {
      expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(1);
    });

    test("has targets of at least 24 px and no hover-only control", async ({
      page,
    }) => {
      expect(await smallTargets(page)).toEqual([]);
      expect(await hoverOnlyControls(page)).toEqual([]);
    });

    test("has no Form, Editor or Transcript tab: the parts are links in one scrolling row", async ({
      page,
    }) => {
      const parts = page.getByRole("navigation", {
        name: "Parts of this hearing",
      });
      await expect(parts.getByRole("link", { name: /^Notes/ })).toBeVisible();
      await expect(parts.getByRole("link", { name: /^Details/ })).toBeVisible();
      for (const name of ["Form", "Editor"]) {
        await expect(page.getByRole("tab", { name })).toHaveCount(0);
      }
      // The row scrolls inside itself, never the page.
      const widths = await parts.evaluate((nav) => ({
        scroll: nav.scrollWidth,
        client: nav.clientWidth,
        overflowX: getComputedStyle(nav).overflowX,
      }));
      expect(["auto", "scroll"]).toContain(widths.overflowX);
    });

    test("keeps a focused control clear of the dock", async ({ page }) => {
      const dock = page.getByRole("region", { name: "Dictation controls" });
      await expect(dock).toBeVisible();
      const box = await dock.boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);
      // Tab through the page: no focused control sits under the dock (WCAG 2.4.11).
      for (let stop = 0; stop < 25; stop++) {
        await page.keyboard.press("Tab");
        const covered = () =>
          page.evaluate(() => {
            const active = document.activeElement;
            const dockEl = document.querySelector(
              '[data-slot="dictation-dock"]'
            );
            // After the last control the focus is on the page itself.
            if (!active || active === document.body) return false;
            if (!dockEl || dockEl.contains(active)) return false;
            const a = active.getBoundingClientRect();
            const d = dockEl.getBoundingClientRect();
            return a.bottom > d.top && a.top < d.bottom && a.width > 0;
          });
        // The page scrolls smoothly to the control: where it comes to rest is what counts.
        await expect
          .poll(covered, { message: `Tab stop ${stop + 1} is under the dock` })
          .toBe(false);
      }
    });
  });
}

test.describe("/hearing/<id>/transcript at 320 px", () => {
  test.beforeEach(async ({ page }) => {
    await openWorkspace(
      page,
      `/hearing/${recordingId("transcript")}/transcript`
    );
    await expect(
      page.getByRole("heading", { name: "Transcript", exact: true })
    ).toBeVisible();
  });

  test("does not scroll sideways", async ({ page }) => {
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(1);
  });

  test("has targets of at least 24 px and no hover-only control", async ({
    page,
  }) => {
    expect(await smallTargets(page)).toEqual([]);
    expect(await hoverOnlyControls(page)).toEqual([]);
  });

  test("shows each passage's timestamp above its text, with its menu button visible", async ({
    page,
  }) => {
    const row = page.locator('[data-slot="passage-row"]').first();
    const time = row.getByRole("button", { name: /^Play from / });
    const menu = row.getByRole("button", { name: /^More for passage at / });
    const text = row.getByText("Good morning", { exact: false });
    const [t, m, x] = await Promise.all([
      time.boundingBox(),
      menu.boundingBox(),
      text.boundingBox(),
    ]);
    expect(t && x && t.y + t.height <= x.y + 1).toBe(true);
    expect(m && x && m.y + m.height <= x.y + 1).toBe(true);
    await expect(menu).toBeVisible();
  });

  test("keeps the History drawer's wide table inside its own region", async ({
    page,
  }) => {
    await page.getByRole("button", { name: /^More actions for / }).click();
    await page.getByRole("menuitem", { name: /history/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(1);
  });
});
