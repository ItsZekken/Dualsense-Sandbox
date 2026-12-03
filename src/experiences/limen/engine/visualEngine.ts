import { clamp } from './harmonicEngine';
import type { ActiveHarmony, AudioMetrics, ControllerState, SingularityState, WorldConfig } from './types';

const MAX_DPR = 1.5;
const FILAMENT_COUNT = 12;
const FILAMENT_SEGMENTS = 48;
const PARTICLE_COUNT = 144;
const RIBBON_CAPACITY = 160;
const SHOCKWAVE_CAPACITY = 10;

interface ParsedColor {
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): ParsedColor {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class LimenVisualEngine {
  private width = 1280;
  private height = 720;
  private dpr = 1;

  // Pre-allocated typed arrays (zero per-frame heap allocation)
  private readonly smoothedBands = new Float32Array(32);
  private readonly filamentX = new Float32Array(FILAMENT_SEGMENTS);
  private readonly filamentY = new Float32Array(FILAMENT_SEGMENTS);

  // Particles: x, y, vx, vy, phase, size, orbitRadius, orbitSpeed
  private readonly pX = new Float32Array(PARTICLE_COUNT);
  private readonly pY = new Float32Array(PARTICLE_COUNT);
  private readonly pVx = new Float32Array(PARTICLE_COUNT);
  private readonly pVy = new Float32Array(PARTICLE_COUNT);
  private readonly pPhase = new Float32Array(PARTICLE_COUNT);
  private readonly pSize = new Float32Array(PARTICLE_COUNT);
  private readonly pOrbitR = new Float32Array(PARTICLE_COUNT);

  // Persistent decaying touchpad ribbon ring buffer
  private readonly ribX = new Float32Array(RIBBON_CAPACITY);
  private readonly ribY = new Float32Array(RIBBON_CAPACITY);
  private readonly ribLife = new Float32Array(RIBBON_CAPACITY);
  private readonly ribBreak = new Uint8Array(RIBBON_CAPACITY);
  private ribHead = 0;
  private wasTouchActive = false;

  // Shockwaves ring buffer
  private readonly swX = new Float32Array(SHOCKWAVE_CAPACITY);
  private readonly swY = new Float32Array(SHOCKWAVE_CAPACITY);
  private readonly swRadius = new Float32Array(SHOCKWAVE_CAPACITY);
  private readonly swMaxRadius = new Float32Array(SHOCKWAVE_CAPACITY);
  private readonly swAlpha = new Float32Array(SHOCKWAVE_CAPACITY);
  private readonly swKind = new Uint8Array(SHOCKWAVE_CAPACITY); // 0=normal, 1=singularity
  private swCursor = 0;

  // Smoothly interpolated world color state
  private curR = 229;
  private curG = 197;
  private curB = 144;
  private secR = 166;
  private secG = 173;
  private secB = 184;

  // Subtle modulation tint flash
  private modFlashAlpha = 0;
  private modFlashR = 255;
  private modFlashG = 255;
  private modFlashB = 255;

  constructor() {
    // Deterministically seed particles so layout is harmonious immediately on frame 1
    let seed = 0x51a7f319;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 0.08 + Math.pow(rand(), 0.72) * 0.44;
      this.pX[i] = 0.5 + Math.cos(angle) * radius;
      this.pY[i] = 0.5 + Math.sin(angle) * radius;
      this.pVx[i] = (rand() - 0.5) * 0.002;
      this.pVy[i] = (rand() - 0.5) * 0.002;
      this.pPhase[i] = rand() * Math.PI * 2;
      this.pSize[i] = 0.8 + rand() * 1.65;
      this.pOrbitR[i] = radius;
    }

    for (let i = 0; i < RIBBON_CAPACITY; i++) {
      this.ribLife[i] = 0;
      this.ribBreak[i] = 1;
    }
  }

  public resize(canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number): void {
    this.width = Math.max(320, Math.floor(cssWidth));
    this.height = Math.max(240, Math.floor(cssHeight));
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    canvas.width = Math.floor(this.width * this.dpr);
    canvas.height = Math.floor(this.height * this.dpr);
    canvas.style.width = `${this.width}px`;
    canvas.style.height = `${this.height}px`;
  }

  public triggerShockwave(normX = 0.5, normY = 0.5, isSingularity = false): void {
    const idx = this.swCursor % SHOCKWAVE_CAPACITY;
    this.swCursor++;
    this.swX[idx] = clamp(normX, 0, 1);
    this.swY[idx] = clamp(normY, 0, 1);
    this.swRadius[idx] = isSingularity ? 16 : 12;
    this.swMaxRadius[idx] = Math.hypot(this.width, this.height) * (isSingularity ? 0.78 : 0.55);
    this.swAlpha[idx] = isSingularity ? 1.0 : 0.82;
    this.swKind[idx] = isSingularity ? 1 : 0;

    // Subtle radial impulse into particles
    const pushForce = isSingularity ? 0.018 : 0.009;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const dx = this.pX[i] - normX;
      const dy = this.pY[i] - normY;
      const dist = Math.hypot(dx, dy) + 0.04;
      this.pVx[i] += (dx / dist) * pushForce;
      this.pVy[i] += (dy / dist) * pushForce;
    }
  }

  public triggerModulationFlash(r: number, g: number, b: number, strength = 0.35): void {
    this.modFlashR = r;
    this.modFlashG = g;
    this.modFlashB = b;
    this.modFlashAlpha = clamp(strength, 0, 0.7);
  }

  public render(
    ctx: CanvasRenderingContext2D,
    params: {
      dt: number;
      timeSec: number;
      world: WorldConfig;
      harmony: ActiveHarmony;
      controller: ControllerState;
      fftData: Uint8Array;
      audio: AudioMetrics;
      singularity: SingularityState;
      sustainFreeze: boolean;
      droneActive: boolean;
    }
  ): void {
    const { dt, timeSec, world, harmony, controller, fftData, audio, singularity, sustainFreeze, droneActive } = params;
    const safeDt = clamp(dt, 0.001, 0.05);
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minDim = Math.min(w, h);

    // Smooth world palette interpolation
    const pTarget = hexToRgb(world.primaryHex);
    const sTarget = hexToRgb(world.secondaryHex);
    const colorAlpha = 1 - Math.exp(-safeDt * 4.5);
    this.curR = lerp(this.curR, pTarget.r, colorAlpha);
    this.curG = lerp(this.curG, pTarget.g, colorAlpha);
    this.curB = lerp(this.curB, pTarget.b, colorAlpha);
    this.secR = lerp(this.secR, sTarget.r, colorAlpha);
    this.secG = lerp(this.secG, sTarget.g, colorAlpha);
    this.secB = lerp(this.secB, sTarget.b, colorAlpha);

    // Blend gently toward white-gold during Singularity charge
    const singMix = singularity.charge * 0.85;
    const rMain = Math.round(lerp(this.curR, 255, singMix));
    const gMain = Math.round(lerp(this.curG, 240, singMix));
    const bMain = Math.round(lerp(this.curB, 198, singMix));
    const rSec = Math.round(this.secR);
    const gSec = Math.round(this.secG);
    const bSec = Math.round(this.secB);

    // Update smoothed 32 FFT frequency bands (synthetic gentle breath fallback when audio idle)
    const bandAlpha = 1 - Math.exp(-safeDt * 18);
    for (let i = 0; i < 32; i++) {
      const binIdx = Math.min(fftData.length - 1, i * 2);
      const raw = fftData[binIdx] / 255;
      const ambientBreath =
        0.05 +
        0.045 * Math.sin(timeSec * (0.9 + i * 0.07) + i * 0.5) +
        controller.r2 * 0.14 * (0.5 + 0.5 * Math.sin(timeSec * 6 + i));
      const target = Math.max(raw, ambientBreath);
      this.smoothedBands[i] += (target - this.smoothedBands[i]) * bandAlpha;
    }

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Deep Obsidian Void (#050507) with ultra-subtle radial atmospheric falloff
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, w, h);

    const auraRadius = minDim * (0.48 + audio.rms * 0.14 + singularity.resolutionDecay * 0.22);
    const aura = ctx.createRadialGradient(
      cx + controller.rx * w * 0.12,
      cy - controller.ry * h * 0.12,
      0,
      cx,
      cy,
      auraRadius
    );
    const auraAlpha = 0.085 + audio.rms * 0.065 + controller.r2 * 0.05 + singularity.charge * 0.08;
    aura.addColorStop(0, `rgba(${rMain}, ${gMain}, ${bMain}, ${auraAlpha.toFixed(3)})`);
    aura.addColorStop(0.55, `rgba(${rSec}, ${gSec}, ${bSec}, ${(auraAlpha * 0.25).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // 2. Scientific Oscilloscope Polar Reticle & 8 Harmonic Sector Axes
    this.drawCoordinateReticle(ctx, cx, cy, minDim, controller, harmony, rMain, gMain, bMain, sustainFreeze, droneActive);

    // 3. Harmonic Interference & Resonant Filament Field (12 vibrating strings)
    this.drawResonantFilaments(
      ctx,
      w,
      h,
      cx,
      cy,
      timeSec,
      world,
      harmony,
      controller,
      audio,
      singularity,
      rMain,
      gMain,
      bMain,
      rSec,
      gSec,
      bSec
    );

    // 4. Cymatic Nodal Rings & Lissajous Phase Geometry
    this.drawCymaticCore(
      ctx,
      cx,
      cy,
      minDim,
      timeSec,
      world,
      harmony,
      controller,
      audio,
      singularity,
      rMain,
      gMain,
      bMain,
      rSec,
      gSec,
      bSec
    );

    // 5. Gravitational Acoustic Particles
    this.updateAndDrawParticles(ctx, w, h, safeDt, timeSec, controller, audio, singularity, rMain, gMain, bMain);

    // 6. Persistent Decaying Touchpad Luminous Ribbon
    this.updateAndDrawRibbon(ctx, w, h, safeDt, controller, rMain, gMain, bMain);

    // 7. Shockwave Ripples
    this.updateAndDrawShockwaves(ctx, w, h, safeDt, rMain, gMain, bMain);

    // 8. Resonance Singularity Sacred Halo & Resolution Clarity Veil
    if (singularity.charge > 0.01 || singularity.flashIntensity > 0.01 || singularity.resolutionDecay > 0.01) {
      this.drawSingularityEffects(ctx, w, h, cx, cy, minDim, timeSec, singularity, rMain, gMain, bMain);
    }

    // 9. Modulation Subtle Edge Tint Flash
    if (this.modFlashAlpha > 0.004) {
      ctx.fillStyle = `rgba(${this.modFlashR}, ${this.modFlashG}, ${this.modFlashB}, ${(this.modFlashAlpha * 0.14).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      this.modFlashAlpha = Math.max(0, this.modFlashAlpha - safeDt * 1.4);
    }

    ctx.restore();
  }

  private drawCoordinateReticle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    controller: ControllerState,
    harmony: ActiveHarmony,
    r: number,
    g: number,
    b: number,
    sustainFreeze: boolean,
    droneActive: boolean
  ): void {
    const outerR = minDim * 0.36;
    const innerR = minDim * 0.14;

    ctx.save();
    ctx.lineWidth = 0.75;

    // Fine concentric calibration rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // 8 Radial harmonic sector ticks
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const isActive = harmony.sectorIndex === i;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);

      ctx.strokeStyle = isActive
        ? `rgba(${r}, ${g}, ${b}, 0.55)`
        : 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = isActive ? 1.2 : 0.7;
      ctx.beginPath();
      ctx.moveTo(cx + cos * (outerR - 8), cy - sin * (outerR - 8));
      ctx.lineTo(cx + cos * (outerR + (isActive ? 12 : 5)), cy - sin * (outerR + (isActive ? 12 : 5)));
      ctx.stroke();
    }

    // Left-stick harmonic field vector marker
    const stickX = cx + controller.lx * outerR * 0.85;
    const stickY = cy - controller.ly * outerR * 0.85;
    if (Math.hypot(controller.lx, controller.ly) > 0.04) {
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.26)`;
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(stickX, stickY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.85)`;
      ctx.beginPath();
      ctx.arc(stickX, stickY, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Right-stick 3D binaural sound stage orbit marker
    const orbitAngle = controller.rx * Math.PI * 0.95;
    const orbitR = outerR * (1.06 + controller.l2 * 0.1);
    const binauralX = cx + Math.sin(orbitAngle) * orbitR;
    const binauralY = cy - Math.cos(orbitAngle) * orbitR * 0.55 - controller.ry * 36;
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.42)`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(binauralX, binauralY, 4.5, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle hairline freeze / drone lock ring
    if (sustainFreeze || droneActive) {
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.25)`;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * 1.14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawResonantFilaments(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    timeSec: number,
    world: WorldConfig,
    harmony: ActiveHarmony,
    controller: ControllerState,
    audio: AudioMetrics,
    singularity: SingularityState,
    r: number,
    g: number,
    b: number,
    rSec: number,
    gSec: number,
    bSec: number
  ): void {
    const tension = clamp(harmony.tension * 0.55 + controller.r2 * 0.75 + singularity.charge * 0.65, 0, 1.5);
    const pastWall = controller.r2 > 0.72 ? (controller.r2 - 0.72) / 0.28 : 0;
    const gravityBendX = controller.tiltX * 95 + controller.rx * 32;
    const gravityBendY = controller.tiltY * 95 + controller.l2 * 38;
    const spanMargin = w * 0.06;
    const spanW = w - spanMargin * 2;
    const verticalSpread = h * 0.56;

    ctx.save();
    for (let f = 0; f < FILAMENT_COUNT; f++) {
      const normF = f / (FILAMENT_COUNT - 1); // 0..1
      const centeredF = normF - 0.5;          // -0.5..0.5
      const baseY = cy + centeredF * verticalSpread;

      const bandIdx = Math.min(31, Math.floor((f / FILAMENT_COUNT) * 24));
      const bandEnergy = this.smoothedBands[bandIdx];
      const harmonicOrder = 1 + (f % 4) + Math.floor(tension * 3.2);
      const standingLock = singularity.charge;

      // Fracture amplitude increases with tension, locks cleanly into standing waves near Singularity
      const amp =
        (10 + bandEnergy * 68 + pastWall * 26 + singularity.resolutionDecay * 22) *
        (1 - Math.abs(centeredF) * 0.45);
      const speed = (world.geometryMode === 'monolith' ? 1.4 : 2.6) + controller.r2 * 3.8 - controller.l2 * 1.1;
      const phaseBase = timeSec * speed + f * 0.62;

      for (let s = 0; s < FILAMENT_SEGMENTS; s++) {
        const u = s / (FILAMENT_SEGMENTS - 1); // 0..1
        // Window envelope pinned smoothly at string endpoints (acoustic string nodes!)
        const env = Math.sin(u * Math.PI);

        // Fundamental + overtone standing interference wave
        const fundamental = Math.sin(u * Math.PI * harmonicOrder + phaseBase * (1 - standingLock * 0.65));
        const overtone =
          Math.sin(u * Math.PI * (harmonicOrder * 2 + 1) - phaseBase * 1.35) *
          (0.28 + tension * 0.45);
        const fracture =
          world.geometryMode === 'glass' || world.geometryMode === 'fractal'
            ? Math.sin(u * Math.PI * 11 + timeSec * 5.2 + f) * (0.14 + pastWall * 0.35)
            : 0;

        // Gravity bend pulls filaments smoothly toward DualSense gyroscope vector
        const gravY = gravityBendY * env * env * (0.55 + Math.abs(centeredF));
        const gravX = gravityBendX * env * centeredF * 0.4;

        this.filamentX[s] = spanMargin + u * spanW + gravX;
        this.filamentY[s] = baseY + (fundamental + overtone + fracture) * amp * env + gravY;
      }

      // Draw crisp hairline filament (+ subtle phosphor bloom pass on primary accent strings)
      const isAccentString = f === 5 || f === 6 || (pastWall > 0.2 && f % 3 === 0);
      const alpha = clamp(
        (isAccentString ? 0.56 : 0.24) + bandEnergy * 0.45 + pastWall * 0.22 + singularity.charge * 0.24,
        0.12,
        0.96
      );

      ctx.beginPath();
      ctx.moveTo(this.filamentX[0], this.filamentY[0]);
      for (let s = 1; s < FILAMENT_SEGMENTS; s++) {
        ctx.lineTo(this.filamentX[s], this.filamentY[s]);
      }

      if (isAccentString) {
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.24).toFixed(3)})`;
        ctx.lineWidth = 4.2 + pastWall * 1.6;
        ctx.stroke();
      }

      ctx.strokeStyle = isAccentString
        ? `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
        : `rgba(${rSec}, ${gSec}, ${bSec}, ${(alpha * 0.78).toFixed(3)})`;
      ctx.lineWidth = isAccentString ? 1.3 + pastWall * 0.8 + audio.subEnergy * 0.6 : 0.85;
      ctx.stroke();

      // Subtle nodal interference points on high energy
      if (isAccentString && (tension > 0.48 || singularity.charge > 0.1)) {
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.75).toFixed(3)})`;
        const stride = Math.max(4, Math.floor(FILAMENT_SEGMENTS / (harmonicOrder + 1)));
        for (let s = stride; s < FILAMENT_SEGMENTS - 2; s += stride) {
          ctx.fillRect(this.filamentX[s] - 1.2, this.filamentY[s] - 1.2, 2.4, 2.4);
        }
      }
    }
    ctx.restore();
  }

  private drawCymaticCore(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    timeSec: number,
    world: WorldConfig,
    harmony: ActiveHarmony,
    controller: ControllerState,
    audio: AudioMetrics,
    singularity: SingularityState,
    r: number,
    g: number,
    b: number,
    rSec: number,
    gSec: number,
    bSec: number
  ): void {
    const baseRadius = minDim * (0.175 + audio.subEnergy * 0.045 + controller.r2 * 0.035 + singularity.resolutionDecay * 0.06);
    const tiltOffsetX = controller.tiltX * 26;
    const tiltOffsetY = controller.tiltY * 26;
    const centerX = cx + tiltOffsetX;
    const centerY = cy + tiltOffsetY;

    ctx.save();

    // 1. Cymatic Nodal Rings (3 concentric interference waves customized per World)
    const ringCount = 3;
    const samples = 120;
    for (let ring = 0; ring < ringCount; ring++) {
      const ringScale = 0.68 + ring * 0.34;
      const rad = baseRadius * ringScale;
      const bandVal = this.smoothedBands[ring * 5 + 2];

      let lobes = 3 + ring * 2;
      if (world.geometryMode === 'glass') lobes = 7 + ring * 2;
      else if (world.geometryMode === 'monolith') lobes = 2 + ring;
      else if (world.geometryMode === 'fractal') lobes = 5 + ring * 3;

      const deform =
        (6 + bandVal * 26 + harmony.tension * 14 + controller.r2 * 18) *
        (1 + singularity.charge * 0.45);
      const rotSpeed = (ring % 2 === 0 ? 1 : -1) * (0.28 + controller.r2 * 0.65 - controller.l2 * 0.16);
      const rot = timeSec * rotSpeed + controller.rx * 1.4;

      const alpha = clamp(0.2 + bandVal * 0.45 + (ring === 1 ? 0.14 : 0) + singularity.charge * 0.25, 0.12, 0.88);
      ctx.strokeStyle =
        ring === 1
          ? `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`
          : `rgba(${rSec}, ${gSec}, ${bSec}, ${(alpha * 0.68).toFixed(3)})`;
      ctx.lineWidth = ring === 1 ? 1.25 : 0.75;

      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const theta = (i / samples) * Math.PI * 2;
        let mod = Math.cos(lobes * (theta + rot)) * deform;
        if (world.geometryMode === 'glass') {
          // Sharpened crystalline harmonic facets
          mod = Math.sign(mod) * Math.pow(Math.abs(mod) / (deform + 0.001), 0.75) * deform;
        } else if (world.geometryMode === 'fractal') {
          mod += Math.sin((lobes * 2 - 1) * theta - timeSec * 1.8) * deform * 0.42;
        }
        const rr = rad + mod;
        const px = centerX + Math.cos(theta) * rr;
        const py = centerY + Math.sin(theta) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // 2. Central Lissajous Phase Curve (harmonic interval ratios derived from active chord!)
    const freqA = 2 + (harmony.rootPc % 3);
    const freqB = 3 + ((harmony.midiNotes[2] ?? 50) % 4);
    const lissR = baseRadius * 0.76;
    const phaseShift = timeSec * (0.55 + controller.r2 * 0.9) + controller.lx * Math.PI * 0.5;
    const lissAlpha = clamp(0.28 + audio.midEnergy * 0.5 + controller.r2 * 0.25, 0.16, 0.85);

    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${lissAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    const lissSteps = 140;
    for (let i = 0; i <= lissSteps; i++) {
      const t = (i / lissSteps) * Math.PI * 2;
      const lx = Math.sin(freqA * t + phaseShift) * lissR;
      const ly = Math.sin(freqB * t + controller.ly * 0.8) * lissR;
      if (i === 0) ctx.moveTo(centerX + lx, centerY + ly);
      else ctx.lineTo(centerX + lx, centerY + ly);
    }
    ctx.stroke();

    ctx.restore();
  }

  private updateAndDrawParticles(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    timeSec: number,
    controller: ControllerState,
    audio: AudioMetrics,
    singularity: SingularityState,
    r: number,
    g: number,
    b: number
  ): void {
    const attractX = 0.5 + controller.lx * 0.14 + controller.tiltX * 0.08;
    const attractY = 0.5 - controller.ly * 0.14 + controller.tiltY * 0.08;
    const swirlSpeed = (0.14 + controller.r2 * 0.45 + singularity.charge * 0.6) * (1 - controller.l2 * 0.45);

    ctx.save();
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      let x = this.pX[i];
      let y = this.pY[i];
      let vx = this.pVx[i];
      let vy = this.pVy[i];

      const dx = attractX - x;
      const dy = attractY - y;
      const dist = Math.hypot(dx, dy) + 0.015;
      const targetR = this.pOrbitR[i] * (1 - singularity.charge * 0.35 + audio.subEnergy * 0.12);

      // Gentle radial spring toward orbit + tangential orbital drift
      const radialPull = (dist - targetR) * 0.65;
      const nx = dx / dist;
      const ny = dy / dist;

      vx += (nx * radialPull - ny * swirlSpeed * 0.12 + controller.tiltX * 0.04) * dt;
      vy += (ny * radialPull + nx * swirlSpeed * 0.12 + controller.tiltY * 0.04) * dt;

      // Smooth viscous damping
      const damp = Math.exp(-dt * 2.6);
      vx *= damp;
      vy *= damp;

      x += vx;
      y += vy;

      // Keep inside viewport margins softly
      if (x < 0.02 || x > 0.98) vx *= -0.6;
      if (y < 0.02 || y > 0.98) vy *= -0.6;
      x = clamp(x, 0.01, 0.99);
      y = clamp(y, 0.01, 0.99);

      this.pX[i] = x;
      this.pY[i] = y;
      this.pVx[i] = vx;
      this.pVy[i] = vy;

      const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(timeSec * 2.2 + this.pPhase[i]));
      const alpha = clamp(twinkle * (0.3 + audio.highEnergy * 0.5 + controller.r2 * 0.25), 0.1, 0.88);
      const sz = this.pSize[i] * (1 + audio.rms * 0.45);

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      ctx.fillRect(x * w - sz * 0.5, y * h - sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  private updateAndDrawRibbon(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    controller: ControllerState,
    r: number,
    g: number,
    b: number
  ): void {
    // Emit new luminous point when touchpad / pointer drag is active
    if (controller.touchActive) {
      const idx = this.ribHead % RIBBON_CAPACITY;
      this.ribX[idx] = controller.touchX;
      this.ribY[idx] = controller.touchY;
      this.ribLife[idx] = 1.0;
      this.ribBreak[idx] = this.wasTouchActive ? 0 : 1;
      this.ribHead = (this.ribHead + 1) % RIBBON_CAPACITY;
    }
    this.wasTouchActive = controller.touchActive;

    // Decay existing ribbon trails smoothly (~2.6s persistence)
    const decay = dt * 0.38;
    for (let i = 0; i < RIBBON_CAPACITY; i++) {
      if (this.ribLife[i] > 0) {
        this.ribLife[i] = Math.max(0, this.ribLife[i] - decay);
      }
    }

    // Draw continuous luminous calligraphic segments in chronological order
    ctx.save();
    ctx.lineCap = 'round';
    for (let step = 1; step < RIBBON_CAPACITY; step++) {
      const prevIdx = (this.ribHead + step - 1) % RIBBON_CAPACITY;
      const curIdx = (this.ribHead + step) % RIBBON_CAPACITY;

      const lifeCur = this.ribLife[curIdx];
      const lifePrev = this.ribLife[prevIdx];
      if (lifeCur <= 0.01 || lifePrev <= 0.01 || this.ribBreak[curIdx] === 1) continue;

      const x0 = this.ribX[prevIdx] * w;
      const y0 = this.ribY[prevIdx] * h;
      const x1 = this.ribX[curIdx] * w;
      const y1 = this.ribY[curIdx] * h;

      // Skip wild jumps
      if (Math.hypot(x1 - x0, y1 - y0) > w * 0.35) continue;

      const alpha = lifeCur * lifeCur * 0.85;
      // Soft outer halo stroke
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.32).toFixed(3)})`;
      ctx.lineWidth = 4.5 * lifeCur;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      // Razor-sharp inner white-phosphor filament
      ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.92).toFixed(3)})`;
      ctx.lineWidth = 1.25 * lifeCur;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // Active finger cursor reticle
    if (controller.touchActive) {
      const tx = controller.touchX * w;
      const ty = controller.touchY * h;
      ctx.strokeStyle = `rgba(255, 255, 255, 0.78)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(tx, ty, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private updateAndDrawShockwaves(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    r: number,
    g: number,
    b: number
  ): void {
    ctx.save();
    for (let i = 0; i < SHOCKWAVE_CAPACITY; i++) {
      if (this.swAlpha[i] <= 0.005) continue;
      const isSing = this.swKind[i] === 1;
      const speed = isSing ? 320 : 410;
      this.swRadius[i] += speed * dt;
      this.swAlpha[i] = Math.max(0, this.swAlpha[i] - dt * (isSing ? 0.32 : 0.68));

      const px = this.swX[i] * w;
      const py = this.swY[i] * h;
      const rad = this.swRadius[i];
      const a = this.swAlpha[i];

      ctx.strokeStyle = isSing
        ? `rgba(255, 246, 224, ${(a * 0.85).toFixed(3)})`
        : `rgba(${r}, ${g}, ${b}, ${(a * 0.68).toFixed(3)})`;
      ctx.lineWidth = isSing ? 2.2 * a + 0.6 : 1.25 * a + 0.4;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.stroke();

      // Secondary harmonic echo ring
      if (rad > 28) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${(a * 0.25).toFixed(3)})`;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.arc(px, py, rad * 0.86, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawSingularityEffects(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    minDim: number,
    timeSec: number,
    singularity: SingularityState,
    r: number,
    g: number,
    b: number
  ): void {
    ctx.save();

    // Charging / Armed sacred geometric halo
    if (singularity.charge > 0.02) {
      const c = singularity.charge;
      const haloR = minDim * (0.28 - c * 0.075);
      const pulse = 0.82 + 0.18 * Math.sin(timeSec * 16);

      // Progress arc around core
      ctx.strokeStyle = `rgba(255, 240, 196, ${(c * 0.9 * pulse).toFixed(3)})`;
      ctx.lineWidth = 1.6 + c * 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c);
      ctx.stroke();

      // Inscribed counter-rotating sacred hexagram / dodecagon geometry
      const sides = 6;
      for (let layer = 0; layer < 2; layer++) {
        const rot = timeSec * (layer === 0 ? 0.8 : -0.8) + layer * (Math.PI / 6);
        ctx.strokeStyle = `rgba(255, 245, 214, ${(c * 0.48).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        for (let i = 0; i <= sides; i++) {
          const ang = rot + (i / sides) * Math.PI * 2;
          const px = cx + Math.cos(ang) * haloR * 0.92;
          const py = cy + Math.sin(ang) * haloR * 0.92;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }

    // Serene tranquil clarity flash on Singularity release
    if (singularity.flashIntensity > 0.01) {
      const f = singularity.flashIntensity;
      ctx.fillStyle = `rgba(255, 249, 236, ${(f * f * 0.32).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Slow tranquil cathedral glow over 7s resolution decay
    if (singularity.resolutionDecay > 0.01) {
      const d = singularity.resolutionDecay;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, minDim * 0.55);
      grad.addColorStop(0, `rgba(255, 248, 232, ${(d * 0.16).toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${(d * 0.08).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }
}

/**
 * Draws the live Top-Right Stereo Lissajous / Phase Scope directly onto its mini canvas
 * using pre-allocated audio Left/Right Float32Arrays (zero React state re-renders).
 */
export function renderLissajousScope(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  leftBuf: Float32Array,
  rightBuf: Float32Array,
  primaryHex: string,
  timeSec: number,
  rms: number
): void {
  ctx.clearRect(0, 0, width, height);

  // Subtle oscilloscope axis crosshairs
  const cx = width * 0.5;
  const cy = height * 0.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(width, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, height);
  ctx.stroke();

  // Plot L vs R stereo phase vector (or calm reference Lissajous if silent)
  ctx.strokeStyle = primaryHex;
  ctx.lineWidth = 1.15;
  ctx.beginPath();

  const scaleX = width * 0.44;
  const scaleY = height * 0.44;
  const hasSignal = rms > 0.008;

  if (hasSignal) {
    // Auto-gain normalize so stereo Lissajous figure stays clearly legible across quiet and loud swells
    let peak = 0.08;
    const len = leftBuf.length;
    for (let i = 0; i < len; i += 4) {
      const m = Math.max(Math.abs(leftBuf[i]), Math.abs(rightBuf[i]));
      if (m > peak) peak = m;
    }
    const normGain = Math.min(2.6, 0.72 / peak);
    for (let i = 0; i < len; i += 2) {
      // Mid/Side rotated 45 deg classic goniometer projection
      const l = leftBuf[i] * normGain;
      const r = rightBuf[i] * normGain;
      const x = cx + (l - r) * scaleX * 0.75;
      const y = cy - (l + r) * scaleY * 0.62;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  } else {
    for (let i = 0; i <= 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      const x = cx + Math.sin(2 * t + timeSec * 0.8) * scaleX * 0.62;
      const y = cy + Math.sin(3 * t) * scaleY * 0.62;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
}
