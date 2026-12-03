import { clamp, expSmoothingAlpha } from '@shared/math';
import type { GripMode, NozzleSpec } from '../types';

export interface BallImpactEvent {
  end: 'top' | 'bottom';
  intensity: number; // 0..1
}

export interface CanPhysicsState {
  /** Internal pressure 0..100 PSI */
  psi: number;
  /** Pigment homogeneity 0..1 (increased by shaking) */
  homogeneity: number;
  /** 1D normalized position of steel mixing ball inside cylinder (-1 = bottom, +1 = top) */
  ballPos: number;
  /** 1D normalized velocity of mixing ball */
  ballVel: number;
  /** Low-pass gravity estimate along the active shake axis */
  gravityEst: number;
  /** Decaying haptic/visual impulse for top endcap impact (0..1) */
  topHitImpulse: number;
  /** Decaying haptic/visual impulse for bottom endcap impact (0..1) */
  bottomHitImpulse: number;
  /** Instantaneous low-PSI sputter gate (0..1) */
  sputterGate: number;
  /** Internal oscillator phase for erratic low-PSI sputtering */
  sputterPhase: number;
  /** Synthetic oscillation phase when shaking via Space key */
  manualShakePhase: number;
  /** Session telemetry for Contract grading */
  spraySamplesTotal: number;
  spraySamplesGoodPsi: number;
}

export function createCanPhysicsState(initialPsi = 88): CanPhysicsState {
  return {
    psi: clamp(initialPsi, 0, 100),
    homogeneity: 0.92,
    ballPos: -0.85,
    ballVel: 0,
    gravityEst: 1.0,
    topHitImpulse: 0,
    bottomHitImpulse: 0,
    sputterGate: 1,
    sputterPhase: 0,
    manualShakePhase: 0,
    spraySamplesTotal: 0,
    spraySamplesGoodPsi: 0,
  };
}

export interface CanPhysicsStepInput {
  dt: number;
  gripMode: GripMode;
  accelX: number; // G
  accelY: number; // G
  accelZ: number; // G
  /** Synthetic shake drive from Space key or rapid mouse oscillation (0..1) */
  manualShakeIntensity: number;
  /** Analog R2 valve opening (0..1) */
  valveOpen: number;
  nozzle: NozzleSpec;
}

/**
 * Steps the 1D steel mixing ball inside the spray can, removes gravity to extract
 * pure linear shake acceleration, detects top/bottom endcap collisions, recharges PSI,
 * drains PSI while spraying, and computes low-PSI sputter modulation.
 */
export function stepCanPhysics(
  state: CanPhysicsState,
  input: CanPhysicsStepInput
): { impact: BallImpactEvent | null; effectiveFlow: number } {
  const dt = clamp(input.dt, 0.001, 0.05);

  // Decay endcap haptic impulses quickly (~55ms crisp dry clink)
  state.topHitImpulse = Math.max(0, state.topHitImpulse - dt * 18);
  state.bottomHitImpulse = Math.max(0, state.bottomHitImpulse - dt * 18);

  // Select primary long axis of the can based on grip posture
  const rawAxisAccel =
    input.gripMode === 'CAN'
      ? input.accelX
      : input.accelY * 0.85 + input.accelZ * 0.45;

  // High-pass filter out static gravity (~1G) to isolate linear shake acceleration
  state.gravityEst += (rawAxisAccel - state.gravityEst) * expSmoothingAlpha(dt, 3.2);
  let linearAccel = rawAxisAccel - state.gravityEst;

  // Blend manual KB+M shake oscillator (Space held or fast mouse shake)
  if (input.manualShakeIntensity > 0.05) {
    state.manualShakePhase += dt * 26;
    linearAccel += Math.sin(state.manualShakePhase) * 2.15 * input.manualShakeIntensity;
  }

  // Integrate 1D steel mixing ball inside cylinder [-1..+1]
  // Tuned for real 3-5 Hz human wrist shake (1.2-2.5 G linear accel) -> crisp top/bottom clink-clack
  const drive = linearAccel * 78 - 1.2;
  state.ballVel += drive * dt;
  // Viscous paint damping
  state.ballVel *= Math.exp(-dt * 2.4);
  state.ballVel = clamp(state.ballVel, -34, 34);
  state.ballPos += state.ballVel * dt;

  let impact: BallImpactEvent | null = null;
  const IMPACT_SPEED_THRESHOLD = 2.8;

  if (state.ballPos >= 1) {
    state.ballPos = 1;
    const impactSpeed = Math.abs(state.ballVel);
    state.ballVel = -impactSpeed * 0.48;
    if (impactSpeed >= IMPACT_SPEED_THRESHOLD) {
      const intensity = clamp((impactSpeed - IMPACT_SPEED_THRESHOLD) / 14, 0.25, 1);
      state.topHitImpulse = Math.max(state.topHitImpulse, intensity);
      impact = { end: 'top', intensity };
    }
  } else if (state.ballPos <= -1) {
    state.ballPos = -1;
    const impactSpeed = Math.abs(state.ballVel);
    state.ballVel = impactSpeed * 0.48;
    if (impactSpeed >= IMPACT_SPEED_THRESHOLD) {
      const intensity = clamp((impactSpeed - IMPACT_SPEED_THRESHOLD) / 14, 0.25, 1);
      state.bottomHitImpulse = Math.max(state.bottomHitImpulse, intensity);
      impact = { end: 'bottom', intensity };
    }
  }

  // Mixing ball clinks pump internal PSI & homogenize pigment (2s brisk shake -> ~80%+ PSI)
  if (impact) {
    state.psi = clamp(state.psi + 7.5 + impact.intensity * 8.5, 0, 100);
    state.homogeneity = clamp(state.homogeneity + 0.08 + impact.intensity * 0.1, 0, 1);
  }

  // Spraying consumes internal PSI proportional to valve opening & nozzle flow
  const valve = clamp(input.valveOpen, 0, 1);
  if (valve > 0.06 && state.psi > 0) {
    const drain = input.nozzle.psiDrainRate * (0.28 + valve * 0.72) * dt;
    state.psi = clamp(state.psi - drain, 0, 100);
    state.homogeneity = clamp(state.homogeneity - dt * 0.012, 0.25, 1);
    state.spraySamplesTotal++;
    if (state.psi >= 25) {
      state.spraySamplesGoodPsi++;
    }
  }

  // Low-PSI sputter gate (< 22% PSI produces irregular coughing bursts)
  state.sputterPhase += dt * (17 + (state.psi < 12 ? 9 : 0));
  if (state.psi >= 22) {
    state.sputterGate = 1;
  } else if (state.psi <= 1.5) {
    state.sputterGate = 0;
  } else {
    const wave =
      Math.sin(state.sputterPhase * 1.9) * 0.55 +
      Math.sin(state.sputterPhase * 4.3) * 0.45;
    const duty = clamp(state.psi / 22, 0.12, 1);
    state.sputterGate = wave > 0.32 - duty * 0.5 ? 0.35 + duty * 0.65 : 0.05;
  }

  const psiFactor = state.psi >= 22 ? 0.8 + (state.psi / 100) * 0.2 : (state.psi / 22) * 0.65;
  const effectiveFlow = valve > 0.06 ? valve * psiFactor * state.sputterGate : 0;

  return { impact, effectiveFlow };
}
