import { createAudioContext } from '@shared/audio';
import type { ExperienceId } from '@shared/experiences';

/**
 * Lightweight 100% procedural Web Audio synthesizer for Console Hub UI feedback.
 * Zero external audio assets; distinct subtle timbres per experience.
 */
export class HubAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      this.ctx = createAudioContext();
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Subtle, high-craft navigation click with a distinct signature timbre per experience.
   */
  public playNavTick(expId: ExperienceId): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);

    if (expId === 'limen') {
      // Airy silver-amber glass harmonic ping
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      osc.type = 'sine';
      overtone.type = 'triangle';
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.045);
      overtone.frequency.setValueAtTime(1480, now);

      const ovGain = ctx.createGain();
      ovGain.gain.setValueAtTime(0.25, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

      osc.connect(gain);
      overtone.connect(ovGain);
      ovGain.connect(gain);
      osc.start(now);
      overtone.start(now);
      osc.stop(now + 0.09);
      overtone.stop(now + 0.09);
      return;
    }

    if (expId === 'hadal') {
      // Crisp underwater P39 phosphor sonar micro-ping
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.065);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.05, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (expId === 'chroma') {
      // Short crisp aerosol valve burst + metallic mixing-ball tick
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2150, now);
      osc.frequency.exponentialRampToValueAtTime(1480, now + 0.032);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.065, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.05);
      return;
    }

    // SLIPANGLE: crisp mechanical Swiss rotary switch detent click
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.026);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.036);
  }

  /**
   * Dry tactile confirmation + clean sub-bass thump when launching an experience.
   */
  public playLaunchConfirm(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Sub-bass impact body
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(44, now + 0.16);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.16, now + 0.006);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.22);

    // Crisp mechanical detent snap transient
    const snap = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(920, now);
    snap.frequency.exponentialRampToValueAtTime(240, now + 0.028);
    snapGain.gain.setValueAtTime(0.0001, now);
    snapGain.gain.linearRampToValueAtTime(0.075, now + 0.002);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    snap.connect(snapGain);
    snapGain.connect(ctx.destination);
    snap.start(now);
    snap.stop(now + 0.04);
  }

  /**
   * Subtle ascending/descending harmonic tone for Sensor Lab open/close or preset change.
   */
  public playLabTick(rising = true): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(rising ? 520 : 680, now);
    osc.frequency.exponentialRampToValueAtTime(rising ? 780 : 440, now + 0.05);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
