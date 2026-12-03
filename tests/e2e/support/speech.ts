import type { Page } from "@playwright/test";

// Caddy proxies these to $AZURE_SPEECH_ENDPOINT, bypassing Next.js entirely.
export const SPEECH_SOCKET_PATTERNS = [
  "**/cognitiveservices/**",
  "**/speech/**",
  "**/stt/**",
];

/**
 * A preview has no Speech service, so its API cannot mint the token the record page
 * asks for first (GET /api/get-speech-token). This answers in its place, as the API
 * does: the page then connects the Speech SDK to its own origin, for Caddy to proxy.
 */
export async function fakeSpeechToken(
  page: Page,
  appOrigin: string
): Promise<void> {
  await page.route("**/api/get-speech-token", (route) =>
    route.fulfill({
      json: { token: "e2e-speech-token", endpoint: appOrigin },
    })
  );
}

/** A Speech service that accepts the record page's connection and hears nothing. */
export async function silentSpeechService(page: Page): Promise<void> {
  for (const pattern of SPEECH_SOCKET_PATTERNS) {
    await page.route(pattern, (route) =>
      route.fulfill({ status: 200, body: "" })
    );
    await page.routeWebSocket(pattern, () => {
      // Not connected to a server: the page's socket stays open, and silent.
    });
  }
}

/**
 * For `test.use`. The Speech SDK drops the port of an http origin and switches to
 * https, so against a local http://localhost:<port> its Speech URL is cross-origin
 * and the page's CSP (connect-src 'self') blocks it before a route can answer. A
 * preview is https on the default port, where the URL is the page's own origin.
 */
export const SPEECH_SDK_OPTIONS = { bypassCSP: true };
