import {
  PLAYER_LED_MASKS,
  triggerFeedback,
  triggerOff,
  triggerSlopeFeedback,
  triggerVibration,
  type AdaptiveTriggerSpec,
  type DualSenseOutputReport,
} from '@shared/dualsense';
import { clamp, clampByte } from '@shared/math';
import type { ChassisSpec, VehiclePhysicsState } from '../types/motorsport';

export const RPM_PLAYER_LED_MASKS = PLAYER_LED_MASKS;

/**
 * Pure tactile physics-to-haptics mapper for SLIPANGLE // 01 on PS5 DualSense.
 */
export function computeHapticsFromPhysics(
  state: VehiclePhysicsState,
  chassis: ChassisSpec,
  nowSec: number,
  isPlaying: boolean
): DualSenseOutputReport {
  if (!isPlaying) {
    return {
      rumbleLeftLow: 0,
      rumbleRightHigh: 0,
      r2: triggerOff(),
      l2: triggerOff(),
      playerLedMask: 0x04,
      lightbar: { r: 20, g: 20, b: 26 },
    };
  }

  const speedFactor = Math.min(1, state.speedKmh / 140);
  let leftMotor = 0;
  let rightMotor = 0;

  // 1. Asymmetric Left / Right Apex Curb Rumble synced to wheel speed
  const curbWave = Math.sin(state.curbPhase * Math.PI * 2) > 0 ? 1 : 0.22;
  if (state.leftCurbHit && state.speedKmh > 6) {
    leftMotor += (95 + 135 * speedFactor) * curbWave;
  }
  if (state.rightCurbHit && state.speedKmh > 6) {
    rightMotor += (95 + 135 * speedFactor) * curbWave;
  }

  // 2. Surface textures: Gravel, Wood planks, Puddle hydroplane
  if (state.surface === 'gravel' && state.speedKmh > 8) {
    const grain = 0.55 + 0.45 * Math.abs(Math.sin(nowSec * 57 + state.x * 0.3));
    leftMotor += 58 * speedFactor * grain;
    rightMotor += 115 * speedFactor * grain;
  } else if (state.surface === 'wood' && state.speedKmh > 8) {
    const plankPulse = Math.sin(state.woodPhase * Math.PI * 2) > 0.3 ? 1 : 0.1;
    leftMotor += 90 * speedFactor * plankPulse;
    rightMotor += 75 * speedFactor * plankPulse;
  } else if (state.hydroplaning > 0.15) {
    const tug = state.hydroplaning;
    leftMotor += 110 * tug;
    rightMotor += 145 * tug;
  }

  // 3. Dry tarmac / wet tire slip scrub vibration
  const slipIntensity = Math.max(state.rearSlipRatio, state.frontSlipRatio * 0.8);
  if (slipIntensity > 0.25 && state.speedKmh > 18) {
    rightMotor += (slipIntensity - 0.25) * 110;
    leftMotor += (slipIntensity - 0.25) * 45;
  }

  // 4. Mechanical gear shift clunk, handbrake ratchet & wall impact
  if (state.shiftClunkImpulse > 0.05) {
    leftMotor += state.shiftClunkImpulse * 195;
    rightMotor += state.shiftClunkImpulse * 120;
  }
  if (state.handbrakeApplied && state.speedKmh > 12) {
    const ratchet = Math.sin(nowSec * 85) > 0 ? 1 : 0.2;
    rightMotor += 130 * ratchet;
  }
  if (state.wallImpact > 0.05) {
    leftMotor += state.wallImpact * 240;
    rightMotor += state.wallImpact * 210;
  }

  // 5. R2 Adaptive Trigger: Official PS5 SDK cable throttle + live traction breakaway flutter
  let r2: AdaptiveTriggerSpec;
  if (state.tractionBreakaway) {
    const flutterFreq = clamp(
      Math.round(18 + state.rearSlipRatio * 24 + (state.surface === 'gravel' ? 8 : 0)),
      12,
      56
    );
    const flutterAmp = clamp(Math.round(2 + state.rearSlipRatio * 4), 2, 6);
    r2 = triggerVibration(1, flutterAmp, flutterFreq);
  } else {
    const gearWeight = (7 - state.gear) * 0.45;
    const loadStrength = clamp(
      Math.round(2 + gearWeight + state.rpmRatio * 2.5 + (chassis.hasTurbo ? state.boostBar * 0.8 : 0)),
      2,
      7
    );
    r2 = triggerFeedback(1, loadStrength);
  }

  // 6. L2 Adaptive Trigger: Progressive hydraulic brake pedal (SlopeFeedback 0x21) + ABS shudder (0x26)
  let l2: AdaptiveTriggerSpec;
  if (state.absActive) {
    l2 = triggerVibration(1, 7, 34);
  } else {
    const peakBrake = clamp(
      Math.round(4 + chassis.brakePower * 2.2 + speedFactor * 1.6),
      4,
      8
    );
    l2 = triggerSlopeFeedback(1, 9, 2, peakBrake);
  }

  // 7. Player LEDs: Live 5-bar RPM tachometer
  const ledStage = Math.max(0, Math.min(5, Math.floor(state.rpmRatio * 5.6)));
  const playerLedMask = RPM_PLAYER_LED_MASKS[ledStage];

  // 8. Lightbar RGB: Shift light & telemetry indicator
  let lightbarR = 16;
  let lightbarG = 195;
  let lightbarB = 155;

  if (state.revMatchFlashTimer > 0) {
    lightbarR = 255;
    lightbarG = 255;
    lightbarB = 255;
  } else if (state.rpmRatio >= 0.91) {
    const strobe = Math.sin(nowSec * 52) > 0;
    lightbarR = strobe ? 255 : 40;
    lightbarG = 12;
    lightbarB = 8;
  } else if (state.rpmRatio >= 0.72) {
    const t = (state.rpmRatio - 0.72) / 0.19;
    lightbarR = clampByte(210 + 45 * t);
    lightbarG = clampByte(145 - 95 * t);
    lightbarB = 12;
  } else if (state.absActive) {
    lightbarR = 240;
    lightbarG = 45;
    lightbarB = 30;
  } else if (state.hydroplaning > 0.25) {
    lightbarR = 27;
    lightbarG = 92;
    lightbarB = 255;
  }

  return {
    rumbleLeftLow: clampByte(leftMotor),
    rumbleRightHigh: clampByte(rightMotor),
    r2,
    l2,
    playerLedMask,
    lightbar: { r: lightbarR, g: lightbarG, b: lightbarB },
  };
}
