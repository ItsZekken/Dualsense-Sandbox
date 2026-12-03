import { useEffect, useRef } from 'react';
import type { HeroArtProps } from '@shared/experiences';

interface SonarTarget {
  angle: number;
  radiusNorm: number;
  kind: 'relic' | 'wall';
}

const SONAR_TARGETS: readonly SonarTarget[] = [
  { angle: 0.72, radiusNorm: 0.42, kind: 'relic' },
  { angle: 2.15, radiusNorm: 0.68, kind: 'wall' },
  { angle: 3.48, radiusNorm: 0.54, kind: 'relic' },
  { angle: 4.92, radiusNorm: 0.78, kind: 'wall' },
  { angle: 5.75, radiusNorm: 0.34, kind: 'wall' },
];

/**
 * 02 // HADAL // 10920 — P39 emerald phosphor radial sonar with persistent angular
 * sweep, abyssal trench bathymetric contours, and flicker-free 60fps inline resizing.
 */
export function HadalHeroArt({ active, surfaceHex, telemetryRef }: HeroArtProps) {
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
    let sweepAngle = -Math.PI * 0.4;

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
      const sweepSpeed = 0.52 + focusMix * 0.65 + r2Pull * 1.1;
      sweepAngle = (sweepAngle + dt * sweepSpeed) % (Math.PI * 2);

      ctx.fillStyle = surfaceHex;
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.46;
      const maxR = Math.min(width * 0.42, height * 0.31) * (0.94 + focusMix * 0.08 + r2Pull * 0.04);

      const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR * 1.45);
      glow.addColorStop(0, `rgba(56, 242, 184, ${(0.04 + focusMix * 0.08).toFixed(3)})`);
      glow.addColorStop(0.65, `rgba(16, 72, 54, ${(0.03 + focusMix * 0.04).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(3, 6, 5, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      for (let side = -1; side <= 1; side += 2) {
        for (let layer = 0; layer < 3; layer++) {
          ctx.strokeStyle = `rgba(56, 242, 184, ${((0.05 + focusMix * 0.09) * (1 - layer * 0.25)).toFixed(3)})`;
          ctx.lineWidth = layer === 0 ? 1.0 : 0.7;
          ctx.beginPath();
          const steps = 32;
          for (let i = 0; i <= steps; i++) {
            const v = i / steps;
            const y = v * height;
            const pinch = 0.28 + 0.14 * Math.sin(v * Math.PI * 1.3);
            const ridge =
              Math.sin(v * 11 + side * 1.7 + layer * 0.9) * 14 +
              Math.cos(v * 23 - layer * 1.4) * 5;
            const x = cx + side * (width * pinch + layer * 18 + ridge);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      const tickX = Math.min(width - 26, cx + maxR + 22);
      ctx.strokeStyle = `rgba(56, 242, 184, ${(0.1 + focusMix * 0.14).toFixed(3)})`;
      ctx.fillStyle = `rgba(56, 242, 184, ${(0.18 + focusMix * 0.28).toFixed(3)})`;
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      const depths = ['4,200m', '6,400m', '8,600m', '10,920m'];
      for (let i = 0; i < depths.length; i++) {
        const y = height * 0.18 + (i / (depths.length - 1)) * height * 0.56;
        ctx.beginPath();
        ctx.moveTo(tickX - 8, y);
        ctx.lineTo(tickX, y);
        ctx.stroke();
        if (width > 240) {
          ctx.fillText(depths[i], tickX - 11, y + 3);
        }
      }

      ctx.strokeStyle = `rgba(56, 242, 184, ${(0.1 + focusMix * 0.14).toFixed(3)})`;
      ctx.lineWidth = 0.8;
      for (let ring = 1; ring <= 4; ring++) {
        ctx.beginPath();
        ctx.arc(cx, cy, (maxR / 4) * ring, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.strokeStyle = `rgba(56, 242, 184, ${(0.07 + focusMix * 0.08).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(cx - maxR * 1.08, cy);
      ctx.lineTo(cx + maxR * 1.08, cy);
      ctx.moveTo(cx, cy - maxR * 1.08);
      ctx.lineTo(cx, cy + maxR * 1.08);
      ctx.stroke();

      const trailArc = 0.92;
      const trailSlices = 14;
      for (let s = 0; s < trailSlices; s++) {
        const u0 = s / trailSlices;
        const u1 = (s + 1) / trailSlices;
        const a0 = sweepAngle - trailArc * (1 - u0);
        const a1 = sweepAngle - trailArc * (1 - u1);
        const alpha = Math.pow(u1, 2.3) * (0.1 + focusMix * 0.22);
        ctx.fillStyle = `rgba(56, 242, 184, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, maxR, a0, a1);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = `rgba(116, 255, 212, ${(0.35 + focusMix * 0.6).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweepAngle) * maxR, cy + Math.sin(sweepAngle) * maxR);
      ctx.stroke();

      for (const target of SONAR_TARGETS) {
        let delta = sweepAngle - target.angle;
        while (delta < 0) delta += Math.PI * 2;
        const persistence = Math.exp(-delta * 1.15);
        if (persistence < 0.04) continue;

        const bx = cx + Math.cos(target.angle) * maxR * target.radiusNorm;
        const by = cy + Math.sin(target.angle) * maxR * target.radiusNorm;
        const intensity = persistence * (0.35 + focusMix * 0.65);

        const isRelic = target.kind === 'relic';
        const col = isRelic ? '245, 166, 35' : '56, 242, 184';

        ctx.strokeStyle = `rgba(${col}, ${(intensity * 0.65).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(bx, by, 4 + (1 - persistence) * 9, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = `rgba(${col}, ${intensity.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx, by, isRelic ? 2.6 : 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      if (r2Pull > 0.04) {
        const pulseR = maxR * (0.2 + r2Pull * 0.85);
        ctx.strokeStyle = `rgba(56, 242, 184, ${(r2Pull * 0.7).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = `rgba(56, 242, 184, ${(0.5 + focusMix * 0.5).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 2.4, 0, Math.PI * 2);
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
