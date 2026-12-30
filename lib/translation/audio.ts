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

/**
 * Opens the microphone and streams it, through the PCM worklet, as 16 kHz
 * 16-bit mono frames of about 100 ms. Each frame is handed to `onFrame` as an
 * ArrayBuffer ready to send.
 */
export async function startAudioCapture(
  onFrame: (frame: ArrayBuffer) => void
): Promise<AudioCapture> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new MicrophoneError(
      "no_microphone",
      "This browser has no microphone access"
    );
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (error) {
    throw microphoneError(error);
  }

  const stopTracks = () => {
    for (const track of stream.getTracks()) track.stop();
  };

  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    await context.audioWorklet.addModule(PCM_WORKLET_URL);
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
    if (context.state === "suspended") await context.resume();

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
