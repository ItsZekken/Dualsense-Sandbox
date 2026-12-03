import {
  KeyboardTracker,
  dualsenseService,
  type DualSenseOutputReport,
} from '@shared/dualsense';
import { clamp, expSmoothingAlpha } from '@shared/math';
import type { ControllerState, InputSource, WorldId } from './types';

/**
 * Thin LIMEN input adapter built over the shared `dualsenseService` and `KeyboardTracker`.
 * Maps sticks to Cartesian Y-up (+1 = up), fuses DualSense IMU gravity + angular velocity
 * into smooth tilt vectors, and detects flick/shake harmonic blooms.
 */
export class LimenInputAdapter {
  private keyboard: KeyboardTracker;

  // Filtered IMU state
  private smoothGyroX = 0;
  private smoothGyroY = 0;
  private smoothGyroZ = 0;
  private smoothTiltX = 0;
  private smoothTiltY = 0;
  private prevAccelMag = 1.0;
  private lastBloomMs = 0;

  // Keyboard + Mouse fallback state
  private keyLx = 0;
  private keyLy = 0;
  private keyR2 = 0;
  private keyL2 = 0;
  private mouseDown = false;
  private mouseX = 0.5;
  private mouseY = 0.5;
  private mouseRx = 0;
  private mouseRy = 0;

  private pendingBloom = false;
  private pendingL1 = false;
  private pendingR1 = false;
  private pendingL3 = false;
  private pendingOptions = false;
  private pendingTouchClick = false;
  private pendingMute = false;
  private pendingWorldSwitch: WorldId | null = null;

  private prevL1 = false;
  private prevR1 = false;
  private prevL3 = false;
  private prevOptions = false;
  private prevTouchClick = false;
  private prevMute = false;
  private prevDpad = -1;

  constructor() {
    this.keyboard = new KeyboardTracker({
      onKeyDown: (ev, isFirstPress) => {
        if (!isFirstPress) return;
        const code = ev.code;
        if (code === 'Digit1') this.pendingWorldSwitch = 0;
        else if (code === 'Digit2') this.pendingWorldSwitch = 1;
        else if (code === 'Digit3') this.pendingWorldSwitch = 2;
        else if (code === 'Digit4') this.pendingWorldSwitch = 3;
        else if (code === 'KeyH') this.pendingOptions = true;
        else if (code === 'KeyF') this.pendingL3 = true;
        else if (code === 'KeyT') this.pendingTouchClick = true;
        else if (code === 'KeyG') this.pendingBloom = true;
        else if (code === 'KeyM') this.pendingMute = true;
        else if (code === 'BracketLeft') this.pendingL1 = true;
        else if (code === 'BracketRight') this.pendingR1 = true;
      },
      onBlur: () => {
        this.mouseDown = false;
      },
    });
  }

  public attachListeners(): void {
    dualsenseService.ensureInitialized();
    this.keyboard.attach();
  }

  public detachListeners(): void {
    this.keyboard.detach();
  }

  public handlePointerDown(normX: number, normY: number): void {
    this.mouseDown = true;
    this.mouseX = clamp(normX, 0, 1);
    this.mouseY = clamp(normY, 0, 1);
    this.mouseRx = clamp((this.mouseX - 0.5) * 2, -1, 1);
    this.mouseRy = clamp((0.5 - this.mouseY) * 2, -1, 1);
  }

  public handlePointerMove(normX: number, normY: number): void {
    this.mouseX = clamp(normX, 0, 1);
    this.mouseY = clamp(normY, 0, 1);
    if (this.mouseDown) {
      this.mouseRx = clamp((this.mouseX - 0.5) * 2, -1, 1);
      this.mouseRy = clamp((0.5 - this.mouseY) * 2, -1, 1);
    }
  }

  public handlePointerUp(): void {
    this.mouseDown = false;
  }

  public triggerWorldSwitch(worldId: WorldId): void {
    this.pendingWorldSwitch = worldId;
  }

