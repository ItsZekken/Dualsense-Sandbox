import { clamp, clampByte, normalizeStickByte } from '../math';

export const DUALSENSE_VENDOR_ID = 0x054c;
export const DUALSENSE_PRODUCT_ID_STANDARD = 0x0ce6;
export const DUALSENSE_PRODUCT_ID_EDGE = 0x0df2;

export const DUALSENSE_PRODUCT_IDS = [
  DUALSENSE_PRODUCT_ID_STANDARD,
  DUALSENSE_PRODUCT_ID_EDGE,
] as const;

export const DUALSENSE_HID_FILTERS = [
  { vendorId: DUALSENSE_VENDOR_ID, productId: DUALSENSE_PRODUCT_ID_STANDARD },
  { vendorId: DUALSENSE_VENDOR_ID, productId: DUALSENSE_PRODUCT_ID_EDGE },
];

/**
 * Legacy compact trigger mode constants (automatically translated by `encodeAdaptiveTriggerBlock`
 * into the official 11-byte Sony PS5 SDK firmware modes 0x05 / 0x21 / 0x25 / 0x26).
 */
export const TRIGGER_MODE = {
  OFF: 0x00,
  CONTINUOUS: 0x01,
  SECTION: 0x02,
  VIBRATION: 0x06,
} as const;

export type TriggerMode = (typeof TRIGGER_MODE)[keyof typeof TRIGGER_MODE];

/**
 * Official Sony PS5 DualSense / DualSense Edge firmware Adaptive Trigger effect opcodes.
 */
export const TRIGGER_EFFECT = {
  OFF: 0x05,
  FEEDBACK: 0x21,
  WEAPON: 0x25,
  VIBRATION: 0x26,
} as const;

/** Linux hid-playstation.c output flag constants */
export const DS_OUTPUT_VALID_FLAG0 = {
  COMPATIBLE_VIBRATION: 0x01,
  HAPTICS_SELECT: 0x02,
  RIGHT_TRIGGER_MOTOR: 0x04,
  LEFT_TRIGGER_MOTOR: 0x08,
} as const;

export const DS_OUTPUT_VALID_FLAG1 = {
  MIC_MUTE_LED: 0x01,
  POWER_SAVE: 0x02,
  LIGHTBAR: 0x04,
  RELEASE_LEDS: 0x08,
  PLAYER_LEDS: 0x10,
} as const;

export const DS_OUTPUT_VALID_FLAG2 = {
  LIGHTBAR_SETUP: 0x02,
} as const;

export const DS_OUTPUT_LIGHTBAR_SETUP_LIGHT_OUT = 0x02;
export const DS_OUTPUT_BT_TAG = 0x10;

/**
 * Calibrated 5-bit DualSense Player LED masks (0..5 lit bars).
 */
export const PLAYER_LED_MASKS = [0x00, 0x04, 0x0a, 0x0e, 0x1b, 0x1f] as const;

export type DpadCompass = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'NONE';

const DPAD_COMPASS_TABLE: readonly DpadCompass[] = [
  'N',
  'NE',
  'E',
  'SE',
  'S',
  'SW',
  'W',
  'NW',
  'NONE',
];

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/**
 * Adaptive trigger command. Supports either:
 * - Official PS5 SDK builders (`triggerOff`, `triggerFeedback`, `triggerSlopeFeedback`,
 *   `triggerWeapon`, `triggerVibration`) which attach a pre-encoded 11-byte firmware block, OR
 * - Legacy compact `{ mode, p1, p2, p3 }` specs, automatically compiled into official
 *   0x05 / 0x21 / 0x25 / 0x26 zone-packed blocks for jitter-free DualSense & Edge execution.
 */
export interface AdaptiveTriggerSpec {
  mode: TriggerMode;
  p1: number; // 0..255
  p2: number; // 0..255
  p3: number; // 0..255
  /** Optional official 11-byte Sony SDK hardware trigger block (takes priority if present). */
  raw11?: readonly number[];
}

