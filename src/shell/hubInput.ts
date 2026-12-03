import {
  KeyboardTracker,
  dualsenseService,
  type DualSenseOutputReport,
  type RGB,
} from '@shared/dualsense';
import {
  createInitialHubTelemetry,
  type HubLiveTelemetry,
} from '@shared/experiences';
import { clamp, expSmoothingAlpha, lerp } from '@shared/math';
import {
  HUB_L2_IDLE_SPEC,
  HUB_R2_DETENT_SPEC,
  SENSOR_LAB_PROFILES,
  createR2DetentState,
  createStickRepeatState,
  slotPlayerLedMask,
  stepR2Detent,
  stepStickHorizontalRepeat,
  type InputModality,
  type R2DetentState,
  type StickRepeatState,
} from './hubNavigation';

export interface HubActionEvents {
  navDelta: -1 | 0 | 1;
  confirm: boolean;
  r2Launch: boolean;
  toggleLab: boolean;
  connectHid: boolean;
  back: boolean;
  toggleMute: boolean;
  modality: InputModality;
  hoverSuppressed: boolean;
}

export interface HubOutputConfig {
  focusedIndex: number;
  targetLightbar: RGB;
  labOpen: boolean;
  labProfileIndex: number;
}

/**
 * Dedicated Console Hub input, telemetry, and DualSense tactile output controller.
 * Layered cleanly over the shared `dualsenseService` and `KeyboardTracker`.
 */
export class HubInputController {
  private keyboard: KeyboardTracker;
  private stickState: StickRepeatState = createStickRepeatState();
  private r2State: R2DetentState = createR2DetentState(0);

  private modality: InputModality = 'kbm';
  private hoverSuppressed = false;
  private lastPointerX = -1;
  private lastPointerY = -1;

  // Smooth IMU tilt for LIMEN Hero Art & Sensor Lab
  private smoothTiltX = 0;
  private smoothTiltY = 0;

  // Smooth Lightbar RGB interpolation
  private currentLightbar: RGB = { r: 224, g: 186, b: 122 };

  // Timed haptic pulse envelopes (ms remaining)
  private navTickMs = 0;
  private launchPulseMs = 0;
  private labBurstMs = 0;

  // Edge detection states
  private prevLeft = false;
  private prevRight = false;
  private prevL1 = false;
  private prevR1 = false;
  private prevCross = false;
  private prevCircle = false;
  private prevSquare = false;
  private prevTriangle = false;
  private prevMute = false;

  public readonly telemetry: HubLiveTelemetry = createInitialHubTelemetry();

  private boundPointerMove = (e: PointerEvent) => {
    if (this.lastPointerX < 0) {
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      return;
    }
    const dist = Math.hypot(e.clientX - this.lastPointerX, e.clientY - this.lastPointerY);
    if (dist >= 10) {
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.hoverSuppressed = false;
    }
  };

  constructor() {
    this.keyboard = new KeyboardTracker({
      preventDefaultCodes: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab'],
    });
  }

