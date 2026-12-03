import {
  createAudioContext,
  createMasterBus,
  createPinkNoiseBuffer,
  createTexturedNoiseBuffer,
} from '@shared/audio';
import { clamp, safeFinite } from '@shared/math';
import type { NozzleSpec } from '../types';

export interface ChromaAudioUpdateParams {
  effectiveFlow: number; // 0..1
  valveOpen: number; // 0..1
  distance: number; // 0..1
  psi: number; // 0..100
  nozzle: NozzleSpec;
  peelVelocity: number; // 0..1
}

/**
 * 100% Procedural Web Audio Engine for CHROMA // 94.
 * Synthesizes dual-band aerosol spray hiss/sputter, stereo metallic mixing-ball clinks,
 * velocity-modulated stencil tape tearing + release snap, and subtle courtyard air ambience.
 */
export class ChromaAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // Dual-band aerosol spray voices
  private hissJetFilter: BiquadFilterNode | null = null;
  private hissJetGain: GainNode | null = null;
  private hissBodyFilter: BiquadFilterNode | null = null;
  private hissBodyGain: GainNode | null = null;

  // Stencil tape peel foley voice
  private peelFilter: BiquadFilterNode | null = null;
  private peelGain: GainNode | null = null;

  // Subtle architectural night courtyard air bed
  private ambientGain: GainNode | null = null;

  private initialized = false;
  private muted = false;
  private volume = 0.78;

  public init(): void {
    if (this.initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const ctx = createAudioContext();
    if (!ctx) return;

    try {
      this.ctx = ctx;
      const now = ctx.currentTime;
      const { compressor, masterGain } = createMasterBus(ctx, {
        threshold: -15,
        knee: 16,
        ratio: 5,
        attack: 0.004,
        release: 0.2,
        initialGain: this.muted ? 0 : this.volume,
      });

      this.compressor = compressor;
      this.masterGain = masterGain;

      const pinkBuf = createPinkNoiseBuffer(ctx, 3.0);
      const texBuf = createTexturedNoiseBuffer(ctx, 2.5);

      // 1. High-frequency pressurized nozzle jet hiss
      const jetSrc = ctx.createBufferSource();
      jetSrc.buffer = texBuf;
      jetSrc.loop = true;
      const jetFilter = ctx.createBiquadFilter();
      jetFilter.type = 'bandpass';
      jetFilter.frequency.setValueAtTime(4200, now);
      jetFilter.Q.setValueAtTime(1.4, now);
      const jetGain = ctx.createGain();
      jetGain.gain.setValueAtTime(0, now);
      jetSrc.connect(jetFilter);
      jetFilter.connect(jetGain);
      jetGain.connect(compressor);
      jetSrc.start(now);

      this.hissJetFilter = jetFilter;
      this.hissJetGain = jetGain;

      // 2. Mid-body propellant atomization air wash
      const bodySrc = ctx.createBufferSource();
      bodySrc.buffer = pinkBuf;
      bodySrc.loop = true;
      const bodyFilter = ctx.createBiquadFilter();
      bodyFilter.type = 'bandpass';
      bodyFilter.frequency.setValueAtTime(1250, now);
      bodyFilter.Q.setValueAtTime(0.85, now);
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0, now);
      bodySrc.connect(bodyFilter);
      bodyFilter.connect(bodyGain);
      bodyGain.connect(compressor);
      bodySrc.start(now);

      this.hissBodyFilter = bodyFilter;
      this.hissBodyGain = bodyGain;

      // 3. Stencil tape / acetate peel granular friction voice
      const peelSrc = ctx.createBufferSource();
      peelSrc.buffer = texBuf;
      peelSrc.loop = true;
      const peelFilter = ctx.createBiquadFilter();
      peelFilter.type = 'bandpass';
      peelFilter.frequency.setValueAtTime(2400, now);
      peelFilter.Q.setValueAtTime(2.6, now);
      const peelGain = ctx.createGain();
      peelGain.gain.setValueAtTime(0, now);
      peelSrc.connect(peelFilter);
      peelFilter.connect(peelGain);
      peelGain.connect(compressor);
      peelSrc.start(now);

      this.peelFilter = peelFilter;
      this.peelGain = peelGain;

      // 4. Discreet night concrete space ambience
      const ambSrc = ctx.createBufferSource();
      ambSrc.buffer = pinkBuf;
      ambSrc.loop = true;
      const ambFilter = ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.setValueAtTime(140, now);
      const ambGain = ctx.createGain();
      ambGain.gain.setValueAtTime(0.06, now);
      ambSrc.connect(ambFilter);
      ambFilter.connect(ambGain);
      ambGain.connect(compressor);
      ambSrc.start(now);

      this.ambientGain = ambGain;
      this.initialized = true;
    } catch {
      // Safe headless fallback
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(params: ChromaAudioUpdateParams): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    const flow = clamp(safeFinite(params.effectiveFlow, 0), 0, 1);
    const dist = clamp(safeFinite(params.distance, 0.35), 0, 1);
    const psiNorm = clamp(safeFinite(params.psi, 50) / 100, 0, 1);

    // Spray hiss reacts to nozzle type, distance to wall (closer = sharper reflection), and PSI
    if (this.hissJetFilter && this.hissJetGain) {
      const targetHz = clamp(
        params.nozzle.hissCenterHz * (0.76 + psiNorm * 0.32) + (1 - dist) * 950,
        900,
        9000
      );
      this.hissJetFilter.frequency.setTargetAtTime(targetHz, now, 0.03);
      this.hissJetFilter.Q.setTargetAtTime(params.nozzle.hissQ, now, 0.04);
      this.hissJetGain.gain.setTargetAtTime(flow * 0.24, now, 0.02);
    }

    if (this.hissBodyFilter && this.hissBodyGain) {
      const bodyHz = clamp(920 + (1 - dist) * 640 + psiNorm * 320, 400, 2600);
      this.hissBodyFilter.frequency.setTargetAtTime(bodyHz, now, 0.035);
      this.hissBodyGain.gain.setTargetAtTime(flow * 0.42, now, 0.025);
    }

    // Stencil tape tearing foley modulated by live touchpad slide speed
    if (this.peelFilter && this.peelGain) {
      const pv = clamp(safeFinite(params.peelVelocity, 0), 0, 1);
      this.peelFilter.frequency.setTargetAtTime(1600 + pv * 2900, now, 0.025);
      this.peelGain.gain.setTargetAtTime(pv > 0.02 ? 0.04 + pv * 0.22 : 0, now, 0.02);
    }

    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(0.055, now, 0.2);
    }
  }

  /**
   * Synthesizes a crisp stereo metallic steel-ball-inside-tin-can clink-clack!
   */
  public triggerBallClink(end: 'top' | 'bottom', intensity: number): void {
    if (!this.initialized || !this.ctx || !this.compressor || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const level = clamp(intensity, 0.2, 1);
    const jitter = 0.95 + Math.random() * 0.1;

    // Top neck rings brighter; bottom steel dome rings slightly deeper
    const f1 = (end === 'top' ? 2480 : 1890) * jitter;
    const f2 = (end === 'top' ? 3960 : 3090) * jitter;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(f1, now);
    osc2.frequency.setValueAtTime(f2, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.14 * level, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(end === 'top' ? 0.22 : -0.22, now);
      osc1.connect(env);
      osc2.connect(env);
      env.connect(panner);
      panner.connect(this.compressor);
    } else {
      osc1.connect(env);
      osc2.connect(env);
      env.connect(this.compressor);
    }

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.058);
    osc2.stop(now + 0.058);
  }

  /**
   * Dry tactile acetate snap played when a stencil sheet finishes peeling off!
   */
  public triggerPeelSnap(): void {
    if (!this.initialized || !this.ctx || !this.compressor || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.045);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.18, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(env);
    env.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /**
   * Subtle mechanical click when snapping a new cap/nozzle or confirming calibration.
   */
  public triggerCapClick(): void {
    if (!this.initialized || !this.ctx || !this.compressor || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.025);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.08, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(env);
    env.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.038);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
