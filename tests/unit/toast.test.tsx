import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveRegions } from "@/components/shell/live-regions";
import { ToastHost } from "@/components/ui/toast-host";
import { announce } from "@/lib/announce";
import { useDockHeight } from "@/lib/shell/dock-height";
import {
  resolveToastDuration,
  TOAST_DURATION_MS,
  TOAST_DURATION_WITH_ACTION_MS,
  toast,
  toastStore,
} from "@/lib/toast";
import { expectAlsoOnPage } from "./toast-content-on-page";

/**
 * The toast engine and its host (shell-8-toasts, D24, S-0.2). Fake timers throughout.
 */

function status() {
  return document.querySelector('[data-toast-region="status"]') as HTMLElement;
}
function alerts() {
  return document.querySelector('[data-toast-region="alert"]') as HTMLElement;
}
function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
function show<T>(run: () => T): T {
  let result: T | undefined;
  act(() => {
    result = run();
  });
  return result as T;
}
function dismissButton(container: HTMLElement = document.body) {
  return container.querySelector(
    '[aria-label="Dismiss message"]'
  ) as HTMLButtonElement;
}

beforeEach(() => {
  vi.useFakeTimers();
  act(() => toastStore.reset());
});

afterEach(() => {
  act(() => toastStore.reset());
  vi.useRealTimers();
});

describe("durations (D24)", () => {
  it("is 7 s for success, info and plain messages, 12 s with an action or a cancel", () => {
    const none = {};
    expect(resolveToastDuration("success", none)).toBe(7000);
    expect(resolveToastDuration("info", none)).toBe(7000);
    expect(resolveToastDuration("message", none)).toBe(7000);
    expect(TOAST_DURATION_MS).toBe(7000);
    expect(TOAST_DURATION_WITH_ACTION_MS).toBe(12_000);
    expect(resolveToastDuration("success", { action: { label: "Undo" } })).toBe(
      12_000
    );
    expect(resolveToastDuration("info", { cancel: { label: "Discard" } })).toBe(
      12_000
    );
  });

  it("never expires an error, a warning or a loading toast unless told to", () => {
    expect(resolveToastDuration("error", {})).toBe(Number.POSITIVE_INFINITY);
    expect(resolveToastDuration("warning", {})).toBe(Number.POSITIVE_INFINITY);
    expect(resolveToastDuration("loading", {})).toBe(Number.POSITIVE_INFINITY);
    expect(resolveToastDuration("error", { persistent: false })).toBe(7000);
    expect(
      resolveToastDuration("warning", {
        persistent: false,
        action: { label: "Retry" },
      })
    ).toBe(12_000);
  });

  it("lets persistent and an explicit duration win, the duration over persistent", () => {
    expect(resolveToastDuration("success", { persistent: true })).toBe(
      Number.POSITIVE_INFINITY
    );
    expect(resolveToastDuration("error", { duration: 3000 })).toBe(3000);
    expect(
      resolveToastDuration("success", {
        duration: Number.POSITIVE_INFINITY,
        action: { label: "Download" },
      })
    ).toBe(Number.POSITIVE_INFINITY);
    expect(
      resolveToastDuration("success", { persistent: true, duration: 1500 })
    ).toBe(1500);
  });
});

