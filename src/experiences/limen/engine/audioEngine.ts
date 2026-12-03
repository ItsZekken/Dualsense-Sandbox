import { createMulberry32Signed, makeTanhSoftClipCurve } from '@shared/audio';
import { clamp, midiToFreq, safeFinite } from './harmonicEngine';
import type { ActiveHarmony, AudioMetrics, SingularityState, WorldConfig } from './types';

interface ChordVoice {
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  osc2Gain: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

interface DroneVoice {
  osc: OscillatorNode;
  oscOct: OscillatorNode;
  gain: GainNode;
}

/**
 * Generates a lush 7-second stereo algorithmic shimmer reverb impulse response.
 * Combines warm low-mid bloom, smooth exponential decay, subtle upper harmonic air,
 * and stereo decorrelation with zero external audio files.
 */
function createShimmerImpulseResponse(ctx: AudioContext, durationSec = 7.0): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lpState = 0;
    let lpWarm = 0;
    const phaseOffset = ch === 0 ? 0 : 1.73;
    const nextRand = createMulberry32Signed(ch === 0 ? 0x9e3779b9 : 0x85ebca6b);

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const norm = t / durationSec;

      // Smooth fade-in attack over first 28ms to avoid harsh early slap
      const preEnv = t < 0.028 ? t / 0.028 : 1;
      // Dual-slope decay: lush body + long airy cathedral tail
      const decay = 0.65 * Math.exp(-t * 0.72) + 0.35 * Math.exp(-t * 0.34);
      const white = nextRand();

      // Dynamic lowpass darkening over tail while keeping gentle crystalline air
      const cutoffAlpha = 0.04 + 0.24 * Math.exp(-t * 0.55);
      lpState += cutoffAlpha * (white - lpState);
      lpWarm += 0.035 * (white - lpWarm);

      // Subtle crystalline shimmer modulation (harmonic overtone glints)
      const shimmerMod =
        0.09 *
        Math.exp(-t * 0.45) *
        Math.sin(2 * Math.PI * (523.25 * (ch === 0 ? 1 : 1.003)) * t + phaseOffset) *
        (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.35 * t + ch));

      const tailFade = norm > 0.92 ? (1 - norm) / 0.08 : 1;
      data[i] = preEnv * tailFade * (lpState * decay * 0.52 + lpWarm * decay * 0.38 + shimmerMod * 0.14);
    }
  }

  return buffer;
}

export class LimenAudioEngine {
  private ctx: AudioContext | null = null;
  private initialized = false;
  private isMuted = false;
  private masterVolume = 0.78;

  // Main voice pool (5 harmonic chord voices + 1 sub voice + 3 frozen drone voices)
  private voices: ChordVoice[] = [];
  private subOsc: OscillatorNode | null = null;
  private subFilter: BiquadFilterNode | null = null;
  private subGainNode: GainNode | null = null;
  private droneVoices: DroneVoice[] = [];
  private droneMasterGain: GainNode | null = null;
  private droneActive = false;

  // Spatialization & FX chain
  private voiceSumBus: GainNode | null = null;
  private spatialPanner: PannerNode | null = null;
  private shaperPreGain: GainNode | null = null;
  private waveShaper: WaveShaperNode | null = null;
  private shaperPostGain: GainNode | null = null;
  private dryGain: GainNode | null = null;

  // Stereo Ping-Pong Tape Delay
  private delaySendGain: GainNode | null = null;
  private delayNodeL: DelayNode | null = null;
  private delayNodeR: DelayNode | null = null;
  private delayFbL: GainNode | null = null;
  private delayFbR: GainNode | null = null;
  private delayFilterL: BiquadFilterNode | null = null;
  private delayFilterR: BiquadFilterNode | null = null;
  private wowLfo: OscillatorNode | null = null;
  private wowDepthL: GainNode | null = null;
  private wowDepthR: GainNode | null = null;

  // Algorithmic 7s Stereo Shimmer Reverb
  private reverbSendGain: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private reverbReturnGain: GainNode | null = null;

  // Master safety & Analysis
  private masterGain: GainNode | null = null;
  private analyserMix: AnalyserNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;

