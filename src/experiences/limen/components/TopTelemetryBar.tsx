import type { RefObject } from 'react';
import { WORLDS } from '../engine/harmonicEngine';
import type { ActiveHarmony, InputSource, SingularityState, WorldConfig, WorldId } from '../engine/types';

interface TopTelemetryBarProps {
  visible: boolean;
  world: WorldConfig;
  harmony: ActiveHarmony;
  source: InputSource;
  sustainFreeze: boolean;
  droneActive: boolean;
  octaveOffset: number;
  singularity: SingularityState;
  audioReactiveHaptics: boolean;
  isMuted: boolean;
  volume: number;
  scopeCanvasRef: RefObject<HTMLCanvasElement | null>;
  onSelectWorld: (id: WorldId) => void;
  onToggleHaptics: () => void;
  onToggleMute: () => void;
  onVolumeChange: (vol: number) => void;
  onConnectUsb: () => void;
  onToggleHud: () => void;
  hidNotice: string | null;
}

const SOURCE_LABELS: Record<InputSource, string> = {
  'usb-hid': 'USB HID ACTIVE',
  'bt-hid': 'BT HID ACTIVE',
  gamepad: 'GAMEPAD · NO GYRO/TOUCH',
  hybrid: 'HYBRID',
};

const MODULATION_LABELS: Record<string, string> = {
  tonic: 'TONIC',
  mediant: 'MEDIANT',
  dominant: 'DOMINANT',
  parallel: 'PARALLEL',
};

