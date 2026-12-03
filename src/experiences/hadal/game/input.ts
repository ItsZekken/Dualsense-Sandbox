import {
  KeyboardTracker,
  dualsenseService,
  playerLedMaskFromStep,
  type DualSenseOutputReport,
} from '@shared/dualsense';
import type {
  ControllerState,
  DualSenseOutputState,
  InputSource,
} from './types';

const GYRO_SMOOTHING = 0.22;

export function createDefaultOutputState(): DualSenseOutputState {
  return {
    rumbleRight: 0,
    rumbleLeft: 0,
    r2: { mode: 0x02, param0: 0x90, param1: 0xd0, param2: 0xd8 },
    l2: { mode: 0x06, param0: 0x18, param1: 0x90, param2: 0x30 },
    playerLedLevel: 0,
    lightbarR: 18,
    lightbarG: 140,
    lightbarB: 108,
  };
}

export function createInitialControllerState(): ControllerState {
  return {
    source: 'kbm',
    leftX: 0,
    leftY: 0,
    rightX: 0,
    rightY: 0,
    l2: 0,
    r2: 0,
    dpad: 8,
    square: false,
    cross: false,
    circle: false,
    triangle: false,
    l1: false,
    r1: false,
    create: false,
    options: false,
    l3: false,
    r3: false,
    touchpadClick: false,
    mute: false,
    gyroX: 0,
    gyroY: 0,
    gyroZ: 0,
    accelX: 0,
    accelY: 0,
    accelZ: 0,
    touchpad: {
      active: false,
      x: 0.5,
      y: 0.5,
      rawX: 960,
      rawY: 540,
    },
    pointerAngle: null,
    pointerDragActive: false,
    pointerDragX: 0.5,
    justPressed: {
      cross: false,
      circle: false,
      square: false,
      triangle: false,
      options: false,
      pause: false,
      r2Detent: false,
    },
  };
}

/**
 * Converts HADAL's simulation output state to the shared canonical DualSense output report.
 */
export function toDualSenseOutputReport(cmd: DualSenseOutputState): DualSenseOutputReport {
  return {
    rumbleRightHigh: cmd.rumbleRight,
    rumbleLeftLow: cmd.rumbleLeft,
    r2: {
      mode: cmd.r2.mode,
      p1: cmd.r2.param0,
      p2: cmd.r2.param1,
      p3: cmd.r2.param2,
    },
    l2: {
      mode: cmd.l2.mode,
      p1: cmd.l2.param0,
      p2: cmd.l2.param1,
      p3: cmd.l2.param2,
    },
    playerLedMask: playerLedMaskFromStep(cmd.playerLedLevel),
    lightbar: {
      r: cmd.lightbarR,
      g: cmd.lightbarG,
      b: cmd.lightbarB,
    },
  };
}

/**
 * Thin HADAL input adapter layered over the shared `dualsenseService` and `KeyboardTracker`.
 */
export class HadalInputAdapter {
  private keyboard: KeyboardTracker;
  private smoothGyroX = 0;
  private smoothGyroY = 0;
  private smoothGyroZ = 0;

  private mouseRightDown = false;
  private mouseLeftDown = false;
  private pointerClientX = 0;
  private pointerClientY = 0;
  private pointerMoved = false;
  private pointerDragX = 0.5;
  private kbmR2Analog = 0;
  private kbmL2Analog = 0;

  private prevCross = false;
  private prevCircle = false;
  private prevSquare = false;
  private prevTriangle = false;
  private prevOptions = false;
  private prevPause = false;
  private prevR2PastDetent = false;

  public state: ControllerState = createInitialControllerState();
  private canvasEl: HTMLElement | null = null;

  private boundMouseMove = (e: MouseEvent) => {
    this.pointerClientX = e.clientX;
    this.pointerClientY = e.clientY;
    this.pointerMoved = true;
    const width = Math.max(1, window.innerWidth);
    const leftEdge = width * 0.2;
    const span = width * 0.6;
    this.pointerDragX = Math.max(0, Math.min(1, (e.clientX - leftEdge) / span));
  };

