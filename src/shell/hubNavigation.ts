import {
  PLAYER_LED_MASKS,
  triggerOff,
  triggerSlopeFeedback,
  triggerVibration,
  triggerWeapon,
  type AdaptiveTriggerSpec,
} from '@shared/dualsense';
import { clamp } from '@shared/math';

export type InputModality = 'dualsense' | 'gamepad' | 'kbm';

export interface SensorLabTriggerProfile {
  id: 'OFF' | 'SPRING' | 'DETENT' | 'PULSE';
  label: string;
  spec: AdaptiveTriggerSpec;
}

export const SENSOR_LAB_PROFILES: readonly SensorLabTriggerProfile[] = [
  {
    id: 'OFF',
    label: 'OFF',
    spec: triggerOff(),
  },
  {
    id: 'SPRING',
    label: 'SPRING',
    spec: triggerSlopeFeedback(1, 9, 2, 8),
  },
  {
    id: 'DETENT',
    label: 'DETENT',
    spec: triggerWeapon(3, 6, 8),
  },
  {
    id: 'PULSE',
    label: 'PULSE',
    spec: triggerVibration(1, 6, 26),
  },
] as const;

/**
 * Mechanical R2 detent programmed on the DualSense while browsing the Console Hub.
 * Official Sony PS5 Weapon (`0x25`) wall between zones 4..6 with crisp mechanical breakaway.
 */
export const HUB_R2_DETENT_SPEC: AdaptiveTriggerSpec = triggerWeapon(4, 6, 7);

export const HUB_L2_IDLE_SPEC: AdaptiveTriggerSpec = triggerOff();

export function wrapIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((current + delta) % count) + count) % count;
}

/**
 * Maps 0-based experience slot (0 -> 01, 1 -> 02, 2 -> 03, ...) to DualSense Player LEDs.
 */
export function slotPlayerLedMask(slotIndex: number): number {
  const step = clamp(Math.floor(slotIndex) + 1, 1, PLAYER_LED_MASKS.length - 1);
  return PLAYER_LED_MASKS[step];
}

export interface StickRepeatState {
  dir: -1 | 0 | 1;
  cooldownMs: number;
}

export function createStickRepeatState(): StickRepeatState {
  return { dir: 0, cooldownMs: 0 };
}

/**
 * Clean debounced Left Stick horizontal navigator with hysteresis (0.58 engage / 0.28 release)
 * so analog stick browsing never double-skips columns.
 */
export function stepStickHorizontalRepeat(
  state: StickRepeatState,
  axisX: number,
  dtMs: number
): { delta: -1 | 0 | 1; next: StickRepeatState } {
  const ENGAGE = 0.58;
  const RELEASE = 0.28;
  const INITIAL_REPEAT_MS = 320;
  const SUBSEQUENT_REPEAT_MS = 210;

  if (Math.abs(axisX) < RELEASE) {
    return { delta: 0, next: { dir: 0, cooldownMs: 0 } };
  }

  const desiredDir: -1 | 0 | 1 =
    axisX >= ENGAGE ? 1 : axisX <= -ENGAGE ? -1 : state.dir;

  if (desiredDir === 0) {
    return { delta: 0, next: { dir: 0, cooldownMs: 0 } };
  }

  if (desiredDir !== state.dir) {
    return {
      delta: desiredDir,
      next: { dir: desiredDir, cooldownMs: INITIAL_REPEAT_MS },
    };
  }

  const remaining = state.cooldownMs - dtMs;
  if (remaining <= 0) {
    return {
      delta: desiredDir,
      next: { dir: desiredDir, cooldownMs: SUBSEQUENT_REPEAT_MS },
    };
  }

  return {
    delta: 0,
    next: { dir: desiredDir, cooldownMs: remaining },
  };
}

export interface R2DetentState {
  armed: boolean;
  fired: boolean;
}

export function createR2DetentState(initialR2 = 0): R2DetentState {
  return {
    armed: initialR2 < 0.25,
    fired: false,
  };
}

export const R2_DETENT_BREAK_THRESHOLD = 0.72;
export const R2_DETENT_REARM_THRESHOLD = 0.24;

/**
 * Progressive R2 trigger tension + mechanical breakaway detector.
 * Returns normalized `tension` (0..1 up to the detent) and one-shot `launched`.
 */
export function stepR2Detent(
  state: R2DetentState,
  r2Value: number
): { tension: number; launched: boolean; next: R2DetentState } {
  const r2 = clamp(r2Value, 0, 1);

  if (!state.armed) {
    if (r2 <= R2_DETENT_REARM_THRESHOLD) {
      return { tension: 0, launched: false, next: { armed: true, fired: false } };
    }
    return { tension: 0, launched: false, next: state };
  }

  if (state.fired) {
    if (r2 <= R2_DETENT_REARM_THRESHOLD) {
      return { tension: 0, launched: false, next: { armed: true, fired: false } };
    }
    return { tension: 1, launched: false, next: state };
  }

  const tension = clamp(r2 / R2_DETENT_BREAK_THRESHOLD, 0, 1);
  if (r2 >= R2_DETENT_BREAK_THRESHOLD) {
    return {
      tension: 1,
      launched: true,
      next: { armed: true, fired: true },
    };
  }

  return { tension, launched: false, next: state };
}
