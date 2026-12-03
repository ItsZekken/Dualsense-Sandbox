import { createTexturedNoiseBuffer, makeOverdriveCurve } from '@shared/audio';
import { safeFinite as finite } from '@shared/math';
import type { ChassisSpec, VehiclePhysicsState } from '../types/motorsport';

/**
 * Generates a short dense concrete tunnel acoustic impulse response for ConvolverNode.
 */
function createConcreteTunnelIR(ctx: AudioContext): AudioBuffer {
  const duration = 0.38;
  const length = Math.floor(ctx.sampleRate * duration);
  const ir = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = ir.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length;
    const decay = Math.pow(1 - t, 2.2);
    const early =
      i === Math.floor(ctx.sampleRate * 0.018) ||
      i === Math.floor(ctx.sampleRate * 0.041) ||
      i === Math.floor(ctx.sampleRate * 0.067)
        ? 0.85
        : 0;
    const noise = (Math.random() * 2 - 1) * decay;
    lp += (noise - lp) * 0.34;
    data[i] = (lp * 0.85 + early * 0.5) * 0.78;
  }
  return ir;
}

/**
 * Studio-Grade 100% Procedural Motorsport Web Audio Engine.
 * Zero external audio assets; smooth setTargetAtTime ramps; master compressor; NaN guards.
 */
