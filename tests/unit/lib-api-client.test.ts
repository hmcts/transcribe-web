/**
 * Tests for ApiClient (accessed through the exported apiClient singleton).
 *
 * In the test environment, process.env.NEXT_PUBLIC_API_URL is "http://localhost:8000"
 * which means isLocalDevelopment() returns true. This means:
 *   - getAuthToken() always returns null (no Authorization header)
 *   - 401 responses throw immediately (no production retry/redirect logic)
 *   - credentials are "omit", mode is "cors"
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Treat the test environment as "local development" so that getAuthToken()
// returns null immediately and doesn't try to call /.auth/me via fetch,
// which would otherwise consume mock responses set up for the real API calls.
const env = vi.hoisted(() => ({ local: true }));
vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => env.local,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import {
  markSessionEstablished,
  resetSessionState,
  setSessionEndHandled,
} from "@/lib/access/session-state";
import { apiClient } from "@/lib/api-client";

const BASE = "http://localhost:8000";
const mockFetch = vi.fn();

beforeEach(() => {
  global.fetch = mockFetch;
});

afterEach(() => {
  mockFetch.mockReset();
});

/** Build a minimal successful fetch response */
function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: { get: vi.fn().mockReturnValue(null) },
    json: vi.fn().mockResolvedValue(body),
  };
}

// ─── request – success ────────────────────────────────────────────────────────

