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
export const WALL_TEX_W = 1536;
export const WALL_TEX_H = 960;
const PBR_AUX_W = 512;
const PBR_AUX_H = 320;
const WET_W = 160;
const WET_H = 100;
const COV_W = 144;
const COV_H = 96;
const MAX_UNDO_SNAPSHOTS = 10;

export interface StencilCoverageGrid {
  width: number;
  height: number;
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
  volume: number;
  r: number;
  g: number;
  b: number;
}

export interface SprayStrokeParams {
  normX: number; // 0..1 on mural wall
  normY: number; // 0..1 on mural wall
  flow: number;
  distance: number; // 0 = close (dense/glossy/wet), 1 = far (wide/feathered mist)
  nozzle: NozzleSpec;
  nozzleAngleRad: number;
  pigment: PigmentSpec;
  lowPressure: boolean;
  rulerActive: boolean;
  rulerAnchorX: number;
  rulerAnchorY: number;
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
 * Generates an organic, velvety 192×192 Gaussian airbrush brush mask (smooth radial mist +
 * ultra-fine micro-grain — zero MS-Paint circles!).
 */
function createAirbrushMaskCanvas(size = 192): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rand = createMulberry32Signed(0x7c94ae11);
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    const dy = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const r2 = dx * dx + dy * dy;
      const idx = (y * size + x) * 4;
      if (r2 >= 1) {
        img.data[idx + 3] = 0;
        continue;
      }
      const r = Math.sqrt(r2);
      // Velvety Gaussian core + soft mist shoulder
      const gauss = Math.exp(-r2 * 4.2) * (1 - r * r);
      // Fine aerosol micro-grain increases subtly in the outer overspray feather
      const grain = 0.88 + rand() * (0.12 + r * 0.28);
      const alpha = clamp(gauss * grain, 0, 1);

      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Generates a fine overspray speckle stamp for realistic low-PSI sputtering and outer mist texture.
 */
function createMistSpeckleCanvas(size = 192): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = createMulberry32Signed(0x94c0ffee);
  const half = size * 0.5;

