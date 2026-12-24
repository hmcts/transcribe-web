import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

// shell-27: app/error.tsx, the boundary of every page. Before it there was none and every
// render error went to global-error, so it must report them the way global-error does.

const relay = vi.hoisted(() => ({
  installRelayLifecycle: vi.fn(),
  flush: vi.fn(async () => undefined),
  clientError: vi.fn(),
  confirmTelemetryAccount: vi.fn(async () => undefined),
}));
vi.mock("@/lib/telemetry-relay", () => ({
  installRelayLifecycle: relay.installRelayLifecycle,
  telemetryRelay: { flush: relay.flush },
}));
vi.mock("@/lib/browser-failures", () => ({
  browserFailures: { clientError: relay.clientError },
}));
vi.mock("@/lib/telemetry-account", () => ({
  confirmTelemetryAccount: relay.confirmTelemetryAccount,
}));

import RouteError from "@/app/error";

const noop = () => undefined;

afterEach(() => {
  vi.clearAllMocks();
  document.title = "";
});

const failure = (digest?: string) =>
  Object.assign(new TypeError("the appellant said"), { digest });

describe("app/error.tsx", () => {
  it("exists, as a client component", () => {
    const source = readFileSync(join(process.cwd(), "app/error.tsx"), "utf8");
    expect(source.startsWith('"use client"')).toBe(true);
  });

  it("shows Something went wrong with the digest as the reference, never the message", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<RouteError error={failure("98765")} retry={noop} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Something went wrong" })
    ).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("98765");
    expect(alert.textContent).not.toContain("appellant");
  });

  it("sets the page title", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<RouteError error={failure("1")} retry={noop} />);
    expect(document.title).toBe("Something went wrong – BenchNotes");
  });

  it("is the same whatever redesign_shell says: it is not behind the flag", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const value of ["true", "false"]) {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", value);
      const { unmount } = render(
        <RouteError error={failure("55")} retry={noop} />
      );
      expect(screen.getByRole("alert").textContent).toContain("55");
      expect(
        screen.getByRole("button", { name: "Copy reference" })
      ).toBeTruthy();
      unmount();
    }
    vi.unstubAllEnvs();
  });

  it("has no reference for an error with no digest, and offers no copy", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<RouteError error={new Error("x")} retry={noop} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "No reference was recorded"
    );
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
  });

  it("Try again calls retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const retry = vi.fn();
    const reset = vi.fn();
    render(<RouteError error={failure("1")} retry={retry} reset={reset} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it("falls back to reset when retry is not given", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reset = vi.fn();
    render(<RouteError error={failure("1")} reset={reset} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("still reports the render error: lifecycle, then the error with its digest, then a send", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = failure("123");
    render(<RouteError error={error} retry={noop} />);

    expect(relay.installRelayLifecycle).toHaveBeenCalledTimes(1);
    expect(relay.clientError).toHaveBeenCalledWith(error, "render", "123");
    const order = (fn: { mock: { invocationCallOrder: number[] } }) =>
      fn.mock.invocationCallOrder[0];
    expect(order(relay.installRelayLifecycle)).toBeLessThan(
      order(relay.clientError)
    );
    expect(order(relay.clientError)).toBeLessThan(order(relay.flush));
    expect(relay.confirmTelemetryAccount).toHaveBeenCalled();
    await waitFor(() => expect(relay.flush).toHaveBeenCalledTimes(2));
  });

  it("sends again when the page is shown again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<RouteError error={failure("1")} retry={noop} />);
    await waitFor(() => expect(relay.flush).toHaveBeenCalledTimes(2));
    relay.confirmTelemetryAccount.mockClear();
    relay.flush.mockClear();

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");

    expect(relay.confirmTelemetryAccount).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(relay.flush).toHaveBeenCalledTimes(1));
  });
});