describe("apiClient.request — success", () => {
  it("returns the parsed JSON data for a 200 response", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ status: "ok" }));

    const result = await apiClient.request<{ status: string }>("/health");

    expect(result.data).toEqual({ status: "ok" });
    expect(result.error).toBeUndefined();
  });

  it("returns a file as a Blob, not parsed as JSON, with as: blob (DIAAT-346)", async () => {
    const file = new Blob(["docx bytes"]);
    const response = {
      ...jsonResponse(null),
      blob: vi.fn().mockResolvedValue(file),
    };
    mockFetch.mockResolvedValueOnce(response);

    const result = await apiClient.request<Blob>(
      "/admin/jurisdictions/ET/templates/t1/preview",
      { method: "POST", body: "{}" },
      { as: "blob" }
    );

    expect(result.data).toBe(file);
    expect(response.blob).toHaveBeenCalled();
    expect(response.json).not.toHaveBeenCalled();
  });

  it("hands back a file's Content-Disposition (its name) with as: blob, and only then (decision-15)", async () => {
    const file = new Blob(["docx bytes"]);
    const withName = {
      ...jsonResponse(null),
      headers: {
        get: vi.fn((name: string) =>
          name === "Content-Disposition"
            ? 'attachment; filename="IA-1.docx"'
            : null
        ),
      },
      blob: vi.fn().mockResolvedValue(file),
    };
    mockFetch.mockResolvedValueOnce(withName);
    const blob = await apiClient.request<Blob>(
      "/decisions/h/document",
      {},
      { as: "blob" }
    );
    expect(blob.contentDisposition).toBe('attachment; filename="IA-1.docx"');

    mockFetch.mockResolvedValueOnce({
      ...withName,
      json: vi.fn().mockResolvedValue({}),
    });
    const json = await apiClient.request("/decisions/h");
    expect(json).not.toHaveProperty("contentDisposition");
  });

  it("constructs the correct URL from base + endpoint", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({}));

    await apiClient.request("/health");

    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/health`,
      expect.any(Object)
    );
  });

  it("sets Content-Type: application/json for non-FormData bodies", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({}));

    await apiClient.request("/items", {
      method: "POST",
      body: JSON.stringify({}),
    });

    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers["Content-Type"]).toBe("application/json");
  });

  it("omits Content-Type when body is FormData", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({}));
    const form = new FormData();

    await apiClient.request("/upload", { method: "POST", body: form });

    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.headers).not.toHaveProperty("Content-Type");
  });

  it("uses cors mode and omit credentials in local dev", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({}));

    await apiClient.request("/health");

    const [, opts] = mockFetch.mock.calls[0];
    expect(opts.mode).toBe("cors");
    expect(opts.credentials).toBe("omit");
  });
});

// ─── request – error responses ────────────────────────────────────────────────

describe("apiClient.request — HTTP errors", () => {
  it("returns an error object for a 401 response in local dev mode", async () => {
    // In local dev mode, 401 throws immediately without retrying.
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({}),
    });

    const result = await apiClient.request("/protected");

    expect(result.error).toContain("Authentication failed");
  });

  it("keeps the code of a 401 in the API's {code, message} shape, with the web's own words", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({
        detail: { code: "invalid_token", message: "The token is not valid." },
      }),
    });

    const result = await apiClient.request("/protected");

    expect(result).toMatchObject({ status: 401, code: "invalid_token" });
    expect(result.error).toContain("Authentication failed");
  });

  it("still answers a 401 whose body is not JSON", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockRejectedValue(new SyntaxError("not json")),
    });

    const result = await apiClient.request("/protected");

    expect(result.status).toBe(401);
    expect(result.code).toBeUndefined();
  });

  it("reads the message of a 409 edit_conflict in the {code, message} shape, never [object Object]", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      statusText: "Conflict",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({
        detail: { code: "edit_conflict", message: "Someone else changed this: reload and try again." },
      }),
    });

    const result = await apiClient.request("/admin/jurisdictions/IAC", { method: "PUT" });

    expect(result).toMatchObject({
      error: "Someone else changed this: reload and try again.",
      status: 409,
      code: "edit_conflict",
    });
  });

  it("returns an error object for a 405 response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 405,
      statusText: "Method Not Allowed",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({}),
    });

    const result = await apiClient.request("/items", { method: "DELETE" });

    expect(result.error).toContain("not allowed");
  });

  it("uses the detail field from the response body as the error message", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      statusText: "Unprocessable Entity",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({ detail: "Validation failed" }),
    });

    const result = await apiClient.request("/items");

    expect(result.error).toBe("Validation failed");
  });

  it.each([
    [{ code: "jurisdiction_admin_required", message: "Only an admin for ET can change its wording." }, "Only an admin for ET can change its wording."],
    [[{ msg: "Field required" }, { msg: "Value is not a valid email" }], "Field required; Value is not a valid email"],
  ])("reads a structured detail as text, never [object Object] (%#)", async (detail, expected) => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      statusText: "Forbidden",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({ detail }),
    });

    const result = await apiClient.request("/items");

    expect(result.error).toBe(expected);
  });

  it("returns the refusal's code, status and message (DIAAT-342)", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 409,
      statusText: "Conflict",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({
        detail: { code: "jurisdiction_choice_required", message: "Choose one" },
      }),
    });

    const result = await apiClient.request("/admin/document-content");

    expect(result).toMatchObject({
      error: "Choose one",
      status: 409,
      code: "jurisdiction_choice_required",
    });
  });

  it("passes on what a refusal lists as missing (DIAAT-344)", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({
        detail: {
          code: "template_not_ready",
          message: "The template cannot be saved yet.",
          problems: ["The box “Costs” (Costs) has no field linked to it."],
        },
      }),
    });

    const result = await apiClient.request("/admin/jurisdictions/ET/templates/t1", { method: "PUT" });

    expect(result).toMatchObject({
      error: "The template cannot be saved yet.",
      status: 400,
      code: "template_not_ready",
      problems: ["The box “Costs” (Costs) has no field linked to it."],
    });
  });

  it("reads a refusal as JSON even when asked for a file (DIAAT-346)", async () => {
    const blob = vi.fn();
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      statusText: "Bad Request",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({
        detail: {
          code: "template_values_invalid",
          message: "The hearing details do not fit the template.",
          problems: ["Hearing date must be a date."],
        },
      }),
      blob,
    });

    const result = await apiClient.request(
      "/admin/jurisdictions/ET/templates/t1/preview",
      { method: "POST", body: "{}" },
      { as: "blob" }
    );

    expect(result).toMatchObject({
      error: "The hearing details do not fit the template.",
      status: 400,
      code: "template_values_invalid",
      problems: ["Hearing date must be a date."],
    });
    expect(result.data).toBeUndefined();
    expect(blob).not.toHaveBeenCalled();
  });

  it("has no code for a refusal that gives none", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: "Not Found",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({ detail: "Not available in this jurisdiction" }),
    });

    const result = await apiClient.request("/admin/document-content");

    expect(result.code).toBeUndefined();
    expect(result.status).toBe(404);
  });

  it("uses the message field when there is no detail field", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockResolvedValue({ message: "Something broke" }),
    });

    const result = await apiClient.request("/items");

    expect(result.error).toBe("Something broke");
  });

  it("falls back to generic HTTP error when body cannot be parsed as JSON", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      headers: { get: vi.fn().mockReturnValue(null) },
      json: vi.fn().mockRejectedValue(new SyntaxError("Unexpected token")),
    });

    const result = await apiClient.request("/items");

    expect(result.error).toContain("503");
  });

  it("returns an error object when fetch throws (network failure)", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network unreachable"));

    const result = await apiClient.request("/items");

    expect(result.error).toBe("Network unreachable");
  });
});

// ─── high-level convenience methods ──────────────────────────────────────────

describe("apiClient convenience methods", () => {
  beforeEach(() => {
    mockFetch.mockResolvedValue(jsonResponse({}));
  });

  it("getHealth calls GET /health", async () => {
    await apiClient.getHealth();
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/health`,
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  it("getSpeechToken calls GET /get-speech-token", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ token: "tok", endpoint: "ep" })
    );
    await apiClient.getSpeechToken();
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/get-speech-token`,
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  it("getUploadUrl posts to /get-upload-url with file_extension", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ upload_url: "https://blob", user_upload_s3_file_key: "k" })
    );
    await apiClient.getUploadUrl("mp4");
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/get-upload-url`,
      expect.objectContaining({
        body: JSON.stringify({ file_extension: "mp4" }),
      })
    );
  });

  it("startTranscriptionJob posts the file key", async () => {
    await apiClient.startTranscriptionJob("key/123.webm");
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/start-transcription-job`,
      expect.objectContaining({
        body: JSON.stringify({ user_upload_s3_file_key: "key/123.webm" }),
      })
    );
  });

  it("generateOrEditMinutes posts data to the correct endpoint", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ minute_version_id: "mv1" }));
    await apiClient.generateOrEditMinutes({ transcription_id: "t1" });
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/generate-or-edit-minutes`,
      expect.objectContaining({
        body: JSON.stringify({ transcription_id: "t1" }),
      })
    );
  });

  it("getAudioPlaybackUrl calls the correct path", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ playback_url: "https://audio" })
    );
    await apiClient.getAudioPlaybackUrl("t1", "j1");
    expect(mockFetch).toHaveBeenCalledWith(
      `${BASE}/api/transcriptions/t1/jobs/j1/audio-url`,
      expect.any(Object)
    );
  });
});

