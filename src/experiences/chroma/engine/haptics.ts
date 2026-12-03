import {
  playerLedMaskFromLevel,
  triggerFeedback,
  triggerOff,
  triggerSlopeFeedback,
  triggerVibration,
  triggerWeapon,
  type AdaptiveTriggerSpec,
  type DualSenseOutputReport,
  type RGB,
} from '@shared/dualsense';
import { clamp, clampByte } from '@shared/math';
import type { NozzleId } from '../types';

export interface ChromaHapticsInput {
  psi: number; // 0..100
  nozzleId: NozzleId;
  valveOpen: number; // 0..1
  pigmentRgb: RGB;
  topHitImpulse: number; // 0..1
  bottomHitImpulse: number; // 0..1
  peelVelocity: number; // 0..1 normalized touchpad peel speed
  peelSnapImpulse: number; // 0..1 dry snap when stencil releases
  rulerActive: boolean;
  isCalibrating: boolean;
  timeSec: number;
}

/**
 * Pure tactile mapper for CHROMA // 94 using official Sony PS5 SDK 11-byte
 * adaptive trigger encoders (`0x05`, `0x21`, `0x25`, `0x26`):
 *
 * - R2 Valve: crisp nozzle-specific resistance at healthy PSI (>= 22%); erratic
 *   sputter vibration (`0x26`) at low PSI (< 22%) warning the user to shake the can.
 * - L2: gentle distance spring (`0x21`) or masking ruler lock detent (`0x25`).
 * - Dual Motors: directional top (right/high) vs bottom (left/low) mixing ball clinks,
 *   zipper/velcro clicks during stencil peeling, and subtle valve hiss hum.
 * - Lightbar RGB: exact loaded pigment color (flashing subtle amber/red on low PSI).
 * - Player LEDs: live 5-bar physical PSI meter.
 */
export function computeChromaHaptics(input: ChromaHapticsInput): DualSenseOutputReport {
  if (input.isCalibrating) {
    return {
      rumbleRightHigh: 0,
      rumbleLeftLow: 0,
      r2: triggerOff(),
      l2: triggerOff(),
      playerLedMask: 0x04,
      lightbar: input.pigmentRgb,
    };
  }

  const psiNorm = clamp(input.psi / 100, 0, 1);
  const lowPsi = input.psi < 22;

  // --- 1. R2 Adaptive Trigger: Live Aerosol Valve ---
  let r2: AdaptiveTriggerSpec;
  if (lowPsi) {
    // Low pressure sputter -> irregular vibration pulsing on R2
    const irregularFreq = Math.round(
      clamp(16 + Math.abs(Math.sin(input.timeSec * 11)) * 18, 14, 38)
    );
    const amp = input.psi < 8 ? 3 : 5;
    r2 = triggerVibration(1, amp, irregularFreq);
  } else {
    switch (input.nozzleId) {
      case 'skinny':
        // Firm high-precision mechanical valve bite
        r2 = triggerWeapon(2, 5, 7);
        break;
      case 'soft':
        // Smooth elastic progressive spring
        r2 = triggerSlopeFeedback(1, 8, 2, 6);
        break;
      case 'fat':
        // Broad, fluid high-output resistance
        r2 = triggerFeedback(1, 4);
        break;
      case 'chisel':
      default:
        // Steady high-control calligraphic resistance
        r2 = triggerFeedback(1, 7);
        break;
    }
  }

  // --- 2. L2 Adaptive Trigger: Distance Spring / Masking Ruler ---
  const l2: AdaptiveTriggerSpec = input.rulerActive
    ? triggerWeapon(2, 5, 5)
    : triggerFeedback(2, 3);

  // --- 3. Directional Dual-Actuator Haptics ---
  let rightHigh = 0;
  let leftLow = 0;

  // Mixing ball directional endcap clinks (Top = crisp right/high, Bottom = heavy left/low)
  if (input.topHitImpulse > 0.02) {
    rightHigh += input.topHitImpulse * 235;
    leftLow += input.topHitImpulse * 45;
  }
  if (input.bottomHitImpulse > 0.02) {
    leftLow += input.bottomHitImpulse * 240;
    rightHigh += input.bottomHitImpulse * 60;
  }

  // Subtle pressurized hiss vibration while spraying
  if (input.valveOpen > 0.08 && input.psi > 2) {
    const hissBase = lowPsi ? 55 : 22 + input.valveOpen * 36;
    rightHigh += hissBase;
    if (lowPsi) {
      const cough = Math.sin(input.timeSec * 31) > 0.2 ? 75 : 0;
      leftLow += cough;
    }
  }

  // Stencil peel zipper/velcro tactile ticks synced to touchpad finger velocity
  if (input.peelVelocity > 0.04) {
    const zipWave = Math.sin(input.timeSec * (32 + input.peelVelocity * 55)) > 0 ? 1 : 0.25;
    rightHigh += clamp(input.peelVelocity * 165, 35, 175) * zipWave;
    leftLow += clamp(input.peelVelocity * 75, 15, 85) * zipWave;
  }

  // Dry tactile snap when stencil fully releases
  if (input.peelSnapImpulse > 0.02) {
    rightHigh += input.peelSnapImpulse * 210;
    leftLow += input.peelSnapImpulse * 165;
  }

  // --- 4. Lightbar RGB: Exact Loaded Pigment Color (pulses subtly in low-PSI warning) ---
  let r = input.pigmentRgb.r;
  let g = input.pigmentRgb.g;
  let b = input.pigmentRgb.b;
  if (lowPsi) {
    const warnPulse = 0.5 + 0.5 * Math.sin(input.timeSec * 12);
    const blend = 0.45 * warnPulse;
    r = r * (1 - blend) + 255 * blend;
    g = g * (1 - blend) + 38 * blend;
    b = b * (1 - blend) + 18 * blend;
  }

  // --- 5. Player LEDs: Physical 5-Bar PSI Gauge ---
  let playerLedMask = playerLedMaskFromLevel(psiNorm);
  if (input.psi < 15) {
    // Blinking single reserve LED
    playerLedMask = Math.sin(input.timeSec * 10) > 0 ? 0x04 : 0x00;
  }

  return {
    rumbleRightHigh: clampByte(rightHigh),
    rumbleLeftLow: clampByte(leftLow),
    r2,
    l2,
    playerLedMask,
    lightbar: {
      r: clampByte(r),
      g: clampByte(g),
      b: clampByte(b),
    },
  };
}
