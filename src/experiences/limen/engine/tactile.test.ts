import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSingularityState, getWorldConfig } from './harmonicEngine';
import { computeTactileOutput } from './tactile';

test('computeTactileOutput switches triggers to resonant coil mode during Singularity charge', () => {
  const world = getWorldConfig(0);
  const idleOut = computeTactileOutput({
    world,
    r2: 0.4,
    l2: 0,
    audio: { rms: 0.2, subEnergy: 0.1, midEnergy: 0.2, highEnergy: 0.1, transient: 0 },
    audioReactiveHaptics: true,
    singularity: createInitialSingularityState(),
    bloomPulse: 0,
    clickPulse: 0,
    flashColor: null,
    timeSec: 1.0,
  });
  assert.equal(idleOut.r2.mode, 0x02);

  const chargingOut = computeTactileOutput({
    world,
    r2: 0.9,
    l2: 0.2,
    audio: { rms: 0.6, subEnergy: 0.5, midEnergy: 0.5, highEnergy: 0.4, transient: 0.3 },
    audioReactiveHaptics: true,
    singularity: { phase: 'charging', charge: 0.85, resolutionDecay: 0, flashIntensity: 0 },
    bloomPulse: 0,
    clickPulse: 0,
    flashColor: null,
    timeSec: 1.0,
  });
  assert.equal(chargingOut.r2.mode, 0x06);
  assert.equal(chargingOut.l2.mode, 0x06);
  assert.ok(chargingOut.lightbar.r > 200 && chargingOut.lightbar.g > 180);
});
