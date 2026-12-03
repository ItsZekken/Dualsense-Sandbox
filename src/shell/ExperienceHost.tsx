import { Suspense, useEffect, useRef, useState } from 'react';
import { dualsenseService, triggerOff } from '@shared/dualsense';
import type { ExperienceMetadata } from '@shared/experiences';

interface ExperienceHostProps {
  experience: ExperienceMetadata;
  autoStart?: boolean;
  onExit: () => void;
}

const EXIT_HOLD_MS = 800;
const RING_RADIUS = 13;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Mounts an active lazy-loaded experience with:
 * - Smooth ~280ms dark architectural entry dissolve (zero white flash)
 * - Accidental-free hold-to-exit (`PS` / `Create+Options` / `Shift+Esc` for 0.8s)
 *   with a live radial progress ring (`HOLD · HUB`) and haptic crescendo
 * - Discreet mouse-only corner HUB button that fades out during controller play
 */
export function ExperienceHost({ experience, autoStart = false, onExit }: ExperienceHostProps) {
  const Component = experience.component;
  const [entryVeilVisible, setEntryVeilVisible] = useState(true);
  const [mouseHudVisible, setMouseHudVisible] = useState(false);

  const holdOverlayRef = useRef<HTMLDivElement | null>(null);
  const holdArcRef = useRef<SVGCircleElement | null>(null);

  // Smooth entry dissolve once mounted
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setEntryVeilVisible(false);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Mouse-only discreet HUB exit button (auto-hides after 2.2s of stillness)
  useEffect(() => {
    let hideTimer: number | null = null;
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      setMouseHudVisible(true);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setMouseHudVisible(false), 2200);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
    };
  }, []);

  // Accidental-free 0.8s hold chord (PS / Create+Options / Shift+Esc) with radial ring & haptic crescendo
  useEffect(() => {
    let shiftEscHeld = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && e.shiftKey) {
        e.preventDefault();
        shiftEscHeld = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        shiftEscHeld = false;
      }
    };
    const onBlur = () => {
      shiftEscHeld = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let holdMs = 0;
    let lastTime = performance.now();
    let rafId = 0;
    let exited = false;

    const watchHomeChord = (now: number) => {
      if (exited) return;
      rafId = requestAnimationFrame(watchHomeChord);

      const dt = Math.min(50, Math.max(1, now - lastTime));
      lastTime = now;

      const hid = dualsenseService.getHidInput();
      const gp = !hid ? dualsenseService.getGamepadInput() : null;
      const homePressed =
        shiftEscHeld ||
        Boolean(
          hid?.ps ||
            (hid?.create && hid?.options) ||
            gp?.ps ||
            (gp?.create && gp?.options)
        );

      if (homePressed) {
        holdMs = Math.min(EXIT_HOLD_MS, holdMs + dt);
        const progress = holdMs / EXIT_HOLD_MS;

        if (holdOverlayRef.current) {
          holdOverlayRef.current.style.opacity = '1';
        }
        if (holdArcRef.current) {
          holdArcRef.current.style.strokeDashoffset = (
            RING_CIRCUMFERENCE *
            (1 - progress)
          ).toFixed(2);
        }

        // Subtle haptic crescendo while holding toward exit
        dualsenseService.sendOutput(
          {
            rumbleLeftLow: Math.round(30 + progress * 145),
            rumbleRightHigh: Math.round(45 + progress * 165),
            r2: triggerOff(),
            l2: triggerOff(),
            playerLedMask: 0x1f,
            lightbar: experience.lightbarRgb,
          },
          { allowGamepadRumble: true }
        );

        if (holdMs >= EXIT_HOLD_MS) {
          exited = true;
          dualsenseService.resetToIdle(experience.lightbarRgb);
          onExit();
        }
      } else if (holdMs > 0) {
        holdMs = Math.max(0, holdMs - dt * 2.5);
        const progress = holdMs / EXIT_HOLD_MS;
        if (holdOverlayRef.current) {
          holdOverlayRef.current.style.opacity = progress > 0.02 ? '1' : '0';
        }
        if (holdArcRef.current) {
          holdArcRef.current.style.strokeDashoffset = (
            RING_CIRCUMFERENCE *
            (1 - progress)
          ).toFixed(2);
        }
      }
    };

    rafId = requestAnimationFrame(watchHomeChord);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      dualsenseService.resetToIdle();
    };
  }, [experience.lightbarRgb, onExit]);

  return (
    <div className="relative w-screen h-[100dvh] overflow-hidden bg-[#06070a]">
      <Suspense
        fallback={
          <div className="w-screen h-[100dvh] bg-[#06070a] flex flex-col items-center justify-center gap-3 font-mono text-[10px] tracking-[0.28em] text-white/55 uppercase">
            <span
              className="w-2 h-2 rounded-full animate-pulse"
              style={{
                backgroundColor: experience.accentHex,
                boxShadow: `0 0 12px ${experience.accentHex}`,
              }}
            />
            <span>{experience.code}</span>
          </div>
        }
      >
        <Component onExitToHub={onExit} autoStart={autoStart} />
      </Suspense>

      {/* Radial Hold-to-Exit Indicator (visible only while holding PS / Create+Options / Shift+Esc) */}
      <div
        ref={holdOverlayRef}
        aria-live="polite"
        style={{ opacity: 0 }}
        className="fixed top-4 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex items-center gap-2.5 px-3.5 py-2 rounded-full border border-white/15 bg-[#06070a]/80 backdrop-blur-md transition-opacity duration-150"
      >
        <svg viewBox="0 0 32 32" className="w-6 h-6 -rotate-90" aria-hidden="true">
          <circle
            cx="16"
            cy="16"
            r={RING_RADIUS}
            fill="none"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="2"
          />
          <circle
            ref={holdArcRef}
            cx="16"
            cy="16"
            r={RING_RADIUS}
            fill="none"
            stroke={experience.accentHex}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE}
          />
        </svg>
        <span className="font-mono text-[10px] tracking-[0.22em] text-white/90 uppercase pr-1">
          HOLD · HUB
        </span>
      </div>

      {/* Discreet Mouse-Only HUB Exit Pill (invisible during controller play) */}
      <button
        type="button"
        onClick={onExit}
        aria-label="Return to DualSense Hub"
        title="Return to Hub (Hold PS / Create+Options / Shift+Esc)"
        className={`fixed top-3.5 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-[#06070a]/65 backdrop-blur-md border border-white/15 font-mono text-[9px] tracking-[0.24em] text-white/60 hover:text-white hover:border-white/40 uppercase transition-opacity duration-300 ${
          mouseHudVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        ← HUB
      </button>

      {/* Smooth ~280ms Dark Architectural Entry Dissolve */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-50 bg-[#06070a] pointer-events-none transition-opacity duration-300"
        style={{ opacity: entryVeilVisible ? 1 : 0 }}
      />
    </div>
  );
}