  for (let i = 0; i < 420; i++) {
    const angle = (rand() + 1) * Math.PI;
    const dist = Math.pow(Math.abs(rand()), 0.72) * (half - 4);
    const px = half + Math.cos(angle) * dist;
    const py = half + Math.sin(angle) * dist;
    const dotR = 0.55 + Math.abs(rand()) * 1.45 * (1 - dist / half);
    const a = (1 - dist / half) * (0.28 + Math.abs(rand()) * 0.52);
    ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

/**
 * High-Resolution PBR Texture & Aerosol Painting Engine for CHROMA // 94.
 * Drives live Three.js CanvasTextures:
 * - `compositeCanvas` (1536×960): Baked surface + velvety acrylic paint + baked matte drips
 * - `bumpCanvas` (512×320): Surface relief heightmap + raised thick wet drips
 * - `roughnessCanvas` (512×320): Dynamic wet-to-matte PBR specular gloss map
 * - `acetateCanvas` (1536×960): Translucent stencil film with cutouts & real overspray
 */
export class ChromaPainterEngine {
  public readonly compositeCanvas: HTMLCanvasElement;
  private compositeCtx: CanvasRenderingContext2D;

  private surfaceCanvas: HTMLCanvasElement;
  private surfaceCtx: CanvasRenderingContext2D;

  private paintCanvas: HTMLCanvasElement;
  private paintCtx: CanvasRenderingContext2D;

  public readonly bumpCanvas: HTMLCanvasElement;
  private bumpCtx: CanvasRenderingContext2D;

  public readonly roughnessCanvas: HTMLCanvasElement;
  private roughnessCtx: CanvasRenderingContext2D;

  public readonly acetateCanvas: HTMLCanvasElement;
  private acetateCtx: CanvasRenderingContext2D;
  private acetateOversprayCanvas: HTMLCanvasElement;
  private acetateOversprayCtx: CanvasRenderingContext2D;

  // Cached airbrush stamps (zero per-frame allocation)
  private airbrushMask: HTMLCanvasElement;
  private mistMask: HTMLCanvasElement;
  private tintedAirbrush: HTMLCanvasElement;
  private tintedAirbrushCtx: CanvasRenderingContext2D;
  private tintedMist: HTMLCanvasElement;
  private tintedMistCtx: CanvasRenderingContext2D;
  private lastTintedHex = '';

  private heightmap = new Uint8Array(PBR_AUX_W * PBR_AUX_H);
  private wetness = new Float32Array(WET_W * WET_H);
  private drips: DripParticle[] = [];
  private activeDripCount = 0;
  public totalDripsSpawned = 0;

  private surface: SurfaceSpec;
  private activeStencil: StencilLayerSpec | null = null;
  private stencilClipPath: Path2D | null = null;
  public readonly coverageGrid: StencilCoverageGrid = createStencilCoverageGrid();
  public readonly muralRect: MuralRect;

  private undoStack: HTMLCanvasElement[] = [];

  // Continuous stroke interpolation tracking
  private prevStrokeX: number | null = null;
  private prevStrokeY: number | null = null;

  // Dirty flags for Three.js GPU texture uploads
  public albedoDirty = true;
  public bumpDirty = true;
  public roughnessDirty = true;
  public acetateDirty = true;
  private roughnessDryAccum = 0;

  constructor(initialSurface: SurfaceSpec) {
    this.surface = initialSurface;

    this.compositeCanvas = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    this.compositeCtx = this.compositeCanvas.getContext('2d', { alpha: false })!;

    this.surfaceCanvas = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    this.surfaceCtx = this.surfaceCanvas.getContext('2d', { alpha: false })!;

    this.paintCanvas = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    this.paintCtx = this.paintCanvas.getContext('2d')!;

    this.bumpCanvas = this.makeCanvas(PBR_AUX_W, PBR_AUX_H);
    this.bumpCtx = this.bumpCanvas.getContext('2d', { alpha: false })!;

    this.roughnessCanvas = this.makeCanvas(PBR_AUX_W, PBR_AUX_H);
    this.roughnessCtx = this.roughnessCanvas.getContext('2d', { alpha: false })!;

    this.acetateCanvas = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    this.acetateCtx = this.acetateCanvas.getContext('2d')!;

    this.acetateOversprayCanvas = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    this.acetateOversprayCtx = this.acetateOversprayCanvas.getContext('2d')!;

    this.airbrushMask = createAirbrushMaskCanvas(192);
    this.mistMask = createMistSpeckleCanvas(192);

    this.tintedAirbrush = this.makeCanvas(192, 192);
    this.tintedAirbrushCtx = this.tintedAirbrush.getContext('2d')!;
    this.tintedMist = this.makeCanvas(192, 192);
    this.tintedMistCtx = this.tintedMist.getContext('2d')!;

    // Centered poster/mural frame inside the 1536×960 wall texture
    const frameH = WALL_TEX_H * 0.82;
    const frameW = frameH * 1.18;
    this.muralRect = {
      x: (WALL_TEX_W - frameW) * 0.5,
      y: (WALL_TEX_H - frameH) * 0.5,
      w: frameW,
      h: frameH,
    };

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

    this.bakeSurface(initialSurface);
    this.recompositeWall();
  }

  private makeCanvas(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  private ensureTintedStamps(hex: string): void {
    if (this.lastTintedHex === hex) return;
    this.lastTintedHex = hex;

    const tint = (
      dstCtx: CanvasRenderingContext2D,
      mask: HTMLCanvasElement
    ) => {
      dstCtx.globalCompositeOperation = 'source-over';
      dstCtx.clearRect(0, 0, 192, 192);
      dstCtx.drawImage(mask, 0, 0);
      dstCtx.globalCompositeOperation = 'source-in';
      dstCtx.fillStyle = hex;
      dstCtx.fillRect(0, 0, 192, 192);
      dstCtx.globalCompositeOperation = 'source-over';
    };

    tint(this.tintedAirbrushCtx, this.airbrushMask);
    tint(this.tintedMistCtx, this.mistMask);
  }

  public endStroke(): void {
    this.prevStrokeX = null;
    this.prevStrokeY = null;
  }

  public setSurface(spec: SurfaceSpec): void {
    this.surface = spec;
    this.bakeSurface(spec);
    this.recompositeWall();
  }

  public hasActiveStencil(): boolean {
    return this.activeStencil !== null;
  }

  public setStencilLayer(layer: StencilLayerSpec | null): void {
    this.activeStencil = layer;
    this.acetateOversprayCtx.clearRect(0, 0, WALL_TEX_W, WALL_TEX_H);
    this.endStroke();
    if (layer) {
      rasterizeStencilCoverage(this.coverageGrid, layer);
      this.rebuildStencilPath();
      this.rebuildAcetateTexture(false);
    } else {
      this.stencilClipPath = null;
      this.coverageGrid.totalOpenCells = 0;
      this.coverageGrid.paintedOpenCells = 0;
      this.acetateCtx.clearRect(0, 0, WALL_TEX_W, WALL_TEX_H);
      this.acetateDirty = true;
    }
  }

  public refreshAcetateOverlay(peelReady: boolean): void {
    if (!this.activeStencil) return;
    this.rebuildAcetateTexture(peelReady);
  }

  public clearWall(): void {
    this.paintCtx.clearRect(0, 0, WALL_TEX_W, WALL_TEX_H);
    this.acetateOversprayCtx.clearRect(0, 0, WALL_TEX_W, WALL_TEX_H);
    this.wetness.fill(0);
    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      this.drips[i].active = false;
    }
    this.activeDripCount = 0;
    this.totalDripsSpawned = 0;
    this.undoStack = [];
    this.endStroke();
    this.resetRoughnessBase();
    this.recompositeWall();
    if (this.activeStencil) {
      this.rebuildAcetateTexture(false);
    }
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getActiveDripCount(): number {
    return this.activeDripCount;
  }

  public pushUndoSnapshot(): void {
    const snap = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    snap.getContext('2d')?.drawImage(this.paintCanvas, 0, 0);
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO_SNAPSHOTS) {
      this.undoStack.shift();
    }
  }

  public undo(): boolean {
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.paintCtx.clearRect(0, 0, WALL_TEX_W, WALL_TEX_H);
    this.paintCtx.drawImage(snap, 0, 0);
    this.wetness.fill(0);
    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      this.drips[i].active = false;
    }
    this.activeDripCount = 0;
    this.resetRoughnessBase();
    this.recompositeWall();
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

  /**
   * Builds the frosted acetate stencil sheet texture (transparent inside cutouts, frosted +
   * overspray paint outside) mapped onto the 3D curling stencil mesh.
   */
  private rebuildAcetateTexture(peelReady: boolean): void {
    const ctx = this.acetateCtx;
    ctx.clearRect(0, 0, WALL_TEX_W, WALL_TEX_H);
    if (!this.activeStencil || !this.stencilClipPath) {
      this.acetateDirty = true;
      return;
    }

    const { x: mx, y: my, w: mw, h: mh } = this.muralRect;
    const pad = 34;

    ctx.save();
    // Clip to sheet minus cutouts
    const sheet = new Path2D();
    sheet.rect(mx - pad, my - pad, mw + pad * 2, mh + pad * 2);
    sheet.addPath(this.stencilClipPath);
    ctx.clip(sheet, 'evenodd');

    // Translucent frosted mylar/acetate sheet
    ctx.fillStyle =
      this.surface.id === 'paper'
        ? 'rgba(22, 26, 34, 0.44)'
        : 'rgba(218, 228, 240, 0.24)';
    ctx.fillRect(mx - pad, my - pad, mw + pad * 2, mh + pad * 2);

    // Subtle matte acetate grid ticks
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let gx = mx; gx <= mx + mw; gx += 96) {
      ctx.beginPath();
      ctx.moveTo(gx, my - pad);
      ctx.lineTo(gx, my + mh + pad);
      ctx.stroke();
    }

    // Real paint overspray accumulated on the acetate sheet
    ctx.drawImage(this.acetateOversprayCanvas, 0, 0);
    ctx.restore();

    // Masking tape strips holding the 4 corners of the stencil sheet
    ctx.fillStyle = peelReady ? 'rgba(56, 242, 184, 0.72)' : 'rgba(242, 228, 184, 0.56)';
    ctx.fillRect(mx - pad - 12, my - pad - 8, 56, 22);
    ctx.fillRect(mx + mw + pad - 44, my - pad - 8, 56, 22);
    ctx.fillRect(mx - pad - 12, my + mh + pad - 14, 56, 22);
    ctx.fillRect(mx + mw + pad - 44, my + mh + pad - 14, 56, 22);

    // Crisp laser-cut cutout edges
    ctx.strokeStyle = peelReady
      ? 'rgba(56, 242, 184, 0.92)'
      : 'rgba(255, 255, 255, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.stroke(this.stencilClipPath);

    // Acetate sheet outer rim
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(mx - pad, my - pad, mw + pad * 2, mh + pad * 2);

    this.acetateDirty = true;
  }

  private sampleHeight(normX: number, normY: number): number {
    const hx = clamp(Math.floor(normX * PBR_AUX_W), 0, PBR_AUX_W - 1);
    const hy = clamp(Math.floor(normY * PBR_AUX_H), 0, PBR_AUX_H - 1);
    return this.heightmap[hy * PBR_AUX_W + hx] / 255;
  }

  private getBaseRoughnessByte(): number {
    if (this.surface.id === 'steel') return 112;
    if (this.surface.id === 'paper') return 244;
    if (this.surface.id === 'brick') return 234;
    return 222; // raw concrete
  }

  private resetRoughnessBase(): void {
    const v = this.getBaseRoughnessByte();
    this.roughnessCtx.fillStyle = `rgb(${v},${v},${v})`;
    this.roughnessCtx.fillRect(0, 0, PBR_AUX_W, PBR_AUX_H);
    this.roughnessDirty = true;
  }

  private recompositeWall(): void {
    const ctx = this.compositeCtx;
    ctx.drawImage(this.surfaceCanvas, 0, 0);
    ctx.drawImage(this.paintCanvas, 0, 0);
    this.albedoDirty = true;
  }

  /**
   * Procedurally bakes the high-res 3D PBR wall surface (albedo + bump/relief + base roughness).
   */
  private bakeSurface(spec: SurfaceSpec): void {
    const ctx = this.surfaceCtx;
    const w = WALL_TEX_W;
    const h = WALL_TEX_H;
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

    // 1. Build PBR heightmap + Bump canvas
    const bumpImg = this.bumpCtx.createImageData(PBR_AUX_W, PBR_AUX_H);
    for (let y = 0; y < PBR_AUX_H; y++) {
      const ny = y / PBR_AUX_H;
      for (let x = 0; x < PBR_AUX_W; x++) {
        const nx = x / PBR_AUX_W;
        let val = 152 + rand() * 42;

        if (spec.id === 'brick') {
          const row = Math.floor(ny * 16);
          const rowFrac = (ny * 16) % 1;
          const colShift = (row % 2) * 0.5;
          const colFrac = (nx * 9 + colShift) % 1;
          const isMortar = rowFrac < 0.14 || colFrac < 0.065;
          val = isMortar ? 28 + rand() * 18 : 190 + rand() * 44;
        } else if (spec.id === 'concrete') {
          const seamX = Math.abs(((nx * 4) % 1) - 0.5) > 0.493;
          const seamY = Math.abs(((ny * 3) % 1) - 0.5) > 0.493;
          // Broad troweled concrete undulations + micro-pitting
          const wave = Math.sin(nx * 19 + ny * 7) * 16 + Math.cos(ny * 13 - nx * 9) * 12;
          val = seamX || seamY ? 42 : 158 + wave + rand() * 34;
        } else if (spec.id === 'steel') {
          const panelSeam = Math.abs(((nx * 5) % 1) - 0.5) > 0.494;
          val = panelSeam ? 35 : 188 + Math.sin(ny * 140) * 12 + rand() * 12;
        } else {
          // Cold-press archival cotton rag fiber tooth
          val = 178 + Math.sin(ny * 110 + nx * 16) * 16 + rand() * 32;
        }

        const byte = clamp(Math.round(val), 8, 255);
        this.heightmap[y * PBR_AUX_W + x] = byte;
        const pIdx = (y * PBR_AUX_W + x) * 4;
        bumpImg.data[pIdx] = byte;
        bumpImg.data[pIdx + 1] = byte;
        bumpImg.data[pIdx + 2] = byte;
        bumpImg.data[pIdx + 3] = 255;
      }
    }
    this.bumpCtx.putImageData(bumpImg, 0, 0);
    this.bumpDirty = true;

    // 2. Render rich Albedo detail
    if (spec.id === 'concrete') {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.4, w * 0.06, w * 0.5, h * 0.5, w * 0.72);
      grad.addColorStop(0, '#3a3e45');
      grad.addColorStop(0.65, '#2b2e34');
      grad.addColorStop(1, '#1d2025');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Subtle cloudy concrete tone variation
      for (let i = 0; i < 48; i++) {
        const cx = ((rand() + 1) * 0.5) * w;
        const cy = ((rand() + 1) * 0.5) * h;
        const rad = 70 + Math.abs(rand()) * 170;
        const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
        const light = rand() > 0;
        g.addColorStop(0, light ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }

      // Formwork architectural panels & recessed tie-holes
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 2;
      for (let c = 1; c < 4; c++) {
        const px = (w / 4) * c;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, h);
        ctx.stroke();
      }
      for (let r = 1; r < 3; r++) {
        const py = (h / 3) * r;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(w, py);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.52)';
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 3; r++) {
          const px1 = (c + 0.18) * (w / 4);
          const px2 = (c + 0.82) * (w / 4);
          const py = (r + 0.5) * (h / 3);
          ctx.beginPath();
          ctx.arc(px1, py, 5, 0, Math.PI * 2);
          ctx.arc(px2, py, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (spec.id === 'brick') {
      ctx.fillStyle = '#1f1816';
      ctx.fillRect(0, 0, w, h);
      const rows = 16;
      const cols = 9;
      const bh = h / rows;
      const bw = w / cols;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const bx = c * bw + offset;
          const by = r * bh;
          const shade = rand() * 18;
          ctx.fillStyle = `rgb(${Math.round(82 + shade)}, ${Math.round(48 + shade * 0.6)}, ${Math.round(40 + shade * 0.5)})`;
          ctx.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fillRect(bx + 4, by + 4, bw - 8, 3);
        }
      }
    } else if (spec.id === 'steel') {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#343e4a');
      grad.addColorStop(0.5, '#262e38');
      grad.addColorStop(1, '#1a2028');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 240; i++) {
        const y = (i / 240) * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 2.4;
      for (let c = 1; c < 5; c++) {
        const x = (w / 5) * c;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
    } else {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.08, w * 0.5, h * 0.5, w * 0.78);
      grad.addColorStop(0, '#f2ede2');
      grad.addColorStop(1, '#dcd3c2');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle micro-pitting speckle pass
    for (let i = 0; i < 4500; i++) {
      const sx = ((rand() + 1) * 0.5) * w;
      const sy = ((rand() + 1) * 0.5) * h;
      const bright = rand() > 0;
      ctx.fillStyle =
        spec.id === 'paper'
          ? bright
            ? 'rgba(255,255,255,0.22)'
            : 'rgba(110,92,70,0.09)'
          : bright
            ? 'rgba(255,255,255,0.05)'
            : 'rgba(0,0,0,0.14)';
      ctx.fillRect(sx, sy, 2, 2);
    }

    this.resetRoughnessBase();
  }

  /**
   * Deposits realistic continuous velvety aerosol paint with feathered Gaussian core,
   * fine outer micro-mist overspray, live PBR wet specular roughness, and gravity drips.
   */
  public applySpray(params: SprayStrokeParams): number {
    if (params.flow <= 0.02) {
      this.endStroke();
      return evaluateStencilCoverage(this.coverageGrid);
    }

    this.ensureTintedStamps(params.pigment.hex);

    const endX = params.normX * WALL_TEX_W;
    const endY = params.normY * WALL_TEX_H;
    const startX = this.prevStrokeX ?? endX;
    const startY = this.prevStrokeY ?? endY;
    this.prevStrokeX = endX;
    this.prevStrokeY = endY;

    const distScale = 0.72 + params.distance * 1.48;
    // Scale nozzle radius cleanly into 1536×960 texture pixels
    const radX = params.nozzle.baseRadiusPx * 1.38 * distScale;
    const radY = radX * params.nozzle.aspectRatio;

    const strokeLen = Math.hypot(endX - startX, endY - startY);
    const stepPx = Math.max(3.5, Math.min(radX, radY) * 0.24);
    const steps = clamp(Math.ceil(strokeLen / stepPx), 1, 24);

    // Per-stamp opacity calibrated so overlapping continuous stamps build rich velvety acrylic
    const baseOpacity = clamp(
      (0.16 + params.nozzle.hardness * 0.24) *
        params.flow *
        (1.08 - params.distance * 0.52) /
        Math.sqrt(steps * 0.65 + 0.35),
      0.04,
      0.52
    );

    const stampLayer = (
      targetCtx: CanvasRenderingContext2D,
      clipStencil: 'inside' | 'outside' | 'none'
    ) => {
      targetCtx.save();

      if (clipStencil === 'inside' && this.stencilClipPath) {
        targetCtx.clip(this.stencilClipPath, 'evenodd');
      } else if (clipStencil === 'outside' && this.stencilClipPath) {
        const inv = new Path2D();
        inv.rect(0, 0, WALL_TEX_W, WALL_TEX_H);
        inv.addPath(this.stencilClipPath);
        targetCtx.clip(inv, 'evenodd');
      }

      if (params.rulerActive && clipStencil !== 'outside') {
        const rx = params.rulerAnchorX * WALL_TEX_W;
        const ry = params.rulerAnchorY * WALL_TEX_H;
        const rCos = Math.cos(params.rulerAngleRad);
        const rSin = Math.sin(params.rulerAngleRad);
        const big = WALL_TEX_W * 2;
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

      for (let s = 0; s < steps; s++) {
        const t = steps === 1 ? 1 : (s + 1) / steps;
        const jitter = params.lowPressure ? radX * 0.35 : radX * 0.06;
        const px = startX + (endX - startX) * t + (Math.random() - 0.5) * jitter;
        const py = startY + (endY - startY) * t + (Math.random() - 0.5) * jitter;

        const hVal = this.sampleHeight(px / WALL_TEX_W, py / WALL_TEX_H);
        const toothMod = 1 - this.surface.grainStrength * (1 - hVal) * 0.65;

        targetCtx.save();
        targetCtx.translate(px, py);
        targetCtx.rotate(params.nozzleAngleRad + (Math.random() - 0.5) * 0.12);

        if (params.lowPressure) {
          // Low-PSI uneven dry sputter!
          targetCtx.globalAlpha = clamp(baseOpacity * 1.15 * toothMod, 0.08, 0.65);
          targetCtx.drawImage(
            this.tintedMist,
            -radX * 0.95,
            -radY * 0.95,
            radX * 1.9,
            radY * 1.9
          );
        } else {
          // 1. Silky Gaussian airbrush acrylic body
          targetCtx.globalAlpha = clamp(baseOpacity * toothMod, 0.04, 0.55);
          targetCtx.drawImage(this.tintedAirbrush, -radX, -radY, radX * 2, radY * 2);

          // 2. Fine feathered outer mist overspray
          targetCtx.globalAlpha = clamp(
            baseOpacity * (0.28 + params.distance * 0.35) * toothMod,
            0.02,
            0.32
          );
          targetCtx.drawImage(
            this.tintedMist,
            -radX * 1.38,
            -radY * 1.38,
            radX * 2.76,
            radY * 2.76
          );
        }

        targetCtx.restore();
      }

      targetCtx.restore();
    };

    if (this.activeStencil) {
      stampLayer(this.paintCtx, 'inside');
      stampLayer(this.acetateOversprayCtx, 'outside');
      this.rebuildAcetateTexture(
        evaluateStencilCoverage(this.coverageGrid) >= 85
      );

      // Update stencil coverage grid across the stroke
      for (let s = 0; s < steps; s++) {
        const t = steps === 1 ? 1 : (s + 1) / steps;
        const px = startX + (endX - startX) * t;
        const py = startY + (endY - startY) * t;
        const mNormX = (px - this.muralRect.x) / Math.max(1, this.muralRect.w);
        const mNormY = (py - this.muralRect.y) / Math.max(1, this.muralRect.h);
        const mRadX = (radX * 0.68) / Math.max(1, this.muralRect.w);
        const mRadY = (Math.max(radY, radX * 0.45) * 0.68) / Math.max(1, this.muralRect.h);
        stampStencilCoverage(this.coverageGrid, mNormX, mNormY, mRadX, mRadY);
      }
    } else {
      stampLayer(this.paintCtx, 'none');
    }

    // Stamp live glossy WETNESS into the PBR roughnessMap (darker = lower roughness = specular sheen!)
    const rScaleX = PBR_AUX_W / WALL_TEX_W;
    const rScaleY = PBR_AUX_H / WALL_TEX_H;
    const rx = endX * rScaleX;
    const ry = endY * rScaleY;
    const rRadX = Math.max(4, radX * rScaleX * 0.82);
    const rRadY = Math.max(3, radY * rScaleY * 0.82);
    const wetStrength = clamp(
      (0.18 + (1 - params.distance) * 0.48) * params.flow,
      0.08,
      0.62
    );

    const rg = this.roughnessCtx.createRadialGradient(rx, ry, 1, rx, ry, Math.max(rRadX, rRadY));
    rg.addColorStop(0, `rgba(22, 22, 22, ${wetStrength.toFixed(3)})`);
    rg.addColorStop(1, 'rgba(22, 22, 22, 0)');
    this.roughnessCtx.fillStyle = rg;
    this.roughnessCtx.beginPath();
    this.roughnessCtx.ellipse(rx, ry, rRadX, rRadY, params.nozzleAngleRad, 0, Math.PI * 2);
    this.roughnessCtx.fill();
    this.roughnessDirty = true;

    // Accumulate surface wetness grid -> spawn realistic 3D glossy gravity drips!
    const closeFactor = Math.pow(1 - clamp(params.distance, 0, 1), 1.65);
    const wetAdd =
      params.flow *
      params.nozzle.dripFactor *
      (0.22 + closeFactor * 1.48) *
      (1.35 - this.surface.absorbency) *
      params.dt *
      4.5;

    if (wetAdd > 0.002) {
      const wx = clamp(Math.floor(params.normX * WET_W), 0, WET_W - 1);
      const wy = clamp(Math.floor(params.normY * WET_H), 0, WET_H - 1);
      const idx = wy * WET_W + wx;
      this.wetness[idx] = Math.min(1.6, this.wetness[idx] + wetAdd);

      if (this.wetness[idx] >= 1.0 && this.activeDripCount < MAX_ACTIVE_DRIPS) {
        this.wetness[idx] = 0.42;
        this.spawnDrip(
          endX + (Math.random() - 0.5) * radX * 0.45,
          endY + (Math.random() - 0.5) * radY * 0.35,
          clamp(2.2 + params.flow * 2.4, 2.0, 4.8),
          params.pigment.rgb.r,
          params.pigment.rgb.g,
          params.pigment.rgb.b
        );
      }
    }

    this.recompositeWall();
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
        d.vy = 24 + Math.random() * 28;
        d.radius = radius;
        d.volume = 0.58 + Math.random() * 0.42;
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
   * Advances wetness drying (roughness returning from wet gloss -> matte acrylic)
   * and steps live gravity drips into BOTH albedo and glossy PBR roughness/bump maps!
   */
  public stepDrips(dt: number): void {
    const safeDt = clamp(dt, 0.001, 0.05);

    const evap = (0.14 + this.surface.absorbency * 0.34) * safeDt;
    for (let i = 0; i < this.wetness.length; i++) {
      if (this.wetness[i] > 0) {
        this.wetness[i] = Math.max(0, this.wetness[i] - evap);
      }
    }

    // Smooth wet-to-matte PBR drying pass (~8Hz to stay ultra lightweight)
    this.roughnessDryAccum += safeDt;
    if (this.roughnessDryAccum >= 0.14) {
      this.roughnessDryAccum = 0;
      const matte = clamp(this.getBaseRoughnessByte() - 18, 120, 215);
      this.roughnessCtx.fillStyle = `rgba(${matte},${matte},${matte},0.055)`;
      this.roughnessCtx.fillRect(0, 0, PBR_AUX_W, PBR_AUX_H);
      this.roughnessDirty = true;
    }

    if (this.activeDripCount === 0) return;

    const pCtx = this.paintCtx;
    const rScaleX = PBR_AUX_W / WALL_TEX_W;
    const rScaleY = PBR_AUX_H / WALL_TEX_H;

    pCtx.save();
    if (this.activeStencil && this.stencilClipPath) {
      pCtx.clip(this.stencilClipPath, 'evenodd');
    }

    let stillActive = 0;
    const dryRate = (0.16 + this.surface.absorbency * 0.38) * safeDt;

    for (let i = 0; i < MAX_ACTIVE_DRIPS; i++) {
      const d = this.drips[i];
      if (!d.active) continue;

      const prevX = d.x;
      const prevY = d.y;

      const nx = clamp(d.x / WALL_TEX_W, 0.01, 0.99);
      const ny = clamp(d.y / WALL_TEX_H, 0.01, 0.99);
      const hL = this.sampleHeight(nx - 1 / PBR_AUX_W, ny);
      const hR = this.sampleHeight(nx + 1 / PBR_AUX_W, ny);
      const slopeX = (hL - hR) * 82;

      d.vx = (d.vx + slopeX * safeDt) * Math.exp(-safeDt * 5.5);
      d.vy = clamp(d.vy + 58 * d.volume * safeDt, 10, 125);
      d.x += d.vx * safeDt;
      d.y += d.vy * safeDt;
      d.volume -= dryRate;

      const curRadius = Math.max(0.9, d.radius * (0.42 + d.volume * 0.58));

      // Subtle dark meniscus edge shadow + creamy drip body
      pCtx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
      pCtx.lineWidth = curRadius * 2.25;
      pCtx.lineCap = 'round';
      pCtx.beginPath();
      pCtx.moveTo(prevX + 1.2, prevY + 1);
      pCtx.lineTo(d.x + 1.2, d.y + 1);
      pCtx.stroke();

      pCtx.strokeStyle = `rgba(${d.r},${d.g},${d.b},0.94)`;
      pCtx.lineWidth = curRadius * 1.85;
      pCtx.beginPath();
      pCtx.moveTo(prevX, prevY);
      pCtx.lineTo(d.x, d.y);
      pCtx.stroke();

      // Glossy specular ridge in PBR roughness & bump maps!
      this.roughnessCtx.strokeStyle = 'rgb(18, 18, 18)';
      this.roughnessCtx.lineWidth = Math.max(1.2, curRadius * rScaleX * 2.0);
      this.roughnessCtx.lineCap = 'round';
      this.roughnessCtx.beginPath();
      this.roughnessCtx.moveTo(prevX * rScaleX, prevY * rScaleY);
      this.roughnessCtx.lineTo(d.x * rScaleX, d.y * rScaleY);
      this.roughnessCtx.stroke();
      this.roughnessDirty = true;

      this.bumpCtx.strokeStyle = 'rgba(242, 242, 242, 0.35)';
      this.bumpCtx.lineWidth = Math.max(1.2, curRadius * rScaleX * 1.8);
      this.bumpCtx.lineCap = 'round';
      this.bumpCtx.beginPath();
      this.bumpCtx.moveTo(prevX * rScaleX, prevY * rScaleY);
      this.bumpCtx.lineTo(d.x * rScaleX, d.y * rScaleY);
      this.bumpCtx.stroke();
      this.bumpDirty = true;

      if (d.volume <= 0.03 || d.y >= WALL_TEX_H + 8) {
        d.active = false;
      } else {
        stillActive++;
      }
    }

    pCtx.restore();
    this.activeDripCount = stillActive;
    this.recompositeWall();
  }

  public exportPngDataUrl(): string {
    const out = this.makeCanvas(WALL_TEX_W, WALL_TEX_H);
    const ctx = out.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(this.compositeCanvas, 0, 0);

    ctx.fillStyle =
      this.surface.id === 'paper' ? 'rgba(20,22,28,0.55)' : 'rgba(255,255,255,0.48)';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('CHROMA // 94 · DUALSENSE SANDBOX', WALL_TEX_W - 24, WALL_TEX_H - 22);
    return out.toDataURL('image/png');
  }
}
