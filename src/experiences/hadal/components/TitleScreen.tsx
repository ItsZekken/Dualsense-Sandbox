import React from 'react';

interface TitleScreenProps {
  usbConnected: boolean;
  usbMessage: string;
  onConnectUsb: () => void;
  onLaunch: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  usbConnected,
  usbMessage,
  onConnectUsb,
  onLaunch,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col items-center justify-between px-6 py-10 pointer-events-none"
      role="region"
      aria-label="HADAL 10920 Opening Terminal"
    >
      {/* Top quiet instrument line */}
      <div className="w-full max-w-4xl flex items-center justify-between text-[11px] font-mono-tech tracking-[0.18em] text-[#38f2b8]/70 uppercase">
        <span>DSV HADAL-IV · ACOUSTIC TELEMETRY TERMINAL</span>
        <span>TRENCH DEPTH 4,200 m — 10,920 m</span>
      </div>

      {/* Center negative-space focal lockup */}
      <div className="flex flex-col items-center text-center max-w-2xl pointer-events-auto">
        {/* Bespoke inline SVG scientific CRT title emblem */}
        <svg
          viewBox="0 0 640 164"
          className="w-full max-w-[540px] h-auto mb-5"
          role="img"
          aria-label="HADAL 10920"
        >
          {/* Outer precision calibration hairlines */}
          <line x1="20" y1="22" x2="620" y2="22" stroke="#38f2b8" strokeOpacity="0.28" strokeWidth="1" />
          <line x1="20" y1="142" x2="620" y2="142" stroke="#38f2b8" strokeOpacity="0.28" strokeWidth="1" />
          {/* Corner registration brackets */}
          <path d="M20 34 V22 H34" fill="none" stroke="#38f2b8" strokeWidth="1.5" />
          <path d="M620 34 V22 H606" fill="none" stroke="#38f2b8" strokeWidth="1.5" />
          <path d="M20 130 V142 H34" fill="none" stroke="#38f2b8" strokeWidth="1.5" />
          <path d="M620 130 V142 H606" fill="none" stroke="#38f2b8" strokeWidth="1.5" />

          {/* Bathysphere sonar crosshair crest */}
          <g transform="translate(88 82)">
            <circle cx="0" cy="0" r="34" fill="none" stroke="#38f2b8" strokeOpacity="0.35" strokeWidth="1" />
            <circle cx="0" cy="0" r="22" fill="none" stroke="#38f2b8" strokeOpacity="0.7" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="6" fill="none" stroke="#38f2b8" strokeWidth="1.6" />
            <circle cx="0" cy="0" r="2" fill="#38f2b8" />
            <line x1="-42" y1="0" x2="-12" y2="0" stroke="#38f2b8" strokeOpacity="0.55" strokeWidth="1" />
            <line x1="12" y1="0" x2="42" y2="0" stroke="#38f2b8" strokeOpacity="0.55" strokeWidth="1" />
            <line x1="0" y1="-42" x2="0" y2="-12" stroke="#38f2b8" strokeOpacity="0.55" strokeWidth="1" />
            <line x1="0" y1="12" x2="0" y2="42" stroke="#38f2b8" strokeOpacity="0.55" strokeWidth="1" />
            <path d="M 16 -16 A 22.6 22.6 0 0 1 22.6 0" fill="none" stroke="#f5a623" strokeWidth="2" />
          </g>

          {/* Wordmark */}
          <text
            x="148"
            y="88"
            fill="#d6f7ec"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
            fontSize="54"
            letterSpacing="6"
          >
            HADAL
          </text>
          <text
            x="358"
            y="88"
            fill="#38f2b8"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
            fontSize="38"
            letterSpacing="3"
          >
            // 10920
          </text>

          {/* Sub-scale frequency ticks */}
          <text
            x="148"
            y="118"
            fill="#38f2b8"
            fillOpacity="0.78"
            fontFamily="JetBrains Mono, monospace"
            fontSize="10.5"
            letterSpacing="2.1"
          >
            P39 PHOSPHOR SONAR · EXPEDITION ORPHEUS RECOVERY
          </text>
        </svg>

        <p className="font-mono-tech text-xs sm:text-[13px] tracking-[0.14em] text-[#a9e8d3] uppercase leading-relaxed max-w-xl mb-8">
          HEADPHONES REQUIRED · CONNECT DUALSENSE VIA USB FOR ADAPTIVE TRIGGERS &amp; TACTILE LOCKS
        </p>

        {/* Two razor-sharp action buttons */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 w-full sm:w-auto">
          <button
            type="button"
            onClick={onConnectUsb}
            className={`px-6 py-3.5 text-xs sm:text-[13px] font-mono-tech font-semibold tracking-[0.14em] uppercase border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38f2b8] ${
              usbConnected
                ? 'border-[#38f2b8] bg-[#38f2b8]/18 text-[#38f2b8]'
                : 'border-[#38f2b8]/65 bg-[#06120e] text-[#38f2b8] hover:bg-[#38f2b8]/14'
            }`}
          >
            {usbConnected ? 'DUALSENSE USB CONNECTED' : 'CONNECT DUALSENSE (USB)'}
          </button>

          <button
            type="button"
            data-start="true"
            onClick={onLaunch}
            className="px-7 py-3.5 text-xs sm:text-[13px] font-mono-tech font-bold tracking-[0.14em] uppercase border border-[#38f2b8] bg-[#38f2b8] text-[#030605] hover:bg-[#64f7c9] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38f2b8]"
          >
            {usbConnected ? 'LAUNCH [✕]' : 'LAUNCH (GAMEPAD / KB+M)'}
          </button>
        </div>

        {usbMessage && (
          <div
            className="mt-4 font-mono-tech text-[11px] tracking-[0.12em] text-[#f5a623]"
            role="status"
          >
            {usbMessage}
          </div>
        )}
      </div>

      {/* Single flat borderless control hint line */}
      <div className="text-[11px] font-mono-tech tracking-[0.12em] text-[#7bbba5] text-center">
        WASD / Left Stick Pilot · Mouse / Gyro Hydrophone · Space / R2 Sonar Detent · Shift / L2 Silent Run · E / Cross Dock · M Archive
      </div>
    </div>
  );
};
