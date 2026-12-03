import { createAudioContext, createMasterBus, createPinkNoiseBuffer } from '@shared/audio';
import { clamp, safeFinite } from '@shared/math';
import type { GameSimulation } from './simulation';
import type { AudioEvent } from './types';

/**
 * 100% Procedural Binaural Web Audio Engine (Zero External Audio Assets).
 * Uses HRTF PannerNodes, synthesized 6s underwater canyon ConvolverNode,
 * master DynamicsCompressorNode, and strict finite/NaN parameter guards.
 */
export class HadalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;

  // Continuous ambient & foley buses
  private noiseBuffer: AudioBuffer | null = null;
  private rumbleGain: GainNode | null = null;
  private thrusterOsc: OscillatorNode | null = null;
  private thrusterGain: GainNode | null = null;
  private ventGain: GainNode | null = null;
  private ventPanner: PannerNode | null = null;
  private radioNoiseGain: GainNode | null = null;
  private radioCarrierOsc: OscillatorNode | null = null;
  private radioCarrierGain: GainNode | null = null;
  private breachHissGain: GainNode | null = null;
  private stalkerSubOsc: OscillatorNode | null = null;
  private stalkerSubGain: GainNode | null = null;
  private stalkerPanner: PannerNode | null = null;

  private volume = 0.78;
  private muted = false;
  private initialized = false;
  private suspendedByPause = false;
  private nextCreakTime = 4.5;
  private lastHeartbeatCycle = 0;

  public init(): void {
    if (this.initialized) {
      this.resume();
      return;
    }

    const ctx = createAudioContext();
    if (!ctx) return;

    try {
      this.ctx = ctx;

      const { compressor, masterGain } = createMasterBus(ctx, {
        threshold: -16,
        knee: 18,
        ratio: 6,
        attack: 0.004,
        release: 0.22,
        initialGain: this.muted ? 0 : this.volume,
      });

      this.compressor = compressor;
      this.masterGain = masterGain;

      // Synthesize 6-second underwater canyon impulse response for ConvolverNode
      this.reverbNode = ctx.createConvolver();
      this.reverbNode.buffer = this.createCanyonImpulseResponse(ctx, 6.0);
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.setValueAtTime(0.55, ctx.currentTime);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(compressor);

      // Shared pink noise buffer (4 seconds looped)
      this.noiseBuffer = createPinkNoiseBuffer(ctx, 4.0);

      this.setupContinuousLayers(ctx);
      this.initialized = true;
    } catch {
      // AudioContext blocked until gesture or unavailable in headless env
    }
  }

  private createCanyonImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const env = Math.pow(1 - i / length, 2.7) * Math.exp(-t * 0.42);
        const white = Math.random() * 2 - 1;
        // Progressive dark water low-pass darkening over reverb tail
        const cutoff = Math.max(0.04, 0.24 - (i / length) * 0.19);
        lp += cutoff * (white - lp);
        // Add subtle early canyon wall reflection taps
        const tap =
          (i === Math.floor(sampleRate * 0.14) ||
            i === Math.floor(sampleRate * 0.29) ||
            i === Math.floor(sampleRate * 0.51))
            ? 0.35 * (ch === 0 ? 1 : -0.85)
            : 0;
        data[i] = lp * env * 0.9 + tap;
      }
    }
    return buffer;
  }

  private createHrtfPanner(ctx: AudioContext, x = 0, y = 0): PannerNode {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 75;
    p.maxDistance = 1400;
    p.rolloffFactor = 1.15;
    p.positionX.setValueAtTime(safeFinite(x, 0), ctx.currentTime);
    p.positionY.setValueAtTime(0, ctx.currentTime);
    p.positionZ.setValueAtTime(safeFinite(y, 0), ctx.currentTime);
    return p;
  }

  private setupContinuousLayers(ctx: AudioContext): void {
    if (!this.compressor || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Deep abyssal pressure rumble (low-passed brown/pink noise)
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this.noiseBuffer;
    rumbleSrc.loop = true;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(105, now);
    rumbleFilter.Q.setValueAtTime(1.2, now);
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.32, now);
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(this.compressor);
    rumbleSrc.start(now);
    this.rumbleGain = rumbleGain;

    // 2. Electric bathysphere thruster hum
    const thrusterOsc = ctx.createOscillator();
    thrusterOsc.type = 'triangle';
    thrusterOsc.frequency.setValueAtTime(58, now);
    const thrusterFilter = ctx.createBiquadFilter();
    thrusterFilter.type = 'lowpass';
    thrusterFilter.frequency.setValueAtTime(190, now);
    const thrusterGain = ctx.createGain();
    thrusterGain.gain.setValueAtTime(0.001, now);
    thrusterOsc.connect(thrusterFilter);
    thrusterFilter.connect(thrusterGain);
    thrusterGain.connect(this.compressor);
    thrusterOsc.start(now);
    this.thrusterOsc = thrusterOsc;
    this.thrusterGain = thrusterGain;

    // 3. Hydrothermal vent bubble hiss (3D HRTF spatialized to nearest vent)
    const ventSrc = ctx.createBufferSource();
    ventSrc.buffer = this.noiseBuffer;
    ventSrc.loop = true;
    const ventBand = ctx.createBiquadFilter();
    ventBand.type = 'bandpass';
    ventBand.frequency.setValueAtTime(920, now);
    ventBand.Q.setValueAtTime(1.4, now);
    const ventGain = ctx.createGain();
    ventGain.gain.setValueAtTime(0.0001, now);
    const ventPanner = this.createHrtfPanner(ctx, 0, 0);
    ventSrc.connect(ventBand);
    ventBand.connect(ventGain);
    ventGain.connect(ventPanner);
    ventPanner.connect(this.compressor);
    ventSrc.start(now);
    this.ventGain = ventGain;
    this.ventPanner = ventPanner;

    // 4. Shortwave radio static & heterodyne carrier for Touchpad Decryption
    const radioSrc = ctx.createBufferSource();
    radioSrc.buffer = this.noiseBuffer;
    radioSrc.loop = true;
    const radioBand = ctx.createBiquadFilter();
    radioBand.type = 'bandpass';
    radioBand.frequency.setValueAtTime(1650, now);
    radioBand.Q.setValueAtTime(2.4, now);
    const radioNoiseGain = ctx.createGain();
    radioNoiseGain.gain.setValueAtTime(0.0001, now);
    radioSrc.connect(radioBand);
    radioBand.connect(radioNoiseGain);
    radioNoiseGain.connect(this.compressor);
    radioSrc.start(now);
    this.radioNoiseGain = radioNoiseGain;

    const radioOsc = ctx.createOscillator();
    radioOsc.type = 'sine';
    radioOsc.frequency.setValueAtTime(840, now);
    const radioOscGain = ctx.createGain();
    radioOscGain.gain.setValueAtTime(0.0001, now);
    radioOsc.connect(radioOscGain);
    radioOscGain.connect(this.compressor);
    radioOsc.start(now);
    this.radioCarrierOsc = radioOsc;
    this.radioCarrierGain = radioOscGain;

    // 5. Emergency bulkhead water rupture hiss
    const breachSrc = ctx.createBufferSource();
    breachSrc.buffer = this.noiseBuffer;
    breachSrc.loop = true;
    const breachHP = ctx.createBiquadFilter();
    breachHP.type = 'highpass';
    breachHP.frequency.setValueAtTime(1850, now);
    const breachHissGain = ctx.createGain();
    breachHissGain.gain.setValueAtTime(0.0001, now);
    breachSrc.connect(breachHP);
    breachHP.connect(breachHissGain);
    breachHissGain.connect(this.compressor);
    breachSrc.start(now);
    this.breachHissGain = breachHissGain;

    // 6. Anomaly-00 sub-bass presence swell (35–68 Hz orbiting in 3D HRTF!)
    const stOsc = ctx.createOscillator();
    stOsc.type = 'sine';
    stOsc.frequency.setValueAtTime(42, now);
    const stGain = ctx.createGain();
    stGain.gain.setValueAtTime(0.0001, now);
    const stPanner = this.createHrtfPanner(ctx, 300, 300);
    stOsc.connect(stGain);
    stGain.connect(stPanner);
    stPanner.connect(this.compressor);
    stOsc.start(now);
    this.stalkerSubOsc = stOsc;
    this.stalkerSubGain = stGain;
    this.stalkerPanner = stPanner;
  }

  public setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    if (this.ctx && this.masterGain && !this.suspendedByPause) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx && this.masterGain) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setPaused(paused: boolean): void {
    this.suspendedByPause = paused;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (paused) {
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.04);
    } else {
      this.resume();
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, 0.05);
    }
  }

  public resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public update(sim: GameSimulation): void {
    if (!this.initialized || !this.ctx || this.suspendedByPause) return;
    if (this.ctx.state === 'suspended') return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Update 3D Binaural Listener to bathysphere position & directional hydrophone orientation
    const listener = ctx.listener;
    const lx = safeFinite(sim.playerX, 0);
    const lz = safeFinite(sim.playerY, 0);
    const fx = Math.cos(safeFinite(sim.hydrophoneAngle, 0));
    const fz = Math.sin(safeFinite(sim.hydrophoneAngle, 0));

    if (listener.positionX) {
      listener.positionX.setTargetAtTime(lx, now, 0.025);
      listener.positionY.setTargetAtTime(0, now, 0.025);
      listener.positionZ.setTargetAtTime(lz, now, 0.025);
      listener.forwardX.setTargetAtTime(fx, now, 0.025);
      listener.forwardY.setTargetAtTime(0, now, 0.025);
      listener.forwardZ.setTargetAtTime(fz, now, 0.025);
      listener.upX.setTargetAtTime(0, now, 0.025);
      listener.upY.setTargetAtTime(1, now, 0.025);
      listener.upZ.setTargetAtTime(0, now, 0.025);
    }

    // 2. Continuous thruster hum pitched smoothly to speed
    const speed = Math.hypot(sim.playerVx, sim.playerVy);
    const speedNorm = clamp(speed / 155, 0, 1);
    if (this.thrusterOsc && this.thrusterGain) {
      const activeNav = sim.appState === 'playing' && sim.playMode === 'NAVIGATION' && !sim.silentRunning;
      const targetFreq = 48 + speedNorm * 66;
      const targetGain = activeNav ? 0.018 + speedNorm * 0.085 : 0.0005;
      this.thrusterOsc.frequency.setTargetAtTime(targetFreq, now, 0.06);
      this.thrusterGain.gain.setTargetAtTime(targetGain, now, 0.08);
    }

    // 3. Nearest hydrothermal vent bubble spatial audio
    if (this.ventGain && this.ventPanner) {
      let nearestVent = sim.world.vents[0];
      let bestDist = Infinity;
      for (let i = 0; i < sim.world.vents.length; i++) {
        const v = sim.world.vents[i];
        const d = Math.hypot(v.x - sim.playerX, v.y - sim.playerY);
        if (d < bestDist) {
          bestDist = d;
          nearestVent = v;
        }
      }
      this.ventPanner.positionX.setTargetAtTime(safeFinite(nearestVent.x, 0), now, 0.05);
      this.ventPanner.positionZ.setTargetAtTime(safeFinite(nearestVent.y, 0), now, 0.05);
      const boost = sim.passiveBoost ? 1.4 : 1.0;
      const prox = clamp(1 - bestDist / 420, 0, 1);
      this.ventGain.gain.setTargetAtTime(
        sim.appState === 'playing' ? prox * prox * 0.28 * boost : 0.0001,
        now,
        0.08
      );
    }

    // 4. Anomaly-00 sub-bass 3D orbiting presence (35..68 Hz)
    if (this.stalkerSubOsc && this.stalkerSubGain && this.stalkerPanner) {
      const st = sim.stalker;
      this.stalkerPanner.positionX.setTargetAtTime(safeFinite(st.x, 0), now, 0.04);
      this.stalkerPanner.positionZ.setTargetAtTime(safeFinite(st.y, 0), now, 0.04);
      const stDist = Math.hypot(st.x - sim.playerX, st.y - sim.playerY);
      const stProx = clamp(1 - stDist / 680, 0, 1);
      const stFreq = 36 + stProx * 26 + Math.sin(sim.time * 1.9) * 4;
      const stAmp = sim.appState === 'playing' ? stProx * stProx * (sim.passiveBoost ? 0.34 : 0.24) : 0.0001;
      this.stalkerSubOsc.frequency.setTargetAtTime(stFreq, now, 0.06);
      this.stalkerSubGain.gain.setTargetAtTime(stAmp, now, 0.08);
    }

    // 5. Shortwave radio static & heterodyne whistle during Touchpad Decryption / Resonator Phase Tune
    if (this.radioNoiseGain && this.radioCarrierOsc && this.radioCarrierGain) {
      const inTune =
        sim.appState === 'playing' &&
        (sim.playMode === 'DECRYPTION' ||
          (sim.playMode === 'RESONATOR' && sim.resonator.phase === 'PHASE_TUNE'));
      if (inTune) {
        const err =
          sim.playMode === 'DECRYPTION'
            ? Math.abs(sim.decryption.tunerPos - sim.decryption.targetFreq)
            : Math.abs(sim.resonator.tunerPos - sim.resonator.targetPhase);
        const coh = clamp(1 - err / 0.2, 0, 1);
        this.radioNoiseGain.gain.setTargetAtTime((1 - coh * 0.85) * 0.16, now, 0.03);
        const heterodyneHz = 480 + err * 2400;
        this.radioCarrierOsc.frequency.setTargetAtTime(clamp(heterodyneHz, 220, 3200), now, 0.025);
        this.radioCarrierGain.gain.setTargetAtTime(0.035 + coh * 0.08, now, 0.03);
      } else {
        this.radioNoiseGain.gain.setTargetAtTime(0.0001, now, 0.05);
        this.radioCarrierGain.gain.setTargetAtTime(0.0001, now, 0.05);
      }
    }

    // 6. Bulkhead rupture water hiss
    if (this.breachHissGain) {
      const target = sim.appState === 'playing' && sim.playMode === 'BREACH'
        ? 0.28 * (1 - sim.breach.clampProgress * 0.75)
        : 0.0001;
      this.breachHissGain.gain.setTargetAtTime(target, now, 0.04);
    }

    // 7. Silent running muffled heartbeat
    if (sim.appState === 'playing' && sim.silentRunning) {
      const cycle = Math.floor(sim.heartbeatPhase / (Math.PI * 2));
      if (cycle !== this.lastHeartbeatCycle) {
        this.lastHeartbeatCycle = cycle;
        this.playHeartbeat(0.18 + sim.threatLevel * 0.04);
      }
    }

    // 8. Random 3D-panned deep hull stress creaks
    if (sim.appState === 'playing' && sim.time >= this.nextCreakTime) {
      this.nextCreakTime = sim.time + 5.5 + Math.random() * 6.5;
      const angle = Math.random() * Math.PI * 2;
      this.playHullCreak(
        sim.playerX + Math.cos(angle) * 65,
        sim.playerY + Math.sin(angle) * 65
      );
    }

    // 9. Process discrete simulation audio events
    for (let i = 0; i < sim.audioEvents.length; i++) {
      this.dispatchEvent(sim.audioEvents[i], sim);
    }
  }

  private dispatchEvent(ev: AudioEvent, sim: GameSimulation): void {
    const x = ev.x ?? sim.playerX;
    const y = ev.y ?? sim.playerY;
    const intensity = clamp(ev.intensity ?? 1, 0.05, 1.2);
    const pitch = clamp(ev.pitch ?? 1, 0.4, 2.5);

    switch (ev.type) {
      case 'sonar_ping':
        this.playSonarPing(1420, 2845, 0.34, 1.35, true);
        break;
      case 'sonar_pulse':
        this.playSonarPing(1280, 2562, 0.14, 0.55, false);
        break;
      case 'sonar_echo':
        this.playSpatialSonarEcho(x, y, 1420 * pitch, intensity * 0.24);
        break;
      case 'resonator_reply':
        this.playResonatorReply(x, y);
        break;
      case 'dock_clunk':
        this.playMetallicThud(110, 0.32, 0.22);
        break;
      case 'tumbler_tick':
        this.playTumblerTick(pitch, intensity * 0.22);
        break;
      case 'tumbler_detent':
        this.playTumblerDetent();
        break;
      case 'pin_chunk':
        this.playPinChunk();
        break;
      case 'overtorque_clang':
        this.playOverTorqueClang(x, y);
        break;
      case 'vault_unseal':
        this.playVaultUnseal();
        break;
      case 'log_decoded':
        this.playHarmonicChime([528, 792, 1056], 0.22);
        break;
      case 'decoy_launch':
        this.playMetallicThud(165, 0.22, 0.14);
        break;
      case 'decoy_ping':
        this.playSpatialSonarEcho(x, y, 1860, 0.22);
        break;
      case 'hull_impact':
        this.playMetallicThud(72, intensity * 0.45, 0.36);
        break;
      case 'breach_alarm':
        this.playBreachAlarm();
        break;
      case 'breach_sealed':
        this.playPinChunk();
        this.playHarmonicChime([396, 594], 0.16);
        break;
      case 'stalker_groan':
        this.playStalkerGroan(x, y, intensity, pitch);
        break;
      case 'seal_open':
        this.playSealOpen(x, y);
        break;
      case 'harmonic_lock':
        this.playHarmonicChime([710 * pitch, 1065 * pitch], 0.2);
        break;
      case 'victory_chord':
        this.playVictoryRevelation();
        break;
      case 'implosion':
        this.playMetallicThud(44, 0.65, 1.1);
        break;
    }
  }

  private playSonarPing(
    f1: number,
    f2: number,
    gainPeak: number,
    decaySec: number,
    sendReverb: boolean
  ): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(f1, now);
    osc2.frequency.setValueAtTime(f2, now); // 2845 Hz micro-detuned overtone

    // Metallic transient ping strike
    const osc3 = ctx.createOscillator();
    osc3.type = 'triangle';
    osc3.frequency.setValueAtTime(f1 * 3.01, now);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(gainPeak * 0.38, now + 0.005);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + decaySec * 0.72);

    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, now);
    g3.gain.linearRampToValueAtTime(gainPeak * 0.25, now + 0.003);
    g3.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);

    g1.connect(this.compressor);
    g2.connect(this.compressor);
    g3.connect(this.compressor);

    if (sendReverb && this.reverbSend) {
      g1.connect(this.reverbSend);
      g2.connect(this.reverbSend);
    }

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + decaySec + 0.05);
    osc2.stop(now + decaySec + 0.05);
    osc3.stop(now + 0.12);
  }

  private playSpatialSonarEcho(x: number, y: number, freq: number, gainPeak: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(clamp(freq, 200, 4500), now);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(clamp(gainPeak, 0.01, 0.35), now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    const panner = this.createHrtfPanner(ctx, x, y);
    osc.connect(lp);
    lp.connect(g);
    g.connect(panner);
    panner.connect(this.compressor);
    if (this.reverbSend) panner.connect(this.reverbSend);

    osc.start(now);
    osc.stop(now + 0.78);
  }

  private playResonatorReply(x: number, y: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Perfect fifth + octave harmonic answer to player's 1420 Hz ping
    const freqs = [710, 1420, 2130, 2840];
    const panner = this.createHrtfPanner(ctx, x, y);
    panner.connect(this.compressor);
    if (this.reverbSend) panner.connect(this.reverbSend);

    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], now + i * 0.04);
      const g = ctx.createGain();
      const amp = i === 0 ? 0.16 : 0.14 / (i * 0.75 + 0.5);
      g.gain.setValueAtTime(0.0001, now + i * 0.04);
      g.gain.linearRampToValueAtTime(amp, now + i * 0.04 + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
      osc.connect(g);
      g.connect(panner);
      osc.start(now + i * 0.04);
      osc.stop(now + 3.3);
    }
  }

  private playTumblerTick(pitch: number, gainPeak: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(clamp(1680 * pitch, 600, 4200), now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.018);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1100, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(clamp(gainPeak, 0.02, 0.3), now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);

    osc.connect(hp);
    hp.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  private playTumblerDetent(): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Hollow brass resonant double-tock
    [0, 0.048].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 740 : 980, now + offset);
      osc.frequency.exponentialRampToValueAtTime(340, now + offset + 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(0.24, now + offset + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.075);
      osc.connect(g);
      g.connect(this.compressor!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.085);
    });
  }

  private playPinChunk(): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Heavy pneumatic bolt lock
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.14);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(640, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  private playOverTorqueClang(x: number, y: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const ratios = [312, 498, 785, 1190];
    const panner = this.createHrtfPanner(ctx, x, y);
    panner.connect(this.compressor);
    if (this.reverbSend) panner.connect(this.reverbSend);

    for (let i = 0; i < ratios.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(ratios[i], now);
      osc.frequency.exponentialRampToValueAtTime(ratios[i] * 0.88, now + 0.65);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.18 / (i + 1), now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
      osc.connect(g);
      g.connect(panner);
      osc.start(now);
      osc.stop(now + 0.78);
    }
  }

  private playVaultUnseal(): void {
    if (!this.ctx || !this.compressor || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200, now);
    bp.frequency.exponentialRampToValueAtTime(480, now + 0.75);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.9);
  }

  private playMetallicThud(baseHz: number, gainPeak: number, decay: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseHz * 1.4, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, baseHz * 0.45), now + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(clamp(gainPeak, 0.05, 0.75), now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
    osc.connect(g);
    g.connect(this.compressor);
    if (this.reverbSend) g.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + decay + 0.05);
  }

  private playBreachAlarm(): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.22;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.setValueAtTime(660, t + 0.09);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.compressor);
      osc.start(t);
      osc.stop(t + 0.2);
    }
  }

  private playStalkerGroan(x: number, y: number, intensity: number, pitch: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const panner = this.createHrtfPanner(ctx, x, y);
    panner.connect(this.compressor);
    if (this.reverbSend) panner.connect(this.reverbSend);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const fStart = 58 * pitch;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.linearRampToValueAtTime(fStart * 0.68, now + 1.8);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(185, now);
    lp.Q.setValueAtTime(4.2, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(clamp(intensity * 0.32, 0.04, 0.36), now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

    osc.connect(lp);
    lp.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 2.3);
  }

  private playSealOpen(x: number, y: number): void {
    this.playMetallicThud(48, 0.45, 1.5);
    this.playResonatorReply(x, y);
  }

  private playHeartbeat(gainPeak: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    [0, 0.18].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 58 : 48, now + offset);
      osc.frequency.exponentialRampToValueAtTime(30, now + offset + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(gainPeak * (i === 0 ? 1 : 0.72), now + offset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.15);
      osc.connect(g);
      g.connect(this.compressor!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    });
  }

  private playHullCreak(x: number, y: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const panner = this.createHrtfPanner(ctx, x, y);
    panner.connect(this.compressor);
    if (this.reverbSend) panner.connect(this.reverbSend);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const base = 180 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base * 0.74, now + 0.45);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(base * 1.4, now);
    bp.Q.setValueAtTime(6, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

    osc.connect(bp);
    bp.connect(g);
    g.connect(panner);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  private playHarmonicChime(freqs: number[], gainPeak: number): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now + i * 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.06);
      g.gain.linearRampToValueAtTime(gainPeak / Math.sqrt(freqs.length), now + i * 0.06 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.06 + 1.15);
      osc.connect(g);
      g.connect(this.compressor);
      if (this.reverbSend) g.connect(this.reverbSend);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 1.2);
    }
  }

  private playVictoryRevelation(): void {
    if (!this.ctx || !this.compressor) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const chord = [177.5, 266.25, 355, 532.5, 710, 1065, 1420];
    for (let i = 0; i < chord.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chord[i], now + i * 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.09);
      g.gain.linearRampToValueAtTime(0.13 / (1 + i * 0.22), now + i * 0.09 + 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 5.2);
      osc.connect(g);
      g.connect(this.compressor);
      if (this.reverbSend) g.connect(this.reverbSend);
      osc.start(now + i * 0.09);
      osc.stop(now + 5.4);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
  }
}
