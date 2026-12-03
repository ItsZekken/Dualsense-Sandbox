import React from 'react';
import type {
  AssistMode,
  ChassisSpec,
  StageDefinition,
  SteeringMode,
  TransmissionMode,
} from '../types/motorsport';

export interface HudLiveRefs {
  lapTimeEl: HTMLSpanElement | null;
  deltaEl: HTMLSpanElement | null;
  gearEl: HTMLSpanElement | null;
  speedEl: HTMLSpanElement | null;
  rpmFillEl: HTMLDivElement | null;
  rpmTextEl: HTMLSpanElement | null;
  gDotEl: HTMLDivElement | null;
  gReadoutEl: HTMLSpanElement | null;
  l2BarEl: HTMLDivElement | null;
  r2BarEl: HTMLDivElement | null;
  absTagEl: HTMLSpanElement | null;
  slipTagEl: HTMLSpanElement | null;
  surfaceEl: HTMLSpanElement | null;
  driftEl: HTMLSpanElement | null;
  sparkCanvas: HTMLCanvasElement | null;
}

interface CockpitHudProps {
  stage: StageDefinition;
  chassis: ChassisSpec;
  transmission: TransmissionMode;
  assist: AssistMode;
  steeringMode: SteeringMode;
  brakeBias: number;
  hidConnected: boolean;
  inputSource: 'dualsense' | 'gamepad' | 'keyboard';
  muted: boolean;
  showTelemetry: boolean;
  refs: React.MutableRefObject<HudLiveRefs>;
  onToggleMute: () => void;
  onResetCar: () => void;
  onOpenMenu: () => void;
}

