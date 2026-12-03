import type { RefObject } from 'react';
import { SENSOR_LAB_PROFILES } from '../hubNavigation';
import {
  BumperPill,
  CircleGlyph,
  CrossGlyph,
  DpadHorizGlyph,
} from './PlayStationGlyphs';

export interface SensorLabLiveRefs {
  leftStickDot: RefObject<SVGCircleElement | null>;
  rightStickDot: RefObject<SVGCircleElement | null>;
  l2Bar: RefObject<HTMLDivElement | null>;
  r2Bar: RefObject<HTMLDivElement | null>;
  l2Val: RefObject<HTMLSpanElement | null>;
  r2Val: RefObject<HTMLSpanElement | null>;
  gyroDot: RefObject<SVGCircleElement | null>;
  gyroHorizon: RefObject<SVGLineElement | null>;
  touchDot: RefObject<HTMLDivElement | null>;
  touchCoords: RefObject<HTMLSpanElement | null>;
}

interface SensorLabModalProps {
  open: boolean;
  hidConnected: boolean;
  profileIndex: number;
  refs: SensorLabLiveRefs;
  onSelectProfile: (index: number) => void;
  onTriggerBurst: () => void;
  onConnect: () => void;
  onClose: () => void;
}

export function SensorLabModal({
  open,
  hidConnected,
  profileIndex,
  refs,
  onSelectProfile,
  onTriggerBurst,
  onConnect,
  onClose,
}: SensorLabModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="DualSense Sensor Lab"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#06070a]/72 backdrop-blur-md p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl border border-white/15 bg-[#090b10]/92 backdrop-blur-xl text-[#e6e8ef] shadow-2xl">
        {/* Top Hairline Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor: hidConnected ? '#38f2b8' : '#f5a623',
                boxShadow: hidConnected ? '0 0 8px #38f2b8' : '0 0 8px #f5a623',
              }}
            />
            <span className="font-mono text-[11px] tracking-[0.26em] uppercase text-white/90">
              SENSOR LAB
            </span>
          </div>

          <div className="flex items-center gap-3">
            {!hidConnected && (
              <button
                type="button"
                onClick={onConnect}
                className="px-2.5 py-1 border border-white/20 hover:border-white/50 font-mono text-[9px] tracking-[0.2em] uppercase text-white/75 hover:text-white transition-colors"
              >
                PAIR HID
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Sensor Lab"
              className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.2em] uppercase text-white/55 hover:text-white transition-colors"
            >
              <CircleGlyph className="w-4 h-4" />
              <span>CLOSE</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry Grid (zero per-frame React re-renders) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-white/[0.08]">
          {/* L-STICK */}
          <div className="p-5 border-r border-b sm:border-b-0 border-white/[0.08] flex flex-col items-center justify-between gap-3">
            <span className="font-mono text-[9px] tracking-[0.22em] text-white/45 uppercase self-start">
              L-STICK
            </span>
            <svg viewBox="0 0 84 84" className="w-20 h-20">
              <circle cx="42" cy="42" r="36" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
              <line x1="6" y1="42" x2="78" y2="42" stroke="rgba(255,255,255,0.08)" strokeWidth="0.75" />
              <line x1="42" y1="6" x2="42" y2="78" stroke="rgba(255,255,255,0.08)" strokeWidth="0.75" />
              <circle ref={refs.leftStickDot} cx="42" cy="42" r="4.5" fill="#9bd4ff" />
            </svg>
          </div>

          {/* R-STICK */}
          <div className="p-5 sm:border-r border-b sm:border-b-0 border-white/[0.08] flex flex-col items-center justify-between gap-3">
            <span className="font-mono text-[9px] tracking-[0.22em] text-white/45 uppercase self-start">
              R-STICK
            </span>
            <svg viewBox="0 0 84 84" className="w-20 h-20">
              <circle cx="42" cy="42" r="36" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
              <line x1="6" y1="42" x2="78" y2="42" stroke="rgba(255,255,255,0.08)" strokeWidth="0.75" />
              <line x1="42" y1="6" x2="42" y2="78" stroke="rgba(255,255,255,0.08)" strokeWidth="0.75" />
              <circle ref={refs.rightStickDot} cx="42" cy="42" r="4.5" fill="#9bd4ff" />
            </svg>
          </div>

          {/* GYRO HORIZON */}
          <div className="p-5 border-r border-white/[0.08] flex flex-col items-center justify-between gap-3">
            <span className="font-mono text-[9px] tracking-[0.22em] text-white/45 uppercase self-start">
              GYRO
            </span>
            <svg viewBox="0 0 84 84" className="w-20 h-20">
              <circle cx="42" cy="42" r="36" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
              <circle cx="42" cy="42" r="18" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.75" />
              <line
                ref={refs.gyroHorizon}
                x1="14"
                y1="42"
                x2="70"
                y2="42"
                stroke="#38f2b8"
                strokeOpacity="0.65"
                strokeWidth="1.2"
              />
              <circle ref={refs.gyroDot} cx="42" cy="42" r="3.8" fill="#38f2b8" />
            </svg>
          </div>

          {/* TOUCHPAD + TRIGGERS */}
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9px] tracking-[0.22em] text-white/45 uppercase">
                TOUCHPAD
              </span>
              <span
                ref={refs.touchCoords}
                className="font-mono text-[9px] tabular-nums text-white/35"
              >
                —
              </span>
            </div>
            <div className="relative w-full h-[54px] border border-white/15 bg-white/[0.02] overflow-hidden">
              <div className="absolute inset-y-0 left-1/2 w-[1px] bg-white/[0.06]" />
              <div className="absolute inset-x-0 top-1/2 h-[1px] bg-white/[0.06]" />
              <div
                ref={refs.touchDot}
                className="absolute top-0 left-0 w-2.5 h-2.5 -ml-1.25 -mt-1.25 rounded-full bg-white shadow-[0_0_8px_#fff] opacity-20 will-change-transform"
                style={{ transform: 'translate(50px, 27px)' }}
              />
            </div>
          </div>
        </div>

        {/* Analog L2 / R2 Trigger Bars */}
        <div className="grid grid-cols-2 border-b border-white/[0.08]">
          <div className="px-6 py-4 border-r border-white/[0.08]">
            <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.18em] mb-2">
              <span className="text-white/55">L2 ANALOG</span>
              <span ref={refs.l2Val} className="tabular-nums text-white/85">
                00
              </span>
            </div>
            <div className="h-1.5 w-full bg-white/[0.08] overflow-hidden">
              <div
                ref={refs.l2Bar}
                className="h-full w-full origin-left bg-[#9bd4ff] will-change-transform"
                style={{ transform: 'scaleX(0)' }}
              />
            </div>
          </div>

          <div className="px-6 py-4">
            <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.18em] mb-2">
              <span className="text-white/55">R2 ANALOG</span>
              <span ref={refs.r2Val} className="tabular-nums text-white/85">
                00
              </span>
            </div>
            <div className="h-1.5 w-full bg-white/[0.08] overflow-hidden">
              <div
                ref={refs.r2Bar}
                className="h-full w-full origin-left bg-[#e6c387] will-change-transform"
                style={{ transform: 'scaleX(0)' }}
              />
            </div>
          </div>
        </div>

        {/* Interactive Adaptive Trigger Profile Selector + Haptic Burst */}
        <div className="p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-[9px] tracking-[0.22em] text-white/45 uppercase">
              <span>ADAPTIVE TRIGGERS</span>
              <DpadHorizGlyph className="w-4 h-3 text-white/40" />
              <BumperPill label="L1" />
              <BumperPill label="R1" />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {SENSOR_LAB_PROFILES.map((profile, idx) => {
                const selected = idx === profileIndex;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => onSelectProfile(idx)}
                    className={`px-3 py-2 border font-mono text-[10px] tracking-[0.18em] uppercase transition-all ${
                      selected
                        ? 'border-[#9bd4ff] bg-[#9bd4ff]/15 text-white'
                        : 'border-white/12 bg-white/[0.02] text-white/50 hover:text-white/80 hover:border-white/30'
                    }`}
                  >
                    {profile.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={onTriggerBurst}
            className="px-5 py-3 border border-[#38f2b8]/55 bg-[#38f2b8]/10 hover:bg-[#38f2b8]/20 text-[#d6f7ec] font-mono text-[10px] tracking-[0.2em] uppercase flex items-center justify-center gap-2 transition-colors shrink-0"
          >
            <CrossGlyph className="w-4 h-4 text-[#38f2b8]" />
            <span>HAPTIC PULSE</span>
          </button>
        </div>
      </div>
    </div>
  );
}