  public attach(): void {
    dualsenseService.ensureInitialized();
    this.keyboard.attach();
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true });

    // Snapshot currently held hardware buttons so returning from an experience never double-fires
    const hid = dualsenseService.getHidInput();
    const gp = !hid ? dualsenseService.getGamepadInput() : null;
    this.prevCross = Boolean(hid?.cross || gp?.cross);
    this.prevCircle = Boolean(hid?.circle || gp?.circle);
    this.prevSquare = Boolean(hid?.square || gp?.square);
    this.prevTriangle = Boolean(hid?.triangle || gp?.triangle);
    this.prevL1 = Boolean(hid?.l1 || gp?.l1);
    this.prevR1 = Boolean(hid?.r1 || gp?.r1);
    this.prevMute = Boolean(hid?.mute);
    this.r2State = createR2DetentState(hid?.r2 ?? gp?.r2 ?? 0);
    this.stickState = createStickRepeatState();

    if (hid) this.modality = 'dualsense';
    else if (gp) this.modality = 'gamepad';
  }

  public detach(): void {
    this.keyboard.detach();
    window.removeEventListener('pointermove', this.boundPointerMove);
  }

  public isHoverSuppressed(): boolean {
    return this.hoverSuppressed;
  }

  public triggerNavTick(): void {
    this.navTickMs = 24;
  }

  public triggerLaunchPulse(): void {
    this.launchPulseMs = 58;
  }

  public triggerLabBurst(): void {
    this.labBurstMs = 240;
  }

  public poll(dtSec: number, labOpen: boolean): HubActionEvents {
    const dtMs = dtSec * 1000;
    const kb = this.keyboard;
    const hid = dualsenseService.getHidInput();
    const gp = !hid ? dualsenseService.getGamepadInput(0.08) : null;

    // Resolve active modality automatically without fighting
    const kbAnyKey =
      kb.wasJustPressed('ArrowLeft') ||
      kb.wasJustPressed('ArrowRight') ||
      kb.wasJustPressed('KeyA') ||
      kb.wasJustPressed('KeyD') ||
      kb.wasJustPressed('Enter') ||
      kb.wasJustPressed('Space') ||
      kb.wasJustPressed('Tab') ||
      kb.wasJustPressed('Escape');

    if (hid) {
      const hidActive =
        Math.abs(hid.lx) > 0.12 ||
        Math.abs(hid.rx) > 0.12 ||
        hid.l2 > 0.06 ||
        hid.r2 > 0.06 ||
        hid.dpad !== 8 ||
        hid.cross ||
        hid.circle ||
        hid.square ||
        hid.triangle ||
        hid.l1 ||
        hid.r1 ||
        hid.touchActive;
      if (hidActive || this.modality !== 'kbm') {
        this.modality = 'dualsense';
      }
    } else if (gp && gp.hasActiveInput) {
      this.modality = 'gamepad';
    } else if (kbAnyKey && !hid) {
      this.modality = 'kbm';
    }

    // Unified controller buttons
    const dpadLeft =
      Boolean(hid && (hid.dpadCompass === 'W' || hid.dpadCompass === 'NW' || hid.dpadCompass === 'SW')) ||
      Boolean(gp?.dpadLeft);
    const dpadRight =
      Boolean(hid && (hid.dpadCompass === 'E' || hid.dpadCompass === 'NE' || hid.dpadCompass === 'SE')) ||
      Boolean(gp?.dpadRight);
    const l1 = Boolean(hid?.l1 || gp?.l1);
    const r1 = Boolean(hid?.r1 || gp?.r1);
    const cross = Boolean(hid?.cross || gp?.cross);
    const circle = Boolean(hid?.circle || gp?.circle);
    const square = Boolean(hid?.square || gp?.square);
    const triangle = Boolean(hid?.triangle || gp?.triangle);
    const muteBtn = Boolean(hid?.mute);

    const lx = hid ? hid.lx : gp ? gp.lx : 0;
    const ly = hid ? hid.ly : gp ? gp.ly : 0;
    const rx = hid ? hid.rx : gp ? gp.rx : 0;
    const ry = hid ? hid.ry : gp ? gp.ry : 0;
    const l2 = hid ? hid.l2 : gp ? gp.l2 : 0;
    const r2 = hid ? hid.r2 : gp ? gp.r2 : 0;

    // Edge detections
    const edge = (cur: boolean, prev: boolean) => cur && !prev;
    const dpadLeftEdge = edge(dpadLeft, this.prevLeft);
    const dpadRightEdge = edge(dpadRight, this.prevRight);
    const l1Edge = edge(l1, this.prevL1);
    const r1Edge = edge(r1, this.prevR1);
    const crossEdge = edge(cross, this.prevCross);
    const circleEdge = edge(circle, this.prevCircle);
    const squareEdge = edge(square, this.prevSquare);
    const triangleEdge = edge(triangle, this.prevTriangle);
    const muteEdge = edge(muteBtn, this.prevMute);

    this.prevLeft = dpadLeft;
    this.prevRight = dpadRight;
    this.prevL1 = l1;
    this.prevR1 = r1;
    this.prevCross = cross;
    this.prevCircle = circle;
    this.prevSquare = square;
    this.prevTriangle = triangle;
    this.prevMute = muteBtn;

    // Debounced Left Stick horizontal navigation
    const stickStep = stepStickHorizontalRepeat(this.stickState, lx, dtMs);
    this.stickState = stickStep.next;

    const kbLeft = kb.wasJustPressed('ArrowLeft') || kb.wasJustPressed('KeyA');
    const kbRight = kb.wasJustPressed('ArrowRight') || kb.wasJustPressed('KeyD');
    const kbConfirm = kb.wasJustPressed('Enter') || kb.wasJustPressed('Space');
    const kbLab = kb.wasJustPressed('Tab');
    const kbBack = kb.wasJustPressed('Escape');
    const kbMute = kb.wasJustPressed('KeyM');

    let navDelta: -1 | 0 | 1 = 0;
    if (dpadLeftEdge || l1Edge || stickStep.delta === -1 || kbLeft) {
      navDelta = -1;
    } else if (dpadRightEdge || r1Edge || stickStep.delta === 1 || kbRight) {
      navDelta = 1;
    }

    if (navDelta !== 0) {
      this.hoverSuppressed = true;
    }

    // R2 tactile detent launch (disabled while Sensor Lab is open so user can test triggers freely)
    let r2Tension = 0;
    let r2Launch = false;
    if (!labOpen) {
      const detentStep = stepR2Detent(this.r2State, r2);
      this.r2State = detentStep.next;
      r2Tension = detentStep.tension;
      r2Launch = detentStep.launched;
    } else {
      this.r2State = createR2DetentState(r2);
    }

    // Smooth IMU tilt vector for live LIMEN Hero Art & Sensor Lab horizon
    const alpha = expSmoothingAlpha(dtSec, 11);
    const rawTiltX = hid ? clamp(-hid.accelX * 1.1 - hid.gyroY * 0.5, -1, 1) : rx * 0.4;
    const rawTiltY = hid ? clamp(hid.accelZ * 1.1 - hid.gyroX * 0.5, -1, 1) : ry * 0.4;
    this.smoothTiltX += (rawTiltX - this.smoothTiltX) * alpha;
    this.smoothTiltY += (rawTiltY - this.smoothTiltY) * alpha;

    // Update live telemetry snapshot in-place (zero allocations)
    const tele = this.telemetry;
    tele.lx = lx;
    tele.ly = ly;
    tele.rx = rx;
    tele.ry = ry;
    tele.l2 = l2;
    tele.r2 = r2;
    tele.tiltX = this.smoothTiltX;
    tele.tiltY = this.smoothTiltY;
    tele.accelMag = hid ? Math.hypot(hid.accelX, hid.accelY, hid.accelZ) : 1;
    tele.touchActive = Boolean(hid?.touchActive);
    tele.touchX = hid ? hid.touchX : 0.5;
    tele.touchY = hid ? hid.touchY : 0.5;
    tele.r2Tension = r2Tension;

    tele.btnNav = dpadLeft || dpadRight || l1 || r1 || Math.abs(lx) > 0.4 || kb.isHeld('ArrowLeft') || kb.isHeld('ArrowRight');
    tele.btnConfirm = cross || r2 > 0.15 || kb.isHeld('Enter');
    tele.btnLab = square || kb.isHeld('Tab');
    tele.btnConnect = triangle;
    tele.btnBack = circle || kb.isHeld('Escape');

    kb.consumeJustPressed();

    return {
      navDelta,
      confirm: crossEdge || kbConfirm,
      r2Launch,
      toggleLab: squareEdge || kbLab,
      connectHid: triangleEdge,
      back: circleEdge || kbBack,
      toggleMute: muteEdge || kbMute,
      modality: this.modality,
      hoverSuppressed: this.hoverSuppressed,
    };
  }

  /**
   * Steps haptic envelopes & lightbar RGB interpolation, then dispatches ~30Hz DualSense output.
   */
  public syncHardwareOutput(dtSec: number, config: HubOutputConfig, force = false): void {
    const dtMs = dtSec * 1000;
    this.navTickMs = Math.max(0, this.navTickMs - dtMs);
    this.launchPulseMs = Math.max(0, this.launchPulseMs - dtMs);
    this.labBurstMs = Math.max(0, this.labBurstMs - dtMs);

    const targetRgb: RGB = config.labOpen
      ? { r: 170, g: 215, b: 255 }
      : config.targetLightbar;

    const colorAlpha = force ? 1 : expSmoothingAlpha(dtSec, 9);
    this.currentLightbar.r = lerp(this.currentLightbar.r, targetRgb.r, colorAlpha);
    this.currentLightbar.g = lerp(this.currentLightbar.g, targetRgb.g, colorAlpha);
    this.currentLightbar.b = lerp(this.currentLightbar.b, targetRgb.b, colorAlpha);

    let rumbleLeftLow = 0;
    let rumbleRightHigh = 0;

    if (this.labBurstMs > 0) {
      const progress = 1 - this.labBurstMs / 240;
      const env = Math.sin(progress * Math.PI);
      rumbleLeftLow = Math.max(rumbleLeftLow, env * 210);
      rumbleRightHigh = Math.max(rumbleRightHigh, env * 235);
    }
    if (this.launchPulseMs > 0) {
      rumbleLeftLow = Math.max(rumbleLeftLow, 215);
      rumbleRightHigh = Math.max(rumbleRightHigh, 195);
    } else if (this.navTickMs > 0) {
      rumbleLeftLow = Math.max(rumbleLeftLow, 55);
      rumbleRightHigh = Math.max(rumbleRightHigh, 148);
    }

    const labProfile =
      SENSOR_LAB_PROFILES[config.labProfileIndex] ?? SENSOR_LAB_PROFILES[0];

    const report: DualSenseOutputReport = {
      rumbleLeftLow,
      rumbleRightHigh,
      r2: config.labOpen ? labProfile.spec : HUB_R2_DETENT_SPEC,
      l2: config.labOpen ? labProfile.spec : HUB_L2_IDLE_SPEC,
      playerLedMask: config.labOpen
        ? 0x1f
        : slotPlayerLedMask(config.focusedIndex),
      lightbar: this.currentLightbar,
    };

    dualsenseService.sendOutput(report, {
      force,
      allowGamepadRumble: rumbleLeftLow > 0 || rumbleRightHigh > 0,
    });
  }
}
