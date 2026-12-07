import { expect, test } from "../../e2e/support/preview-user";
import { openRecording } from "../../e2e/support/recordings";

// Exercises the DIAAT-246 audio/transcript sync-highlight toggle, on a recording
// the setup uploaded. It only toggles a client-side preference (persisted in
// localStorage) — no server state is mutated.

test.describe("Audio/transcript sync-highlight toggle", () => {
  test("toggles the sync highlight and persists the choice across reloads", async ({
    page,
  }) => {
    await openRecording(page, "sync-highlight-toggle");

    // The transcript (and therefore the audio player bar) must have rendered.
    await expect(
      page.getByRole("heading", { name: "Transcript", exact: true })
    ).toBeVisible();

    const toggle = page.getByRole("button", {
      name: /highlight words with audio/i,
    });
    await expect(toggle).toBeVisible();

    // Defaults on.
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

    // Turning it off flips aria-pressed.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    // The choice persists across a reload (localStorage-backed).
    await page.reload();
    const toggleAfterReload = page.getByRole("button", {
      name: /highlight words with audio/i,
    });
    await expect(toggleAfterReload).toHaveAttribute("aria-pressed", "false");
  });
});
