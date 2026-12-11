import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ActiveRecording,
  canRecordScreen,
  MAX_RECORDING_SECONDS,
  type RecordingProblem,
  RecordingProblemError,
  type ScreenRecording,
  startScreenRecording,
  WARNING_AT_SECONDS,
} from "@/lib/feedback/screen-recorder";

const ALL_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = "live";
  readonly stop = vi.fn(() => {
    this.readyState = "ended";
  });

  constructor(
    readonly kind: "audio" | "video",
    readonly label: string
  ) {
    super();
  }

  // The browser's own Stop sharing fires "ended"; the page's stop() does not.
  endSharing(): void {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

class FakeStream {
  constructor(readonly tracks: FakeTrack[]) {}

  getTracks(): FakeTrack[] {
    return [...this.tracks];
  }

  getVideoTracks(): FakeTrack[] {
    return this.tracks.filter((track) => track.kind === "video");
  }

  getAudioTracks(): FakeTrack[] {
    return this.tracks.filter((track) => track.kind === "audio");
  }
}

class FakeRecorder extends EventTarget {
  static supported: string[] = [];
  static made: FakeRecorder[] = [];

  static isTypeSupported(type: string): boolean {
    return FakeRecorder.supported.includes(type);
  }

  state: RecordingState = "inactive";
  readonly start = vi.fn((_timeslice?: number): void => {
    this.state = "recording";
  });
  readonly stop = vi.fn((): void => {
    this.state = "inactive";
  });

  constructor(
    readonly stream: FakeStream,
    readonly options: MediaRecorderOptions
  ) {
    super();
    FakeRecorder.made.push(this);
  }

  deliver(data: Blob): void {
    this.dispatchEvent(Object.assign(new Event("dataavailable"), { data }));
  }

  // As a browser does once it stops: the last data, then the stop event.
  finish(last: Blob): void {
    this.deliver(last);
    this.dispatchEvent(new Event("stop"));
  }
}

class FakeAnalyser {
  readonly fftSize = 4;
  reading = [128, 128, 128, 128];

  getByteTimeDomainData(samples: Uint8Array): void {
    samples.set(this.reading);
  }
}

class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  readonly analyser = new FakeAnalyser();
  readonly source = { connect: vi.fn() };
  readonly createAnalyser = vi.fn(() => this.analyser);
  readonly createMediaStreamSource = vi.fn(
    (_stream: FakeStream): FakeAudioContext["source"] => this.source
  );
  readonly close = vi.fn(async () => undefined);

  constructor() {
    FakeAudioContext.made.push(this);
  }
}

let screenVideo: FakeTrack;
let microphoneAudio: FakeTrack;

function fakeDevices() {
  return {
    getDisplayMedia: vi.fn(
      async (_options: DisplayMediaStreamOptions) =>
        new FakeStream([screenVideo])
    ),
    getUserMedia: vi.fn(
      async (_constraints: MediaStreamConstraints) =>
        new FakeStream([microphoneAudio])
    ),
  };
}

let devices: ReturnType<typeof fakeDevices>;
const originalMediaDevices = Object.getOwnPropertyDescriptor(
  navigator,
  "mediaDevices"
);

function setMediaDevices(value: unknown): void {
  Object.defineProperty(navigator, "mediaDevices", {
    value,
    configurable: true,
  });
}

function listeners() {
  return {
    onTick: vi.fn<(seconds: number) => void>(),
    onLevel: vi.fn<(level: number) => void>(),
    onWarning: vi.fn<() => void>(),
    onEnd: vi.fn<(recording: ScreenRecording) => void>(),
    onFailure: vi.fn<() => void>(),
  };
}

async function problemOf(
  start: Promise<ActiveRecording>
): Promise<RecordingProblem> {
  const error = await start.then(
    () => undefined,
    (reason: unknown) => reason
  );
  expect(error).toBeInstanceOf(RecordingProblemError);
  return (error as RecordingProblemError).problem;
}

function recorder(): FakeRecorder {
  expect(FakeRecorder.made).toHaveLength(1);
  return FakeRecorder.made[0];
}

function labels(stream: FakeStream): string[] {
  return stream.getTracks().map((track) => track.label);
}

