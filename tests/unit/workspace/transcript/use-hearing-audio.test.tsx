import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";

const probeForRefusal = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/access/refusals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/refusals")>()),
  probeForRefusal,
}));

import {
  audioSrcOf,
  SYNC_HIGHLIGHT_STORAGE_KEY,
  useHearingAudio,
} from "@/components/workspace/transcript/hooks/use-hearing-audio";

// DIAAT-557 (workspace-5): the one <audio> element of a hearing's transcript, shared by the
// legacy page and the Transcript tab.

type FakeAudio = HTMLAudioElement & {
  play: Mock<() => Promise<void>>;
  pause: Mock<() => void>;
};

function audioElement(): FakeAudio {
  const el = document.createElement("audio") as unknown as FakeAudio;
  let paused = true;
  el.play = vi.fn(() => {
    paused = false;
    el.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  el.pause = vi.fn(() => {
    paused = true;
    el.dispatchEvent(new Event("pause"));
  });
  Object.defineProperty(el, "paused", { get: () => paused });
  Object.defineProperty(el, "duration", { value: 600, configurable: true });
  return el;
}

let setActiveDayId: Mock<(dayId: string) => void>;
let beforeSeek: Mock<() => void>;

function setup(activeDayId = "day-1") {
  const hook = renderHook(
    (props: { activeDayId: string }) =>
      useHearingAudio({
        activeDayId: props.activeDayId,
        setActiveDayId,
        beforeSeek,
      }),
    { initialProps: { activeDayId } }
  );
  const el = audioElement();
  act(() => hook.result.current.attachAudioRef(el));
  return { ...hook, el };
}

beforeEach(() => {
  setActiveDayId = vi.fn();
  beforeSeek = vi.fn();
  probeForRefusal.mockClear();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the source", () => {
  it("is the day's audio route, with the tab's jurisdiction where there is one (DIAAT-334)", () => {
    expect(audioSrcOf("day-1")).toContain("/api/audio/day-1");
    const { result, rerender } = setup();
    expect(result.current.audioSrc).toBe(audioSrcOf("day-1"));
    rerender({ activeDayId: "day-2" });
    expect(result.current.audioSrc).toBe(audioSrcOf("day-2"));
  });
});

describe("playing", () => {
  it("follows the element's own events", () => {
    const { result, el } = setup();
    act(() => {
      el.currentTime = 12;
      el.dispatchEvent(new Event("timeupdate"));
      el.dispatchEvent(new Event("loadedmetadata"));
      el.dispatchEvent(new Event("play"));
    });
    expect(result.current.position).toBe(12);
    expect(result.current.audioDuration).toBe(600);
    expect(result.current.playing).toBe(true);
    act(() => {
      el.dispatchEvent(new Event("pause"));
    });
    expect(result.current.playing).toBe(false);
  });

  it("plays and pauses on the judge's request", () => {
    const { result, el } = setup();
    act(() => result.current.togglePlay());
    expect(el.play).toHaveBeenCalledTimes(1);
    expect(result.current.playing).toBe(true);
    act(() => result.current.togglePlay());
    expect(el.pause).toHaveBeenCalledTimes(1);
    expect(result.current.playing).toBe(false);
  });

  it("does not leave an unhandled rejection when the browser refuses to play", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { result, el } = setup();
    el.play.mockRejectedValue(new Error("blocked"));
    act(() => result.current.togglePlay());
    await act(async () => {
      await Promise.resolve();
    });
    expect(warn).toHaveBeenCalledWith(
      "Audio playback failed to start",
      expect.any(Error)
    );
  });

  it("sets the speed on the element", () => {
    const { result, el } = setup();
    act(() => result.current.setSpeed(1.5));
    expect(el.playbackRate).toBe(1.5);
  });

  it("stops the element when it goes (the tab is left, SD-16)", () => {
    const { result, el } = setup();
    act(() => result.current.togglePlay());
    el.pause.mockClear();
    act(() => result.current.attachAudioRef(null));
    expect(el.pause).toHaveBeenCalledTimes(1);
    // And its listeners are gone.
    act(() => {
      el.currentTime = 99;
      el.dispatchEvent(new Event("timeupdate"));
    });
    expect(result.current.position).not.toBe(99);
  });
});

describe("seeking and selecting a day", () => {
  it("seeks on the same day", () => {
    const { result, el } = setup();
    act(() => result.current.seekTo(42));
    expect(el.currentTime).toBe(42);
    expect(result.current.position).toBe(42);
  });

  it("puts the player on another day, which seeks once its audio has loaded; the latest seek wins", () => {
    const { result, el } = setup();
    act(() => result.current.togglePlay());
    el.pause.mockClear();

    act(() => result.current.selectDay("day-2", 30));
    expect(el.pause).toHaveBeenCalled();
    expect(setActiveDayId).toHaveBeenCalledWith("day-2");
    expect(result.current.playing).toBe(false);
    expect(result.current.position).toBe(30);

    // The element has not loaded the new day: a seek waits for it.
    act(() => result.current.seekTo(55));
    expect(result.current.position).toBe(55);
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.currentTime).toBe(55);
  });

  it("plays on from a result once the day's audio has loaded, only when asked to", () => {
    const { result, el } = setup();
    act(() => result.current.selectDay("day-2", 30, true));
    expect(result.current.playingOrAboutTo()).toBe(true);
    expect(el.play).not.toHaveBeenCalled();
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.play).toHaveBeenCalledTimes(1);

    act(() => result.current.selectDay("day-3", 10, false));
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it("goes to a moment on the day in the player and plays from it (a quote's time button)", () => {
    const { result, el } = setup();
    act(() => result.current.seekAndPlay("day-1", 829));
    expect(beforeSeek).toHaveBeenCalledTimes(1);
    expect(el.currentTime).toBe(829);
    expect(el.play).toHaveBeenCalledTimes(1);
    expect(result.current.playing).toBe(true);
  });

  it("goes to a moment on another day and plays once that day's audio has loaded, once", () => {
    const { result, el } = setup();
    act(() => result.current.seekAndPlay("day-2", 61));
    expect(setActiveDayId).toHaveBeenCalledWith("day-2");
    expect(el.play).not.toHaveBeenCalled();
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.currentTime).toBe(61);
    expect(el.play).toHaveBeenCalledTimes(1);
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it("does not start a day whose audio has failed", () => {
    const { result, el } = setup();
    act(() => {
      el.dispatchEvent(new Event("error"));
    });
    act(() => result.current.seekAndPlay("day-1", 10));
    expect(el.play).not.toHaveBeenCalled();
  });

  it("says whether a quote's time button got the audio playing: yes, on the day in the player", async () => {
    const { result } = setup();
    const onResult = vi.fn();
    await act(async () => {
      result.current.seekAndPlay("day-1", 10, onResult);
    });
    expect(onResult).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("says no when the browser refuses to play", async () => {
    const { result, el } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    el.play.mockRejectedValueOnce(
      new DOMException("blocked", "NotAllowedError")
    );
    const onResult = vi.fn();
    await act(async () => {
      result.current.seekAndPlay("day-1", 10, onResult);
    });
    expect(onResult).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("says yes for another day only once its audio has loaded and played, and no if it fails to load", async () => {
    const { result, el } = setup();
    const loaded = vi.fn();
    await act(async () => {
      result.current.seekAndPlay("day-2", 61, loaded);
    });
    expect(loaded).not.toHaveBeenCalled();
    await act(async () => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(loaded).toHaveBeenCalledExactlyOnceWith(true);

    const failed = vi.fn();
    await act(async () => {
      result.current.seekAndPlay("day-3", 5, failed);
    });
    await act(async () => {
      el.dispatchEvent(new Event("error"));
    });
    expect(failed).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("says no at once for a day whose audio has failed", async () => {
    const { result, el } = setup();
    act(() => {
      el.dispatchEvent(new Event("error"));
    });
    const onResult = vi.fn();
    await act(async () => {
      result.current.seekAndPlay("day-1", 10, onResult);
    });
    expect(onResult).toHaveBeenCalledExactlyOnceWith(false);
    expect(el.play).not.toHaveBeenCalled();
  });

  it("lets the judge's own play or pause win over playing on from a result", () => {
    const { result, el } = setup();
    act(() => result.current.selectDay("day-2", 30, true));
    act(() => result.current.togglePlay());
    el.play.mockClear();
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.play).not.toHaveBeenCalled();
  });

  it("seekDay drops the search's pending jump first", () => {
    const { result, el } = setup();
    act(() => result.current.seekDay("day-1", 8));
    expect(beforeSeek).toHaveBeenCalledTimes(1);
    expect(el.currentTime).toBe(8);
  });
});

describe("a day whose audio fails", () => {
  it("is named as unavailable, asks the API why, and does not play on there", () => {
    const { result, el, rerender } = setup();
    act(() => {
      el.dispatchEvent(new Event("error"));
    });
    expect(result.current.audioAvailable).toBe(false);
    expect(probeForRefusal).toHaveBeenCalledTimes(1);

    // Another day's audio is not the failed one's.
    rerender({ activeDayId: "day-2" });
    expect(result.current.audioAvailable).toBe(true);
    rerender({ activeDayId: "day-1" });
    el.play.mockClear();
    act(() => result.current.selectDay("day-1", 5, true));
    act(() => {
      el.dispatchEvent(new Event("loadedmetadata"));
    });
    expect(el.play).not.toHaveBeenCalled();
  });
});

describe("the sync highlight", () => {
  it("starts on, then takes the stored choice", () => {
    localStorage.setItem(SYNC_HIGHLIGHT_STORAGE_KEY, "false");
    const { result } = setup();
    expect(result.current.syncHighlight).toBe(false);
  });

  it("is stored under batch:syncHighlight when toggled", () => {
    expect(SYNC_HIGHLIGHT_STORAGE_KEY).toBe("batch:syncHighlight");
    const { result } = setup();
    expect(result.current.syncHighlight).toBe(true);
    act(() => result.current.toggleSyncHighlight());
    expect(result.current.syncHighlight).toBe(false);
    expect(localStorage.getItem(SYNC_HIGHLIGHT_STORAGE_KEY)).toBe("false");
    act(() => result.current.toggleSyncHighlight());
    expect(localStorage.getItem(SYNC_HIGHLIGHT_STORAGE_KEY)).toBe("true");
  });

  it("works with storage that throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = setup();
    expect(result.current.syncHighlight).toBe(true);
    act(() => result.current.toggleSyncHighlight());
    expect(result.current.syncHighlight).toBe(false);
  });
});
