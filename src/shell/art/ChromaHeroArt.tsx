import { useEffect, useRef } from 'react';
import type { HeroArtProps } from '@shared/experiences';

interface HeroDrip {
  xNorm: number;
  yStart: number;
  length: number;
  speed: number;
  width: number;
  phase: number;
}

const HERO_DRIPS: readonly HeroDrip[] = [
  { xNorm: 0.37, yStart: 0.44, length: 0.25, speed: 0.075, width: 2.6, phase: 0.2 },
  { xNorm: 0.49, yStart: 0.51, length: 0.33, speed: 0.06, width: 3.4, phase: 1.9 },
  { xNorm: 0.61, yStart: 0.45, length: 0.22, speed: 0.088, width: 2.2, phase: 3.4 },
];

/**
 * 04 // CHROMA // 94 — 3D-lit architectural gallery alcove with overhead volumetric spotlight,
 * velvety airbrush chrome-orange/cyan gradient washes, glossy wet drips, and layered 3D parallax stencil.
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

      // Deep 3D-shaded architectural concrete bay
      ctx.fillStyle = surfaceHex;
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5 + smoothTiltX * width * 0.08;
      const cy = height * 0.45 + smoothTiltY * height * 0.06;
      const unit = Math.min(width * 0.36, height * 0.25) * (0.94 + focusMix * 0.08 + r2Pull * 0.05);

      // Overhead 3D Gallery Track Spotlight Cone
      const spotGrad = ctx.createRadialGradient(
        width * 0.5 - smoothTiltX * 26,
        height * 0.06,
        8,
        width * 0.5,
        height * 0.46,
        Math.max(width, height) * 0.72
      );
      spotGrad.addColorStop(0, `rgba(255, 240, 220, ${(0.08 + focusMix * 0.09).toFixed(3)})`);
      spotGrad.addColorStop(0.55, `rgba(38, 44, 54, ${(0.08 + focusMix * 0.06).toFixed(3)})`);
      spotGrad.addColorStop(1, 'rgba(5, 6, 8, 0.85)');
      ctx.fillStyle = spotGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle 3D perspective architectural floor & wall joint lines
      const horizonY = height * 0.84;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.04 + focusMix * 0.04).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(width, horizonY);
      // Perspective formwork ribs
      for (let i = -2; i <= 2; i++) {
        const xTop = width * 0.5 + i * (width * 0.28) - smoothTiltX * 12;
        ctx.moveTo(xTop, 0);
        ctx.lineTo(xTop, horizonY);
      }
      ctx.stroke();

      // Velvety Layered Airbrush Washes (soft Gaussian gradients — zero coarse dots!)
      const wash1X = cx - unit * 0.22 + Math.cos(animTime * 0.45) * 14;
      const wash1Y = cy - unit * 0.12 + Math.sin(animTime * 0.4) * 10;
      const g1 = ctx.createRadialGradient(wash1X, wash1Y, 2, wash1X, wash1Y, unit * 1.45);
      g1.addColorStop(0, `rgba(255, 90, 31, ${(0.42 + focusMix * 0.34 + r2Pull * 0.14).toFixed(3)})`);
      g1.addColorStop(0.38, `rgba(232, 58, 24, ${(0.18 + focusMix * 0.22).toFixed(3)})`);
      g1.addColorStop(1, 'rgba(255, 90, 31, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const wash2X = cx + unit * 0.35 + Math.sin(animTime * 0.35) * 12;
      const wash2Y = cy + unit * 0.22 + Math.cos(animTime * 0.38) * 10;
      const g2 = ctx.createRadialGradient(wash2X, wash2Y, 2, wash2X, wash2Y, unit * 1.25);
      g2.addColorStop(0, `rgba(34, 211, 238, ${(0.22 + focusMix * 0.26).toFixed(3)})`);
      g2.addColorStop(0.45, `rgba(14, 140, 178, ${(0.09 + focusMix * 0.12).toFixed(3)})`);
      g2.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);

      // Glossy 3D Wet Gravity Drips with cast edge shadow + specular highlight
      for (const drip of HERO_DRIPS) {
        const cycle = (animTime * drip.speed + drip.phase) % 1;
        const grow = Math.min(1, cycle * 1.45);
        const fade = cycle > 0.78 ? 1 - (cycle - 0.78) / 0.22 : 1;
        const startX = width * drip.xNorm + smoothTiltX * 16;
        const startY = height * drip.yStart + smoothTiltY * 10;
        const curLen = height * drip.length * grow;
        const endX = startX + smoothTiltX * curLen * 0.12;
        const endY = startY + curLen;

        // Soft cast shadow
        ctx.strokeStyle = `rgba(0, 0, 0, ${(fade * 0.45).toFixed(3)})`;
        ctx.lineWidth = drip.width + 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(startX + 1.5, startY + 2);
        ctx.lineTo(endX + 1.5, endY + 2);
        ctx.stroke();

        // Rich acrylic body
        ctx.strokeStyle = `rgba(255, 90, 31, ${(fade * (0.35 + focusMix * 0.6)).toFixed(3)})`;
        ctx.lineWidth = drip.width;
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Specular wet gloss bead at tip
        ctx.fillStyle = `rgba(255, 224, 200, ${(fade * (0.45 + focusMix * 0.5)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(endX - drip.width * 0.22, endY - drip.width * 0.22, drip.width * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3D Floating Parallax Acetate Stencil Plane (shadow layer + lifted frosted film)
      const shiftX = smoothTiltX * 16;
      const shiftY = smoothTiltY * 12;

      // Cast drop shadow on concrete wall behind lifted stencil
      ctx.save();
      ctx.translate(cx - shiftX * 0.4 + 8, cy - shiftY * 0.4 + 12);
      ctx.strokeStyle = `rgba(0, 0, 0, ${(0.35 + focusMix * 0.3).toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -unit * 0.68);
      ctx.lineTo(unit * 0.62, 0);
      ctx.lineTo(0, unit * 0.68);
      ctx.lineTo(-unit * 0.62, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // Lifted 3D stencil plane with specular acetate sheen
      ctx.save();
      ctx.translate(cx + shiftX * 0.5, cy + shiftY * 0.5);
      ctx.rotate(smoothTiltX * 0.07);

      const hw = unit * 0.92;
      const hh = unit * 0.78;
      const sheen = ctx.createLinearGradient(-hw, -hh, hw, hh);
      sheen.addColorStop(0, `rgba(255, 255, 255, ${(0.05 + focusMix * 0.08).toFixed(3)})`);
      sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.01)');
      sheen.addColorStop(1, `rgba(34, 211, 238, ${(0.04 + focusMix * 0.07).toFixed(3)})`);
      ctx.fillStyle = sheen;
      ctx.fillRect(-hw, -hh, hw * 2, hh * 2);

      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.18 + focusMix * 0.35).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);

      // Razor-sharp origami prism cutout + cyan horizon laser
      ctx.strokeStyle = `rgba(255, 90, 31, ${(0.5 + focusMix * 0.5).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -unit * 0.68);
      ctx.lineTo(unit * 0.62, 0);
      ctx.lineTo(0, unit * 0.68);
      ctx.lineTo(-unit * 0.62, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.strokeStyle = `rgba(34, 211, 238, ${(0.35 + focusMix * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.85, unit * 0.24);
      ctx.lineTo(hw * 0.85, -unit * 0.24);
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
