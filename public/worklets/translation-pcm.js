// Loaded with audioWorklet.addModule from this origin: the CSP's script-src
// allows 'self' but not blob:. Also imported by the unit tests, so the
// processor is only registered inside an AudioWorkletGlobalScope.

export const TARGET_SAMPLE_RATE = 16000;
export const FRAME_MS = 100;

/**
 * @param {number} sample
 * @returns {number}
 */
export function toInt16(sample) {
  const clamped = Math.max(-1, Math.min(1, sample));
  return Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
}

/**
 * Downsamples float audio to mono 16-bit little-endian PCM at `outputRate` by
 * averaging the input samples each output sample spans, and cuts it into
 * frames of `frameMs`. State carries across calls, so blocks of any size give
 * the same frames as one long block.
 */
export class Pcm16Encoder {
  /**
   * @param {number} inputRate
   * @param {number} [outputRate]
   * @param {number} [frameMs]
   */
  constructor(inputRate, outputRate = TARGET_SAMPLE_RATE, frameMs = FRAME_MS) {
    if (!(inputRate > 0) || !(outputRate > 0)) {
      throw new RangeError("Sample rates must be positive");
    }
    this.ratio = inputRate / outputRate;
    this.frameSamples = Math.round((outputRate * frameMs) / 1000);
    /** @type {Float32Array} */
    this.carry = new Float32Array(0);
    this.carryStart = 0;
    this.emitted = 0;
    this.newFrame();
  }

  newFrame() {
    this.frame = new DataView(new ArrayBuffer(this.frameSamples * 2));
    this.filled = 0;
  }

  /**
   * @param {Float32Array} input
   * @returns {ArrayBuffer[]} the frames completed by this input
   */
  push(input) {
    const buffer = new Float32Array(this.carry.length + input.length);
    buffer.set(this.carry);
    buffer.set(input, this.carry.length);

    /** @type {ArrayBuffer[]} */
    const frames = [];
    for (;;) {
      // Spans come from the output sample's index, not a running sum, so
      // rounding cannot drift with the block size.
      const start = Math.floor(this.emitted * this.ratio) - this.carryStart;
      const end = Math.max(
        start + 1,
        Math.floor((this.emitted + 1) * this.ratio) - this.carryStart
      );
      if (end > buffer.length) break;
      let sum = 0;
      for (let i = start; i < end; i++) sum += buffer[i];
      this.frame.setInt16(this.filled * 2, toInt16(sum / (end - start)), true);
      this.filled += 1;
      this.emitted += 1;
      if (this.filled === this.frameSamples) {
        frames.push(this.frame.buffer);
        this.newFrame();
      }
    }
    const keep = Math.floor(this.emitted * this.ratio) - this.carryStart;
    this.carry = buffer.slice(keep);
    this.carryStart += keep;
    return frames;
  }
}

/**
 * @param {Float32Array[]} channels
 * @returns {Float32Array | undefined}
 */
export function mixToMono(channels) {
  if (!channels || channels.length === 0) return undefined;
  if (channels.length === 1) return channels[0];
  const mono = new Float32Array(channels[0].length);
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length;
  }
  return mono;
}

const scope = /** @type {any} */ (globalThis);
if (
  typeof scope.registerProcessor === "function" &&
  typeof scope.AudioWorkletProcessor === "function"
) {
  class TranslationPcmProcessor extends scope.AudioWorkletProcessor {
    constructor() {
      super();
      this.encoder = new Pcm16Encoder(scope.sampleRate);
      this.running = true;
      this.paused = false;
      this.port.onmessage = (/** @type {MessageEvent} */ event) => {
        if (event.data === "stop") this.running = false;
        if (event.data === "pause" || event.data === "resume") {
          this.paused = event.data === "pause";
          this.encoder = new Pcm16Encoder(scope.sampleRate);
        }
      };
    }

    /** @param {Float32Array[][]} inputs */
    process(inputs) {
      const mono = this.paused ? undefined : mixToMono(inputs[0]);
      if (mono) {
        for (const frame of this.encoder.push(mono)) {
          this.port.postMessage(frame, [frame]);
        }
      }
      return this.running;
    }
  }
  scope.registerProcessor("translation-pcm", TranslationPcmProcessor);
}
