import React from 'react';
import type { HudSnapshot } from '../game/types';

interface HudOverlayProps {
  hud: HudSnapshot;
  usbConnected: boolean;
  muted: boolean;
  onOpenArchive: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onConnectUsb: () => void;
}

interface ControlKeyItem {
  id: string;
  keyLabel: string;
  action: string;
  active: boolean;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  usbConnected,
  muted,
  onOpenArchive,
  onToggleMute,
  onTogglePause,
  onConnectUsb,
}) => {
  const accentText =
    hud.playMode === 'BREACH'
      ? 'text-[#ff2e4c] crt-text-crimson'
      : hud.playMode === 'EXTRACTION'
        ? 'text-[#f5a623] crt-text-amber'
        : hud.silentRunning
          ? 'text-[#ff2e4c] crt-text-crimson'
          : 'text-[#38f2b8] crt-text-glow';

  const borderTone =
    hud.playMode === 'BREACH' || hud.silentRunning
      ? 'border-[#ff2e4c]/40'
      : hud.playMode === 'EXTRACTION'
        ? 'border-[#f5a623]/40'
        : 'border-[#38f2b8]/30';

  const isDualSense = hud.inputSource === 'dualsense-usb' || hud.inputSource === 'gamepad';

  // Context-aware bottom control strip: ONLY show controls relevant to current mode
  let controls: ControlKeyItem[] = [];
  if (hud.playMode === 'BREACH') {
    controls = [
      {
        id: 'clamp-l2',
        keyLabel: isDualSense ? 'HOLD L2' : 'HOLD SHIFT',
        action: 'PORT CLAMP',
        active: hud.l2Pull >= 0.65,
      },
      {
        id: 'clamp-r2',
        keyLabel: isDualSense ? 'HOLD R2' : 'HOLD SPACE',
        action: 'STARBOARD CLAMP',
        active: hud.r2Charge >= 0.65,
      },
    ];
  } else if (hud.playMode === 'EXTRACTION') {
    controls = [
      {
        id: 'dial',
        keyLabel: isDualSense ? 'L-STICK' : 'A / D',
        action: 'SWEEP TUMBLER',
        active: hud.activeButtons.move,
      },
      {
        id: 'tension',
        keyLabel: isDualSense ? 'R2 SPRING' : 'HOLD SPACE',
        action: 'HOLD IN BAND',
        active: hud.activeButtons.r2,
      },
      {
        id: 'undock',
        keyLabel: isDualSense ? '○' : 'ESC',
        action: 'UNDOCK',
        active: hud.activeButtons.circle,
      },
    ];
  } else if (hud.playMode === 'DECRYPTION') {
    controls = [
      {
        id: 'tune',
        keyLabel: isDualSense ? 'TOUCHPAD' : 'DRAG / A·D',
        action: 'TUNE PHASE',
        active: hud.activeButtons.touchpad || hud.activeButtons.move,
      },
      {
        id: 'undock',
        keyLabel: isDualSense ? '○' : 'ESC',
        action: 'ABORT',
        active: hud.activeButtons.circle,
      },
    ];
  } else if (hud.playMode === 'RESONATOR') {
    controls = [
      {
        id: 'res-ping',
        keyLabel: isDualSense ? 'R2 DETENT' : 'SPACE',
        action: hud.resonatorPhase === 'RESONANCE_PULL' ? 'HOLD RESONANCE' : 'SONAR CONTACT',
        active: hud.activeButtons.r2,
      },
      {
        id: 'res-aim',
        keyLabel: isDualSense ? 'GYRO / R-STICK' : 'MOUSE',
        action: 'ALIGN CARDINAL',
        active: hud.activeButtons.aim,
      },
      {
        id: 'res-tune',
        keyLabel: isDualSense ? 'TOUCHPAD' : 'DRAG / A·D',
        action: 'FINAL PHASE',
        active: hud.activeButtons.touchpad,
      },
    ];
  } else {
    // NAVIGATION
    controls = [
      {
        id: 'move',
        keyLabel: isDualSense ? 'L-STICK' : 'WASD',
        action: 'THRUST',
        active: hud.activeButtons.move,
      },
      {
        id: 'aim',
        keyLabel: isDualSense ? 'GYRO / R-STICK' : 'MOUSE',
        action: 'HYDROPHONE',
        active: hud.activeButtons.aim,
      },
      {
        id: 'ping',
        keyLabel: isDualSense ? 'R2' : 'SPACE / RMB',
        action: 'PULSE / PING',
        active: hud.activeButtons.r2,
      },
      {
        id: 'silent',
        keyLabel: isDualSense ? 'L2' : 'SHIFT',
        action: 'SILENT RUN',
        active: hud.activeButtons.l2,
      },
      {
        id: 'decoy',
        keyLabel: isDualSense ? '□' : 'Q',
        action: `DECOY (${hud.decoys})`,
        active: hud.activeButtons.square,
      },
      {
        id: 'boost',
        keyLabel: isDualSense ? '△' : 'F',
        action: 'LISTEN BOOST',
        active: hud.activeButtons.triangle,
      },
    ];
    if (hud.canDock) {
      controls.push({
        id: 'dock',
        keyLabel: isDualSense ? '✕' : 'E',
        action: `DOCK ${hud.dockTargetLabel}`,
        active: hud.activeButtons.cross,
      });
    }
  }

  const hullSegments = [
    hud.hull >= 30 ? 'full' : 'empty',
    hud.hull >= 65 ? 'full' : 'empty',
    hud.hull >= 95 ? 'full' : 'empty',
  ];

  const depthFraction = Math.max(0, Math.min(1, (hud.depthMeters - 4200) / (10920 - 4200)));

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-5">
      {/* TOP PERIMETER CLUSTER */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Primary Scientific Telemetry (DEPTH, HULL, NOISE dB, DECOYS) */}
        <div
          className={`bg-[#030605]/80 border ${borderTone} px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2`}
        >
          {/* DEPTH */}
          <div className="flex flex-col">
            <span className="text-[10px] font-mono-tech tracking-[0.16em] text-[#7bbba5] uppercase">
              DEPTH
            </span>
            <div className="flex items-baseline gap-1">
              <span
                data-testid="hud-depth"
                className={`text-xl sm:text-2xl font-mono-tech font-bold leading-none ${accentText}`}
              >
                {hud.depthMeters.toLocaleString()}
              </span>
              <span className="text-[11px] font-mono-tech text-[#7bbba5]">m</span>
            </div>
            <div className="w-24 h-1 bg-[#16684f]/35 mt-1.5 overflow-hidden">
              <div
                className="h-full bg-[#38f2b8] origin-left"
                style={{ transform: `scaleX(${depthFraction.toFixed(3)})` }}
              />
            </div>
          </div>

          <div className="h-8 w-px bg-[#38f2b8]/20 hidden sm:block" aria-hidden="true" />

          {/* HULL INTEGRITY */}
          <div className="flex flex-col">
            <span className="text-[10px] font-mono-tech tracking-[0.16em] text-[#7bbba5] uppercase">
              HULL
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <div className="flex items-center gap-1" aria-hidden="true">
                {hullSegments.map((st, idx) => (
                  <svg key={idx} viewBox="0 0 14 14" className="w-3.5 h-3.5">
                    <polygon
                      points="7,1 13,4.5 13,9.5 7,13 1,9.5 1,4.5"
                      fill={
                        st === 'full'
                          ? hud.hull <= 30
                            ? '#ff2e4c'
                            : hud.hull <= 65
                              ? '#f5a623'
                              : '#38f2b8'
                          : 'transparent'
                      }
                      stroke={hud.hull <= 30 ? '#ff2e4c' : '#38f2b8'}
                      strokeWidth="1.2"
                      strokeOpacity={st === 'full' ? 1 : 0.35}
                    />
                  </svg>
                ))}
              </div>
              <span
                data-testid="hud-hull"
                className={`text-base font-mono-tech font-semibold leading-none ${
                  hud.hull <= 30
                    ? 'text-[#ff2e4c]'
                    : hud.hull <= 65
                      ? 'text-[#f5a623]'
                      : 'text-[#d6f7ec]'
                }`}
              >
                {hud.hull}%
              </span>
            </div>
          </div>

          <div className="h-8 w-px bg-[#38f2b8]/20 hidden sm:block" aria-hidden="true" />

          {/* NOISE dB */}
          <div className="flex flex-col min-w-[82px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono-tech tracking-[0.16em] text-[#7bbba5] uppercase">
                NOISE
              </span>
              <span className="text-[10px] font-mono-tech text-[#a9e8d3]">
                {hud.silentRunning ? 'SILENT' : hud.inVent ? 'VENT MASK' : ''}
              </span>
            </div>
            <div className="flex items-baseline gap-1">
              <span
                data-testid="hud-noise"
                className={`text-base font-mono-tech font-semibold leading-none ${
                  hud.noiseDb >= 85
                    ? 'text-[#ff2e4c]'
                    : hud.noiseDb >= 50
                      ? 'text-[#f5a623]'
                      : 'text-[#38f2b8]'
                }`}
              >
                {hud.noiseDb}
              </span>
              <span className="text-[10px] font-mono-tech text-[#7bbba5]">dB</span>
            </div>
            <div className="w-20 h-1 bg-[#16684f]/35 mt-1.5 overflow-hidden">
              <div
                className={`h-full origin-left ${
                  hud.noiseDb >= 85
                    ? 'bg-[#ff2e4c]'
                    : hud.noiseDb >= 50
                      ? 'bg-[#f5a623]'
                      : 'bg-[#38f2b8]'
                }`}
                style={{ transform: `scaleX(${Math.min(1, hud.noiseDb / 120).toFixed(3)})` }}
              />
            </div>
          </div>

          <div className="h-8 w-px bg-[#38f2b8]/20 hidden sm:block" aria-hidden="true" />

          {/* DECOYS */}
          <div className="flex flex-col">
            <span className="text-[10px] font-mono-tech tracking-[0.16em] text-[#7bbba5] uppercase">
              DECOYS
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              {Array.from({ length: hud.maxDecoys }).map((_, i) => (
                <svg key={i} viewBox="0 0 12 12" className="w-3 h-3" aria-hidden="true">
                  <polygon
                    points="6,1 11,6 6,11 1,6"
                    fill={i < hud.decoys ? '#f5a623' : 'transparent'}
                    stroke="#f5a623"
                    strokeWidth="1.2"
                    strokeOpacity={i < hud.decoys ? 1 : 0.35}
                  />
                </svg>
              ))}
              <span data-testid="hud-decoys" className="text-sm font-mono-tech text-[#f5a623] ml-1">
                {hud.decoys}
              </span>
            </div>
          </div>
        </div>

        {/* Top-Right: Signal Bearing + Threat LEDs + Compact Utility Controls */}
        <div className="flex items-start gap-2.5">
          {/* Active Signal & Bearing */}
          <div
            className={`bg-[#030605]/80 border ${borderTone} px-3.5 py-2.5 flex items-center gap-4`}
          >
            <div className="flex flex-col text-right">
              <span className="text-[10px] font-mono-tech tracking-[0.16em] text-[#7bbba5] uppercase">
                SIGNAL 0{Math.min(4, hud.crackedCount + 1)}/04 · {hud.activeTargetCode}
              </span>
              <div className="flex items-baseline justify-end gap-2 mt-0.5 font-mono-tech">
                <span className="text-base font-bold text-[#f5a623]">
                  {String(hud.targetBearingDeg).padStart(3, '0')}°
                </span>
                <span className="text-xs text-[#a9e8d3]">{hud.targetDistanceM} m</span>
              </div>
            </div>

            {/* 5-bar Player LED Acoustic Threat Mirror */}
            <div className="flex flex-col items-end">
              <span className="text-[10px] font-mono-tech tracking-[0.14em] text-[#7bbba5] uppercase">
                {hud.stalkerState}
              </span>
              <div className="flex items-center gap-1 mt-1.5" aria-label={`Acoustic threat level ${hud.threatLevel} of 5`}>
                {[1, 2, 3, 4, 5].map((bar) => (
                  <span
                    key={bar}
                    className={`w-2 h-2.5 border ${
                      bar <= hud.threatLevel
                        ? hud.threatLevel >= 4
                          ? 'bg-[#ff2e4c] border-[#ff2e4c]'
                          : hud.threatLevel >= 2
                            ? 'bg-[#f5a623] border-[#f5a623]'
                            : 'bg-[#38f2b8] border-[#38f2b8]'
                        : 'border-[#38f2b8]/25 bg-transparent'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Utility Icon Buttons */}
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onConnectUsb();
              }}
              aria-label={usbConnected ? 'DualSense USB HID connected' : 'Connect DualSense USB HID'}
              title={usbConnected ? 'DualSense USB HID Active' : 'Connect PS5 DualSense via USB'}
              className={`h-10 px-2.5 border font-mono-tech text-[10px] tracking-[0.12em] uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                usbConnected
                  ? 'border-[#38f2b8] bg-[#38f2b8]/15 text-[#38f2b8]'
                  : 'border-[#38f2b8]/35 bg-[#030605]/85 text-[#7bbba5] hover:border-[#38f2b8] hover:text-[#38f2b8]'
              }`}
            >
              {usbConnected ? 'USB HID' : 'HID OFF'}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenArchive();
              }}
              aria-label="Open Signal Archive (M)"
              title="Signal Archive [M]"
              className="w-10 h-10 flex items-center justify-center border border-[#38f2b8]/35 bg-[#030605]/85 text-[#38f2b8] hover:border-[#38f2b8] hover:bg-[#38f2b8]/12 transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75">
                <path d="M4 5h16M4 12h16M4 19h10" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
              className="w-10 h-10 flex items-center justify-center border border-[#38f2b8]/35 bg-[#030605]/85 text-[#38f2b8] hover:border-[#38f2b8] hover:bg-[#38f2b8]/12 transition-colors cursor-pointer"
            >
              {muted ? (
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M22 9l-6 6M16 9l6 6" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.5 8.5a5 5 0 0 1 0 7M18.8 5.8a9 9 0 0 1 0 12.4" />
                </svg>
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              aria-label="Pause simulation (P)"
              title="Pause [P]"
              className="w-10 h-10 flex items-center justify-center border border-[#38f2b8]/35 bg-[#030605]/85 text-[#38f2b8] hover:border-[#38f2b8] hover:bg-[#38f2b8]/12 transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75">
                <rect x="6" y="5" width="4" height="14" />
                <rect x="14" y="5" width="4" height="14" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM CONTEXT-AWARE STRIP + LIVE STATUS BANNER */}
      <div className="flex flex-col items-center gap-2">
        {hud.statusBanner && (
          <div
            role="status"
            className={`px-4 py-1.5 bg-[#030605]/88 border font-mono-tech text-[11px] sm:text-xs tracking-[0.14em] uppercase ${
              hud.statusBannerTone === 'crimson'
                ? 'border-[#ff2e4c]/65 text-[#ff2e4c]'
                : hud.statusBannerTone === 'amber'
                  ? 'border-[#f5a623]/65 text-[#f5a623]'
                  : 'border-[#38f2b8]/50 text-[#38f2b8]'
            }`}
          >
            {hud.statusBanner}
          </div>
        )}

        {/* Whisper-clean context-aware bottom control strip */}
        <div
          data-testid="control-strip"
          data-mode={hud.playMode}
          className={`bg-[#030605]/82 border ${borderTone} px-4 py-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5`}
        >
          <span className="text-[10px] font-mono-tech tracking-[0.18em] text-[#7bbba5] uppercase pr-2 border-r border-[#38f2b8]/20">
            {hud.playMode}
          </span>
          {controls.map((c) => (
            <div
              key={c.id}
              className={`flex items-center gap-1.5 text-[11px] font-mono-tech tracking-[0.1em] transition-colors ${
                c.active ? 'text-[#38f2b8] crt-text-glow' : 'text-[#8ec4b2]/85'
              }`}
            >
              <span
                className={`px-1.5 py-0.5 border text-[10px] font-semibold ${
                  c.active
                    ? 'border-[#38f2b8] bg-[#38f2b8]/22 text-[#38f2b8]'
                    : 'border-[#38f2b8]/30 text-[#d6f7ec]'
                }`}
              >
                {c.keyLabel}
              </span>
              <span>{c.action}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
