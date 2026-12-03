import { Volume2, VolumeX } from 'lucide-react';
import type { HidTransport } from '@shared/dualsense';

interface TopBarProps {
  hidConnected: boolean;
  transport: HidTransport | null;
  gamepadConnected: boolean;
  connecting: boolean;
  muted: boolean;
  accentHex: string;
  onConnect: () => void;
  onToggleMute: () => void;
}

export function TopBar({
  hidConnected,
  transport,
  gamepadConnected,
  connecting,
  muted,
  accentHex,
  onConnect,
  onToggleMute,
}: TopBarProps) {
  const pillLabel = connecting
    ? 'PAIRING...'
    : hidConnected
      ? transport === 'bluetooth'
        ? 'BT HID'
        : 'USB HID'
      : gamepadConnected
        ? 'GAMEPAD'
        : 'CONNECT DUALSENSE';

  const ledColor = hidConnected
    ? '#38f2b8'
    : gamepadConnected
      ? '#f5a623'
      : 'rgba(255,255,255,0.28)';

  return (
    <header className="fixed top-0 inset-x-0 z-30 flex items-center justify-between px-6 py-5 pointer-events-none">
      {/* Left: Architectural Wordmark */}
      <div className="flex items-center gap-3 pointer-events-auto">
        <span
          className="w-1.5 h-1.5 rounded-full transition-colors duration-300"
          style={{
            backgroundColor: accentHex,
            boxShadow: `0 0 10px ${accentHex}`,
          }}
          aria-hidden="true"
        />
        <span className="font-mono text-[11px] font-medium tracking-[0.28em] text-white/85 uppercase">
          DUALSENSE <span className="text-white/35">//</span> SANDBOX
        </span>
      </div>

      {/* Right: Single Controller Status Pill + Mute Toggle */}
      <div className="flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={onConnect}
          disabled={connecting}
          aria-label={hidConnected ? 'DualSense HID connected' : 'Connect DualSense controller'}
          className="h-8 px-3.5 rounded-full border border-white/15 bg-[#06070a]/60 backdrop-blur-md hover:border-white/35 hover:bg-white/[0.07] transition-all flex items-center gap-2.5 font-mono text-[10px] tracking-[0.2em] text-white/85 uppercase disabled:opacity-50"
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              backgroundColor: ledColor,
              boxShadow: hidConnected || gamepadConnected ? `0 0 8px ${ledColor}` : 'none',
            }}
          />
          <span className="whitespace-nowrap">{pillLabel}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute Hub UI audio' : 'Mute Hub UI audio'}
          title={muted ? 'Audio OFF [M]' : 'Audio ON [M]'}
          className="h-8 w-8 rounded-full border border-white/15 bg-[#06070a]/60 backdrop-blur-md hover:border-white/35 hover:bg-white/[0.07] transition-all flex items-center justify-center text-white/70 hover:text-white"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </header>
  );
}
