import React from 'react';
import { CHASSIS_LIST } from '../data/chassis';
import { STAGES } from '../data/stages';
import type { ChassisId, StageId } from '../types/motorsport';

interface TitleOverlayProps {
  selectedStage: StageId;
  selectedChassis: ChassisId;
  focusRow: number; // 0 = start, 1 = stage, 2 = chassis, 3 = connect
  dpadNavActive: boolean;
  hidConnected: boolean;
  hidStatusMessage: string;
  onSelectStage: (id: StageId) => void;
  onSelectChassis: (id: ChassisId) => void;
  onStart: () => void;
  onConnectDualSense: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  selectedStage,
  selectedChassis,
  focusRow,
  dpadNavActive,
  hidConnected,
  hidStatusMessage,
  onSelectStage,
  onSelectChassis,
  onStart,
  onConnectDualSense,
}) => {
  const activeStage = STAGES.find((s) => s.id === selectedStage) ?? STAGES[0];
  const isNight = activeStage.theme === 'night';

  const panelBg = isNight ? 'rgba(11, 13, 17, 0.90)' : 'rgba(242, 237, 228, 0.94)';
  const borderCol = isNight ? 'rgba(229, 233, 240, 0.16)' : 'rgba(20, 20, 22, 0.18)';
  const textMain = isNight ? '#f1f5f9' : '#141416';
  const textMuted = isNight ? 'rgba(226, 232, 240, 0.68)' : 'rgba(20, 20, 22, 0.64)';

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none"
      style={{ color: textMain }}
    >
      {/* Left Architectural Blueprint Column over clean negative space */}
      <div
        className="pointer-events-auto w-full max-w-[500px] border p-6 md:p-7 flex flex-col gap-6"
        style={{
          backgroundColor: panelBg,
          borderColor: borderCol,
        }}
      >
        {/* Bespoke inline SVG Title Lockup */}
        <div className="flex flex-col gap-2">
          <svg
            viewBox="0 0 420 58"
            className="w-full max-w-[390px] h-auto"
            role="img"
            aria-label="SLIPANGLE // 01"
          >
            <line x1="0" y1="53" x2="420" y2="53" stroke={textMain} strokeWidth="1.2" opacity="0.28" />
            <rect x="0" y="6" width="5" height="38" fill="#e03424" />
            <text
              x="16"
              y="38"
              fill={textMain}
              fontFamily="Archivo, sans-serif"
              fontWeight="800"
              fontSize="38"
              letterSpacing="-0.03em"
            >
              SLIPANGLE
            </text>
            <path d="M254 40 L268 10 M264 40 L278 10" stroke="#e03424" strokeWidth="3.2" />
            <text
              x="288"
              y="38"
              fill={textMain}
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fontSize="34"
            >
              01
            </text>
          </svg>
          <p className="text-sm leading-relaxed" style={{ color: textMuted }}>
            Top-down architectural drift dynamics, multi-surface traction physics, and PS5 DualSense adaptive trigger haptics.
          </p>
        </div>

        {/* Stage Selector */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-mono" style={{ color: textMuted }}>
            <span>STAGE SELECTION</span>
            <span>{dpadNavActive && focusRow === 1 ? 'D-PAD ← / →' : '4 STAGES'}</span>
          </div>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Stage selection">
            {STAGES.map((stage) => {
              const active = stage.id === selectedStage;
              return (
                <button
                  key={stage.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectStage(stage.id)}
                  className="text-left px-3 py-2.5 border transition-colors whitespace-nowrap overflow-hidden"
                  style={{
                    borderColor: active ? '#e03424' : borderCol,
                    backgroundColor: active
                      ? isNight
                        ? 'rgba(224, 52, 36, 0.16)'
                        : 'rgba(20, 20, 22, 0.07)'
                      : 'transparent',
                    color: textMain,
                  }}
                >
                  <div className="font-mono text-xs font-semibold truncate">{stage.code}</div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: textMuted }}>
                    {stage.theme === 'night' ? 'Night Wet Asphalt' : stage.isCircuit ? 'Timed Circuit' : 'Open Sandbox'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Chassis Selector */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-mono" style={{ color: textMuted }}>
            <span>CHASSIS SPECIFICATION</span>
            <span>{dpadNavActive && focusRow === 2 ? 'D-PAD ← / →' : '3 VEHICLES'}</span>
          </div>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Chassis selection">
            {CHASSIS_LIST.map((car) => {
              const active = car.id === selectedChassis;
              return (
                <button
                  key={car.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectChassis(car.id)}
                  className="text-left px-2.5 py-2 border transition-colors"
                  style={{
                    borderColor: active ? car.accentHex : borderCol,
                    backgroundColor: active
                      ? isNight
                        ? 'rgba(255, 255, 255, 0.08)'
                        : 'rgba(20, 20, 22, 0.07)'
                      : 'transparent',
                    color: textMain,
                  }}
                >
                  <div className="font-mono text-xs font-bold truncate">{car.name}</div>
                  <div className="font-mono text-[10px] mt-0.5 truncate" style={{ color: textMuted }}>
                    {car.drivetrain} · {car.massKg}kg
                  </div>
                </button>
              );
            })}
          </div>
          <div className="text-xs font-mono truncate" style={{ color: textMuted }}>
            {(CHASSIS_LIST.find((c) => c.id === selectedChassis) ?? CHASSIS_LIST[0]).tagline}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="flex-1 px-5 py-3 font-display font-bold text-sm tracking-wide uppercase transition-colors whitespace-nowrap hover:brightness-110"
            style={{
              backgroundColor: '#e03424',
              color: '#f8f5ef',
              outline: dpadNavActive && focusRow === 0 ? `2px solid ${textMain}` : 'none',
              outlineOffset: '2px',
            }}
          >
            Enter Track
          </button>
          <button
            type="button"
            onClick={onConnectDualSense}
            className="px-4 py-3 border font-mono text-xs font-semibold transition-colors whitespace-nowrap"
            style={{
              borderColor: hidConnected ? '#16a34a' : borderCol,
              color: textMain,
              outline: dpadNavActive && focusRow === 3 ? '2px solid #e03424' : 'none',
              outlineOffset: '2px',
            }}
          >
            {hidConnected ? 'DualSense Active' : 'Connect DualSense'}
          </button>
        </div>

        {hidStatusMessage && (
          <div className="text-xs font-mono" style={{ color: hidConnected ? '#16a34a' : textMuted }}>
            {hidStatusMessage}
          </div>
        )}
      </div>

      {/* Bottom Flat Control Hint Line with subtle drafting legibility backing */}
      <div className="flex">
        <div
          className="font-mono text-xs flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5"
          style={{
            color: textMain,
            backgroundColor: isNight ? 'rgba(11, 13, 17, 0.78)' : 'rgba(242, 237, 228, 0.85)',
          }}
        >
          <span>W/S or R2/L2 Throttle &amp; Brake</span>
          <span aria-hidden="true" style={{ color: textMuted }}>·</span>
          <span>A/D or Left Stick Steer</span>
          <span aria-hidden="true" style={{ color: textMuted }}>·</span>
          <span>Space or ○ Handbrake</span>
          <span aria-hidden="true" style={{ color: textMuted }}>·</span>
          <span>Q/E or L1/R1 Shift</span>
          <span aria-hidden="true" style={{ color: textMuted }}>·</span>
          <span>Tab or Options Pit-Wall</span>
        </div>
      </div>
    </div>
  );
};
