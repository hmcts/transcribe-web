import { type Page, test as playwrightTest } from "@playwright/test";
import { AXE_REQUIRED, loadAxeBuilder, scan } from "./a11y/support";
import {
  AS_JURISDICTION_ADMINISTRATOR,
  AS_SUPER_ADMINISTRATOR,
  AS_SYSTEM_ADMINISTRATOR,
  expect,
  newBrowserSession,
  signInWorkingAs,
  test,
} from "./support/preview-user";

// DIAAT-547, manageother-30-parity-a11y-pack (S-0.4, AC-X1 to AC-X16, DIAAT-566b): the five Manage
// journeys of the spec, against a preview's own API with `redesign_manage` on. They were written
// to the pattern of the other journeys (tests/e2e/roles.spec.ts and hearings-add-recording.spec.ts).
// They pass against a production build and the API with ENVIRONMENT=preview on a developer's machine
// (23 Dec 2026, strict); they have not been run against a PR preview.
//
//   1. A jurisdiction administrator signs in, sees Manage, opens People, adds a person by email,
//      puts a role in the test group, removes a role with the named confirm. Keyboard only.
//   2. The approvals email link /admin?tab=approvals&request=<id> lands on the highlighted request;
//      Approve; the count beside Access requests goes down. Keyboard only. It needs a request from
//      another user: the preview user cannot decide their own (own_request), so it skips when the
//      queue is empty.
//   3. A super administrator adds a jurisdiction as a Draft, appoints an administrator, sets the
//      case reference name, signs it off and moves it to Live, then back to Test, and is asked.
//   4. A system administrator turns a flag off and on again, each time after the named confirm.
//   5. With `feedback_reports` on, Feedback opens from the header and the account menu, and focus
//      returns to the entry that opened it.
//
// Each page the journeys reach is looked at in light, dark and at 320 px (`looksRight`): one h1,
// no sideways scroll, and axe with the wcag2a to wcag22aa tags when it is installed (it is not a
// dependency yet: see decisions/shell-1-a11y-harness.md; with A11Y_REQUIRE_AXE=1 a missing axe fails).
//
// The journeys change data in the preview (a person, a test group entry, a jurisdiction, a
// flag): every value is made up and carries a time stamp, and the flag is put back.
//
// Journey 3 LEAVES A JURISDICTION BEHIND: E2E<six digits>, Live then Test, with an administrator
// and (when the API still asks for it) placeholder screen wording. The UI cannot delete a
// jurisdiction, so every run adds one to the preview; a preview is thrown away with its PR, but do
// not run this against a long-lived environment. Journey 1 leaves a pending person
// (e2e-manage-<time>@example.test) with no roles.
//
// OPT-IN: because they change data, these journeys are SKIPPED unless
// MANAGE_JOURNEYS=1 is set (the `journeys` project would otherwise pick this file up under
// `yarn test:functional` on every preview and write to it). The default run lists them as
// skipped and does not touch the target. Same reasoning as decision-21 (BD-2).
//
// MANAGE_JOURNEYS_STRICT=1 (the coordinator's run, together with MANAGE_JOURNEYS=1): a journey that would skip or drop a step for
// want of something on the server FAILS instead, so the run cannot be green without exercising
// the highlighted-request, Approve and badge path (2), the test group (1), the second
// administrator (3, needs E2E_SECOND_ADMIN_EMAIL: a made-up second user the preview has seeded),
// and the Manage and Feedback flags (all). Without it those paths skip, as the other journeys do.

/** The coordinator's run: a missing precondition is a failure, not a skip (see the header). */
const STRICT = process.env.MANAGE_JOURNEYS_STRICT === "1";

/** Skip the journey, or fail it when MANAGE_JOURNEYS_STRICT=1 and the thing it needs is missing. */
function skipUnlessStrict(missing: boolean, reason: string): void {
  if (!missing) return;
  if (STRICT) {
    throw new Error(
      `MANAGE_JOURNEYS_STRICT=1 and the journey cannot run: ${reason}`
    );
  }
  test.skip(true, reason);
}

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

