export const PCM_WORKLET_URL = "/worklets/translation-pcm.js";
export const PCM_PROCESSOR = "translation-pcm";

export interface AudioCapture {
  stop: () => void;
  setPaused?: (paused: boolean) => void;
}

export class MicrophoneError extends Error {
  constructor(
    readonly kind: "microphone_blocked" | "no_microphone",
    message: string
  ) {
    super(message);
    this.name = "MicrophoneError";
  }
}

function microphoneError(error: unknown): MicrophoneError {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return new MicrophoneError("no_microphone", "No microphone was found");
  }
  return new MicrophoneError(
    "microphone_blocked",
    "The browser did not allow the microphone"
  );
}

// Rejects as soon as the signal aborts, so a step that never settles can't
// hold the microphone open after the session has gone.
function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/**
 * Opens the microphone and streams it, through the PCM worklet, as 16 kHz
 * 16-bit mono frames of about 100 ms. Each frame is handed to `onFrame` as an
 * ArrayBuffer ready to send.
 */
export async function startAudioCapture(
  onFrame: (frame: ArrayBuffer) => void,
  signal?: AbortSignal
): Promise<AudioCapture> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new MicrophoneError(
      "no_microphone",
      "This browser has no microphone access"
    );
  }
  signal?.throwIfAborted();
  const request = navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  let stream: MediaStream;
  try {
    stream = await request;
  } catch (error) {
    throw microphoneError(error);
  }

  const stopTracks = () => {
    for (const track of stream.getTracks()) track.stop();
  };

  let context: AudioContext | undefined;
  try {
    signal?.throwIfAborted();
    context = new AudioContext();
    await abortable(context.audioWorklet.addModule(PCM_WORKLET_URL), signal);
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, PCM_PROCESSOR, {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    node.port.onmessage = (event: MessageEvent) => {
      if (event.data instanceof ArrayBuffer) onFrame(event.data);
    };
    source.connect(node);
    if (context.state === "suspended") {
      await abortable(context.resume(), signal);
    }

    const audio = context;
    return {
      setPaused: (paused) => node.port.postMessage(paused ? "pause" : "resume"),
      stop: () => {
        node.port.onmessage = null;
        node.port.postMessage("stop");
        source.disconnect();
        stopTracks();
        void audio.close().catch(() => undefined);
      },
    };
  } catch (error) {
    stopTracks();
    void context?.close().catch(() => undefined);
    throw error;
  }
}
