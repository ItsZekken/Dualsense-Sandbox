import type { RefObject } from 'react';
import type { WorldConfig } from '../engine/types';

export interface SensorDomRefs {
  l2Fill: RefObject<HTMLDivElement | null>;
  r2Fill: RefObject<HTMLDivElement | null>;
  l2Val: RefObject<HTMLSpanElement | null>;
  r2Val: RefObject<HTMLSpanElement | null>;
  gyroDot: RefObject<HTMLDivElement | null>;
  touchDot: RefObject<HTMLDivElement | null>;
  hintHarmony: RefObject<HTMLSpanElement | null>;
  hintSpace: RefObject<HTMLSpanElement | null>;
  hintTension: RefObject<HTMLSpanElement | null>;
  hintGravity: RefObject<HTMLSpanElement | null>;
  hintRibbon: RefObject<HTMLSpanElement | null>;
  hintDrone: RefObject<HTMLSpanElement | null>;
  hintBloom: RefObject<HTMLSpanElement | null>;
  hintOctave: RefObject<HTMLSpanElement | null>;
}

interface SensorActivityStripProps {
  visible: boolean;
  world: WorldConfig;
  refs: SensorDomRefs;
}

export function SensorActivityStrip({ visible, world, refs }: SensorActivityStripProps) {
  return (
    <footer
      className={`fixed bottom-0 inset-x-0 z-20 px-5 sm:px-7 pb-5 pointer-events-none transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      aria-hidden={!visible}
      data-testid="sensor-activity-strip"
    >
      <div className="border-t border-white/10 pt-3 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        {/* Hairline Physical Sensor Gauges */}
        <div className="flex items-center gap-6 flex-wrap font-mono text-[10px] tracking-[0.14em] text-white/45">
          {/* L2 Gravity Analog Travel */}
          <div className="flex items-center gap-2.5">
            <span className="text-white/50">L2</span>
            <div className="relative w-20 sm:w-24 h-[5px] bg-white/10 overflow-hidden">
              <div
                ref={refs.l2Fill}
                className="h-full origin-left"
                style={{
                  width: '100%',
                  transform: 'scaleX(0)',
                  backgroundColor: world.secondaryHex,
                }}
              />
            </div>
            <span ref={refs.l2Val} className="tabular-nums w-7 text-right text-white/55">
              00
            </span>
          </div>

          {/* R2 Tension Analog Travel + 68% Physical Resistance Wall Marker */}
          <div className="flex items-center gap-2.5">
            <span className="text-white/50">R2</span>
            <div className="relative w-24 sm:w-28 h-[5px] bg-white/10">
              <div
                ref={refs.r2Fill}
                className="h-full origin-left"
                style={{
                  width: '100%',
                  transform: 'scaleX(0)',
                  backgroundColor: world.primaryHex,
                }}
              />
              {/* 68% Resistance Wall Detent Tick */}
              <div
                className="absolute top-[-3px] bottom-[-3px] w-[1px] bg-white/75"
                style={{ left: '68%' }}
                title="R2 Resistance Wall (68%)"
              />
            </div>
            <span ref={refs.r2Val} className="tabular-nums w-7 text-right text-white/55">
              00
            </span>
          </div>

          {/* Gyro Tilt Reticle */}
          <div className="flex items-center gap-2" title="Gyroscope Gravity Vector">
            <span className="text-white/45">GYRO</span>
            <div className="relative w-6 h-6 border border-white/18">
              <div className="absolute inset-x-0 top-1/2 h-[1px] bg-white/10" />
              <div className="absolute inset-y-0 left-1/2 w-[1px] bg-white/10" />
              <div
                ref={refs.gyroDot}
                className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -ml-[3px] -mt-[3px]"
                style={{ backgroundColor: world.primaryHex }}
              />
            </div>
          </div>

          {/* Touchpad Mini-Rect */}
          <div className="flex items-center gap-2" title="Capacitive Touchpad Ribbon">
            <span className="text-white/45">PAD</span>
            <div className="relative w-11 h-6 border border-white/18 bg-white/[0.02]">
              <div
                ref={refs.touchDot}
                className="absolute left-0 top-0 w-1.5 h-1.5 -ml-[3px] -mt-[3px] opacity-25"
                style={{
                  backgroundColor: '#FFFFFF',
                  transform: 'translate(22px, 12px)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Organic One-Word Control Hints (Softly Illuminate on Interaction) */}
        <div className="flex items-center gap-3.5 flex-wrap font-mono text-[10px] tracking-[0.15em]">
          <span ref={refs.hintHarmony} className="text-white/46" title="Left Stick / WASD">
            HARMONY
          </span>
          <span ref={refs.hintSpace} className="text-white/46" title="Right Stick / Drag">
            SPACE
          </span>
          <span ref={refs.hintTension} className="text-white/46" title="R2 / Spacebar">
            TENSION
          </span>
          <span ref={refs.hintGravity} className="text-white/46" title="L2 / Shift">
            GRAVITY
          </span>
          <span ref={refs.hintRibbon} className="text-white/46" title="Touchpad / Mouse Drag">
            RIBBON
          </span>
          <span ref={refs.hintDrone} className="text-white/46" title="Touchpad Click / T">
            DRONE
          </span>
          <span ref={refs.hintBloom} className="text-white/46" title="Controller Flick / G">
            BLOOM
          </span>
          <span ref={refs.hintOctave} className="text-white/46" title="L1/R1 or [ ]">
            OCTAVE
          </span>
        </div>
      </div>
    </footer>
  );
}
