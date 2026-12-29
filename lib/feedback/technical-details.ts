import {
  type FailedCall,
  recentFailedCalls,
} from "@/lib/feedback/failed-calls";
import { PAGE_NOT_FOUND, pageRouteOf } from "@/lib/page-routes";

/**
 * The technical details a report carries (DIAAT-461), each taken from a short
 * list of allowed values, a number in a range, or cleaned to a pattern the API
 * checks again: the page as its route, never its address, when the form was opened, the
 * web app's version, the browser's and system's names (not the user-agent
 * string), the window's size, light or dark appearance, whether the browser was
 * online, and the last failed calls. Never the page's query, file names, typed
 * text, error messages or anything stored.
 */

export type BrowserName = "Chrome" | "Edge" | "Firefox" | "Safari" | "Other";
export type SystemName =
  | "Windows"
  | "macOS"
  | "iOS"
  | "Android"
  | "Linux"
  | "ChromeOS"
  | "Other";
export type Appearance = "light" | "dark";

export interface TechnicalDetails {
  page: string;
  opened_at: string;
  web_version: string | null;
  browser: { name: BrowserName; major: number | null };
  os: SystemName;
  window_width: number;
  window_height: number;
  appearance: Appearance;
  online: boolean;
  failed_calls: FailedCall[];
}

const VERSION = /^[A-Za-z0-9._-]{1,40}$/;
const LARGEST_WINDOW = 20_000;

// What the header and the pages call each page, by its route.
const PAGE_NAMES: Record<string, string> = {
  "/": "Home",
  "/admin": "Admin",
  "/decisions": "Decisions",
  "/record": "Dictation",
  "/upload": "Dictation upload",
  "/recording": "Recordings",
  "/recording/jobs/:id": "Hearing",
  // DIAAT-556: the hearing workspace; a report names the page, not which tab it was on.
  "/hearing/:id": "Hearing",
  "/hearing/:id/transcript": "Hearing",
  "/hearing/:id/notes": "Hearing",
  "/hearing/:id/notes/:id": "Hearing",
  "/hearing/:id/decision": "Hearing",
  "/hearing/:id/details": "Hearing",
  "/help": "Help",
  "/account": "Your access",
  "/request-access": "Request access",
  "/cookies": "Cookies",
  "/privacy": "Privacy",
  [PAGE_NOT_FOUND]: "Page not found",
};

/** The page's name, from its route as a report carries it; the route itself for a page without one. */
export function pageNameOf(route: string): string {
  return PAGE_NAMES[route] ?? route;
}

function windowSize(pixels: number): number {
  return Math.min(LARGEST_WINDOW, Math.max(0, Math.round(pixels)));
}

function major(match: RegExpMatchArray | null): number | null {
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return value >= 0 && value <= 999 ? value : null;
}

/** The browser's name and major version, from the user-agent string. */
export function browserOf(userAgent: string): TechnicalDetails["browser"] {
  // Edge, Opera and Samsung Internet also say Chrome and Safari: test them first.
  const edge = userAgent.match(/\bEdg(?:e|A|iOS)?\/(\d+)/);
  if (edge) return { name: "Edge", major: major(edge) };
  if (/\b(?:OPR|OPT|SamsungBrowser|YaBrowser)\//.test(userAgent)) {
    return { name: "Other", major: null };
  }
  const firefox = userAgent.match(/\b(?:Firefox|FxiOS)\/(\d+)/);
  if (firefox) return { name: "Firefox", major: major(firefox) };
  const chrome = userAgent.match(/\b(?:Chrome|CriOS)\/(\d+)/);
  if (chrome) return { name: "Chrome", major: major(chrome) };
  const safari = userAgent.match(
    /\bVersion\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari\//
  );
  if (safari) return { name: "Safari", major: major(safari) };
  return { name: "Other", major: null };
}

/**
 * The operating system's name, from the user-agent string. Safari on an iPad
 * says it is a Mac; only the touch points tell them apart.
 */
export function systemOf(userAgent: string, touchPoints = 0): SystemName {
  if (/\bWindows NT\b/.test(userAgent)) return "Windows";
  if (/\b(?:iPhone|iPad|iPod)\b/.test(userAgent)) return "iOS";
  if (/\bCrOS\b/.test(userAgent)) return "ChromeOS";
  if (/\bAndroid\b/.test(userAgent)) return "Android";
  if (/\bMacintosh\b/.test(userAgent) && touchPoints > 1) return "iOS";
  if (/\bMac OS X\b|\bMacintosh\b/.test(userAgent)) return "macOS";
  if (/\bLinux\b/.test(userAgent)) return "Linux";
  return "Other";
}

export function pageDetailsNow(webVersion: string | null): TechnicalDetails {
  return buildTechnicalDetails({
    pathname: window.location.pathname,
    openedAt: new Date(),
    webVersion,
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    height: window.innerHeight,
    appearance: document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
    online: navigator.onLine,
    touchPoints: navigator.maxTouchPoints,
  });
}

export function buildTechnicalDetails(input: {
  pathname: string;
  openedAt: Date;
  webVersion: string | null;
  userAgent: string;
  width: number;
  height: number;
  appearance: Appearance;
  online: boolean;
  touchPoints?: number;
  failedCalls?: FailedCall[];
}): TechnicalDetails {
  return {
    page: pageRouteOf(input.pathname),
    opened_at: input.openedAt.toISOString(),
    web_version:
      input.webVersion && VERSION.test(input.webVersion)
        ? input.webVersion
        : null,
    browser: browserOf(input.userAgent),
    os: systemOf(input.userAgent, input.touchPoints),
    window_width: windowSize(input.width),
    window_height: windowSize(input.height),
    appearance: input.appearance,
    online: input.online,
    failed_calls: input.failedCalls ?? recentFailedCalls(),
  };
}
