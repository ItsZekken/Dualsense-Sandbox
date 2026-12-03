import type {
  ChassisSpec,
  GhostFrame,
  StageDefinition,
  Vec2,
  VehiclePhysicsState,
} from '../types/motorsport';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  kind: 'gravel' | 'water' | 'smoke' | 'spark';
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

const MAX_PARTICLES = 240;
const LAYER_SCALE = 1.0; // 1:1 razor-sharp architectural linework with viewport-culled 9-arg drawImage blit

export class ArchitecturalTrackRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private staticCanvas: HTMLCanvasElement;
  private staticCtx: CanvasRenderingContext2D;
  private marksCanvas: HTMLCanvasElement;
  private marksCtx: CanvasRenderingContext2D;

  private stage: StageDefinition;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  // Camera state
  private camX = 0;
  private camY = 0;
  private camZoom = 1;
  private shakeTrauma = 0;

  // Previous wheel positions for continuous tire mark strokes
  private prevWheels: { fl: Vec2; fr: Vec2; rl: Vec2; rr: Vec2 } | null = null;

  // Zero-GC particle ring buffer
  private particles: Particle[] = [];
  private particleCursor = 0;
  private rainDrops: RainDrop[] = [];

  constructor(canvas: HTMLCanvasElement, initialStage: StageDefinition) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;

    this.staticCanvas = document.createElement('canvas');
    const sCtx = this.staticCanvas.getContext('2d', { alpha: false });
    if (!sCtx) throw new Error('Could not acquire offscreen static canvas');
    this.staticCtx = sCtx;

    this.marksCanvas = document.createElement('canvas');
    const mCtx = this.marksCanvas.getContext('2d');
    if (!mCtx) throw new Error('Could not acquire offscreen marks canvas');
    this.marksCtx = mCtx;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 1,
        size: 2,
        kind: 'gravel',
      });
    }

    for (let i = 0; i < 110; i++) {
      this.rainDrops.push({
        x: Math.random() * 1600,
        y: Math.random() * 1000,
        len: 14 + Math.random() * 20,
        speed: 780 + Math.random() * 440,
        alpha: 0.16 + Math.random() * 0.24,
      });
    }

    this.stage = initialStage;
    this.setStage(initialStage);
  }

  public resize(cssWidth: number, cssHeight: number): void {
    this.width = Math.max(320, Math.floor(cssWidth));
    this.height = Math.max(240, Math.floor(cssHeight));
    // Strict 60fps integrated-GPU friendly cap at 1.5
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  }

  public setStage(stage: StageDefinition): void {
    this.stage = stage;
    this.prevWheels = null;
    this.camX = stage.spawn.x;
    this.camY = stage.spawn.y;
    this.camZoom = 1.05;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
    }

    const w = Math.ceil(stage.worldWidth * LAYER_SCALE);
    const h = Math.ceil(stage.worldHeight * LAYER_SCALE);
    this.staticCanvas.width = w;
    this.staticCanvas.height = h;
    this.marksCanvas.width = w;
    this.marksCanvas.height = h;
    this.marksCtx.clearRect(0, 0, w, h);

    this.bakeStaticBlueprint();
  }

  public clearMarks(): void {
    this.marksCtx.clearRect(0, 0, this.marksCanvas.width, this.marksCanvas.height);
    this.prevWheels = null;
  }

  public resetCameraToCar(state: VehiclePhysicsState): void {
    this.camX = state.x;
    this.camY = state.y;
    this.prevWheels = null;
  }

  private getPalette(night: boolean) {
    if (night) {
      return {
        bg: '#0b0d11',
        gridMinor: 'rgba(226, 232, 240, 0.045)',
        gridMajor: 'rgba(226, 232, 240, 0.10)',
        contour: 'rgba(148, 163, 184, 0.14)',
        ink: '#e5e9f0',
        inkMuted: 'rgba(229, 233, 240, 0.45)',
        tarmac: '#141820',
        wet: '#111927',
        gravel: '#191d24',
        wood: '#231e19',
        curbRed: '#e03424',
        curbWhite: '#dce2ec',
        puddleFill: 'rgba(27, 92, 255, 0.28)',
        puddleStroke: 'rgba(96, 165, 250, 0.72)',
        tunnelBg: 'rgba(9, 11, 16, 0.78)',
        tunnelHatch: 'rgba(229, 233, 240, 0.14)',
        carBody: '#f4f6fa',
        carStroke: '#0b0d11',
      };
    }
    return {
      bg: '#f2ede4',
      gridMinor: 'rgba(20, 20, 22, 0.055)',
      gridMajor: 'rgba(20, 20, 22, 0.12)',
      contour: 'rgba(20, 20, 22, 0.13)',
      ink: '#141416',
      inkMuted: 'rgba(20, 20, 22, 0.50)',
      tarmac: '#e6dfd3',
      wet: '#dce3ee',
      gravel: '#dfd4c1',
      wood: '#d8c5a8',
      curbRed: '#e03424',
      curbWhite: '#f8f5ef',
      puddleFill: 'rgba(27, 92, 255, 0.18)',
      puddleStroke: 'rgba(27, 92, 255, 0.65)',
      tunnelBg: 'rgba(242, 237, 228, 0.78)',
      tunnelHatch: 'rgba(20, 20, 22, 0.16)',
      carBody: '#141416',
      carStroke: '#f2ede4',
    };
  }

  private bakeStaticBlueprint(): void {
    const stage = this.stage;
    const night = stage.theme === 'night';
    const pal = this.getPalette(night);
    const ctx = this.staticCtx;

    ctx.save();
    ctx.scale(LAYER_SCALE, LAYER_SCALE);

    // 1. Base drafting paper / wet-slate obsidian field
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, stage.worldWidth, stage.worldHeight);

    // 2. Architectural coordinate grid (minor 80u, major 400u)
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.gridMinor;
    ctx.beginPath();
    for (let x = 0; x <= stage.worldWidth; x += 80) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, stage.worldHeight);
    }
    for (let y = 0; y <= stage.worldHeight; y += 80) {
      ctx.moveTo(0, y);
      ctx.lineTo(stage.worldWidth, y);
    }
    ctx.stroke();

    ctx.strokeStyle = pal.gridMajor;
    ctx.beginPath();
    for (let x = 0; x <= stage.worldWidth; x += 400) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, stage.worldHeight);
    }
    for (let y = 0; y <= stage.worldHeight; y += 400) {
      ctx.moveTo(0, y);
      ctx.lineTo(stage.worldWidth, y);
    }
    ctx.stroke();

    // Registration crosshairs at major intersections
    ctx.fillStyle = pal.inkMuted;
    ctx.font = '500 11px "JetBrains Mono", monospace';
    for (let x = 400; x < stage.worldWidth; x += 800) {
      for (let y = 400; y < stage.worldHeight; y += 800) {
        ctx.strokeStyle = pal.inkMuted;
        ctx.beginPath();
        ctx.moveTo(x - 7, y);
        ctx.lineTo(x + 7, y);
        ctx.moveTo(x, y - 7);
        ctx.lineTo(x, y + 7);
        ctx.stroke();
        ctx.fillText(`${x / 10}E·${y / 10}N`, x + 9, y - 6);
      }
    }

    // 3. Topographic elevation contours
    ctx.strokeStyle = pal.contour;
    ctx.lineWidth = 1.25;
    for (const loop of stage.contours) {
      if (loop.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(loop[0].x, loop[0].y);
      for (let i = 1; i < loop.length; i++) {
        ctx.lineTo(loop[i].x, loop[i].y);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // 4. Render either Proving Ground architectural zones or Closed Circuit spline
    if (!stage.isCircuit) {
      this.bakeProvingGround(ctx, pal);
    } else {
      this.bakeCircuitTrack(ctx, pal);
    }

    // 5. Standing Water Puddles (Cobalt architectural contours)
    for (const p of stage.puddles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);

      ctx.fillStyle = pal.puddleFill;
      ctx.strokeStyle = pal.puddleStroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner ripple contour
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx * 0.66, p.ry * 0.64, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.restore();
  }

  private bakeProvingGround(
    ctx: CanvasRenderingContext2D,
    pal: ReturnType<ArchitecturalTrackRenderer['getPalette']>
  ): void {
    const stage = this.stage;

    // Perimeter technical boundary frame
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(90, 90, stage.worldWidth - 180, stage.worldHeight - 180);

    // Concentric Skidpad Circles
    for (const c of stage.circles) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.outerRadius, 0, Math.PI * 2);
      ctx.arc(c.x, c.y, c.innerRadius, 0, Math.PI * 2, true);
      ctx.fillStyle = c.surface === 'wet' ? pal.wet : pal.tarmac;
      ctx.fill();

      // Architectural radii & degree ticks
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.outerRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.innerRadius, 0, Math.PI * 2);
      ctx.stroke();

      if (c.surface === 'tarmac') {
        ctx.strokeStyle = pal.inkMuted;
        ctx.lineWidth = 1;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, (c.innerRadius + c.outerRadius) * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Compass spokes & degree ticks every 30 deg
        for (let a = 0; a < 360; a += 30) {
          const rad = (a * Math.PI) / 180;
          ctx.beginPath();
          ctx.moveTo(c.x + Math.cos(rad) * c.innerRadius, c.y + Math.sin(rad) * c.innerRadius);
          ctx.lineTo(c.x + Math.cos(rad) * c.outerRadius, c.y + Math.sin(rad) * c.outerRadius);
          ctx.stroke();
        }
        ctx.fillStyle = pal.ink;
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.fillText(c.label, c.x - 190, c.y - c.outerRadius - 14);
      } else {
        ctx.fillStyle = '#1b5cff';
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.fillText('WET RING · μ 0.74', c.x - 62, c.y + 4);
      }
      ctx.restore();
    }

    // Rectangular Test Zones
    for (const z of stage.zones) {
      ctx.save();
      let fill = pal.tarmac;
      if (z.surface === 'gravel') fill = pal.gravel;
      else if (z.surface === 'wet') fill = pal.wet;
      else if (z.surface === 'wood') fill = pal.wood;

      ctx.fillStyle = fill;
      ctx.fillRect(z.x, z.y, z.w, z.h);

      // Surface micro-patterning
      if (z.surface === 'gravel') {
        ctx.fillStyle = 'rgba(20, 20, 22, 0.14)';
        for (let gx = z.x + 14; gx < z.x + z.w - 10; gx += 26) {
          for (let gy = z.y + 14; gy < z.y + z.h - 10; gy += 26) {
            const jx = Math.sin(gx * 0.17 + gy * 0.09) * 8;
            const jy = Math.cos(gx * 0.11 - gy * 0.13) * 8;
            ctx.fillRect(gx + jx, gy + jy, 2.5, 2.5);
          }
        }
      } else if (z.surface === 'wood') {
        ctx.strokeStyle = 'rgba(20, 20, 22, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let px = z.x; px <= z.x + z.w; px += 20) {
          ctx.moveTo(px, z.y);
          ctx.lineTo(px, z.y + z.h);
        }
        ctx.stroke();
      } else if (z.surface === 'wet') {
        ctx.strokeStyle = 'rgba(27, 92, 255, 0.18)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let wx = z.x + 20; wx < z.x + z.w; wx += 45) {
          ctx.moveTo(wx, z.y);
          ctx.lineTo(wx, z.y + z.h);
        }
        ctx.stroke();
      }

      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(z.x, z.y, z.w, z.h);

      // Architectural zone callout label
      ctx.fillStyle = pal.ink;
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText(z.label, z.x + 14, z.y - 24);
      if (z.sublabel) {
        ctx.fillStyle = pal.inkMuted;
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(z.sublabel, z.x + 14, z.y - 8);
      }
      ctx.restore();
    }

    // Painted Apex Rumble Strips
    for (const curb of stage.curbs) {
      const dx = curb.x2 - curb.x1;
      const dy = curb.y2 - curb.y1;
      const len = Math.hypot(dx, dy) || 1;
      const angle = Math.atan2(dy, dx);
      const seg = 24;
      const count = Math.ceil(len / seg);

      ctx.save();
      ctx.translate(curb.x1, curb.y1);
      ctx.rotate(angle);
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = i % 2 === 0 ? pal.curbRed : pal.curbWhite;
        ctx.fillRect(i * seg, -curb.width * 0.5, Math.min(seg, len - i * seg), curb.width);
      }
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0, -curb.width * 0.5, len, curb.width);
      ctx.restore();
    }

    // Slalom Gate Markers
    for (const g of stage.slalomGates) {
      ctx.save();
      ctx.strokeStyle = pal.curbRed;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(g.x, g.y - g.width * 0.5);
      ctx.lineTo(g.x, g.y + g.width * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

      // Gate pylons
      ctx.fillStyle = pal.curbRed;
      ctx.beginPath();
      ctx.arc(g.x, g.y - g.width * 0.5, 6, 0, Math.PI * 2);
      ctx.arc(g.x, g.y + g.width * 0.5, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.ink;
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText(`G0${g.index}`, g.x - 10, g.y - g.width * 0.5 - 10);
      ctx.restore();
    }
  }

  private bakeCircuitTrack(
    ctx: CanvasRenderingContext2D,
    pal: ReturnType<ArchitecturalTrackRenderer['getPalette']>
  ): void {
    const pts = this.stage.points;
    const n = pts.length;
    if (n < 4) return;

    // 1. Gravel runoff shoulder outline (outer boundary)
    ctx.save();
    ctx.strokeStyle = pal.inkMuted;
    ctx.lineWidth = 1;
    ctx.setLineDash([10, 8]);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const p = pts[i % n];
        const x = p.x + p.nx * side * (p.width + 88);
        const y = p.y + p.ny * side * (p.width + 88);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // 2. Paint road segments quad-by-quad so multi-surface transitions (gravel -> wood -> tarmac) are razor sharp
    for (let i = 0; i < n; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];

      let fill = pal.tarmac;
      if (p1.surface === 'gravel') fill = pal.gravel;
      else if (p1.surface === 'wet') fill = pal.wet;
      else if (p1.surface === 'wood') fill = pal.wood;

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(p1.x - p1.nx * p1.width, p1.y - p1.ny * p1.width);
      ctx.lineTo(p1.x + p1.nx * p1.width, p1.y + p1.ny * p1.width);
      ctx.lineTo(p2.x + p2.nx * p2.width, p2.y + p2.ny * p2.width);
      ctx.lineTo(p2.x - p2.nx * p2.width, p2.y - p2.ny * p2.width);
      ctx.closePath();
      ctx.fill();

      // Wooden bridge plank cross-lines
      if (p1.surface === 'wood') {
        ctx.strokeStyle = this.stage.theme === 'night' ? 'rgba(229,233,240,0.22)' : 'rgba(20,20,22,0.32)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p1.x - p1.nx * p1.width, p1.y - p1.ny * p1.width);
        ctx.lineTo(p1.x + p1.nx * p1.width, p1.y + p1.ny * p1.width);
        ctx.stroke();
      } else if (p1.surface === 'gravel' && i % 2 === 0) {
        // Subtle architectural gravel stipple
        ctx.fillStyle = this.stage.theme === 'night' ? 'rgba(229,233,240,0.12)' : 'rgba(20,20,22,0.14)';
        for (let k = -0.7; k <= 0.7; k += 0.45) {
          const j = Math.sin(i * 7.3 + k * 11) * 14;
          ctx.fillRect(p1.x + p1.nx * (p1.width * k) + j, p1.y + p1.ny * (p1.width * k), 2.6, 2.6);
        }
      }

      // Painted red/white apex curbs
      const curbW = 14;
      if (p1.curbLeft) {
        ctx.fillStyle = i % 2 === 0 ? pal.curbRed : pal.curbWhite;
        ctx.beginPath();
        ctx.moveTo(p1.x - p1.nx * (p1.width - 4), p1.y - p1.ny * (p1.width - 4));
        ctx.lineTo(p1.x - p1.nx * (p1.width + curbW), p1.y - p1.ny * (p1.width + curbW));
        ctx.lineTo(p2.x - p2.nx * (p2.width + curbW), p2.y - p2.ny * (p2.width + curbW));
        ctx.lineTo(p2.x - p2.nx * (p2.width - 4), p2.y - p2.ny * (p2.width - 4));
        ctx.closePath();
        ctx.fill();
      }
      if (p1.curbRight) {
        ctx.fillStyle = i % 2 === 0 ? pal.curbRed : pal.curbWhite;
        ctx.beginPath();
        ctx.moveTo(p1.x + p1.nx * (p1.width - 4), p1.y + p1.ny * (p1.width - 4));
        ctx.lineTo(p1.x + p1.nx * (p1.width + curbW), p1.y + p1.ny * (p1.width + curbW));
        ctx.lineTo(p2.x + p2.nx * (p2.width + curbW), p2.y + p2.ny * (p2.width + curbW));
        ctx.lineTo(p2.x + p2.nx * (p2.width - 4), p2.y + p2.ny * (p2.width - 4));
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3. Razor-sharp architectural road edge linework
    ctx.strokeStyle = pal.ink;
    ctx.lineWidth = 2.4;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const p = pts[i % n];
        const x = p.x + p.nx * side * p.width;
        const y = p.y + p.ny * side * p.width;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 4. Centerline technical dashed axis & sector distance markers
    ctx.strokeStyle = pal.inkMuted;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([12, 16]);
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Sector ticks (S1, S2, S3)
    ctx.fillStyle = pal.inkMuted;
    ctx.font = '600 12px "JetBrains Mono", monospace';
    for (let sec = 1; sec <= 3; sec++) {
      const idx = Math.floor((n * sec) / 4);
      const p = pts[idx];
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - p.nx * (p.width + 18), p.y - p.ny * (p.width + 18));
      ctx.lineTo(p.x + p.nx * (p.width + 18), p.y + p.ny * (p.width + 18));
      ctx.stroke();
      ctx.fillText(`S${sec}`, p.x + p.nx * (p.width + 26), p.y + p.ny * (p.width + 26));
    }

    // 5. Start / Finish Architectural Chequered Datum Line
    const s = pts[0];
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(Math.atan2(s.ty, s.tx));
    const sq = 12;
    const cols = Math.floor((s.width * 2) / sq);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? pal.ink : pal.bg;
        ctx.fillRect(-sq + r * sq, -s.width + c * sq, sq, sq);
      }
    }
    ctx.fillStyle = pal.curbRed;
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('START // FINISH', -16, -s.width - 14);
    ctx.restore();
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    maxLife: number,
    size: number,
    kind: Particle['kind']
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = 0;
    p.maxLife = maxLife;
    p.size = size;
    p.kind = kind;
  }

  /**
   * Paints permanent kinetic telemetry tire marks onto the dedicated offscreen marks canvas.
   */
  private paintTireMarksAndParticles(state: VehiclePhysicsState, dt: number): void {
    const night = this.stage.theme === 'night';
    const cur = state.wheelPositions;

    if (this.prevWheels && state.speedKmh > 6) {
      const mctx = this.marksCtx;
      mctx.save();
      mctx.scale(LAYER_SCALE, LAYER_SCALE);
      mctx.lineCap = 'round';

      const wheelKeys: Array<'fl' | 'fr' | 'rl' | 'rr'> = ['fl', 'fr', 'rl', 'rr'];
      for (const k of wheelKeys) {
        const isRear = k === 'rl' || k === 'rr';
        const p0 = this.prevWheels[k];
        const p1 = cur[k];
        const jump = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (jump > 95 || jump < 0.4) continue;

        const surf = state.wheelSurfaces[k];
        const slip = isRear ? state.rearSlipRatio : state.frontSlipRatio;
        const absLock = !isRear && state.absActive;

        // 1. Dry tarmac / tunnel graphite skidmarks scaled by exact slip angle
        if ((surf === 'tarmac' || surf === 'tunnel' || surf === 'curb') && (slip > 0.16 || absLock)) {
          const alpha = Math.min(0.68, (slip - 0.12) * 0.72 + (absLock ? 0.34 : 0));
          const width = 2.6 + slip * 4.2;
          mctx.strokeStyle = night
            ? `rgba(225, 232, 245, ${alpha * 0.42})`
            : `rgba(20, 20, 22, ${alpha})`;
          mctx.lineWidth = width;
          mctx.beginPath();
          mctx.moveTo(p0.x, p0.y);
          mctx.lineTo(p1.x, p1.y);
          mctx.stroke();

          // Subtle tire smoke wisps under heavy drift
          if (isRear && slip > 0.46 && Math.random() < 0.38) {
            this.spawnParticle(
              p1.x,
              p1.y,
              -state.vx * 0.14 + (Math.random() - 0.5) * 32,
              -state.vy * 0.14 + (Math.random() - 0.5) * 32,
              0.55 + Math.random() * 0.35,
              5 + slip * 7,
              'smoke'
            );
          }
        }
        // 2. Loose Gravel tracks + crisp ink-speckle spray
        else if (surf === 'gravel' && state.speedKmh > 12) {
          const alpha = 0.18 + slip * 0.34;
          mctx.strokeStyle = night
            ? `rgba(180, 165, 140, ${alpha * 0.5})`
            : `rgba(74, 58, 42, ${alpha})`;
          mctx.lineWidth = 3.2 + slip * 3.8;
          mctx.beginPath();
          mctx.moveTo(p0.x, p0.y);
          mctx.lineTo(p1.x, p1.y);
          mctx.stroke();

          if (Math.random() < 0.35 + slip * 0.55) {
            this.spawnParticle(
              p1.x,
              p1.y,
              -state.vx * 0.32 + (Math.random() - 0.5) * 85,
              -state.vy * 0.32 + (Math.random() - 0.5) * 85,
              0.38 + Math.random() * 0.32,
              2.2 + Math.random() * 2.4,
              'gravel'
            );
          }
        }
        // 3. Wet Asphalt & Puddle cobalt hydroplane wakes
        else if ((surf === 'wet' || surf === 'puddle') && state.speedKmh > 16) {
          const inPuddle = surf === 'puddle';
          mctx.strokeStyle = inPuddle
            ? 'rgba(27, 92, 255, 0.36)'
            : night
              ? 'rgba(96, 165, 250, 0.18)'
              : 'rgba(27, 92, 255, 0.16)';
          mctx.lineWidth = inPuddle ? 5.2 : 3.0;
          mctx.beginPath();
          mctx.moveTo(p0.x, p0.y);
          mctx.lineTo(p1.x, p1.y);
          mctx.stroke();

          if (inPuddle || slip > 0.25) {
            if (Math.random() < (inPuddle ? 0.72 : 0.28)) {
              this.spawnParticle(
                p1.x,
                p1.y,
                -state.vx * 0.24 + (Math.random() - 0.5) * 95,
                -state.vy * 0.24 + (Math.random() - 0.5) * 95,
                0.35 + Math.random() * 0.28,
                2.8 + Math.random() * 2.6,
                'water'
              );
            }
          }
        }
      }

      // Glowing crimson brake-light ribbons on Night Monsoon when braking
      if (night && (state.brakeApplied > 0.25 || state.handbrakeApplied) && state.speedKmh > 18) {
        mctx.strokeStyle = 'rgba(224, 52, 36, 0.22)';
        mctx.lineWidth = 3.2;
        mctx.beginPath();
        mctx.moveTo(this.prevWheels.rl.x, this.prevWheels.rl.y);
        mctx.lineTo(cur.rl.x, cur.rl.y);
        mctx.moveTo(this.prevWheels.rr.x, this.prevWheels.rr.y);
        mctx.lineTo(cur.rr.x, cur.rr.y);
        mctx.stroke();
      }

      mctx.restore();
    }

    // Exhaust backfire spark burst
    if (state.exhaustPopImpulse > 0.72) {
      const cosH = Math.cos(state.heading);
      const sinH = Math.sin(state.heading);
      const exX = state.x - cosH * 28;
      const exY = state.y - sinH * 28;
      for (let i = 0; i < 3; i++) {
        this.spawnParticle(
          exX,
          exY,
          -cosH * 140 + (Math.random() - 0.5) * 50,
          -sinH * 140 + (Math.random() - 0.5) * 50,
          0.16 + Math.random() * 0.1,
          2.8,
          'spark'
        );
      }
    }

    // Update active particles in-place
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
    }

    this.prevWheels = {
      fl: { x: cur.fl.x, y: cur.fl.y },
      fr: { x: cur.fr.x, y: cur.fr.y },
      rl: { x: cur.rl.x, y: cur.rl.y },
      rr: { x: cur.rr.x, y: cur.rr.y },
    };
  }

  public render(
    state: VehiclePhysicsState,
    chassis: ChassisSpec,
    ghost: GhostFrame | null,
    dt: number,
    options: {
      isTitleDemo: boolean;
      gyroLookX: number;
      gyroLookY: number;
      showVectors: boolean;
    }
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const stage = this.stage;
    const night = stage.theme === 'night';
    const pal = this.getPalette(night);

    this.paintTireMarksAndParticles(state, clampedDt);

    // Camera tracking with velocity look-ahead + subtle DualSense tilt shift
    const speedLook = Math.min(135, state.speedKmh * 0.58);
    const lookX =
      state.x +
      Math.cos(state.heading) * speedLook * 0.6 +
      state.vx * 0.16 +
      options.gyroLookX * 65;
    const lookY =
      state.y +
      Math.sin(state.heading) * speedLook * 0.6 +
      state.vy * 0.16 +
      options.gyroLookY * 45;

    // On title screen, offset camera slightly left so car sits in right half while title lockup sits on clean left negative space
    const targetX = options.isTitleDemo ? lookX - 180 : lookX;
    const targetY = lookY;
    const targetZoom = options.isTitleDemo
      ? 1.08
      : Math.max(0.76, Math.min(1.16, 1.14 - (state.speedKmh / 280) * 0.34));

    const camRate = Math.min(1, clampedDt * 6.5);
    this.camX += (targetX - this.camX) * camRate;
    this.camY += (targetY - this.camY) * camRate;
    this.camZoom += (targetZoom - this.camZoom) * Math.min(1, clampedDt * 3.8);

    // Subtle tactile camera shake on wall impact or hard curb hits
    if (state.wallImpact > 0.05) {
      this.shakeTrauma = Math.min(1, this.shakeTrauma + state.wallImpact * 0.6);
    } else if ((state.leftCurbHit || state.rightCurbHit) && state.speedKmh > 40) {
      this.shakeTrauma = Math.min(0.26, this.shakeTrauma + 0.08);
    }
    this.shakeTrauma = Math.max(0, this.shakeTrauma - clampedDt * 3.2);
    const shakeMag = this.shakeTrauma * this.shakeTrauma * 9;
    const shakeX = (Math.random() - 0.5) * shakeMag;
    const shakeY = (Math.random() - 0.5) * shakeMag;

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Fill background outside world bounds
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // Apply World Camera Transform
    ctx.save();
    ctx.translate(this.width * 0.5 + shakeX, this.height * 0.5 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    // 1 & 2. Viewport-culled 9-arg blit of pre-baked architectural blueprint + persistent tire marks
    const halfViewW = (this.width * 0.5) / this.camZoom + 48;
    const halfViewH = (this.height * 0.5) / this.camZoom + 48;
    const vx0 = Math.max(0, Math.floor(this.camX - halfViewW));
    const vy0 = Math.max(0, Math.floor(this.camY - halfViewH));
    const vx1 = Math.min(stage.worldWidth, Math.ceil(this.camX + halfViewW));
    const vy1 = Math.min(stage.worldHeight, Math.ceil(this.camY + halfViewH));
    const vw = vx1 - vx0;
    const vh = vy1 - vy0;

    if (vw > 0 && vh > 0) {
      const sx = vx0 * LAYER_SCALE;
      const sy = vy0 * LAYER_SCALE;
      const sw = vw * LAYER_SCALE;
      const sh = vh * LAYER_SCALE;
      ctx.drawImage(this.staticCanvas, sx, sy, sw, sh, vx0, vy0, vw, vh);
      ctx.drawImage(this.marksCanvas, sx, sy, sw, sh, vx0, vy0, vw, vh);
    }

    // 3. Draw pooled particles (gravel speckles, water spray, tire smoke, sparks)
    this.drawParticles(ctx, night);

    // 4. Draw Live Ghost Car (if on circuit with recorded best lap)
    if (ghost && stage.isCircuit) {
      this.drawGhostCar(ctx, ghost, chassis, night);
    }

    // 5. Headlight cones (active on Night Monsoon OR inside any Stone Tunnel!)
    const headlightAlpha = night ? 0.92 : state.tunnelMix * 0.85;
    if (headlightAlpha > 0.04) {
      this.drawHeadlightCones(ctx, state, chassis, headlightAlpha);
    }

    // 6. Draw Player Architectural Vehicle + Live Telemetry Vectors
    this.drawVehicle(ctx, state, chassis, pal, night, options.showVectors);

    // 7. Draw Translucent Blueprint Tunnel Roofs ABOVE the car
    this.drawTunnelRoofs(ctx, pal);

    ctx.restore();

    // 8. Night Monsoon Diagonal Rain Overlay (screen-space)
    if (night) {
      this.drawMonsoonRain(ctx, clampedDt);
    }

    // Subtle tunnel peripheral vignette when inside concrete tunnel
    if (state.tunnelMix > 0.05) {
      const grad = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.5,
        this.width * 0.22,
        this.width * 0.5,
        this.height * 0.5,
        this.width * 0.65
      );
      grad.addColorStop(0, 'rgba(11, 13, 17, 0)');
      grad.addColorStop(1, `rgba(11, 13, 17, ${0.42 * state.tunnelMix})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, night: boolean): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = 1 - p.life / p.maxLife;
      if (p.kind === 'gravel') {
        ctx.fillStyle = night
          ? `rgba(210, 196, 170, ${t * 0.72})`
          : `rgba(38, 32, 26, ${t * 0.78})`;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      } else if (p.kind === 'water') {
        ctx.fillStyle = night
          ? `rgba(147, 197, 253, ${t * 0.72})`
          : `rgba(27, 92, 255, ${t * 0.65})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + (1 - t) * 0.8), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'smoke') {
        ctx.fillStyle = night
          ? `rgba(226, 232, 240, ${t * 0.22})`
          : `rgba(20, 20, 22, ${t * 0.16})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 + (1 - t) * 1.4), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(245, 130, 32, ${t})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawHeadlightCones(
    ctx: CanvasRenderingContext2D,
    state: VehiclePhysicsState,
    chassis: ChassisSpec,
    alpha: number
  ): void {
    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    const noseX = chassis.length * 0.48;
    const beamLen = 360;
    const beamHalfSpread = 105;

    for (const side of [-1, 1]) {
      const ly = side * (chassis.width * 0.32);
      const grad = ctx.createLinearGradient(noseX, ly, noseX + beamLen, ly);
      grad.addColorStop(0, `rgba(255, 214, 128, ${0.46 * alpha})`);
      grad.addColorStop(0.45, `rgba(255, 196, 98, ${0.18 * alpha})`);
      grad.addColorStop(1, 'rgba(255, 196, 98, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(noseX, ly - 3);
      ctx.lineTo(noseX + beamLen, ly - beamHalfSpread);
      ctx.lineTo(noseX + beamLen, ly + beamHalfSpread);
      ctx.lineTo(noseX, ly + 3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawGhostCar(
    ctx: CanvasRenderingContext2D,
    ghost: GhostFrame,
    chassis: ChassisSpec,
    night: boolean
  ): void {
    ctx.save();
    ctx.translate(ghost.x, ghost.y);
    ctx.rotate(ghost.heading);
    const hl = chassis.length * 0.5;
    const hw = chassis.width * 0.5;

    ctx.fillStyle = night ? 'rgba(96, 165, 250, 0.14)' : 'rgba(27, 92, 255, 0.12)';
    ctx.strokeStyle = night ? 'rgba(147, 197, 253, 0.78)' : 'rgba(27, 92, 255, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.roundRect(-hl, -hw, chassis.length, chassis.width, 5);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = night ? '#93c5fd' : '#1b5cff';
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.fillText('GHOST', -15, -hw - 6);
    ctx.restore();
  }

  private drawVehicle(
    ctx: CanvasRenderingContext2D,
    state: VehiclePhysicsState,
    chassis: ChassisSpec,
    pal: ReturnType<ArchitecturalTrackRenderer['getPalette']>,
    night: boolean,
    showVectors: boolean
  ): void {
    // Live Architectural Slip & Brake-Heat Vector Overlay
    if (showVectors && state.speedKmh > 14) {
      ctx.save();
      ctx.translate(state.x, state.y);
      const speedScale = Math.min(82, state.speedKmh * 0.42);
      const velAngle = Math.atan2(state.vy, state.vx);

      // Velocity vector hairline
      ctx.strokeStyle = night ? 'rgba(229, 233, 240, 0.35)' : 'rgba(20, 20, 22, 0.32)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(velAngle) * speedScale, Math.sin(velAngle) * speedScale);
      ctx.stroke();

      // Slip-angle arc indicator when drifting
      if (state.slipAngleDeg > 7) {
        ctx.strokeStyle = '#e03424';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        const startA = state.heading;
        let diff = velAngle - startA;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ctx.arc(0, 0, 38, startA, startA + diff, diff < 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(state.x, state.y);
    ctx.rotate(state.heading);

    const hl = chassis.length * 0.5;
    const hw = chassis.width * 0.5;
    const halfWb = chassis.wheelbase * 0.5;
    const halfTw = chassis.trackWidth * 0.5;

    // 1. Subtle architectural drop shadow
    ctx.fillStyle = night ? 'rgba(0, 0, 0, 0.48)' : 'rgba(20, 20, 22, 0.16)';
    ctx.beginPath();
    ctx.roundRect(-hl + 3, -hw + 4, chassis.length, chassis.width, 6);
    ctx.fill();

    // 2. Articulating 4 Tires
    const drawTire = (wx: number, wy: number, angle: number, hot: boolean) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(angle);
      ctx.fillStyle = hot ? '#e03424' : night ? '#94a3b8' : '#141416';
      ctx.fillRect(-6.5, -2.8, 13, 5.6);
      ctx.restore();
    };
    const frontHot = state.absActive || state.frontSlipRatio > 0.6;
    const rearHot = state.rearSlipRatio > 0.55 || state.handbrakeApplied;
    drawTire(halfWb, -halfTw, state.steerAngle, frontHot);
    drawTire(halfWb, halfTw, state.steerAngle, frontHot);
    drawTire(-halfWb, -halfTw, 0, rearHot);
    drawTire(-halfWb, halfTw, 0, rearHot);

    // 3. Chassis Architectural Shell (distinct silhouette per chassis)
    ctx.fillStyle = pal.carBody;
    ctx.strokeStyle = night ? '#0b0d11' : '#141416';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (chassis.id === 'kei-9000') {
      // Compact razor wedge
      ctx.roundRect(-hl, -hw, chassis.length, chassis.width, [4, 7, 7, 4]);
    } else if (chassis.id === 'stratos-b') {
      // Wide-arch Group B rally silhouette
      ctx.roundRect(-hl, -hw, chassis.length, chassis.width, [3, 8, 8, 3]);
    } else {
      // S15-SPEC sculpted coupe
      ctx.roundRect(-hl, -hw, chassis.length, chassis.width, [5, 9, 9, 5]);
    }
    ctx.fill();
    ctx.stroke();

    // Cabin / Greenhouse architectural outline
    ctx.fillStyle = night ? '#1c2330' : '#f2ede4';
    ctx.beginPath();
    ctx.roundRect(-hl * 0.45, -hw * 0.68, chassis.length * 0.48, chassis.width * 0.68, 3);
    ctx.fill();

    // Centerline chassis accent stripe
    ctx.fillStyle = chassis.accentHex;
    ctx.fillRect(hl * 0.16, -1.5, hl * 0.72, 3);

    // Rear wing on STRATOS-B & S15-SPEC
    if (chassis.id !== 'kei-9000') {
      ctx.fillStyle = chassis.accentHex;
      ctx.fillRect(-hl - 2, -hw * 0.92, 4.5, chassis.width * 0.92);
    }

    // 4. Brake-Heat Vermilion Tail Lights (glow bright on brake / ABS / handbrake)
    const braking = state.brakeApplied > 0.12 || state.handbrakeApplied;
    if (braking) {
      ctx.fillStyle = '#e03424';
      ctx.fillRect(-hl - 1, -hw * 0.82, 3, 5.5);
      ctx.fillRect(-hl - 1, hw * 0.82 - 5.5, 3, 5.5);

      if (night || state.absActive) {
        ctx.fillStyle = state.absActive ? 'rgba(224, 52, 36, 0.55)' : 'rgba(224, 52, 36, 0.34)';
        ctx.beginPath();
        ctx.arc(-hl - 2, -hw * 0.68, 9, 0, Math.PI * 2);
        ctx.arc(-hl - 2, hw * 0.68, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Front headlights lenses
    ctx.fillStyle = night || state.tunnelMix > 0.2 ? '#fde68a' : pal.bg;
    ctx.fillRect(hl - 2.5, -hw * 0.76, 3, 4.5);
    ctx.fillRect(hl - 2.5, hw * 0.76 - 4.5, 3, 4.5);

    ctx.restore();
  }

  private drawTunnelRoofs(
    ctx: CanvasRenderingContext2D,
    pal: ReturnType<ArchitecturalTrackRenderer['getPalette']>
  ): void {
    const stage = this.stage;
    for (const tunnel of stage.tunnels) {
      if (tunnel.rect) {
        const r = tunnel.rect;
        ctx.save();
        ctx.fillStyle = pal.tunnelBg;
        ctx.fillRect(r.x, r.y, r.w, r.h);

        // Architectural diagonal cross-hatching
        ctx.beginPath();
        ctx.rect(r.x, r.y, r.w, r.h);
        ctx.clip();
        ctx.strokeStyle = pal.tunnelHatch;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let x = r.x - r.h; x < r.x + r.w + r.h; x += 26) {
          ctx.moveTo(x, r.y);
          ctx.lineTo(x + r.h, r.y + r.h);
        }
        ctx.stroke();

        // Structural rib beams
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 2.2;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        for (let bx = r.x + 120; bx < r.x + r.w; bx += 120) {
          ctx.beginPath();
          ctx.moveTo(bx, r.y);
          ctx.lineTo(bx, r.y + r.h);
          ctx.stroke();
        }
        ctx.restore();
      } else if (
        tunnel.startIdx !== undefined &&
        tunnel.endIdx !== undefined &&
        stage.points.length > 0
      ) {
        const pts = stage.points;
        const start = tunnel.startIdx;
        const end = tunnel.endIdx;
        ctx.save();
        ctx.fillStyle = pal.tunnelBg;
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 2.4;

        ctx.beginPath();
        for (let i = start; i <= end; i++) {
          const p = pts[i];
          const x = p.x - p.nx * (p.width + 16);
          const y = p.y - p.ny * (p.width + 16);
          if (i === start) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = end; i >= start; i--) {
          const p = pts[i];
          ctx.lineTo(p.x + p.nx * (p.width + 16), p.y + p.ny * (p.width + 16));
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Concrete architectural cross-ribs along the tunnel
        ctx.strokeStyle = pal.tunnelHatch;
        ctx.lineWidth = 2;
        for (let i = start; i <= end; i += 2) {
          const p = pts[i];
          ctx.beginPath();
          ctx.moveTo(p.x - p.nx * (p.width + 16), p.y - p.ny * (p.width + 16));
          ctx.lineTo(p.x + p.nx * (p.width + 16), p.y + p.ny * (p.width + 16));
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  private drawMonsoonRain(ctx: CanvasRenderingContext2D, dt: number): void {
    ctx.save();
    ctx.lineWidth = 1.25;
    for (let i = 0; i < this.rainDrops.length; i++) {
      const r = this.rainDrops[i];
      r.x -= r.speed * 0.28 * dt;
      r.y += r.speed * dt;
      if (r.y > this.height + 30) {
        r.y = -30;
        r.x = Math.random() * (this.width + 260);
      }
      if (r.x < -40) {
        r.x = this.width + 40;
      }
    }

    // Two batched passes (foreground & background rain streaks) — zero string allocations per frame
    ctx.strokeStyle = 'rgba(191, 219, 254, 0.20)';
    ctx.beginPath();
    for (let i = 0; i < this.rainDrops.length; i += 2) {
      const r = this.rainDrops[i];
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.len * 0.28, r.y + r.len);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(191, 219, 254, 0.34)';
    ctx.beginPath();
    for (let i = 1; i < this.rainDrops.length; i += 2) {
      const r = this.rainDrops[i];
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.len * 0.28, r.y + r.len);
    }
    ctx.stroke();
    ctx.restore();
  }
}
