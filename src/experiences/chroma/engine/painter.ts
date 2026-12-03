import { createMulberry32Signed } from '@shared/audio';
import { clamp } from '@shared/math';
import type {
  NozzleSpec,
  PigmentSpec,
  StencilLayerSpec,
  StencilShape,
  SurfaceSpec,
} from '../types';

export const MAX_ACTIVE_DRIPS = 220;
const HEIGHTMAP_W = 256;
const HEIGHTMAP_H = 144;
const WET_W = 160;
const WET_H = 90;
const COV_W = 144;
const COV_H = 96;
const MAX_UNDO_SNAPSHOTS = 10;

export interface StencilCoverageGrid {
  width: number;
  height: number;
  /** 0 = masked out, 1 = open cutout unpainted, 2 = open cutout painted */
  cells: Uint8Array;
  totalOpenCells: number;
  paintedOpenCells: number;
}

export function createStencilCoverageGrid(
  width = COV_W,
  height = COV_H
): StencilCoverageGrid {
  return {
    width,
    height,
    cells: new Uint8Array(width * height),
    totalOpenCells: 0,
    paintedOpenCells: 0,
  };
}

/**
 * Pure point-in-polygon ray casting test in normalized [0..1] stencil space.
 */
function pointInPolygon(x: number, y: number, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Pure point-in-shape test for all geometric StencilShape primitives.
 */
export function pointInStencilShape(x: number, y: number, shape: StencilShape): boolean {
  switch (shape.kind) {
    case 'polygon':
      return pointInPolygon(x, y, shape.points);
    case 'rect': {
      let lx = x;
      let ly = y;
      if (shape.rotateDeg) {
        const cx = shape.x + shape.w * 0.5;
        const cy = shape.y + shape.h * 0.5;
        const rad = (-shape.rotateDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const dx = x - cx;
        const dy = y - cy;
        lx = cx + dx * cos - dy * sin;
        ly = cy + dx * sin + dy * cos;
      }
      return (
        lx >= shape.x &&
        lx <= shape.x + shape.w &&
        ly >= shape.y &&
        ly <= shape.y + shape.h
      );
    }
    case 'circle': {
      const dx = x - shape.cx;
      const dy = y - shape.cy;
      return dx * dx + dy * dy <= shape.r * shape.r;
    }
    case 'ring': {
      const dx = x - shape.cx;
      const dy = y - shape.cy;
      const d2 = dx * dx + dy * dy;
      return d2 <= shape.rOuter * shape.rOuter && d2 >= shape.rInner * shape.rInner;
    }
    case 'arcBand': {
      const dx = x - shape.cx;
      const dy = y - shape.cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > shape.rOuter * shape.rOuter || d2 < shape.rInner * shape.rInner) {
        return false;
      }
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const start = ((shape.startDeg % 360) + 360) % 360;
      const end = ((shape.endDeg % 360) + 360) % 360;
      return start <= end ? deg >= start && deg <= end : deg >= start || deg <= end;
    }
  }
}

/**
 * Rasterizes a stencil layer into the lightweight coverage grid for O(brush) live evaluation.
 */
export function rasterizeStencilCoverage(
  grid: StencilCoverageGrid,
  layer: StencilLayerSpec
): void {
  grid.cells.fill(0);
  let open = 0;
  for (let gy = 0; gy < grid.height; gy++) {
    const ny = (gy + 0.5) / grid.height;
    for (let gx = 0; gx < grid.width; gx++) {
      const nx = (gx + 0.5) / grid.width;
      for (let s = 0; s < layer.shapes.length; s++) {
        if (pointInStencilShape(nx, ny, layer.shapes[s])) {
          grid.cells[gy * grid.width + gx] = 1;
          open++;
          break;
        }
      }
    }
  }
  grid.totalOpenCells = open;
  grid.paintedOpenCells = 0;
}

/**
 * Marks open cells inside a normalized spray circle `(nx, ny, radiusNorm)` as painted
 * and returns the updated coverage percentage (0..100).
 */
export function stampStencilCoverage(
  grid: StencilCoverageGrid,
  nx: number,
  ny: number,
  radiusNormX: number,
  radiusNormY: number
): number {
  if (grid.totalOpenCells <= 0) return 100;

  const minX = Math.max(0, Math.floor((nx - radiusNormX) * grid.width));
  const maxX = Math.min(grid.width - 1, Math.ceil((nx + radiusNormX) * grid.width));
  const minY = Math.max(0, Math.floor((ny - radiusNormY) * grid.height));
  const maxY = Math.min(grid.height - 1, Math.ceil((ny + radiusNormY) * grid.height));

  const invRx = 1 / Math.max(0.001, radiusNormX);
  const invRy = 1 / Math.max(0.001, radiusNormY);

  for (let gy = minY; gy <= maxY; gy++) {
    const cy = (gy + 0.5) / grid.height;
    const dy = (cy - ny) * invRy;
    const dy2 = dy * dy;
    if (dy2 > 1) continue;

    const row = gy * grid.width;
    for (let gx = minX; gx <= maxX; gx++) {
      const idx = row + gx;
      if (grid.cells[idx] !== 1) continue;
      const cx = (gx + 0.5) / grid.width;
      const dx = (cx - nx) * invRx;
      if (dx * dx + dy2 <= 1) {
        grid.cells[idx] = 2;
        grid.paintedOpenCells++;
      }
    }
  }

  return evaluateStencilCoverage(grid);
}

export function evaluateStencilCoverage(grid: StencilCoverageGrid): number {
  if (grid.totalOpenCells <= 0) return 100;
  return clamp((grid.paintedOpenCells / grid.totalOpenCells) * 100, 0, 100);
}

interface DripParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  volume: number; // remaining wet paint volume (0..1)
  r: number;
  g: number;
  b: number;
}

