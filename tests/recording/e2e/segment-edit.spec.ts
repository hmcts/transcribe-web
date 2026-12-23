import { expect, test } from "../../e2e/support/preview-user";
import {
  openRecording,
  SECOND_SEGMENT,
  transcriptTextbox,
} from "../../e2e/support/recordings";

test.describe("Segment correction", () => {
  test("a typed correction replaces the segment's text, survives a reload and is kept in its history", async ({
    page,
  }) => {
    const corrected =
      "No audio of any kind was sent to Azure Speech for this job.";
    await openRecording(page, "segment-edit");

    await page.getByRole("button", { name: "Edit section" }).nth(1).click();
    const editor = transcriptTextbox(page);
    await expect(editor).toHaveValue(SECOND_SEGMENT);
    await editor.fill(corrected);
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(transcriptTextbox(page)).toHaveCount(0);
    await expect(page.getByText(corrected)).toBeVisible();
    await expect(page.getByText("Edited").first()).toBeVisible();

    await page.reload();
    await expect(page.getByText(corrected)).toBeVisible();
    await expect(page.getByText(SECOND_SEGMENT)).toHaveCount(0);

    await page
      .getByLabel(/view edit history/i)
      .first()
      .click();
    await expect(page.getByText(/change history/i).first()).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ hasText: SECOND_SEGMENT })
    ).toContainText(corrected);
  });
});