  public poll(dt: number): ControllerState {
    const now = performance.now();
    const safeDt = clamp(dt, 0.001, 0.1);
    const kb = this.keyboard;

    // Smooth keyboard analog ramps
    const targetKeyLx =
      (kb.isHeld('KeyD') || kb.isHeld('ArrowRight') ? 1 : 0) -
      (kb.isHeld('KeyA') || kb.isHeld('ArrowLeft') ? 1 : 0);
    const targetKeyLy =
      (kb.isHeld('KeyW') || kb.isHeld('ArrowUp') ? 1 : 0) -
      (kb.isHeld('KeyS') || kb.isHeld('ArrowDown') ? 1 : 0);
    const keySmoothing = expSmoothingAlpha(safeDt, 9);
    this.keyLx += (targetKeyLx - this.keyLx) * keySmoothing;
    this.keyLy += (targetKeyLy - this.keyLy) * keySmoothing;

    const targetR2 = kb.isHeld('Space') ? 0.92 : 0;
    const targetL2 = kb.isHeld('ShiftLeft') || kb.isHeld('ShiftRight') ? 0.85 : 0;
    this.keyR2 += (targetR2 - this.keyR2) * expSmoothingAlpha(safeDt, targetR2 > this.keyR2 ? 4.2 : 8.5);
    this.keyL2 += (targetL2 - this.keyL2) * expSmoothingAlpha(safeDt, 5.2);

    if (!this.mouseDown) {
      const relax = expSmoothingAlpha(safeDt, 1.6);
      this.mouseRx += (0 - this.mouseRx) * relax;
      this.mouseRy += (0 - this.mouseRy) * relax;
    }

    let source: InputSource = 'hybrid';
    let deviceName = 'KEYBOARD + MOUSE';

    let lx = this.keyLx;
    let ly = this.keyLy;
    let rx = this.mouseRx;
    let ry = this.mouseRy;
    let l2 = this.keyL2;
    let r2 = this.keyR2;
    let dpad = -1;

    let cross = kb.isHeld('KeyZ');
    let circle = kb.isHeld('KeyX');
    let square = kb.isHeld('KeyC');
    let triangle = kb.isHeld('KeyV');

    let l1 = false;
    let r1 = false;
    let l3 = false;
    let r3 = false;
    let create = false;
    let options = false;
    let touchpadClick = false;
    let mute = false;

    let touchActive = this.mouseDown;
    let touchX = this.mouseX;
    let touchY = this.mouseY;

    let rawGyroX = 0;
    let rawGyroY = 0;
    let rawGyroZ = 0;
    let accelX = 0;
    let accelY = -1;
    let accelZ = 0;
    let shakeEnergy = 0;

    // Layer 1: Shared WebHID DualSense (USB 0x01 or Bluetooth 0x31)
    const hid = dualsenseService.getHidInput(1500);
    const hidActive = hid !== null;
    if (hid) {
      const transport = dualsenseService.getTransport();
      source = transport === 'bluetooth' ? 'bt-hid' : 'usb-hid';
      deviceName = dualsenseService.getDeviceName() || 'DUALSENSE';

      // LIMEN uses Cartesian Y-up (+1 = Up)
      const hLy = -hid.ly;
      const hRy = -hid.ry;
      lx = Math.abs(hid.lx) > 0.01 ? hid.lx : lx;
      ly = Math.abs(hLy) > 0.01 ? hLy : ly;
      rx = Math.abs(hid.rx) > 0.01 ? hid.rx : rx;
      ry = Math.abs(hRy) > 0.01 ? hRy : ry;
      l2 = Math.max(hid.l2, l2);
      r2 = Math.max(hid.r2, r2);
      dpad = hid.dpad <= 7 ? hid.dpad : -1;

      cross = hid.cross || cross;
      circle = hid.circle || circle;
      square = hid.square || square;
      triangle = hid.triangle || triangle;
      l1 = hid.l1;
      r1 = hid.r1;
      l3 = hid.l3;
      r3 = hid.r3;
      create = hid.create;
      options = hid.options;
      touchpadClick = hid.touchpadClick;
      mute = hid.mute;

      rawGyroX = clamp(hid.rawGyroX / 16384, -2, 2);
      rawGyroY = clamp(hid.rawGyroY / 16384, -2, 2);
      rawGyroZ = clamp(hid.rawGyroZ / 16384, -2, 2);
      accelX = clamp(hid.accelX, -4, 4);
      accelY = clamp(hid.accelY, -4, 4);
      accelZ = clamp(hid.accelZ, -4, 4);

      if (hid.touchActive) {
        touchActive = true;
        touchX = hid.touchX;
        touchY = hid.touchY;
      }

      const accelMag = Math.hypot(accelX, accelY, accelZ);
      const gyroMag = Math.hypot(rawGyroX, rawGyroY, rawGyroZ);
      shakeEnergy =
        Math.abs(accelMag - this.prevAccelMag) +
        Math.max(0, accelMag - 1.55) +
        Math.max(0, gyroMag - 0.85) * 0.9;
      this.prevAccelMag = this.prevAccelMag * 0.8 + accelMag * 0.2;
    } else {
      // Layer 2: Shared HTML5 Gamepad fallback
      const pad = dualsenseService.getGamepadInput(0.09);
      if (pad) {
        source = 'gamepad';
        deviceName = pad.id.slice(0, 26).toUpperCase();

        const gly = -pad.ly;
        const gry = -pad.ry;
        lx = Math.abs(pad.lx) > 0.01 ? pad.lx : lx;
        ly = Math.abs(gly) > 0.01 ? gly : ly;
        rx = Math.abs(pad.rx) > 0.01 ? pad.rx : rx;
        ry = Math.abs(gry) > 0.01 ? gry : ry;

        l2 = Math.max(pad.l2, l2);
        r2 = Math.max(pad.r2, r2);
        cross = pad.cross || cross;
        circle = pad.circle || circle;
        square = pad.square || square;
        triangle = pad.triangle || triangle;
        l1 = pad.l1;
        r1 = pad.r1;
        create = pad.create;
        options = pad.options;
        l3 = pad.l3;
        r3 = pad.r3;
        touchpadClick = pad.touchpadClick;
        dpad = pad.dpad <= 7 ? pad.dpad : -1;
      }
    }

    const imuAlpha = expSmoothingAlpha(safeDt, 14);
    this.smoothGyroX += (rawGyroX - this.smoothGyroX) * imuAlpha;
    this.smoothGyroY += (rawGyroY - this.smoothGyroY) * imuAlpha;
    this.smoothGyroZ += (rawGyroZ - this.smoothGyroZ) * imuAlpha;

    const targetTiltX = hidActive
      ? clamp(-accelX * 1.15 - this.smoothGyroY * 0.45 + this.smoothGyroZ * 0.35, -1, 1)
      : rx * 0.45;
    const targetTiltY = hidActive
      ? clamp(accelZ * 1.15 - this.smoothGyroX * 0.45, -1, 1)
      : ry * 0.45;
    const tiltAlpha = expSmoothingAlpha(safeDt, 9.5);
    this.smoothTiltX += (targetTiltX - this.smoothTiltX) * tiltAlpha;
    this.smoothTiltY += (targetTiltY - this.smoothTiltY) * tiltAlpha;

    const l1Pressed = (l1 && !this.prevL1) || this.pendingL1;
    const r1Pressed = (r1 && !this.prevR1) || this.pendingR1;
    const l3Pressed = (l3 && !this.prevL3) || this.pendingL3;
    const optionsPressed = (options && !this.prevOptions) || this.pendingOptions;
    const touchpadClicked = (touchpadClick && !this.prevTouchClick) || this.pendingTouchClick;
    const mutePressed = (mute && !this.prevMute) || this.pendingMute;

    let worldSwitchTarget: WorldId | null = this.pendingWorldSwitch;
    if (dpad !== -1 && dpad !== this.prevDpad) {
      if (dpad === 0) worldSwitchTarget = 0;
      else if (dpad === 2) worldSwitchTarget = 1;
      else if (dpad === 4) worldSwitchTarget = 2;
      else if (dpad === 6) worldSwitchTarget = 3;
    }

    let bloomTriggered = this.pendingBloom;
    if (!bloomTriggered && shakeEnergy > 1.25 && now - this.lastBloomMs > 650) {
      bloomTriggered = true;
      this.lastBloomMs = now;
    } else if (bloomTriggered) {
      this.lastBloomMs = now;
    }

    this.prevL1 = l1;
    this.prevR1 = r1;
    this.prevL3 = l3;
    this.prevOptions = options;
    this.prevTouchClick = touchpadClick;
    this.prevMute = mute;
    this.prevDpad = dpad;

    this.pendingBloom = false;
    this.pendingL1 = false;
    this.pendingR1 = false;
    this.pendingL3 = false;
    this.pendingOptions = false;
    this.pendingTouchClick = false;
    this.pendingMute = false;
    this.pendingWorldSwitch = null;
    kb.consumeJustPressed();

    return {
      source,
      deviceName,
      lx: clamp(lx, -1, 1),
      ly: clamp(ly, -1, 1),
      rx: clamp(rx, -1, 1),
      ry: clamp(ry, -1, 1),
      l2: clamp(l2, 0, 1),
      r2: clamp(r2, 0, 1),
      dpad,
      cross,
      circle,
      square,
      triangle,
      l1,
      r1,
      l3,
      r3,
      create,
      options,
      touchpadClick,
      mute,
      gyroX: this.smoothGyroX,
      gyroY: this.smoothGyroY,
      gyroZ: this.smoothGyroZ,
      accelX,
      accelY,
      accelZ,
      tiltX: this.smoothTiltX,
      tiltY: this.smoothTiltY,
      shakeEnergy,
      touchActive,
      touchX,
      touchY,
      bloomTriggered,
      l1Pressed,
      r1Pressed,
      l3Pressed,
      optionsPressed,
      touchpadClicked,
      mutePressed,
      worldSwitchTarget,
    };
  }

  public sendTactileOutput(report: DualSenseOutputReport): void {
    dualsenseService.sendOutput(report, { allowGamepadRumble: true });
  }
}