export function TopTelemetryBar({
  visible,
  world,
  harmony,
  source,
  sustainFreeze,
  droneActive,
  octaveOffset,
  singularity,
  audioReactiveHaptics,
  isMuted,
  volume,
  scopeCanvasRef,
  onSelectWorld,
  onToggleHaptics,
  onToggleMute,
  onVolumeChange,
  onConnectUsb,
  onToggleHud,
  hidNotice,
}: TopTelemetryBarProps) {
  const octaveTag = octaveOffset === 0 ? 'OCT 0' : `OCT ${octaveOffset > 0 ? `+${octaveOffset}` : octaveOffset}`;
  const isHidConnected = source === 'usb-hid' || source === 'bt-hid';

  return (
    <header
      className={`fixed top-0 inset-x-0 z-20 px-5 sm:px-7 pt-5 flex items-start justify-between gap-6 pointer-events-none transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      aria-hidden={!visible}
    >
      {/* Top-Left: Active World, Live Chord Nomenclature & Connection Readout */}
      <div className="pointer-events-auto flex flex-col gap-2 min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <span
            className="font-mono text-xs sm:text-[13px] font-medium tracking-[0.18em] whitespace-nowrap"
            style={{ color: world.primaryHex }}
            data-testid="active-world-code"
          >
            {world.code}
          </span>
          <span className="text-white/25 font-mono text-xs" aria-hidden="true">
            ·
          </span>
          <span
            className="font-mono text-[11px] tracking-[0.14em] text-white/60 whitespace-nowrap"
            data-testid="connection-source"
          >
            {SOURCE_LABELS[source]}
          </span>
          {!isHidConnected && (
            <>
              <span className="text-white/25 font-mono text-xs" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={onConnectUsb}
                className="font-mono text-[10px] tracking-[0.14em] text-[#E5C590]/85 hover:text-white underline underline-offset-4 decoration-[#E5C590]/45 transition-colors whitespace-nowrap cursor-pointer"
              >
                LINK DUALSENSE HID
              </button>
            </>
          )}
        </div>

        {hidNotice && !isHidConnected && (
          <p className="font-mono text-[10px] tracking-[0.08em] text-[#E5C590]/85 max-w-xl leading-relaxed">
            {hidNotice}
          </p>
        )}

        {/* Live Detected Chord Nomenclature & Voicing Notes */}
        <div className="flex items-baseline gap-2.5 flex-wrap font-mono tabular-nums">
          <span
            className="text-sm sm:text-base font-normal text-white/92 tracking-[0.04em] whitespace-nowrap"
            data-testid="active-chord-name"
          >
            {harmony.chordName}
          </span>
          <span className="text-white/25 text-xs" aria-hidden="true">
            ·
          </span>
          <span
            className="text-[11px] sm:text-xs text-white/52 tracking-[0.08em] whitespace-nowrap"
            data-testid="active-chord-notes"
          >
            {harmony.noteNames.join(' ')}
          </span>
          {harmony.modulation !== 'none' && (
            <>
              <span className="text-white/25 text-xs" aria-hidden="true">
                ·
              </span>
              <span
                className="text-[10px] tracking-[0.16em] whitespace-nowrap"
                style={{ color: world.accentHex }}
              >
                {MODULATION_LABELS[harmony.modulation]}
              </span>
            </>
          )}
        </div>

        {/* Quiet Inline World Switcher & Active Pedal States (Zero Pills) */}
        <div className="flex items-center gap-3 text-[10px] font-mono tracking-[0.14em] text-white/40 pt-0.5 flex-wrap">
          <nav aria-label="Sonic Worlds" className="flex items-center gap-3">
            {WORLDS.map((w) => {
              const active = w.id === world.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onSelectWorld(w.id)}
                  aria-pressed={active}
                  className={`py-0.5 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'text-white/95 border-b border-white/65'
                      : 'text-white/50 hover:text-white/85'
                  }`}
                >
                  0{w.id + 1} {w.label}
                </button>
              );
            })}
          </nav>

          <span className="text-white/20" aria-hidden="true">
            /
          </span>

          <span className="tabular-nums text-white/48 whitespace-nowrap">{octaveTag}</span>

          {sustainFreeze && (
            <>
              <span className="text-white/20" aria-hidden="true">
                ·
              </span>
              <span className="text-white/85 whitespace-nowrap">SUSTAIN</span>
            </>
          )}

          {droneActive && (
            <>
              <span className="text-white/20" aria-hidden="true">
                ·
              </span>
              <span style={{ color: world.primaryHex }} className="whitespace-nowrap">
                DRONE LOCKED
              </span>
            </>
          )}

          {(singularity.phase === 'charging' || singularity.phase === 'armed') && (
            <>
              <span className="text-white/20" aria-hidden="true">
                ·
              </span>
              <span className="text-[#FFF0C4] tabular-nums whitespace-nowrap">
                {singularity.phase === 'armed'
                  ? 'SINGULARITY ARMED — RELEASE R2'
                  : `SINGULARITY ${Math.round(singularity.charge * 100)}%`}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Top-Right: Mini Lissajous Stereo Phase Scope + Audio-Reactive Haptics + Volume/Mute */}
      <div className="pointer-events-auto flex items-start gap-5 shrink-0">
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onToggleHaptics}
              aria-pressed={audioReactiveHaptics}
              className={`font-mono text-[10px] tracking-[0.14em] py-1 px-2 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                audioReactiveHaptics
                  ? 'border-white/40 text-white/90 bg-white/[0.04]'
                  : 'border-white/15 text-white/42 hover:text-white/75'
              }`}
            >
              HAPTICS: {audioReactiveHaptics ? 'AUDIO' : 'OFF'}
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onToggleMute}
                aria-pressed={isMuted}
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                className="font-mono text-[10px] tracking-[0.14em] text-white/65 hover:text-white transition-colors whitespace-nowrap cursor-pointer min-w-[36px] text-left"
              >
                {isMuted ? 'MUTED' : 'AUDIO'}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                aria-label="Master Volume"
                className="limen-slider w-16 sm:w-20"
              />
            </div>

            <button
              type="button"
              onClick={onToggleHud}
              aria-label="Hide HUD overlay"
              className="hidden sm:inline-block font-mono text-[10px] tracking-[0.14em] text-white/35 hover:text-white/80 transition-colors whitespace-nowrap cursor-pointer"
            >
              HUD [H]
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-[9px] font-mono tracking-[0.16em] text-white/35">
            <span>L/R PHASE</span>
            <span className="tabular-nums text-white/50">{Math.round((isMuted ? 0 : volume) * 100)}%</span>
          </div>
        </div>

        {/* Live Stereo Lissajous Scope */}
        <div
          className="border border-white/15 bg-[#050507]/70 p-0.5 shrink-0"
          title="Live Stereo Lissajous Phase Scope"
        >
          <canvas
            ref={scopeCanvasRef}
            width={84}
            height={48}
            className="block w-[84px] h-[48px]"
            aria-label="Live stereo Lissajous phase scope"
          />
        </div>
      </div>
    </header>
  );
}