export interface DualSenseOutputReport {
  rumbleRightHigh: number; // 0..255 high-frequency right motor
  rumbleLeftLow: number;   // 0..255 low-frequency left motor
  r2: AdaptiveTriggerSpec;
  l2: AdaptiveTriggerSpec;
  playerLedMask: number;   // 5-bit mask (0x00..0x1f)
  lightbar: RGB;
}

export interface BuildOutputReportOptions {
  /** Whether to set R2 trigger update flag (0x04). Defaults to true. */
  updateR2?: boolean;
  /** Whether to set L2 trigger update flag (0x08). Defaults to true. */
  updateL2?: boolean;
  /** Sends valid_flag2=0x02 + lightbar_setup=0x02 once after connect to unlock RGB control. */
  initLightbarSetup?: boolean;
  /** 4-bit rolling sequence number (0..15) for Bluetooth 0x31 packets. */
  btSequence?: number;
}

export interface ParsedDualSenseReport {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
  dpad: number;
  dpadCompass: DpadCompass;
  square: boolean;
  cross: boolean;
  circle: boolean;
  triangle: boolean;
  l1: boolean;
  r1: boolean;
  create: boolean;
  options: boolean;
  l3: boolean;
  r3: boolean;
  ps: boolean;
  touchpadClick: boolean;
  mute: boolean;
  rawGyroX: number;
  rawGyroY: number;
  rawGyroZ: number;
  rawAccelX: number;
  rawAccelY: number;
  rawAccelZ: number;
  gyroX: number;
  gyroY: number;
  gyroZ: number;
  accelX: number;
  accelY: number;
  accelZ: number;
  touchActive: boolean;
  touchRawX: number;
  touchRawY: number;
  touchX: number;
  touchY: number;
}

/* ============================================================================
   OFFICIAL SONY PS5 SDK ADAPTIVE TRIGGER ENCODERS (11-byte hardware payloads)
   ============================================================================ */

/**
 * Official Off (`0x05`): cleanly disengages trigger motor and resets gear position.
 */