function expectEverythingReleased(): void {
  expect(screenVideo.stop).toHaveBeenCalled();
  expect(microphoneAudio.stop).toHaveBeenCalled();
  expect(FakeAudioContext.made).toHaveLength(1);
  expect(FakeAudioContext.made[0].close).toHaveBeenCalled();
}

beforeEach(() => {
  vi.useFakeTimers();
  // A recording's times count from its own start, not the page's.
  vi.advanceTimersByTime(60_000);
  screenVideo = new FakeTrack("video", "screen");
  microphoneAudio = new FakeTrack("audio", "microphone");
  devices = fakeDevices();
  setMediaDevices(devices);
  FakeRecorder.supported = [...ALL_TYPES];
  FakeRecorder.made = [];
  FakeAudioContext.made = [];
  vi.stubGlobal("MediaStream", FakeStream);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (originalMediaDevices) {
    Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
  } else {
    Reflect.deleteProperty(navigator, "mediaDevices");
  }
});

describe("canRecordScreen", () => {
  it("is true with screen sharing, a recorder and a type it can record", () => {
    expect(canRecordScreen()).toBe(true);
  });

  it.each([
    [
      "no screen sharing",
      () => setMediaDevices({ getUserMedia: devices.getUserMedia }),
    ],
    ["no media devices at all", () => setMediaDevices(undefined)],
    ["no recorder", () => vi.stubGlobal("MediaRecorder", undefined)],
    [
      "no type the recorder supports",
      () => {
        FakeRecorder.supported = ["video/x-matroska"];
      },
    ],
  ])("is false with %s, and starting says so before any prompt", async (_label, takeAway) => {
    takeAway();

    expect(canRecordScreen()).toBe(false);
    expect(await problemOf(startScreenRecording(true, listeners()))).toBe(
      "unsupported"
    );
    expect(devices.getDisplayMedia).not.toHaveBeenCalled();
  });
});

describe("RecordingProblemError", () => {
  it("is an Error that says which problem it is", () => {
    const error = new RecordingProblemError("refused");

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: "RecordingProblemError",
      message: "Screen recording refused",
      problem: "refused",
    });
  });
});