export const CockpitHud: React.FC<CockpitHudProps> = ({
  stage,
  chassis,
  transmission,
  assist,
  steeringMode,
  brakeBias,
  hidConnected,
  inputSource,
  muted,
  showTelemetry,
  refs,
  onToggleMute,
  onResetCar,
  onOpenMenu,
}) => {
  const night = stage.theme === 'night';
  const surfaceBg = night ? 'rgba(11, 13, 17, 0.80)' : 'rgba(242, 237, 228, 0.84)';
  const ink = night ? '#f1f5f9' : '#141416';
  const mutedInk = night ? 'rgba(226, 232, 240, 0.58)' : 'rgba(20, 20, 22, 0.56)';
  const hairline = night ? 'rgba(229, 233, 240, 0.16)' : 'rgba(20, 20, 22, 0.18)';

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5"
      style={{ color: ink }}
    >
      {/* TOP ROW: Top-Left Stage/Timing Cluster & Top-Right Compact Utility Controls */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Cluster */}
        <div
          className="px-3.5 py-2.5 border flex flex-col gap-1"
          style={{ backgroundColor: surfaceBg, borderColor: hairline }}
        >
          <div className="flex items-center gap-2.5 font-mono text-xs">
            <span className="font-bold tracking-tight whitespace-nowrap">{stage.code}</span>
            <span aria-hidden="true" style={{ color: mutedInk }}>
              /
            </span>
            <span className="font-medium whitespace-nowrap" style={{ color: mutedInk }}>
              {chassis.name}
            </span>
            <span aria-hidden="true" style={{ color: mutedInk }}>
              ·
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{
                  backgroundColor: hidConnected
                    ? '#16a34a'
                    : inputSource === 'gamepad'
                      ? '#1b5cff'
                      : mutedInk,
                }}
              />
              <span className="text-[11px]" style={{ color: hidConnected ? '#16a34a' : mutedInk }}>
                {hidConnected ? 'USB HID' : inputSource === 'gamepad' ? 'GAMEPAD' : 'KEYS'}
              </span>
            </span>
          </div>

          <div className="flex items-baseline gap-3 font-mono tabular-nums">
            <span
              ref={(el) => {
                refs.current.lapTimeEl = el;
              }}
              className="text-xl font-bold tracking-tight"
            >
              00:00.00
            </span>
            <span
              ref={(el) => {
                refs.current.deltaEl = el;
              }}
              className="text-xs font-semibold"
              style={{ color: mutedInk }}
            >
              {stage.isCircuit ? 'NO GHOST' : 'SANDBOX'}
            </span>
            <span
              ref={(el) => {
                refs.current.driftEl = el;
              }}
              className="text-xs font-medium"
              style={{ color: mutedInk }}
            >
              SLIP 0°
            </span>
          </div>
        </div>

        {/* Top-Right Compact Square Utility Icon Buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
            title="Mute Audio [M]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-9 h-9 border flex items-center justify-center transition-colors"
            style={{ backgroundColor: surfaceBg, borderColor: hairline, color: ink }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              {muted ? (
                <path d="M22 9l-6 6M16 9l6 6" />
              ) : (
                <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />
              )}
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Reset vehicle to track (R)"
            title="Reset Car [R]"
            onClick={(e) => {
              e.currentTarget.blur();
              onResetCar();
            }}
            className="w-9 h-9 border flex items-center justify-center transition-colors"
            style={{ backgroundColor: surfaceBg, borderColor: hairline, color: ink }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Open Pit-Wall menu and telemetry (Tab)"
            title="Pit-Wall & Stages [Tab / Esc]"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMenu();
            }}
            className="h-9 px-3 border flex items-center gap-1.5 font-mono text-xs font-semibold transition-colors whitespace-nowrap"
            style={{ backgroundColor: surfaceBg, borderColor: hairline, color: ink }}
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <span>PIT-WALL</span>
          </button>
        </div>
      </div>

      {/* BOTTOM ROW: Bottom-Left Telemetry Sparkline + L2/R2 Bars & Bottom-Right RPM/Gear/KMH/G-Circle */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left: Edward Tufte Live Telemetry Trace Sparkline + L2/R2 Travel */}
        <div
          className="px-3.5 py-2.5 border flex flex-col gap-2"
          style={{
            backgroundColor: surfaceBg,
            borderColor: hairline,
            opacity: showTelemetry ? 1 : 0.15,
            transition: 'opacity 180ms ease',
          }}
        >
          <div className="flex items-center justify-between gap-4 font-mono text-[10px]" style={{ color: mutedInk }}>
            <span
              ref={(el) => {
                refs.current.surfaceEl = el;
              }}
              className="font-semibold"
              style={{ color: ink }}
            >
              DRY TARMAC
            </span>
            <span>
              {transmission} · {assist} · {steeringMode} · BIAS {Math.round(brakeBias * 100)}%
            </span>
          </div>

          <div className="flex items-end gap-3">
            {/* Scrolling Sparkline Canvas (Throttle / Brake / ABS & Slip pulses) */}
            <canvas
              ref={(el) => {
                refs.current.sparkCanvas = el;
              }}
              width={216}
              height={54}
              className="block border"
              style={{ borderColor: hairline }}
            />

            {/* Discrete Analog Pedal Travel Bars (L2 Brake / R2 Throttle) */}
            <div className="flex items-end gap-2 font-mono text-[10px]">
              <div className="flex flex-col items-center gap-1">
                <span
                  ref={(el) => {
                    refs.current.absTagEl = el;
                  }}
                  className="text-[9px] font-bold"
                  style={{ color: mutedInk }}
                >
                  L2
                </span>
                <div
                  className="w-3.5 h-[42px] border relative overflow-hidden"
                  style={{ borderColor: hairline }}
                >
                  <div
                    ref={(el) => {
                      refs.current.l2BarEl = el;
                    }}
                    className="absolute bottom-0 left-0 right-0 origin-bottom"
                    style={{
                      height: '100%',
                      backgroundColor: '#e03424',
                      transform: 'scaleY(0)',
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-col items-center gap-1">
                <span
                  ref={(el) => {
                    refs.current.slipTagEl = el;
                  }}
                  className="text-[9px] font-bold"
                  style={{ color: mutedInk }}
                >
                  R2
                </span>
                <div
                  className="w-3.5 h-[42px] border relative overflow-hidden"
                  style={{ borderColor: hairline }}
                >
                  <div
                    ref={(el) => {
                      refs.current.r2BarEl = el;
                    }}
                    className="absolute bottom-0 left-0 right-0 origin-bottom"
                    style={{
                      height: '100%',
                      backgroundColor: night ? '#34d399' : '#141416',
                      transform: 'scaleY(0)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom-Right: Linear RPM Ribbon, Giant Tabular Gear, KM/H & G-Force Friction Circle */}
        <div
          className="px-4 py-3 border flex items-center gap-4"
          style={{ backgroundColor: surfaceBg, borderColor: hairline }}
        >
          {/* G-Force Friction Circle */}
          <div className="flex flex-col items-center gap-1">
            <div
              className="w-[62px] h-[62px] rounded-full border relative flex items-center justify-center"
              style={{ borderColor: hairline }}
              aria-label="Live G-Force friction circle"
            >
              {/* Inner 0.6G reference ring & crosshairs */}
              <div
                className="w-[34px] h-[34px] rounded-full border border-dashed pointer-events-none"
                style={{ borderColor: hairline }}
              />
              <div
                className="absolute inset-x-1 top-1/2 h-px"
                style={{ backgroundColor: hairline }}
              />
              <div
                className="absolute inset-y-1 left-1/2 w-px"
                style={{ backgroundColor: hairline }}
              />
              <div
                ref={(el) => {
                  refs.current.gDotEl = el;
                }}
                className="w-2.5 h-2.5 rounded-full absolute"
                style={{
                  backgroundColor: '#e03424',
                  transform: 'translate(0px, 0px)',
                }}
              />
            </div>
            <span
              ref={(el) => {
                refs.current.gReadoutEl = el;
              }}
              className="font-mono text-[10px] tabular-nums"
              style={{ color: mutedInk }}
            >
              0.0G
            </span>
          </div>

          {/* Linear RPM Ribbon + Gear + Digital KM/H */}
          <div className="flex flex-col gap-1.5 min-w-[168px]">
            {/* Linear RPM Ribbon with Redline Marker */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums" style={{ color: mutedInk }}>
                <span
                  ref={(el) => {
                    refs.current.rpmTextEl = el;
                  }}
                >
                  1150 RPM
                </span>
                <span>RED {Math.round(chassis.redlineRpm / 100) / 10}K</span>
              </div>
              <div
                className="h-2 w-full border relative overflow-hidden"
                style={{ borderColor: hairline }}
              >
                {/* Redline zone tick at 88% */}
                <div
                  className="absolute top-0 bottom-0 right-0 w-[12%]"
                  style={{ backgroundColor: 'rgba(224, 52, 36, 0.22)' }}
                />
                <div
                  ref={(el) => {
                    refs.current.rpmFillEl = el;
                  }}
                  className="h-full w-full origin-left"
                  style={{
                    backgroundColor: ink,
                    transform: 'scaleX(0.1)',
                  }}
                />
              </div>
            </div>

            {/* Giant Bold Gear + Speed */}
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span
                  ref={(el) => {
                    refs.current.gearEl = el;
                  }}
                  className="font-display text-5xl font-extrabold leading-none tabular-nums"
                >
                  1
                </span>
                <span className="font-mono text-[10px]" style={{ color: mutedInk }}>
                  GEAR
                </span>
              </div>

              <div className="flex flex-col items-end">
                <span
                  ref={(el) => {
                    refs.current.speedEl = el;
                  }}
                  className="font-mono text-2xl font-bold leading-none tabular-nums"
                >
                  000
                </span>
                <span className="font-mono text-[10px] mt-0.5" style={{ color: mutedInk }}>
                  KM/H
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
