import {
  findConnectedGamepad,
  playGamepadDualRumble,
  pollStandardGamepad,
  type GamepadSnapshot,
} from './gamepad';
import {
  DUALSENSE_HID_FILTERS,
  DUALSENSE_PRODUCT_ID_EDGE,
  DUALSENSE_PRODUCT_ID_STANDARD,
  DUALSENSE_VENDOR_ID,
  buildDualSenseBluetoothOutputReport,
  buildDualSenseUsbOutputReport,
  createNeutralOutputReport,
  encodeAdaptiveTriggerBlock,
  parseDualSenseInputReport,
  type DualSenseOutputReport,
  type ParsedDualSenseReport,
  type RGB,
} from './protocol';

export interface HIDDeviceLike {
  opened: boolean;
  productName?: string;
  vendorId: number;
  productId: number;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  receiveFeatureReport?(reportId: number): Promise<DataView>;
  addEventListener(
    type: 'inputreport',
    listener: (ev: { reportId: number; data: DataView }) => void
  ): void;
  removeEventListener(
    type: 'inputreport',
    listener: (ev: { reportId: number; data: DataView }) => void
  ): void;
}

interface NavigatorWithHID {
  hid?: {
    requestDevice(options: {
      filters: Array<{ vendorId: number; productId: number }>;
    }): Promise<HIDDeviceLike[]>;
    getDevices(): Promise<HIDDeviceLike[]>;
    addEventListener(
      type: 'disconnect',
      listener: (ev: { device: HIDDeviceLike }) => void
    ): void;
    removeEventListener(
      type: 'disconnect',
      listener: (ev: { device: HIDDeviceLike }) => void
    ): void;
  };
}

export type HidTransport = 'usb' | 'bluetooth';

export interface DualSenseConnectionStatus {
  hidConnected: boolean;
  transport: HidTransport | null;
  deviceName: string;
  gamepadConnected: boolean;
  gamepadName: string;
  webHidSupported: boolean;
}

export type ConnectionListener = (status: DualSenseConnectionStatus) => void;

const OUTPUT_INTERVAL_MS = 33; // ~30Hz safe HID cadence

