import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DS_OUTPUT_BT_TAG,
  DS_OUTPUT_LIGHTBAR_SETUP_LIGHT_OUT,
  DS_OUTPUT_VALID_FLAG2,
  PLAYER_LED_MASKS,
  TRIGGER_EFFECT,
  buildDualSenseBluetoothOutputReport,
  buildDualSenseUsbOutputReport,
  computeDualSenseBtCrc32,
  createNeutralOutputReport,
  parseDualSenseInputReport,
  playerLedMaskFromLevel,
  playerLedMaskFromStep,
  triggerFeedback,
  triggerOff,
  triggerSlopeFeedback,
  triggerVibration,
  triggerWeapon,
} from './protocol';

test('parseDualSenseInputReport decodes USB 0x01 sticks, triggers, buttons, IMU, and 12-bit touchpad', () => {
  const buf = new ArrayBuffer(63);
  const view = new DataView(buf);

  view.setUint8(0, 255);
  view.setUint8(1, 0);
  view.setUint8(2, 128);
  view.setUint8(3, 255);
  view.setUint8(4, 128);
  view.setUint8(5, 255);

  view.setUint8(7, 0x02 | 0x10 | 0x20 | 0x80);
  view.setUint8(8, 0x02 | 0x20 | 0x40);
  view.setUint8(9, 0x01 | 0x02 | 0x04); // PS + Touchpad Click + Mute

  view.setInt16(15, 16384, true);
  view.setInt16(17, -16384, true);
  view.setInt16(19, 8192, true);
  view.setInt16(21, 4096, true);
  view.setInt16(23, -8192, true);
  view.setInt16(25, 8192, true);

  const rawX = 960;
  const rawY = 540;
  view.setUint8(32, 0x01);
  view.setUint8(33, rawX & 0xff);
  view.setUint8(34, ((rawX >> 8) & 0x0f) | ((rawY & 0x0f) << 4));
  view.setUint8(35, (rawY >> 4) & 0xff);

  const parsed = parseDualSenseInputReport(view, 0x01);
  assert.ok(parsed);
  assert.ok(parsed.lx > 0.98);
  assert.ok(parsed.ly < -0.98);
  assert.equal(parsed.rx, 0);
  assert.ok(parsed.ry > 0.98);
  assert.ok(Math.abs(parsed.l2 - 128 / 255) < 0.01);
  assert.equal(parsed.r2, 1);
  assert.equal(parsed.dpad, 2);
  assert.equal(parsed.dpadCompass, 'E');
  assert.equal(parsed.ps, true);
  assert.equal(parsed.touchpadClick, true);
  assert.equal(parsed.mute, true);
  assert.equal(parsed.touchRawX, 960);
  assert.equal(parsed.touchRawY, 540);
});

test('parseDualSenseInputReport decodes Bluetooth 0x31 (+1 offset) IMU and Finger 2 fallback', () => {
  const buf = new ArrayBuffer(77);
  const view = new DataView(buf);
  view.setUint8(0, 0x02);
  view.setUint8(1, 128);
  view.setUint8(2, 128);
  view.setUint8(3, 128);
  view.setUint8(4, 128);
  view.setInt16(16, -8192, true);
  view.setInt16(22, 8192, true);

  view.setUint8(33, 0x80);
  const rawX = 1440;
  const rawY = 270;
  view.setUint8(37, 0x02);
  view.setUint8(38, rawX & 0xff);
  view.setUint8(39, ((rawX >> 8) & 0x0f) | ((rawY & 0x0f) << 4));
  view.setUint8(40, (rawY >> 4) & 0xff);

  const parsed = parseDualSenseInputReport(view, 0x31);
  assert.ok(parsed);
  assert.ok(Math.abs(parsed.gyroX - -0.25) < 0.001);
  assert.ok(Math.abs(parsed.accelX - 1.0) < 0.001);
  assert.equal(parsed.touchActive, true);
  assert.equal(parsed.touchRawX, 1440);
  assert.equal(parsed.touchRawY, 270);
});

test('Official PS5 SDK adaptive trigger builders pack exact 11-byte zone payloads', () => {
  const off = triggerOff();
  assert.equal(off.raw11?.[0], TRIGGER_EFFECT.OFF);

  // Weapon (0x25): start=4, end=6, strength=7 -> zones = (1<<4)|(1<<6) = 0x0050, force=6
  const weapon = triggerWeapon(4, 6, 7);
  assert.equal(weapon.raw11?.[0], TRIGGER_EFFECT.WEAPON);
  assert.equal(weapon.raw11?.[1], 0x50);
  assert.equal(weapon.raw11?.[2], 0x00);
  assert.equal(weapon.raw11?.[3], 6);

  // Feedback (0x21): pos=2, strength=8 -> zones 2..9 active (0x03FC), force=7 in each
  const fb = triggerFeedback(2, 8);
  assert.equal(fb.raw11?.[0], TRIGGER_EFFECT.FEEDBACK);
  assert.equal(fb.raw11?.[1], 0xfc);
  assert.equal(fb.raw11?.[2], 0x03);

  // Slope Feedback (0x21)
  const slope = triggerSlopeFeedback(1, 9, 2, 8);
  assert.equal(slope.raw11?.[0], TRIGGER_EFFECT.FEEDBACK);
  assert.equal(slope.raw11?.[1], 0xfe);
  assert.equal(slope.raw11?.[2], 0x03);

  // Vibration (0x26): pos=1, amp=6, freq=26Hz -> freq at index +9
  const vib = triggerVibration(1, 6, 26);
  assert.equal(vib.raw11?.[0], TRIGGER_EFFECT.VIBRATION);
  assert.equal(vib.raw11?.[1], 0xfe);
  assert.equal(vib.raw11?.[2], 0x03);
  assert.equal(vib.raw11?.[9], 26);
});

