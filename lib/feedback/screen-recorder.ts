/**
 * Records the screen, with the voice if wanted, for a feedback report: showing
 * the team a problem or an idea is often clearer than describing it
 * (DIAAT-461). The browser's own prompt asks what to share, and nothing is
 * recorded until the person agrees. Only the microphone is heard, never the
 * tab's or the computer's own sound. A recording lasts five minutes at most.
 * Once it has started, it ends with one call to `onEnd`, or to `onFailure`,
 * unless it is discarded.
 */

export const MAX_RECORDING_SECONDS = 300;
export const WARNING_AT_SECONDS = 270;

// Best first: at the same bit rate VP9 keeps a screen's text sharpest, and
// older Safari records only MP4.
const RECORDING_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
] as const;
type RecordingType = (typeof RECORDING_TYPES)[number];

// BenchNotes' own tab first: Chrome otherwise leaves the tab that asks out of
// its list. Neither option is in TypeScript's DOM types yet, and a browser that
// does not know them ignores them.
const SHARE_OPTIONS: DisplayMediaStreamOptions & {
  preferCurrentTab: boolean;
  selfBrowserSurface: "include" | "exclude";
} = {
  video: { frameRate: { ideal: 10, max: 15 } },
  audio: false,
  preferCurrentTab: true,
  selfBrowserSurface: "include",
};

// About 40 MB for five minutes.
const VIDEO_BITS_PER_SECOND = 1_000_000;
const AUDIO_BITS_PER_SECOND = 64_000;

const DATA_EVERY_MS = 1000;
const TICK_EVERY_MS = 1000;
const LEVEL_EVERY_MS = 100;

// Speech seldom moves the samples a quarter of their range, so the meter shows
// four times the level, up to full.
const LEVEL_SCALE = 4;

export type RecordingProblem = "refused" | "unsupported" | "failed";

export class RecordingProblemError extends Error {
  readonly problem: RecordingProblem;

  constructor(problem: RecordingProblem) {
    super(`Screen recording ${problem}`);
    this.name = "RecordingProblemError";
    this.problem = problem;
  }
}

export interface ScreenRecording {
  blob: Blob;
  mimeType: "video/webm" | "video/mp4";
  durationSeconds: number;
  withVoice: boolean;
  voiceRefused: boolean;
}

export interface RecordingCallbacks {
  onTick?(seconds: number): void;
  onLevel?(level: number): void;
  onWarning?(): void;
  onEnd(recording: ScreenRecording): void;
  onFailure?(): void;
}

export interface ActiveRecording {
  readonly withVoice: boolean;
  readonly voiceRefused: boolean;
  stop(): void;
  discard(): void;
}

function supportedType(): RecordingType | undefined {
  if (
    typeof globalThis.navigator?.mediaDevices?.getDisplayMedia !== "function" ||
    typeof MediaRecorder === "undefined"
  ) {
    return undefined;
  }
  return RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

export function canRecordScreen(): boolean {
  return supportedType() !== undefined;
}

function isRefusal(error: unknown): boolean {
  return error instanceof DOMException && error.name === "NotAllowedError";
}

function stopTracks(streams: Array<MediaStream | null>): void {
  for (const stream of streams) {
    for (const track of stream?.getTracks() ?? []) track.stop();
  }
}

// Its prompt can stay open for good. Called off meanwhile (the form closed),
// the start ends at once, and a microphone given after is let go.
function askForMicrophone(signal?: AbortSignal): Promise<MediaStream | null> {
  const asking = (async () => {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch {
      return null;
    }
  })();
  if (signal === undefined) return asking;
  return new Promise((resolve, reject) => {
    const callOff = () => {
      void asking.then((microphone) => stopTracks([microphone]));
      reject(signal.reason);
    };
    signal.addEventListener("abort", callOff, { once: true });
    void asking.then((microphone) => {
      signal.removeEventListener("abort", callOff);
      resolve(microphone);
    });
  });
}

function voiceLevel(samples: Uint8Array): number {
  let sum = 0;
  for (const sample of samples) {
    const offset = (sample - 128) / 128;
    sum += offset * offset;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * LEVEL_SCALE);
}

function startVoiceMeter(
  microphone: MediaStream,
  onLevel: (level: number) => void
): () => void {
  let opened: AudioContext | null = null;
  try {
    const context = new AudioContext();
    opened = context;
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(microphone).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      onLevel(voiceLevel(samples));
    }, LEVEL_EVERY_MS);
    return () => {
      clearInterval(timer);
      void context.close().catch(() => undefined);
    };
  } catch {
    // No AudioContext, or it cannot listen: the recording goes on without the meter.
    void opened?.close().catch(() => undefined);
    return () => undefined;
  }
}

