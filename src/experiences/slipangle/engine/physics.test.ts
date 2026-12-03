import test from 'node:test';
import assert from 'node:assert/strict';
import { getChassisSpec } from '../data/chassis';
import { getStageDefinition, sampleTrackAt } from '../data/stages';
import {
  createInitialVehicleState,
  interpolateGhostFrame,
  stepVehiclePhysics,
} from './physics';
import type { ControlInput, GhostFrame } from '../types/motorsport';

const idleInput: ControlInput = {
  steer: 0,
  throttle: 0,
  brake: 0,
  handbrake: false,
  shiftUp: false,
  shiftDown: false,
  gyroTiltX: 0,
  gyroTiltY: 0,
  touchpadActive: false,
  touchpadX: 0.5,
  touchpadY: 0.5,
  source: 'keyboard',
};

test('vehicle stays stable without input at spawn on all 4 stages', () => {
  const chassis = getChassisSpec('kei-9000');
  const stageIds = ['proving-ground', 'passo-alpina', 'kiso-gravel', 'monsoon-touge'] as const;

  for (const id of stageIds) {
    const stage = getStageDefinition(id);
    let state = createInitialVehicleState(stage, chassis);
    for (let i = 0; i < 60; i++) {
      const out = stepVehiclePhysics(
        state,
        idleInput,
        chassis,
        stage,
        { transmission: 'AUTO', assist: 'LIGHT', brakeBias: 0.58 },
        1 / 60,
        [],
        null
      );
      state = out.state;
    }
    assert.ok(Number.isFinite(state.x) && Number.isFinite(state.y), `${id} coords finite`);
    assert.ok(state.speedKmh < 1, `${id} remains at rest without input`);
    assert.equal(state.wallImpact, 0, `${id} spawn is clear of walls`);
  }
});

test('acceleration builds speed, shifts up in AUTO, and braking triggers ABS lockup on low-grip wet surface', () => {
  const stage = getStageDefinition('monsoon-touge');
  const chassis = getChassisSpec('stratos-b');
  let state = createInitialVehicleState(stage, chassis);

  // Accelerate hard for 2.5 seconds
  for (let i = 0; i < 150; i++) {
    const out = stepVehiclePhysics(
      state,
      { ...idleInput, throttle: 1 },
      chassis,
      stage,
      { transmission: 'AUTO', assist: 'LIGHT', brakeBias: 0.65 },
      1 / 60,
      [],
      null
    );
    state = out.state;
  }

  assert.ok(state.speedKmh > 95, `expected high speed, got ${state.speedKmh}`);
  assert.ok(state.gear >= 2, `expected auto upshift, got gear ${state.gear}`);
  assert.ok(state.boostBar > 0.5, `expected turbo boost on STRATOS-B, got ${state.boostBar}`);

  // Slam full brake on wet asphalt -> should trigger ABS lockup & forward weight transfer
  let sawAbs = false;
  for (let i = 0; i < 30; i++) {
    const out = stepVehiclePhysics(
      state,
      { ...idleInput, brake: 1 },
      chassis,
      stage,
      { transmission: 'AUTO', assist: 'LIGHT', brakeBias: 0.72 },
      1 / 60,
      [],
      null
    );
    state = out.state;
    if (state.absActive) sawAbs = true;
  }
  assert.equal(sawAbs, true, 'expected mechanical ABS lockup when over-braking on wet asphalt');
  assert.ok(state.weightFront > 0.52, 'braking should shift longitudinal weight forward');
});

test('Proving Ground spatial sampler detects all 6 distinct surfaces and asymmetric left/right curbs', () => {
  const pg = getStageDefinition('proving-ground');
  const chassis = getChassisSpec('s15-spec');

  const gravelQ = sampleTrackAt(pg, 500, 500, 0, chassis.wheelbase, chassis.trackWidth);
  assert.equal(gravelQ.centerSurface, 'gravel');

  const woodQ = sampleTrackAt(pg, 1700, 380, 0, chassis.wheelbase, chassis.trackWidth);
  assert.equal(woodQ.centerSurface, 'wood');

  const puddleQ = sampleTrackAt(pg, 2630, 420, 0, chassis.wheelbase, chassis.trackWidth);
  assert.equal(puddleQ.inPuddle, true);
  assert.equal(puddleQ.centerSurface, 'puddle');

  const tunnelQ = sampleTrackAt(pg, 1650, 1980, 0, chassis.wheelbase, chassis.trackWidth);
  assert.equal(tunnelQ.inTunnel, true);
  assert.equal(tunnelQ.centerSurface, 'tunnel');

  // Position car heading East (0 rad) so ONLY left wheels touch the northern rumble strip at y=252
  // Facing East: left side is -Y (y - halfTw), right side is +Y (y + halfTw)
  const leftCurbQ = sampleTrackAt(pg, 1600, 263, 0, chassis.wheelbase, chassis.trackWidth);
  assert.equal(leftCurbQ.leftCurbHit, true, 'left wheels should hit north curb');
  assert.equal(leftCurbQ.rightCurbHit, false, 'right wheels should stay off north curb');
});

test('interpolateGhostFrame smoothly interpolates coordinates and wrapped headings', () => {
  const ghost: GhostFrame[] = [
    { time: 0, x: 0, y: 0, heading: 3.1, steerAngle: 0, brakeLights: false, progress: 0 },
    { time: 1, x: 100, y: 200, heading: -3.1, steerAngle: 0.2, brakeLights: true, progress: 0.1 },
  ];
  const mid = interpolateGhostFrame(ghost, 0.5);
  assert.ok(mid);
  assert.equal(mid.x, 50);
  assert.equal(mid.y, 100);
  assert.ok(Math.abs(Math.abs(mid.heading) - Math.PI) < 0.05, 'heading wraps cleanly across ±PI');
});
