/**
 * PR review: the global error page replaces the root layout, so TelemetryBootstrap
 * may never mount. The page installs the relay's page-hide flush itself and sends the
 * report at once.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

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

import GlobalError from "@/app/global-error";

describe("global error page", () => {
  it("installs the relay lifecycle before reporting, then sends at once", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = Object.assign(new TypeError("the appellant said"), {
      digest: "123",
    });
    render(<GlobalError error={error} />);

    expect(relay.installRelayLifecycle).toHaveBeenCalledTimes(1);
    expect(relay.clientError).toHaveBeenCalledWith(error, "render", "123");
    const order = (fn: { mock: { invocationCallOrder: number[] } }) =>
      fn.mock.invocationCallOrder[0];
    expect(order(relay.installRelayLifecycle)).toBeLessThan(
      order(relay.clientError)
    );
    expect(order(relay.clientError)).toBeLessThan(order(relay.flush));
  });

  it("sends again once it knows who is signed in, which the relay waits for", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    relay.flush.mockClear();
    render(<GlobalError error={new Error("x")} />);

    expect(relay.confirmTelemetryAccount).toHaveBeenCalled();
    await waitFor(() => expect(relay.flush).toHaveBeenCalledTimes(2));
  });

  it("looks the account up again and sends when the page is shown again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<GlobalError error={new Error("x")} />);
    await waitFor(() => expect(relay.flush).toHaveBeenCalled());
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

  it("shows the digest as the reference, in one main with a visible h1, and never the message", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = Object.assign(new TypeError("the appellant said"), {
      digest: "5551234",
    });
    render(<GlobalError error={error} />, {
      container: document.documentElement,
    });

    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Something went wrong" })
    ).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Tell the BenchNotes team this reference:"
    );
    expect(alert.textContent).toContain("5551234");
    expect(document.body.textContent).not.toContain("appellant");
  });

  it("is a document of its own: lang, a title, no next/error", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<GlobalError error={new Error("x")} />, {
      container: document.documentElement,
    });
    expect(document.documentElement.lang).toBe("en");
    expect(document.querySelector("title")?.textContent).toBe(
      "Something went wrong \u2013 BenchNotes"
    );
    // No reference and no copy button; a way on is a reload.
    expect(screen.getByRole("alert").textContent).toContain(
      "No reference was recorded"
    );
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Reload the page" })
    ).toBeTruthy();
  });

  it("copies the reference and says so in a status, for there is no app region to announce into", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const error = Object.assign(new Error("x"), { digest: "777" });
    render(<GlobalError error={error} />, {
      container: document.documentElement,
    });

    await userEvent.click(
      screen.getByRole("button", { name: "Copy reference" })
    );

    expect(writeText).toHaveBeenCalledWith("777");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Reference copied")
    );
    expect(within(screen.getByRole("alert")).queryByRole("button")).toBeNull();
    Reflect.deleteProperty(navigator, "clipboard");
  });
});