function beginRecording(
  type: RecordingType,
  screen: MediaStream,
  microphone: MediaStream | null,
  voiceRefused: boolean,
  callbacks: RecordingCallbacks
): ActiveRecording {
  const [video] = screen.getVideoTracks();
  // Sharing can be stopped while the microphone's prompt is open.
  if (video.readyState === "ended") throw new RecordingProblemError("refused");
  const recorder = new MediaRecorder(
    new MediaStream([video, ...(microphone?.getAudioTracks() ?? [])]),
    {
      mimeType: type,
      videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    }
  );
  const mimeType = type.split(";")[0] as ScreenRecording["mimeType"];
  const withVoice = microphone !== null;
  let chunks: Blob[] = [];
  let stoppedAt = 0;
  let stopped = false;
  let done = false;
  let warned = false;

  function stop(): void {
    if (stopped) return;
    stopped = true;
    stoppedAt = performance.now();
    clearInterval(ticker);
    clearTimeout(deadline);
    stopVoiceMeter();
    if (recorder.state !== "inactive") recorder.stop();
    stopTracks([screen, microphone]);
  }

  function fail(): void {
    if (done) return;
    done = true;
    chunks = [];
    stop();
    callbacks.onFailure?.();
  }

  recorder.addEventListener("dataavailable", (event) => {
    if (!done) chunks.push(event.data);
  });
  recorder.addEventListener("error", fail);
  recorder.addEventListener("stop", () => {
    if (done) return;
    // The recorder also stops by itself when what it records has ended.
    stop();
    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size === 0) {
      fail();
      return;
    }
    done = true;
    callbacks.onEnd({
      blob,
      mimeType,
      // A stop the browser made late (a background tab's timers) still counts as five minutes.
      durationSeconds: Math.min(
        MAX_RECORDING_SECONDS,
        Math.round((stoppedAt - startedAt) / 100) / 10
      ),
      withVoice,
      voiceRefused,
    });
  });

  recorder.start(DATA_EVERY_MS);
  const startedAt = performance.now();
  const ticker = setInterval(() => {
    // An interval can fire a moment early or late: the nearest whole second is
    // the one it marks.
    const seconds = Math.round((performance.now() - startedAt) / 1000);
    callbacks.onTick?.(seconds);
    if (seconds >= WARNING_AT_SECONDS && !warned) {
      warned = true;
      callbacks.onWarning?.();
    }
  }, TICK_EVERY_MS);
  // One timer, not the ticker's 300th tick: a hidden tab holds back a repeating
  // timer far longer than a single one.
  const deadline = setTimeout(stop, MAX_RECORDING_SECONDS * 1000);
  const stopVoiceMeter =
    microphone && callbacks.onLevel
      ? startVoiceMeter(microphone, callbacks.onLevel)
      : () => undefined;
  video.addEventListener("ended", stop);

  return {
    withVoice,
    voiceRefused,
    stop,
    discard() {
      done = true;
      chunks = [];
      stop();
    },
  };
}

/**
 * Asks for the screen, then the microphone if `withVoice`, and starts
 * recording. Once `signal` is aborted the start ends with its reason, and
 * whatever the browser gave or gives is let go.
 */
export async function startScreenRecording(
  withVoice: boolean,
  callbacks: RecordingCallbacks,
  signal?: AbortSignal
): Promise<ActiveRecording> {
  const type = supportedType();
  if (type === undefined) throw new RecordingProblemError("unsupported");
  let screen: MediaStream;
  try {
    // Asked before any await: some browsers open this prompt only straight after a click.
    screen = await navigator.mediaDevices.getDisplayMedia(SHARE_OPTIONS);
  } catch (error) {
    throw new RecordingProblemError(isRefusal(error) ? "refused" : "failed");
  }
  let microphone: MediaStream | null = null;
  try {
    signal?.throwIfAborted();
    if (withVoice) microphone = await askForMicrophone(signal);
  } catch (error) {
    stopTracks([screen]);
    throw error;
  }
  try {
    return beginRecording(
      type,
      screen,
      microphone,
      withVoice && microphone === null,
      callbacks
    );
  } catch (error) {
    stopTracks([screen, microphone]);
    throw error instanceof RecordingProblemError
      ? error
      : new RecordingProblemError("failed");
  }
}
