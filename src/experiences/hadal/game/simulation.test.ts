import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYER_LED_MASKS,
  buildDualSenseUsbOutputReport,
} from '../../../shared/dualsense/protocol';
import {
  createDefaultOutputState,
  createInitialControllerState,
  toDualSenseOutputReport,
} from './input';
import {
  createSimulation,
  enterExtractionMode,
  finishRelicUnlock,
  stepSimulation,
  triggerHullBreach,
} from './simulation';
import {
  castRayAgainstWorld,
  createTrenchWorld,
  resolveCircleWorldCollision,
  yToDepthMeters,
} from './world';

test('HADAL output adapter maps simulation commands into 47-byte DualSense packet', () => {
  const cmd = createDefaultOutputState();
  cmd.rumbleRight = 180;
  cmd.rumbleLeft = 220;
  cmd.r2 = { mode: 0x02, param0: 0x90, param1: 0xd0, param2: 0xe8 };
  cmd.l2 = { mode: 0x06, param0: 0x20, param1: 0xcc, param2: 0x18 };
  cmd.playerLedLevel = 4;
  cmd.lightbarR = 255;
  cmd.lightbarG = 46;
  cmd.lightbarB = 76;

  const payload = buildDualSenseUsbOutputReport(toDualSenseOutputReport(cmd));
  assert.equal(payload.length, 47);
  assert.equal(payload[2], 180);
  assert.equal(payload[3], 220);
  assert.equal(payload[10], 0x25); // Official Weapon detent compiled from section spec
  assert.equal(payload[21], 0x26); // Official Vibration compiled from vibration spec
  assert.equal(payload[30], 0x20); // L2 frequency byte (21 + 9)
  assert.equal(payload[43], PLAYER_LED_MASKS[4]);
  assert.equal(payload[44], 255);
  assert.equal(payload[45], 46);
  assert.equal(payload[46], 76);
});

test('Trench world spawns player in open water, maps depths 4200m..10920m, and raycasts walls accurately', () => {
  const world = createTrenchWorld();
  assert.equal(yToDepthMeters(0), 4200);
  assert.equal(yToDepthMeters(3360), 10920);
  assert.equal(world.relics.length, 4);

  const col = resolveCircleWorldCollision(world, world.spawn.x, world.spawn.y, 40, {
    collided: false,
    pushX: 0,
    pushY: 0,
    normalX: 0,
    normalY: 0,
    impactKind: 'rock',
  });
  assert.equal(col.collided, false);

  const hit = castRayAgainstWorld(world, world.spawn.x, world.spawn.y, -1, 0, 600, {
    hit: false,
    dist: 0,
    x: 0,
    y: 0,
    kind: 'rock',
  });
  assert.equal(hit.hit, true);
  assert.equal(hit.kind, 'rock');
  assert.ok(hit.dist > 250 && hit.dist < 420);
});

test('Active R2 Sonar detent fires full ping, and L2 Silent Running suppresses noise', () => {
  const sim = createSimulation(true);
  const input = createInitialControllerState();

  input.r2 = 0.85;
  stepSimulation(sim, input, 0.016);
  assert.equal(sim.pingsFired, 1);
  assert.ok(sim.audioEvents.some((e) => e.type === 'sonar_ping'));
  assert.ok(sim.noiseDb >= 95);

  input.r2 = 0;
  input.l2 = 0.9;
  for (let i = 0; i < 60; i++) {
    stepSimulation(sim, input, 0.03);
  }
  assert.equal(sim.silentRunning, true);
  assert.ok(sim.noiseDb <= 12);
});

test('Safe-cracking seats pins in R2 band, triggers over-torque clang on excess pull, and unlocks chasm after 3 boxes', () => {
  const sim = createSimulation(true);
  const input = createInitialControllerState();

  enterExtractionMode(sim, 0);
  assert.equal(sim.playMode, 'EXTRACTION');

  input.r2 = 0.96;
  stepSimulation(sim, input, 0.016);
  assert.ok(sim.audioEvents.some((e) => e.type === 'overtorque_clang'));
  assert.ok(sim.extraction.overTorqueFlash > 0);

  input.r2 = 0;
  stepSimulation(sim, input, 0.016);
  sim.extraction.dialAngle = sim.world.relics[0].pinAngles[0];
  const midBand = (sim.extraction.targetMin + sim.extraction.targetMax) * 0.5;
  input.r2 = midBand;
  for (let i = 0; i < 30; i++) {
    stepSimulation(sim, input, 0.033);
  }
  assert.equal(sim.extraction.ringIndex, 1);

  assert.equal(sim.world.sealOpen, false);
  finishRelicUnlock(sim, 0);
  finishRelicUnlock(sim, 1);
  finishRelicUnlock(sim, 2);
  assert.equal(sim.world.sealOpen, true);
  assert.equal(sim.unlockedLogIds.length, 3);
});

test('Emergency Bulkhead Breach drops hull 100->65 and seals cleanly after holding L2 + R2 for 2 seconds', () => {
  const sim = createSimulation(true);
  const input = createInitialControllerState();

  triggerHullBreach(sim, 'stalker', 0);
  assert.equal(sim.hull, 65);
  assert.equal(sim.playMode, 'BREACH');
  assert.equal(sim.breach.active, true);

  input.l2 = 0.9;
  input.r2 = 0.9;
  for (let i = 0; i < 4; i++) stepSimulation(sim, input, 0.03);
  for (let i = 0; i < 70; i++) {
    stepSimulation(sim, input, 0.033);
    if (!sim.breach.active) break;
  }

  assert.equal(sim.playMode, 'NAVIGATION');
  assert.equal(sim.breach.active, false);
  assert.equal(sim.breachesSurvived, 1);
});
