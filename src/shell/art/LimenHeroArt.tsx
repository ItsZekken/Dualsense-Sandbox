import { useEffect, useRef } from 'react';
import type { HeroArtProps } from '@shared/experiences';

/**
 * 01 // LIMEN — Procedural vertical acoustic filaments & breathing Lissajous/cymatic
 * standing-wave constellation. Runs at smooth 60fps with flicker-free inline canvas resizing.
 */
export function LimenHeroArt({ active, surfaceHex, telemetryRef }: HeroArtProps) {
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

    // Only record dimensions in ResizeObserver; never clear canvas mid-transition
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        targetW = Math.max(1, Math.round(entry.contentRect.width));
        targetH = Math.max(1, Math.round(entry.contentRect.height));
      }
    });
    ro.observe(canvas);

    let rafId = 0;
    let lastNow = performance.now();
    let phaseTime = 0;
    let smoothTiltX = 0;
    let smoothTiltY = 0;
    let focusMix = activeRef.current ? 1 : 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      // Resize synchronously right before painting so browser never composites a blank frame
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
      // Calmer motion when unfocused, still full smooth 60fps
      phaseTime += dt * (0.48 + focusMix * 0.52);

      const tele = telemetryRef.current;
      const targetTx = isFocused ? tele.tiltX : 0;
      const targetTy = isFocused ? tele.tiltY : 0;
      smoothTiltX += (targetTx - smoothTiltX) * Math.min(1, dt * 8);
      smoothTiltY += (targetTy - smoothTiltY) * Math.min(1, dt * 8);
      const r2Pull = isFocused ? tele.r2Tension : 0;

      ctx.fillStyle = surfaceHex;
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5 + smoothTiltX * width * 0.08;
      const cy = height * 0.46 + smoothTiltY * height * 0.06;

      const rad = Math.min(width, height) * (0.44 + focusMix * 0.08 + r2Pull * 0.04);
      const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad * 1.35);
      bgGrad.addColorStop(0, `rgba(230, 195, 135, ${(0.07 + focusMix * 0.09).toFixed(3)})`);
      bgGrad.addColorStop(0.48, `rgba(155, 136, 238, ${(0.03 + focusMix * 0.05).toFixed(3)})`);
      bgGrad.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.03 + focusMix * 0.035).toFixed(3)})`;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(cx, height * 0.1);
      ctx.lineTo(cx, height * 0.88);
      ctx.moveTo(width * 0.14, cy);
      ctx.lineTo(width * 0.86, cy);
      ctx.stroke();

      const filamentCount = 9;
      for (let f = 0; f < filamentCount; f++) {
        const u = (f / (filamentCount - 1)) * 2 - 1;
        const baseX = cx + u * Math.min(width * 0.34, 155);
        const phase = phaseTime * (0.55 + Math.abs(u) * 0.25) + f * 0.72 + smoothTiltX * 2.2;
        const amp = (10 + (1 - Math.abs(u)) * 18) * (0.55 + focusMix * 0.55 + r2Pull * 0.25);

        const isCenter = Math.abs(u) < 0.28;
        ctx.strokeStyle = isCenter
          ? `rgba(230, 195, 135, ${(0.18 + focusMix * 0.36).toFixed(3)})`
          : `rgba(167, 150, 255, ${(0.08 + focusMix * 0.18).toFixed(3)})`;
        ctx.lineWidth = isCenter ? 1.15 : 0.75;

        ctx.beginPath();
        const segs = 44;
        for (let i = 0; i <= segs; i++) {
          const v = i / segs;
          const y = height * 0.1 + v * height * 0.78;
          const env = Math.sin(v * Math.PI);
          const harmonic =
            Math.sin(v * Math.PI * (3 + (f % 3)) + phase) * 0.65 +
            Math.sin(v * Math.PI * 6 - phase * 1.4 + smoothTiltY * 2.4) * 0.35;
          const x = baseX + harmonic * amp * env * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      const lissajousRx = Math.min(width * 0.31, 148) * (0.9 + focusMix * 0.14 + r2Pull * 0.08);
      const lissajousRy = Math.min(height * 0.24, 156) * (0.9 + focusMix * 0.12 + r2Pull * 0.06);

      for (let ring = 0; ring < 2; ring++) {
        const freqA = ring === 0 ? 3 : 2;
        const freqB = ring === 0 ? 4 : 3;
        const delta = phaseTime * (0.36 + ring * 0.18) + smoothTiltX * 1.35 + ring * 0.9;
        const twist = smoothTiltY * 0.65;

        ctx.strokeStyle =
          ring === 0
            ? `rgba(238, 206, 150, ${(0.28 + focusMix * 0.56).toFixed(3)})`
            : `rgba(176, 162, 255, ${(0.14 + focusMix * 0.32).toFixed(3)})`;
        ctx.lineWidth = ring === 0 ? 1.3 : 0.85;

        ctx.beginPath();
        const pts = 128;
        for (let i = 0; i <= pts; i++) {
          const a = (i / pts) * Math.PI * 2;
          const breathe = 1 + 0.04 * Math.sin(phaseTime * 1.2 + a * 2);
          const px = cx + Math.sin(freqA * a + delta) * lissajousRx * breathe;
          const py = cy + Math.sin(freqB * a + twist) * lissajousRy * breathe;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }

      const nodeCount = 8;
      for (let i = 0; i < nodeCount; i++) {
        const ang = (i / nodeCount) * Math.PI * 2 + phaseTime * 0.18 + smoothTiltX * 0.5;
        const orbit = Math.min(width * 0.29, 132) * (0.72 + 0.28 * Math.sin(phaseTime * 0.7 + i));
        const nx = cx + Math.cos(ang) * orbit;
        const ny = cy + Math.sin(ang) * orbit * 0.86;
        const r = i % 2 === 0 ? 2.1 : 1.4;
        ctx.fillStyle =
          i % 2 === 0
            ? `rgba(243, 223, 186, ${(0.35 + focusMix * 0.55).toFixed(3)})`
            : `rgba(182, 170, 255, ${(0.25 + focusMix * 0.45).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(nx, ny, r, 0, Math.PI * 2);
        ctx.fill();
      }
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
