import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingBar } from "@/components/feedback/recording-bar";

let resized: () => void = () => undefined;
vi.stubGlobal(
  "ResizeObserver",
  class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

function box(top: number, bottom: number, left: number, right: number) {
  return DOMRect.fromRect({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

function showBar() {
  return render(
    <>
      <button type="button">Behind</button>
      <button type="button">Below</button>
      <RecordingBar
        seconds={12}
        level={0}
        withVoice
        onStop={vi.fn()}
        onDiscard={vi.fn()}
        stopRef={null}
      />
    </>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("The recording bar (DIAAT-461)", () => {
  it("moves the page, and what sticks to the window, below it while it is shown", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(box(64, 111.5, 100, 500));
    const below = (name: string) =>
      document.documentElement.style.getPropertyValue(name);
    const { unmount } = showBar();

    expect([below("--chrome-top"), below("--pinned-top")]).toEqual([
      "120px",
      "120px",
    ]);
    rect.mockReturnValue(box(64, 152, 8, 392));
    resized();
    expect([below("--chrome-top"), below("--pinned-top")]).toEqual([
      "160px",
      "160px",
    ]);
    unmount();
    expect([below("--chrome-top"), below("--pinned-top")]).toEqual(["", ""]);
    expect(document.body.style.paddingTop).toBe("");
  });

  it("brings into view what gets focus while mostly behind it, and leaves the rest", () => {
    showBar();
    const bar = screen.getByRole("region", { name: "Recording your screen" });
    const behind = screen.getByRole("button", { name: "Behind" });
    const below = screen.getByRole("button", { name: "Below" });
    vi.spyOn(bar, "getBoundingClientRect").mockReturnValue(
      box(64, 112, 100, 500)
    );
    vi.spyOn(behind, "getBoundingClientRect").mockReturnValue(
      box(70, 102, 200, 280)
    );
    vi.spyOn(below, "getBoundingClientRect").mockReturnValue(
      box(104, 136, 200, 280)
    );
    behind.scrollIntoView = vi.fn();
    below.scrollIntoView = vi.fn();

    behind.focus();
    below.focus();

    expect(behind.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(below.scrollIntoView).not.toHaveBeenCalled();
  });
});
