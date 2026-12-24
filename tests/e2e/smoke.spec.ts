import { expect, test } from "@playwright/test";
import {
  AS_JUDGE,
  chooseWorkingAs,
  NEEDS_PREVIEW_SIGN_IN,
  PREVIEW_USER_EMAIL,
  rejectAdditionalCookies,
} from "./support/preview-user";

// yarn test:smoke, after every deploy (previews and AAT): read-only, quick, and safe anywhere.
test.describe("smoke", () => {
  test("serves /health through Caddy", async ({ request }) => {
    const response = await request.get("/health");

    expect(response.status()).toBe(200);
    expect((await response.json()).status).toBe("ok");
  });

  test("refuses an anonymous API call rather than serving data", async ({
    request,
  }) => {
    expect((await request.get("/api/jobs")).status()).toBe(401);
  });

  test("sends a browser with no session to sign in", async ({ request }) => {
    const response = await request.get("/", { maxRedirects: 0 });

    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/auth\/(preview-)?login\b/);
  });

  // A preview runs its own transcribe-api in the same release. The web signs the API's
  // preview user in (no Entra token: values.preview.template.yaml), keeps the BenchNotes
  // token in its session and attaches it to API calls: Caddy -> forward_auth -> the api's
  // in-release Service -> its Postgres, end to end.
  test("signs the preview user in and serves them from the preview's own API", async ({
    request,
  }) => {
    const signIn = await request.get("/auth/preview-login?returnTo=%2F", {
      maxRedirects: 0,
    });
    test.skip(signIn.status() === 404, NEEDS_PREVIEW_SIGN_IN);
    expect(signIn.status()).toBe(307);

    const response = await request.get("/api/me/permissions");
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { email: PREVIEW_USER_EMAIL },
    });
  });

  test("shows the preview user the home page once they choose where to work", async ({
    page,
  }) => {
    const signIn = await page.goto("/auth/preview-login?returnTo=%2F");
    test.skip(signIn?.status() === 404, NEEDS_PREVIEW_SIGN_IN);

    await rejectAdditionalCookies(page);
    await chooseWorkingAs(page, AS_JUDGE);

    await expect(
      page.getByRole("heading", {
        level: 1,
        // The live home, or Today (`redesign_today`).
        name: /^(Welcome back|Good (morning|afternoon|evening))/,
      })
    ).toBeVisible();
    await expect(
      page
        .getByRole("link", { name: /^(Hearing recordings|Hearings)$/ })
        .first()
    ).toBeVisible();
  });
});
