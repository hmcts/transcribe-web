import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLeaveGuard } from "@/hooks/use-leave-guard";

describe("useLeaveGuard's history entry", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks on Back while guarding, and stays when the user says no", () => {
    const push = vi.spyOn(window.history, "pushState");
    const back = vi
      .spyOn(window.history, "back")
      .mockImplementation(() => undefined);
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderHook(() => useLeaveGuard(true, "Leave?"));
    expect(push).toHaveBeenCalledTimes(1); // the guard entry

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(back).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(2); // back on the page
  });

  it("adds no history entry and leaves Back alone with history: false (DIAAT-414)", () => {
    const push = vi.spyOn(window.history, "pushState");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderHook(() => useLeaveGuard(true, "Leave?", { history: false }));
    expect(push).not.toHaveBeenCalled();

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(confirm).not.toHaveBeenCalled();

    // A link in the app still asks.
    const link = document.createElement("a");
    link.href = "/help";
    document.body.appendChild(link);
    const click = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    link.dispatchEvent(click);
    expect(confirm).toHaveBeenCalledWith("Leave?");
    expect(click.defaultPrevented).toBe(true);
    link.remove();
  });
});

describe("useLeaveGuard with ask and allow (the dictation dock, DIAAT-547)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function click(href: string) {
    const link = document.createElement("a");
    link.href = href;
    document.body.appendChild(link);
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    link.dispatchEvent(event);
    link.remove();
    return event;
  }

  it("hands the click to ask (already stopped) instead of a native confirm", () => {
    const confirm = vi.spyOn(window, "confirm");
    const ask = vi.fn();
    renderHook(() => useLeaveGuard(true, "Leave?", { history: false, ask }));
    const event = click("/help?x=1#top");
    expect(event.defaultPrevented).toBe(true);
    expect(ask).toHaveBeenCalledWith("/help?x=1#top");
    expect(confirm).not.toHaveBeenCalled();
  });

  it("lets a link that allow names go by, without asking", () => {
    const ask = vi.fn();
    renderHook(() =>
      useLeaveGuard(true, "Leave?", {
        history: false,
        ask,
        allow: (to) => to.pathname.startsWith("/inside"),
      })
    );
    expect(click("/inside/tab").defaultPrevented).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    expect(click("/outside").defaultPrevented).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("uses the latest ask and allow without taking the listener off", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ ask }) => useLeaveGuard(true, "Leave?", { history: false, ask }),
      { initialProps: { ask: first } }
    );
    rerender({ ask: second });
    click("/help");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when not active", () => {
    const ask = vi.fn();
    renderHook(() => useLeaveGuard(false, "Leave?", { history: false, ask }));
    expect(click("/help").defaultPrevented).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });

  it("leaves Back to its own guard entry and native confirm", () => {
    const push = vi.spyOn(window.history, "pushState");
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderHook(() => useLeaveGuard(true, "Leave?", { ask: vi.fn() }));
    expect(push).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(window.confirm).toHaveBeenCalledWith("Leave?");
  });
});
