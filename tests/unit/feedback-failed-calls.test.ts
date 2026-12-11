import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFailedCalls,
  MAX_FAILED_CALLS,
  recentFailedCalls,
  recordFailedCall,
  watchFailedCalls,
} from "@/lib/feedback/failed-calls";

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
const REQUEST_ID = "3f2a9c1b-0d4e-4f6a-9b8c-7d6e5f4a3b2c";
const AT = new Date("2026-12-10T09:59:00Z");

function answer(status: number, body?: unknown, headers?: HeadersInit) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers,
  });
}

async function settled() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => clearFailedCalls());

describe("recordFailedCall", () => {
  let stop: () => void;
  beforeEach(() => {
    stop = watchFailedCalls();
  });
  afterEach(() => stop());

  it("keeps nothing while nothing watches (the flag is off), and drops what it kept when the watching stops", () => {
    recordFailedCall({ method: "GET", url: "/api/flags", status: 500 });
    stop();
    expect(recentFailedCalls()).toEqual([]);

    recordFailedCall({ method: "GET", url: "/api/flags", status: 500 });
    expect(recentFailedCalls()).toEqual([]);
  });

  it("ignores the answers the app takes as normal", () => {
    recordFailedCall({ method: "GET", url: "/api/live-draft", status: 404 });
    recordFailedCall({ method: "DELETE", url: "/api/live-draft", status: 404 });
    recordFailedCall({ method: "GET", url: "/api/live-draft", status: 500 });

    expect(recentFailedCalls().map((call) => call.status)).toEqual([500]);
  });

  it("reads an address as the page would: a relative one from the page's own", () => {
    window.history.pushState({}, "", "/hearings/list");
    recordFailedCall({ method: "GET", url: "api/flags", status: 500 });
    recordFailedCall({ method: "GET", url: "/api/flags", status: 500 });
    window.history.pushState({}, "", "/");

    expect(recentFailedCalls().map((call) => call.route)).toEqual([
      "/api/flags",
    ]);
  });

  it("keeps the method, the route without ids or query, the status, the id and the time", () => {
    recordFailedCall({
      method: "post",
      url: `/api/v1/jobs/${ID}/segments?text=the+appellant`,
      status: 502,
      requestId: REQUEST_ID,
      at: AT,
    });

    expect(recentFailedCalls()).toEqual([
      {
        method: "POST",
        route: "/api/v1/jobs/:id/segments",
        status: 502,
        request_id: REQUEST_ID,
        at: "2026-12-10T09:59:00.000Z",
      },
    ]);
  });

  it.each([
    [
      "a case reference typed into a hearing's address",
      "/api/hearings/PA-05217-2025",
      "/api/hearings/:id",
    ],
    [
      "a name with a space",
      "/api/jobs/Smith%20J/history",
      "/api/jobs/:id/history",
    ],
    ["capitals", "/api/Hearings/abc", "/api/:id/abc"],
    [
      "a segment's number",
      `/api/jobs/${ID}/segments/12/words`,
      "/api/jobs/:id/segments/:id/words",
    ],
    ["a dot", "/api/audio/a.webm", "/api/audio/:id"],
  ])("keeps only plain words of the route, writing %s as :id", (_label, url, route) => {
    recordFailedCall({ method: "GET", url, status: 404 });

    expect(recentFailedCalls().map((call) => call.route)).toEqual([route]);
  });

  it("keeps the API's version and words with hyphens or underscores, and no more of a route than the API takes", () => {
    recordFailedCall({
      method: "GET",
      url: "/api/v1/live-transcription/merge_next",
      status: 500,
    });
    recordFailedCall({
      method: "GET",
      url: `/api/${"a/".repeat(80)}b`,
      status: 500,
    });

    expect(recentFailedCalls().map((call) => call.route)).toEqual([
      `/api/${"a/".repeat(80)}b`.slice(0, 100),
      "/api/v1/live-transcription/merge_next",
    ]);
  });

  it(`keeps the last ${MAX_FAILED_CALLS}, newest first`, () => {
    for (let status = 500; status < 507; status += 1) {
      recordFailedCall({ method: "GET", url: "/api/flags", status });
    }

    expect(recentFailedCalls().map((call) => call.status)).toEqual([
      506, 505, 504, 503, 502,
    ]);
  });

  it(`keeps the ${MAX_FAILED_CALLS} newest by when they failed, though one is recorded after newer ones`, () => {
    for (let minute = 2; minute <= 6; minute += 1) {
      recordFailedCall({
        method: "GET",
        url: "/api/flags",
        status: 500 + minute,
        at: new Date(`2026-12-10T10:0${minute}:00Z`),
      });
    }
    recordFailedCall({
      method: "GET",
      url: "/api/flags",
      status: 501,
      at: new Date("2026-12-10T10:01:00Z"),
    });
    recordFailedCall({
      method: "GET",
      url: "/api/flags",
      status: 500,
      at: new Date("2026-12-10T10:04:30Z"),
    });

    expect(recentFailedCalls().map((call) => call.status)).toEqual([
      506, 505, 500, 504, 503,
    ]);
  });

  it.each([
    ["a success", "/api/flags", 200],
    ["a redirect", "/api/flags", 302],
    ["a status that is not one", "/api/flags", 1000],
    ["a page, not the API", `/hearings/${ID}`, 500],
    ["another site", "https://other.example/api/flags", 500],
    ["the report itself", "/api/feedback", 500],
    ["the telemetry relay", "/api/telemetry", 503],
  ])("ignores %s", (_label, url, status) => {
    recordFailedCall({ method: "GET", url, status });

    expect(recentFailedCalls()).toEqual([]);
  });

  it("ignores a method a report does not name", () => {
    recordFailedCall({ method: "OPTIONS", url: "/api/flags", status: 500 });

    expect(recentFailedCalls()).toEqual([]);
  });

  it("keeps a call with no answer, and drops an id that is not one", () => {
    recordFailedCall({
      method: "PUT",
      url: "/api/live-draft",
      status: null,
      requestId: "judge@example.test",
    });

    expect(recentFailedCalls()).toMatchObject([
      {
        method: "PUT",
        route: "/api/live-draft",
        status: null,
        request_id: null,
      },
    ]);
  });

  it("hands out copies", () => {
    recordFailedCall({ method: "GET", url: "/api/flags", status: 500 });
    recentFailedCalls()[0].route = "/changed";

    expect(recentFailedCalls()[0].route).toBe("/api/flags");
  });
});