describe("startScreenRecording", () => {
  describe("starting", () => {
    it("asks for the screen straight away, offering BenchNotes' own tab first, without its sound, and for the microphone only once the screen is shared", async () => {
      let share: (stream: FakeStream) => void = () => undefined;
      devices.getDisplayMedia.mockReturnValue(
        new Promise<FakeStream>((resolve) => {
          share = resolve;
        })
      );

      const start = startScreenRecording(true, listeners());
      expect(devices.getDisplayMedia).toHaveBeenCalledWith({
        video: { frameRate: { ideal: 10, max: 15 } },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
      });
      await Promise.resolve();
      expect(devices.getUserMedia).not.toHaveBeenCalled();

      share(new FakeStream([screenVideo]));
      await start;
      expect(devices.getUserMedia).toHaveBeenCalledWith({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    });

    it("records the screen's picture and the microphone, never the tab's or the computer's sound", async () => {
      const tabSound = new FakeTrack("audio", "tab sound");
      devices.getDisplayMedia.mockResolvedValue(
        new FakeStream([screenVideo, tabSound])
      );

      const recording = await startScreenRecording(true, listeners());

      expect(recording).toMatchObject({ withVoice: true, voiceRefused: false });
      expect(labels(recorder().stream)).toEqual(["screen", "microphone"]);
      expect(recorder().options).toEqual({
        mimeType: "video/webm;codecs=vp9,opus",
        videoBitsPerSecond: 1_000_000,
        audioBitsPerSecond: 64_000,
      });
      expect(recorder().start).toHaveBeenCalledWith(1000);
      recording.stop();
      expect(tabSound.stop).toHaveBeenCalled();
    });

    it("without voice, asks for no microphone and measures nothing", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(false, callbacks);

      expect(recording).toMatchObject({
        withVoice: false,
        voiceRefused: false,
      });
      expect(devices.getUserMedia).not.toHaveBeenCalled();
      expect(labels(recorder().stream)).toEqual(["screen"]);
      vi.advanceTimersByTime(1000);
      expect(callbacks.onLevel).not.toHaveBeenCalled();
      expect(FakeAudioContext.made).toEqual([]);

      recording.stop();
      recorder().finish(new Blob(["a second"]));
      expect(callbacks.onEnd).toHaveBeenCalledWith(
        expect.objectContaining({ withVoice: false, voiceRefused: false })
      );
    });

    it("says refused when the browser's prompt is cancelled or refused, and asks for nothing more", async () => {
      devices.getDisplayMedia.mockRejectedValue(
        new DOMException("Permission denied", "NotAllowedError")
      );

      expect(await problemOf(startScreenRecording(true, listeners()))).toBe(
        "refused"
      );
      expect(devices.getUserMedia).not.toHaveBeenCalled();
      expect(FakeRecorder.made).toEqual([]);
    });

    it.each([
      ["nothing to share", new DOMException("No source", "NotFoundError")],
      [
        "a screen the system cannot capture",
        new DOMException("Could not start", "NotReadableError"),
      ],
      ["an error of another kind", new TypeError("Bad constraints")],
    ])("says failed when sharing fails with %s", async (_label, error) => {
      devices.getDisplayMedia.mockRejectedValue(error);

      expect(await problemOf(startScreenRecording(true, listeners()))).toBe(
        "failed"
      );
      expect(devices.getUserMedia).not.toHaveBeenCalled();
    });

    it("says refused, and lets the microphone go, when sharing is stopped while the microphone is asked for", async () => {
      devices.getUserMedia.mockImplementation(async () => {
        screenVideo.endSharing();
        return new FakeStream([microphoneAudio]);
      });

      expect(await problemOf(startScreenRecording(true, listeners()))).toBe(
        "refused"
      );
      expect(microphoneAudio.stop).toHaveBeenCalled();
      expect(FakeRecorder.made).toEqual([]);
    });

    it("lets the screen go at once when called off while the microphone is asked for, and the microphone when it comes", async () => {
      let giveMicrophone: (stream: FakeStream) => void = () => undefined;
      devices.getUserMedia.mockReturnValue(
        new Promise<FakeStream>((resolve) => {
          giveMicrophone = resolve;
        })
      );
      const callOff = new AbortController();

      const start = startScreenRecording(true, listeners(), callOff.signal);
      await vi.waitFor(() => expect(devices.getUserMedia).toHaveBeenCalled());
      expect(screenVideo.stop).not.toHaveBeenCalled();
      callOff.abort();

      await expect(start).rejects.toBe(callOff.signal.reason);
      expect(screenVideo.stop).toHaveBeenCalled();
      expect(microphoneAudio.stop).not.toHaveBeenCalled();
      giveMicrophone(new FakeStream([microphoneAudio]));
      await vi.waitFor(() => expect(microphoneAudio.stop).toHaveBeenCalled());
      expect(FakeRecorder.made).toHaveLength(0);
    });

    it("lets the screen go, and asks for no microphone, when called off while the screen is asked for", async () => {
      let share: (stream: FakeStream) => void = () => undefined;
      devices.getDisplayMedia.mockReturnValue(
        new Promise<FakeStream>((resolve) => {
          share = resolve;
        })
      );
      const callOff = new AbortController();

      const start = startScreenRecording(true, listeners(), callOff.signal);
      callOff.abort();
      share(new FakeStream([screenVideo]));

      await expect(start).rejects.toBe(callOff.signal.reason);
      expect(screenVideo.stop).toHaveBeenCalled();
      expect(devices.getUserMedia).not.toHaveBeenCalled();
      expect(FakeRecorder.made).toHaveLength(0);
    });

    it("records as before when it is not called off, and calling it off once started changes nothing", async () => {
      const callOff = new AbortController();

      const recording = await startScreenRecording(
        true,
        listeners(),
        callOff.signal
      );
      callOff.abort();
      await Promise.resolve();

      expect(recording).toMatchObject({ withVoice: true, voiceRefused: false });
      expect(labels(recorder().stream)).toEqual(["screen", "microphone"]);
      expect(screenVideo.stop).not.toHaveBeenCalled();
      expect(microphoneAudio.stop).not.toHaveBeenCalled();
    });

    it("says failed, and lets the screen and the microphone go, when the recorder cannot start", async () => {
      vi.stubGlobal(
        "MediaRecorder",
        class extends FakeRecorder {
          override readonly start = vi.fn((_timeslice?: number): void => {
            throw new DOMException("Cannot record", "NotSupportedError");
          });
        }
      );

      expect(await problemOf(startScreenRecording(true, listeners()))).toBe(
        "failed"
      );
      expect(screenVideo.stop).toHaveBeenCalled();
      expect(microphoneAudio.stop).toHaveBeenCalled();
    });

    it.each([
      ["refused", "NotAllowedError"],
      ["missing", "NotFoundError"],
    ])("records the screen with no voice when the microphone is %s", async (_label, name) => {
      devices.getUserMedia.mockRejectedValue(
        new DOMException("No microphone", name)
      );
      const callbacks = listeners();

      const recording = await startScreenRecording(true, callbacks);

      expect(recording).toMatchObject({ withVoice: false, voiceRefused: true });
      expect(labels(recorder().stream)).toEqual(["screen"]);
      vi.advanceTimersByTime(1000);
      expect(callbacks.onLevel).not.toHaveBeenCalled();
      expect(FakeAudioContext.made).toEqual([]);

      recording.stop();
      expect(screenVideo.stop).toHaveBeenCalled();
      recorder().finish(new Blob(["the screen alone"]));
      expect(callbacks.onEnd).toHaveBeenCalledWith(
        expect.objectContaining({ withVoice: false, voiceRefused: true })
      );
    });

    it.each([
      ["VP9 and Opus", ALL_TYPES, "video/webm;codecs=vp9,opus", "video/webm"],
      [
        "VP8 and Opus",
        ["video/mp4", "video/webm", "video/webm;codecs=vp8,opus"],
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ],
      ["plain WebM", ["video/mp4", "video/webm"], "video/webm", "video/webm"],
      ["MP4", ["video/mp4"], "video/mp4", "video/mp4"],
    ])("records with %s when it is the best the browser supports", async (_label, supported, type, mimeType) => {
      FakeRecorder.supported = supported;
      const callbacks = listeners();

      const recording = await startScreenRecording(false, callbacks);
      expect(recorder().options.mimeType).toBe(type);
      recording.stop();
      recorder().finish(new Blob(["a moment"]));

      const [ended] = callbacks.onEnd.mock.calls[0];
      expect(ended.mimeType).toBe(mimeType);
      expect(ended.blob.type).toBe(mimeType);
    });
  });

  describe("while recording", () => {
    it("tells the time once a second, in whole seconds", async () => {
      const callbacks = listeners();
      await startScreenRecording(false, callbacks);

      vi.advanceTimersByTime(999);
      expect(callbacks.onTick).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2001);
      expect(callbacks.onTick.mock.calls).toEqual([[1], [2], [3]]);
    });

    it("counts a tick that comes a moment early as the second it marks", async () => {
      const now = performance.now.bind(performance);
      vi.spyOn(performance, "now").mockImplementationOnce(() => now() + 1);
      const callbacks = listeners();
      await startScreenRecording(false, callbacks);

      vi.advanceTimersByTime(3000);
      expect(callbacks.onTick.mock.calls).toEqual([[1], [2], [3]]);
    });

    it(`warns once, at ${WARNING_AT_SECONDS} seconds`, async () => {
      const callbacks = listeners();
      await startScreenRecording(false, callbacks);

      vi.advanceTimersByTime((WARNING_AT_SECONDS - 1) * 1000);
      expect(callbacks.onWarning).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(callbacks.onWarning).toHaveBeenCalledOnce();
      expect(callbacks.onTick).toHaveBeenLastCalledWith(WARNING_AT_SECONDS);
      vi.advanceTimersByTime(10_000);
      expect(callbacks.onWarning).toHaveBeenCalledOnce();
    });

    it("measures the voice ten times a second, from 0 for silence up to 1, without playing it back", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(true, callbacks);
      const [context] = FakeAudioContext.made;
      expect(labels(context.createMediaStreamSource.mock.calls[0][0])).toEqual([
        "microphone",
      ]);
      expect(context.source.connect.mock.calls).toEqual([[context.analyser]]);

      vi.advanceTimersByTime(100);
      context.analyser.reading = [144, 112, 144, 112];
      vi.advanceTimersByTime(100);
      context.analyser.reading = [0, 255, 0, 255];
      vi.advanceTimersByTime(100);
      expect(callbacks.onLevel.mock.calls).toEqual([[0], [0.5], [1]]);

      recording.stop();
      vi.advanceTimersByTime(1000);
      expect(callbacks.onLevel).toHaveBeenCalledTimes(3);
      expect(context.close).toHaveBeenCalled();
    });

    it("still records the voice, with no levels, when the browser has no AudioContext", async () => {
      vi.stubGlobal("AudioContext", undefined);
      const callbacks = listeners();

      const recording = await startScreenRecording(true, callbacks);

      expect(recording).toMatchObject({ withVoice: true, voiceRefused: false });
      expect(labels(recorder().stream)).toEqual(["screen", "microphone"]);
      vi.advanceTimersByTime(1000);
      expect(callbacks.onLevel).not.toHaveBeenCalled();
      recording.stop();
      recorder().finish(new Blob(["a second"]));
      expect(callbacks.onEnd).toHaveBeenCalledWith(
        expect.objectContaining({ withVoice: true })
      );
    });

    it("still records the voice, with no levels, when the AudioContext cannot listen, and closes it", async () => {
      vi.stubGlobal(
        "AudioContext",
        class extends FakeAudioContext {
          override readonly createMediaStreamSource = vi.fn(
            (_stream: FakeStream): FakeAudioContext["source"] => {
              throw new DOMException("No audio track", "InvalidStateError");
            }
          );
        }
      );
      const callbacks = listeners();

      const recording = await startScreenRecording(true, callbacks);

      expect(FakeAudioContext.made[0].close).toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(callbacks.onLevel).not.toHaveBeenCalled();
      recording.stop();
      recorder().finish(new Blob(["a second"]));
      expect(callbacks.onEnd).toHaveBeenCalledOnce();
    });

    it("needs only onEnd", async () => {
      const onEnd = vi.fn<(recording: ScreenRecording) => void>();

      await startScreenRecording(true, { onEnd });
      expect(FakeAudioContext.made).toEqual([]);
      vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000);
      recorder().finish(new Blob(["five minutes"]));

      expect(onEnd).toHaveBeenCalledOnce();
    });
  });

  describe("ending", () => {
    it("gives onEnd once after stop(), with the data, the type, the time and the voice", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(true, callbacks);
      recorder().deliver(new Blob(["first second, "]));
      vi.advanceTimersByTime(12_345);

      recording.stop();
      vi.advanceTimersByTime(2000);
      recording.stop();
      expect(recorder().stop).toHaveBeenCalledOnce();
      expectEverythingReleased();
      expect(screenVideo.stop).toHaveBeenCalledOnce();
      expect(FakeAudioContext.made[0].close).toHaveBeenCalledOnce();
      expect(callbacks.onEnd).not.toHaveBeenCalled();

      recorder().finish(new Blob(["the last"]));
      recorder().dispatchEvent(new Event("stop"));
      expect(callbacks.onEnd).toHaveBeenCalledOnce();
      const [ended] = callbacks.onEnd.mock.calls[0];
      expect(ended).toMatchObject({
        mimeType: "video/webm",
        durationSeconds: 12.3,
        withVoice: true,
        voiceRefused: false,
      });
      expect(ended.blob.type).toBe("video/webm");
      expect(await ended.blob.text()).toBe("first second, the last");

      const ticks = callbacks.onTick.mock.calls.length;
      const levels = callbacks.onLevel.mock.calls.length;
      vi.advanceTimersByTime(5000);
      expect(callbacks.onTick).toHaveBeenCalledTimes(ticks);
      expect(callbacks.onLevel).toHaveBeenCalledTimes(levels);
      expect(callbacks.onFailure).not.toHaveBeenCalled();
    });

    it(`stops by itself at ${MAX_RECORDING_SECONDS} seconds`, async () => {
      const callbacks = listeners();
      await startScreenRecording(true, callbacks);

      vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000 - 1);
      expect(recorder().stop).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(recorder().stop).toHaveBeenCalledOnce();
      expect(callbacks.onTick).toHaveBeenLastCalledWith(MAX_RECORDING_SECONDS);
      expectEverythingReleased();

      recorder().finish(new Blob(["five minutes"]));
      expect(callbacks.onEnd).toHaveBeenCalledOnce();
      expect(callbacks.onEnd.mock.calls[0][0].durationSeconds).toBe(
        MAX_RECORDING_SECONDS
      );
      vi.advanceTimersByTime(5000);
      expect(callbacks.onTick).toHaveBeenCalledTimes(MAX_RECORDING_SECONDS);
    });

    it(`stops at ${MAX_RECORDING_SECONDS} seconds by a timer of its own, when no tick comes`, async () => {
      // A hidden tab can hold a repeating timer back for a minute at a time.
      vi.spyOn(globalThis, "setInterval").mockImplementation(
        () => 0 as unknown as ReturnType<typeof setInterval>
      );
      const callbacks = listeners();
      await startScreenRecording(false, callbacks);

      vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000 - 1);
      expect(recorder().stop).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(recorder().stop).toHaveBeenCalledOnce();
      expect(callbacks.onTick).not.toHaveBeenCalled();
    });

    it(`never says a recording lasted more than ${MAX_RECORDING_SECONDS} seconds, when its stop came late`, async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(true, callbacks);
      vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000 - 1000);
      const now = performance.now.bind(performance);
      vi.spyOn(performance, "now").mockImplementationOnce(() => now() + 1200);

      recording.stop();
      recorder().finish(new Blob(["five minutes and a moment"]));

      expect(callbacks.onEnd.mock.calls[0][0].durationSeconds).toBe(
        MAX_RECORDING_SECONDS
      );
    });

    it("ends when the browser's own Stop sharing is used", async () => {
      const callbacks = listeners();
      await startScreenRecording(true, callbacks);
      vi.advanceTimersByTime(4000);

      screenVideo.endSharing();
      expect(recorder().stop).toHaveBeenCalledOnce();
      expectEverythingReleased();

      recorder().finish(new Blob(["four seconds"]));
      expect(callbacks.onEnd).toHaveBeenCalledOnce();
      expect(callbacks.onEnd.mock.calls[0][0].durationSeconds).toBe(4);
    });

    it("ends cleanly when the browser stops the recorder by itself", async () => {
      const callbacks = listeners();
      await startScreenRecording(true, callbacks);
      vi.advanceTimersByTime(2000);

      recorder().state = "inactive";
      recorder().finish(new Blob(["two seconds"]));

      expect(recorder().stop).not.toHaveBeenCalled();
      expectEverythingReleased();
      expect(callbacks.onEnd).toHaveBeenCalledOnce();
      expect(callbacks.onEnd.mock.calls[0][0].durationSeconds).toBe(2);
    });

    it("throws the recording away on discard(), with no onEnd or onFailure, and lets everything go", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(true, callbacks);
      recorder().deliver(new Blob(["a moment"]));
      vi.advanceTimersByTime(3000);

      recording.discard();
      expect(recorder().stop).toHaveBeenCalledOnce();
      expectEverythingReleased();

      recorder().finish(new Blob(["the last"]));
      recorder().dispatchEvent(new Event("error"));
      recording.stop();
      vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000);
      expect(callbacks.onEnd).not.toHaveBeenCalled();
      expect(callbacks.onFailure).not.toHaveBeenCalled();
      expect(callbacks.onTick).toHaveBeenCalledTimes(3);
    });

    it("throws the recording away on discard() after stop(), before the data is in", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(false, callbacks);
      recorder().deliver(new Blob(["a moment"]));

      recording.stop();
      recording.discard();
      recorder().finish(new Blob(["the last"]));

      expect(callbacks.onEnd).not.toHaveBeenCalled();
      expect(callbacks.onFailure).not.toHaveBeenCalled();
    });

    it("gives onFailure once, not onEnd, when the recorder fails, and lets everything go", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(true, callbacks);
      recorder().deliver(new Blob(["a moment"]));

      recorder().dispatchEvent(new Event("error"));
      recorder().dispatchEvent(new Event("error"));
      expect(callbacks.onFailure).toHaveBeenCalledOnce();
      expect(recorder().stop).toHaveBeenCalledOnce();
      expectEverythingReleased();

      recorder().finish(new Blob(["after the error"]));
      recording.stop();
      expect(callbacks.onEnd).not.toHaveBeenCalled();
      expect(callbacks.onFailure).toHaveBeenCalledOnce();
    });

    it("gives onFailure, not onEnd, when the recording holds no data", async () => {
      const callbacks = listeners();
      const recording = await startScreenRecording(false, callbacks);

      recording.stop();
      recorder().finish(new Blob([]));

      expect(callbacks.onFailure).toHaveBeenCalledOnce();
      expect(callbacks.onEnd).not.toHaveBeenCalled();
    });
  });
});
