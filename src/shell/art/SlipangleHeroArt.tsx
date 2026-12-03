import { useEffect, useRef } from 'react';
import type { HeroArtProps } from '@shared/experiences';

interface Point2D {
  x: number;
  y: number;
}

const CIRCUIT_CTRL: readonly Point2D[] = [
  { x: 0.24, y: 0.24 },
  { x: 0.58, y: 0.18 },
  { x: 0.8, y: 0.3 },
  { x: 0.72, y: 0.48 },
  { x: 0.52, y: 0.44 },
  { x: 0.48, y: 0.58 },
  { x: 0.76, y: 0.68 },
  { x: 0.62, y: 0.82 },
  { x: 0.26, y: 0.76 },
  { x: 0.2, y: 0.52 },
];

function sampleClosedCatmullRom(points: readonly Point2D[], samplesPerSeg: number): Point2D[] {
  const out: Point2D[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  return out;
}

const SPLINE_NORM = sampleClosedCatmullRom(CIRCUIT_CTRL, 18);

/**
 * 03 // SLIPANGLE // 01 — Architectural dark-graphite Swiss motorsport circuit blueprint
 * with elevation contours, vermilion animated apex line, and flicker-free 60fps resizing.
 */
export function SlipangleHeroArt({ active, surfaceHex, telemetryRef }: HeroArtProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let targetW = Math.max(1, Math.round(canvas.clientWidth));
    let targetH = Math.max(1, Math.round(canvas.clientHeight));

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        targetW = Math.max(1, Math.round(entry.contentRect.width));
        targetH = Math.max(1, Math.round(entry.contentRect.height));
      }
    });
    ro.observe(canvas);

    let rafId = 0;
    let lastNow = performance.now();
    let focusMix = activeRef.current ? 1 : 0;
    let lapProgress = 0.12;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (targetW !== width || targetH !== height) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        width = targetW;
        height = targetH;
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      const isFocused = activeRef.current;
      focusMix += ((isFocused ? 1 : 0) - focusMix) * Math.min(1, dt * 6.5);
      const r2Pull = isFocused ? telemetryRef.current.r2Tension : 0;
      const speed = 0.05 + focusMix * 0.085 + r2Pull * 0.16;
      lapProgress = (lapProgress + dt * speed) % 1;

      ctx.fillStyle = surfaceHex;
      ctx.fillRect(0, 0, width, height);

      const gridStep = 44;
      ctx.strokeStyle = `rgba(242, 237, 228, ${(0.025 + focusMix * 0.025).toFixed(3)})`;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let x = gridStep; x < width; x += gridStep) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = gridStep; y < height; y += gridStep) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      const box = Math.min(width * 0.86, height * 0.58) * (0.95 + focusMix * 0.05);
      const ox = (width - box) * 0.5;
      const oy = height * 0.45 - box * 0.5;

      for (let c = 1; c <= 3; c++) {
        const scale = 1 + c * 0.11;
        ctx.strokeStyle = `rgba(242, 237, 228, ${((0.045 + focusMix * 0.04) / c).toFixed(3)})`;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (let i = 0; i < SPLINE_NORM.length; i++) {
          const p = SPLINE_NORM[i];
          const px = ox + box * 0.5 + (p.x - 0.5) * box * scale;
          const py = oy + box * 0.5 + (p.y - 0.5) * box * scale;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }

      const mapPt = (p: Point2D) => ({
        x: ox + p.x * box,
        y: oy + p.y * box,
      });

      ctx.strokeStyle = `rgba(242, 237, 228, ${(0.06 + focusMix * 0.06).toFixed(3)})`;
      ctx.lineWidth = Math.max(12, box * 0.048);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < SPLINE_NORM.length; i++) {
        const p = mapPt(SPLINE_NORM[i]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.stroke();

      ctx.strokeStyle = `rgba(242, 237, 228, ${(0.16 + focusMix * 0.22).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      for (let i = 0; i < SPLINE_NORM.length; i++) {
        const p = mapPt(SPLINE_NORM[i]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);

      const sectorIndices = [0, 60, 120];
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgba(242, 237, 228, ${(0.22 + focusMix * 0.3).toFixed(3)})`;
      ctx.textAlign = 'left';
      for (let s = 0; s < sectorIndices.length; s++) {
        const idx = sectorIndices[s];
        const pt = mapPt(SPLINE_NORM[idx]);
        ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
        ctx.fillText(`S${s + 1}`, pt.x + 8, pt.y - 6);
      }

      const totalPts = SPLINE_NORM.length;
      const headFloat = lapProgress * totalPts;
      const headIdx = Math.floor(headFloat) % totalPts;
      const tailLen = Math.floor(totalPts * 0.28);

      for (let k = 0; k < tailLen; k++) {
        const i0 = (headIdx - k + totalPts) % totalPts;
        const i1 = (headIdx - k - 1 + totalPts) % totalPts;
        const p0 = mapPt(SPLINE_NORM[i0]);
        const p1 = mapPt(SPLINE_NORM[i1]);
        const frac = 1 - k / tailLen;
        ctx.strokeStyle = `rgba(224, 52, 36, ${(Math.pow(frac, 1.8) * (0.35 + focusMix * 0.65)).toFixed(3)})`;
        ctx.lineWidth = 1.2 + frac * 1.8;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }

      const pPrev = mapPt(SPLINE_NORM[(headIdx - 2 + totalPts) % totalPts]);
      const pCurr = mapPt(SPLINE_NORM[headIdx]);
      const pNext = mapPt(SPLINE_NORM[(headIdx + 2) % totalPts]);

      const tx = pNext.x - pCurr.x;
      const ty = pNext.y - pCurr.y;
      const tLen = Math.hypot(tx, ty) || 1;
      const ux = tx / tLen;
      const uy = ty / tLen;

      const px = pCurr.x - pPrev.x;
      const py = pCurr.y - pPrev.y;
      const pLen = Math.hypot(px, py) || 1;
      const crossZ = (px / pLen) * uy - (py / pLen) * ux;
      const nx = -uy;
      const ny = ux;

      const vLen = 18 + focusMix * 16 + r2Pull * 14;
      ctx.strokeStyle = `rgba(242, 237, 228, ${(0.35 + focusMix * 0.5).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(pCurr.x, pCurr.y);
      ctx.lineTo(pCurr.x + ux * vLen, pCurr.y + uy * vLen);
      ctx.stroke();

      const latLen = Math.max(-28, Math.min(28, crossZ * 210)) * (0.6 + focusMix * 0.6);
      ctx.strokeStyle = `rgba(224, 52, 36, ${(0.45 + focusMix * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pCurr.x, pCurr.y);
      ctx.lineTo(pCurr.x + nx * latLen, pCurr.y + ny * latLen);
      ctx.stroke();

      const glowR = 16 + focusMix * 10;
      const carGlow = ctx.createRadialGradient(pCurr.x, pCurr.y, 1, pCurr.x, pCurr.y, glowR);
      carGlow.addColorStop(0, `rgba(224, 52, 36, ${(0.4 + focusMix * 0.45).toFixed(3)})`);
      carGlow.addColorStop(1, 'rgba(224, 52, 36, 0)');
      ctx.fillStyle = carGlow;
      ctx.beginPath();
      ctx.arc(pCurr.x, pCurr.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f2ede4';
      ctx.beginPath();
      ctx.arc(pCurr.x, pCurr.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [surfaceHex, telemetryRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full block"
    />
  );
}