describe("the host", () => {
  it("has both live regions in the DOM, empty, before the first toast", () => {
    render(<ToastHost />);
    const host = document.getElementById("toasts");
    expect(host).not.toBeNull();
    expect(status().getAttribute("role")).toBe("status");
    expect(status().getAttribute("aria-live")).toBe("polite");
    expect(alerts().getAttribute("role")).toBe("alert");
    expect(status().innerHTML).toBe("");
    expect(alerts().innerHTML).toBe("");
    expect(host?.contains(status())).toBe(true);
    expect(host?.contains(alerts())).toBe(true);
    // A second error must not make a reader read the first one again.
    expect(status().getAttribute("aria-atomic")).toBe("false");
    expect(alerts().getAttribute("aria-atomic")).toBe("false");
  });

  it("puts success, info and messages in the status region and error and warning in the alert region", () => {
    render(<ToastHost />);
    show(() => {
      toast("Plain");
      toast.success("Saved");
      toast.info("FYI");
      toast.message("Message");
      toast.warning("Careful");
      toast.error("Broken");
    });
    for (const text of ["Plain", "Saved", "FYI", "Message"]) {
      expect(status().textContent).toContain(text);
      expect(alerts().textContent).not.toContain(text);
    }
    expect(alerts().textContent).toContain("Careful");
    expect(alerts().textContent).toContain("Broken");
    expect(status().textContent).not.toContain("Broken");
  });

  it("prefixes errors and warnings with visually hidden text, and nothing else", () => {
    render(<ToastHost />);
    show(() => {
      toast.error("Broken");
      toast.warning("Careful");
      toast.success("Saved");
    });
    expect(alerts().querySelector(".sr-only")?.textContent).toContain("Error:");
    expect(alerts().textContent).toContain("Error: Broken");
    expect(alerts().textContent).toContain("Warning: Careful");
    expect(status().querySelector(".sr-only")).toBeNull();
  });

  it("renders the description, and a node as the message", () => {
    render(<ToastHost />);
    show(() =>
      toast.success(<strong>Hearing saved</strong>, {
        description: "Open it from Hearings",
      })
    );
    expect(screen.getByText("Hearing saved").tagName).toBe("STRONG");
    expect(screen.getByText("Open it from Hearings")).toBeTruthy();
  });

  it("is a #toasts container that a re-render of its parent leaves alone", () => {
    function Parent() {
      const [count, setCount] = useState(0);
      return (
        <div>
          <button type="button" onClick={() => setCount(count + 1)}>
            rerender {count}
          </button>
          <ToastHost />
        </div>
      );
    }
    render(<Parent />);
    const host = document.getElementById("toasts");
    const region = status();
    const alertRegion = alerts();
    show(() => toast.success("Still here"));
    const item = screen.getByText("Still here").closest("[data-toast]");
    fireEvent.click(screen.getByRole("button", { name: /rerender/ }));
    fireEvent.click(screen.getByRole("button", { name: /rerender/ }));
    expect(document.getElementById("toasts")).toBe(host);
    expect(status()).toBe(region);
    expect(alerts()).toBe(alertRegion);
    expect(screen.getByText("Still here").closest("[data-toast]")).toBe(item);
  });

  it("keeps the toast after the component that called it unmounts", () => {
    function Caller() {
      return (
        <button type="button" onClick={() => toast.success("Done")}>
          go
        </button>
      );
    }
    const { unmount } = render(
      <>
        <Caller />
        <ToastHost />
      </>
    );
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(status().textContent).toContain("Done");
    unmount();
    // A later mount of the host shows what is still in the store.
    render(<ToastHost />);
    expect(status().textContent).toContain("Done");
  });

  it("renders nothing but the empty regions on the server", () => {
    show(() => toast.success("Client only"));
    expect(toastStore.getServerSnapshot()).toHaveLength(0);
  });
});

