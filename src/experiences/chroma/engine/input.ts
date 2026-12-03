import {
  KeyboardTracker,
  dualsenseService,
  type DualSenseOutputReport,
} from '@shared/dualsense';
import { clamp } from '@shared/math';
import type { ChromaInputSource, GripMode, NozzleId } from '../types';
import {
  calibrateGyroBias,
  createGyroAimState,
  stepGyroAim,
  type GyroAimState,
  type ImuSample,
} from './gyro';

export interface ChromaFrameInput {
  source: ChromaInputSource;
  aimX: number; // 0..1
  aimY: number; // 0..1
  nozzleAngleRad: number;
  valveOpen: number; // 0..1 (R2 / Left Click)
  distance: number; // 0..1 (L2 / Right Click)
  imu: ImuSample;
  manualShakeIntensity: number; // 0..1 (Space or fast mouse shake)
  peelActive: boolean;
  peelX: number; // 0..1 horizontal finger/mouse peel position
  peelDeltaX: number; // horizontal velocity this frame
  colorSlideDelta: number; // touchpad horizontal swipe when not peeling
  // Edge-triggered actions
  recenter: boolean;
  nozzleDelta: -1 | 0 | 1;
  directNozzle: NozzleId | null;
  pigmentDelta: -1 | 0 | 1;
  undo: boolean;
  toggleGrip: boolean;
  toggleRuler: boolean;
  toggleMode: boolean;
  cycleSurfaceOrContract: boolean;
  confirm: boolean;
  toggleMute: boolean;
  toggleShowcaseUi: boolean;
  verticalHoldSec: number;
}

/**
 * Thin CHROMA // 94 input adapter layered over shared `dualsenseService` and `KeyboardTracker`.
 */
export class ChromaInputAdapter {
  private keyboard: KeyboardTracker;
  public readonly gyroState: GyroAimState = createGyroAimState();

  private canvasEl: HTMLElement | null = null;
  private pointerNormX = 0.5;
  private pointerNormY = 0.5;
  private prevPointerX = 0.5;
  private mouseShakeEnergy = 0;
  private mouseLeftDown = false;
  private mouseRightDown = false;
  private mouseActive = false;
  private mouseWheelAngle = -Math.PI * 0.25;
  private kbDistance = 0.28;
  private kbValve = 0;

  private prevTouchActive = false;
  private prevTouchX = 0.5;
  private touchPeelStartX = 0;
  private touchPeelEngaged = false;
  private touchSlideAccum = 0;

  // Previous button states for edge detection (snapshotted on attach to prevent double-fires)
  private prevCross = false;
  private prevCircle = false;
  private prevSquare = false;
  private prevTriangle = false;
  private prevL1 = false;
  private prevR1 = false;
  private prevOptions = false;
  private prevTouchClick = false;
  private prevMute = false;
  private prevDpad = 8;