  private boundMouseDown = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseLeftDown = true;
      const width = Math.max(1, window.innerWidth);
      const leftEdge = width * 0.2;
      const span = width * 0.6;
      this.pointerDragX = Math.max(0, Math.min(1, (e.clientX - leftEdge) / span));
    } else if (e.button === 2) {
      this.mouseRightDown = true;
    }
  };

  private boundMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeftDown = false;
    if (e.button === 2) this.mouseRightDown = false;
  };

  private boundContextMenu = (e: MouseEvent) => {
    if (document.body.dataset.state === 'playing') {
      e.preventDefault();
    }
  };

  constructor() {
    this.keyboard = new KeyboardTracker({
      onBlur: () => {
        this.mouseLeftDown = false;
        this.mouseRightDown = false;
        this.kbmR2Analog = 0;
        this.kbmL2Analog = 0;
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
    this.prevOptions = Boolean(hid?.options || gp?.options);
    this.prevR2PastDetent = (hid?.r2 ?? gp?.r2 ?? 0) >= 0.75;
    this.keyboard.attach();
    window.addEventListener('mousemove', this.boundMouseMove);
    window.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('contextmenu', this.boundContextMenu);
  }

  public detach(): void {
    this.keyboard.detach();
    window.removeEventListener('mousemove', this.boundMouseMove);
    window.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('contextmenu', this.boundContextMenu);
  }

  public clearHeldInputs(): void {
    this.keyboard.clear();
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.kbmR2Analog = 0;
    this.kbmL2Analog = 0;
  }

  public poll(dt: number, extractionMode = false): ControllerState {
    const s = this.state;
    const kb = this.keyboard;

    // 1. Keyboard + Mouse baseline
    const kbLeftX =
      (kb.isActive('KeyD') || kb.isActive('ArrowRight') ? 1 : 0) -
      (kb.isActive('KeyA') || kb.isActive('ArrowLeft') ? 1 : 0);
    const kbLeftY =
      (kb.isActive('KeyS') || kb.isActive('ArrowDown') ? 1 : 0) -
      (kb.isActive('KeyW') || kb.isActive('ArrowUp') ? 1 : 0);

    const r2HeldKb = kb.isHeld('Space') || this.mouseRightDown;
    const l2HeldKb = kb.isHeld('ShiftLeft') || kb.isHeld('ShiftRight');

    const r2RampRate = extractionMode ? 0.52 : 1.75;
    if (r2HeldKb) {
      this.kbmR2Analog = Math.min(1, this.kbmR2Analog + dt * r2RampRate);
    } else {
      this.kbmR2Analog = Math.max(0, this.kbmR2Analog - dt * 2.8);
    }

    if (l2HeldKb) {
      this.kbmL2Analog = Math.min(1, this.kbmL2Analog + dt * 4.5);
    } else {
      this.kbmL2Analog = Math.max(0, this.kbmL2Analog - dt * 4.5);
    }

    let source: InputSource = 'kbm';
    let leftX = kbLeftX;
    let leftY = kbLeftY;
    let rightX = 0;
    let rightY = 0;
    let l2 = this.kbmL2Analog;
    let r2 = this.kbmR2Analog;
    let dpad = 8;
    let square = kb.isActive('KeyQ');
    let cross = kb.isActive('KeyE');
    let circle = kb.isActive('Escape');
    let triangle = kb.isActive('KeyF');
    let l1 = false;
    let r1 = false;
    let create = false;
    let options = false;
    const pauseKey = kb.isActive('KeyP');
    let l3 = false;
    let r3 = false;
    let touchpadClick = false;
    let mute = false;
    let gyroX = 0;
    let gyroY = 0;
    let gyroZ = 0;
    let accelX = 0;
    let accelY = 0;
    let accelZ = 0;
    let touchActive = false;
    let touchX = this.pointerDragX;
    let touchY = 0.5;
    let touchRawX = Math.round(touchX * 1919);
    let touchRawY = 540;

    // 2. Shared DualSense WebHID (USB or BT 0x31) takes priority
    const hid = dualsenseService.getHidInput();
    if (hid) {
      source = 'dualsense-usb';
      this.smoothGyroX += (hid.gyroX - this.smoothGyroX) * GYRO_SMOOTHING;
      this.smoothGyroY += (hid.gyroY - this.smoothGyroY) * GYRO_SMOOTHING;
      this.smoothGyroZ += (hid.gyroZ - this.smoothGyroZ) * GYRO_SMOOTHING;

      if (Math.abs(hid.lx) > Math.abs(leftX)) leftX = hid.lx;
      if (Math.abs(hid.ly) > Math.abs(leftY)) leftY = hid.ly;
      rightX = hid.rx;
      rightY = hid.ry;
      l2 = Math.max(l2, hid.l2);
      r2 = Math.max(r2, hid.r2);
      dpad = hid.dpad;
      square = square || hid.square;
      cross = cross || hid.cross;
      circle = circle || hid.circle;
      triangle = triangle || hid.triangle;
      l1 = hid.l1;
      r1 = hid.r1;
      create = hid.create;
      options = options || hid.options;
      l3 = hid.l3;
      r3 = hid.r3;
      touchpadClick = hid.touchpadClick;
      mute = hid.mute;
      gyroX = this.smoothGyroX;
      gyroY = this.smoothGyroY;
      gyroZ = this.smoothGyroZ;
      accelX = hid.accelX;
      accelY = hid.accelY;
      accelZ = hid.accelZ;
      touchActive = hid.touchActive;
      if (hid.touchActive) {
        touchX = hid.touchX;
        touchY = hid.touchY;
        touchRawX = hid.touchRawX;
        touchRawY = hid.touchRawY;
      }
    } else {
      // 3. Shared HTML5 Gamepad fallback
      const pad = dualsenseService.getGamepadInput(0.08);
      if (pad) {
        if (pad.hasActiveInput) {
          source = 'gamepad';
        }
        if (Math.abs(pad.lx) > Math.abs(leftX)) leftX = pad.lx;
        if (Math.abs(pad.ly) > Math.abs(leftY)) leftY = pad.ly;
        rightX = pad.rx;
        rightY = pad.ry;
        l2 = Math.max(l2, pad.l2);
        r2 = Math.max(r2, pad.r2);
        dpad = pad.dpad;
        cross = cross || pad.cross;
        circle = circle || pad.circle;
        square = square || pad.square;
        triangle = triangle || pad.triangle;
        l1 = pad.l1;
        r1 = pad.r1;
        create = pad.create;
        options = options || pad.options;
        l3 = pad.l3;
        r3 = pad.r3;
      }
    }

    // Compute mouse angle relative to canvas center
    let pointerAngle: number | null = null;
    if (this.pointerMoved) {
      const rect = this.canvasEl?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width * 0.5 : window.innerWidth * 0.5;
      const cy = rect ? rect.top + rect.height * 0.5 : window.innerHeight * 0.5;
      pointerAngle = Math.atan2(this.pointerClientY - cy, this.pointerClientX - cx);
    }

    s.source = source;
    s.leftX = leftX;
    s.leftY = leftY;
    s.rightX = rightX;
    s.rightY = rightY;
    s.l2 = l2;
    s.r2 = r2;
    s.dpad = dpad;
    s.square = square;
    s.cross = cross;
    s.circle = circle;
    s.triangle = triangle;
    s.l1 = l1;
    s.r1 = r1;
    s.create = create;
    s.options = options;
    s.l3 = l3;
    s.r3 = r3;
    s.touchpadClick = touchpadClick;
    s.mute = mute;
    s.gyroX = gyroX;
    s.gyroY = gyroY;
    s.gyroZ = gyroZ;
    s.accelX = accelX;
    s.accelY = accelY;
    s.accelZ = accelZ;
    s.touchpad.active = touchActive;
    s.touchpad.x = touchX;
    s.touchpad.y = touchY;
    s.touchpad.rawX = touchRawX;
    s.touchpad.rawY = touchRawY;
    s.pointerAngle = pointerAngle;
    s.pointerDragActive = this.mouseLeftDown;
    s.pointerDragX = this.pointerDragX;

    const r2PastDetent = r2 >= 0.75;
    s.justPressed.cross = cross && !this.prevCross;
    s.justPressed.circle = circle && !this.prevCircle;
    s.justPressed.square = square && !this.prevSquare;
    s.justPressed.triangle = triangle && !this.prevTriangle;
    s.justPressed.options = options && !this.prevOptions;
    s.justPressed.pause = pauseKey && !this.prevPause;
    s.justPressed.r2Detent = r2PastDetent && !this.prevR2PastDetent;

    this.prevCross = cross;
    this.prevCircle = circle;
    this.prevSquare = square;
    this.prevTriangle = triangle;
    this.prevOptions = options;
    this.prevPause = pauseKey;
    this.prevR2PastDetent = r2PastDetent;

    kb.consumeJustPressed();
    return s;
  }

  public sendOutput(cmd: DualSenseOutputState, force = false): void {
    dualsenseService.sendOutput(toDualSenseOutputReport(cmd), {
      force,
      allowGamepadRumble: true,
    });
  }
}