describe("timing", () => {
  it("removes a success toast after 7 s", () => {
    render(<ToastHost />);
    show(() => toast.success("Saved"));
    advance(6999);
    expect(status().textContent).toContain("Saved");
    advance(1);
    expect(status().innerHTML).toBe("");
  });

  it("removes a toast with an action after 12 s, not 7", () => {
    render(<ToastHost />);
    show(() =>
      toast.success("Saved", { action: { label: "Undo", onClick: vi.fn() } })
    );
    advance(11_999);
    expect(status().textContent).toContain("Saved");
    advance(1);
    expect(status().innerHTML).toBe("");
  });

  it("removes a toast with only a cancel button after 12 s", () => {
    render(<ToastHost />);
    show(() => toast.info("Found", { cancel: { label: "Discard" } }));
    advance(7000);
    expect(status().textContent).toContain("Found");
    advance(5000);
    expect(status().innerHTML).toBe("");
  });

  it("pauses while hovered and resumes with the time that was left", () => {
    render(<ToastHost />);
    show(() => toast.success("Saved"));
    const item = screen
      .getByText("Saved")
      .closest("[data-toast]") as HTMLElement;
    advance(5000);
    fireEvent.mouseEnter(item);
    advance(60_000);
    expect(status().textContent).toContain("Saved");
    fireEvent.mouseLeave(item);
    advance(1999);
    expect(status().textContent).toContain("Saved");
    advance(1);
    expect(status().innerHTML).toBe("");
  });

  it("pauses while focused and resumes when focus leaves", () => {
    render(
      <>
        <button type="button">outside</button>
        <ToastHost />
      </>
    );
    show(() =>
      toast.success("Saved", { action: { label: "Undo", onClick: vi.fn() } })
    );
    advance(10_000);
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    advance(60_000);
    expect(status().textContent).toContain("Saved");
    act(() => screen.getByRole("button", { name: "outside" }).focus());
    advance(1999);
    expect(status().textContent).toContain("Saved");
    advance(1);
    expect(status().innerHTML).toBe("");
  });

  it("does not restart while focus moves between the toast's own buttons", () => {
    render(<ToastHost />);
    show(() =>
      toast.success("Saved", { action: { label: "Undo", onClick: vi.fn() } })
    );
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    advance(30_000);
    act(() => dismissButton().focus());
    advance(30_000);
    expect(status().textContent).toContain("Saved");
  });

  it("stays paused while hovered even after focus has left, and the other way round", () => {
    render(
      <>
        <button type="button">outside</button>
        <ToastHost />
      </>
    );
    show(() => toast.success("Saved"));
    const item = screen
      .getByText("Saved")
      .closest("[data-toast]") as HTMLElement;
    fireEvent.mouseEnter(item);
    act(() => dismissButton().focus());
    act(() => screen.getByRole("button", { name: "outside" }).focus());
    advance(60_000);
    expect(status().textContent).toContain("Saved");
    fireEvent.mouseLeave(item);
    advance(7000);
    expect(status().innerHTML).toBe("");

    show(() => toast.success("Again"));
    const again = screen
      .getByText("Again")
      .closest("[data-toast]") as HTMLElement;
    fireEvent.mouseEnter(again);
    act(() => dismissButton().focus());
    fireEvent.mouseLeave(again);
    advance(60_000);
    expect(status().textContent).toContain("Again");
    act(() => screen.getByRole("button", { name: "outside" }).focus());
    advance(7000);
    expect(status().innerHTML).toBe("");
  });

  it("never removes an error or a warning on its own", () => {
    render(<ToastHost />);
    show(() => {
      toast.error("Broken");
      toast.warning("Careful");
    });
    advance(60 * 60 * 1000);
    expect(alerts().textContent).toContain("Broken");
    expect(alerts().textContent).toContain("Careful");
  });

  it("honours persistent, an explicit duration and Infinity", () => {
    render(<ToastHost />);
    show(() => {
      toast.success("Pinned", { persistent: true });
      toast.error("Brief", { duration: 3000 });
      toast.success("Download", {
        duration: Number.POSITIVE_INFINITY,
        action: { label: "Download", onClick: vi.fn() },
      });
      toast.error("Timed", { persistent: false });
    });
    advance(3000);
    expect(alerts().textContent).not.toContain("Brief");
    expect(alerts().textContent).toContain("Timed");
    advance(4000);
    expect(alerts().textContent).not.toContain("Timed");
    advance(60 * 60 * 1000);
    expect(status().textContent).toContain("Pinned");
    expect(status().textContent).toContain("Download");
  });

  it("does not call onDismiss when a toast expires", () => {
    render(<ToastHost />);
    const onDismiss = vi.fn();
    show(() => toast.success("Saved", { onDismiss }));
    advance(7000);
    expect(status().innerHTML).toBe("");
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("restarts the full time when the same id is shown again, in the same place", () => {
    render(<ToastHost />);
    show(() => {
      toast.success("First", { id: "same" });
      toast.success("Neighbour");
    });
    advance(6000);
    show(() => toast.success("Second", { id: "same" }));
    expect(status().textContent).not.toContain("First");
    expect(status().firstElementChild?.textContent).toContain("Second");
    advance(1000);
    // "Neighbour" is gone at 7 s; "Second" has 6 s to go.
    expect(status().textContent).toContain("Second");
    expect(status().textContent).not.toContain("Neighbour");
    advance(5999);
    expect(status().textContent).toContain("Second");
    advance(1);
    expect(status().innerHTML).toBe("");
  });

  it("starts the timer afresh when an error is turned into a timed message with the same id", () => {
    render(<ToastHost />);
    show(() => toast.error("Broken", { id: "x" }));
    advance(30_000);
    show(() => toast.success("Fixed", { id: "x" }));
    expect(status().textContent).toContain("Fixed");
    expect(alerts().innerHTML).toBe("");
    advance(7000);
    expect(status().innerHTML).toBe("");
  });
});

describe("dismissing", () => {
  it("names the button 'Dismiss message' on every toast", () => {
    render(<ToastHost />);
    show(() => {
      toast.success("A");
      toast.error("B");
    });
    expect(
      screen.getAllByRole("button", { name: "Dismiss message" })
    ).toHaveLength(2);
  });

  it("closes on Dismiss and calls onDismiss once", () => {
    render(<ToastHost />);
    const onDismiss = vi.fn();
    show(() => toast.error("Broken", { onDismiss }));
    fireEvent.click(dismissButton());
    expect(alerts().innerHTML).toBe("");
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss.mock.calls[0][0]).toMatchObject({
      kind: "error",
      message: "Broken",
    });
    advance(60_000);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("returns focus to where it was when the toast appeared", () => {
    render(
      <>
        <main>
          <h1>Page</h1>
          <button type="button">opener</button>
        </main>
        <ToastHost />
      </>
    );
    const opener = screen.getByRole("button", { name: "opener" });
    act(() => opener.focus());
    show(() => toast.error("Broken"));
    act(() => dismissButton().focus());
    fireEvent.click(dismissButton());
    expect(document.activeElement).toBe(opener);
  });

  it("falls back to the page's h1 when nothing had focus, or the element has gone", () => {
    render(
      <>
        <main>
          <h1>Page</h1>
          <button type="button">opener</button>
        </main>
        <ToastHost />
      </>
    );
    show(() => toast.error("Broken"));
    act(() => dismissButton().focus());
    fireEvent.click(dismissButton());
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Page" })
    );

    const opener = screen.getByRole("button", { name: "opener" });
    act(() => opener.focus());
    show(() => toast.error("Broken again"));
    opener.remove();
    act(() => dismissButton().focus());
    fireEvent.click(dismissButton());
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Page" })
    );
  });

  it("does not take focus when code dismisses a toast", () => {
    render(
      <>
        <button type="button">elsewhere</button>
        <ToastHost />
      </>
    );
    const id = show(() => toast.error("Broken"));
    const elsewhere = screen.getByRole("button", { name: "elsewhere" });
    act(() => elsewhere.focus());
    show(() => toast.dismiss(id));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("calls onDismiss once for toast.dismiss(id), and nothing for an unknown or repeated id", () => {
    render(<ToastHost />);
    const onDismiss = vi.fn();
    const id = show(() => toast.warning("Careful", { onDismiss }));
    show(() => toast.dismiss(id));
    expect(alerts().innerHTML).toBe("");
    expect(onDismiss).toHaveBeenCalledTimes(1);
    show(() => toast.dismiss(id));
    show(() => toast.dismiss("nope"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("dismisses every toast with toast.dismiss()", () => {
    render(<ToastHost />);
    const a = vi.fn();
    const b = vi.fn();
    show(() => {
      toast.success("A", { onDismiss: a });
      toast.error("B", { onDismiss: b });
    });
    show(() => toast.dismiss());
    expect(status().innerHTML).toBe("");
    expect(alerts().innerHTML).toBe("");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("is safe when onDismiss dismisses the same id again (the restored-draft offer does)", () => {
    render(<ToastHost />);
    const ids: { current?: string | number } = {};
    const closeOffer = vi.fn(() => {
      if (ids.current !== undefined) toast.dismiss(ids.current);
    });
    ids.current = show(() =>
      toast("Unsaved work found", {
        duration: Number.POSITIVE_INFINITY,
        onDismiss: closeOffer,
      })
    );
    fireEvent.click(dismissButton());
    expect(closeOffer).toHaveBeenCalledTimes(1);
    expect(status().innerHTML).toBe("");
  });
});

describe("action and cancel", () => {
  it("runs the handler, closes the toast and does not call onDismiss", () => {
    render(<ToastHost />);
    const onDismiss = vi.fn();
    const restore = vi.fn();
    const discard = vi.fn();
    show(() =>
      toast("Unsaved work found", {
        duration: Number.POSITIVE_INFINITY,
        action: { label: "Restore", onClick: restore },
        cancel: { label: "Discard", onClick: discard },
        onDismiss,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(restore).toHaveBeenCalledTimes(1);
    expect(status().innerHTML).toBe("");

    show(() =>
      toast("Unsaved work found", {
        action: { label: "Restore", onClick: restore },
        cancel: { label: "Discard", onClick: discard },
        onDismiss,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(discard).toHaveBeenCalledTimes(1);
    expect(status().innerHTML).toBe("");
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("keeps the toast open when the handler calls preventDefault", () => {
    render(<ToastHost />);
    show(() =>
      toast.error("Could not save", {
        action: {
          label: "Try again",
          onClick: (event) => event.preventDefault(),
        },
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(alerts().textContent).toContain("Could not save");
  });

  it("closes when the handler already dismissed it by id", () => {
    render(<ToastHost />);
    const ids: { current?: string | number } = {};
    const onDismiss = vi.fn();
    ids.current = show(() =>
      toast("Offer", {
        action: {
          label: "Take it",
          onClick: () => {
            if (ids.current !== undefined) toast.dismiss(ids.current);
          },
        },
        onDismiss,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Take it" }));
    expect(status().innerHTML).toBe("");
    // code called toast.dismiss(id): that is a dismissal, once
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("puts focus back where it was after the action's button has gone", () => {
    render(
      <>
        <button type="button">opener</button>
        <ToastHost />
      </>
    );
    const opener = screen.getByRole("button", { name: "opener" });
    act(() => opener.focus());
    show(() =>
      toast.success("Saved", { action: { label: "Undo", onClick: vi.fn() } })
    );
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    fireEvent.click(undo);
    expect(document.activeElement).toBe(opener);
  });

  it("leaves focus alone when the handler moved it", () => {
    render(
      <>
        <button type="button">opener</button>
        <input aria-label="field" />
        <ToastHost />
      </>
    );
    act(() => screen.getByRole("button", { name: "opener" }).focus());
    show(() =>
      toast.success("Saved", {
        action: {
          label: "Edit",
          onClick: () => screen.getByLabelText("field").focus(),
        },
      })
    );
    const edit = screen.getByRole("button", { name: "Edit" });
    act(() => edit.focus());
    fireEvent.click(edit);
    expect(document.activeElement).toBe(screen.getByLabelText("field"));
  });
});

describe("toast.promise", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it("shows the node as loading, then the node form of success in the same element", async () => {
    render(<ToastHost />);
    const work = deferred<string>();
    show(() =>
      toast.promise(work.promise, {
        loading: "Submitting",
        success: "Submitted",
        error: "Failed",
      })
    );
    expect(status().textContent).toContain("Submitting");
    const item = status().firstElementChild;
    await act(async () => {
      work.resolve("ok");
    });
    expect(status().textContent).toContain("Submitted");
    expect(status().textContent).not.toContain("Submitting");
    expect(status().firstElementChild).toBe(item);
    expect(item?.getAttribute("data-toast-kind")).toBe("success");
  });

  it("passes the result to a success function and the error to an error function", async () => {
    render(<ToastHost />);
    const ok = deferred<{ name: string }>();
    const bad = deferred<{ name: string }>();
    show(() => {
      toast.promise(ok.promise, {
        loading: "Working",
        success: (data) => `Saved ${data.name}`,
        error: "Failed",
      });
      toast.promise(bad.promise, {
        loading: "Working too",
        success: "Fine",
        error: (error: Error) => error.message || "Failed to save.",
      });
    });
    await act(async () => {
      ok.resolve({ name: "hearing 12" });
      bad.reject(new Error("The server said no"));
    });
    expect(status().textContent).toContain("Saved hearing 12");
    expect(alerts().textContent).toContain("Error: The server said no");
  });

  it("applies duration to the finished toast, and leaves loading unexpired", async () => {
    render(<ToastHost />);
    const work = deferred<string>();
    show(() =>
      toast.promise(work.promise, {
        loading: "Working",
        success: "Done",
        error: "Failed",
        duration: 2000,
      })
    );
    advance(60_000);
    expect(status().textContent).toContain("Working");
    await act(async () => {
      work.resolve("x");
    });
    advance(1999);
    expect(status().textContent).toContain("Done");
    advance(1);
    expect(status().innerHTML).toBe("");
  });

  it("keeps a failed promise toast until dismissed, moving it to the alert region", async () => {
    render(<ToastHost />);
    const work = deferred<string>();
    show(() =>
      toast.promise(work.promise, {
        loading: "Working",
        success: "Done",
        error: "Failed",
      })
    );
    await act(async () => {
      work.reject(new Error("x"));
    });
    expect(status().innerHTML).toBe("");
    advance(60_000);
    expect(alerts().textContent).toContain("Failed");
  });

  it("has no Dismiss button while loading, so the outcome cannot be put away before it arrives", async () => {
    render(<ToastHost />);
    const work = deferred<string>();
    show(() =>
      toast.promise(work.promise, {
        loading: "Submitting hearing...",
        success: "Submitted",
        error: "Failed",
      })
    );
    expect(status().textContent).toContain("Submitting hearing...");
    expect(dismissButton(status())).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Dismiss message" })
    ).toBeNull();
    await act(async () => {
      work.resolve("x");
    });
    // The outcome takes the loading toast's place, with its Dismiss button.
    expect(status().textContent).toContain("Submitted");
    expect(dismissButton(status())).not.toBeNull();
  });

  it("does not bring back a loading toast that code dismissed on success, but does show a failure", async () => {
    render(<ToastHost />);
    const ok = deferred<string>();
    const bad = deferred<string>();
    let okId: string | number | undefined;
    show(() => {
      okId = toast.promise(ok.promise, {
        loading: "A",
        success: "A done",
        error: "A failed",
      });
      toast.promise(bad.promise, {
        loading: "B",
        success: "B done",
        error: "B failed",
      });
    });
    // Only code can dismiss a loading toast now (it has no button).
    show(() => toast.dismiss(okId));
    show(() => toast.dismiss());
    await act(async () => {
      ok.resolve("x");
      bad.reject(new Error("x"));
    });
    expect(status().innerHTML).toBe("");
    expect(alerts().textContent).toContain("B failed");
  });
});

describe("the call shape", () => {
  it("accepts the options the app passes today", () => {
    expect(() => {
      toast("x", {
        id: "a",
        description: "d",
        action: { label: "A", onClick: () => undefined },
        cancel: { label: "C", onClick: () => undefined },
        duration: Number.POSITIVE_INFINITY,
        persistent: true,
        onDismiss: () => undefined,
      });
    }).not.toThrow();
  });

  it("returns the id, and uses the one it was given", () => {
    expect(show(() => toast.success("A", { id: "mine" }))).toBe("mine");
    expect(show(() => toast.success("B"))).toEqual(expect.anything());
  });

  it("fails type checking for anything outside the subset", () => {
    // These lines are checked by tsc (the directives fail the build when they stop erroring).
    const outside = () => {
      // @ts-expect-error not part of the subset
      toast.custom(() => null);
      // @ts-expect-error not part of the subset
      toast.loading("x");
      // @ts-expect-error unknown option
      toast("x", { position: "top-left" });
      // @ts-expect-error unknown option
      toast.success("x", { closeButton: true });
      // @ts-expect-error a toast action is an object
      toast("x", { action: "Undo" });
    };
    expect(typeof outside).toBe("function");
  });
});

describe("useDockHeight", () => {
  const original = globalThis.ResizeObserver;
  afterEach(() => {
    globalThis.ResizeObserver = original;
    document.documentElement.style.removeProperty("--dock-h");
  });

  function Dock({ bottom = 0 }: { bottom?: number }) {
    const ref = useRef<HTMLDivElement>(null);
    useDockHeight(ref);
    return (
      <div ref={ref} data-testid="dock" style={{ position: "fixed", bottom }} />
    );
  }

  it("publishes the measured height as --dock-h, follows resizes, and removes it on unmount", () => {
    let callback: ResizeObserverCallback = () => undefined;
    const disconnect = vi.fn();
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe() {
        /* not needed */
      }
      unobserve() {
        /* not needed */
      }
      disconnect = disconnect;
    } as unknown as typeof ResizeObserver;
    let height = 96.4;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height }) as DOMRect
    );
    const { unmount } = render(<Dock />);
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--dock-h")).toBe("97px");
    height = 140;
    act(() => callback([], {} as ResizeObserver));
    expect(root.style.getPropertyValue("--dock-h")).toBe("140px");
    unmount();
    expect(root.style.getPropertyValue("--dock-h")).toBe("");
    expect(disconnect).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("counts the gap under a floating dock, so what sits above it does not overlap its top", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height: 60 }) as DOMRect
    );
    render(<Dock bottom={16} />);
    expect(document.documentElement.style.getPropertyValue("--dock-h")).toBe(
      "76px"
    );
    vi.restoreAllMocks();
  });

  it("still publishes once where ResizeObserver does not exist", () => {
    // @ts-expect-error simulating an old browser
    globalThis.ResizeObserver = undefined;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height: 80 }) as DOMRect
    );
    const { unmount } = render(<Dock />);
    expect(document.documentElement.style.getPropertyValue("--dock-h")).toBe(
      "80px"
    );
    unmount();
    expect(document.documentElement.style.getPropertyValue("--dock-h")).toBe(
      ""
    );
    vi.restoreAllMocks();
  });

  it("is what the toast container is offset by", () => {
    render(<ToastHost />);
    expect(document.getElementById("toasts")?.className).toContain(
      "var(--dock-h,0px)"
    );
  });
});

describe("announce and the status region", () => {
  it("is on the page from first paint: a polite, hidden status region", () => {
    render(<LiveRegions />);
    const region = document.getElementById("sr-status") as HTMLElement;
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region?.classList.contains("sr-only")).toBe(true);
    expect(region.innerHTML).toBe("");
  });

  it("clears the region, then writes the message 50 ms later", () => {
    render(<LiveRegions />);
    const region = document.getElementById("sr-status") as HTMLElement;
    region.textContent = "Old";
    announce("Saved");
    expect(region.innerHTML).toBe("");
    advance(49);
    expect(region.innerHTML).toBe("");
    advance(1);
    expect(region.textContent).toContain("Saved");
  });

  it("announces the same text twice, and lets the last of two quick calls win", () => {
    render(<LiveRegions />);
    const region = document.getElementById("sr-status") as HTMLElement;
    announce("Saved");
    advance(50);
    announce("Saved");
    expect(region.innerHTML).toBe("");
    advance(50);
    expect(region.textContent).toContain("Saved");
    announce("One");
    announce("Two");
    advance(100);
    expect(region.textContent).toContain("Two");
  });

  it("does nothing when the region is not on the page", () => {
    expect(() => {
      announce("Nobody listening");
      advance(100);
    }).not.toThrow();
  });
});

describe("expectAlsoOnPage (D24)", () => {
  it("passes when the text is on the page outside the toast, and fails when only the toast has it", () => {
    render(
      <>
        <p>Your draft was saved at 10:30.</p>
        <ToastHost />
      </>
    );
    show(() => toast.success("Draft was saved"));
    expectAlsoOnPage(screen, "draft was saved");
    show(() => toast.error("Something only the toast says"));
    expect(() =>
      expectAlsoOnPage(screen, "Something only the toast says")
    ).toThrow(/not also on the page/);
    expect(() => expectAlsoOnPage(screen, /only the toast/)).toThrow();
  });
});
