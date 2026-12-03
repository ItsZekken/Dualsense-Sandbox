import type { GameSimulation } from './simulation';
import { PALETTE, type ControllerState, type EchoHit } from './types';

interface BubbleParticle {
  x: number;
  y: number;
  vy: number;
  size: number;
  alpha: number;
}

const MAX_BUBBLES = 96;

/**
 * Locked-60fps P39 Phosphor CRT 2D Canvas Renderer.
 * - Caps DPR at 1.5 for integrated GPU performance
 * - Uses an offscreen persistence canvas for authentic 4–5s phosphor afterglow decay
 * - Zero per-frame array/object allocations
 */
export class CrtSonarRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private persistCanvas: HTMLCanvasElement;
  private persistCtx: CanvasRenderingContext2D;
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  // Track camera shift to scroll persistence buffer cleanly with player motion
  private prevCamX = 0;
  private prevCamY = 0;
  private camInitialized = false;
  private tempCanvas: HTMLCanvasElement;
  private tempCtx: CanvasRenderingContext2D;

  // Pooled vent bubble particles (zero GC)
  private bubbles: BubbleParticle[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;

    this.persistCanvas = document.createElement('canvas');
    const pCtx = this.persistCanvas.getContext('2d');
    if (!pCtx) {
      throw new Error('Could not initialize offscreen persistence canvas');
    }
    this.persistCtx = pCtx;

    this.tempCanvas = document.createElement('canvas');
    const tCtx = this.tempCanvas.getContext('2d');
    if (!tCtx) {
      throw new Error('Could not initialize temp persistence canvas');
    }
    this.tempCtx = tCtx;

    this.overlayCanvas = document.createElement('canvas');
    const oCtx = this.overlayCanvas.getContext('2d');
    if (!oCtx) {
      throw new Error('Could not initialize CRT overlay canvas');
    }
    this.overlayCtx = oCtx;

    for (let i = 0; i < MAX_BUBBLES; i++) {
      this.bubbles.push({
        x: (Math.random() - 0.5) * 120,
        y: (Math.random() - 0.5) * 120,
        vy: 14 + Math.random() * 26,
        size: 1 + Math.random() * 2.2,
        alpha: 0.2 + Math.random() * 0.5,
      });
    }

    this.resize(window.innerWidth, window.innerHeight);
  }

  private persistScale = 0.5;

  public resize(cssWidth: number, cssHeight: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.dpr = dpr;
    this.width = Math.max(320, Math.floor(cssWidth));
    this.height = Math.max(240, Math.floor(cssHeight));

    const pxW = Math.floor(this.width * dpr);
    const pxH = Math.floor(this.height * dpr);

    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
      // Half-res offscreen persistence buffer creates authentic soft P39 phosphor bloom at 4x lower fill cost
      const pW = Math.max(160, Math.floor(this.width * this.persistScale));
      const pH = Math.max(120, Math.floor(this.height * this.persistScale));
      this.persistCanvas.width = pW;
      this.persistCanvas.height = pH;
      this.tempCanvas.width = pW;
      this.tempCanvas.height = pH;
      this.overlayCanvas.width = this.width;
      this.overlayCanvas.height = this.height;
      this.rebuildStaticOverlay();
      this.clearPersistence();
    }
  }

  private rebuildStaticOverlay(): void {
    const oCtx = this.overlayCtx;
    const w = this.width;
    const h = this.height;
    oCtx.clearRect(0, 0, w, h);

    // Pre-baked crisp horizontal CRT scanlines
    oCtx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 0; y < h; y += 3) {
      oCtx.fillRect(0, y, w, 1);
    }

    // Pre-baked optical CRT edge vignette
    const outerR = Math.hypot(w, h) * 0.56;
    const vig = oCtx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      outerR * 0.56,
      w * 0.5,
      h * 0.5,
      outerR
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(2, 4, 3, 0.80)');
    oCtx.fillStyle = vig;
    oCtx.fillRect(0, 0, w, h);
  }

  public clearPersistence(): void {
    this.persistCtx.clearRect(0, 0, this.persistCanvas.width, this.persistCanvas.height);
    this.camInitialized = false;
  }

  public render(sim: GameSimulation, input: ControllerState, dt: number): void {
    const ctx = this.ctx;
    const pCtx = this.persistCtx;
    const w = this.width;
    const h = this.height;
    const pW = this.persistCanvas.width;
    const pH = this.persistCanvas.height;
    const ps = this.persistScale;
    const dpr = this.dpr;
    const cx = w * 0.5;
    const cy = h * 0.5;

    // Subtle trauma^2 camera shake
    const shakeAmp = sim.cameraShake * sim.cameraShake * 14;
    const shakeX = shakeAmp > 0.1 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;
    const shakeY = shakeAmp > 0.1 ? (Math.random() - 0.5) * 2 * shakeAmp : 0;

    const camX = sim.playerX;
    const camY = sim.playerY;

    // 1. Shift & fade half-res offscreen phosphor persistence layer (~4.5s exponential afterglow)
    if (!this.camInitialized) {
      this.prevCamX = camX;
      this.prevCamY = camY;
      this.camInitialized = true;
    }

    const dxCam = (camX - this.prevCamX) * ps;
    const dyCam = (camY - this.prevCamY) * ps;
    this.prevCamX = camX;
    this.prevCamY = camY;

    if (Math.abs(dxCam) > 0.35 || Math.abs(dyCam) > 0.35) {
      this.tempCtx.clearRect(0, 0, pW, pH);
      this.tempCtx.drawImage(this.persistCanvas, -dxCam, -dyCam);
      pCtx.clearRect(0, 0, pW, pH);
      pCtx.drawImage(this.tempCanvas, 0, 0);
    }

    // Phosphor decay via destination-out (genuine P39 green/amber persistence trail)
    const decayAlpha = Math.min(0.16, dt * 0.32);
    pCtx.save();
    pCtx.globalCompositeOperation = 'destination-out';
    pCtx.fillStyle = `rgba(0, 0, 0, ${decayAlpha.toFixed(4)})`;
    pCtx.fillRect(0, 0, pW, pH);
    pCtx.restore();

    // Paint newly arrived sonar echo hits onto offscreen phosphor bloom layer
    for (let i = 0; i < sim.echoes.length; i++) {
      const e = sim.echoes[i];
      if (e.age >= 0 && e.age <= 0.085) {
        const sx = (cx + (e.x - camX)) * ps;
        const sy = (cy + (e.y - camY)) * ps;
        if (sx >= -24 && sx <= pW + 24 && sy >= -24 && sy <= pH + 24) {
          this.paintEchoToPersistence(pCtx, e, sx, sy, sim.silentRunning);
        }
      }
    }

    // 2. Main CRT void background
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PALETTE.void;
    ctx.fillRect(0, 0, w, h);

    // Subtle cockpit tint wash
    const primaryHue = sim.playMode === 'BREACH'
      ? PALETTE.stealth
      : sim.playMode === 'EXTRACTION'
        ? PALETTE.amber
        : sim.silentRunning
          ? PALETTE.stealth
          : sim.playMode === 'RESONATOR'
            ? PALETTE.harmonic
            : PALETTE.phosphor;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 3. Draw P39 CRT Scientific Range Graticule & Compass Rose
    this.drawGraticule(ctx, cx, cy, Math.min(w, h) * 0.44, primaryHue, sim);

    // 4. Composite soft phosphor afterglow persistence layer + razor-sharp active echo points
    ctx.save();
    ctx.globalAlpha = sim.playMode === 'EXTRACTION' || sim.playMode === 'DECRYPTION' ? 0.34 : 0.92;
    ctx.drawImage(this.persistCanvas, 0, 0, w, h);
    this.drawLiveEchoHighlights(ctx, cx, cy, camX, camY, w, h, sim);
    ctx.restore();

    // 5. Draw live world dynamics
    const dimWorld = sim.playMode === 'EXTRACTION' || sim.playMode === 'DECRYPTION';
    ctx.save();
    if (dimWorld) ctx.globalAlpha = 0.35;

    if (sim.appState !== 'title') {
      this.drawHydrophoneBeam(ctx, cx, cy, sim, primaryHue);
    }
    this.drawHydrothermalVents(ctx, cx, cy, camX, camY, sim, dt);
    this.drawSonarWaves(ctx, cx, cy, camX, camY, sim);
    if (sim.appState !== 'title') {
      this.drawPassiveShimmers(ctx, cx, cy, camX, camY, sim);
      this.drawDecoys(ctx, cx, cy, camX, camY, sim);
      this.drawRelicMarkers(ctx, cx, cy, camX, camY, sim);
      this.drawBathysphere(ctx, cx, cy, sim, primaryHue);
    }
    ctx.restore();

    // 6. Mode-specific precision CRT schematics
    if (sim.playMode === 'EXTRACTION') {
      this.drawExtractionVault(ctx, cx, cy, Math.min(w, h), sim);
    } else if (sim.playMode === 'DECRYPTION') {
      this.drawDecryptionOscilloscope(ctx, cx, cy, Math.min(w, h), sim);
    } else if (sim.playMode === 'RESONATOR') {
      this.drawResonatorSchematic(ctx, cx, cy, Math.min(w, h), sim, input);
    } else if (sim.playMode === 'BREACH') {
      this.drawBreachSchematic(ctx, cx, cy, Math.min(w, h), sim, input);
    }

    ctx.restore(); // end shake transform

    // 7. Subtle CRT scanlines, optical curvature vignette, and peripheral threat pulse
    this.drawCrtOptics(ctx, w, h, sim);

    ctx.restore();
  }

  private drawLiveEchoHighlights(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camX: number,
    camY: number,
    w: number,
    h: number,
    sim: GameSimulation
  ): void {
    for (let i = 0; i < sim.echoes.length; i++) {
      const e = sim.echoes[i];
      if (e.age < 0 || e.age > 4.6) continue;
      const sx = cx + (e.x - camX);
      const sy = cy + (e.y - camY);
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;

      const decay = Math.exp(-e.age * 0.62);
      const alpha = e.intensity * decay;
      if (alpha < 0.03) continue;

      const rgb = sim.silentRunning
        ? '255, 46, 76'
        : e.hue === 'crimson'
          ? '255, 46, 76'
          : e.hue === 'amber'
            ? '245, 166, 35'
            : e.hue === 'harmonic'
              ? '139, 247, 255'
              : '56, 242, 184';

      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      if (e.kind === 'stalker') {
        ctx.beginPath();
        ctx.arc(sx, sy, 6 + e.intensity * 8, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.kind === 'relic') {
        ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx - 8, sy - 8, 16, 16);
      } else {
        const size = e.kind === 'debris' || e.kind === 'seal' ? 3.5 : 2.6;
        ctx.fillRect(sx - size * 0.5, sy - size * 0.5, size, size);
      }
    }
  }

  private paintEchoToPersistence(
    pCtx: CanvasRenderingContext2D,
    e: EchoHit,
    sx: number,
    sy: number,
    silentRunning: boolean
  ): void {
    const color = silentRunning
      ? '255, 46, 76'
      : e.hue === 'crimson'
        ? '255, 46, 76'
        : e.hue === 'amber'
          ? '245, 166, 35'
          : e.hue === 'harmonic'
            ? '139, 247, 255'
            : '56, 242, 184';

    if (e.kind === 'stalker') {
      // Terrifying segmented acoustic shadow silhouette
      pCtx.fillStyle = `rgba(${color}, ${(e.intensity * 0.72).toFixed(3)})`;
      pCtx.beginPath();
      pCtx.arc(sx, sy, 10 + e.intensity * 11, 0, Math.PI * 2);
      pCtx.fill();
      pCtx.strokeStyle = `rgba(255, 190, 198, ${(e.intensity * 0.8).toFixed(3)})`;
      pCtx.lineWidth = 1.2;
      pCtx.stroke();
      return;
    }

    if (e.kind === 'relic') {
      pCtx.strokeStyle = `rgba(${color}, 0.95)`;
      pCtx.lineWidth = 1.6;
      pCtx.strokeRect(sx - 9, sy - 9, 18, 18);
      pCtx.beginPath();
      pCtx.arc(sx, sy, 16, 0, Math.PI * 2);
      pCtx.stroke();
      return;
    }

    if (e.kind === 'monolith') {
      pCtx.fillStyle = `rgba(${color}, ${(e.intensity * 0.85).toFixed(3)})`;
      pCtx.fillRect(sx - 3, sy - 3, 6, 6);
      return;
    }

    if (e.kind === 'vent') {
      pCtx.strokeStyle = `rgba(${color}, 0.42)`;
      pCtx.lineWidth = 1;
      pCtx.beginPath();
      pCtx.arc(sx, sy, 22, 0, Math.PI * 2);
      pCtx.stroke();
      return;
    }

    // Crisp phosphor rock/debris echo dot + micro bloom halo
    const r = e.kind === 'debris' || e.kind === 'seal' ? 3.2 : 2.3;
    pCtx.fillStyle = `rgba(${color}, ${(e.intensity * 0.25).toFixed(3)})`;
    pCtx.beginPath();
    pCtx.arc(sx, sy, r * 3.1, 0, Math.PI * 2);
    pCtx.fill();

    pCtx.fillStyle = `rgba(${color}, ${(e.intensity * 0.95).toFixed(3)})`;
    pCtx.beginPath();
    pCtx.arc(sx, sy, r, 0, Math.PI * 2);
    pCtx.fill();
  }

  private drawGraticule(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    hue: string,
    sim: GameSimulation
  ): void {
    ctx.save();
    ctx.strokeStyle = hue;
    ctx.globalAlpha = 0.13;
    ctx.lineWidth = 1;

    // 4 concentric range rings (150m, 300m, 450m, 600m)
    for (let i = 1; i <= 4; i++) {
      const r = (outerR * i) / 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshair axes
    ctx.beginPath();
    ctx.moveTo(cx - outerR - 14, cy);
    ctx.lineTo(cx + outerR + 14, cy);
    ctx.moveTo(cx, cy - outerR - 14);
    ctx.lineTo(cx, cy + outerR + 14);
    ctx.stroke();

    // Precision compass degree ticks around outer bezel
    ctx.globalAlpha = 0.26;
    for (let deg = 0; deg < 360; deg += 10) {
      const rad = ((deg - 90) * Math.PI) / 180;
      const major = deg % 30 === 0;
      const r0 = outerR - (major ? 10 : 5);
      const r1 = outerR;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
      ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
      ctx.stroke();
    }

    // Bearing pip pointing to current active objective node along outer graticule ring
    if (sim.appState === 'playing') {
      const nextRelic = sim.world.relics.find((r) => !r.cracked);
      if (nextRelic) {
        const ang = Math.atan2(nextRelic.y - sim.playerY, nextRelic.x - sim.playerX);
        const bx = cx + Math.cos(ang) * (outerR + 8);
        const by = cy + Math.sin(ang) * (outerR + 8);
        ctx.save();
        ctx.globalAlpha = 0.88;
        ctx.fillStyle = nextRelic.isResonator ? PALETTE.harmonic : PALETTE.amber;
        ctx.translate(bx, by);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-4, -4);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawHydrophoneBeam(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    sim: GameSimulation,
    hue: string
  ): void {
    const halfCone = sim.passiveBoost ? 0.56 : 0.42;
    const len = sim.passiveBoost ? 410 : 320;
    const a0 = sim.hydrophoneAngle - halfCone;
    const a1 = sim.hydrophoneAngle + halfCone;

    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, len);
    const rgb = sim.silentRunning ? '255, 46, 76' : '56, 242, 184';
    grad.addColorStop(0, `rgba(${rgb}, ${sim.passiveBoost ? 0.14 : 0.08})`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, len, a0, a1);
    ctx.closePath();
    ctx.fill();

    // Cone boundary hairlines
    ctx.strokeStyle = hue;
    ctx.globalAlpha = sim.passiveBoost ? 0.36 : 0.2;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * len, cy + Math.sin(a0) * len);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a1) * len, cy + Math.sin(a1) * len);
    ctx.stroke();

    // Center listening reticle line
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(sim.hydrophoneAngle) * 24, cy + Math.sin(sim.hydrophoneAngle) * 24);
    ctx.lineTo(cx + Math.cos(sim.hydrophoneAngle) * 76, cy + Math.sin(sim.hydrophoneAngle) * 76);
    ctx.stroke();

    ctx.restore();
  }

  private drawHydrothermalVents(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camX: number,
    camY: number,
    sim: GameSimulation,
    dt: number
  ): void {
    // Advance pooled bubble offsets
    for (let i = 0; i < MAX_BUBBLES; i++) {
      const b = this.bubbles[i];
      b.y -= b.vy * dt;
      if (b.y < -65) {
        b.y = 55;
        b.x = (Math.random() - 0.5) * 90;
      }
    }

    ctx.save();
    for (let i = 0; i < sim.world.vents.length; i++) {
      const v = sim.world.vents[i];
      const sx = cx + (v.x - camX);
      const sy = cy + (v.y - camY);
      const dist = Math.hypot(v.x - camX, v.y - camY);
      if (dist > 540) continue;

      const vis = Math.max(0.08, Math.min(0.6, 1 - dist / 540));
      ctx.strokeStyle = sim.inVent
        ? `rgba(56, 242, 184, ${(vis * 0.8).toFixed(3)})`
        : `rgba(56, 242, 184, ${(vis * 0.35).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.arc(sx, sy, v.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw slice of pooled bubbles inside vent radius
      const start = (i * 14) % MAX_BUBBLES;
      for (let k = 0; k < 12; k++) {
        const b = this.bubbles[(start + k) % MAX_BUBBLES];
        if (Math.hypot(b.x, b.y) < v.radius * 0.85) {
          ctx.fillStyle = `rgba(110, 250, 210, ${(b.alpha * vis).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx + b.x, sy + b.y, b.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  private drawSonarWaves(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camX: number,
    camY: number,
    sim: GameSimulation
  ): void {
    ctx.save();
    for (let i = 0; i < sim.waves.length; i++) {
      const w = sim.waves[i];
      if (!w.active) continue;
      const sx = cx + (w.x - camX);
      const sy = cy + (w.y - camY);
      const progress = w.radius / w.maxRadius;
      const alpha = Math.max(0, (1 - progress) * (w.power >= 0.8 ? 0.9 : 0.6));

      const color = sim.silentRunning
        ? PALETTE.stealth
        : w.hue === 'amber'
          ? PALETTE.amber
          : w.hue === 'harmonic'
            ? PALETTE.harmonic
            : PALETTE.phosphor;

      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = w.power >= 0.8 ? 2.2 : 1.4;
      ctx.beginPath();
      if (w.coneHalfWidth >= Math.PI - 0.01) {
        ctx.arc(sx, sy, w.radius, 0, Math.PI * 2);
      } else {
        ctx.arc(sx, sy, w.radius, w.coneAngle - w.coneHalfWidth, w.coneAngle + w.coneHalfWidth);
      }
      ctx.stroke();

      // Secondary inner harmonic trailing ring
      if (w.radius > 16) {
        ctx.globalAlpha = alpha * 0.35;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (w.coneHalfWidth >= Math.PI - 0.01) {
          ctx.arc(sx, sy, w.radius - 12, 0, Math.PI * 2);
        } else {
          ctx.arc(
            sx,
            sy,
            w.radius - 12,
            w.coneAngle - w.coneHalfWidth,
            w.coneAngle + w.coneHalfWidth
          );
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPassiveShimmers(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camX: number,
    camY: number,
    sim: GameSimulation
  ): void {
    ctx.save();
    for (let i = 0; i < sim.shimmers.length; i++) {
      const sh = sim.shimmers[i];
      const sx = cx + (sh.x - camX);
      const sy = cy + (sh.y - camY);
      const pulse = 0.65 + 0.35 * Math.sin(sim.time * 11 + i * 2.1);

      const color =
        sh.kind === 'stalker'
          ? PALETTE.stealth
          : sh.kind === 'monolith'
            ? PALETTE.harmonic
            : sh.kind === 'relic'
              ? PALETTE.amber
              : PALETTE.phosphor;

      ctx.strokeStyle = color;
      ctx.globalAlpha = sh.intensity * pulse * 0.78;
      ctx.lineWidth = 1.4;
      const r = 10 + (1 - pulse) * 14;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Acoustic shimmer waveform ticks
      ctx.beginPath();
      ctx.moveTo(sx - 8, sy);
      ctx.lineTo(sx - 3, sy - 4 * pulse);
      ctx.lineTo(sx + 3, sy + 4 * pulse);
      ctx.lineTo(sx + 8, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawDecoys(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camX: number,
    camY: number,
    sim: GameSimulation
  ): void {
    ctx.save();
    for (let i = 0; i < sim.decoysActive.length; i++) {
      const d = sim.decoysActive[i];
      if (!d.active) continue;
      const sx = cx + (d.x - camX);
      const sy = cy + (d.y - camY);
      ctx.strokeStyle = PALETTE.amber;
      ctx.fillStyle = PALETTE.amber;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 6);
      ctx.lineTo(sx + 6, sy);
      ctx.lineTo(sx, sy + 6);
      ctx.lineTo(sx - 6, sy);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawRelicMarkers(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    camX: number,
    camY: number,
    sim: GameSimulation
  ): void {
    ctx.save();
    for (let i = 0; i < sim.world.relics.length; i++) {
      const r = sim.world.relics[i];
      if (r.isResonator && !sim.world.sealOpen) continue;
      const sx = cx + (r.x - camX);
      const sy = cy + (r.y - camY);
      const dist = Math.hypot(r.x - camX, r.y - camY);
      if (dist > 340) continue;

      const vis = Math.max(0.15, 1 - dist / 340);
      const color = r.cracked
        ? PALETTE.phosphorDim
        : r.isResonator
          ? PALETTE.harmonic
          : PALETTE.amber;

      ctx.strokeStyle = color;
      ctx.globalAlpha = vis * 0.9;
      ctx.lineWidth = 1.6;

      if (r.isResonator) {
        // Draw colossal monolith subtle pulsing core at 10,920m
        const mSx = cx + (0 - camX);
        const mSy = cy + (3350 - camY);
        const pulse = 0.5 + 0.5 * Math.sin(sim.time * 2.4);
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
          const px = mSx + Math.cos(a) * (108 + pulse * 6);
          const py = mSy + Math.sin(a) * (108 + pulse * 6);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      } else {
        // Black box docking brackets when close
        const s = 12;
        ctx.strokeRect(sx - s, sy - s, s * 2, s * 2);
        if (!r.cracked && dist < 115) {
          ctx.font = '600 11px "JetBrains Mono", monospace';
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.fillText(r.code, sx, sy - 20);
          if (dist <= r.radius + 76) {
            ctx.fillText('[E / ✕] DOCK', sx, sy + 28);
          }
        }
      }
    }
    ctx.restore();
  }

  private drawBathysphere(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    sim: GameSimulation,
    hue: string
  ): void {
    ctx.save();
    ctx.translate(cx, cy);

    // R2 Sonar Capacitor charge arc right around hull
    if (sim.r2Prev > 0.08 && sim.playMode === 'NAVIGATION') {
      const charge = Math.min(1, sim.r2Prev);
      const pastDetent = charge >= 0.72;
      ctx.strokeStyle = pastDetent ? PALETTE.amber : hue;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 26, -Math.PI * 0.5, -Math.PI * 0.5 + charge * Math.PI * 2);
      ctx.stroke();

      // Breakaway detent tick at 72%
      const detentAng = -Math.PI * 0.5 + 0.72 * Math.PI * 2;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(detentAng) * 22, Math.sin(detentAng) * 22);
      ctx.lineTo(Math.cos(detentAng) * 30, Math.sin(detentAng) * 30);
      ctx.stroke();
    }

    // Outer pressure sphere ring
    ctx.strokeStyle = hue;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.stroke();

    // Inner core dot
    ctx.fillStyle = hue;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();

    // Heading prow tick
    ctx.rotate(sim.playerHeading);
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(21, 0);
    ctx.moveTo(11, -5);
    ctx.lineTo(17, 0);
    ctx.lineTo(11, 5);
    ctx.stroke();

    ctx.restore();
  }

  private drawExtractionVault(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    sim: GameSimulation
  ): void {
    const ex = sim.extraction;
    const baseR = Math.min(230, minDim * 0.31);
    const activeColor = ex.overTorqueFlash > 0 ? PALETTE.stealth : PALETTE.amber;

    ctx.save();
    // Dark CRT backdrop disc so amber vault schematic has razor contrast
    ctx.fillStyle = 'rgba(3, 6, 5, 0.88)';
    ctx.beginPath();
    ctx.arc(cx, cy, baseR + 46, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = activeColor;
    ctx.lineWidth = 1.2;
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR + 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Concentric tumbler rings
    for (let i = 0; i < ex.totalRings; i++) {
      const r = baseR * (0.45 + (i / Math.max(1, ex.totalRings - 1)) * 0.52);
      const locked = i < ex.ringIndex;
      const active = i === ex.ringIndex;

      ctx.strokeStyle = locked
        ? PALETTE.phosphor
        : active
          ? activeColor
          : 'rgba(245, 166, 35, 0.25)';
      ctx.lineWidth = active ? 2.4 : 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Calibration tick marks on active ring
      if (active) {
        const proximity = Math.max(0, 1 - ex.sweetSpotError / 0.85);
        for (let t = 0; t < 36; t++) {
          const a = (t / 36) * Math.PI * 2;
          const tickLen = t % 3 === 0 ? 8 : 4;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * (r - tickLen), cy + Math.sin(a) * (r - tickLen));
          ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          ctx.stroke();
        }

        // Acoustic resonance halo ripple (subtle visual echo of the blind tactile notch proximity)
        if (proximity > 0.15) {
          ctx.save();
          ctx.strokeStyle = ex.inSweetSpot ? PALETTE.phosphor : PALETTE.amber;
          ctx.globalAlpha = 0.2 + proximity * 0.65;
          ctx.lineWidth = ex.inSweetSpot ? 2.4 : 1.2;
          ctx.beginPath();
          for (let s = 0; s <= 72; s++) {
            const ang = (s / 72) * Math.PI * 2;
            const wave =
              Math.sin(ang * 12 + sim.time * (10 + proximity * 22)) *
              (2 + proximity * (ex.inSweetSpot ? 9 : 5));
            const rr = r + 14 + wave;
            const px = cx + Math.cos(ang) * rr;
            const py = cy + Math.sin(ang) * rr;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }

        // Rotating dial pointer (player's Left Stick / A-D position)
        ctx.save();
        ctx.strokeStyle = ex.inSweetSpot ? PALETTE.phosphor : '#fff5df';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ex.dialAngle) * (r - 18), cy + Math.sin(ex.dialAngle) * (r - 18));
        ctx.lineTo(cx + Math.cos(ex.dialAngle) * (r + 16), cy + Math.sin(ex.dialAngle) * (r + 16));
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hairline Vernier R2 Spring Tension Gauge (right side of vault)
    const gx = cx + baseR + 74;
    const gyTop = cy - baseR * 0.78;
    const gHeight = baseR * 1.56;
    const gWidth = 26;

    ctx.strokeStyle = 'rgba(245, 166, 35, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(gx, gyTop, gWidth, gHeight);

    // Target pressure band
    const bandTop = gyTop + gHeight * (1 - ex.targetMax);
    const bandBot = gyTop + gHeight * (1 - ex.targetMin);
    ctx.fillStyle = ex.inSweetSpot ? 'rgba(56, 242, 184, 0.34)' : 'rgba(245, 166, 35, 0.22)';
    ctx.fillRect(gx + 1, bandTop, gWidth - 2, bandBot - bandTop);
    ctx.strokeStyle = ex.inSweetSpot ? PALETTE.phosphor : PALETTE.amber;
    ctx.strokeRect(gx + 1, bandTop, gWidth - 2, bandBot - bandTop);

    // Over-torque crimson redline
    const redY = gyTop + gHeight * (1 - ex.overTorqueLimit);
    ctx.fillStyle = 'rgba(255, 46, 76, 0.25)';
    ctx.fillRect(gx + 1, gyTop + 1, gWidth - 2, Math.max(0, redY - gyTop - 1));
    ctx.strokeStyle = PALETTE.stealth;
    ctx.beginPath();
    ctx.moveTo(gx - 6, redY);
    ctx.lineTo(gx + gWidth + 6, redY);
    ctx.stroke();

    // Live R2 tension needle & fill
    const fillH = gHeight * Math.min(1, ex.r2Tension);
    ctx.fillStyle =
      ex.r2Tension >= ex.overTorqueLimit
        ? PALETTE.stealth
        : ex.inSweetSpot && ex.r2Tension >= ex.targetMin && ex.r2Tension <= ex.targetMax
          ? PALETTE.phosphor
          : PALETTE.amber;
    ctx.fillRect(gx + 5, gyTop + gHeight - fillH, gWidth - 10, fillH);

    // Pin hold seating progress arc at center
    if (ex.holdProgress > 0.01) {
      ctx.strokeStyle = PALETTE.phosphor;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 34, -Math.PI * 0.5, -Math.PI * 0.5 + ex.holdProgress * Math.PI * 2);
      ctx.stroke();
    }

    // Crisp monochrome instrumentation labels
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = activeColor;
    ctx.textAlign = 'center';
    ctx.fillText(`TUMBLER RING 0${ex.ringIndex + 1} / 0${ex.totalRings}`, cx, cy - baseR - 22);
    ctx.fillStyle = ex.inSweetSpot ? PALETTE.phosphor : '#f5d298';
    ctx.fillText(
      ex.overTorqueFlash > 0
        ? 'OVER-TORQUE CLANG!'
        : ex.inSweetSpot
          ? 'DETENT LOCKED · HOLD R2 IN BAND'
          : 'SWEEP DIAL · LISTEN & FEEL NOTCH',
      cx,
      cy + baseR + 28
    );

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.amber;
    ctx.fillText('R2 TENSION', gx - 6, gyTop - 10);
    ctx.fillStyle = PALETTE.stealth;
    ctx.fillText('MAX', gx + gWidth + 8, redY + 4);

    ctx.restore();
  }

  private drawDecryptionOscilloscope(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    sim: GameSimulation
  ): void {
    const dec = sim.decryption;
    const boxW = Math.min(540, minDim * 0.78);
    const boxH = 260;
    const x0 = cx - boxW * 0.5;
    const y0 = cy - boxH * 0.5;

    ctx.save();
    ctx.fillStyle = 'rgba(3, 6, 5, 0.92)';
    ctx.fillRect(x0 - 24, y0 - 38, boxW + 48, boxH + 108);
    ctx.strokeStyle = dec.decoded ? PALETTE.phosphor : PALETTE.amber;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x0 - 24, y0 - 38, boxW + 48, boxH + 108);

    // Oscilloscope grid
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const gx = x0 + (boxW * i) / 8;
      ctx.beginPath();
      ctx.moveTo(gx, y0);
      ctx.lineTo(gx, y0 + 145);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(x0, y0 + 72.5);
    ctx.lineTo(x0 + boxW, y0 + 72.5);
    ctx.stroke();

    // Reference clean wave (amber faint)
    const scopeMidY = y0 + 72.5;
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let px = 0; px <= boxW; px += 4) {
      const t = px / boxW;
      const y = scopeMidY + Math.sin(t * Math.PI * 8 + sim.time * 4) * 34;
      if (px === 0) ctx.moveTo(x0 + px, y);
      else ctx.lineTo(x0 + px, y);
    }
    ctx.stroke();

    // Player-tuned shortwave signal (converges onto clean phase as tunerPos -> targetFreq)
    const err = dec.tunerPos - dec.targetFreq;
    const noiseAmp = (1 - dec.phaseCoherence) * 36;
    ctx.strokeStyle = dec.phaseCoherence > 0.76 ? PALETTE.phosphor : PALETTE.amber;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let px = 0; px <= boxW; px += 3) {
      const t = px / boxW;
      const freqShift = 8 + err * 24;
      const carrier = Math.sin(t * Math.PI * freqShift + sim.time * 4) * 34;
      const jitter =
        Math.sin(px * 0.73 + sim.time * 45) * Math.cos(px * 0.29 - sim.time * 31) * noiseAmp;
      const y = scopeMidY + carrier + jitter;
      if (px === 0) ctx.moveTo(x0 + px, y);
      else ctx.lineTo(x0 + px, y);
    }
    ctx.stroke();

    // Horizontal Touchpad Analog Frequency Rail
    const railY = y0 + 186;
    ctx.strokeStyle = 'rgba(245, 166, 35, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, railY - 12, boxW, 24);

    // Subtle ticks
    for (let i = 0; i <= 20; i++) {
      const tx = x0 + (boxW * i) / 20;
      ctx.beginPath();
      ctx.moveTo(tx, railY - 12);
      ctx.lineTo(tx, railY - 5);
      ctx.stroke();
    }

    // Current slider head
    const headX = x0 + dec.tunerPos * boxW;
    ctx.fillStyle = dec.phaseCoherence > 0.76 ? PALETTE.phosphor : PALETTE.amber;
    ctx.fillRect(headX - 4, railY - 16, 8, 32);

    // Phase lock progress bar
    const lockY = y0 + 228;
    ctx.strokeStyle = 'rgba(56, 242, 184, 0.35)';
    ctx.strokeRect(x0, lockY, boxW, 10);
    ctx.fillStyle = PALETTE.phosphor;
    ctx.fillRect(x0 + 1, lockY + 1, (boxW - 2) * dec.lockProgress, 8);

    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = dec.decoded ? PALETTE.phosphor : PALETTE.amber;
    ctx.textAlign = 'center';
    ctx.fillText(
      dec.decoded
        ? 'PHASE LOCKED · TELEMETRY ARCHIVED'
        : `ANALOG TAPE DECRYPTION · PHASE COHERENCE ${Math.round(dec.phaseCoherence * 100)}%`,
      cx,
      y0 - 14
    );
    ctx.fillStyle = '#d6f7ec';
    ctx.fillText(
      'SLIDE DUALSENSE TOUCHPAD · DRAG MOUSE · OR A / D TO TUNE CARRIER',
      cx,
      y0 + boxH + 54
    );
    ctx.restore();
  }

  private drawResonatorSchematic(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    sim: GameSimulation,
    input: ControllerState
  ): void {
    const res = sim.resonator;
    const r = Math.min(240, minDim * 0.33);

    ctx.save();
    // Luminous geometric octagon standing-wave pattern
    const pulse = 0.5 + 0.5 * Math.sin(sim.time * 3.5);
    ctx.strokeStyle = PALETTE.harmonic;
    ctx.lineWidth = 1.6;
    for (let layer = 0; layer < 3; layer++) {
      const lr = r * (0.45 + layer * 0.25) + pulse * 6;
      ctx.globalAlpha = 0.25 + (res.phase === 'COMPLETE' ? 0.55 : 0.2);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + sim.time * (layer % 2 === 0 ? 0.12 : -0.09);
        const px = cx + Math.cos(a) * lr;
        const py = cy + Math.sin(a) * lr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.harmonic;

    if (res.phase === 'AWAIT_PING') {
      ctx.fillText('NODE 04 // 10,920m · FIRE FULL R2 SONAR PING TO CONTACT', cx, cy - r - 24);
    } else if (res.phase === 'CARDINAL_SYNC') {
      const targetAng = res.cardinalAngles[res.cardinalIndex];
      const tx = cx + Math.cos(targetAng) * (r * 0.88);
      const ty = cy + Math.sin(targetAng) * (r * 0.88);
      ctx.strokeStyle = PALETTE.amber;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(tx, ty, 18 + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();

      // Player aim ray
      ctx.strokeStyle = PALETTE.phosphor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        cx + Math.cos(sim.hydrophoneAngle) * (r * 0.92),
        cy + Math.sin(sim.hydrophoneAngle) * (r * 0.92)
      );
      ctx.stroke();

      // Hold progress ring
      ctx.strokeStyle = PALETTE.harmonic;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(tx, ty, 24, -Math.PI * 0.5, -Math.PI * 0.5 + res.cardinalHold * Math.PI * 2);
      ctx.stroke();

      ctx.fillText(
        `CARDINAL HARMONIC ${res.cardinalIndex + 1} / 3 · AIM HYDROPHONE AT ECHO BEACON`,
        cx,
        cy - r - 24
      );
    } else if (res.phase === 'RESONANCE_PULL') {
      ctx.strokeStyle = 'rgba(139, 247, 255, 0.35)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 78, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = input.r2 >= 0.74 ? PALETTE.phosphor : PALETTE.amber;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, 78, -Math.PI * 0.5, -Math.PI * 0.5 + res.resonanceHold * Math.PI * 2);
      ctx.stroke();

      ctx.fillText('PULL & HOLD R2 / SPACE PAST DETENT TO SYNCHRONIZE', cx, cy - r - 24);
    } else if (res.phase === 'PHASE_TUNE') {
      const barW = 340;
      const bx = cx - barW * 0.5;
      const by = cy + r * 0.55;
      ctx.strokeStyle = PALETTE.harmonic;
      ctx.strokeRect(bx, by - 10, barW, 20);
      ctx.fillStyle = PALETTE.phosphor;
      ctx.fillRect(bx + res.tunerPos * barW - 4, by - 14, 8, 28);
      ctx.fillStyle = PALETTE.harmonic;
      ctx.fillRect(bx, by + 22, barW * res.phaseHold, 6);
      ctx.fillText('SWEEP TOUCHPAD / DRAG MOUSE TO LOCK FINAL CARRIER PHASE', cx, cy - r - 24);
    } else if (res.phase === 'COMPLETE') {
      ctx.font = '700 16px "Chakra Petch", sans-serif';
      ctx.fillStyle = '#e6ffff';
      ctx.fillText('HARMONIC CAVITY SYNCHRONIZED · 10,920 m', cx, cy - 8);
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillStyle = PALETTE.phosphor;
      ctx.fillText('ORPHEUS SIGNATURE RECOVERED · ASCENT BALLAST UNLOCKED', cx, cy + 18);
    }

    ctx.restore();
  }

  private drawBreachSchematic(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    minDim: number,
    sim: GameSimulation,
    input: ControllerState
  ): void {
    const br = sim.breach;
    const boxW = Math.min(440, minDim * 0.7);
    const x0 = cx - boxW * 0.5;
    const y0 = cy - 110;
    const strobe = 0.65 + 0.35 * Math.sin(sim.time * 18);

    ctx.save();
    ctx.fillStyle = 'rgba(18, 4, 7, 0.9)';
    ctx.fillRect(x0 - 20, y0 - 24, boxW + 40, 236);
    ctx.strokeStyle = `rgba(255, 46, 76, ${strobe.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 - 20, y0 - 24, boxW + 40, 236);

    ctx.font = '700 16px "Chakra Petch", sans-serif';
    ctx.fillStyle = PALETTE.stealth;
    ctx.textAlign = 'center';
    ctx.fillText('EMERGENCY BULKHEAD BREACH', cx, y0 + 8);

    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#ffd5dc';
    ctx.fillText(
      `HOLD BOTH L2 + R2 (SHIFT + SPACE) · ${br.timeRemaining.toFixed(1)}s`,
      cx,
      y0 + 34
    );

    // Dual hydraulic clamp meters (L2 & R2)
    const meterW = (boxW - 24) * 0.5;
    const drawClamp = (mx: number, label: string, val: number) => {
      const engaged = val >= 0.65;
      ctx.strokeStyle = engaged ? PALETTE.phosphor : PALETTE.stealth;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(mx, y0 + 56, meterW, 24);
      ctx.fillStyle = engaged ? 'rgba(56, 242, 184, 0.65)' : 'rgba(255, 46, 76, 0.45)';
      ctx.fillRect(mx + 2, y0 + 58, (meterW - 4) * Math.min(1, val), 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.fillText(label, mx + meterW * 0.5, y0 + 72);
    };

    drawClamp(x0, 'L2 / SHIFT CLAMP', input.l2);
    drawClamp(x0 + meterW + 24, 'R2 / SPACE CLAMP', input.r2);

    // Master bulkhead seal progress bar
    ctx.strokeStyle = PALETTE.phosphor;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x0, y0 + 114, boxW, 26);
    ctx.fillStyle = PALETTE.phosphor;
    ctx.fillRect(x0 + 2, y0 + 116, (boxW - 4) * br.clampProgress, 22);

    ctx.fillStyle = '#d6f7ec';
    ctx.fillText(
      `SEAL PROGRESS ${Math.round(br.clampProgress * 100)}%`,
      cx,
      y0 + 164
    );
    ctx.restore();
  }

  private drawCrtOptics(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    sim: GameSimulation
  ): void {
    // Single-blit pre-baked scanlines + optical vignette
    ctx.drawImage(this.overlayCanvas, 0, 0, w, h);

    // Lightweight peripheral crimson alarm pulse during breach or extreme threat
    if (sim.playMode === 'BREACH' || sim.threatLevel >= 4) {
      const pulse = 0.14 + 0.12 * Math.sin(sim.time * 10);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 46, 76, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 28;
      ctx.strokeRect(0, 0, w, h);
      ctx.restore();
    }
  }
}