/** A page in light, in dark, and at 320 px: one h1, no sideways scroll, and axe if it is there. */
async function looksRight(page: Page, what: string): Promise<void> {
  const AxeBuilder = await loadAxeBuilder();
  if (!AxeBuilder && AXE_REQUIRED) {
    throw new Error("axe is not installed and A11Y_REQUIRE_AXE=1");
  }
  const original = page.viewportSize();
  for (const [scheme, width] of [
    ["light", original?.width ?? 1280],
    ["dark", original?.width ?? 1280],
    ["light", 320],
  ] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: original?.height ?? 900 });
    await expect(
      page.locator("h1"),
      `${what}: one h1 in ${scheme} at ${width}`
    ).toHaveCount(1);
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(sideways, `${what}: sideways scroll in ${scheme} at ${width}`).toBe(
      0
    );
    if (AxeBuilder) {
      const violations = await scan(page, AxeBuilder);
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.length}`),
        `${what}: axe in ${scheme} at ${width}`
      ).toEqual([]);
    }
  }
  await page.emulateMedia({ colorScheme: null });
  if (original) await page.setViewportSize(original);
}

/** Manage is a 404 with `redesign_manage` off: the journeys have nothing to look at then. */
async function openManage(page: Page, path = "/manage"): Promise<void> {
  await page.goto(path);
  const heading = page.locator("h1").first();
  await heading.waitFor({ timeout: 15_000 }).catch(() => undefined);
  skipUnlessStrict(
    !new URL(page.url()).pathname.startsWith("/manage") ||
      (await page.getByText("This page could not be found").count()) > 0,
    "redesign_manage is off on this server: /manage is not a page"
  );
}

/** Focus a control and press Enter on it: the keyboard-only journeys never click. */
async function activate(
  target: ReturnType<Page["getByRole"]>,
  key = "Enter"
): Promise<void> {
  await target.focus();
  await expect(target).toBeFocused();
  await target.press(key);
}

playwrightTest.describe.configure({ mode: "serial" });

test.describe("Manage journeys (manageother-30)", () => {
  test.skip(
    process.env.MANAGE_JOURNEYS !== "1",
    "run on request: MANAGE_JOURNEYS=1, plus MANAGE_JOURNEYS_STRICT=1 for the coordinator's run"
  );

  // 1 ------------------------------------------------------------------------------------------
  test("1. a jurisdiction administrator opens People, adds a person by email, puts a role in the test group and removes it with the named confirm, by keyboard", async ({
    browser,
    baseURL,
  }) => {
    const page = await newBrowserSession(browser, baseURL);
    await signInWorkingAs(page, AS_JURISDICTION_ADMINISTRATOR);

    // Manage is in the header, and the Overview opens.
    await activate(page.getByRole("link", { name: /^Manage/ }).first());
    await expect(
      page.getByRole("heading", { level: 1, name: "Manage" })
    ).toBeVisible();
    await looksRight(page, "Overview");

    // People, from the sidebar.
    const sidebar = page.getByRole("navigation", { name: "Manage" });
    await activate(sidebar.getByRole("link", { name: "People" }));
    await expect(
      page.getByRole("heading", { level: 1, name: "People" })
    ).toBeVisible();
    await expect(page.getByRole("table")).toBeVisible();
    await looksRight(page, "People");

    // Add a person by email, with the Judge role, from the drawer.
    const email = `e2e-manage-${unique()}@example.test`;
    await activate(
      page.getByRole("button", { name: /Add a person or give roles/ })
    );
    const drawer = page.getByRole("dialog", {
      name: /Add a person or give roles/,
    });
    await expect(drawer).toBeVisible();
    await drawer.getByLabel("Sign-in email").focus();
    await page.keyboard.type(email);
    const judge = drawer.getByLabel("Judge", { exact: true });
    await judge.focus();
    await page.keyboard.press("Space");
    await expect(judge).toBeChecked();
    await activate(drawer.getByRole("button", { name: "Add", exact: true }));
    await expect(
      page.getByRole("status").filter({ hasText: `Added ${email}` })
    ).toBeVisible();
    await expect(drawer).toHaveCount(0);

    // The new row: a person who has not signed in yet, with a Judge chip.
    const row = page.getByRole("row", { name: new RegExp(email) });
    await expect(row.getByText("Not signed in yet")).toBeVisible();

    // The test group: a pressed toggle, switched with Space (only where the API says the role can).
    const testGroup = page.getByRole("button", {
      name: `Test group: Judge of ${email}`,
    });
    const offersTestGroup = (await testGroup.count()) > 0;
    if (offersTestGroup) {
      await activate(testGroup, "Space");
      await expect(testGroup).toHaveAttribute("aria-pressed", "true");
      await expect(row.getByText("Test group")).toBeVisible();
    } else {
      // An older API names no tester_roles and the page offers no control (parity risk 18):
      // that is fine on a rolling deploy, so it is an annotation, but a strict run must see the step.
      test.info().annotations.push({
        type: "skipped step",
        description:
          "the API names no tester_roles here, so no test group control is offered",
      });
      skipUnlessStrict(
        true,
        "the API names no tester_roles here, so the test group step cannot run"
      );
    }

    // Remove the role: the named confirm, Keep has focus, then Remove role.
    await activate(
      page.getByRole("button", { name: `Remove Judge from ${email}` })
    );
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toBeVisible();
    await expect(confirm.getByRole("button", { name: "Keep" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      confirm.getByRole("button", { name: "Remove role" })
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(
      // On the page; the toast has the same words for as long as it shows.
      page
        .locator("#main-content")
        .getByRole("status")
        .filter({ hasText: `Removed Judge from ${email}` })
    ).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await page.context().close();
  });

  // 2 ------------------------------------------------------------------------------------------
  test("2. the approvals email link lands on the highlighted request, Approve takes it off the queue and the count goes down, by keyboard", async ({
    browser,
    baseURL,
  }) => {
    const page = await newBrowserSession(browser, baseURL);
    await signInWorkingAs(page, AS_JURISDICTION_ADMINISTRATOR);

    // A request from someone else, if the preview has one (the preview user cannot decide their own).
    const queue = await page.request.get(
      "/api/admin/access-requests?status=pending"
    );
    expect(queue.status()).toBe(200);
    const waiting = (await queue.json()) as {
      id: string;
      requester: { email: string };
    }[];
    skipUnlessStrict(
      waiting.length === 0,
      "no access request is waiting: this journey needs one from another user (seed one on the preview)"
    );
    const target = waiting[0];

    // From a clean browser, the live link of the notification email.
    await page.goto(`/admin?tab=approvals&request=${target.id}`);
    await expect(page).toHaveURL(new RegExp(`/manage/requests/${target.id}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: "Access requests" })
    ).toBeVisible();
    const linked = page.getByRole("listitem", {
      name: "The request you opened from your email",
    });
    await expect(linked).toBeVisible();
    await expect(linked).toHaveAttribute("aria-current", "true");
    await looksRight(page, "Access request");

    // The count beside Access requests, before.
    const sidebar = page.getByRole("navigation", { name: "Manage" });
    const badge = sidebar.getByRole("img", { name: /\d+ waiting/ });
    const before = Number.parseInt(
      (await badge.getAttribute("aria-label")) ?? "0",
      10
    );
    expect(before).toBe(waiting.length);

    await activate(
      page.getByRole("button", {
        name: `Approve the request from ${target.requester.email}`,
      })
    );
    await expect(
      page.locator("[data-slot='requests-status']").filter({
        hasText: `Approved the request from ${target.requester.email}.`,
      })
    ).toBeVisible();
    // The count reads again: one fewer, or no badge at all when it was the last.
    if (before === 1) {
      await expect(badge).toHaveCount(0);
    } else {
      await expect(badge).toHaveAttribute(
        "aria-label",
        `${before - 1} waiting`
      );
    }
    await page.context().close();
  });

  // 3 ------------------------------------------------------------------------------------------
  test("3. a super administrator adds a Draft jurisdiction, appoints an administrator, names the case reference, signs it off to Live, and is asked before moving it back to Test", async ({
    browser,
    baseURL,
  }) => {
    const page = await newBrowserSession(browser, baseURL);
    await signInWorkingAs(page, AS_SUPER_ADMINISTRATOR);
    const code = `E2E${unique().slice(-6)}`;

    await openManage(page, "/manage/jurisdictions/new");
    await expect(
      page.getByRole("heading", { level: 1, name: /Add a jurisdiction/ })
    ).toBeVisible();
    await looksRight(page, "Add a jurisdiction");
    await page.getByLabel("Code", { exact: true }).fill(code);
    await page.getByLabel("Name", { exact: true }).fill(`E2E journey ${code}`);
    await page
      .getByRole("textbox", { name: /What a case reference is called/ })
      .fill("Appeal number");
    await page.getByRole("button", { name: "Add jurisdiction" }).click();

    // It opens on its Edit page, as a Draft (only its administrators see it).
    await expect(page).toHaveURL(new RegExp(`/manage/jurisdictions/${code}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(code) })
    ).toBeVisible();
    await looksRight(page, "Edit a jurisdiction");

    // Appoints an administrator. With E2E_SECOND_ADMIN_EMAIL (a made-up user the preview has
    // seeded) it is another person, by their sign-in email; without it the super administrator
    // appoints themself with the picker's own "Add me" (a strict run needs the second user).
    const secondAdmin = process.env.E2E_SECOND_ADMIN_EMAIL;
    skipUnlessStrict(
      !secondAdmin,
      "E2E_SECOND_ADMIN_EMAIL is not set: the journey would appoint the caller, not another administrator"
    );
    const administrators = page.getByRole("region", {
      name: `Administrators of ${code}`,
    });
    if (secondAdmin) {
      await administrators.getByLabel("Sign-in email").fill(secondAdmin);
      await administrators
        .getByRole("button", { name: "Add administrator" })
        .click();
      await expect(
        administrators.getByRole("status").filter({
          hasText: `${secondAdmin} is now an administrator`,
        })
      ).toBeVisible();
    } else {
      await page.getByRole("button", { name: "Add me" }).click();
      await expect(
        administrators.getByRole("status").filter({
          hasText: "You are now an administrator",
        })
      ).toBeVisible();
    }

    // The case reference name is in the form (typed on Add). Until the screens move, the API may
    // also name old screen wording that a jurisdiction needs before it leaves Draft: the page
    // offers exactly those in "Still required until the screens move"; fill only those, and only
    // when empty.
    const required = page.locator(
      "[data-slot='required-wording'] input:not([type]), [data-slot='required-wording'] input[type='text'], [data-slot='required-wording'] textarea"
    );
    for (let i = 0; i < (await required.count()); i += 1) {
      const field = required.nth(i);
      if ((await field.inputValue()) === "")
        await field.fill("E2E placeholder wording");
    }

    // Sign-off and Live.
    await page.getByRole("combobox", { name: "Who sees it" }).click();
    await page.getByRole("option", { name: "Live" }).click();
    await page
      .getByLabel("Service lead who signed it off")
      .fill("E2E Service Lead");
    await page.getByLabel("The service lead has signed this off").check();
    await page.getByRole("button", { name: "Save", exact: true }).click();

    // What the page shows after a save to Live: the status line (`${code} saved. It’s live.`,
    // lib/manage/jurisdiction-edit.ts savedMessage), the stage reading Live, and under it the
    // stored sign-off ("Signed off by <lead> on <date>.", lib/sign-off.ts signedOffText).
    await expect(page.locator("[data-slot='edit-status']")).toHaveText(
      `${code} saved. It’s live.`
    );
    await expect(
      page.getByRole("combobox", { name: "Who sees it" })
    ).toContainText("Live");
    await expect(
      page.getByText(/^Signed off by E2E Service Lead/)
    ).toBeVisible();

    // Back to Test: asked first, by name; Keep leaves it Live, Move to Test moves it.
    await page.getByRole("combobox", { name: "Who sees it" }).click();
    await page.getByRole("option", { name: "Test" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const ask = page.getByRole("alertdialog", {
      name: `Move ${code} to Test?`,
    });
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Move to Test" }).click();
    await expect(ask).toHaveCount(0);
    await expect(
      page.getByRole("combobox", { name: "Who sees it" })
    ).toContainText("Test");
    await page.context().close();
  });

  // 4 ------------------------------------------------------------------------------------------
  test("4. a system administrator turns a flag off and on again, each after the named confirm, and Cancel changes nothing", async ({
    browser,
    baseURL,
  }) => {
    const page = await newBrowserSession(browser, baseURL);
    await signInWorkingAs(page, AS_SYSTEM_ADMINISTRATOR);
    await openManage(page, "/manage/flags");
    await expect(
      page.getByRole("heading", { level: 1, name: "Feature flags" })
    ).toBeVisible();
    await looksRight(page, "Feature flags");

    // A flag that does nothing to the other journeys.
    const flag = page.getByRole("switch", {
      name: "Collapse court announcements",
    });
    await expect(flag).toBeVisible();
    const start = await flag.getAttribute("aria-checked");
    const turnsOff = start === "true";

    // Cancel: nothing changes, and focus is back on the switch.
    await flag.click();
    const dialog = page.getByRole("alertdialog", {
      name: new RegExp(
        `Turn ${turnsOff ? "off" : "on"} “Collapse court announcements”\\?`
      ),
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/every user in every jurisdiction/);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(flag).toHaveAttribute("aria-checked", start ?? "false");
    await expect(flag).toBeFocused();

    try {
      // Confirm: the API's state is shown.
      await flag.click();
      await dialog
        .getByRole("button", { name: turnsOff ? "Turn off" : "Turn on" })
        .click();
      await expect(flag).toHaveAttribute("aria-checked", String(!turnsOff));
    } finally {
      // Put it back, whatever happened.
      const now = await flag.getAttribute("aria-checked");
      if (now !== start) {
        await flag.click();
        // The other question: `dialog` is named by the first one.
        const back = turnsOff ? "Turn on" : "Turn off";
        await page
          .getByRole("alertdialog", {
            name: `${back} “Collapse court announcements”?`,
          })
          .getByRole("button", { name: back })
          .click();
        await expect(flag).toHaveAttribute("aria-checked", start ?? "false");
      }
    }
    await page.context().close();
  });

  // 5 ------------------------------------------------------------------------------------------
  test("5. with feedback_reports on, Feedback opens from the header and from the account menu, and focus returns to each", async ({
    browser,
    baseURL,
  }) => {
    const page = await newBrowserSession(browser, baseURL);
    await signInWorkingAs(page, AS_SYSTEM_ADMINISTRATOR);
    const flags = await page.request.get("/api/flags");
    skipUnlessStrict(
      (await flags.json()).feedback_reports !== true,
      "feedback_reports is off on this server: there is no Feedback entry"
    );
    await openManage(page, "/manage/feedback");
    await expect(
      page.getByRole("heading", { level: 1, name: "Feedback" })
    ).toBeVisible();
    await looksRight(page, "Feedback");

    // The header entry.
    const headerEntry = page.locator("header [data-slot='feedback']");
    await activate(headerEntry);
    const dialog = page.getByRole("dialog", { name: /feedback/i });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(headerEntry).toBeFocused();

    // The account menu entry: the menu closes first, the form opens, Escape returns to the account button.
    const account = page.locator("header [data-slot='avatar']");
    await activate(account);
    await page.getByRole("menuitem", { name: "Give feedback" }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(account).toBeFocused();
    await page.context().close();
  });
});
