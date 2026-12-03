import { useEffect, useRef } from 'react';
import type { HeroArtProps } from '@shared/experiences';

interface MistParticle {
  x: number;
  y: number;
  r: number;
  alpha: number;
  isAccent: boolean;
  phase: number;
}

interface HeroDrip {
  xNorm: number;
  yStart: number;
  length: number;
  speed: number;
  width: number;
  phase: number;
}

const HERO_MIST: readonly MistParticle[] = Array.from({ length: 54 }, (_, i) => {
  const angle = (i * 2.39996) % (Math.PI * 2);
  const rad = Math.sqrt((i + 1) / 54);
  return {
    x: Math.cos(angle) * rad,
    y: Math.sin(angle) * rad,
    r: 1.0 + ((i * 17) % 10) * 0.28,
    alpha: 0.14 + (1 - rad) * 0.55,
    isAccent: i % 5 !== 0,
    phase: i * 0.43,
  };
});

const HERO_DRIPS: readonly HeroDrip[] = [
  { xNorm: 0.36, yStart: 0.42, length: 0.24, speed: 0.08, width: 2.2, phase: 0.1 },
  { xNorm: 0.48, yStart: 0.49, length: 0.31, speed: 0.065, width: 2.8, phase: 1.7 },
  { xNorm: 0.58, yStart: 0.44, length: 0.19, speed: 0.095, width: 1.8, phase: 3.1 },
  { xNorm: 0.65, yStart: 0.39, length: 0.26, speed: 0.072, width: 2.0, phase: 4.5 },
];

/**
 * 04 // CHROMA // 94 — High-contrast architectural stencil geometry on dark raw concrete
 * grid with reactive atomized chrome-orange aerosol mist and gravity drips driven by gyro tilt.
 */
export function ChromaHeroArt({ active, surfaceHex, telemetryRef }: HeroArtProps) {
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
    let animTime = 0;
    let focusMix = activeRef.current ? 1 : 0;
    let smoothTiltX = 0;
    let smoothTiltY = 0;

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
      animTime += dt * (0.45 + focusMix * 0.55);

      const tele = telemetryRef.current;
      const targetTx = isFocused ? tele.tiltX : 0;
      const targetTy = isFocused ? tele.tiltY : 0;
      smoothTiltX += (targetTx - smoothTiltX) * Math.min(1, dt * 8.5);
      smoothTiltY += (targetTy - smoothTiltY) * Math.min(1, dt * 8.5);
      const r2Pull = isFocused ? tele.r2Tension : 0;

      // Dark raw concrete backdrop
      ctx.fillStyle = surfaceHex;
      ctx.fillRect(0, 0, width, height);

      // Architectural concrete formwork grid + registration tie-holes
      const cell = 48;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.028 + focusMix * 0.025).toFixed(3)})`;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let x = cell; x < width; x += cell) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = cell; y < height; y += cell) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      const cx = width * 0.5 + smoothTiltX * width * 0.09;
      const cy = height * 0.44 + smoothTiltY * height * 0.07;
      const unit = Math.min(width * 0.34, height * 0.24) * (0.94 + focusMix * 0.08 + r2Pull * 0.05);

      // Warm chrome-orange + editorial cyan overspray radial mist
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, unit * 1.8);
      glow.addColorStop(0, `rgba(255, 90, 31, ${(0.14 + focusMix * 0.16 + r2Pull * 0.1).toFixed(3)})`);
      glow.addColorStop(0.55, `rgba(34, 211, 238, ${(0.04 + focusMix * 0.06).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(11, 12, 14, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Gravity drips descending from the sprayed stencil zone (deflected subtly by gyro X)
      for (const drip of HERO_DRIPS) {
        const cycle = (animTime * drip.speed + drip.phase) % 1;
        const grow = Math.min(1, cycle * 1.45);
        const fade = cycle > 0.78 ? 1 - (cycle - 0.78) / 0.22 : 1;
        const startX = width * drip.xNorm + smoothTiltX * 14;
        const startY = height * drip.yStart + smoothTiltY * 10;
        const curLen = height * drip.length * grow;
        const endX = startX + smoothTiltX * curLen * 0.14;
        const endY = startY + curLen;

        ctx.strokeStyle = `rgba(255, 90, 31, ${(fade * (0.28 + focusMix * 0.56)).toFixed(3)})`;
        ctx.lineWidth = drip.width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.quadraticCurveTo(
          (startX + endX) * 0.5 + Math.sin(drip.phase) * 2.5,
          (startY + endY) * 0.5,
          endX,
          endY
        );
        ctx.stroke();

        // Wet gloss droplet tip
        ctx.fillStyle = `rgba(255, 196, 158, ${(fade * (0.35 + focusMix * 0.55)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(endX, endY, drip.width * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }

      // Atomized Gaussian spray particle cloud
      const spread = unit * (1.15 + r2Pull * 0.2);
      for (const p of HERO_MIST) {
        const driftX = Math.cos(animTime * 0.6 + p.phase) * 3.5;
        const driftY = Math.sin(animTime * 0.55 + p.phase) * 3.5;
        const px = cx + p.x * spread + driftX;
        const py = cy + p.y * spread * 0.92 + driftY;
        const alpha = p.alpha * (0.32 + focusMix * 0.68);
        ctx.fillStyle = p.isAccent
          ? `rgba(255, 90, 31, ${alpha.toFixed(3)})`
          : `rgba(34, 211, 238, ${(alpha * 0.85).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Geometric brutalist stencil mask lines ("94" angular registration frame + diagonal slashes)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(smoothTiltX * 0.08);

      // Stencil outer acetate registration brackets
      const halfW = unit * 0.96;
      const halfH = unit * 0.78;
      const corner = 16;
      ctx.strokeStyle = `rgba(244, 246, 250, ${(0.18 + focusMix * 0.42).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(-halfW, -halfH + corner);
      ctx.lineTo(-halfW, -halfH);
      ctx.lineTo(-halfW + corner, -halfH);
      // Top-right
      ctx.moveTo(halfW - corner, -halfH);
      ctx.lineTo(halfW, -halfH);
      ctx.lineTo(halfW, -halfH + corner);
      // Bottom-left
      ctx.moveTo(-halfW, halfH - corner);
      ctx.lineTo(-halfW, halfH);
      ctx.lineTo(-halfW + corner, halfH);
      // Bottom-right
      ctx.moveTo(halfW - corner, halfH);
      ctx.lineTo(halfW, halfH);
      ctx.lineTo(halfW, halfH - corner);
      ctx.stroke();

      // Inner geometric diamond / origami stencil cutout
      ctx.strokeStyle = `rgba(255, 90, 31, ${(0.4 + focusMix * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -unit * 0.62);
      ctx.lineTo(unit * 0.58, 0);
      ctx.lineTo(0, unit * 0.62);
      ctx.lineTo(-unit * 0.58, 0);
      ctx.closePath();
      ctx.stroke();

      // Editorial cyan architectural cross-cut registration line
      ctx.strokeStyle = `rgba(34, 211, 238, ${(0.28 + focusMix * 0.52).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.78, unit * 0.24);
      ctx.lineTo(unit * 0.78, -unit * 0.24);
      ctx.stroke();

      // Center nozzle reticle ring
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.3 + focusMix * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, 12 + r2Pull * 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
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
