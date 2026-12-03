import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SENSOR_LAB_PROFILES,
  createR2DetentState,
  createStickRepeatState,
  slotPlayerLedMask,
  stepR2Detent,
  stepStickHorizontalRepeat,
  wrapIndex,
} from './hubNavigation';

test('wrapIndex cycles cleanly forward and backward across arbitrary experience counts', () => {
  assert.equal(wrapIndex(0, 1, 3), 1);
  assert.equal(wrapIndex(2, 1, 3), 0);
  assert.equal(wrapIndex(0, -1, 3), 2);
  assert.equal(wrapIndex(3, 1, 4), 0);
  assert.equal(wrapIndex(0, -1, 4), 3);
});

test('slotPlayerLedMask maps 0-based columns to calibrated DualSense Player LED bars', () => {
  assert.equal(slotPlayerLedMask(0), 0x04); // 01
  assert.equal(slotPlayerLedMask(1), 0x0a); // 02
  assert.equal(slotPlayerLedMask(2), 0x0e); // 03
  assert.equal(slotPlayerLedMask(3), 0x1b); // 04
});

test('stepStickHorizontalRepeat triggers once on deflection, debounces, and resets cleanly', () => {
  let state = createStickRepeatState();

  // Below threshold does nothing
  let res = stepStickHorizontalRepeat(state, 0.35, 16);
  assert.equal(res.delta, 0);
  state = res.next;

  // Deflect right past threshold -> fires +1 immediately
  res = stepStickHorizontalRepeat(state, 0.85, 16);
  assert.equal(res.delta, 1);
  state = res.next;

  // Holding for 100ms does not double-fire
  res = stepStickHorizontalRepeat(state, 0.85, 100);
  assert.equal(res.delta, 0);
  state = res.next;

  // Holding past initial repeat (320ms total) repeats smoothly
  res = stepStickHorizontalRepeat(state, 0.85, 250);
  assert.equal(res.delta, 1);
  state = res.next;

  // Returning near center resets immediately
  res = stepStickHorizontalRepeat(state, 0.05, 16);
  assert.equal(res.delta, 0);
  assert.equal(res.next.dir, 0);
});

test('stepR2Detent builds tension smoothly, fires once past 72%, and requires release to rearm', () => {
  // Returning from a game while R2 is still held starts disarmed
  let disarmed = createR2DetentState(0.8);
  let out = stepR2Detent(disarmed, 0.9);
  assert.equal(out.launched, false);
  out = stepR2Detent(out.next, 0.1);
  assert.equal(out.next.armed, true);

  // Progressive pull builds tension without launching
  let state = out.next;
  out = stepR2Detent(state, 0.36);
  assert.equal(out.launched, false);
  assert.ok(out.tension > 0.45 && out.tension < 0.55);
  state = out.next;

  // Breaking detent (> 0.72) launches exactly once
  out = stepR2Detent(state, 0.78);
  assert.equal(out.launched, true);
  assert.equal(out.tension, 1);
  state = out.next;

  // Continued hold does not re-fire
  out = stepR2Detent(state, 0.95);
  assert.equal(out.launched, false);
});

test('SENSOR_LAB_PROFILES defines all 4 adaptive trigger presets cleanly', () => {
  assert.deepEqual(
    SENSOR_LAB_PROFILES.map((p) => p.id),
    ['OFF', 'SPRING', 'DETENT', 'PULSE']
  );
  assert.equal(SENSOR_LAB_PROFILES[0].spec.mode, 0x00);
  assert.equal(SENSOR_LAB_PROFILES[1].spec.mode, 0x01);
  assert.equal(SENSOR_LAB_PROFILES[2].spec.mode, 0x02);
  assert.equal(SENSOR_LAB_PROFILES[3].spec.mode, 0x06);
});
