import type { GripMode } from '../types';

interface GripCalibrationOverlayProps {
  hidConnected: boolean;
  verticalProgress: number; // 0..1 auto-unlock progress when rotated 90° vertically
  onConfirmGrip: (mode: GripMode) => void;
  onConnectHid: () => void;
}

/**
 * Diegetic, minimalist architectural guide showing how to rotate the DualSense 90°
 * vertically into CAN GRIP (index finger on R2 valve, thumb facing Touchpad).
 * Automatically unlocks when the accelerometer gravity vector confirms vertical hold.
 */
export function GripCalibrationOverlay({
  hidConnected,
  verticalProgress,
  onConfirmGrip,
  onConnectHid,
}: GripCalibrationOverlayProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="CHROMA 94 Grip Calibration"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#0b0c0e]/92 backdrop-blur-md p-6 text-[#f1f2f5]"
    >
      <div className="w-full max-w-xl border border-white/12 bg-[#0e1014]/95 p-8 flex flex-col items-center text-center">
        <div className="font-mono text-[10px] tracking-[0.3em] text-[#ff5a1f] uppercase mb-2">
          04 // CHROMA // 94
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-[0.06em] uppercase mb-6">
          {hidConnected ? 'ROTATE TO CAN GRIP' : 'READY THE CAN'}
        </h1>

        {/* Minimalist Animated Vector Schematic: DualSense rotated 90° into vertical spray can */}
        <div className="relative w-56 h-44 flex items-center justify-center mb-6">
          <svg viewBox="0 0 220 170" className="w-full h-full" aria-hidden="true">
            {/* Subtle calibration target axes */}
            <line x1="20" y1="85" x2="200" y2="85" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <line x1="110" y1="12" x2="110" y2="158" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />

            {/* Curved 90° rotation arrow */}
            <path
              d="M 54 112 A 58 58 0 0 1 82 36"
              fill="none"
              stroke="#ff5a1f"
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
            <path
              d="M 76 31 L 84 36 L 78 44"
              fill="none"
              stroke="#ff5a1f"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Upright Spray Can / Vertical DualSense Silhouette */}
            <g transform="translate(110 86)">
              {/* R2 Valve Cap on top */}
              <rect
                x="-12"
                y="-56"
                width="24"
                height="11"
                rx="2"
                fill="rgba(255,90,31,0.22)"
                stroke="#ff5a1f"
                strokeWidth="1.5"
              />
              {/* Spray cone lines exiting top */}
              <line x1="-8" y1="-62" x2="-22" y2="-74" stroke="#22d3ee" strokeOpacity="0.65" strokeWidth="1" />
              <line x1="0" y1="-64" x2="0" y2="-78" stroke="#22d3ee" strokeOpacity="0.8" strokeWidth="1.1" />
              <line x1="8" y1="-62" x2="22" y2="-74" stroke="#22d3ee" strokeOpacity="0.65" strokeWidth="1" />

              {/* Vertical controller chassis */}
              <rect
                x="-24"
                y="-42"
                width="48"
                height="96"
                rx="14"
                fill="rgba(255,255,255,0.04)"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="1.4"
              />
              {/* Touchpad facing thumb */}
              <rect
                x="-14"
                y="-20"
                width="28"
                height="36"
                rx="3"
                fill="rgba(34,211,238,0.10)"
                stroke="#22d3ee"
                strokeWidth="1.1"
              />
              {/* Label callouts */}
              <text
                x="36"
                y="-47"
                fill="#ff5a1f"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8.5"
                letterSpacing="1.4"
              >
                R2 VALVE
              </text>
              <text
                x="36"
                y="2"
                fill="#22d3ee"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8.5"
                letterSpacing="1.4"
              >
                THUMB PAD
              </text>
            </g>
          </svg>
        </div>

        {/* Auto-Unlock Gravity Progress Bar when WebHID is active */}
        {hidConnected && (
          <div className="w-full max-w-xs mb-6">
            <div className="flex justify-between font-mono text-[9px] tracking-[0.22em] text-white/45 uppercase mb-1.5">
              <span>90° VERTICAL LOCK</span>
              <span className="tabular-nums text-[#ff5a1f]">
                {Math.round(verticalProgress * 100)}%
              </span>
            </div>
            <div className="h-1 w-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#ff5a1f] origin-left transition-transform duration-75"
                style={{ transform: `scaleX(${verticalProgress.toFixed(3)})` }}
              />
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 w-full">
          {hidConnected ? (
            <>
              <button
                type="button"
                onClick={() => onConfirmGrip('CAN')}
                className="px-6 py-3 bg-[#ff5a1f] text-[#0b0c0e] font-mono text-[11px] font-bold tracking-[0.2em] uppercase hover:brightness-110 transition-all"
              >
                CAN GRIP [✕]
              </button>
              <button
                type="button"
                onClick={() => onConfirmGrip('STANDARD')}
                className="px-6 py-3 border border-white/20 text-white/80 hover:border-white/50 hover:text-white font-mono text-[11px] tracking-[0.2em] uppercase transition-colors"
              >
                STANDARD GRIP [△]
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onConnectHid}
                className="px-6 py-3 border border-[#ff5a1f]/70 bg-[#ff5a1f]/12 text-[#ff875c] hover:bg-[#ff5a1f]/20 font-mono text-[11px] tracking-[0.18em] uppercase transition-colors"
              >
                PAIR DUALSENSE (WEBHID)
              </button>
              <button
                type="button"
                onClick={() => onConfirmGrip('STANDARD')}
                className="px-6 py-3 bg-[#ff5a1f] text-[#0b0c0e] font-mono text-[11px] font-bold tracking-[0.2em] uppercase hover:brightness-110 transition-all"
              >
                ENTER WALL [✕]
              </button>
            </>
          )}
        </div>

        <div className="mt-6 font-mono text-[9.5px] tracking-[0.18em] text-white/35 uppercase">
          R2 SPRAY · SHAKE / SPACE PSI · L2 DISTANCE · TOUCHPAD PEEL · R1 RECENTER
        </div>
      </div>
    </div>
  );
}
