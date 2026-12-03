import {
  KeyboardTracker,
  dualsenseService,
  type DualSenseOutputReport,
} from '@shared/dualsense';
import type { ControlInput, SteeringMode } from '../types/motorsport';

export interface MenuActionEvent {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  confirm: boolean; // Cross / Enter
  back: boolean; // Circle
  options: boolean; // Options / Tab / Esc / P
  triangle: boolean; // Toggle Auto/Manual / T
  square: boolean; // Reset car / R
  l1: boolean; // Shift down / Q
  r1: boolean; // Shift up / E
  l3: boolean; // Toggle Gyro steer / G
  touchpadClick: boolean; // Toggle Telemetry overlay / H
  cycleChassis: boolean; // Create / C
  mute: boolean; // Mute / M
}

/**
 * Thin SLIPANGLE input adapter over the shared `dualsenseService` and `KeyboardTracker`.
 */
export class SlipangleInputAdapter {
  private keyboard: KeyboardTracker;
  private prevButtons = {
    up: false,
    down: false,
    left: false,
    right: false,
    cross: false,
    circle: false,
    triangle: false,
    square: false,
    l1: false,
    r1: false,
    l3: false,
    options: false,
    create: false,
    touchpadClick: false,
    mute: false,
  };
  private smoothedSteer = 0;
  private smoothedGyroSteer = 0;
  private smoothAccelX = 0;
  private smoothAccelZ = 0;
  private lastTouchX: number | null = null;

  constructor() {
    this.keyboard = new KeyboardTracker({
      preventDefaultCodes: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'],
    });
    dualsenseService.ensureInitialized();
    const hid = dualsenseService.getHidInput();
    const gp = !hid ? dualsenseService.getGamepadInput() : null;
    this.prevButtons.cross = Boolean(hid?.cross || gp?.cross);
    this.prevButtons.circle = Boolean(hid?.circle || gp?.circle);
    this.prevButtons.options = Boolean(hid?.options || gp?.options);
    this.keyboard.attach();
  }

  public clearHeldKeys(): void {
    this.keyboard.clear();
  }

