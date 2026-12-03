import { SURFACE_DRAG, sampleTrackAt } from '../data/stages';
import type {
  AssistMode,
  ChassisSpec,
  ControlInput,
  GhostFrame,
  LapSummary,
  StageDefinition,
  TelemetrySample,
  TransmissionMode,
  VehiclePhysicsState,
} from '../types/motorsport';

export interface PhysicsOptions {
  transmission: TransmissionMode;
  assist: AssistMode;
  brakeBias: number; // 0.45..0.75
}

export interface PhysicsStepOutput {
  state: VehiclePhysicsState;
  completedLap: LapSummary | null;
  curbThumpLeft: boolean;
  curbThumpRight: boolean;
  woodClatter: boolean;
  puddleSplash: boolean;
  gearChanged: 'up' | 'down' | null;
}

const WORLD_TO_KMH = 0.48; // 500 world units/s ≈ 240 km/h
const MAX_SPEED_WORLD = 540;

export function createInitialVehicleState(
  stage: StageDefinition,
  chassis: ChassisSpec,
  bestLapTime: number | null = null
): VehiclePhysicsState {
  const { x, y, heading } = stage.spawn;
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const halfWb = chassis.wheelbase * 0.5;
  const halfTw = chassis.trackWidth * 0.5;
  const rx = -sinH;
  const ry = cosH;

  return {
    x,
    y,
    heading,
    vx: 0,
    vy: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    speedKmh: 0,
    yawRate: 0,
    steerAngle: 0,
    slipAngleRad: 0,
    slipAngleDeg: 0,
    rearSlipRatio: 0,
    frontSlipRatio: 0,
    absActive: false,
    tractionBreakaway: false,
    hydroplaning: 0,
    weightFront: 0.5,
    weightLeft: 0.5,
    gLat: 0,
    gLong: 0,
    gear: 1,
    rpm: chassis.idleRpm,
    rpmRatio: 0,
    boostBar: 0,
    bovFlutterTimer: 0,
    shiftCutTimer: 0,
    shiftClunkImpulse: 0,
    revMatchFlashTimer: 0,
    exhaustPopImpulse: 0,
    handbrakePulse: 0,
    throttleApplied: 0,
    brakeApplied: 0,
    handbrakeApplied: false,
    surface: stage.isCircuit ? stage.points[0]?.surface ?? 'tarmac' : 'tarmac',
    leftCurbHit: false,
    rightCurbHit: false,
    curbPhase: 0,
    woodPhase: 0,
    inTunnel: false,
    tunnelMix: 0,
    wallImpact: 0,
    wheelPositions: {
      fl: { x: x + cosH * halfWb - rx * halfTw, y: y + sinH * halfWb - ry * halfTw },
      fr: { x: x + cosH * halfWb + rx * halfTw, y: y + sinH * halfWb + ry * halfTw },
      rl: { x: x - cosH * halfWb - rx * halfTw, y: y - sinH * halfWb - ry * halfTw },
      rr: { x: x - cosH * halfWb + rx * halfTw, y: y - sinH * halfWb + ry * halfTw },
    },
    wheelSurfaces: {
      fl: 'tarmac',
      fr: 'tarmac',
      rl: 'tarmac',
      rr: 'tarmac',
    },
    lapNumber: 1,
    lapTime: 0,
    bestLapTime,
    liveDeltaSec: null,
    lastCheckpointIdx: 0,
    trackProgress: 0,
    peakDriftAngleDeg: 0,
    driftFlowScore: 0,
    currentDriftChain: 0,
    topSpeedKmh: 0,
    absSampleCount: 0,
    totalSampleCount: 0,
    slalomPassed: 0,
  };
}

/** Smooth Pacejka-inspired lateral tire force curve: crisp grip -> catchable saturation */
function tireForceCurve(slip: number, peakGrip: number, stiffness: number): number {
  const x = slip * stiffness;
  return peakGrip * Math.sin(1.42 * Math.atan(x));
}

