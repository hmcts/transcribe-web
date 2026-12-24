import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PAUSE_SETTLE_MS,
  staysInCurrentHearing,
  useRecordingLeaveGuard,
} from "@/components/workspace/dictation/recording-leave-guard";
import {
  JurisdictionSwitchError,
  prepareForJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { switchFailedMessage } from "@/lib/shell/switch-reasons";

// DIAAT-547, workspace-14: while recording, a link that leaves /hearing/current/* and a
// jurisdiction switch ask first ("You're still recording"); links inside the hearing never do;
// Back, Forward and unload keep the live guards.

const h = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));

function Harness({
  recording,
  pause,
}: {
  recording: boolean;
  pause: () => void;
}) {
  const { dialog } = useRecordingLeaveGuard({
    isRecordingActive: recording,
    pause,
  });
  return (
    <div>
      <a href="/help">Help</a>
      <a href="/hearing/current/details">Details tab</a>
      <a href="/hearing/current/notes/background">Background section</a>
      <a href="/hearing/current/notes#top">Skip within page</a>
      <a href="https://example.org/elsewhere">Another site</a>
      <a href="/hearings?filter=today">Hearings</a>
      {dialog}
    </div>
  );
}

/**
 * A click that a real browser would follow: jsdom cannot, so a listener on the window ends it.
 * `stopped` is whether the guard stopped the click before it got that far (it stops propagation
 * and prevents the default, as the legacy guard does).
 */
function clickLink(name: string) {
  const link = screen.getByRole("link", { name });
  let reached = false;
  const end = (event: Event) => {
    reached = true;
    event.preventDefault();
  };
  window.addEventListener("click", end);
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  act(() => {
    link.dispatchEvent(event);
  });
  window.removeEventListener("click", end);
  return { stopped: !reached && event.defaultPrevented };
}

beforeEach(() => {
  h.push.mockClear();
  window.history.replaceState(null, "", "/hearing/current/notes");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("staysInCurrentHearing", () => {
  it.each([
    ["/hearing/current", true],
    ["/hearing/current/notes", true],
    ["/hearing/current/details", true],
    ["/hearing/current/notes/background", true],
    ["/hearing/currently", false],
    ["/hearing/abc/notes", false],
    ["/hearings", false],
    ["/record", false],
    ["/", false],
  ])("%s -> %s", (path, stays) => {
    expect(staysInCurrentHearing(new URL(path, "https://x.test"))).toBe(stays);
  });
});

describe("a link while recording", () => {
  it("asks first: the dialog is named, Keep recording is first and nothing happens", () => {
    const pause = vi.fn();
    render(<Harness recording pause={pause} />);
    const { stopped } = clickLink("Help");
    expect(stopped).toBe(true);

    const dialog = screen.getByRole("alertdialog", {
      name: "You're still recording",
    });
    expect(dialog.textContent).toContain(
      "Pause and leave? Everything up to now is saved, and you can carry on later."
    );
    expect(document.activeElement?.textContent).toBe("Keep recording");

    fireEvent.click(screen.getByRole("button", { name: "Keep recording" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(pause).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
  });

  it("Escape keeps recording as well", () => {
    const pause = vi.fn();
    render(<Harness recording pause={pause} />);
    clickLink("Help");
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(pause).not.toHaveBeenCalled();
  });

  it("Pause and leave pauses, lets the last words settle, then goes where the link went", async () => {
    vi.useFakeTimers();
    const pause = vi.fn();
    render(<Harness recording pause={pause} />);
    clickLink("Hearings");
    fireEvent.click(screen.getByRole("button", { name: "Pause and leave" }));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(h.push).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAUSE_SETTLE_MS);
    });
    expect(h.push).toHaveBeenCalledWith("/hearings?filter=today");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does not ask for the tabs of the same hearing, its sections, or this page", () => {
    render(<Harness recording pause={vi.fn()} />);
    for (const name of [
      "Details tab",
      "Background section",
      "Skip within page",
    ]) {
      expect(clickLink(name).stopped).toBe(false);
    }
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("leaves another site to the browser's own prompt", () => {
    render(<Harness recording pause={vi.fn()} />);
    expect(clickLink("Another site").stopped).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does not ask when not recording", () => {
    render(<Harness recording={false} pause={vi.fn()} />);
    expect(clickLink("Help").stopped).toBe(false);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("is not a native confirm, and adds no history entry (Back keeps the transcripts provider's guard)", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const push = vi.spyOn(window.history, "pushState");
    render(<Harness recording pause={vi.fn()} />);
    clickLink("Help");
    expect(confirm).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("a jurisdiction switch while recording", () => {
  it("goes ahead at once when not recording", async () => {
    render(<Harness recording={false} pause={vi.fn()} />);
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks, and Keep recording stops the switch with the words 'Pause dictation, then switch.'", async () => {
    render(<Harness recording pause={vi.fn()} />);
    let outcome: unknown = "pending";
    const switching = prepareForJurisdictionSwitch().then(
      () => {
        outcome = "went ahead";
      },
      (error) => {
        outcome = error;
      }
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "You're still recording",
    });
    expect(dialog.textContent).toContain(
      "Pause before you change jurisdiction. Everything up to now is saved."
    );
    expect(outcome).toBe("pending");

    fireEvent.click(screen.getByRole("button", { name: "Keep recording" }));
    await switching;
    expect(outcome).toBeInstanceOf(JurisdictionSwitchError);
    expect((outcome as JurisdictionSwitchError).step).toBe("dictating");
    expect(switchFailedMessage(outcome, "Somewhere")).toBe(
      "Pause dictation, then switch."
    );
  });

  it("Pause and switch pauses, lets the last words settle, then lets the switch go", async () => {
    vi.useFakeTimers();
    const pause = vi.fn();
    render(<Harness recording pause={pause} />);
    let outcome = "pending";
    const switching = prepareForJurisdictionSwitch().then(() => {
      outcome = "went ahead";
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    fireEvent.click(screen.getByRole("button", { name: "Pause and switch" }));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(outcome).toBe("pending");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAUSE_SETTLE_MS);
    });
    await switching;
    expect(outcome).toBe("went ahead");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("lets a waiting switch go (stopped) if the dock is taken away", async () => {
    const view = render(<Harness recording pause={vi.fn()} />);
    const switching = prepareForJurisdictionSwitch();
    const result = switching.catch((error) => error);
    await screen.findByRole("alertdialog");
    view.unmount();
    expect(((await result) as JurisdictionSwitchError).step).toBe("dictating");
  });
});

describe("focus after Keep recording", () => {
  it("goes back to the link that asked", async () => {
    render(<Harness recording pause={vi.fn()} />);
    const help = screen.getByRole("link", { name: "Help" });
    help.focus();
    clickLink("Help");
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: "Keep recording" }));
    await waitFor(() => expect(document.activeElement).toBe(help));
  });
});