  // Pre-allocated typed arrays (zero per-frame allocations)
  public readonly fftData = new Uint8Array(128);
  public readonly scopeLeft = new Float32Array(256);
  public readonly scopeRight = new Float32Array(256);
  private prevRms = 0;

  // Arpeggiator & musical scheduling state
  private arpAccumSec = 0;
  private arpStepIdx = 0;
  private lastTouchNote = -1;
  private lastTouchPluckTime = 0;
  private currentWorldId = -1;
  private activePlucks = 0;
  private readonly maxActivePlucks = 12;

  public async init(): Promise<void> {
    if (this.initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // Master Safety Chain: Compressor -> Safety Soft Ceiling -> Master Gain -> Analysers -> Destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(4.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.18, ctx.currentTime);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2.0, ctx.currentTime);
    limiter.knee.setValueAtTime(2, ctx.currentTime);
    limiter.ratio.setValueAtTime(20, ctx.currentTime);
    limiter.attack.setValueAtTime(0.002, ctx.currentTime);
    limiter.release.setValueAtTime(0.08, ctx.currentTime);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.masterGain.gain.setTargetAtTime(this.isMuted ? 0.0001 : this.masterVolume, ctx.currentTime, 0.12);

    // Stereo Analysis split for Lissajous scope & FFT
    this.analyserMix = ctx.createAnalyser();
    this.analyserMix.fftSize = 256;
    this.analyserMix.smoothingTimeConstant = 0.78;

    const splitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserL.fftSize = 512;
    this.analyserL.smoothingTimeConstant = 0.6;
    this.analyserR = ctx.createAnalyser();
    this.analyserR.fftSize = 512;
    this.analyserR.smoothingTimeConstant = 0.6;

    compressor.connect(limiter);
    limiter.connect(this.masterGain);
    this.masterGain.connect(this.analyserMix);
    this.masterGain.connect(splitter);
    splitter.connect(this.analyserL, 0);
    splitter.connect(this.analyserR, 1);
    this.masterGain.connect(ctx.destination);

    // Voice Sum -> Analog Saturation -> 3D Binaural HRTF Panner
    this.voiceSumBus = ctx.createGain();
    this.voiceSumBus.gain.setValueAtTime(0.62, ctx.currentTime);

    this.shaperPreGain = ctx.createGain();
    this.shaperPreGain.gain.setValueAtTime(1.0, ctx.currentTime);

    this.waveShaper = ctx.createWaveShaper();
    this.waveShaper.curve = makeTanhSoftClipCurve(2.0);
    this.waveShaper.oversample = 'none';

    this.shaperPostGain = ctx.createGain();
    this.shaperPostGain.gain.setValueAtTime(0.85, ctx.currentTime);

    this.spatialPanner = ctx.createPanner();
    this.spatialPanner.panningModel = 'HRTF';
    this.spatialPanner.distanceModel = 'inverse';
    this.spatialPanner.refDistance = 1.0;
    this.spatialPanner.maxDistance = 20.0;
    this.spatialPanner.rolloffFactor = 0.75;
    this.spatialPanner.positionX.setValueAtTime(0, ctx.currentTime);
    this.spatialPanner.positionY.setValueAtTime(0.15, ctx.currentTime);
    this.spatialPanner.positionZ.setValueAtTime(-1.8, ctx.currentTime);

    // Listener orientation
    if (ctx.listener.positionX) {
      ctx.listener.positionX.setValueAtTime(0, ctx.currentTime);
      ctx.listener.positionY.setValueAtTime(0, ctx.currentTime);
      ctx.listener.positionZ.setValueAtTime(0, ctx.currentTime);
      ctx.listener.forwardX.setValueAtTime(0, ctx.currentTime);
      ctx.listener.forwardY.setValueAtTime(0, ctx.currentTime);
      ctx.listener.forwardZ.setValueAtTime(-1, ctx.currentTime);
      ctx.listener.upX.setValueAtTime(0, ctx.currentTime);
      ctx.listener.upY.setValueAtTime(1, ctx.currentTime);
      ctx.listener.upZ.setValueAtTime(0, ctx.currentTime);
    }

    this.dryGain = ctx.createGain();
    this.dryGain.gain.setValueAtTime(0.74, ctx.currentTime);

    this.voiceSumBus.connect(this.shaperPreGain);
    this.shaperPreGain.connect(this.waveShaper);
    this.waveShaper.connect(this.shaperPostGain);
    this.shaperPostGain.connect(this.spatialPanner);
    this.spatialPanner.connect(this.dryGain);
    this.dryGain.connect(compressor);

    // Stereo Ping-Pong Tape Delay with LFO Wow/Flutter
    this.delaySendGain = ctx.createGain();
    this.delaySendGain.gain.setValueAtTime(0.28, ctx.currentTime);

    this.delayNodeL = ctx.createDelay(2.0);
    this.delayNodeR = ctx.createDelay(2.0);
    this.delayNodeL.delayTime.setValueAtTime(0.375, ctx.currentTime);
    this.delayNodeR.delayTime.setValueAtTime(0.5625, ctx.currentTime);

    this.delayFilterL = ctx.createBiquadFilter();
    this.delayFilterL.type = 'lowpass';
    this.delayFilterL.frequency.setValueAtTime(2400, ctx.currentTime);

    this.delayFilterR = ctx.createBiquadFilter();
    this.delayFilterR.type = 'lowpass';
    this.delayFilterR.frequency.setValueAtTime(2100, ctx.currentTime);

    this.delayFbL = ctx.createGain();
    this.delayFbL.gain.setValueAtTime(0.42, ctx.currentTime);
    this.delayFbR = ctx.createGain();
    this.delayFbR.gain.setValueAtTime(0.42, ctx.currentTime);

    const delayPanL = ctx.createStereoPanner();
    delayPanL.pan.setValueAtTime(-0.78, ctx.currentTime);
    const delayPanR = ctx.createStereoPanner();
    delayPanR.pan.setValueAtTime(0.78, ctx.currentTime);

    // Wow/flutter LFO modulating delay times
    this.wowLfo = ctx.createOscillator();
    this.wowLfo.type = 'sine';
    this.wowLfo.frequency.setValueAtTime(0.42, ctx.currentTime);
    this.wowDepthL = ctx.createGain();
    this.wowDepthL.gain.setValueAtTime(0.0014, ctx.currentTime);
    this.wowDepthR = ctx.createGain();
    this.wowDepthR.gain.setValueAtTime(-0.0018, ctx.currentTime);
    this.wowLfo.connect(this.wowDepthL);
    this.wowLfo.connect(this.wowDepthR);
    this.wowDepthL.connect(this.delayNodeL.delayTime);
    this.wowDepthR.connect(this.delayNodeR.delayTime);
    this.wowLfo.start();

    this.spatialPanner.connect(this.delaySendGain);
    this.delaySendGain.connect(this.delayNodeL);
    this.delayNodeL.connect(this.delayFilterL);
    this.delayFilterL.connect(delayPanL);
    delayPanL.connect(compressor);
    // Cross-feed L -> R -> L
    this.delayFilterL.connect(this.delayFbL);
    this.delayFbL.connect(this.delayNodeR);
    this.delayNodeR.connect(this.delayFilterR);
    this.delayFilterR.connect(delayPanR);
    delayPanR.connect(compressor);
    this.delayFilterR.connect(this.delayFbR);
    this.delayFbR.connect(this.delayNodeL);

    // 7-Second Algorithmic Stereo Shimmer Reverb
    this.reverbSendGain = ctx.createGain();
    this.reverbSendGain.gain.setValueAtTime(0.48, ctx.currentTime);
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = createShimmerImpulseResponse(ctx, 7.0);
    this.reverbReturnGain = ctx.createGain();
    this.reverbReturnGain.gain.setValueAtTime(0.75, ctx.currentTime);

    this.spatialPanner.connect(this.reverbSendGain);
    this.delayFilterL.connect(this.reverbSendGain);
    this.delayFilterR.connect(this.reverbSendGain);
    this.reverbSendGain.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbReturnGain);
    this.reverbReturnGain.connect(compressor);

    // Allocate 5 polyphonic hybrid chord voices
    this.voices = [];
    for (let i = 0; i < 5; i++) {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const osc2Gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sawtooth';
      osc2.detune.setValueAtTime(6.5, ctx.currentTime);
      osc2Gain.gain.setValueAtTime(0.32, ctx.currentTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(920, ctx.currentTime);
      filter.Q.setValueAtTime(1.5, ctx.currentTime);

      gain.gain.setValueAtTime(0.0001, ctx.currentTime);

      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(gain);
      gain.connect(this.voiceSumBus);

      osc1.start();
      osc2.start();

      this.voices.push({ osc1, osc2, osc2Gain, filter, gain });
    }

    // Dedicated Pure Sub-Bass Foundation (bypasses HRTF panner to stay rock-solid centered in headphones)
    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'sine';
    this.subFilter = ctx.createBiquadFilter();
    this.subFilter.type = 'lowpass';
    this.subFilter.frequency.setValueAtTime(160, ctx.currentTime);
    this.subGainNode = ctx.createGain();
    this.subGainNode.gain.setValueAtTime(0.0001, ctx.currentTime);

    this.subOsc.connect(this.subFilter);
    this.subFilter.connect(this.subGainNode);
    this.subGainNode.connect(compressor);
    this.subOsc.start();

    // Touchpad Ambient Drone Layer (3 voices)
    this.droneMasterGain = ctx.createGain();
    this.droneMasterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.droneMasterGain.connect(this.reverbSendGain);
    this.droneMasterGain.connect(this.dryGain);

    this.droneVoices = [];
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const oscOct = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      oscOct.type = 'triangle';
      oscOct.detune.setValueAtTime(i % 2 === 0 ? 4.5 : -4.5, ctx.currentTime);
      gain.gain.setValueAtTime(0.11, ctx.currentTime);

      const octAtten = ctx.createGain();
      octAtten.gain.setValueAtTime(0.3, ctx.currentTime);

      osc.connect(gain);
      oscOct.connect(octAtten);
      octAtten.connect(gain);
      gain.connect(this.droneMasterGain);

      osc.start();
      oscOct.start();
      this.droneVoices.push({ osc, oscOct, gain });
    }

    this.initialized = true;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
  }

