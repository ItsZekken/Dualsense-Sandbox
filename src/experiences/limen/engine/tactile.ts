import {
  playerLedMaskFromLevel,
  type AdaptiveTriggerSpec,
  type DualSenseOutputReport,
} from '@shared/dualsense';
import { clamp, safeFinite } from '@shared/math';
import type { AudioMetrics, RGB, SingularityState, WorldConfig } from './types';

/**
 * Synthesizes LIMEN tactile output parameters from World config, live Audio metrics,
 * trigger positions, Resonance Singularity state, and impulse envelopes.
 */
export function computeTactileOutput(options: {
  world: WorldConfig;
  r2: number;
  l2: number;
  audio: AudioMetrics;
  audioReactiveHaptics: boolean;
  singularity: SingularityState;
  bloomPulse: number;
  clickPulse: number;
  flashColor: RGB | null;
  timeSec: number;
}): DualSenseOutputReport {
  const {
    world,
    r2,
    l2,
    audio,
    audioReactiveHaptics,
    singularity,
    bloomPulse,
    clickPulse,
    flashColor,
    timeSec,
  } = options;

  // --- Adaptive Trigger R2 ("Tension / Excitation") ---
  let r2Trigger: AdaptiveTriggerSpec;
  if (singularity.phase === 'charging' || singularity.phase === 'armed') {
    const freq = Math.round(28 + singularity.charge * 46);
    const amp = Math.round(110 + singularity.charge * 145);
    r2Trigger = { mode: 0x06, p1: freq, p2: amp, p3: 0x20 };
  } else {
    r2Trigger = {
      mode: 0x02,
      p1: world.r2WallStart,
      p2: world.r2WallEnd,
      p3: world.r2WallForce,
    };
  }

  // --- Adaptive Trigger L2 ("Gravity / Time") ---
  let l2Trigger: AdaptiveTriggerSpec;
  if (singularity.phase === 'charging' || singularity.phase === 'armed') {
    const freq = Math.round(22 + singularity.charge * 36);
    const amp = Math.round(95 + singularity.charge * 140);
    l2Trigger = { mode: 0x06, p1: freq, p2: amp, p3: 0x18 };
  } else if (l2 > 0.08) {
    const freq = Math.round(clamp(world.l2PulseFreq + audio.subEnergy * 18, 8, 60));
    const amp = Math.round(clamp(world.l2PulseAmp + l2 * 95, 30, 235));
    l2Trigger = { mode: 0x06, p1: freq, p2: amp, p3: 0x15 };
  } else {
    l2Trigger = { mode: 0x01, p1: 0x10, p2: 0x60, p3: 0x00 };
  }

  // --- Dual Haptic Motors ---
  let lowLeft = 0;
  let highRight = 0;

  if (audioReactiveHaptics) {
    lowLeft += safeFinite(audio.subEnergy) * 145;
    highRight += safeFinite(audio.transient) * 130 + safeFinite(audio.highEnergy) * 55;
  }

  if (r2 > 0.72) {
    const overWall = (r2 - 0.72) / 0.28;
    highRight += 42 + overWall * 58;
    lowLeft += overWall * 32;
  }

  if (l2 > 0.1) {
    const pulseWave = 0.5 + 0.5 * Math.sin(timeSec * (world.arpBpm / 60) * Math.PI * 2);
    lowLeft += l2 * pulseWave * 75;
  }

  if (singularity.phase === 'charging' || singularity.phase === 'armed') {
    lowLeft += singularity.charge * 125;
    highRight += singularity.charge * 145;
  } else if (singularity.resolutionDecay > 0.01) {
    const exhale = singularity.resolutionDecay * singularity.resolutionDecay;
    lowLeft += exhale * 110;
    highRight += exhale * 45;
  }

  lowLeft += bloomPulse * 210;
  highRight += bloomPulse * 95 + clickPulse * 145;

  // --- Lightbar RGB ---
  const energyBoost = 0.75 + clamp(audio.rms * 0.65, 0, 0.45);
  let r = world.lightbarRgb.r * energyBoost;
  let g = world.lightbarRgb.g * energyBoost;
  let b = world.lightbarRgb.b * energyBoost;

  if (flashColor) {
    r = r * 0.35 + flashColor.r * 0.65;
    g = g * 0.35 + flashColor.g * 0.65;
    b = b * 0.35 + flashColor.b * 0.65;
  }

  if (singularity.charge > 0.05) {
    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 14);
    const t = singularity.charge;
    r = r * (1 - t) + 255 * pulse * t;
    g = g * (1 - t) + 236 * pulse * t;
    b = b * (1 - t) + 185 * pulse * t;
  } else if (singularity.flashIntensity > 0.02) {
    const t = singularity.flashIntensity;
    r = r * (1 - t) + 255 * t;
    g = g * (1 - t) + 250 * t;
    b = b * (1 - t) + 238 * t;
  }

  const playerLedLevel = clamp(
    Math.max(audio.rms * 1.45, singularity.charge, singularity.resolutionDecay * 0.9),
    0,
    1
  );

  return {
    rumbleRightHigh: clamp(highRight, 0, 255),
    rumbleLeftLow: clamp(lowLeft, 0, 255),
    r2: r2Trigger,
    l2: l2Trigger,
    playerLedMask: playerLedMaskFromLevel(playerLedLevel),
    lightbar: {
      r: clamp(r, 0, 255),
      g: clamp(g, 0, 255),
      b: clamp(b, 0, 255),
    },
  };
}
