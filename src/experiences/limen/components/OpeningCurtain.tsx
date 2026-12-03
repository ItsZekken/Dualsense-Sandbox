import { useEffect, useRef } from 'react';

interface OpeningCurtainProps {
  hidConnected: boolean;
  onConnectUsb: () => Promise<void>;
  onEnterWithoutUsb: () => Promise<void>;
  connecting: boolean;
  statusNote: string | null;
}

export function OpeningCurtain({
  hidConnected,
  onConnectUsb,
  onEnterWithoutUsb,
  connecting,
  statusNote,
}: OpeningCurtainProps) {
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const startMs = performance.now();

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(300, Math.floor(rect.width * dpr));
      canvas.height = Math.max(80, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      const t = (now - startMs) / 1000;
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 110;
      const cy = h * 0.5;

      ctx.clearRect(0, 0, w, h);

      // Subtle horizontal zero-crossing calibration axis + center reticle ticks
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      for (let k = 1; k <= 7; k++) {
        const tx = (w / 8) * k;
        ctx.moveTo(tx, cy - 3);
        ctx.lineTo(tx, cy + 3);
      }
      ctx.stroke();

      // Three layered breathing harmonic waveforms
      for (let layer = 0; layer < 3; layer++) {
        const amp = (28 - layer * 6.5) * (0.72 + 0.28 * Math.sin(t * 0.85 + layer * 0.9));
        const freq = 2.5 + layer * 1.5;
        const speed = 0.65 + layer * 0.3;
        ctx.strokeStyle =
          layer === 0
            ? 'rgba(229, 197, 144, 0.86)'
            : layer === 1
              ? 'rgba(255, 255, 255, 0.36)'
              : 'rgba(166, 173, 184, 0.20)';
        ctx.lineWidth = layer === 0 ? 1.35 : 0.8;
        ctx.beginPath();
        const steps = 160;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const env = Math.sin(u * Math.PI);
          const y =
            cy +
            (Math.sin(u * Math.PI * freq + t * speed) * 0.68 +
              Math.sin(u * Math.PI * (freq * 2.2) - t * speed * 1.35) * 0.32) *
              amp *
              env *
              env;
          const x = u * w;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <main
      className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-[#050507] px-6 text-[#E6E6EA]"
      data-testid="opening-curtain"
    >
      {/* Subtle center hairline axis framing */}
      <div className="w-full max-w-2xl flex flex-col items-center">
        <div className="w-full h-[110px] mb-10">
          <canvas
            ref={waveCanvasRef}
            className="w-full h-full block"
            aria-hidden="true"
          />
        </div>

        <h1 className="font-sans font-light text-5xl sm:text-6xl tracking-[0.42em] pl-[0.42em] text-white/95 mb-5">
          LIMEN
        </h1>

        <p className="font-mono text-[11px] sm:text-xs tracking-[0.16em] text-white/55 text-center leading-relaxed max-w-xl mb-11">
          PUT ON HEADPHONES · CONNECT DUALSENSE VIA USB FOR ADAPTIVE TRIGGERS &amp; HAPTICS
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 w-full sm:w-auto">
          {hidConnected ? (
            <button
              type="button"
              onClick={onEnterWithoutUsb}
              className="w-full sm:w-auto px-8 py-3 min-h-[44px] border border-[#E5C590]/80 bg-[#E5C590]/[0.12] text-[#F3DFBA] font-mono text-xs tracking-[0.18em] hover:bg-[#E5C590]/[0.20] hover:border-[#E5C590] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              ENTER WITH DUALSENSE [✕]
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onConnectUsb}
                disabled={connecting}
                className="w-full sm:w-auto px-7 py-3 min-h-[44px] border border-[#E5C590]/65 bg-[#E5C590]/[0.06] text-[#F3DFBA] font-mono text-xs tracking-[0.16em] hover:bg-[#E5C590]/[0.14] hover:border-[#E5C590] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {connecting ? 'REQUESTING DUALSENSE…' : 'CONNECT DUALSENSE (USB)'}
              </button>

              <button
                type="button"
                onClick={onEnterWithoutUsb}
                className="w-full sm:w-auto px-7 py-3 min-h-[44px] border border-white/20 text-white/75 font-mono text-xs tracking-[0.16em] hover:border-white/55 hover:text-white hover:bg-white/[0.04] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                ENTER WITHOUT USB
              </button>
            </>
          )}
        </div>

        <div className="min-h-[28px] mt-6 flex items-center justify-center">
          {statusNote ? (
            <p className="font-mono text-[11px] tracking-[0.08em] text-[#E5C590]/85 text-center">
              {statusNote}
            </p>
          ) : (
            <p className="font-mono text-[10px] tracking-[0.14em] text-white/32 text-center">
              USB HID · BLUETOOTH GAMEPAD · KEYBOARD &amp; MOUSE
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
