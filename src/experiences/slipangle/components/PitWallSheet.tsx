import React from 'react';
import { CHASSIS_LIST } from '../data/chassis';
import { STAGES } from '../data/stages';
import type {
  AssistMode,
  ChassisId,
  LapSummary,
  StageId,
  SteeringMode,
  TransmissionMode,
} from '../types/motorsport';

interface PitWallSheetProps {
  mode: 'paused' | 'lap-summary';
  summary: LapSummary;
  selectedStage: StageId;
  selectedChassis: ChassisId;
  transmission: TransmissionMode;
  assist: AssistMode;
  steeringMode: SteeringMode;
  brakeBias: number;
  hidConnected: boolean;
  hidStatusMessage: string;
  focusSection: number; // 0 = actions, 1 = stages, 2 = chassis, 3 = setup
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onSelectStage: (id: StageId) => void;
  onSelectChassis: (id: ChassisId) => void;
  onToggleTransmission: () => void;
  onToggleAssist: () => void;
  onToggleSteering: () => void;
  onChangeBrakeBias: (bias: number) => void;
  onConnectDualSense: () => void;
}

export function formatLapTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export const PitWallSheet: React.FC<PitWallSheetProps> = ({
  mode,
  summary,
  selectedStage,
  selectedChassis,
  transmission,
  assist,
  steeringMode,
  brakeBias,
  hidConnected,
  hidStatusMessage,
  focusSection,
  onResume,
  onRestart,
  onReturnTitle,
  onSelectStage,
  onSelectChassis,
  onToggleTransmission,
  onToggleAssist,
  onToggleSteering,
  onChangeBrakeBias,
  onConnectDualSense,
}) => {
  const activeStage = STAGES.find((s) => s.id === selectedStage) ?? STAGES[0];
  const night = activeStage.theme === 'night';

  const cardBg = night ? '#0f131a' : '#f6f2ea';
  const ink = night ? '#f1f5f9' : '#141416';
  const muted = night ? 'rgba(226, 232, 240, 0.62)' : 'rgba(20, 20, 22, 0.58)';
  const hairline = night ? 'rgba(229, 233, 240, 0.16)' : 'rgba(20, 20, 22, 0.18)';

  // Build SVG telemetry trace paths from recorded samples
  const graphW = 540;
  const graphH = 112;
  const samples = summary.samples;
  let speedPath = '';
  let throttlePath = '';
  let brakePath = '';
  const absTicks: number[] = [];

  if (samples.length >= 2) {
    const maxSpeed = Math.max(120, summary.topSpeedKmh, 180);
    const step = Math.max(1, Math.floor(samples.length / 180));
    const pts = samples.filter((_, i) => i % step === 0);
    const denom = Math.max(1, pts.length - 1);

    speedPath = pts
      .map((s, idx) => {
        const x = (idx / denom) * graphW;
        const y = graphH - (Math.min(maxSpeed, s.speedKmh) / maxSpeed) * (graphH - 14) - 6;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    throttlePath = pts
      .map((s, idx) => {
        const x = (idx / denom) * graphW;
        const y = graphH - s.throttle * (graphH * 0.42) - 4;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    brakePath = pts
      .map((s, idx) => {
        const x = (idx / denom) * graphW;
        const y = graphH - s.brake * (graphH * 0.42) - 4;
        if (s.absActive) absTicks.push(x);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 md:p-6 overflow-y-auto"
      style={{ backgroundColor: night ? 'rgba(6, 8, 12, 0.78)' : 'rgba(20, 20, 22, 0.42)' }}
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'lap-summary' ? 'Post-Lap Engineer Telemetry Sheet' : 'Pit-Wall Setup and Telemetry'}
    >
      <div
        className="w-full max-w-[920px] border p-5 md:p-7 flex flex-col gap-5"
        style={{ backgroundColor: cardBg, borderColor: hairline, color: ink }}
      >
        {/* Sheet Header */}
        <div className="flex flex-wrap items-baseline justify-between gap-4 pb-3 border-b" style={{ borderColor: hairline }}>
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-[11px] tracking-wider" style={{ color: '#e03424' }}>
              {mode === 'lap-summary'
                ? summary.isNewBest
                  ? `LAP ${summary.lapNumber} COMPLETE · NEW RECORD`
                  : `LAP ${summary.lapNumber} TELEMETRY PRINTOUT`
                : 'PIT-WALL TELEMETRY & CHASSIS SETUP'}
            </span>
            <h2 className="font-display text-2xl font-extrabold tracking-tight">
              {activeStage.code} — {(CHASSIS_LIST.find((c) => c.id === selectedChassis) ?? CHASSIS_LIST[0]).name}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onResume}
              className="px-4 py-2 font-display text-xs font-bold uppercase tracking-wider whitespace-nowrap hover:brightness-110 transition-colors"
              style={{
                backgroundColor: '#e03424',
                color: '#f8f5ef',
              }}
            >
              {mode === 'lap-summary' ? 'Continue Run' : 'Resume'}
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="px-3.5 py-2 border font-mono text-xs font-semibold whitespace-nowrap"
              style={{ borderColor: hairline, color: ink }}
            >
              Restart
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="px-3.5 py-2 border font-mono text-xs font-semibold whitespace-nowrap"
              style={{ borderColor: hairline, color: muted }}
            >
              Title
            </button>
          </div>
        </div>

        {/* Metrics Strip (Edward Tufte High Data-Ink Ratio) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 py-1 font-mono tabular-nums">
          <div className="flex flex-col">
            <span className="text-[10px]" style={{ color: muted }}>
              {mode === 'lap-summary' ? 'LAP TIME' : 'SESSION TIME'}
            </span>
            <span className="text-xl font-bold mt-0.5">{formatLapTime(summary.lapTime)}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px]" style={{ color: muted }}>
              BEST LAP
            </span>
            <span className="text-xl font-bold mt-0.5">{formatLapTime(summary.bestLapTime)}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px]" style={{ color: muted }}>
              PEAK DRIFT ANGLE
            </span>
            <span className="text-xl font-bold mt-0.5">{Math.round(summary.peakDriftAngleDeg)}°</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px]" style={{ color: muted }}>
              DRIFT FLOW SCORE
            </span>
            <span className="text-xl font-bold mt-0.5">{Math.round(summary.driftFlowScore)}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-[10px]" style={{ color: muted }}>
              ABS ENGAGEMENT
            </span>
            <span className="text-xl font-bold mt-0.5" style={{ color: summary.absEngagementPct > 12 ? '#e03424' : ink }}>
              {summary.absEngagementPct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Full-Lap Speed & Input Telemetry Graph */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between font-mono text-[10px]" style={{ color: muted }}>
            <span>SPEED &amp; PEDAL INPUT TELEMETRY TRACE</span>
            <span>
              TOP {Math.round(summary.topSpeedKmh)} KM/H · SPEED (SOLID) · THROTTLE (GREEN) · BRAKE/ABS (RED)
            </span>
          </div>
          <div className="border p-2" style={{ borderColor: hairline }}>
            {samples.length >= 2 ? (
              <svg viewBox={`0 0 ${graphW} ${graphH}`} className="w-full h-[112px] block">
                <line x1="0" y1={graphH * 0.25} x2={graphW} y2={graphH * 0.25} stroke={hairline} strokeDasharray="3 4" />
                <line x1="0" y1={graphH * 0.5} x2={graphW} y2={graphH * 0.5} stroke={hairline} strokeDasharray="3 4" />
                <line x1="0" y1={graphH * 0.75} x2={graphW} y2={graphH * 0.75} stroke={hairline} strokeDasharray="3 4" />
                {absTicks.map((x, idx) => (
                  <line
                    key={idx}
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={graphH}
                    stroke="rgba(224, 52, 36, 0.22)"
                    strokeWidth="2"
                  />
                ))}
                <path d={throttlePath} fill="none" stroke="#16a34a" strokeWidth="1.2" opacity="0.72" />
                <path d={brakePath} fill="none" stroke="#e03424" strokeWidth="1.35" opacity="0.85" />
                <path d={speedPath} fill="none" stroke={ink} strokeWidth="2" />
              </svg>
            ) : (
              <div className="h-[112px] flex items-center justify-center font-mono text-xs" style={{ color: muted }}>
                Drive on track to populate live speed, throttle, brake, and ABS telemetry curves.
              </div>
            )}
          </div>
        </div>

        {/* Instant Stage & Chassis Switchers + Mechanical Setup */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1 border-t" style={{ borderColor: hairline }}>
          {/* Stage & Chassis Column */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between font-mono text-[10px]" style={{ color: muted }}>
                <span>SWITCH STAGE (INSTANT)</span>
                {focusSection === 1 && <span style={{ color: '#e03424' }}>D-PAD ← / →</span>}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {STAGES.map((st) => {
                  const active = st.id === selectedStage;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onSelectStage(st.id)}
                      className="px-2.5 py-2 border text-left font-mono text-[11px] font-semibold truncate transition-colors"
                      style={{
                        borderColor: active ? '#e03424' : hairline,
                        backgroundColor: active
                          ? night
                            ? 'rgba(224, 52, 36, 0.18)'
                            : 'rgba(20, 20, 22, 0.08)'
                          : 'transparent',
                        color: ink,
                      }}
                    >
                      {st.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between font-mono text-[10px]" style={{ color: muted }}>
                <span>SWITCH CHASSIS</span>
                {focusSection === 2 && <span style={{ color: '#e03424' }}>D-PAD ← / →</span>}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {CHASSIS_LIST.map((car) => {
                  const active = car.id === selectedChassis;
                  return (
                    <button
                      key={car.id}
                      type="button"
                      onClick={() => onSelectChassis(car.id)}
                      className="px-2 py-2 border text-left font-mono text-[11px] font-bold truncate transition-colors"
                      style={{
                        borderColor: active ? car.accentHex : hairline,
                        backgroundColor: active
                          ? night
                            ? 'rgba(255, 255, 255, 0.1)'
                            : 'rgba(20, 20, 22, 0.08)'
                          : 'transparent',
                        color: ink,
                      }}
                    >
                      {car.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Setup & DualSense Column */}
          <div className="flex flex-col gap-3">
            <div className="flex justify-between font-mono text-[10px]" style={{ color: muted }}>
              <span>DRIVETRAIN &amp; HAPTIC SETUP</span>
              {focusSection === 3 && <span style={{ color: '#e03424' }}>TOUCHPAD / ARROWS</span>}
            </div>

            <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={onToggleTransmission}
                className="px-2.5 py-2 border text-left transition-colors"
                style={{ borderColor: hairline, color: ink }}
              >
                <div className="text-[9px]" style={{ color: muted }}>
                  GEARBOX [T/△]
                </div>
                <div className="font-bold mt-0.5">{transmission}</div>
              </button>
              <button
                type="button"
                onClick={onToggleAssist}
                className="px-2.5 py-2 border text-left transition-colors"
                style={{ borderColor: hairline, color: ink }}
              >
                <div className="text-[9px]" style={{ color: muted }}>
                  ASSIST [H]
                </div>
                <div className="font-bold mt-0.5">{assist}</div>
              </button>
              <button
                type="button"
                onClick={onToggleSteering}
                className="px-2.5 py-2 border text-left transition-colors"
                style={{ borderColor: hairline, color: ink }}
              >
                <div className="text-[9px]" style={{ color: muted }}>
                  STEER [G/L3]
                </div>
                <div className="font-bold mt-0.5">{steeringMode}</div>
              </button>
            </div>

            {/* Brake Bias Control */}
            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-mono text-[11px]">
                <label htmlFor="brake-bias-range" style={{ color: muted }}>
                  FRONT BRAKE BIAS (TOUCHPAD SLIDE)
                </label>
                <span className="font-bold tabular-nums">{Math.round(brakeBias * 100)}% FRONT</span>
              </div>
              <input
                id="brake-bias-range"
                type="range"
                min={45}
                max={75}
                step={1}
                value={Math.round(brakeBias * 100)}
                onChange={(e) => onChangeBrakeBias(Number(e.target.value) / 100)}
                className="w-full accent-[#e03424]"
              />
            </div>

            {/* DualSense WebHID Connection Row */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="font-mono text-[11px] truncate" style={{ color: hidConnected ? '#16a34a' : muted }}>
                {hidStatusMessage || (hidConnected ? 'PS5 DualSense USB HID Active' : 'Keyboard / Gamepad Active')}
              </span>
              <button
                type="button"
                onClick={onConnectDualSense}
                className="px-3 py-1.5 border font-mono text-[11px] font-semibold whitespace-nowrap"
                style={{ borderColor: hidConnected ? '#16a34a' : hairline, color: ink }}
              >
                {hidConnected ? 'Reconnect HID' : 'Connect DualSense'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