export interface SprayStrokeParams {
  normX: number; // 0..1 viewport
  normY: number; // 0..1 viewport
  flow: number; // 0..1 effective pressurized paint flow
  distance: number; // 0 = close to wall (dense/wet), 1 = far (wide/soft mist)
  nozzle: NozzleSpec;
  nozzleAngleRad: number;
  pigment: PigmentSpec;
  lowPressure: boolean;
  rulerActive: boolean;
  rulerAnchorX: number; // 0..1
  rulerAnchorY: number; // 0..1
  rulerAngleRad: number;
  dt: number;
}

export interface MuralRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 60fps Multi-Layer 2D Aerosol Painting Engine for CHROMA // 94.
 * Layers:
 *  1. Baked procedural wall surface + Uint8Array relief heightmap
 *  2. Persistent paint canvas (Gaussian atomized particles + baked matte drips)
 *  3. Pre-allocated active wetness grid & gravity drips pool (<= 220 drips)
 *  4. Translucent acetate stencil overlay with overspray & real-time peel curl
 *  5. Dynamic nozzle reticle & straight-edge masking ruler
 */
export class ChromaPainterEngine {
  private mainCanvas: HTMLCanvasElement;
  private mainCtx: CanvasRenderingContext2D;

  private surfaceCanvas: HTMLCanvasElement;
  private surfaceCtx: CanvasRenderingContext2D;

  private paintCanvas: HTMLCanvasElement;
  private paintCtx: CanvasRenderingContext2D;

  private acetateCanvas: HTMLCanvasElement;
  private acetateCtx: CanvasRenderingContext2D;

  private heightmap = new Uint8Array(HEIGHTMAP_W * HEIGHTMAP_H);
  private wetness = new Float32Array(WET_W * WET_H);
  private drips: DripParticle[] = [];
  private activeDripCount = 0;
  public totalDripsSpawned = 0;

  private width = 1280;
  private height = 720;
  private dpr = 1;

  private surface: SurfaceSpec;
  private activeStencil: StencilLayerSpec | null = null;
  private stencilClipPath: Path2D | null = null;
  public readonly coverageGrid: StencilCoverageGrid = createStencilCoverageGrid();
  private muralRect: MuralRect = { x: 240, y: 80, w: 800, h: 560 };

  private undoStack: HTMLCanvasElement[] = [];