  private boundPointerMove = (e: PointerEvent) => {
    const rect = this.canvasEl?.getBoundingClientRect();
    const nx = rect
      ? clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1)
      : clamp(e.clientX / Math.max(1, window.innerWidth), 0, 1);
    const ny = rect
      ? clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1)
      : clamp(e.clientY / Math.max(1, window.innerHeight), 0, 1);

    const dx = Math.abs(nx - this.prevPointerX);
    this.prevPointerX = nx;
    if (dx > 0.032) {
      this.mouseShakeEnergy = Math.min(1, this.mouseShakeEnergy + dx * 3.8);
    }
    this.pointerNormX = nx;
    this.pointerNormY = ny;
    this.mouseActive = true;
  };

  private boundPointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, [role="dialog"]')) return;
    if (e.button === 0) {
      this.mouseLeftDown = true;
      this.mouseActive = true;
    } else if (e.button === 2) {
      this.mouseRightDown = true;
    }
  };

  private boundPointerUp = (e: PointerEvent) => {
    if (e.button === 0) this.mouseLeftDown = false;
    if (e.button === 2) this.mouseRightDown = false;
  };

  private boundWheel = (e: WheelEvent) => {
    this.mouseWheelAngle += Math.sign(e.deltaY) * 0.14;
    if (this.mouseWheelAngle > Math.PI) this.mouseWheelAngle -= Math.PI * 2;
    if (this.mouseWheelAngle < -Math.PI) this.mouseWheelAngle += Math.PI * 2;
  };

  private boundContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  constructor() {
    this.keyboard = new KeyboardTracker({
      preventDefaultCodes: ['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      onBlur: () => {
        this.mouseLeftDown = false;
        this.mouseRightDown = false;
        this.kbValve = 0;
      },
    });
  }

  public attach(canvasEl: HTMLElement | null): void {
    this.canvasEl = canvasEl;
    dualsenseService.ensureInitialized();
    const hid = dualsenseService.getHidInput();
    const gp = !hid ? dualsenseService.getGamepadInput() : null;

    this.prevCross = Boolean(hid?.cross || gp?.cross);
    this.prevCircle = Boolean(hid?.circle || gp?.circle);
    this.prevSquare = Boolean(hid?.square || gp?.square);
    this.prevTriangle = Boolean(hid?.triangle || gp?.triangle);
    this.prevL1 = Boolean(hid?.l1 || gp?.l1);
    this.prevR1 = Boolean(hid?.r1 || gp?.r1);
    this.prevOptions = Boolean(hid?.options || gp?.options);
    this.prevTouchClick = Boolean(hid?.touchpadClick || gp?.touchpadClick);
    this.prevMute = Boolean(hid?.mute);
    this.prevDpad = hid ? hid.dpad : gp ? gp.dpad : 8;

    if (hid) {
      calibrateGyroBias(this.gyroState, hid);
      this.mouseActive = false;
    }

    this.keyboard.attach();
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('wheel', this.boundWheel, { passive: true });
    window.addEventListener('contextmenu', this.boundContextMenu);
  }

  public detach(): void {
    this.keyboard.detach();
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('wheel', this.boundWheel);
    window.removeEventListener('contextmenu', this.boundContextMenu);
  }

  public recenter(): void {
    const hid = dualsenseService.getHidInput();
    if (hid) {
      calibrateGyroBias(this.gyroState, hid);
    } else {
      this.gyroState.x = 0.5;
      this.gyroState.y = 0.5;
      this.gyroState.nozzleAngleRad = -Math.PI * 0.25;
    }
    this.mouseWheelAngle = -Math.PI * 0.25;
  }

  public poll(dt: number, gripMode: GripMode, peelReady: boolean): ChromaFrameInput {
    const kb = this.keyboard;
    const hid = dualsenseService.getHidInput();
    const gp = !hid ? dualsenseService.getGamepadInput(0.08) : null;

    let source: ChromaInputSource = 'kbm';
    const imu: ImuSample = {
      gyroX: 0,
      gyroY: 0,
      gyroZ: 0,
      accelX: 0,
      accelY: -1,
      accelZ: 0,
    };

    if (hid) {
      source = 'dualsense-hid';
      imu.gyroX = hid.gyroX;
      imu.gyroY = hid.gyroY;
      imu.gyroZ = hid.gyroZ;
      imu.accelX = hid.accelX;
      imu.accelY = hid.accelY;
      imu.accelZ = hid.accelZ;

      const gyroActivity = Math.abs(hid.gyroX) + Math.abs(hid.gyroY) + Math.abs(hid.gyroZ);
      if (gyroActivity > 0.025 || hid.r2 > 0.08 || hid.l2 > 0.08) {
        this.mouseActive = false;
      }

      stepGyroAim(this.gyroState, imu, gripMode, dt);

      // Gentle Left Stick trim nudge if user also moves the stick
      if (Math.abs(hid.lx) > 0.08 || Math.abs(hid.ly) > 0.08) {
        this.gyroState.x = clamp(this.gyroState.x + hid.lx * 0.55 * dt, 0.03, 0.97);
        this.gyroState.y = clamp(this.gyroState.y + hid.ly * 0.55 * dt, 0.04, 0.96);
      }
    } else if (gp) {
      source = 'gamepad';
      if (Math.abs(gp.lx) > 0.05 || Math.abs(gp.ly) > 0.05) {
        this.mouseActive = false;
        this.gyroState.x = clamp(this.gyroState.x + gp.lx * 0.85 * dt, 0.03, 0.97);
        this.gyroState.y = clamp(this.gyroState.y + gp.ly * 0.85 * dt, 0.04, 0.96);
      }
      if (Math.abs(gp.rx) > 0.08) {
        this.gyroState.nozzleAngleRad += gp.rx * 2.4 * dt;
      }
    }

    // Smooth mouse/keyboard valve & distance ramps
    // Left click ALWAYS sprays — never hijacked when peelReady becomes true!
    this.mouseShakeEnergy = Math.max(0, this.mouseShakeEnergy - dt * 2.4);
    const kbSprayHeld = this.mouseLeftDown;
    this.kbValve = kbSprayHeld
      ? Math.min(1, this.kbValve + dt * 6.5)
      : Math.max(0, this.kbValve - dt * 8.5);

    const targetKbDist = this.mouseRightDown ? 0.82 : 0.28;
    this.kbDistance += (targetKbDist - this.kbDistance) * Math.min(1, dt * 8);

    const padR2 = hid ? hid.r2 : gp ? gp.r2 : 0;
    const padL2 = hid ? hid.l2 : gp ? gp.l2 : 0;

    // Unified edge detections
    const curCross = Boolean(hid?.cross || gp?.cross);
    const curCircle = Boolean(hid?.circle || gp?.circle);
    const curSquare = Boolean(hid?.square || gp?.square);
    const curTriangle = Boolean(hid?.triangle || gp?.triangle);
    const curL1 = Boolean(hid?.l1 || gp?.l1);
    const curR1 = Boolean(hid?.r1 || gp?.r1);
    const curOptions = Boolean(hid?.options || gp?.options);
    const curTouchClick = Boolean(hid?.touchpadClick || gp?.touchpadClick);
    const curMute = Boolean(hid?.mute);
    const curDpad = hid ? hid.dpad : gp ? gp.dpad : 8;

    const edge = (c: boolean, p: boolean) => c && !p;
    const dpadChanged = curDpad !== this.prevDpad && curDpad !== 8;

    const dpadLeft = dpadChanged && (curDpad === 6 || curDpad === 5 || curDpad === 7);
    const dpadRight = dpadChanged && (curDpad === 2 || curDpad === 1 || curDpad === 3);
    const dpadUp = dpadChanged && curDpad === 0;
    const dpadDown = dpadChanged && curDpad === 4;

    const crossEdge = edge(curCross, this.prevCross);
    const circleEdge = edge(curCircle, this.prevCircle);
    const squareEdge = edge(curSquare, this.prevSquare);
    const triangleEdge = edge(curTriangle, this.prevTriangle);
    const l1Edge = edge(curL1, this.prevL1);
    const r1Edge = edge(curR1, this.prevR1);
    const optionsEdge = edge(curOptions, this.prevOptions);
    const touchClickEdge = edge(curTouchClick, this.prevTouchClick);
    const muteEdge = edge(curMute, this.prevMute);

    this.prevCross = curCross;
    this.prevCircle = curCircle;
    this.prevSquare = curSquare;
    this.prevTriangle = curTriangle;
    this.prevL1 = curL1;
    this.prevR1 = curR1;
    this.prevOptions = curOptions;
    this.prevTouchClick = curTouchClick;
    this.prevMute = curMute;
    this.prevDpad = curDpad;

    // Touchpad horizontal swipe: either peels stencil (when peelReady) OR cycles pigment swatch
    let peelActive = false;
    let peelX = 0;
    let peelDeltaX = 0;
    let colorSlideDelta = 0;

    if (hid && hid.touchActive) {
      if (!this.prevTouchActive) {
        this.touchPeelStartX = hid.touchX;
        this.touchPeelEngaged = false;
      }
      const dx = this.prevTouchActive ? hid.touchX - this.prevTouchX : 0;
      if (peelReady) {
        // Require intentional rightward swipe on Touchpad so an accidental edge touch never rips the stencil
        const swipeDist = hid.touchX - this.touchPeelStartX;
        if (!this.touchPeelEngaged && swipeDist > 0.08) {
          this.touchPeelEngaged = true;
        }
        if (this.touchPeelEngaged) {
          peelActive = true;
          peelX = clamp((hid.touchX - this.touchPeelStartX) / Math.max(0.28, 0.92 - this.touchPeelStartX), 0, 1);
          peelDeltaX = Math.max(0, dx);
        }
      } else {
        this.touchSlideAccum += dx;
        if (Math.abs(this.touchSlideAccum) >= 0.18) {
          colorSlideDelta = Math.sign(this.touchSlideAccum);
          this.touchSlideAccum = 0;
        }
      }
      this.prevTouchX = hid.touchX;
      this.prevTouchActive = true;
    } else {
      this.prevTouchActive = false;
      this.touchPeelEngaged = false;
      this.touchSlideAccum = 0;
    }

    const recenter = r1Edge || touchClickEdge || kb.wasJustPressed('KeyR');
    if (recenter) {
      this.recenter();
    }

    let directNozzle: NozzleId | null = null;
    if (kb.wasJustPressed('Digit1')) directNozzle = 'skinny';
    else if (kb.wasJustPressed('Digit2')) directNozzle = 'soft';
    else if (kb.wasJustPressed('Digit3')) directNozzle = 'fat';
    else if (kb.wasJustPressed('Digit4')) directNozzle = 'chisel';

    let nozzleDelta: -1 | 0 | 1 = 0;
    if (dpadLeft || kb.wasJustPressed('ArrowLeft')) nozzleDelta = -1;
    else if (dpadRight || kb.wasJustPressed('ArrowRight')) nozzleDelta = 1;

    let pigmentDelta: -1 | 0 | 1 = 0;
    if (dpadUp || kb.wasJustPressed('KeyE') || kb.wasJustPressed('ArrowUp') || colorSlideDelta > 0) {
      pigmentDelta = 1;
    } else if (
      dpadDown ||
      kb.wasJustPressed('KeyQ') ||
      kb.wasJustPressed('ArrowDown') ||
      colorSlideDelta < 0
    ) {
      pigmentDelta = -1;
    }

    const undo = circleEdge || kb.wasJustPressed('KeyZ');
    const toggleGrip = triangleEdge || kb.wasJustPressed('KeyG');
    const toggleRuler =
      (padL2 > 0.35 && squareEdge) ||
      kb.wasJustPressed('KeyF') ||
      (this.mouseRightDown && kb.wasJustPressed('ShiftLeft'));
    const toggleMode = optionsEdge || kb.wasJustPressed('Tab');
    const cycleSurfaceOrContract = l1Edge || kb.wasJustPressed('KeyC');
    const confirm = crossEdge || kb.wasJustPressed('Enter');
    const toggleMute = muteEdge || kb.wasJustPressed('KeyM');
    const toggleShowcaseUi = circleEdge || kb.wasJustPressed('KeyH');

    const manualShakeIntensity = clamp(
      (kb.isHeld('Space') ? 1 : 0) + this.mouseShakeEnergy * 0.9,
      0,
      1
    );

    const useMouse = this.mouseActive || source === 'kbm';
    const aimX = useMouse ? this.pointerNormX : this.gyroState.x;
    const aimY = useMouse ? this.pointerNormY : this.gyroState.y;
    const nozzleAngleRad = useMouse ? this.mouseWheelAngle : this.gyroState.nozzleAngleRad;
    const distance = padL2 > 0.04 ? padL2 : this.kbDistance;
    const valveOpen = Math.max(padR2, this.kbValve);

    kb.consumeJustPressed();

    return {
      source,
      aimX,
      aimY,
      nozzleAngleRad,
      valveOpen,
      distance,
      imu,
      manualShakeIntensity,
      peelActive,
      peelX,
      peelDeltaX,
      colorSlideDelta,
      recenter,
      nozzleDelta,
      directNozzle,
      pigmentDelta,
      undo,
      toggleGrip,
      toggleRuler,
      toggleMode,
      cycleSurfaceOrContract,
      confirm,
      toggleMute,
      toggleShowcaseUi,
      verticalHoldSec: this.gyroState.verticalHoldSec,
    };
  }

  public sendHaptics(report: DualSenseOutputReport): void {
    dualsenseService.sendOutput(report, { allowGamepadRumble: true });
  }
}