  public isReady(): boolean {
    return this.initialized && this.ctx !== null;
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.ctx && this.masterGain) {
      const target = muted ? 0.0001 : clamp(this.masterVolume, 0.0001, 1);
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = clamp(vol, 0, 1);
    if (this.ctx && this.masterGain && !this.isMuted) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.masterVolume), this.ctx.currentTime, 0.04);
    }
  }

  public toggleDrone(harmony: ActiveHarmony): boolean {
    this.droneActive = !this.droneActive;
    if (!this.ctx || !this.droneMasterGain) return this.droneActive;

    const now = this.ctx.currentTime;
    if (this.droneActive) {
      // Lock 3 signature pitches from active chord (root, 5th/color, 9th)
      const pick = [
        harmony.midiNotes[0] ?? 43,
        harmony.midiNotes[2] ?? 50,
        harmony.midiNotes[4] ?? 57,
      ];
      for (let i = 0; i < this.droneVoices.length; i++) {
        const freq = safeFinite(midiToFreq(pick[i]), 220);
        this.droneVoices[i].osc.frequency.setTargetAtTime(freq, now, 0.12);
        this.droneVoices[i].oscOct.frequency.setTargetAtTime(freq * 2, now, 0.12);
      }
      this.droneMasterGain.gain.setTargetAtTime(0.42, now, 0.55);
    } else {
      this.droneMasterGain.gain.setTargetAtTime(0.0001, now, 0.65);
    }
    return this.droneActive;
  }

  public isDroneActive(): boolean {
    return this.droneActive;
  }

  /**
   * Triggers a crisp crystalline FM / plucked harmonic overtone note.
   * Used for arpeggiator cascades, touchpad ribbon glides, and upper-octave shimmer bursts.
   */
  public triggerPluck(
    midi: number,
    velocity: number,
    world: WorldConfig,
    pan = 0,
    shimmerBoost = 0
  ): void {
    if (!this.ctx || !this.spatialPanner || !this.reverbSendGain || !this.delaySendGain) return;
    if (this.ctx.state !== 'running') return;
    if (this.activePlucks >= this.maxActivePlucks) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freq = clamp(midiToFreq(midi), 60, 7200);
    const vel = clamp(velocity, 0.02, 1.0);
    this.activePlucks++;

    // Carrier + FM overtone modulator for glassy bell/plucked acoustics
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const panner = ctx.createStereoPanner();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    mod.type = 'sine';
    const fmRatio = safeFinite(world.pluckFmRatio, 2.0);
    mod.frequency.setValueAtTime(freq * fmRatio, now);
    modGain.gain.setValueAtTime(freq * (0.45 + shimmerBoost * 0.9) * vel, now);
    modGain.gain.exponentialRampToValueAtTime(0.5, now + 0.32);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(clamp(freq * (3.2 + shimmerBoost * 3.5), 400, 14000), now);
    filter.frequency.exponentialRampToValueAtTime(clamp(freq * 1.4, 240, 4800), now + 0.75);

    const decaySec = clamp(0.45 + world.releaseSec * 0.35 + shimmerBoost * 0.65, 0.35, 2.2);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(vel * 0.19, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    panner.pan.setValueAtTime(clamp(pan, -0.95, 0.95), now);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(filter);
    filter.connect(env);
    env.connect(panner);
    panner.connect(this.spatialPanner);
    panner.connect(this.reverbSendGain);
    panner.connect(this.delaySendGain);

    carrier.onended = () => {
      this.activePlucks = Math.max(0, this.activePlucks - 1);
      try {
        carrier.disconnect();
        mod.disconnect();
        modGain.disconnect();
        filter.disconnect();
        env.disconnect();
        panner.disconnect();
      } catch {
        // Already disconnected
      }
    };

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + decaySec + 0.05);
    mod.stop(now + decaySec + 0.05);
  }

  /**
   * Triggers a resonant glassy chime / gong Harmonic Bloom burst (on Gyro flick or `G`).
   */
  public triggerHarmonicBloom(harmony: ActiveHarmony, world: WorldConfig): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ext = harmony.extensions;
    for (let i = 0; i < Math.min(5, ext.length); i++) {
      const pc = ext[i];
      const midi = 72 + (i % 2) * 12 + (((pc % 12) + 12) % 12);
      const pan = (i / 4) * 1.6 - 0.8;
      this.triggerPluck(midi, 0.72 - i * 0.08, world, pan, 0.85);
    }
    // Deep gong overtone resonance
    const bassMidi = (harmony.midiNotes[0] ?? 43) + 12;
    this.triggerPluck(bassMidi, 0.85, world, 0, 0.5);
  }

  /**
   * Triggers the colossal consonant Resonance Singularity resolution chord across the 7s cavern.
   */
  public triggerSingularityResolution(harmony: ActiveHarmony, world: WorldConfig): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const notes = harmony.midiNotes;
    // Sparkling ascending cathedral cascade spanning 3 octaves
    for (let i = 0; i < notes.length; i++) {
      const base = notes[i];
      const pan = ((i / Math.max(1, notes.length - 1)) * 1.7 - 0.85);
      this.triggerPluck(base + 12, 0.9, world, pan, 1.0);
      this.triggerPluck(base + 24, 0.65, world, -pan, 1.0);
    }
  }

  /**
   * Continuous per-frame audio synthesis update (called at 60Hz from main loop).
   * All AudioParams are updated smoothly via `setTargetAtTime` and guarded with `safeFinite`.
   */
  public update(params: {
    dt: number;
    world: WorldConfig;
    harmony: ActiveHarmony;
    rx: number;
    ry: number;
    l2: number;
    r2: number;
    tiltX: number;
    tiltY: number;
    gyroZ: number;
    touchActive: boolean;
    touchX: number;
    touchY: number;
    touchNoteMidi: number;
    sustainFreeze: boolean;
    singularity: SingularityState;
  }): AudioMetrics {
    if (!this.ctx || !this.initialized) {
      return { rms: 0, subEnergy: 0, midEnergy: 0, highEnergy: 0, transient: 0 };
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const {
      dt,
      world,
      harmony,
      rx,
      ry,
      l2,
      r2,
      tiltX,
      tiltY,
      touchActive,
      touchX,
      touchNoteMidi,
      sustainFreeze,
      singularity,
    } = params;

    // Apply World timbre transitions cleanly when World switches
    if (this.currentWorldId !== world.id) {
      this.currentWorldId = world.id;
      for (let i = 0; i < this.voices.length; i++) {
        this.voices[i].osc1.type = world.osc1Type;
        this.voices[i].osc2.type = world.osc2Type;
        this.voices[i].osc2.detune.setTargetAtTime(
          world.detuneCents * (i % 2 === 0 ? 1 : -1.15),
          now,
          0.12
        );
      }
    }

    // Break past physical resistance wall (> 0.72)
    const pastWall = r2 > 0.72 ? (r2 - 0.72) / 0.28 : 0;
    const excitement = clamp(r2, 0, 1);
    const gravity = clamp(l2, 0, 1);

    // Expressive micro-vibrato pitch bend from gyroscope tilt (subtle ±28 cents max)
    const tiltCents = clamp(tiltX * 26 + singularity.charge * Math.sin(now * 28) * 9, -35, 35);
    const pitchRatio = Math.pow(2, tiltCents / 1200);

    // Filter cutoff sculpted by Right Stick Y + R2 tension + World baseline + Singularity
    const brightnessMod = Math.pow(2, clamp(ry, -1, 1) * 1.45 + excitement * 1.9 + pastWall * 0.9 + singularity.resolutionDecay * 1.1);
    const targetCutoff = clamp(world.baseCutoffHz * brightnessMod, 140, 13500);
    const targetQ = clamp(world.filterQ + pastWall * 2.2 + singularity.charge * 3.5, 0.6, 8.0);

    // Voice level swells organically with R2, sustain pedal, and singularity resolution
    const baseLevel = sustainFreeze ? 0.145 : 0.088;
    const voiceLevel = clamp(
      baseLevel + excitement * 0.075 + pastWall * 0.035 + singularity.resolutionDecay * 0.07,
      0.03,
      0.22
    );

    const glideTime = sustainFreeze ? 0.22 : 0.075;
    for (let i = 0; i < this.voices.length; i++) {
      const voice = this.voices[i];
      const midi = harmony.midiNotes[i] ?? harmony.midiNotes[0] ?? 55;
      const freq = clamp(midiToFreq(midi) * pitchRatio, 30, 8000);

      voice.osc1.frequency.setTargetAtTime(freq, now, glideTime);
      // Past R2 wall, osc2 subtly blooms toward upper octave / detuned warmth
      const osc2Freq = pastWall > 0.35 && i >= 3 ? freq * 2 : freq;
      voice.osc2.frequency.setTargetAtTime(osc2Freq, now, glideTime + 0.03);
      voice.osc2Gain.gain.setTargetAtTime(
        clamp(0.28 + excitement * 0.32 + pastWall * 0.35, 0.15, 0.85),
        now,
        0.08
      );
      voice.filter.frequency.setTargetAtTime(targetCutoff, now, 0.07);
      voice.filter.Q.setTargetAtTime(targetQ, now, 0.08);
      voice.gain.gain.setTargetAtTime(voiceLevel, now, world.attackSec * 0.5);
    }

    // Sub-bass foundation tracking bass root one octave down
    if (this.subOsc && this.subGainNode) {
      const subMidi = Math.max(24, (harmony.midiNotes[0] ?? 43) - 12);
      const subFreq = clamp(midiToFreq(subMidi), 28, 120);
      this.subOsc.frequency.setTargetAtTime(subFreq, now, 0.09);
      const subLevel = clamp(
        world.subGain * (0.65 + gravity * 0.55 + excitement * 0.28 + singularity.resolutionDecay * 0.65),
        0.05,
        0.52
      );
      this.subGainNode.gain.setTargetAtTime(subLevel, now, 0.12);
    }

    // True 3D Binaural HRTF Spatial Orbit (Right Stick + Gyroscope Elevation)
    if (this.spatialPanner) {
      const orbitAngle = rx * Math.PI * 0.95 + Math.sin(now * 0.18) * 0.12;
      const radius = clamp(1.9 - excitement * 0.55 + gravity * 0.9, 1.1, 3.4);
      const px = safeFinite(Math.sin(orbitAngle) * radius, 0);
      const pz = safeFinite(-Math.cos(orbitAngle) * radius, -1.8);
      const py = clamp(ry * 1.1 + tiltY * 1.25, -1.6, 1.6);

      this.spatialPanner.positionX.setTargetAtTime(px, now, 0.06);
      this.spatialPanner.positionY.setTargetAtTime(py, now, 0.06);
      this.spatialPanner.positionZ.setTargetAtTime(pz, now, 0.06);
    }

    // Dynamic Analog Saturation driven by R2 tension & breaking past wall
    if (this.shaperPreGain && this.shaperPostGain) {
      const drive = clamp(0.85 + excitement * 0.75 + pastWall * 1.45 + singularity.charge * 0.9, 0.6, 3.4);
      this.shaperPreGain.gain.setTargetAtTime(drive, now, 0.08);
      this.shaperPostGain.gain.setTargetAtTime(clamp(0.88 / Math.sqrt(drive), 0.38, 0.92), now, 0.08);
    }

    // Stereo Ping-Pong Tape Delay + L2 Gravity Wow/Flutter Time Stretch
    if (
      this.delayNodeL &&
      this.delayNodeR &&
      this.delayFbL &&
      this.delayFbR &&
      this.delaySendGain &&
      this.wowDepthL &&
      this.wowDepthR
    ) {
      const timeStretch = 1 + gravity * 0.38;
      this.delayNodeL.delayTime.setTargetAtTime(clamp(world.delayTimeL * timeStretch, 0.08, 1.6), now, 0.25);
      this.delayNodeR.delayTime.setTargetAtTime(clamp(world.delayTimeR * timeStretch, 0.1, 1.8), now, 0.25);

      const fb = clamp(world.delayFeedback + gravity * 0.26 + pastWall * 0.08, 0.15, 0.78);
      this.delayFbL.gain.setTargetAtTime(fb, now, 0.12);
      this.delayFbR.gain.setTargetAtTime(fb, now, 0.12);

      this.delaySendGain.gain.setTargetAtTime(
        clamp(0.24 + gravity * 0.34 + excitement * 0.16, 0.12, 0.72),
        now,
        0.1
      );

      // Tape pitch-drift deepens smoothly with L2 Gravity
      const wowAmt = clamp(0.001 + gravity * 0.0068, 0.0008, 0.009);
      this.wowDepthL.gain.setTargetAtTime(wowAmt, now, 0.15);
      this.wowDepthR.gain.setTargetAtTime(-wowAmt * 1.15, now, 0.15);
    }

    // Algorithmic 7s Stereo Shimmer Reverb swell (flooded by L2 Gravity & Singularity resolution)
    if (this.reverbSendGain && this.reverbReturnGain) {
      const wetSend = clamp(
        world.reverbMix + gravity * 0.42 + pastWall * 0.18 + singularity.resolutionDecay * 0.45,
        0.2,
        1.1
      );
      this.reverbSendGain.gain.setTargetAtTime(wetSend, now, 0.15);
      this.reverbReturnGain.gain.setTargetAtTime(clamp(0.68 + gravity * 0.35 + singularity.resolutionDecay * 0.28, 0.45, 1.15), now, 0.15);
    }

    // Rhythmic Polyrhythmic Arpeggiator Subdivisions accelerated by R2 Tension
    if (ctx.state === 'running') {
      const tempoScale = 1 + excitement * 1.15 + pastWall * 0.45 - gravity * 0.35;
      const effectiveBpm = clamp(world.arpBpm * tempoScale, 32, 210);
      const stepBeats = world.arpPattern[this.arpStepIdx % world.arpPattern.length] ?? 0.5;
      const stepDurSec = Math.max(0.115, (60 / effectiveBpm) * stepBeats);

      this.arpAccumSec = Math.min(this.arpAccumSec + clamp(dt, 0, 0.05), stepDurSec * 1.5);
      if (this.arpAccumSec >= stepDurSec) {
        this.arpAccumSec -= stepDurSec;
        this.arpStepIdx = (this.arpStepIdx + 1) % 64;

        // Trigger crystalline plucked arpeggio note when R2 > 0.06 or in Glass/Fractal worlds
        const arpChance = world.pluckMix + excitement * 0.65;
        if (excitement > 0.06 || arpChance > 0.58) {
          const noteIdx = this.arpStepIdx % harmony.midiNotes.length;
          let arpMidi = harmony.midiNotes[noteIdx] ?? 60;
          if (pastWall > 0.1 || this.arpStepIdx % 3 === 2) {
            arpMidi += 12;
          }
          if (pastWall > 0.5 && this.arpStepIdx % 5 === 0) {
            arpMidi += 12;
          }
          const arpVel = clamp(
            (world.pluckMix * 0.38 + excitement * 0.52 + pastWall * 0.25) * (sustainFreeze ? 0.85 : 1),
            0.08,
            0.9
          );
          const pan = Math.sin(this.arpStepIdx * 1.35) * 0.72;
          this.triggerPluck(arpMidi, arpVel, world, pan, pastWall * 0.8);
        }
      }
    }

    // Capacitive Touchpad Ribbon: plays quantized upper chord extensions as finger glides
    if (touchActive && ctx.state === 'running') {
      const noteChanged = touchNoteMidi !== this.lastTouchNote;
      const timeSinceLast = now - this.lastTouchPluckTime;
      if (noteChanged || timeSinceLast > 0.24) {
        this.lastTouchNote = touchNoteMidi;
        this.lastTouchPluckTime = now;
        const pan = clamp((touchX - 0.5) * 1.7, -0.88, 0.88);
        this.triggerPluck(touchNoteMidi, 0.64, world, pan, 0.55 + pastWall * 0.4);
      }
    } else {
      this.lastTouchNote = -1;
    }

    // Extract live FFT & Stereo Lissajous Scope buffers + Haptic Energy Metrics
    return this.sampleMetrics();
  }

  private sampleMetrics(): AudioMetrics {
    if (!this.analyserMix || !this.analyserL || !this.analyserR) {
      return { rms: 0, subEnergy: 0, midEnergy: 0, highEnergy: 0, transient: 0 };
    }

    this.analyserMix.getByteFrequencyData(this.fftData);
    this.analyserL.getFloatTimeDomainData(this.scopeLeft);
    this.analyserR.getFloatTimeDomainData(this.scopeRight);

    let subSum = 0;
    let midSum = 0;
    let highSum = 0;

    // Bin 0..5 (~0..1kHz sub/low), 6..32 (mid), 33..96 (high shimmer)
    for (let i = 0; i < 6; i++) subSum += this.fftData[i];
    for (let i = 6; i < 32; i++) midSum += this.fftData[i];
    for (let i = 32; i < 96; i++) highSum += this.fftData[i];

    const subEnergy = clamp(subSum / (6 * 255), 0, 1);
    const midEnergy = clamp(midSum / (26 * 255), 0, 1);
    const highEnergy = clamp(highSum / (64 * 255), 0, 1);

    // Compute true stereo RMS from left/right scope buffers
    let sqSum = 0;
    for (let i = 0; i < this.scopeLeft.length; i += 2) {
      const l = this.scopeLeft[i];
      const r = this.scopeRight[i];
      sqSum += l * l + r * r;
    }
    const rms = clamp(Math.sqrt(sqSum / this.scopeLeft.length) * 2.2, 0, 1);
    const transient = clamp((rms - this.prevRms) * 5.2, 0, 1);
    this.prevRms = this.prevRms * 0.72 + rms * 0.28;

    return { rms, subEnergy, midEnergy, highEnergy, transient };
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.initialized = false;
    }
  }
}
