import type { Page } from "@playwright/test";
import { expect, test } from "../../e2e/support/preview-user";
import { openRecording } from "../../e2e/support/recordings";

/** Renames the `nth` section spoken by `from`. */
async function rename(
  page: Page,
  nth: number,
  from: string,
  to: string,
  choice: "Replace one" | "Replace all"
) {
  await page
    .getByRole("button", { name: `Rename speaker ${from}` })
    .nth(nth)
    .click();
  await page.getByLabel(`New name for ${from}`).fill(to);
  await page.getByRole("button", { name: choice, exact: true }).click();
  await expect(page.getByLabel(`New name for ${from}`)).toHaveCount(0);
}

async function speakers(page: Page) {
  return page
    .getByRole("button", { name: /^Rename speaker / })
    .evaluateAll((buttons) =>
      buttons.map((b) =>
        b.getAttribute("aria-label")?.replace("Rename speaker ", "")
      )
    );
}

test.describe("Speaker rename", () => {
  // The transcript has two sections, one per speaker. Giving the second section the
  // first speaker's name makes a speaker who speaks twice, to rename in one place or both.
  test("replace one renames a section, replace all renames the speaker everywhere", async ({
    page,
  }) => {
    await openRecording(page, "speaker-rename");
    const [first, second] = await speakers(page);
    expect(first).not.toEqual(second);

    await rename(page, 0, second as string, first as string, "Replace one");
    await page.reload();
    await expect.poll(() => speakers(page)).toEqual([first, first]);

    await rename(page, 0, first as string, "Appellant", "Replace all");
    await page.reload();
    await expect.poll(() => speakers(page)).toEqual(["Appellant", "Appellant"]);

    await rename(page, 0, "Appellant", "Judge Patel", "Replace one");
    await page.reload();
    await expect
      .poll(() => speakers(page))
      .toEqual(["Judge Patel", "Appellant"]);
  });
});