export function triggerOff(): AdaptiveTriggerSpec {
  return {
    mode: TRIGGER_MODE.OFF,
    p1: 0,
    p2: 0,
    p3: 0,
    raw11: [TRIGGER_EFFECT.OFF, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/**
 * Official Feedback (`0x21`): smooth zone-packed resistance starting at `position` (0..9)
 * with calibrated `strength` (1..8). Passing strength <= 0 cleanly returns Off (`0x05`).
 */
export function triggerFeedback(position: number, strength: number): AdaptiveTriggerSpec {
  const pos = clamp(Math.round(position), 0, 9);
  const str = clamp(Math.round(strength), 0, 8);
  if (str <= 0) return triggerOff();

  const forceVal = (str - 1) & 0x07;
  let activeZones = 0;
  let forceZones = 0;

  for (let i = pos; i < 10; i++) {
    activeZones |= 1 << i;
    forceZones = (forceZones | (forceVal << (3 * i))) >>> 0;
  }

  return {
    mode: TRIGGER_MODE.CONTINUOUS,
    p1: Math.round((pos / 9) * 255),
    p2: Math.round((str / 8) * 255),
    p3: 0,
    raw11: [
      TRIGGER_EFFECT.FEEDBACK,
      activeZones & 0xff,
      (activeZones >>> 8) & 0xff,
      forceZones & 0xff,
      (forceZones >>> 8) & 0xff,
      (forceZones >>> 16) & 0xff,
      (forceZones >>> 24) & 0xff,
      0,
      0,
      0,
      0,
    ],
  };
}

/**
 * Official Multi-Zone Slope Feedback (`0x21`): progressive resistance ramp across travel
 * zones `startPosition..endPosition` (0..9) from `startStrength` to `endStrength` (1..8).
 */
export function triggerSlopeFeedback(
  startPosition: number,
  endPosition: number,
  startStrength: number,
  endStrength: number
): AdaptiveTriggerSpec {
  const startPos = clamp(Math.round(startPosition), 0, 8);
  const endPos = clamp(Math.round(endPosition), startPos + 1, 9);
  const s0 = clamp(Math.round(startStrength), 1, 8);
  const s1 = clamp(Math.round(endStrength), 1, 8);

  const span = Math.max(1, endPos - startPos);
  let activeZones = 0;
  let forceZones = 0;

  for (let i = startPos; i <= endPos; i++) {
    const t = (i - startPos) / span;
    const strength = clamp(Math.round(s0 + (s1 - s0) * t), 1, 8);
    const forceVal = (strength - 1) & 0x07;
    activeZones |= 1 << i;
    forceZones = (forceZones | (forceVal << (3 * i))) >>> 0;
  }

  return {
    mode: TRIGGER_MODE.CONTINUOUS,
    p1: Math.round((startPos / 9) * 255),
    p2: Math.round((s1 / 8) * 255),
    p3: 0,
    raw11: [
      TRIGGER_EFFECT.FEEDBACK,
      activeZones & 0xff,
      (activeZones >>> 8) & 0xff,
      forceZones & 0xff,
      (forceZones >>> 8) & 0xff,
      (forceZones >>> 16) & 0xff,
      (forceZones >>> 24) & 0xff,
      0,
      0,
      0,
      0,
    ],
  };
}

/**
 * Official Weapon / Mechanical Detent (`0x25`): crisp physical resistance wall starting at
 * `startPosition` (2..7) and breaking cleanly at `endPosition` (start+1..8) with `strength` (1..8).
 */
export function triggerWeapon(
  startPosition: number,
  endPosition: number,
  strength: number
): AdaptiveTriggerSpec {
  const startPos = clamp(Math.round(startPosition), 2, 7);
  const endPos = clamp(Math.round(endPosition), startPos + 1, 8);
  const str = clamp(Math.round(strength), 0, 8);
  if (str <= 0) return triggerOff();

  const startAndStopZones = (1 << startPos) | (1 << endPos);
  const forceVal = (str - 1) & 0x07;

  return {
    mode: TRIGGER_MODE.SECTION,
    p1: Math.round((startPos / 9) * 255),
    p2: Math.round((endPos / 9) * 255),
    p3: Math.round((str / 8) * 255),
    raw11: [
      TRIGGER_EFFECT.WEAPON,
      startAndStopZones & 0xff,
      (startAndStopZones >>> 8) & 0xff,
      forceVal,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ],
  };
}

/**
 * Official Vibration (`0x26`): smooth motor oscillation starting at `position` (0..9)
 * with `amplitude` (1..8) and `frequencyHz` (1..255 Hz, sweet spot 10..65 Hz).
 */
export function triggerVibration(
  position: number,
  amplitude: number,
  frequencyHz: number
): AdaptiveTriggerSpec {
  const pos = clamp(Math.round(position), 0, 9);
  const amp = clamp(Math.round(amplitude), 0, 8);
  const freq = clamp(Math.round(frequencyHz), 0, 255);
  if (amp <= 0 || freq <= 0) return triggerOff();

  const strengthVal = (amp - 1) & 0x07;
  let activeZones = 0;
  let amplitudeZones = 0;

  for (let i = pos; i < 10; i++) {
    activeZones |= 1 << i;
    amplitudeZones = (amplitudeZones | (strengthVal << (3 * i))) >>> 0;
  }

  return {
    mode: TRIGGER_MODE.VIBRATION,
    p1: freq,
    p2: Math.round((amp / 8) * 255),
    p3: Math.round((pos / 9) * 255),
    raw11: [
      TRIGGER_EFFECT.VIBRATION,
      activeZones & 0xff,
      (activeZones >>> 8) & 0xff,
      amplitudeZones & 0xff,
      (amplitudeZones >>> 8) & 0xff,
      (amplitudeZones >>> 16) & 0xff,
      (amplitudeZones >>> 24) & 0xff,
      0,
      0,
      freq & 0xff,
      0,
    ],
  };
}

/**
 * Compiles any `AdaptiveTriggerSpec` (official SDK builder OR compact legacy mode)
 * into the exact 11-byte DualSense hardware trigger block.
 */
export function encodeAdaptiveTriggerBlock(
  spec: AdaptiveTriggerSpec,
  out: Uint8Array,
  offset: number
): void {
  if (spec.raw11 && spec.raw11.length === 11) {
    for (let i = 0; i < 11; i++) {
      out[offset + i] = clampByte(spec.raw11[i]);
    }
    return;
  }

  let compiled: AdaptiveTriggerSpec;
  switch (spec.mode) {
    case TRIGGER_MODE.CONTINUOUS: {
      const pos = clamp(Math.round((clampByte(spec.p1) / 255) * 9), 0, 9);
      const strength = clamp(Math.round((clampByte(spec.p2) / 255) * 8), 0, 8);
      compiled = triggerFeedback(pos, strength);
      break;
    }
    case TRIGGER_MODE.SECTION: {
      const startPos = clamp(Math.round((clampByte(spec.p1) / 255) * 7), 2, 7);
      const rawEnd = Math.round((clampByte(spec.p2) / 255) * 8);
      const endPos = clamp(Math.max(startPos + 1, rawEnd), startPos + 1, 8);
      const strength = clamp(Math.round((clampByte(spec.p3) / 255) * 8), 1, 8);
      compiled = triggerWeapon(startPos, endPos, strength);
      break;
    }
    case TRIGGER_MODE.VIBRATION: {
      const freq = clamp(Math.round(clampByte(spec.p1)), 0, 255);
      const amp = clamp(Math.round((clampByte(spec.p2) / 255) * 8), 0, 8);
      const pos = clamp(Math.round((clampByte(spec.p3) / 255) * 9), 0, 9);
      compiled = triggerVibration(pos, amp, freq);
      break;
    }
    case TRIGGER_MODE.OFF:
    default:
      compiled = triggerOff();
      break;
  }

  const bytes = compiled.raw11!;
  for (let i = 0; i < 11; i++) {
    out[offset + i] = bytes[i];
  }
}

export function dpadCodeToCompass(code: number): DpadCompass {
  return code >= 0 && code <= 7 ? DPAD_COMPASS_TABLE[code] : 'NONE';
}

export function playerLedMaskFromStep(step: number): number {
  const idx = clamp(Math.round(step), 0, PLAYER_LED_MASKS.length - 1);
  return PLAYER_LED_MASKS[idx];
}

export function playerLedMaskFromLevel(level: number): number {
  const norm = clamp(level, 0, 1);
  const idx = Math.min(
    PLAYER_LED_MASKS.length - 1,
    Math.floor(norm * (PLAYER_LED_MASKS.length - 0.001))
  );
  return PLAYER_LED_MASKS[idx];
}

export function createNeutralOutputReport(
  lightbar: RGB = { r: 28, g: 58, b: 118 }
): DualSenseOutputReport {
  return {
    rumbleRightHigh: 0,
    rumbleLeftLow: 0,
    r2: triggerOff(),
    l2: triggerOff(),
    playerLedMask: PLAYER_LED_MASKS[1],
    lightbar,
  };
}

/**
 * Pure parser for Sony PS5 DualSense WebHID Input Reports:
 * - USB full report (reportId 0x01, offset 0, >= 36 bytes)
 * - Bluetooth extended report (reportId 0x31, offset +1, >= 37 bytes)
 */
export function parseDualSenseInputReport(
  view: DataView,
  reportId = 0x01,
  deadzone = 0.08
): ParsedDualSenseReport | null {
  const isBluetoothExtended = reportId === 0x31;
  const offset = isBluetoothExtended ? 1 : 0;

  if (view.byteLength < offset + 36) return null;

  const lx = normalizeStickByte(view.getUint8(offset + 0), deadzone);
  const ly = normalizeStickByte(view.getUint8(offset + 1), deadzone);
  const rx = normalizeStickByte(view.getUint8(offset + 2), deadzone);
  const ry = normalizeStickByte(view.getUint8(offset + 3), deadzone);

  const l2 = view.getUint8(offset + 4) / 255;
  const r2 = view.getUint8(offset + 5) / 255;

  const b7 = view.getUint8(offset + 7);
  const rawDpad = b7 & 0x0f;
  const dpad = rawDpad <= 7 ? rawDpad : 8;
  const dpadCompass = dpadCodeToCompass(dpad);
  const square = (b7 & 0x10) !== 0;
  const cross = (b7 & 0x20) !== 0;
  const circle = (b7 & 0x40) !== 0;
  const triangle = (b7 & 0x80) !== 0;

  const b8 = view.getUint8(offset + 8);
  const l1 = (b8 & 0x01) !== 0;
  const r1 = (b8 & 0x02) !== 0;
  const create = (b8 & 0x10) !== 0;
  const options = (b8 & 0x20) !== 0;
  const l3 = (b8 & 0x40) !== 0;
  const r3 = (b8 & 0x80) !== 0;

  const b9 = view.getUint8(offset + 9);
  const ps = (b9 & 0x01) !== 0;
  const touchpadClick = (b9 & 0x02) !== 0;
  const mute = (b9 & 0x04) !== 0;

  const rawGyroX = view.getInt16(offset + 15, true);
  const rawGyroY = view.getInt16(offset + 17, true);
  const rawGyroZ = view.getInt16(offset + 19, true);

  const rawAccelX = view.getInt16(offset + 21, true);
  const rawAccelY = view.getInt16(offset + 23, true);
  const rawAccelZ = view.getInt16(offset + 25, true);

  const gyroX = rawGyroX / 32768;
  const gyroY = rawGyroY / 32768;
  const gyroZ = rawGyroZ / 32768;

  const accelX = rawAccelX / 8192;
  const accelY = rawAccelY / 8192;
  const accelZ = rawAccelZ / 8192;

  // Touchpad Finger 1 (offset + 32..35) with automatic Finger 2 fallback (offset + 36..39)
  const f1Contact = view.getUint8(offset + 32);
  const f1Active = (f1Contact & 0x80) === 0;

  let touchActive = f1Active;
  let touchBase = offset + 32;

  if (!f1Active && view.byteLength >= offset + 40) {
    const f2Contact = view.getUint8(offset + 36);
    if ((f2Contact & 0x80) === 0) {
      touchActive = true;
      touchBase = offset + 36;
    }
  }

  const t1 = view.getUint8(touchBase + 1);
  const t2 = view.getUint8(touchBase + 2);
  const t3 = view.getUint8(touchBase + 3);
  const touchRawX = clamp(t1 | ((t2 & 0x0f) << 8), 0, 1919);
  const touchRawY = clamp(((t2 & 0xf0) >> 4) | (t3 << 4), 0, 1079);
  const touchX = clamp(touchRawX / 1919, 0, 1);
  const touchY = clamp(touchRawY / 1079, 0, 1);

  return {
    lx,
    ly,
    rx,
    ry,
    l2,
    r2,
    dpad,
    dpadCompass,
    square,
    cross,
    circle,
    triangle,
    l1,
    r1,
    create,
    options,
    l3,
    r3,
    ps,
    touchpadClick,
    mute,
    rawGyroX,
    rawGyroY,
    rawGyroZ,
    rawAccelX,
    rawAccelY,
    rawAccelZ,
    gyroX,
    gyroY,
    gyroZ,
    accelX,
    accelY,
    accelZ,
    touchActive,
    touchRawX,
    touchRawY,
    touchX,
    touchY,
  };
}

/**
 * Builds the 47-byte Sony PS5 DualSense common / USB HID Output Report payload (reportId 0x02).
 * Follows Linux `drivers/hid/hid-playstation.c` `struct dualsense_output_report_common`.
 */
export function buildDualSenseUsbOutputReport(
  cmd: DualSenseOutputReport,
  target?: Uint8Array<ArrayBuffer>,
  options: BuildOutputReportOptions = {}
): Uint8Array<ArrayBuffer> {
  const payload =
    target && target.length === 47 ? target : new Uint8Array(new ArrayBuffer(47));
  payload.fill(0);

  const updateR2 = options.updateR2 ?? true;
  const updateL2 = options.updateL2 ?? true;

  // valid_flag0 (byte 0): rumble motors + selective adaptive trigger update flags
  payload[0] =
    DS_OUTPUT_VALID_FLAG0.COMPATIBLE_VIBRATION |
    DS_OUTPUT_VALID_FLAG0.HAPTICS_SELECT |
    (updateR2 ? DS_OUTPUT_VALID_FLAG0.RIGHT_TRIGGER_MOTOR : 0) |
    (updateL2 ? DS_OUTPUT_VALID_FLAG0.LEFT_TRIGGER_MOTOR : 0);

  // valid_flag1 (byte 1): lightbar RGB + player indicator LEDs
  payload[1] = DS_OUTPUT_VALID_FLAG1.LIGHTBAR | DS_OUTPUT_VALID_FLAG1.PLAYER_LEDS;

  // Motors: byte 2 = High-frequency right, byte 3 = Low-frequency left
  payload[2] = clampByte(cmd.rumbleRightHigh);
  payload[3] = clampByte(cmd.rumbleLeftLow);

  // R2 Adaptive Trigger: 11-byte official PS5 SDK block (bytes 10..20)
  if (updateR2) {
    encodeAdaptiveTriggerBlock(cmd.r2, payload, 10);
  }

  // L2 Adaptive Trigger: 11-byte official PS5 SDK block (bytes 21..31)
  if (updateL2) {
    encodeAdaptiveTriggerBlock(cmd.l2, payload, 21);
  }

  // Cold-start Lightbar setup unlock (releases Sony firmware startup blue fade)
  if (options.initLightbarSetup) {
    payload[38] = DS_OUTPUT_VALID_FLAG2.LIGHTBAR_SETUP;
    payload[41] = DS_OUTPUT_LIGHTBAR_SETUP_LIGHT_OUT;
  }

  // Player LEDs 5-bit mask (byte 43)
  payload[43] = cmd.playerLedMask & 0x1f;

  // Lightbar RGB (bytes 44..46)
  payload[44] = clampByte(cmd.lightbar.r);
  payload[45] = clampByte(cmd.lightbar.g);
  payload[46] = clampByte(cmd.lightbar.b);

  return payload;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeDualSenseBtCrc32(
  prefix: readonly number[],
  data: Uint8Array,
  length: number
): number {
  let crc = 0xffffffff;
  for (let i = 0; i < prefix.length; i++) {
    crc = CRC32_TABLE[(crc ^ prefix[i]) & 0xff] ^ (crc >>> 8);
  }
  for (let i = 0; i < length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds the 77-byte Sony PS5 DualSense Bluetooth HID Output Report payload (reportId 0x31),
 * matching Linux `struct dualsense_output_report_bt`:
 * - byte 0: `seq_tag` (`(seq & 0x0f) << 4`)
 * - byte 1: `DS_OUTPUT_BT_TAG` (`0x10`)
 * - bytes 2..48: 47-byte `common` payload
 * - bytes 49..72: 24 reserved zero bytes
 * - bytes 73..76: IEEE CRC32 over `[0xA2, 0x31, ...payload[0..72]]` (LE)
 */
export function buildDualSenseBluetoothOutputReport(
  cmd: DualSenseOutputReport,
  target?: Uint8Array<ArrayBuffer>,
  options: BuildOutputReportOptions = {}
): Uint8Array<ArrayBuffer> {
  const common = buildDualSenseUsbOutputReport(cmd, undefined, options);
  const payload =
    target && target.length === 77 ? target : new Uint8Array(new ArrayBuffer(77));
  payload.fill(0);

  const seq = (options.btSequence ?? 0) & 0x0f;
  payload[0] = (seq << 4) & 0xf0;
  payload[1] = DS_OUTPUT_BT_TAG;
  payload.set(common, 2);

  const crc = computeDualSenseBtCrc32([0xa2, 0x31], payload, 73);
  payload[73] = crc & 0xff;
  payload[74] = (crc >>> 8) & 0xff;
  payload[75] = (crc >>> 16) & 0xff;
  payload[76] = (crc >>> 24) & 0xff;

  return payload;
}
