/**
 * Shared numeric & signal-processing primitives used across all DualSense experiences.
 */

export function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  const n = safeFinite(value, min);
  return Math.max(min, Math.min(max, n));
}

export function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Frame-rate independent exponential smoothing factor: `1 - exp(-dt * rate)`.
 */
export function expSmoothingAlpha(dt: number, rate: number): number {
  const safeDt = clamp(dt, 0.0005, 0.1);
  return 1 - Math.exp(-safeDt * Math.max(0, rate));
}

/**
 * Applies a symmetric radial/axis deadzone to a normalized [-1, 1] stick axis
 * and rescales the remaining range smoothly back to [-1, 1].
 */
export function applyAxisDeadzone(value: number, deadzone = 0.08): number {
  const clamped = clamp(value, -1, 1);
  if (Math.abs(clamped) < deadzone) return 0;
  const sign = clamped < 0 ? -1 : 1;
  return sign * ((Math.abs(clamped) - deadzone) / (1 - deadzone));
}

/**
 * Normalizes a raw 8-bit unsigned HID stick byte (0..255, centered at 128) into [-1, 1].
 */
export function normalizeStickByte(rawByte: number, deadzone = 0.08): number {
  const centered = (rawByte - 128) / 127.5;
  return applyAxisDeadzone(centered, deadzone);
}