function torqueAtRpm(chassis: ChassisSpec, rpm: number, boostBar: number): number {
  const norm = Math.max(0, Math.min(1, (rpm - chassis.idleRpm) / (chassis.redlineRpm - chassis.idleRpm)));
  const peakNorm =
    (chassis.peakTorqueRpm - chassis.idleRpm) / (chassis.redlineRpm - chassis.idleRpm);
  const spread = chassis.hasTurbo ? 0.42 : 0.56;
  const bell = Math.exp(-Math.pow((norm - peakNorm) / spread, 2));
  const baseFactor = 0.52 + 0.48 * bell;
  const turboFactor = chassis.hasTurbo ? 1 + (boostBar / Math.max(0.5, chassis.maxBoostBar)) * 0.42 : 1;
  return chassis.peakTorqueNm * baseFactor * turboFactor;
}

export function stepVehiclePhysics(
  prev: VehiclePhysicsState,
  input: ControlInput,
  chassis: ChassisSpec,
  stage: StageDefinition,
  options: PhysicsOptions,
  rawDt: number,
  lapSamples: TelemetrySample[],
  bestGhost: GhostFrame[] | null
): PhysicsStepOutput {
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  const s: VehiclePhysicsState = {
    ...prev,
    wheelPositions: {
      fl: { ...prev.wheelPositions.fl },
      fr: { ...prev.wheelPositions.fr },
      rl: { ...prev.wheelPositions.rl },
      rr: { ...prev.wheelPositions.rr },
    },
    wheelSurfaces: { ...prev.wheelSurfaces },
  };

  // 1. Sample 4-wheel spatial surfaces
  const query = sampleTrackAt(
    stage,
    s.x,
    s.y,
    s.heading,
    chassis.wheelbase,
    chassis.trackWidth
  );

  s.surface = query.centerSurface;
  s.leftCurbHit = query.leftCurbHit;
  s.rightCurbHit = query.rightCurbHit;
  s.inTunnel = query.inTunnel;
  s.tunnelMix += (query.tunnelFactor - s.tunnelMix) * Math.min(1, dt * 6.5);
  s.wheelPositions = {
    fl: { x: query.wheels.fl.x, y: query.wheels.fl.y },
    fr: { x: query.wheels.fr.x, y: query.wheels.fr.y },
    rl: { x: query.wheels.rl.x, y: query.wheels.rl.y },
    rr: { x: query.wheels.rr.x, y: query.wheels.rr.y },
  };
  s.wheelSurfaces = {
    fl: query.wheels.fl.surface,
    fr: query.wheels.fr.surface,
    rl: query.wheels.rl.surface,
    rr: query.wheels.rr.surface,
  };

  const frontSurfaceGrip =
    (query.wheels.fl.gripMultiplier + query.wheels.fr.gripMultiplier) * 0.5;
  const rearSurfaceGrip =
    (query.wheels.rl.gripMultiplier + query.wheels.rr.gripMultiplier) * 0.5;
  const avgSurfaceDrag =
    (SURFACE_DRAG[query.wheels.fl.surface] +
      SURFACE_DRAG[query.wheels.fr.surface] +
      SURFACE_DRAG[query.wheels.rl.surface] +
      SURFACE_DRAG[query.wheels.rr.surface]) *
    0.25;

  // Hydroplane impulse when slamming into puddles at speed
  const prevHydro = s.hydroplaning;
  let puddleSplash = false;
  if (query.inPuddle && Math.abs(s.forwardSpeed) > 70) {
    s.hydroplaning = Math.min(1, s.hydroplaning + dt * 5.5);
    if (prevHydro < 0.25) puddleSplash = true;
  } else {
    s.hydroplaning = Math.max(0, s.hydroplaning - dt * 3.8);
  }

  // 2. Transform velocity into car-local frame
  const cosH = Math.cos(s.heading);
  const sinH = Math.sin(s.heading);
  let vLong = s.vx * cosH + s.vy * sinH;
  let vLat = -s.vx * sinH + s.vy * cosH;

  // 3. Speed-sensitive steering + subtle Counter-Steer Stability Assist
  const speedNorm = Math.min(1, Math.abs(vLong) / 360);
  const speedSteerScale = 1 - 0.52 * speedNorm * speedNorm;
  const hydroSteerAuthority = 1 - 0.58 * s.hydroplaning;

  let targetSteer = input.steer * chassis.maxSteerAngle * speedSteerScale * hydroSteerAuthority;

  // Slip angle of chassis velocity vector
  const totalSpeed = Math.hypot(vLong, vLat);
  const slipAngleRad = totalSpeed > 18 ? Math.atan2(vLat, Math.abs(vLong) + 8) : 0;

  // Counter-Steer Stability Assist (LIGHT helps catch smooth drifts; PRO is raw)
  if (options.assist === 'LIGHT' && vLong > 35 && Math.abs(slipAngleRad) > 0.08) {
    const assistCounter = Math.max(-0.28, Math.min(0.28, slipAngleRad * 0.38));
    targetSteer += assistCounter;
  }

  const steerResponse = 13.5;
  s.steerAngle += (targetSteer - s.steerAngle) * Math.min(1, dt * steerResponse);

  // 4. Transmission, RPM, Turbo Boost, Shift Clunk & Exhaust Pops
  s.shiftCutTimer = Math.max(0, s.shiftCutTimer - dt);
  s.shiftClunkImpulse = Math.max(0, s.shiftClunkImpulse - dt * 6.5);
  s.revMatchFlashTimer = Math.max(0, s.revMatchFlashTimer - dt);
  s.bovFlutterTimer = Math.max(0, s.bovFlutterTimer - dt);
  s.exhaustPopImpulse = Math.max(0, s.exhaustPopImpulse - dt * 8.0);
  s.handbrakePulse = input.handbrake
    ? Math.min(1, s.handbrakePulse + dt * 9)
    : Math.max(0, s.handbrakePulse - dt * 10);

  let gearChanged: 'up' | 'down' | null = null;
  const throttleIn = Math.max(0, Math.min(1, input.throttle));
  const brakeIn = Math.max(0, Math.min(1, input.brake));

  // Manual shifting (L1/R1 or E/Q) works in both modes (overrides auto temporarily)
  if (input.shiftUp && s.gear < 6) {
    s.gear += 1;
    s.shiftCutTimer = 0.085;
    s.shiftClunkImpulse = 1.0;
    if (s.rpm >= chassis.redlineRpm * 0.86) {
      s.revMatchFlashTimer = 0.16;
    }
    gearChanged = 'up';
  } else if (input.shiftDown && s.gear > 1) {
    s.gear -= 1;
    s.shiftCutTimer = 0.065;
    s.shiftClunkImpulse = 0.92;
    s.revMatchFlashTimer = 0.18; // Crisp rev-match blip flash
    s.exhaustPopImpulse = 0.95;
    gearChanged = 'down';
  }

  // Compute wheel-driven RPM for current gear
  const currentRatio = chassis.gearRatios[Math.max(0, s.gear - 1)] * chassis.finalDrive;
  const wheelRpm = Math.abs(vLong) * currentRatio * 4.45;
  const rearSpinRpmBonus = s.rearSlipRatio * 1450 * throttleIn;
  const targetRpm = Math.max(
    chassis.idleRpm,
    Math.min(chassis.maxRpm, wheelRpm + rearSpinRpmBonus + (vLong < 22 ? throttleIn * 2400 : 0))
  );

  // Automatic transmission shifting logic
  if (options.transmission === 'AUTO' && !gearChanged && s.shiftCutTimer <= 0) {
    if (s.gear < 6 && s.rpm > chassis.redlineRpm * 0.94 && throttleIn > 0.35 && s.rearSlipRatio < 0.55) {
      s.gear += 1;
      s.shiftCutTimer = 0.08;
      s.shiftClunkImpulse = 0.85;
      s.revMatchFlashTimer = 0.14;
      gearChanged = 'up';
    } else if (s.gear > 1 && wheelRpm < chassis.redlineRpm * 0.44 && vLong > 15) {
      s.gear -= 1;
      s.shiftCutTimer = 0.055;
      s.shiftClunkImpulse = 0.78;
      s.exhaustPopImpulse = 0.65;
      gearChanged = 'down';
    }
  }

  const rpmRate = gearChanged === 'down' ? 24 : 14;
  s.rpm += (targetRpm - s.rpm) * Math.min(1, dt * rpmRate);
  s.rpm = Math.max(chassis.idleRpm, Math.min(chassis.maxRpm, s.rpm));
  s.rpmRatio = Math.max(
    0,
    Math.min(1, (s.rpm - chassis.idleRpm) / (chassis.redlineRpm - chassis.idleRpm))
  );

  // Turbo boost spool & lift-off wastegate flutter (STRATOS-B / S15-SPEC)
  const prevBoost = s.boostBar;
  if (chassis.hasTurbo) {
    const loadTarget = throttleIn * Math.min(1, (s.rpm - 1800) / 3600) * chassis.maxBoostBar;
    const clampedTarget = Math.max(0, loadTarget);
    if (clampedTarget > s.boostBar) {
      s.boostBar += (clampedTarget - s.boostBar) * Math.min(1, dt * chassis.spoolRate);
    } else {
      s.boostBar += (clampedTarget - s.boostBar) * Math.min(1, dt * 6.0);
    }
    // Lift-off BOV stututu when releasing throttle at high boost
    if (prevBoost > chassis.maxBoostBar * 0.45 && throttleIn < 0.18 && s.throttleApplied > 0.35) {
      s.bovFlutterTimer = 0.58;
      s.exhaustPopImpulse = Math.max(s.exhaustPopImpulse, 0.8);
    }
  } else {
    s.boostBar = 0;
  }

  // Off-throttle high-RPM exhaust crackles
  if (
    throttleIn < 0.08 &&
    s.rpmRatio > 0.62 &&
    vLong > 90 &&
    Math.sin(s.lapTime * 37.3 + s.x * 0.13) > 1 - chassis.synth.exhaustPopProb * 0.22
  ) {
    s.exhaustPopImpulse = Math.max(s.exhaustPopImpulse, 0.65);
  }

  // 5. Longitudinal Forces (Drive, Brake, ABS Lockup, Reverse, Drag)
  const effectiveThrottle = s.shiftCutTimer > 0 ? throttleIn * 0.12 : throttleIn;
  const engineTorque = torqueAtRpm(chassis, s.rpm, s.boostBar);
  const gearTorqueFactor = chassis.gearRatios[s.gear - 1] * chassis.finalDrive;
  const massScale = 1000 / chassis.massKg;

  // Drive force scaled for responsive top-down feel
  let driveAccel = effectiveThrottle * (engineTorque / 340) * gearTorqueFactor * 24.5 * massScale;
  if (s.rpm >= chassis.maxRpm - 80) {
    driveAccel *= 0.25; // soft rev limiter bounce
  }

  // Braking & Reverse (holding brake at near-zero speed smoothly reverses)
  let brakeAccel = 0;
  let reverseAccel = 0;
  if (vLong > 6) {
    brakeAccel = brakeIn * chassis.brakePower * 440;
  } else if (brakeIn > 0.15 && throttleIn < 0.1 && vLong <= 6) {
    reverseAccel = -brakeIn * 145;
  } else if (vLong < -4 && throttleIn > 0.1) {
    brakeAccel = -throttleIn * 360;
  }

  // Available traction limits based on weight transfer & surface
  const frontLoad = 0.55 + (s.weightFront - 0.5) * 0.9;
  const rearLoad = 0.55 + (0.5 - s.weightFront) * 0.9;

  const frontPeakTraction =
    chassis.frontGrip * frontSurfaceGrip * frontLoad * (1 - 0.42 * s.hydroplaning);
  const rearPeakTraction =
    chassis.rearGrip * rearSurfaceGrip * rearLoad * (1 - 0.46 * s.hydroplaning);

  // Mechanical ABS Lockup Detection: front brake demand vs front surface grip limit
  const frontBrakeDemand = (brakeAccel * options.brakeBias) / 290;
  const absThreshold = frontPeakTraction * 0.84;
  const absTriggered = vLong > 28 && brakeIn > 0.28 && frontBrakeDemand > absThreshold;
  s.absActive = absTriggered;

  // If ABS triggers, actual stopping power slightly drops & pulses (rewarding threshold braking!)
  const effectiveBrakeAccel = absTriggered
    ? Math.min(brakeAccel, absThreshold * 310 * (0.94 + 0.05 * Math.sin(s.lapTime * 95)))
    : Math.min(brakeAccel, frontPeakTraction * 340);

  // Rear wheelspin / traction breakaway detection
  const driveTractionCap =
    chassis.drivetrain === 'AWD'
      ? (frontPeakTraction + rearPeakTraction) * 0.62 * 290
      : rearPeakTraction * 255;

  const wheelspinExcess = Math.max(0, driveAccel - driveTractionCap) / Math.max(120, driveTractionCap);
  const clampedDriveAccel = Math.min(driveAccel, driveTractionCap * (1 + wheelspinExcess * 0.22));

  // Aero & rolling surface drag
  const aeroDrag = chassis.dragCoeff * 0.0014 * vLong * Math.abs(vLong);
  const rollDrag = (0.28 + avgSurfaceDrag * 1.9) * vLong;
  const handbrakeLongDrag = input.handbrake ? Math.sign(vLong) * Math.min(Math.abs(vLong) * 3.5, 195) : 0;

  const aLong = clampedDriveAccel + reverseAccel - effectiveBrakeAccel - aeroDrag - rollDrag - handbrakeLongDrag;

  // 6. Bicycle + 4-Wheel Slip-Angle Lateral Dynamics
  const halfWb = chassis.wheelbase * 0.5;
  const minSpeedForSlip = 14;

  let slipFront = 0;
  let slipRear = 0;
  if (Math.abs(vLong) > minSpeedForSlip || Math.abs(vLat) > minSpeedForSlip) {
    const vLongSafe = Math.max(22, Math.abs(vLong));
    const dir = vLong >= 0 ? 1 : -1;
    slipFront = Math.atan2(vLat + s.yawRate * halfWb, vLongSafe) - s.steerAngle * dir;
    slipRear = Math.atan2(vLat - s.yawRate * halfWb, vLongSafe);
  }

  // Traction circle coupling: hard braking reduces front lateral grip; wheelspin/handbrake reduces rear lateral grip
  const frontLongUse = Math.min(0.75, frontBrakeDemand / Math.max(0.4, frontPeakTraction));
  const rearLongUse = input.handbrake
    ? 0.86
    : Math.min(0.78, wheelspinExcess * 0.72 + (s.surface === 'gravel' ? 0.12 : 0));

  const frontLatCap = frontPeakTraction * Math.sqrt(Math.max(0.18, 1 - frontLongUse * frontLongUse)) * 410;
  const rearLatCap = rearPeakTraction * Math.sqrt(Math.max(0.12, 1 - rearLongUse * rearLongUse)) * 425;

  const stiffnessFront = s.surface === 'gravel' ? 3.2 : 5.4;
  const stiffnessRear = input.handbrake ? 1.8 : s.surface === 'gravel' ? 2.8 : 4.8;

  const fLatFront = -tireForceCurve(slipFront, frontLatCap, stiffnessFront);
  const fLatRear = -tireForceCurve(slipRear, rearLatCap, stiffnessRear);

  // Stability yaw damping (cleanly prevents uncontrollable snap-spins)
  const assistDamp = options.assist === 'LIGHT' ? 1.85 : 0.75;
  const yawTorque = (fLatFront * halfWb - fLatRear * halfWb) * 0.0044;
  const yawDamping = -s.yawRate * (2.6 + assistDamp * (1 - (input.handbrake ? 0.55 : 0)));

  // Low-speed kinematic turning blend so parking/launch feels razor crisp
  const lowSpeedBlend = Math.max(0, 1 - Math.abs(vLong) / 55);
  const kinematicYaw = (vLong / Math.max(20, chassis.wheelbase)) * Math.tan(s.steerAngle) * 1.45;

  // Integrate local velocities & yaw
  const prevVLong = vLong;
  const prevVLat = vLat;

  vLong += aLong * dt;
  vLong = Math.max(-110, Math.min(MAX_SPEED_WORLD, vLong));

  const aLat = (fLatFront * Math.cos(s.steerAngle) + fLatRear) * 0.58;
  vLat += (aLat - s.yawRate * vLong * 0.82) * dt;

  // Hydroplane asymmetric tug when only one side hits a puddle
  if (query.inPuddle && Math.abs(vLong) > 85) {
    const leftWater = (query.wheels.fl.inPuddle ? 1 : 0) + (query.wheels.rl.inPuddle ? 1 : 0);
    const rightWater = (query.wheels.fr.inPuddle ? 1 : 0) + (query.wheels.rr.inPuddle ? 1 : 0);
    s.yawRate += (rightWater - leftWater) * 0.85 * dt;
  }

  // Stop tiny creep at rest
  if (Math.abs(vLong) < 1.8 && throttleIn < 0.05 && brakeIn < 0.05) {
    vLong = 0;
  }
  if (Math.abs(vLong) < 10) {
    vLat *= Math.max(0, 1 - dt * 12);
  }

  s.yawRate += (yawTorque + yawDamping) * dt;
  s.yawRate = s.yawRate * (1 - lowSpeedBlend) + kinematicYaw * lowSpeedBlend;
  s.yawRate = Math.max(-4.8, Math.min(4.8, s.yawRate));

  // Integrate heading and world position
  s.heading += s.yawRate * dt;
  const newCos = Math.cos(s.heading);
  const newSin = Math.sin(s.heading);
  s.vx = vLong * newCos - vLat * newSin;
  s.vy = vLong * newSin + vLat * newCos;

  s.x += s.vx * dt;
  s.y += s.vy * dt;

  // Soft barrier collision pushback
  s.wallImpact = query.wallImpact;
  if (query.wallPushX !== 0 || query.wallPushY !== 0) {
    s.x += query.wallPushX;
    s.y += query.wallPushY;
    s.vx *= 0.72;
    s.vy *= 0.72;
    vLong *= 0.72;
  }

  // 7. Compute Weight Transfer, G-Forces & Slip Ratios for HUD / Audio / Haptics
  const realALong = (vLong - prevVLong) / dt;
  const realALat = (vLat - prevVLat) / dt + s.yawRate * vLong;
  s.gLong += (realALong / 240 - s.gLong) * Math.min(1, dt * 10);
  s.gLat += (realALat / 240 - s.gLat) * Math.min(1, dt * 10);
  s.gLong = Math.max(-2.2, Math.min(2.2, s.gLong));
  s.gLat = Math.max(-2.2, Math.min(2.2, s.gLat));

  // Braking shifts weight forward (>0.5); acceleration shifts weight rearward (<0.5)
  const targetWeightFront = Math.max(0.28, Math.min(0.74, 0.5 - s.gLong * 0.18));
  const targetWeightLeft = Math.max(0.28, Math.min(0.72, 0.5 + s.gLat * 0.16));
  s.weightFront += (targetWeightFront - s.weightFront) * Math.min(1, dt * 9);
  s.weightLeft += (targetWeightLeft - s.weightLeft) * Math.min(1, dt * 9);

  s.forwardSpeed = vLong;
  s.lateralSpeed = vLat;
  s.speedKmh = Math.hypot(s.vx, s.vy) * WORLD_TO_KMH;
  s.topSpeedKmh = Math.max(s.topSpeedKmh, s.speedKmh);

  const finalSlipRad = Math.hypot(vLong, vLat) > 16 ? Math.atan2(vLat, Math.abs(vLong) + 6) : 0;
  s.slipAngleRad = finalSlipRad;
  s.slipAngleDeg = Math.abs((finalSlipRad * 180) / Math.PI);

  s.frontSlipRatio = Math.min(
    1,
    (Math.abs(slipFront) / 0.55) * (s.speedKmh > 12 ? 1 : 0) + (absTriggered ? 0.55 : 0)
  );
  s.rearSlipRatio = Math.min(
    1,
    Math.max(
      wheelspinExcess * 0.9,
      (Math.abs(slipRear) / 0.52) * (s.speedKmh > 14 ? 1 : 0),
      input.handbrake && s.speedKmh > 18 ? 0.85 : 0
    )
  );

  // Traction breakaway drives R2 adaptive trigger drop/flutter!
  s.tractionBreakaway =
    (s.rearSlipRatio > 0.34 && throttleIn > 0.2) ||
    (s.hydroplaning > 0.25 && throttleIn > 0.15) ||
    (s.surface === 'gravel' && wheelspinExcess > 0.15 && throttleIn > 0.35);

  s.throttleApplied = throttleIn;
  s.brakeApplied = brakeIn;
  s.handbrakeApplied = input.handbrake;

  // 8. Speed-proportional rhythmic curb & wooden plank pulses
  const distStep = Math.hypot(s.vx, s.vy) * dt;
  const prevCurbCycle = Math.floor(s.curbPhase);
  s.curbPhase += distStep / 24;
  const currCurbCycle = Math.floor(s.curbPhase);
  const curbBeat = currCurbCycle !== prevCurbCycle && s.speedKmh > 8;
  const curbThumpLeft = curbBeat && s.leftCurbHit;
  const curbThumpRight = curbBeat && s.rightCurbHit;

  const prevWoodCycle = Math.floor(s.woodPhase);
  s.woodPhase += distStep / 20;
  const currWoodCycle = Math.floor(s.woodPhase);
  const woodClatter =
    currWoodCycle !== prevWoodCycle && s.speedKmh > 10 && s.surface === 'wood';

  // 9. Drift Flow Score & Lap Timer / Checkpoint Tracking
  s.lapTime += dt;
  s.totalSampleCount += 1;
  if (s.absActive) s.absSampleCount += 1;

  if (s.speedKmh > 32 && s.slipAngleDeg > 8 && s.slipAngleDeg < 78) {
    s.peakDriftAngleDeg = Math.max(s.peakDriftAngleDeg, s.slipAngleDeg);
    s.currentDriftChain += s.slipAngleDeg * (s.speedKmh / 90) * dt * 12;
    s.driftFlowScore += s.slipAngleDeg * (s.speedKmh / 95) * dt * 10;
  } else {
    s.currentDriftChain = Math.max(0, s.currentDriftChain - dt * 120);
  }

  let completedLap: LapSummary | null = null;
  if (stage.isCircuit && stage.points.length > 0) {
    const totalPts = stage.points.length;
    const progress = query.nearestTrackIdx / totalPts;
    s.trackProgress = progress;

    // 4-sector checkpoint gate ensures no reverse-crossing cheats
    const sector = Math.min(3, Math.floor(progress * 4));
    if (sector === s.lastCheckpointIdx + 1) {
      s.lastCheckpointIdx = sector;
    }

    // Live delta vs best ghost
    if (bestGhost && bestGhost.length > 2) {
      const ghostTimeAtProgress = sampleGhostTimeAtProgress(bestGhost, progress);
      if (ghostTimeAtProgress !== null) {
        s.liveDeltaSec = s.lapTime - ghostTimeAtProgress;
      }
    }

    // Lap completion when wrapping from sector 3 back into sector 0
    if (s.lastCheckpointIdx === 3 && progress < 0.08 && s.lapTime > 8) {
      const isNewBest = s.bestLapTime === null || s.lapTime < s.bestLapTime;
      const newBest = isNewBest ? s.lapTime : s.bestLapTime;
      const absPct =
        s.totalSampleCount > 0 ? (s.absSampleCount / s.totalSampleCount) * 100 : 0;

      completedLap = {
        stageId: stage.id,
        chassisId: chassis.id,
        lapNumber: s.lapNumber,
        lapTime: s.lapTime,
        bestLapTime: newBest,
        isNewBest,
        peakDriftAngleDeg: s.peakDriftAngleDeg,
        driftFlowScore: Math.round(s.driftFlowScore),
        absEngagementPct: absPct,
        topSpeedKmh: s.topSpeedKmh,
        samples: lapSamples.slice(),
      };

      s.bestLapTime = newBest;
      s.lapNumber += 1;
      s.lapTime = 0;
      s.lastCheckpointIdx = 0;
      s.peakDriftAngleDeg = 0;
      s.driftFlowScore = 0;
      s.topSpeedKmh = s.speedKmh;
      s.absSampleCount = 0;
      s.totalSampleCount = 0;
    }
  } else {
    // Proving ground: track slalom gates passed
    for (const gate of stage.slalomGates) {
      if (Math.hypot(s.x - gate.x, s.y - gate.y) < gate.width * 0.55) {
        if (gate.index === (s.slalomPassed % stage.slalomGates.length) + 1) {
          s.slalomPassed += 1;
        }
      }
    }
  }

  return {
    state: s,
    completedLap,
    curbThumpLeft,
    curbThumpRight,
    woodClatter,
    puddleSplash,
    gearChanged,
  };
}

