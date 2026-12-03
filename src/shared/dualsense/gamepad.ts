import { applyAxisDeadzone, clamp } from '../math';

export interface GamepadSnapshot {
  id: string;
  lx: number; // -1..1 (+X right)
  ly: number; // -1..1 (+Y down)
  rx: number;
  ry: number;
  l2: number; // 0..1
  r2: number; // 0..1
  cross: boolean;
  circle: boolean;
  square: boolean;
  triangle: boolean;
  l1: boolean;
  r1: boolean;
  create: boolean;
  options: boolean;
  l3: boolean;
  r3: boolean;
  dpadUp: boolean;
  dpadDown: boolean;
  dpadLeft: boolean;
  dpadRight: boolean;
  dpad: number; // 0=N..7=NW, 8=neutral
  ps: boolean;
  touchpadClick: boolean;
  hasActiveInput: boolean;
}

function encodeDpadFromBooleans(
  up: boolean,
  right: boolean,
  down: boolean,
  left: boolean
): number {
  if (up && right) return 1;
  if (right && down) return 3;
  if (down && left) return 5;
  if (left && up) return 7;
  if (up) return 0;
  if (right) return 2;
  if (down) return 4;
  if (left) return 6;
  return 8;
}

export function findConnectedGamepad(): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  const pads = navigator.getGamepads();
  if (!pads) return null;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.connected) return p;
  }
  return null;
}

/**
 * Reads the first connected standard HTML5 Gamepad into a normalized snapshot.
 */
export function pollStandardGamepad(deadzone = 0.08): GamepadSnapshot | null {
  const pad = findConnectedGamepad();
  if (!pad) return null;

  const lx = applyAxisDeadzone(pad.axes[0] ?? 0, deadzone);
  const ly = applyAxisDeadzone(pad.axes[1] ?? 0, deadzone);
  const rx = applyAxisDeadzone(pad.axes[2] ?? 0, deadzone);
  const ry = applyAxisDeadzone(pad.axes[3] ?? 0, deadzone);

  const b = pad.buttons;
  const btn = (idx: number) => Boolean(b[idx]?.pressed);
  const val = (idx: number) => clamp(b[idx]?.value ?? 0, 0, 1);

  const l2 = val(6);
  const r2 = val(7);
  const cross = btn(0);
  const circle = btn(1);
  const square = btn(2);
  const triangle = btn(3);
  const l1 = btn(4);
  const r1 = btn(5);
  const create = btn(8);
  const options = btn(9);
  const l3 = btn(10);
  const r3 = btn(11);
  const dpadUp = btn(12);
  const dpadDown = btn(13);
  const dpadLeft = btn(14);
  const dpadRight = btn(15);
  const ps = btn(16);
  const touchpadClick = btn(17);

  const dpad = encodeDpadFromBooleans(dpadUp, dpadRight, dpadDown, dpadLeft);

  const hasActiveInput =
    Math.abs(lx) > 0 ||
    Math.abs(ly) > 0 ||
    Math.abs(rx) > 0 ||
    Math.abs(ry) > 0 ||
    l2 > 0.05 ||
    r2 > 0.05 ||
    b.some((button) => button?.pressed);

  return {
    id: pad.id,
    lx,
    ly,
    rx,
    ry,
    l2,
    r2,
    cross,
    circle,
    square,
    triangle,
    l1,
    r1,
    create,
    options,
    l3,
    r3,
    dpadUp,
    dpadDown,
    dpadLeft,
    dpadRight,
    dpad,
    ps,
    touchpadClick,
    hasActiveInput,
  };
}

/**
 * Best-effort dual-rumble fallback via the standard HTML5 Gamepad vibrationActuator.
 */
export function playGamepadDualRumble(
  lowLeftByte: number,
  highRightByte: number,
  durationMs = 50
): void {
  try {
    const pad = findConnectedGamepad();
    const actuator = (
      pad as unknown as {
        vibrationActuator?: {
          playEffect?: (type: string, opts: Record<string, number>) => Promise<unknown>;
        };
      }
    )?.vibrationActuator;

    if (!actuator || typeof actuator.playEffect !== 'function') return;

    const strongMagnitude = clamp(lowLeftByte / 255, 0, 1);
    const weakMagnitude = clamp(highRightByte / 255, 0, 1);
    if (strongMagnitude <= 0.02 && weakMagnitude <= 0.02) return;

    void actuator
      .playEffect('dual-rumble', {
        duration: durationMs,
        strongMagnitude,
        weakMagnitude,
      })
      .catch(() => {});
  } catch {
    // Ignore unsupported vibration actuators cleanly
  }
}