  constructor(canvas: HTMLCanvasElement, initialSurface: SurfaceSpec) {
    this.mainCanvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D context unavailable');
    this.mainCtx = ctx;

    this.surfaceCanvas = document.createElement('canvas');
    this.surfaceCtx = this.surfaceCanvas.getContext('2d', { alpha: false })!;

    this.paintCanvas = document.createElement('canvas');
    this.paintCtx = this.paintCanvas.getContext('2d')!;

    this.acetateCanvas = document.createElement('canvas');
    this.acetateCtx = this.acetateCanvas.getContext('2d')!;

    this.surface = initialSurface;

    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      this.drips.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 2,
        volume: 0,
        r: 255,
        g: 90,
        b: 31,
      });
    }
  }

  public resize(cssW: number, cssH: number): void {
    const safeW = Math.max(320, Math.floor(cssW));
    const safeH = Math.max(240, Math.floor(cssH));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (safeW === this.width && safeH === this.height && nextDpr === this.dpr) return;

    // Preserve existing artwork across viewport resizes
    let snapshot: HTMLCanvasElement | null = null;
    if (this.paintCanvas.width > 0 && this.paintCanvas.height > 0) {
      snapshot = document.createElement('canvas');
      snapshot.width = this.paintCanvas.width;
      snapshot.height = this.paintCanvas.height;
      snapshot.getContext('2d')?.drawImage(this.paintCanvas, 0, 0);
    }

    this.width = safeW;
    this.height = safeH;
    this.dpr = nextDpr;

    const pxW = Math.floor(safeW * nextDpr);
    const pxH = Math.floor(safeH * nextDpr);

    for (const c of [this.mainCanvas, this.surfaceCanvas, this.paintCanvas, this.acetateCanvas]) {
      c.width = pxW;
      c.height = pxH;
    }

    this.mainCtx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);
    this.surfaceCtx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);
    this.paintCtx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);
    this.acetateCtx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);

    // Centered architectural poster/mural frame for stencil contracts
    const frameH = Math.min(safeH * 0.78, safeW * 0.72);
    const frameW = Math.min(safeW * 0.78, frameH * 1.15);
    this.muralRect = {
      x: (safeW - frameW) * 0.5,
      y: (safeH - frameH) * 0.5,
      w: frameW,
      h: frameH,
    };

    this.bakeSurface(this.surface);

    if (snapshot) {
      this.paintCtx.drawImage(snapshot, 0, 0, safeW, safeH);
    }

    if (this.activeStencil) {
      this.rebuildStencilPath();
    }
  }

  public setSurface(spec: SurfaceSpec): void {
    this.surface = spec;
    this.bakeSurface(spec);
  }

  public setStencilLayer(layer: StencilLayerSpec | null): void {
    this.activeStencil = layer;
    this.acetateCtx.clearRect(0, 0, this.width, this.height);
    if (layer) {
      rasterizeStencilCoverage(this.coverageGrid, layer);
      this.rebuildStencilPath();
    } else {
      this.stencilClipPath = null;
      this.coverageGrid.totalOpenCells = 0;
      this.coverageGrid.paintedOpenCells = 0;
    }
  }

  public clearWall(): void {
    this.paintCtx.clearRect(0, 0, this.width, this.height);
    this.acetateCtx.clearRect(0, 0, this.width, this.height);
    this.wetness.fill(0);
    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      this.drips[i].active = false;
    }
    this.activeDripCount = 0;
    this.totalDripsSpawned = 0;
    this.undoStack = [];
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getActiveDripCount(): number {
    return this.activeDripCount;
  }

  public pushUndoSnapshot(): void {
    if (this.paintCanvas.width === 0 || this.paintCanvas.height === 0) return;
    const snap = document.createElement('canvas');
    snap.width = this.paintCanvas.width;
    snap.height = this.paintCanvas.height;
    snap.getContext('2d')?.drawImage(this.paintCanvas, 0, 0);
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO_SNAPSHOTS) {
      this.undoStack.shift();
    }
  }

  public undo(): boolean {
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.paintCtx.save();
    this.paintCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.paintCtx.clearRect(0, 0, this.paintCanvas.width, this.paintCanvas.height);
    this.paintCtx.drawImage(snap, 0, 0, this.paintCanvas.width, this.paintCanvas.height);
    this.paintCtx.restore();
    this.wetness.fill(0);
    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      this.drips[i].active = false;
    }
    this.activeDripCount = 0;
    return true;
  }

  private buildShapePath(path: Path2D, shape: StencilShape): void {
    const { x: mx, y: my, w: mw, h: mh } = this.muralRect;
    switch (shape.kind) {
      case 'polygon': {
        if (shape.points.length < 3) return;
        path.moveTo(mx + shape.points[0][0] * mw, my + shape.points[0][1] * mh);
        for (let i = 1; i < shape.points.length; i++) {
          path.lineTo(mx + shape.points[i][0] * mw, my + shape.points[i][1] * mh);
        }
        path.closePath();
        break;
      }
      case 'rect': {
        const rx = mx + shape.x * mw;
        const ry = my + shape.y * mh;
        const rw = shape.w * mw;
        const rh = shape.h * mh;
        if (!shape.rotateDeg) {
          path.rect(rx, ry, rw, rh);
        } else {
          const cx = rx + rw * 0.5;
          const cy = ry + rh * 0.5;
          const rad = (shape.rotateDeg * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const corners: [number, number][] = [
            [-rw * 0.5, -rh * 0.5],
            [rw * 0.5, -rh * 0.5],
            [rw * 0.5, rh * 0.5],
            [-rw * 0.5, rh * 0.5],
          ];
          for (let i = 0; i < 4; i++) {
            const px = cx + corners[i][0] * cos - corners[i][1] * sin;
            const py = cy + corners[i][0] * sin + corners[i][1] * cos;
            if (i === 0) path.moveTo(px, py);
            else path.lineTo(px, py);
          }
          path.closePath();
        }
        break;
      }
      case 'circle': {
        const cx = mx + shape.cx * mw;
        const cy = my + shape.cy * mh;
        const rx = shape.r * mw;
        const ry = shape.r * mh;
        path.moveTo(cx + rx, cy);
        path.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        path.closePath();
        break;
      }
      case 'ring': {
        const cx = mx + shape.cx * mw;
        const cy = my + shape.cy * mh;
        const roX = shape.rOuter * mw;
        const roY = shape.rOuter * mh;
        const riX = shape.rInner * mw;
        const riY = shape.rInner * mh;
        path.moveTo(cx + roX, cy);
        path.ellipse(cx, cy, roX, roY, 0, 0, Math.PI * 2);
        path.moveTo(cx + riX, cy);
        path.ellipse(cx, cy, riX, riY, 0, 0, Math.PI * 2, true);
        path.closePath();
        break;
      }
      case 'arcBand': {
        const cx = mx + shape.cx * mw;
        const cy = my + shape.cy * mh;
        const sRad = (shape.startDeg * Math.PI) / 180;
        const eRad = (shape.endDeg * Math.PI) / 180;
        const roX = shape.rOuter * mw;
        const roY = shape.rOuter * mh;
        const riX = shape.rInner * mw;
        const riY = shape.rInner * mh;
        path.moveTo(cx + Math.cos(sRad) * roX, cy + Math.sin(sRad) * roY);
        path.ellipse(cx, cy, roX, roY, 0, sRad, eRad, false);
        path.lineTo(cx + Math.cos(eRad) * riX, cy + Math.sin(eRad) * riY);
        path.ellipse(cx, cy, riX, riY, 0, eRad, sRad, true);
        path.closePath();
        break;
      }
    }
  }

  private rebuildStencilPath(): void {
    if (!this.activeStencil) {
      this.stencilClipPath = null;
      return;
    }
    const p = new Path2D();
    for (const shape of this.activeStencil.shapes) {
      this.buildShapePath(p, shape);
    }
    this.stencilClipPath = p;
  }

  private sampleHeight(normX: number, normY: number): number {
    const hx = clamp(Math.floor(normX * HEIGHTMAP_W), 0, HEIGHTMAP_W - 1);
    const hy = clamp(Math.floor(normY * HEIGHTMAP_H), 0, HEIGHTMAP_H - 1);
    return this.heightmap[hy * HEIGHTMAP_W + hx] / 255;
  }

  /**
   * Procedurally bakes one of the 4 physical wall textures + its Uint8Array relief heightmap.
   */
  private bakeSurface(spec: SurfaceSpec): void {
    const ctx = this.surfaceCtx;
    const w = this.width;
    const h = this.height;
    const rand = createMulberry32Signed(
      spec.id === 'concrete'
        ? 0x1094a1
        : spec.id === 'brick'
          ? 0x2094b2
          : spec.id === 'steel'
            ? 0x3094c3
            : 0x4094d4
    );

    ctx.fillStyle = spec.baseHex;
    ctx.fillRect(0, 0, w, h);

    // Populate heightmap
    for (let y = 0; y < HEIGHTMAP_H; y++) {
      const ny = y / HEIGHTMAP_H;
      for (let x = 0; x < HEIGHTMAP_W; x++) {
        const nx = x / HEIGHTMAP_W;
        let val = 155 + rand() * 48;

        if (spec.id === 'brick') {
          const row = Math.floor(ny * 18);
          const rowFrac = (ny * 18) % 1;
          const colShift = (row % 2) * 0.5;
          const colFrac = (nx * 10 + colShift) % 1;
          const isMortar = rowFrac < 0.13 || colFrac < 0.06;
          val = isMortar ? 45 + rand() * 20 : 175 + rand() * 45;
        } else if (spec.id === 'concrete') {
          const seamX = Math.abs(((nx * 4) % 1) - 0.5) > 0.492;
          const seamY = Math.abs(((ny * 3) % 1) - 0.5) > 0.492;
          if (seamX || seamY) val = 68;
        } else if (spec.id === 'steel') {
          val = 195 + Math.sin(nx * 45) * 14 + rand() * 14;
        } else {
          // Archival paper warm fiber grain
          val = 180 + Math.sin(ny * 95 + nx * 12) * 18 + rand() * 28;
        }

        this.heightmap[y * HEIGHTMAP_W + x] = clamp(Math.round(val), 10, 255);
      }
    }

    // Visual surface rendering
    if (spec.id === 'concrete') {
      // Subtle ambient depth vignette
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.1, w * 0.5, h * 0.5, w * 0.72);
      grad.addColorStop(0, 'rgba(255,255,255,0.035)');
      grad.addColorStop(1, 'rgba(0,0,0,0.34)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Architectural formwork panels + tie-holes
      const cols = 4;
      const rows = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.34)';
      ctx.lineWidth = 1.2;
      for (let c = 1; c < cols; c++) {
        const px = (w / cols) * c;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, h);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        const py = (h / rows) * r;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(w, py);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const px = (c + 0.2) * (w / cols);
          const px2 = (c + 0.8) * (w / cols);
          const py = (r + 0.5) * (h / rows);
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.arc(px2, py, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (spec.id === 'brick') {
      const rows = 18;
      const cols = 10;
      const bh = h / rows;
      const bw = w / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const bx = c * bw + offset;
          const by = r * bh;
          const shade = rand() * 14;
          ctx.fillStyle = `rgb(${Math.round(62 + shade)}, ${Math.round(39 + shade * 0.65)}, ${Math.round(34 + shade * 0.55)})`;
          ctx.fillRect(bx + 2.5, by + 2.5, bw - 5, bh - 5);
        }
      }
    } else if (spec.id === 'steel') {
      // Brushed dark subway steel plates
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#272f38');
      grad.addColorStop(0.45, '#1d232a');
      grad.addColorStop(1, '#14191f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.035)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 160; i++) {
        const y = (i / 160) * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1.5;
      for (let c = 1; c < 5; c++) {
        const x = (w / 5) * c;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    } else {
      // Archival heavy cotton paper
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.75);
      grad.addColorStop(0, '#ece7dc');
      grad.addColorStop(1, '#d8d0c0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Fine surface speckle pass (baked once, zero per-frame cost)
    const speckleCount = 2600;
    for (let i = 0; i < speckleCount; i++) {
      const sx = ((rand() + 1) * 0.5) * w;
      const sy = ((rand() + 1) * 0.5) * h;
      const bright = rand() > 0;
      ctx.fillStyle =
        spec.id === 'paper'
          ? bright
            ? 'rgba(255,255,255,0.18)'
            : 'rgba(110,95,75,0.09)'
          : bright
            ? 'rgba(255,255,255,0.045)'
            : 'rgba(0,0,0,0.12)';
      ctx.fillRect(sx, sy, 1.5, 1.5);
    }
  }

  /**
   * Emits Gaussian atomized spray paint particles onto the persistent paint layer
   * (and acetate overspray sheet when a stencil is mounted), updates wetness & coverage.
   */
  public applySpray(params: SprayStrokeParams): number {
    if (params.flow <= 0.02) {
      return evaluateStencilCoverage(this.coverageGrid);
    }

    const cx = params.normX * this.width;
    const cy = params.normY * this.height;

    // Distance 0 (close) -> tight dense core; Distance 1 (far) -> wide airy mist
    const distScale = 0.68 + params.distance * 1.35;
    const radiusX = params.nozzle.baseRadiusPx * distScale;
    const radiusY = radiusX * params.nozzle.aspectRatio;
    const cosA = Math.cos(params.nozzleAngleRad);
    const sinA = Math.sin(params.nozzleAngleRad);

    const { r, g, b } = params.pigment.rgb;
    const count = Math.max(
      4,
      Math.round(params.nozzle.density * params.flow * (params.lowPressure ? 0.55 : 1.0))
    );

    // Draw particles onto paintCanvas (clipped to stencil cutout or masking ruler)
    const drawBurst = (targetCtx: CanvasRenderingContext2D, clipStencil: 'inside' | 'outside' | 'none') => {
      targetCtx.save();

      if (clipStencil === 'inside' && this.stencilClipPath) {
        targetCtx.clip(this.stencilClipPath, 'evenodd');
      } else if (clipStencil === 'outside' && this.stencilClipPath) {
        const inv = new Path2D();
        inv.rect(0, 0, this.width, this.height);
        inv.addPath(this.stencilClipPath);
        targetCtx.clip(inv, 'evenodd');
      }

      if (params.rulerActive && clipStencil !== 'outside') {
        const rx = params.rulerAnchorX * this.width;
        const ry = params.rulerAnchorY * this.height;
        const rCos = Math.cos(params.rulerAngleRad);
        const rSin = Math.sin(params.rulerAngleRad);
        // Clip to the open half-plane above the straight-edge ruler
        const big = Math.max(this.width, this.height) * 2;
        const nx = -rSin;
        const ny = rCos;
        targetCtx.beginPath();
        targetCtx.moveTo(rx - rCos * big, ry - rSin * big);
        targetCtx.lineTo(rx + rCos * big, ry + rSin * big);
        targetCtx.lineTo(rx + rCos * big - nx * big, ry + rSin * big - ny * big);
        targetCtx.lineTo(rx - rCos * big - nx * big, ry - rSin * big - ny * big);
        targetCtx.closePath();
        targetCtx.clip();
      }

      // Soft core mist pass for rich coverage when healthy pressure
      if (!params.lowPressure) {
        const coreAlpha =
          (0.08 + params.nozzle.hardness * 0.16) * params.flow * (1 - params.distance * 0.55);
        targetCtx.fillStyle = `rgba(${r},${g},${b},${coreAlpha.toFixed(3)})`;
        targetCtx.beginPath();
        targetCtx.ellipse(cx, cy, radiusX * 0.56, radiusY * 0.56, params.nozzleAngleRad, 0, Math.PI * 2);
        targetCtx.fill();
      }

      // Atomized Gaussian spray dots modulated by wall relief heightmap
      for (let i = 0; i < count; i++) {
        // Fast approximate Gaussian (sum of 3 uniforms)
        const gx = (Math.random() + Math.random() + Math.random() - 1.5) * 0.72;
        const gy = (Math.random() + Math.random() + Math.random() - 1.5) * 0.72;

        const lx = gx * radiusX;
        const ly = gy * radiusY;
        const px = cx + lx * cosA - ly * sinA;
        const py = cy + lx * sinA + ly * cosA;

        const radialDist = Math.hypot(gx, gy);
        const hVal = this.sampleHeight(px / this.width, py / this.height);
        const tooth = 1 - this.surface.grainStrength * (1 - hVal);

        // Low PSI produces coarse dry sputter droplets
        const dotR = params.lowPressure
          ? 1.4 + Math.random() * 3.4
          : Math.max(0.7, (1.2 + (1 - radialDist) * 2.1) * (0.7 + params.distance * 0.5));

        const alpha = clamp(
          (1 - radialDist * 0.58) *
            (0.24 + params.nozzle.hardness * 0.42) *
            params.flow *
            tooth *
            (1 - params.distance * 0.42),
          0.03,
          0.85
        );

        targetCtx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
        targetCtx.beginPath();
        targetCtx.arc(px, py, dotR, 0, Math.PI * 2);
        targetCtx.fill();
      }

      targetCtx.restore();
    };

    if (this.activeStencil) {
      drawBurst(this.paintCtx, 'inside');
      drawBurst(this.acetateCtx, 'outside');

      // Stamp coverage grid inside mural frame
      const mNormX = (cx - this.muralRect.x) / Math.max(1, this.muralRect.w);
      const mNormY = (cy - this.muralRect.y) / Math.max(1, this.muralRect.h);
      const mRadX = (radiusX * 0.72) / Math.max(1, this.muralRect.w);
      const mRadY = (Math.max(radiusY, radiusX * 0.45) * 0.72) / Math.max(1, this.muralRect.h);
      stampStencilCoverage(this.coverageGrid, mNormX, mNormY, mRadX, mRadY);
    } else {
      drawBurst(this.paintCtx, 'none');
    }

    // Accumulate surface wetness -> spawn gravity drips if oversprayed closely!
    const closeFactor = Math.pow(1 - clamp(params.distance, 0, 1), 1.65);
    const wetAdd =
      params.flow *
      params.nozzle.dripFactor *
      (0.22 + closeFactor * 1.45) *
      (1.35 - this.surface.absorbency) *
      params.dt *
      4.4;

    if (wetAdd > 0.002) {
      const wx = clamp(Math.floor(params.normX * WET_W), 0, WET_W - 1);
      const wy = clamp(Math.floor(params.normY * WET_H), 0, WET_H - 1);
      const idx = wy * WET_W + wx;
      this.wetness[idx] = Math.min(1.6, this.wetness[idx] + wetAdd);

      if (this.wetness[idx] >= 1.0 && this.activeDripCount < MAX_ACTIVE_DRIPS) {
        this.wetness[idx] = 0.45;
        this.spawnDrip(
          cx + (Math.random() - 0.5) * radiusX * 0.5,
          cy + (Math.random() - 0.5) * radiusY * 0.35,
          clamp(1.6 + params.flow * 1.9, 1.5, 3.8),
          r,
          g,
          b
        );
      }
    }

    return evaluateStencilCoverage(this.coverageGrid);
  }

  private spawnDrip(
    x: number,
    y: number,
    radius: number,
    r: number,
    g: number,
    b: number
  ): void {
    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      const d = this.drips[i];
      if (!d.active) {
        d.active = true;
        d.x = x;
        d.y = y;
        d.vx = 0;
        d.vy = 18 + Math.random() * 24;
        d.radius = radius;
        d.volume = 0.55 + Math.random() * 0.45;
        d.r = r;
        d.g = g;
        d.b = b;
        this.activeDripCount++;
        this.totalDripsSpawned++;
        return;
      }
    }
  }

  /**
   * Advances wetness drying and active gravity drips, baking dried matte paint trails
   * directly into `paintCanvas`.
   */
  public stepDrips(dt: number): void {
    const safeDt = clamp(dt, 0.001, 0.05);

    // Passive evaporation across wetness grid
    const evap = (0.14 + this.surface.absorbency * 0.34) * safeDt;
    for (let i = 0; i < this.wetness.length; i++) {
      if (this.wetness[i] > 0) {
        this.wetness[i] = Math.max(0, this.wetness[i] - evap);
      }
    }

    if (this.activeDripCount === 0) return;

    const pCtx = this.paintCtx;
    pCtx.save();
    if (this.activeStencil && this.stencilClipPath) {
      pCtx.clip(this.stencilClipPath, 'evenodd');
    }

    let stillActive = 0;
    const dryRate = (0.18 + this.surface.absorbency * 0.42) * safeDt;

    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      const d = this.drips[i];
      if (!d.active) continue;

      const prevX = d.x;
      const prevY = d.y;

      // Sample surface heightmap gradient so drips deflect slightly around cracks/mortar
      const nx = clamp(d.x / this.width, 0.01, 0.99);
      const ny = clamp(d.y / this.height, 0.01, 0.99);
      const hL = this.sampleHeight(nx - 1 / HEIGHTMAP_W, ny);
      const hR = this.sampleHeight(nx + 1 / HEIGHTMAP_W, ny);
      const slopeX = (hL - hR) * 65;

      d.vx = (d.vx + slopeX * safeDt) * Math.exp(-safeDt * 6);
      d.vy = clamp(d.vy + 46 * d.volume * safeDt, 8, 95);
      d.x += d.vx * safeDt;
      d.y += d.vy * safeDt;
      d.volume -= dryRate;

      const curRadius = Math.max(0.75, d.radius * (0.45 + d.volume * 0.55));
      pCtx.strokeStyle = `rgba(${d.r},${d.g},${d.b},0.88)`;
      pCtx.lineWidth = curRadius * 1.9;
      pCtx.lineCap = 'round';
      pCtx.beginPath();
      pCtx.moveTo(prevX, prevY);
      pCtx.lineTo(d.x, d.y);
      pCtx.stroke();

      if (d.volume <= 0.03 || d.y >= this.height + 6) {
        d.active = false;
      } else {
        stillActive++;
      }
    }

    pCtx.restore();
    this.activeDripCount = stillActive;
  }

  /**
   * Composites all layers cleanly onto the main 60fps canvas:
   * Surface -> Paint -> Wet Drip Specular Highlights -> Acetate Stencil (with live Peel Curl) -> Ruler & Reticle.
   */
  public render(options: {
    reticleNormX: number;
    reticleNormY: number;
    distance: number;
    nozzle: NozzleSpec;
    nozzleAngleRad: number;
    pigment: PigmentSpec;
    psi: number;
    peelReady: boolean;
    peelProgress: number; // 0..1
    rulerActive: boolean;
    rulerAnchorX: number;
    rulerAnchorY: number;
    rulerAngleRad: number;
    timeSec: number;
  }): void {
    const ctx = this.mainCtx;
    const w = this.width;
    const h = this.height;

    // 1. Baked surface layer
    ctx.drawImage(this.surfaceCanvas, 0, 0, w, h);

    // 2. Persistent painted mural layer
    ctx.drawImage(this.paintCanvas, 0, 0, w, h);

    // 3. Glossy specular droplet highlights on active wet drips
    if (this.activeDripCount > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
        const d = this.drips[i];
        if (!d.active) continue;
        const r = Math.max(0.8, d.radius * (0.45 + d.volume * 0.55));
        ctx.beginPath();
        ctx.arc(d.x - r * 0.25, d.y - r * 0.2, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Translucent Acetate Stencil Sheet with Real-Time Horizontal Peel Curl!
    if (this.activeStencil && this.stencilClipPath) {
      const peel = clamp(options.peelProgress, 0, 1);
      const { x: mx, y: my, w: mw, h: mh } = this.muralRect;
      const peelX = mx + mw * peel;

      ctx.save();
      // Clip acetate sheet to the remaining unpeeled region [peelX .. w]
      ctx.beginPath();
      ctx.rect(peelX, 0, Math.max(0, w - peelX), h);
      ctx.clip();

      // Frosted translucent acetate sheet everywhere OUTSIDE the cutout
      ctx.save();
      const inv = new Path2D();
      inv.rect(mx - 24, my - 24, mw + 48, mh + 48);
      inv.addPath(this.stencilClipPath);
      ctx.clip(inv, 'evenodd');

      ctx.fillStyle =
        this.surface.id === 'paper'
          ? 'rgba(20, 22, 28, 0.32)'
          : 'rgba(218, 226, 236, 0.19)';
      ctx.fillRect(mx - 24, my - 24, mw + 48, mh + 48);
      ctx.restore();

      // Paint overspray accumulated on the acetate sheet peels away with it!
      ctx.drawImage(this.acetateCanvas, 0, 0, w, h);

      // Crisp cutout edge registration line
      ctx.strokeStyle = options.peelReady
        ? 'rgba(56, 242, 184, 0.72)'
        : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.1;
      ctx.stroke(this.stencilClipPath);

      // Outer acetate tape border
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(mx - 24, my - 24, mw + 48, mh + 48);

      ctx.restore();

      // Animated peeled-back curl fold shadow & highlight strip along `peelX`
      if (peel > 0.01 && peel < 0.99) {
        const foldW = Math.min(54, 18 + peel * 40);
        const foldGrad = ctx.createLinearGradient(peelX, 0, peelX + foldW, 0);
        foldGrad.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
        foldGrad.addColorStop(0.28, 'rgba(255, 255, 255, 0.34)');
        foldGrad.addColorStop(0.75, 'rgba(210, 222, 235, 0.14)');
        foldGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = foldGrad;
        ctx.fillRect(peelX, my - 24, foldW, mh + 48);
      }

      // Lifted corner tape cue when coverage >= 85%
      if (options.peelReady && peel < 0.05) {
        const pulse = 0.65 + 0.35 * Math.sin(options.timeSec * 6);
        const cornerSize = 30;
        const cx0 = mx - 24;
        const cy0 = my - 24;
        ctx.fillStyle = `rgba(255, 90, 31, ${(0.72 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(cx0, cy0);
        ctx.lineTo(cx0 + cornerSize, cy0);
        ctx.lineTo(cx0, cy0 + cornerSize);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx0 + cornerSize, cy0);
        ctx.lineTo(cx0, cy0 + cornerSize);
        ctx.stroke();
      }
    }

    // 5. Virtual Straight-Edge Masking Ruler (FREEWALL, L2 + □)
    if (options.rulerActive) {
      const rx = options.rulerAnchorX * w;
      const ry = options.rulerAnchorY * h;
      const cos = Math.cos(options.rulerAngleRad);
      const sin = Math.sin(options.rulerAngleRad);
      const nx = -sin;
      const ny = cos;
      const len = Math.max(w, h);
      const tapeH = 26;

      ctx.save();
      ctx.fillStyle = 'rgba(242, 230, 194, 0.24)';
      ctx.beginPath();
      ctx.moveTo(rx - cos * len, ry - sin * len);
      ctx.lineTo(rx + cos * len, ry + sin * len);
      ctx.lineTo(rx + cos * len + nx * tapeH, ry + sin * len + ny * tapeH);
      ctx.lineTo(rx - cos * len + nx * tapeH, ry - sin * len + ny * tapeH);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#ff5a1f';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(rx - cos * len, ry - sin * len);
      ctx.lineTo(rx + cos * len, ry + sin * len);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 6. Dynamic Nozzle Spray Cone Reticle (radius, chisel angle & wetness warning)
    const rx = options.reticleNormX * w;
    const ry = options.reticleNormY * h;
    const distScale = 0.68 + options.distance * 1.35;
    const radX = options.nozzle.baseRadiusPx * distScale;
    const radY = radX * options.nozzle.aspectRatio;

    const wx = clamp(Math.floor(options.reticleNormX * WET_W), 0, WET_W - 1);
    const wy = clamp(Math.floor(options.reticleNormY * WET_H), 0, WET_H - 1);
    const localWet = this.wetness[wy * WET_W + wx];

    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(options.nozzleAngleRad);

    // Outer spray cone contour
    ctx.strokeStyle =
      options.psi < 20
        ? 'rgba(255, 68, 56, 0.85)'
        : localWet > 0.7
          ? 'rgba(250, 204, 21, 0.9)'
          : this.surface.id === 'paper'
            ? 'rgba(20, 22, 28, 0.65)'
            : 'rgba(255, 255, 255, 0.62)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.ellipse(0, 0, radX, radY, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Inner precision crosshair + loaded pigment center dot
    ctx.strokeStyle =
      this.surface.id === 'paper' ? 'rgba(20,22,28,0.45)' : 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(6, 0);
    ctx.moveTo(0, -6);
    ctx.lineTo(0, 6);
    ctx.stroke();

    ctx.fillStyle = options.pigment.hex;
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * Composites wall + artwork + subtle CHROMA // 94 editorial print stamp into a PNG data URL.
   */
  public exportPngDataUrl(): string {
    const out = document.createElement('canvas');
    out.width = this.paintCanvas.width;
    out.height = this.paintCanvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(this.surfaceCanvas, 0, 0);
    ctx.drawImage(this.paintCanvas, 0, 0);

    // Subtle editorial corner print mark
    ctx.fillStyle =
      this.surface.id === 'paper' ? 'rgba(20,22,28,0.55)' : 'rgba(255,255,255,0.45)';
    ctx.font = `600 ${Math.round(11 * this.dpr)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(
      'CHROMA // 94 · DUALSENSE SANDBOX',
      out.width - 18 * this.dpr,
      out.height - 16 * this.dpr
    );
    return out.toDataURL('image/png');
  }
}