function sampleGhostTimeAtProgress(ghost: GhostFrame[], progress: number): number | null {
  for (let i = 1; i < ghost.length; i++) {
    if (ghost[i].progress >= progress && ghost[i - 1].progress <= progress) {
      const span = ghost[i].progress - ghost[i - 1].progress || 0.0001;
      const t = (progress - ghost[i - 1].progress) / span;
      return ghost[i - 1].time + (ghost[i].time - ghost[i - 1].time) * t;
    }
  }
  return null;
}

export function interpolateGhostFrame(
  ghost: GhostFrame[] | null,
  lapTime: number
): GhostFrame | null {
  if (!ghost || ghost.length < 2) return null;
  if (lapTime <= ghost[0].time) return ghost[0];
  const last = ghost[ghost.length - 1];
  if (lapTime >= last.time) return last;

  // Binary search for fast lookup
  let lo = 0;
  let hi = ghost.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ghost[mid].time <= lapTime) lo = mid;
    else hi = mid;
  }
  const a = ghost[lo];
  const b = ghost[hi];
  const span = b.time - a.time || 0.001;
  const t = Math.max(0, Math.min(1, (lapTime - a.time) / span));

  // Shortest angle interpolation
  let dH = b.heading - a.heading;
  while (dH > Math.PI) dH -= Math.PI * 2;
  while (dH < -Math.PI) dH += Math.PI * 2;

  return {
    time: lapTime,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    heading: a.heading + dH * t,
    steerAngle: a.steerAngle + (b.steerAngle - a.steerAngle) * t,
    brakeLights: a.brakeLights,
    progress: a.progress + (b.progress - a.progress) * t,
  };
}
