import { clamp } from '../math';

/**
 * Shared procedural Web Audio utilities used by all zero-asset audio engines.
 */

export function createAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    return new AudioCtx();
  } catch {
    return null;
  }
}

export interface MasterBusOptions {
  threshold?: number;
  knee?: number;
  ratio?: number;
  attack?: number;
  release?: number;
  initialGain?: number;
}

export interface MasterBus {
  compressor: DynamicsCompressorNode;
  masterGain: GainNode;
}

export function createMasterBus(
  ctx: AudioContext,
  options: MasterBusOptions = {}
): MasterBus {
  const now = ctx.currentTime;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(options.threshold ?? -16, now);
  compressor.knee.setValueAtTime(options.knee ?? 18, now);
  compressor.ratio.setValueAtTime(options.ratio ?? 6, now);
  compressor.attack.setValueAtTime(options.attack ?? 0.004, now);
  compressor.release.setValueAtTime(options.release ?? 0.22, now);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(clamp(options.initialGain ?? 0.78, 0, 1.5), now);

  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  return { compressor, masterGain };
}

/**
 * Deterministic Mulberry32 PRNG in [-1, 1] for reproducible impulse responses and textures.
 */
export function createMulberry32Signed(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * Generates a stereo Paul Kellet pink noise AudioBuffer.
 */
export function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 4.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.05;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

/**
 * Generates a stereo blended white/brown textured noise buffer (ideal for road, gravel, tire foley).
 */
export function createTexturedNoiseBuffer(ctx: AudioContext, durationSec = 2.0): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = white * 0.65 + last * 0.9;
    }
  }
  return buffer;
}

/**
 * Smooth hyperbolic-tangent waveshaper saturation curve.
 */
export function makeTanhSoftClipCurve(
  amount = 2.2,
  samples = 1024
): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const k = Math.max(0.5, amount);
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

/**
 * Asymmetric-friendly warm overdrive waveshaper curve (ideal for engine harmonics).
 */
export function makeOverdriveCurve(
  amount: number,
  samples = 1024
): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const k = Math.max(1, amount);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}
