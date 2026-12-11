import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearFailedCalls,
  recordFailedCall,
  watchFailedCalls,
} from "@/lib/feedback/failed-calls";
import {
  browserOf,
  buildTechnicalDetails,
  PAGE_NOT_FOUND,
  pageNameOf,
  pageRouteOf,
  systemOf,
} from "@/lib/feedback/technical-details";

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

const AGENTS = {
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  firefoxLinux:
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  safariIpad:
    "Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36",
  samsungAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  opera:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 OPR/114.0.0.0",
} as const;

beforeEach(() => clearFailedCalls());

describe("browserOf and systemOf", () => {
  it.each([
    [AGENTS.edgeWindows, "Edge", 131, "Windows"],
    [AGENTS.chromeMac, "Chrome", 130, "macOS"],
    [AGENTS.chromeIphone, "Chrome", 131, "iOS"],
    [AGENTS.firefoxLinux, "Firefox", 133, "Linux"],
    [AGENTS.safariIpad, "Safari", 17, "iOS"],
    [AGENTS.safariMac, "Safari", 18, "macOS"],
    [AGENTS.chromebook, "Chrome", 129, "ChromeOS"],
    [AGENTS.samsungAndroid, "Other", null, "Android"],
    [AGENTS.opera, "Other", null, "Windows"],
    ["", "Other", null, "Other"],
  ])("%s", (agent, name, major, system) => {
    expect(browserOf(agent)).toEqual({ name, major });
    expect(systemOf(agent)).toBe(system);
  });

  it("knows Safari on an iPad, which says it is a Mac, by its touch points", () => {
    expect(systemOf(AGENTS.safariMac, 5)).toBe("iOS");
    expect(systemOf(AGENTS.safariMac, 0)).toBe("macOS");
    expect(systemOf(AGENTS.chromeMac, 1)).toBe("macOS");
  });
});

// The API cannot check a page as it checks a failed call's route: the page is
// sent as its route, so nothing typed into an address goes with it.
describe("pageRouteOf", () => {
  const TYPED = "PA-05217-2025";

  // As Next.js routes app/: a page.js, .jsx, .ts or .tsx file; a (group),
  // @slot or _private folder adds nothing to the address.
  function pages(directory: string, route = ""): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isFile()) {
        return /^page\.[jt]sx?$/.test(entry.name) ? [route || "/"] : [];
      }
      if (!entry.isDirectory() || entry.name === "api") return [];
      if (/^[_@(]/.test(entry.name)) {
        return entry.name.startsWith("_")
          ? []
          : pages(join(directory, entry.name), route);
      }
      const part = entry.name.startsWith("[") ? ":id" : entry.name;
      return pages(join(directory, entry.name), `${route}/${part}`);
    });
  }

  it("knows every page in the app, whatever is in a part of its address that takes an id", () => {
    const routes = pages(join(process.cwd(), "app"));
    expect(routes).toContain("/recording/jobs/:id");
    for (const route of routes) {
      expect(pageRouteOf(route.replaceAll(":id", TYPED))).toBe(route);
    }
  });

  it.each([
    [`/recording/jobs/${TYPED}`, "/recording/jobs/:id"],
    [`/recording/jobs/${ID}`, "/recording/jobs/:id"],
    ["/recording/jobs/42/", "/recording/jobs/:id"],
    [`/record?case=${TYPED}#day-2`, "/record"],
    ["/", "/"],
  ])("gives %s as %s", (pathname, route) => {
    expect(pageRouteOf(pathname)).toBe(route);
  });

  it.each([
    `/${TYPED}`,
    `/hearings/${TYPED}`,
    `/recording/jobs/${TYPED}/day-2`,
    "/Record",
  ])("gives an address that is no page's, %s, as not found, keeping none of it", (pathname) => {
    expect(pageRouteOf(pathname)).toBe(PAGE_NOT_FOUND);
  });
});

describe("pageNameOf", () => {
  it.each([
    ["/", "Home"],
    ["/recording/jobs/:id", "Hearing"],
    ["/record", "Dictation"],
    ["/recording", "Recordings"],
    [PAGE_NOT_FOUND, "Page not found"],
  ])("calls %s %s", (route, name) => {
    expect(pageNameOf(route)).toBe(name);
  });

  it("gives the route itself for a page it has no name for", () => {
    expect(pageNameOf("/speech-demo")).toBe("/speech-demo");
  });
});

describe("buildTechnicalDetails", () => {
  const base = {
    pathname: `/recording/jobs/${ID}`,
    openedAt: new Date("2026-12-10T10:00:00Z"),
    webVersion: "a4002ba",
    userAgent: AGENTS.edgeWindows,
    width: 1280,
    height: 800,
    appearance: "light" as const,
    online: true,
  };

  let stop: () => void;
  beforeEach(() => {
    stop = watchFailedCalls();
  });
  afterEach(() => stop());

  it("holds exactly the allowed items", () => {
    recordFailedCall({
      method: "GET",
      url: `/api/v1/hearings/${ID}`,
      status: 502,
      requestId: "3f2a9c1b-0d4e-4f6a-9b8c-7d6e5f4a3b2c",
      at: new Date("2026-12-10T09:59:00Z"),
    });

    expect(buildTechnicalDetails(base)).toEqual({
      page: "/recording/jobs/:id",
      opened_at: "2026-12-10T10:00:00.000Z",
      web_version: "a4002ba",
      browser: { name: "Edge", major: 131 },
      os: "Windows",
      window_width: 1280,
      window_height: 800,
      appearance: "light",
      online: true,
      failed_calls: [
        {
          method: "GET",
          route: "/api/v1/hearings/:id",
          status: 502,
          request_id: "3f2a9c1b-0d4e-4f6a-9b8c-7d6e5f4a3b2c",
          at: "2026-12-10T09:59:00.000Z",
        },
      ],
    });
  });

  it("never carries the page's query, the user-agent string or a version that is not one", () => {
    const details = buildTechnicalDetails({
      ...base,
      pathname: `/recording/jobs/${ID}?case=PA/05217/2025#day-2`,
      webVersion: "a4002ba; the appellant said",
      online: false,
      width: 399.6,
      height: 25_000,
      appearance: "dark",
      failedCalls: [],
    });

    expect(details).toMatchObject({
      page: "/recording/jobs/:id",
      web_version: null,
      online: false,
      window_width: 400,
      window_height: 20_000,
      appearance: "dark",
      failed_calls: [],
    });
    const sent = JSON.stringify(details);
    for (const leak of ["PA/05217", "appellant", "Mozilla", "day-2"]) {
      expect(sent).not.toContain(leak);
    }
  });
});
