import { describe, expect, it } from "vitest";
import {
  mixToMono,
  Pcm16Encoder,
  toInt16,
} from "@/public/worklets/translation-pcm.js";

const samples = (frame: ArrayBuffer) => {
  const view = new DataView(frame);
  return Array.from({ length: frame.byteLength / 2 }, (_, i) =>
    view.getInt16(i * 2, true)
  );
};

describe("toInt16", () => {
  it("maps -1..1 to the full signed 16-bit range and clamps beyond it", () => {
    expect(toInt16(0)).toBe(0);
    expect(toInt16(1)).toBe(32767);
    expect(toInt16(-1)).toBe(-32768);
    expect(toInt16(2)).toBe(32767);
    expect(toInt16(-3)).toBe(-32768);
    expect(toInt16(0.5)).toBe(16384);
  });
});

describe("Pcm16Encoder", () => {
  it("cuts 48 kHz input into 100 ms frames of 1600 samples at 16 kHz", () => {
    const encoder = new Pcm16Encoder(48000);
    const frames = encoder.push(new Float32Array(48000).fill(0.25));
    expect(frames).toHaveLength(10);
    for (const frame of frames) {
      expect(frame.byteLength).toBe(3200);
      expect(new Set(samples(frame))).toEqual(new Set([toInt16(0.25)]));
    }
  });

  it("averages the input samples each output sample covers", () => {
    const encoder = new Pcm16Encoder(48000, 16000, 1000 / 16000);
    const [frame] = encoder.push(new Float32Array([0.3, 0.6, 0.9]));
    expect(samples(frame)).toEqual([toInt16(0.6)]);
  });

  it("writes little-endian samples", () => {
    const encoder = new Pcm16Encoder(16000, 16000, 1000 / 16000);
    const [frame] = encoder.push(new Float32Array([1]));
    expect(Array.from(new Uint8Array(frame))).toEqual([0xff, 0x7f]);
  });

  it("gives the same frames whatever the block size (the worklet's 128-sample quanta)", () => {
    const input = Float32Array.from({ length: 44100 }, (_, i) =>
      Math.sin(i / 20)
    );
    const whole = new Pcm16Encoder(44100).push(input);
    const chunked = new Pcm16Encoder(44100);
    const frames: ArrayBuffer[] = [];
    for (let i = 0; i < input.length; i += 128) {
      frames.push(...chunked.push(input.subarray(i, i + 128)));
    }
    expect(frames.map(samples)).toEqual(whole.map(samples));
    expect(whole).toHaveLength(10);
  });

  it("holds back a partial frame until it is full", () => {
    const encoder = new Pcm16Encoder(48000);
    expect(encoder.push(new Float32Array(4000))).toEqual([]);
    expect(encoder.push(new Float32Array(800))).toHaveLength(1);
  });

  it("refuses a rate that is not positive", () => {
    expect(() => new Pcm16Encoder(0)).toThrow(RangeError);
  });
});

describe("mixToMono", () => {
  it("averages the channels, and passes one channel through", () => {
    const left = new Float32Array([1, 0]);
    const right = new Float32Array([0, 1]);
    expect(Array.from(mixToMono([left, right]) ?? [])).toEqual([0.5, 0.5]);
    expect(mixToMono([left])).toBe(left);
    expect(mixToMono([])).toBeUndefined();
  });
});