export class MotorsportAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private tunnelSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Engine multi-harmonic voice
  private oscFund: OscillatorNode | null = null;
  private oscHarm2: OscillatorNode | null = null;
  private oscHarm3: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private gainHarm2: GainNode | null = null;
  private gainHarm3: GainNode | null = null;
  private gainSub: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Turbo spool voice
  private turboFilter: BiquadFilterNode | null = null;
  private turboGain: GainNode | null = null;

  // Dual tire slip voices (scrub + singing howl)
  private tireFilter1: BiquadFilterNode | null = null;
  private tireFilter2: BiquadFilterNode | null = null;
  private tireGain1: GainNode | null = null;
  private tireGain2: GainNode | null = null;

  // Gravel spray & wet roar continuous foley
  private gravelFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private waterGain: GainNode | null = null;

  private muted = false;
  private running = false;
  private resumeInFlight = false;
  private currentChassisId = '';
  private lastBovPulseTime = 0;

  public isRunning(): boolean {
    return this.running;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, now, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public suspend(): void {
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  public resume(): void {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended' && !this.resumeInFlight) {
      this.resumeInFlight = true;
      void this.ctx
        .resume()
        .catch(() => {})
        .finally(() => {
          this.resumeInFlight = false;
        });
    }
    if (this.masterGain && !this.muted) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(0.72, now, 0.06);
    }
  }

  public unlockAndStart(chassis: ChassisSpec): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.buildGraph(this.ctx, chassis);
        this.running = true;
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended' || (this.masterGain && !this.muted && this.masterGain.gain.value < 0.1)) {
      this.resume();
    }
  }

  private compressor: DynamicsCompressorNode | null = null;
  private tunnelReverbReady = false;

  private ensureTunnelReverb(): void {
    if (this.tunnelReverbReady || !this.ctx || !this.tunnelSend || !this.compressor) return;
    this.tunnelReverbReady = true;
    const convolver = this.ctx.createConvolver();
    convolver.buffer = createConcreteTunnelIR(this.ctx);
    const tunnelEq = this.ctx.createBiquadFilter();
    tunnelEq.type = 'bandpass';
    tunnelEq.frequency.value = 820;
    tunnelEq.Q.value = 0.55;
    this.tunnelSend.connect(convolver);
    convolver.connect(tunnelEq);
    tunnelEq.connect(this.compressor);
  }

  private buildGraph(ctx: AudioContext, chassis: ChassisSpec): void {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 5.5;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.14;
    this.compressor = compressor;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : 0.72;
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.92;
    dryBus.connect(compressor);
    this.dryBus = dryBus;

    // Concrete Tunnel Send (ConvolverNode instantiated lazily on tunnel entry)
    const tunnelSend = ctx.createGain();
    tunnelSend.gain.value = 0.0;
    this.tunnelSend = tunnelSend;

    // --- Engine Multi-Harmonic Synth ---
    const engineMixer = ctx.createGain();
    engineMixer.gain.value = 0.42;

    const oscFund = ctx.createOscillator();
    oscFund.type = 'sawtooth';
    oscFund.frequency.value = 60;

    const oscHarm2 = ctx.createOscillator();
    oscHarm2.type = 'triangle';
    oscHarm2.frequency.value = 120;
    const gainHarm2 = ctx.createGain();
    gainHarm2.gain.value = chassis.synth.harmonic2;

    const oscHarm3 = ctx.createOscillator();
    oscHarm3.type = 'sawtooth';
    oscHarm3.frequency.value = 180;
    const gainHarm3 = ctx.createGain();
    gainHarm3.gain.value = chassis.synth.harmonic3;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = 30;
    const gainSub = ctx.createGain();
    gainSub.gain.value = chassis.synth.subGain;

    oscFund.connect(engineMixer);
    oscHarm2.connect(gainHarm2);
    gainHarm2.connect(engineMixer);
    oscHarm3.connect(gainHarm3);
    gainHarm3.connect(engineMixer);
    oscSub.connect(gainSub);
    gainSub.connect(engineMixer);

    const engineShaper = ctx.createWaveShaper();
    engineShaper.curve = makeOverdriveCurve(chassis.synth.distortion);
    engineShaper.oversample = 'none';

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = chassis.synth.filterBaseHz;
    engineFilter.Q.value = 2.4;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.0001;

    engineMixer.connect(engineShaper);
    engineShaper.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(dryBus);
    engineGain.connect(tunnelSend);

    oscFund.start();
    oscHarm2.start();
    oscHarm3.start();
    oscSub.start();

    this.oscFund = oscFund;
    this.oscHarm2 = oscHarm2;
    this.oscHarm3 = oscHarm3;
    this.oscSub = oscSub;
    this.gainHarm2 = gainHarm2;
    this.gainHarm3 = gainHarm3;
    this.gainSub = gainSub;
    this.engineShaper = engineShaper;
    this.engineFilter = engineFilter;
    this.engineGain = engineGain;
    this.currentChassisId = chassis.id;

    // Shared stereo noise source for Turbo, Tires, Gravel, Water
    const noiseBuf = createTexturedNoiseBuffer(ctx, 2.5);
    this.noiseBuffer = noiseBuf;

    const startNoiseLoop = () => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      src.start();
      return src;
    };

    // --- Turbo Spool Whistle ---
    const turboSrc = startNoiseLoop();
    const turboFilter = ctx.createBiquadFilter();
    turboFilter.type = 'bandpass';
    turboFilter.frequency.value = 2400;
    turboFilter.Q.value = 14;
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0.0001;
    turboSrc.connect(turboFilter);
    turboFilter.connect(turboGain);
    turboGain.connect(dryBus);
    turboGain.connect(tunnelSend);
    this.turboFilter = turboFilter;
    this.turboGain = turboGain;

    // --- Dual Bandpass Tire Scrub & Howl ---
    const tireSrc = startNoiseLoop();
    const tireFilter1 = ctx.createBiquadFilter();
    tireFilter1.type = 'bandpass';
    tireFilter1.frequency.value = 980;
    tireFilter1.Q.value = 4.5;
    const tireGain1 = ctx.createGain();
    tireGain1.gain.value = 0.0001;

    const tireFilter2 = ctx.createBiquadFilter();
    tireFilter2.type = 'bandpass';
    tireFilter2.frequency.value = 2150;
    tireFilter2.Q.value = 7.5;
    const tireGain2 = ctx.createGain();
    tireGain2.gain.value = 0.0001;

    tireSrc.connect(tireFilter1);
    tireFilter1.connect(tireGain1);
    tireGain1.connect(dryBus);
    tireGain1.connect(tunnelSend);

    tireSrc.connect(tireFilter2);
    tireFilter2.connect(tireGain2);
    tireGain2.connect(dryBus);
    tireGain2.connect(tunnelSend);

    this.tireFilter1 = tireFilter1;
    this.tireFilter2 = tireFilter2;
    this.tireGain1 = tireGain1;
    this.tireGain2 = tireGain2;

    // --- Gravel Stone Spray ---
    const gravelSrc = startNoiseLoop();
    const gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'bandpass';
    gravelFilter.frequency.value = 1850;
    gravelFilter.Q.value = 1.4;
    const gravelGain = ctx.createGain();
    gravelGain.gain.value = 0.0001;
    gravelSrc.connect(gravelFilter);
    gravelFilter.connect(gravelGain);
    gravelGain.connect(dryBus);
    this.gravelFilter = gravelFilter;
    this.gravelGain = gravelGain;

    // --- Wet Asphalt & Puddle Roar ---
    const waterSrc = startNoiseLoop();
    const waterFilter = ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.value = 780;
    waterFilter.Q.value = 0.85;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.0001;
    waterSrc.connect(waterFilter);
    waterFilter.connect(waterGain);
    waterGain.connect(dryBus);
    waterGain.connect(tunnelSend);
    this.waterFilter = waterFilter;
    this.waterGain = waterGain;
  }

  public applyChassisVoice(chassis: ChassisSpec): void {
    if (!this.ctx || !this.engineShaper || !this.gainHarm2 || !this.gainHarm3 || !this.gainSub) {
      return;
    }
    if (this.currentChassisId === chassis.id) return;
    this.currentChassisId = chassis.id;

    const now = this.ctx.currentTime;
    this.engineShaper.curve = makeOverdriveCurve(chassis.synth.distortion);
    this.gainHarm2.gain.setTargetAtTime(chassis.synth.harmonic2, now, 0.05);
    this.gainHarm3.gain.setTargetAtTime(chassis.synth.harmonic3, now, 0.05);
    this.gainSub.gain.setTargetAtTime(chassis.synth.subGain, now, 0.05);
  }

  public update(
    state: VehiclePhysicsState,
    chassis: ChassisSpec,
    events: {
      curbThumpLeft: boolean;
      curbThumpRight: boolean;
      woodClatter: boolean;
      puddleSplash: boolean;
      gearChanged: 'up' | 'down' | null;
    }
  ): void {
    if (!this.running || !this.ctx || this.ctx.state !== 'running') return;
    this.applyChassisVoice(chassis);

    const now = this.ctx.currentTime;
    const rpm = Math.max(600, finite(state.rpm, 1000));
    const rpmRatio = Math.max(0, Math.min(1, finite(state.rpmRatio, 0)));
    const throttle = Math.max(0, Math.min(1, finite(state.throttleApplied, 0)));
    const speedNorm = Math.max(0, Math.min(1, finite(state.speedKmh, 0) / 180));

    // 1. Multi-harmonic engine firing frequency
    const firingHz = Math.max(26, (rpm / 60) * (chassis.synth.cylinders / 2));
    this.oscFund?.frequency.setTargetAtTime(firingHz, now, 0.025);
    this.oscHarm2?.frequency.setTargetAtTime(firingHz * 2.003, now, 0.025);
    this.oscHarm3?.frequency.setTargetAtTime(firingHz * 3.01, now, 0.025);
    this.oscSub?.frequency.setTargetAtTime(firingHz * 0.5, now, 0.025);

    const filterHz =
      chassis.synth.filterBaseHz +
      chassis.synth.filterSpanHz * (0.25 + 0.75 * throttle) * (0.35 + 0.65 * rpmRatio);
    this.engineFilter?.frequency.setTargetAtTime(Math.min(7200, finite(filterHz, 500)), now, 0.035);

    const cutDuck = state.shiftCutTimer > 0 ? 0.45 : 1.0;
    const targetEngineGain = (0.14 + throttle * 0.19 + rpmRatio * 0.14) * cutDuck;
    this.engineGain?.gain.setTargetAtTime(finite(targetEngineGain, 0.14), now, 0.03);

    // 2. Tunnel Acoustics Convolver Wet Swell (instantiated lazily on first tunnel entry)
    const tunnelWet = Math.max(0, Math.min(1, finite(state.tunnelMix, 0))) * 0.92;
    if (tunnelWet > 0.02) {
      this.ensureTunnelReverb();
    }
    this.tunnelSend?.gain.setTargetAtTime(tunnelWet, now, 0.08);
    this.dryBus?.gain.setTargetAtTime(0.92 - tunnelWet * 0.24, now, 0.08);

    // 3. Turbo Spool Whistle + Lift-Off Wastegate Flutter ("stututu")
    if (chassis.hasTurbo && this.turboFilter && this.turboGain) {
      const boostNorm = Math.max(0, Math.min(1, state.boostBar / Math.max(0.5, chassis.maxBoostBar)));
      this.turboFilter.frequency.setTargetAtTime(2100 + boostNorm * 3100, now, 0.04);
      this.turboGain.gain.setTargetAtTime(boostNorm * 0.16 * (0.3 + 0.7 * throttle), now, 0.04);

      if (state.bovFlutterTimer > 0.05 && now - this.lastBovPulseTime > 0.075) {
        this.lastBovPulseTime = now;
        this.triggerBovPulse(state.bovFlutterTimer / 0.58);
      }
    } else if (this.turboGain) {
      this.turboGain.gain.setTargetAtTime(0.0001, now, 0.05);
    }

    // 4. Dual-Bandpass Tire Scrub -> Chirp -> Singing Howl
    const slipCombined = Math.max(
      finite(state.rearSlipRatio, 0),
      finite(state.frontSlipRatio, 0) * 0.9
    );
    const onTarmacLike =
      state.surface === 'tarmac' ||
      state.surface === 'tunnel' ||
      state.surface === 'curb' ||
      state.surface === 'wet';
    const tireActive = onTarmacLike && state.speedKmh > 14 && slipCombined > 0.16;
    const slipStrength = tireActive ? Math.min(1, (slipCombined - 0.16) / 0.65) : 0;
    const wetPitchShift = state.surface === 'wet' ? 1.24 : 1.0;

    this.tireFilter1?.frequency.setTargetAtTime((820 + slipStrength * 520) * wetPitchShift, now, 0.03);
    this.tireGain1?.gain.setTargetAtTime(slipStrength * 0.24 * (state.surface === 'wet' ? 0.65 : 1), now, 0.03);
    this.tireFilter2?.frequency.setTargetAtTime((1850 + slipStrength * 950) * wetPitchShift, now, 0.03);
    this.tireGain2?.gain.setTargetAtTime(
      Math.max(0, slipStrength - 0.22) * 0.19 * (state.surface === 'wet' ? 0.5 : 1),
      now,
      0.03
    );

    // 5. Gravel Spray & Wet Roar
    const isGravel = state.surface === 'gravel';
    const gravelLvl = isGravel ? Math.min(1, speedNorm * 0.7 + slipCombined * 0.55) * 0.32 : 0.0001;
    this.gravelFilter?.frequency.setTargetAtTime(1400 + speedNorm * 1600, now, 0.04);
    this.gravelGain?.gain.setTargetAtTime(gravelLvl, now, 0.04);

    const isWet = state.surface === 'wet' || state.surface === 'puddle';
    const waterLvl = isWet
      ? Math.min(1, speedNorm * 0.75 + state.hydroplaning * 0.85) * 0.36
      : 0.0001;
    this.waterFilter?.frequency.setTargetAtTime(620 + speedNorm * 950 + state.hydroplaning * 650, now, 0.04);
    this.waterGain?.gain.setTargetAtTime(waterLvl, now, 0.04);

    // 6. One-shot transients: Binaural L/R Curbs, Wood Planks, Gear Clunk, Exhaust Pops, Puddle Splash
    if (events.curbThumpLeft) this.triggerSurfaceThump(-0.78, 128 + speedNorm * 65, 0.24);
    if (events.curbThumpRight) this.triggerSurfaceThump(0.78, 128 + speedNorm * 65, 0.24);
    if (events.woodClatter) {
      const pan = Math.sin(state.woodPhase * 3.1) * 0.35;
      this.triggerWoodPlankClatter(pan, 195 + speedNorm * 90);
    }
    if (events.puddleSplash) this.triggerPuddleSplash();
    if (events.gearChanged) this.triggerShiftClunk(events.gearChanged);
    if (state.exhaustPopImpulse > 0.78) this.triggerExhaustPop();
  }

  private triggerSurfaceThump(pan: number, freq: number, volume: number): void {
    if (!this.ctx || !this.dryBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(finite(freq, 140), now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.055);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    panner.pan.value = Math.max(-1, Math.min(1, pan));

    osc.connect(gain);
    gain.connect(panner);
    panner.connect(this.dryBus);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  private triggerWoodPlankClatter(pan: number, freq: number): void {
    if (!this.ctx || !this.dryBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();

    osc.type = 'square';
    osc.frequency.setValueAtTime(finite(freq, 220), now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.045);

    bp.type = 'bandpass';
    bp.frequency.value = 390;
    bp.Q.value = 3.2;

    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    panner.pan.value = Math.max(-1, Math.min(1, pan));

    osc.connect(bp);
    bp.connect(gain);
    gain.connect(panner);
    panner.connect(this.dryBus);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private triggerBovPulse(intensity: number): void {
    if (!this.ctx || !this.dryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200 + intensity * 1400, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.065);
    bp.Q.value = 8.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22 * Math.max(0.25, intensity), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.068);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.dryBus);
    if (this.tunnelSend) gain.connect(this.tunnelSend);
    src.start(now, Math.random() * 1.2, 0.075);
  }

  private triggerShiftClunk(dir: 'up' | 'down'): void {
    if (!this.ctx || !this.dryBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(dir === 'up' ? 145 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.06);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.dryBus);
    if (this.tunnelSend) gain.connect(this.tunnelSend);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  private triggerExhaustPop(): void {
    if (!this.ctx || !this.dryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340 + Math.random() * 180;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.dryBus);
    if (this.tunnelSend) gain.connect(this.tunnelSend);
    src.start(now, Math.random() * 1.5, 0.06);
  }

  private triggerPuddleSplash(): void {
    if (!this.ctx || !this.dryBus || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(480, now + 0.28);
    bp.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.dryBus);
    src.start(now, Math.random() * 1.0, 0.32);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.running = false;
    }
  }
}