// ─── a 401 deployed (DIAAT-565a, BD-shell-19-2) ───────────────────────────────

describe("apiClient.request — a 401 outside local development", () => {
  const unauthorized = () => ({
    ok: false,
    status: 401,
    statusText: "Unauthorized",
    headers: { get: vi.fn().mockReturnValue(null) },
    json: vi.fn().mockResolvedValue({ detail: { code: "not_authenticated" } }),
  });

  beforeEach(() => {
    env.local = false;
    vi.stubGlobal("location", {
      ...window.location,
      pathname: "/hearings",
      search: "?id=7",
      href: "http://localhost/hearings?id=7",
    });
  });
  afterEach(() => {
    env.local = true;
    resetSessionState();
    vi.unstubAllGlobals();
  });

  it("sends the browser to sign in, returning to this page, before the tab has loaded `me`", async () => {
    mockFetch.mockResolvedValueOnce(unauthorized());

    const result = await apiClient.request("/me/permissions");

    expect(window.location.href).toBe("/auth/login?returnTo=%2Fhearings%3Fid%3D7");
    expect(result).toMatchObject({ status: 401, code: "not_authenticated" });
  });

  it("still redirects after `me` has loaded while nothing on the page can show the banner", async () => {
    markSessionEstablished();
    mockFetch.mockResolvedValueOnce(unauthorized());

    await apiClient.request("/templates");

    expect(window.location.href).toBe("/auth/login?returnTo=%2Fhearings%3Fid%3D7");
  });

  it("does not navigate after `me` has loaded when the banner can show: it fails as before", async () => {
    markSessionEstablished();
    setSessionEndHandled(true);
    mockFetch.mockResolvedValueOnce(unauthorized());

    const result = await apiClient.request("/templates");

    expect(window.location.href).toBe("http://localhost/hearings?id=7");
    expect(result.status).toBe(401);
    expect(result.code).toBe("not_authenticated");
    expect(result.error).toContain("Authentication failed");
  });

  it("still redirects before `me` has loaded, even when a banner is ready", async () => {
    setSessionEndHandled(true);
    mockFetch.mockResolvedValueOnce(unauthorized());

    await apiClient.request("/me/permissions");

    expect(window.location.href).toBe("/auth/login?returnTo=%2Fhearings%3Fid%3D7");
  });

  it.each([
    "/privacy",
    "/cookies",
    "/accessibility",
  ])("does not bounce a visitor with a stale session cookie off %s", async (path) => {
    vi.stubGlobal("location", {
      ...window.location,
      pathname: path,
      search: "",
      href: `http://localhost${path}`,
    });
    mockFetch.mockResolvedValueOnce(unauthorized());

    const result = await apiClient.request("/me/permissions");

    expect(window.location.href).toBe(`http://localhost${path}`);
    expect(result).toMatchObject({ status: 401, code: "not_authenticated" });
  });
});