function blocksEqual11(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < 11; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Application-wide singleton DualSense hardware service.
 *
 * Implements Sony PS5 DualSense / DualSense Edge best practices:
 * - Official 11-byte adaptive trigger modes (`0x05`, `0x21`, `0x25`, `0x26`)
 * - Dirty-state trigger block caching (sets R2 `0x04` / L2 `0x08` flags ONLY when a
 *   trigger profile actually changes, eliminating 30Hz worm-gear chatter & re-arm clicks)
 * - Cold-start Lightbar unlock (`valid_flag2 = 0x02`, `lightbar_setup = 0x02`)
 * - Spec-compliant USB (`0x02`, 47B) & Bluetooth (`0x31`, 77B with rolling `seq_tag`,
 *   `DS_OUTPUT_BT_TAG = 0x10`, Feature Report `0x05` IMU wake, and IEEE CRC32)
 */
export class DualSenseHardwareService {
  private device: HIDDeviceLike | null = null;
  private transport: HidTransport = 'usb';
  private latestInput: ParsedDualSenseReport | null = null;
  private lastPacketMs = 0;
  private lastFeatureWakeMs = 0;
  private lastOutputSentMs = 0;
  private btOutputSeq = 0;
  private needsLightbarInit = true;

  // Reusable zero-allocation buffers
  private usbOutBuffer = new Uint8Array(new ArrayBuffer(47));
  private btOutBuffer = new Uint8Array(new ArrayBuffer(77));
  private scratchR2 = new Uint8Array(11);
  private scratchL2 = new Uint8Array(11);
  private lastSentR2 = new Uint8Array(11);
  private lastSentL2 = new Uint8Array(11);
  private hasSentTriggers = false;

  private initialized = false;
  private statusListeners = new Set<ConnectionListener>();
  private gamepadConnected = false;
  private gamepadName = '';

  private boundOnInputReport = (ev: { reportId: number; data: DataView }) => {
    if (ev.reportId !== 0x01 && ev.reportId !== 0x31) return;

    if (ev.reportId === 0x01 && ev.data.byteLength < 36) {
      if (this.device && performance.now() - this.lastFeatureWakeMs > 1200) {
        void this.requestExtendedSensorMode(this.device);
      }
      return;
    }

    const parsed = parseDualSenseInputReport(ev.data, ev.reportId, 0.07);
    if (!parsed) return;

    const nextTransport: HidTransport = ev.reportId === 0x31 ? 'bluetooth' : 'usb';
    const transportChanged = this.transport !== nextTransport;
    this.transport = nextTransport;
    this.latestInput = parsed;
    this.lastPacketMs = performance.now();

    if (transportChanged) {
      this.needsLightbarInit = true;
      this.hasSentTriggers = false;
      this.emitStatus();
    }
  };

  private boundOnHidDisconnect = (ev: { device: HIDDeviceLike }) => {
    if (this.device && ev.device === this.device) {
      try {
        this.device.removeEventListener('inputreport', this.boundOnInputReport);
      } catch {
        // ignore
      }
      this.device = null;
      this.latestInput = null;
      this.hasSentTriggers = false;
      this.needsLightbarInit = true;
      this.emitStatus();
    }
  };

  private boundOnGamepadChange = () => {
    const pad = findConnectedGamepad();
    this.gamepadConnected = Boolean(pad);
    this.gamepadName = pad?.id ?? '';
    this.emitStatus();
  };

  public ensureInitialized(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    window.addEventListener('gamepadconnected', this.boundOnGamepadChange);
    window.addEventListener('gamepaddisconnected', this.boundOnGamepadChange);
    this.boundOnGamepadChange();

    const nav = navigator as unknown as NavigatorWithHID;
    if (nav.hid) {
      nav.hid.addEventListener('disconnect', this.boundOnHidDisconnect);
      nav.hid
        .getDevices()
        .then((devices) => {
          const match = devices.find(
            (d) =>
              d.vendorId === DUALSENSE_VENDOR_ID &&
              (d.productId === DUALSENSE_PRODUCT_ID_STANDARD ||
                d.productId === DUALSENSE_PRODUCT_ID_EDGE)
          );
          if (match && !this.device) {
            void this.bindDevice(match).catch(() => {});
          }
        })
        .catch(() => {});
    }
  }

  public isWebHidSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean((navigator as unknown as NavigatorWithHID).hid);
  }

  public isHidConnected(): boolean {
    return Boolean(this.device && this.device.opened);
  }

  public getTransport(): HidTransport | null {
    return this.isHidConnected() ? this.transport : null;
  }

  public getDeviceName(): string {
    if (!this.device) return '';
    return (
      this.device.productName ||
      (this.transport === 'bluetooth' ? 'DualSense Bluetooth' : 'DualSense USB')
    );
  }

  public getStatus(): DualSenseConnectionStatus {
    return {
      hidConnected: this.isHidConnected(),
      transport: this.getTransport(),
      deviceName: this.getDeviceName(),
      gamepadConnected: this.gamepadConnected,
      gamepadName: this.gamepadName,
      webHidSupported: this.isWebHidSupported(),
    };
  }

  public subscribeStatus(listener: ConnectionListener): () => void {
    this.ensureInitialized();
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(): void {
    const status = this.getStatus();
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }

  public async connect(): Promise<{ ok: boolean; message: string }> {
    this.ensureInitialized();
    const nav = navigator as unknown as NavigatorWithHID;
    if (!nav.hid) {
      return {
        ok: false,
        message: 'WebHID unavailable in this browser. Gamepad & Keyboard active.',
      };
    }

    try {
      const devices = await nav.hid.requestDevice({ filters: DUALSENSE_HID_FILTERS });
      if (!devices || devices.length === 0) {
        return { ok: false, message: 'No DualSense controller selected.' };
      }

      await this.bindDevice(devices[0]);
      return {
        ok: true,
        message: `Connected: ${this.getDeviceName()}`,
      };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to pair DualSense HID.';
      if (/permissions policy|disallowed|security/i.test(rawMsg)) {
        return {
          ok: false,
          message:
            'WebHID blocked in embedded context — open directly in Chrome over HTTPS/localhost.',
        };
      }
      return { ok: false, message: rawMsg };
    }
  }

  private async bindDevice(device: HIDDeviceLike): Promise<void> {
    if (this.device && this.device !== device) {
      try {
        this.device.removeEventListener('inputreport', this.boundOnInputReport);
      } catch {
        // ignore
      }
    }

    if (!device.opened) {
      await device.open();
    }

    this.device = device;
    this.transport = 'usb';
    this.btOutputSeq = 0;
    this.needsLightbarInit = true;
    this.hasSentTriggers = false;
    this.lastPacketMs = performance.now();
    device.addEventListener('inputreport', this.boundOnInputReport);

    // Wake IMU calibration & switch BT DualSense into 77-byte 0x31 extended sensor mode
    await this.requestExtendedSensorMode(device);
    this.emitStatus();
  }

  private async requestExtendedSensorMode(device: HIDDeviceLike): Promise<void> {
    if (typeof device.receiveFeatureReport !== 'function') return;
    this.lastFeatureWakeMs = performance.now();
    try {
      await device.receiveFeatureReport(0x05);
    } catch {
      // Safe on USB stacks where feature report 0x05 is not exposed
    }
  }

  public getHidInput(maxAgeMs = 1500): ParsedDualSenseReport | null {
    if (!this.device || !this.device.opened || !this.latestInput) return null;
    if (performance.now() - this.lastPacketMs > maxAgeMs) return null;
    return this.latestInput;
  }

  public getGamepadInput(deadzone = 0.08): GamepadSnapshot | null {
    const snap = pollStandardGamepad(deadzone);
    const connected = Boolean(snap);
    if (connected !== this.gamepadConnected) {
      this.gamepadConnected = connected;
      this.gamepadName = snap?.id ?? '';
      this.emitStatus();
    }
    return snap;
  }

  /**
   * Sends a DualSense output report (USB 0x02 or Bluetooth 0x31) throttled to ~30Hz.
   * Uses dirty-state comparison on compiled 11-byte R2/L2 blocks so trigger motors never
   * re-arm/chatter when their effect profile is unchanged!
   */
  public sendOutput(
    cmd: DualSenseOutputReport,
    options: { force?: boolean; allowGamepadRumble?: boolean } = {}
  ): void {
    const now = performance.now();
    if (!options.force && now - this.lastOutputSentMs < OUTPUT_INTERVAL_MS) return;
    this.lastOutputSentMs = now;

    if (this.device && this.device.opened) {
      encodeAdaptiveTriggerBlock(cmd.r2, this.scratchR2, 0);
      encodeAdaptiveTriggerBlock(cmd.l2, this.scratchL2, 0);

      const updateR2 =
        Boolean(options.force) ||
        !this.hasSentTriggers ||
        !blocksEqual11(this.scratchR2, this.lastSentR2);
      const updateL2 =
        Boolean(options.force) ||
        !this.hasSentTriggers ||
        !blocksEqual11(this.scratchL2, this.lastSentL2);

      if (updateR2) this.lastSentR2.set(this.scratchR2);
      if (updateL2) this.lastSentL2.set(this.scratchL2);
      this.hasSentTriggers = true;

      const initLightbarSetup = this.needsLightbarInit;
      this.needsLightbarInit = false;

      try {
        if (this.transport === 'bluetooth') {
          this.btOutputSeq = (this.btOutputSeq + 1) & 0x0f;
          buildDualSenseBluetoothOutputReport(cmd, this.btOutBuffer, {
            updateR2,
            updateL2,
            initLightbarSetup,
            btSequence: this.btOutputSeq,
          });
          void this.device.sendReport(0x31, this.btOutBuffer).catch(() => {});
        } else {
          buildDualSenseUsbOutputReport(cmd, this.usbOutBuffer, {
            updateR2,
            updateL2,
            initLightbarSetup,
          });
          void this.device.sendReport(0x02, this.usbOutBuffer).catch(() => {});
        }
      } catch {
        // Never crash a 60fps loop on transient HID write error
      }
      return;
    }

    if (options.allowGamepadRumble) {
      playGamepadDualRumble(cmd.rumbleLeftLow, cmd.rumbleRightHigh, 50);
    }
  }

  /**
   * Cleanly disengages adaptive triggers (official 0x05 Off) and stops motors.
   */
  public resetToIdle(lightbar?: RGB): void {
    this.sendOutput(createNeutralOutputReport(lightbar), { force: true });
  }
}

export const dualsenseService = new DualSenseHardwareService();
