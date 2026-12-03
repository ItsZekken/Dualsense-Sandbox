import test from 'node:test';
import assert from 'node:assert/strict';
import { TRIGGER_EFFECT } from '../../../shared/dualsense/protocol';
import { getNozzleById } from '../data/palettes';
import { STENCIL_CONTRACTS } from '../data/stencils';
import { createCanPhysicsState, stepCanPhysics } from './canPhysics';
import {
  calibrateGyroBias,
  createGyroAimState,
  detectCanGripOrientation,
  remapGyroAxes,
  stepGyroAim,
} from './gyro';
import { computeChromaHaptics } from './haptics';
import {
  createStencilCoverageGrid,
  evaluateStencilCoverage,
  rasterizeStencilCoverage,
  stampStencilCoverage,
} from './painter';

test('1D mixing ball rebounds on alternating linear shakes, emits directional impacts, and recharges PSI', () => {
  const can = createCanPhysicsState(20);
  const fatNozzle = getNozzleById('fat');

  // Drain PSI first by spraying
  for (let i = 0; i < 40; i++) {
    stepCanPhysics(can, {
      dt: 0.025,
      gripMode: 'CAN',
      accelX: 1,
      accelY: 0,
      accelZ: 0,
      manualShakeIntensity: 0,
      valveOpen: 1,
      nozzle: fatNozzle,
    });
  }
  const drainedPsi = can.psi;
  assert.ok(drainedPsi < 20, `Expected spraying to drain PSI below 20, got ${drainedPsi}`);

  // Vigorously shake along can axis -> should trigger both top & bottom impacts and recharge PSI
  let sawTop = false;
  let sawBottom = false;
  for (let i = 0; i < 120; i++) {
    const t = i * 0.016;
    const shakeAccelX = 1.0 + Math.sin(t * 28) * 2.4;
    const { impact } = stepCanPhysics(can, {
      dt: 0.016,
      gripMode: 'CAN',
      accelX: shakeAccelX,
      accelY: 0,
      accelZ: 0,
      manualShakeIntensity: 0,
      valveOpen: 0,
      nozzle: fatNozzle,
    });
    if (impact?.end === 'top') sawTop = true;
    if (impact?.end === 'bottom') sawBottom = true;
  }

  assert.equal(sawTop, true, 'Expected mixing ball to impact top endcap during shake');
  assert.equal(sawBottom, true, 'Expected mixing ball to impact bottom endcap during shake');
  assert.ok(can.psi > drainedPsi + 25, `Expected shaking to recharge PSI substantially, got ${can.psi}`);
});

test('Gyro engine distinguishes CAN GRIP vs STANDARD GRIP axis remapping, vertical orientation, and bias calibration', () => {
  const vertical = detectCanGripOrientation(0.95, 0.05, 0.1);
  assert.equal(vertical.isVertical, true);
  assert.equal(vertical.sign, 1);

  const horizontal = detectCanGripOrientation(0.05, -0.98, 0.05);
  assert.equal(horizontal.isVertical, false);

  // Remap differs cleanly between CAN GRIP (90° vertical) and STANDARD GRIP (horizontal)
  const canMap = remapGyroAxes(-0.5, 0.2, 0.1, 'CAN', 1);
  const stdMap = remapGyroAxes(-0.5, 0.2, 0.1, 'STANDARD', 1);
  assert.ok(canMap.aimDx > 0.3, 'CAN GRIP yaw around X moves crosshair horizontally');
  assert.ok(stdMap.aimDy > 0.3, 'STANDARD GRIP pitch around X moves crosshair vertically');

  // Bias calibration zeroes resting drift and recenters reticle to (0.5, 0.5)
  const state = createGyroAimState();
  state.x = 0.82;
  state.y = 0.21;
  calibrateGyroBias(state, { gyroX: 0.04, gyroY: -0.03, gyroZ: 0.02 });
  assert.equal(state.x, 0.5);
  assert.equal(state.y, 0.5);
  assert.equal(state.biasX, 0.04);

  // Feeding constant bias reading produces zero drift on stepGyroAim
  for (let i = 0; i < 30; i++) {
    stepGyroAim(
      state,
      { gyroX: 0.04, gyroY: -0.03, gyroZ: 0.02, accelX: 0.95, accelY: 0, accelZ: 0 },
      'CAN',
      0.016
    );
  }
  assert.ok(Math.abs(state.x - 0.5) < 0.001, 'Calibrated bias must eliminate static drift');
  assert.ok(Math.abs(state.y - 0.5) < 0.001);
});

test('Chroma R2 valve haptics switch from crisp nozzle profiles at healthy PSI to sputter vibration at low PSI', () => {
  const pigmentRgb = { r: 255, g: 90, b: 31 };

  const skinnyHealthy = computeChromaHaptics({
    psi: 80,
    nozzleId: 'skinny',
    valveOpen: 0.6,
    pigmentRgb,
    topHitImpulse: 0,
    bottomHitImpulse: 0,
    peelVelocity: 0,
    peelSnapImpulse: 0,
    rulerActive: false,
    isCalibrating: false,
    timeSec: 1.0,
  });
  assert.equal(skinnyHealthy.r2.raw11?.[0], TRIGGER_EFFECT.WEAPON);
  assert.equal(skinnyHealthy.lightbar.r, 255);
  assert.equal(skinnyHealthy.lightbar.g, 90);
  assert.equal(skinnyHealthy.playerLedMask, 0x1b); // 4/5 bars at 80% PSI

  const lowPsiSputter = computeChromaHaptics({
    psi: 12,
    nozzleId: 'skinny',
    valveOpen: 0.8,
    pigmentRgb,
    topHitImpulse: 0.9,
    bottomHitImpulse: 0,
    peelVelocity: 0,
    peelSnapImpulse: 0,
    rulerActive: false,
    isCalibrating: false,
    timeSec: 1.0,
  });
  assert.equal(
    lowPsiSputter.r2.raw11?.[0],
    TRIGGER_EFFECT.VIBRATION,
    'Low PSI must engage official 0x26 sputter vibration'
  );
  assert.ok(
    lowPsiSputter.rumbleRightHigh > lowPsiSputter.rumbleLeftLow,
    'Top endcap mixing ball hit must emphasize right high-frequency motor'
  );
});

test('Stencil coverage grid accurately rasterizes mural cutouts and reaches >=85% when sprayed', () => {
  assert.equal(STENCIL_CONTRACTS.length, 4);
  const grid = createStencilCoverageGrid(80, 60);
  const firstLayer = STENCIL_CONTRACTS[0].layers[0]; // Solar disc + horizon bar

  rasterizeStencilCoverage(grid, firstLayer);
  assert.ok(grid.totalOpenCells > 150, 'Stencil layer must expose substantial open cutout area');
  assert.equal(evaluateStencilCoverage(grid), 0);

  // Sweep spray passes across the mural bounds
  for (let y = 0.1; y <= 0.9; y += 0.12) {
    for (let x = 0.1; x <= 0.9; x += 0.12) {
      stampStencilCoverage(grid, x, y, 0.14, 0.14);
    }
  }

  const finalCov = evaluateStencilCoverage(grid);
  assert.ok(finalCov >= 85, `Expected full sweep to exceed 85% coverage, got ${finalCov}`);
});