  public sampleFrame(
    dt: number,
    steeringMode: SteeringMode
  ): {
    control: ControlInput;
    actions: MenuActionEvent;
    touchpadDeltaX: number;
  } {
    const hid = dualsenseService.getHidInput();
    const gp = !hid ? dualsenseService.getGamepadInput(0.08) : null;
    const hasHid = Boolean(hid);
    const hasGp = Boolean(gp);
    const kb = this.keyboard;

    // Unified button states for edge detection
    const curUp =
      (hasHid &&
        (hid!.dpadCompass === 'N' || hid!.dpadCompass === 'NE' || hid!.dpadCompass === 'NW')) ||
      Boolean(gp?.dpadUp);
    const curDown =
      (hasHid &&
        (hid!.dpadCompass === 'S' || hid!.dpadCompass === 'SE' || hid!.dpadCompass === 'SW')) ||
      Boolean(gp?.dpadDown);
    const curLeft =
      (hasHid &&
        (hid!.dpadCompass === 'W' || hid!.dpadCompass === 'NW' || hid!.dpadCompass === 'SW')) ||
      Boolean(gp?.dpadLeft);
    const curRight =
      (hasHid &&
        (hid!.dpadCompass === 'E' || hid!.dpadCompass === 'NE' || hid!.dpadCompass === 'SE')) ||
      Boolean(gp?.dpadRight);

    const curCross = (hasHid && hid!.cross) || Boolean(gp?.cross);
    const curCircle = (hasHid && hid!.circle) || Boolean(gp?.circle);
    const curTriangle = (hasHid && hid!.triangle) || Boolean(gp?.triangle);
    const curSquare = (hasHid && hid!.square) || Boolean(gp?.square);
    const curL1 = (hasHid && hid!.l1) || Boolean(gp?.l1);
    const curR1 = (hasHid && hid!.r1) || Boolean(gp?.r1);
    const curL3 = (hasHid && hid!.l3) || Boolean(gp?.l3);
    const curOptions = (hasHid && hid!.options) || Boolean(gp?.options);
    const curCreate = (hasHid && hid!.create) || Boolean(gp?.create);
    const curTouchClick = (hasHid && hid!.touchpadClick) || Boolean(gp?.touchpadClick);
    const curMute = hasHid && hid!.mute;

    const edge = (cur: boolean, prev: boolean) => cur && !prev;
    const kp = (code: string) => kb.wasJustPressed(code);

    const actions: MenuActionEvent = {
      up: edge(curUp, this.prevButtons.up) || kp('ArrowUp'),
      down: edge(curDown, this.prevButtons.down) || kp('ArrowDown'),
      left: edge(curLeft, this.prevButtons.left) || kp('ArrowLeft'),
      right: edge(curRight, this.prevButtons.right) || kp('ArrowRight'),
      confirm: edge(curCross, this.prevButtons.cross) || kp('Enter'),
      back: edge(curCircle, this.prevButtons.circle),
      options:
        edge(curOptions, this.prevButtons.options) || kp('Tab') || kp('Escape') || kp('KeyP'),
      triangle: edge(curTriangle, this.prevButtons.triangle) || kp('KeyT'),
      square: edge(curSquare, this.prevButtons.square) || kp('KeyR'),
      l1: edge(curL1, this.prevButtons.l1) || kp('KeyQ'),
      r1: edge(curR1, this.prevButtons.r1) || kp('KeyE'),
      l3: edge(curL3, this.prevButtons.l3) || kp('KeyG'),
      touchpadClick: edge(curTouchClick, this.prevButtons.touchpadClick) || kp('KeyH'),
      cycleChassis: edge(curCreate, this.prevButtons.create) || kp('KeyC'),
      mute: edge(curMute, this.prevButtons.mute) || kp('KeyM'),
    };

    this.prevButtons = {
      up: curUp,
      down: curDown,
      left: curLeft,
      right: curRight,
      cross: curCross,
      circle: curCircle,
      triangle: curTriangle,
      square: curSquare,
      l1: curL1,
      r1: curR1,
      l3: curL3,
      options: curOptions,
      create: curCreate,
      touchpadClick: curTouchClick,
      mute: curMute,
    };
    kb.consumeJustPressed();

    // Keyboard analog driving inputs
    const keyThrottle = kb.isHeld('KeyW') || kb.isHeld('ArrowUp') ? 1 : 0;
    const keyBrake = kb.isHeld('KeyS') || kb.isHeld('ArrowDown') ? 1 : 0;
    const keySteerTarget =
      (kb.isHeld('KeyD') || kb.isHeld('ArrowRight') ? 1 : 0) -
      (kb.isHeld('KeyA') || kb.isHeld('ArrowLeft') ? 1 : 0);
    const keyHandbrake = kb.isHeld('Space');

    const steerRate = keySteerTarget !== 0 ? 11.5 : 14.5;
    this.smoothedSteer += (keySteerTarget - this.smoothedSteer) * Math.min(1, dt * steerRate);
    if (Math.abs(this.smoothedSteer) < 0.01 && keySteerTarget === 0) {
      this.smoothedSteer = 0;
    }

    // Gyroscope tilt calculation from DualSense accelerometer roll/pitch
    let gyroTiltX = 0;
    let gyroTiltY = 0;
    if (hid) {
      this.smoothAccelX += (hid.rawAccelX - this.smoothAccelX) * 0.2;
      this.smoothAccelZ += (hid.rawAccelZ - this.smoothAccelZ) * 0.2;
      const rollNorm = Math.max(-1, Math.min(1, -this.smoothAccelX / 5200));
      const pitchNorm = Math.max(-1, Math.min(1, this.smoothAccelZ / 6200));
      this.smoothedGyroSteer += (rollNorm - this.smoothedGyroSteer) * Math.min(1, dt * 10);
      gyroTiltX = this.smoothedGyroSteer;
      gyroTiltY = pitchNorm;
    }

    let steer = this.smoothedSteer;
    let throttle = keyThrottle;
    let brake = keyBrake;
    let handbrake = keyHandbrake;
    let source: ControlInput['source'] = 'keyboard';

    if (hid) {
      source = 'dualsense';
      const padSteer = steeringMode === 'GYRO' ? gyroTiltX : hid.lx;
      if (Math.abs(padSteer) > 0.01) steer = padSteer;
      throttle = Math.max(throttle, hid.r2);
      brake = Math.max(brake, hid.l2);
      handbrake = handbrake || hid.circle;
    } else if (gp) {
      source = 'gamepad';
      if (Math.abs(gp.lx) > 0.01) steer = gp.lx;
      throttle = Math.max(throttle, gp.r2);
      brake = Math.max(brake, gp.l2);
      handbrake = handbrake || gp.circle;
    }

    // Touchpad horizontal slide delta for live Brake Bias adjustment
    let touchpadDeltaX = 0;
    if (hid && hid.touchActive) {
      const normX = hid.touchX;
      if (this.lastTouchX !== null) {
        touchpadDeltaX = normX - this.lastTouchX;
      }
      this.lastTouchX = normX;
    } else {
      this.lastTouchX = null;
    }

    return {
      control: {
        steer: Math.max(-1, Math.min(1, steer)),
        throttle: Math.max(0, Math.min(1, throttle)),
        brake: Math.max(0, Math.min(1, brake)),
        handbrake,
        shiftUp: actions.r1,
        shiftDown: actions.l1,
        gyroTiltX,
        gyroTiltY,
        touchpadActive: Boolean(hid && hid.touchActive),
        touchpadX: hid ? hid.touchX : 0.5,
        touchpadY: hid ? hid.touchY : 0.5,
        source,
      },
      actions,
      touchpadDeltaX,
    };
  }

  public sendHaptics(report: DualSenseOutputReport): void {
    dualsenseService.sendOutput(report, { allowGamepadRumble: true });
  }

  public dispose(): void {
    this.keyboard.detach();
  }
}