describe("watchFailedCalls", () => {
  let underlying: ReturnType<typeof vi.fn>;
  let original: typeof fetch;

  beforeEach(() => {
    original = window.fetch;
    underlying = vi.fn();
    window.fetch = underlying as unknown as typeof fetch;
  });

  afterEach(() => {
    window.fetch = original;
  });

  it("keeps a failed call with the id the API answered with", async () => {
    const stop = watchFailedCalls();
    underlying.mockResolvedValue(
      answer(500, { detail: "x" }, { "X-Request-Id": REQUEST_ID })
    );

    const response = await window.fetch(`/api/v1/hearings/${ID}`);
    await settled();
    expect(response.status).toBe(500);
    expect(recentFailedCalls()).toMatchObject([
      {
        method: "GET",
        route: "/api/v1/hearings/:id",
        status: 500,
        request_id: REQUEST_ID,
      },
    ]);
    stop();
  });

  it("reads the id from the error body when there is no header, and leaves the body readable", async () => {
    const stop = watchFailedCalls();
    underlying.mockResolvedValue(
      answer(409, { detail: "Changed", request_id: REQUEST_ID })
    );

    const response = await window.fetch("/api/live-draft", { method: "PUT" });
    await settled();
    expect(await response.json()).toEqual({
      detail: "Changed",
      request_id: REQUEST_ID,
    });
    expect(recentFailedCalls()[0]).toMatchObject({
      method: "PUT",
      status: 409,
      request_id: REQUEST_ID,
    });
    stop();
  });

  it("keeps the id the browser sent when the edge answered with its own page", async () => {
    const stop = watchFailedCalls();
    underlying.mockResolvedValue(
      new Response("<html>502 Bad Gateway</html>", { status: 502 })
    );

    await window.fetch("/api/upload", {
      method: "POST",
      headers: { "X-Upload-Reference": REQUEST_ID },
    });
    await settled();
    expect(recentFailedCalls()[0]).toMatchObject({
      route: "/api/upload",
      status: 502,
      request_id: REQUEST_ID,
    });
    stop();
  });

  it("keeps a call that got no answer, with the id it was sent with, and still rejects", async () => {
    const stop = watchFailedCalls();
    underlying.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(
      window.fetch(
        new Request("http://localhost:3000/api/flags", {
          headers: { "X-Request-Id": REQUEST_ID },
        })
      )
    ).rejects.toThrow("Failed to fetch");
    expect(recentFailedCalls()).toMatchObject([
      { route: "/api/flags", status: null, request_id: REQUEST_ID },
    ]);
    stop();
  });

  it("ignores a call the page cancelled", async () => {
    const stop = watchFailedCalls();
    underlying.mockRejectedValue(new DOMException("Aborted", "AbortError"));

    await expect(window.fetch("/api/flags")).rejects.toThrow("Aborted");
    expect(recentFailedCalls()).toEqual([]);
    stop();
  });

  it("ignores calls that succeed", async () => {
    const stop = watchFailedCalls();
    underlying.mockResolvedValue(answer(200, { ok: true }));

    await window.fetch(new URL("/api/flags", window.location.origin));
    await settled();
    expect(recentFailedCalls()).toEqual([]);
    stop();
  });

  it("wraps fetch once, and puts it back when the last watcher stops", () => {
    const first = watchFailedCalls();
    const wrapped = window.fetch;
    const second = watchFailedCalls();

    expect(window.fetch).toBe(wrapped);
    expect(window.fetch).not.toBe(underlying);
    first();
    first();
    expect(window.fetch).toBe(wrapped);
    second();
    expect(window.fetch).toBe(underlying);
  });

  it("records each failure once when watched again under a wrapper added on top", async () => {
    const first = watchFailedCalls();
    const ours = window.fetch;
    const later = ((input: RequestInfo | URL, init?: RequestInit) =>
      ours(input, init)) as typeof fetch;
    window.fetch = later;
    underlying.mockImplementation(async () => answer(500));

    first();
    await window.fetch("/api/flags");
    await settled();
    expect(recentFailedCalls()).toEqual([]);

    const second = watchFailedCalls();
    await window.fetch("/api/flags");
    await settled();

    expect(recentFailedCalls()).toHaveLength(1);
    second();
  });

  it("leaves a wrapper added after it in place", () => {
    const stop = watchFailedCalls();
    const later = vi.fn() as unknown as typeof fetch;
    window.fetch = later;

    stop();

    expect(window.fetch).toBe(later);
  });
});