test('buildDualSenseUsbOutputReport writes 47-byte USB report with dirty trigger gating and lightbar unlock', () => {
  const payload = buildDualSenseUsbOutputReport(
    {
      rumbleRightHigh: 120,
      rumbleLeftLow: 200,
      r2: triggerWeapon(4, 6, 7),
      l2: triggerVibration(1, 6, 26),
      playerLedMask: PLAYER_LED_MASKS[5],
      lightbar: { r: 220, g: 175, b: 105 },
    },
    undefined,
    { initLightbarSetup: true }
  );

  assert.equal(payload.length, 47);
  assert.equal(payload[0], 0x0f);
  assert.equal(payload[1], 0x14);
  assert.equal(payload[2], 120);
  assert.equal(payload[3], 200);
  assert.equal(payload[10], TRIGGER_EFFECT.WEAPON);
  assert.equal(payload[11], 0x50);
  assert.equal(payload[13], 6);
  assert.equal(payload[21], TRIGGER_EFFECT.VIBRATION);
  assert.equal(payload[30], 26); // L2 offset 21 + 9 = 30
  assert.equal(payload[38], DS_OUTPUT_VALID_FLAG2.LIGHTBAR_SETUP);
  assert.equal(payload[41], DS_OUTPUT_LIGHTBAR_SETUP_LIGHT_OUT);
  assert.equal(payload[43], 0x1f);
  assert.equal(payload[44], 220);
  assert.equal(payload[45], 175);
  assert.equal(payload[46], 105);

  // Dirty-state gating: skipping unchanged trigger writes clears 0x04 / 0x08 flags
  const gated = buildDualSenseUsbOutputReport(
    createNeutralOutputReport(),
    undefined,
    { updateR2: false, updateL2: false }
  );
  assert.equal(gated[0], 0x03);
  assert.equal(gated[10], 0x00);
  assert.equal(gated[21], 0x00);
});

test('buildDualSenseBluetoothOutputReport follows Linux hid-playstation.c 77-byte 0x31 layout + CRC32', () => {
  const report = buildDualSenseBluetoothOutputReport(
    {
      rumbleRightHigh: 90,
      rumbleLeftLow: 150,
      r2: triggerWeapon(4, 6, 7),
      l2: triggerFeedback(1, 4),
      playerLedMask: playerLedMaskFromLevel(0.6),
      lightbar: { r: 120, g: 215, b: 255 },
    },
    undefined,
    { btSequence: 5 }
  );

  assert.equal(report.length, 77);
  assert.equal(report[0], 0x50); // seq 5 in high nibble
  assert.equal(report[1], DS_OUTPUT_BT_TAG); // mandatory 0x10 tag
  // common starts at byte 2!
  assert.equal(report[2], 0x0f);
  assert.equal(report[3], 0x14);
  assert.equal(report[12], TRIGGER_EFFECT.WEAPON); // 2 + 10
  assert.equal(report[23], TRIGGER_EFFECT.FEEDBACK); // 2 + 21
  assert.equal(report[46], 120); // 2 + 44
  assert.equal(report[47], 215); // 2 + 45
  assert.equal(report[48], 255); // 2 + 46

  const expectedCrc = computeDualSenseBtCrc32([0xa2, 0x31], report, 73);
  const actualCrc =
    (report[73] | (report[74] << 8) | (report[75] << 16) | (report[76] << 24)) >>> 0;
  assert.equal(actualCrc, expectedCrc);
});

test('Player LED mask helpers and neutral output report produce calibrated values', () => {
  assert.equal(playerLedMaskFromStep(0), 0x00);
  assert.equal(playerLedMaskFromStep(4), 0x1b);
  assert.equal(playerLedMaskFromLevel(0.0), 0x00);
  assert.equal(playerLedMaskFromLevel(0.2), 0x04);
  assert.equal(playerLedMaskFromLevel(0.4), 0x0a);
  assert.equal(playerLedMaskFromLevel(0.6), 0x0e);
  assert.equal(playerLedMaskFromLevel(0.8), 0x1b);
  assert.equal(playerLedMaskFromLevel(1.0), 0x1f);

  const neutral = createNeutralOutputReport();
  assert.equal(neutral.rumbleLeftLow, 0);
  assert.equal(neutral.rumbleRightHigh, 0);
  assert.equal(neutral.r2.raw11?.[0], TRIGGER_EFFECT.OFF);
  assert.equal(neutral.l2.raw11?.[0], TRIGGER_EFFECT.OFF);
});
