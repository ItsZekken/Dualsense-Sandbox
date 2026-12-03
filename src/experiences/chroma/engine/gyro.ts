import { clamp, expSmoothingAlpha } from '@shared/math';
import type { GripMode } from '../types';

export interface ImuSample {
  gyroX: number; // normalized (-1..1) from DualSense rawGyro / 32768
  gyroY: number;
  gyroZ: number;
  accelX: number; // in G (~1.0 = 1G)
  accelY: number;
  accelZ: number;
}

export interface RemappedGyro {
  aimDx: number; // positive = aim right
  aimDy: number; // positive = aim down
  rollRate: number; // positive = clockwise nozzle rotation
}

export interface GyroAimState {
  x: number; // normalized wall X (0.04..0.96)
  y: number; // normalized wall Y (0.04..0.96)
  nozzleAngleRad: number; // wrist roll angle for CHISEL cap & masking ruler
  biasX: number;
  biasY: number;
  biasZ: number;
  smoothDx: number;
  smoothDy: number;
  smoothRoll: number;
  verticalSign: 1 | -1; // supports both right-hand (+1) and left-hand (-1) 90° vertical hold
  verticalHoldSec: number; // continuous time held in vertical CAN GRIP for auto-unlock
}

export function createGyroAimState(): GyroAimState {
  return {
    x: 0.5,
    y: 0.5,
    nozzleAngleRad: -Math.PI * 0.25,
    biasX: 0,
    biasY: 0,
    biasZ: 0,
    smoothDx: 0,
    smoothDy: 0,
    smoothRoll: 0,
    verticalSign: 1,
    verticalHoldSec: 0,
  };
}

/**
 * Detects whether the DualSense accelerometer gravity vector indicates the controller
 * has been rotated ~90° vertically into CAN GRIP (spray can upright posture).
 */
export function detectCanGripOrientation(
  accelX: number,
  accelY: number,
  accelZ: number
): { isVertical: boolean; sign: 1 | -1 } {
  const absX = Math.abs(accelX);
  const absY = Math.abs(accelY);
  const absZ = Math.abs(accelZ);
  // When rotated 90° vertically, gravity aligns predominantly with the controller X axis (~±1G)
  const isVertical = absX >= 0.62 && absX > absY * 1.15 && absZ < 0.78;
  const sign: 1 | -1 = accelX >= 0 ? 1 : -1;
  return { isVertical, sign };
}

/**
 * Captures the current gyro resting bias offset and recenters the wall reticle cleanly.
 */
export function calibrateGyroBias(
  state: GyroAimState,
  imu: Pick<ImuSample, 'gyroX' | 'gyroY' | 'gyroZ'>
): void {
  state.biasX = imu.gyroX;
  state.biasY = imu.gyroY;
  state.biasZ = imu.gyroZ;
  state.smoothDx = 0;
  state.smoothDy = 0;
  state.smoothRoll = 0;
  state.x = 0.5;
  state.y = 0.5;
  state.nozzleAngleRad = -Math.PI * 0.25;
}

/**
 * Pure 3-axis remapping between vertical 90° CAN GRIP and horizontal STANDARD GRIP.
 *
 * - CAN GRIP: Controller held upright like a spray can (R2 at top under index finger,
 *   touchpad facing thumb). Yawing wrist left/right rotates around controller X; tilting
 *   nozzle up/down rotates around controller Y; twisting the can barrel rotates around Z.
 * - STANDARD GRIP: Controller held horizontally. Yaw = -gyroY, Pitch = -gyroX, Roll = -gyroZ.
 */
export function remapGyroAxes(
  gyroX: number,
  gyroY: number,
  gyroZ: number,
  gripMode: GripMode,
  verticalSign: 1 | -1 = 1
): RemappedGyro {
  if (gripMode === 'CAN') {
    return {
      aimDx: -gyroX * verticalSign - gyroZ * 0.22 * verticalSign,
      aimDy: -gyroY * verticalSign,
      rollRate: -gyroZ,
    };
  }
  return {
    aimDx: -gyroY - gyroZ * 0.25,
    aimDy: -gyroX,
    rollRate: -gyroZ,
  };
}

/**
 * Steps the adaptive gyro aiming filter in-place:
 * - Auto-tracks slow bias drift when the wrist is practically stationary
 * - Uses adaptive smoothing (rock-steady on slow fine detail, near-zero latency on fast flicks)
 */
export function stepGyroAim(
  state: GyroAimState,
  imu: ImuSample,
  gripMode: GripMode,
  dt: number
): void {
  const safeDt = clamp(dt, 0.001, 0.05);

  // Track vertical posture hold duration for diegetic calibration auto-unlock
  const orient = detectCanGripOrientation(imu.accelX, imu.accelY, imu.accelZ);
  if (orient.isVertical) {
    state.verticalSign = orient.sign;
    state.verticalHoldSec = Math.min(2, state.verticalHoldSec + safeDt);
  } else {
    state.verticalHoldSec = Math.max(0, state.verticalHoldSec - safeDt * 1.5);
  }

  // Slow continuous zero-rate bias adaptation when stationary (prevents long-session drift)
  const rawMag = Math.hypot(
    imu.gyroX - state.biasX,
    imu.gyroY - state.biasY,
    imu.gyroZ - state.biasZ
  );
  if (rawMag < 0.012) {
    const biasAlpha = expSmoothingAlpha(safeDt, 0.8);
    state.biasX += (imu.gyroX - state.biasX) * biasAlpha;
    state.biasY += (imu.gyroY - state.biasY) * biasAlpha;
    state.biasZ += (imu.gyroZ - state.biasZ) * biasAlpha;
  }

  const gx = imu.gyroX - state.biasX;
  const gy = imu.gyroY - state.biasY;
  const gz = imu.gyroZ - state.biasZ;

  // Soft noise floor deadband
  const dz = (v: number) => (Math.abs(v) < 0.0045 ? 0 : v);
  const remapped = remapGyroAxes(dz(gx), dz(gy), dz(gz), gripMode, state.verticalSign);

  // Adaptive smoothing: low cutoff on micro-movements, wide open on fast sweeps
  const speed = Math.hypot(remapped.aimDx, remapped.aimDy);
  const smoothRate = speed > 0.14 ? 46 : speed > 0.04 ? 26 : 14;
  const alpha = expSmoothingAlpha(safeDt, smoothRate);

  state.smoothDx += (remapped.aimDx - state.smoothDx) * alpha;
  state.smoothDy += (remapped.aimDy - state.smoothDy) * alpha;
  state.smoothRoll += (remapped.rollRate - state.smoothRoll) * expSmoothingAlpha(safeDt, 18);

  // Calibrated 1:1 wrist sensitivity across wall viewport
  const sensitivityX = 1.68;
  const sensitivityY = 2.05;
  state.x = clamp(state.x + state.smoothDx * sensitivityX * safeDt, 0.03, 0.97);
  state.y = clamp(state.y + state.smoothDy * sensitivityY * safeDt, 0.04, 0.96);

  // Integrate wrist roll for calligraphic CHISEL angle & masking ruler
  state.nozzleAngleRad += state.smoothRoll * 4.4 * safeDt;
  if (state.nozzleAngleRad > Math.PI) state.nozzleAngleRad -= Math.PI * 2;
  if (state.nozzleAngleRad < -Math.PI) state.nozzleAngleRad += Math.PI * 2;
}
