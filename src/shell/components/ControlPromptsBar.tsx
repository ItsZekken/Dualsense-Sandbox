import type { RefObject } from 'react';
import type { InputModality } from '../hubNavigation';
import {
  BumperPill,
  CircleGlyph,
  CrossGlyph,
  DpadHorizGlyph,
  KeyCap,
  SquareGlyph,
  TriangleGlyph,
} from './PlayStationGlyphs';

export interface ControlPromptRefs {
  nav: RefObject<HTMLDivElement | null>;
  launch: RefObject<HTMLButtonElement | null>;
  lab: RefObject<HTMLButtonElement | null>;
  connect: RefObject<HTMLButtonElement | null>;
}

interface ControlPromptsBarProps {
  modality: InputModality;
  hidConnected: boolean;
  labOpen: boolean;
  refs: ControlPromptRefs;
  onLaunch: () => void;
  onToggleLab: () => void;
  onConnect: () => void;
}

export function ControlPromptsBar({
  modality,
  hidConnected,
  labOpen,
  refs,
  onLaunch,
  onToggleLab,
  onConnect,
}: ControlPromptsBarProps) {
  const isPad = modality === 'dualsense' || modality === 'gamepad';

  return (
    <footer className="fixed bottom-0 inset-x-0 z-30 border-t border-white/[0.08] bg-[#06070a]/65 backdrop-blur-md px-6 py-3">
      <div className="flex flex-wrap items-center justify-between gap-4 font-mono text-[10px] tracking-[0.18em] uppercase text-white/55">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {/* Select Column */}
          <div
            ref={refs.nav}
            className="flex items-center gap-2 transition-colors duration-100"
          >
            {isPad ? (
              <>
                <DpadHorizGlyph className="w-5 h-3.5" />
                <span className="text-white/25">/</span>
                <BumperPill label="L1" />
                <BumperPill label="R1" />
              </>
            ) : (
              <>
                <KeyCap label="←" />
                <KeyCap label="→" />
              </>
            )}
            <span>SELECT</span>
          </div>

          {/* Launch */}
          {!labOpen && (
            <button
              ref={refs.launch}
              type="button"
              onClick={onLaunch}
              className="flex items-center gap-2 hover:text-white transition-colors duration-100"
            >
              {isPad ? (
                <>
                  <CrossGlyph className="w-4 h-4" />
                  <span className="text-white/25">/</span>
                  <BumperPill label="R2" />
                </>
              ) : (
                <KeyCap label="ENTER" />
              )}
              <span>LAUNCH</span>
            </button>
          )}

          {/* Sensor Lab */}
          <button
            ref={refs.lab}
            type="button"
            onClick={onToggleLab}
            className="flex items-center gap-2 hover:text-white transition-colors duration-100"
          >
            {labOpen ? (
              isPad ? <CircleGlyph className="w-4 h-4" /> : <KeyCap label="ESC" />
            ) : isPad ? (
              <SquareGlyph className="w-4 h-4" />
            ) : (
              <KeyCap label="TAB" />
            )}
            <span>{labOpen ? 'CLOSE LAB' : 'SENSOR LAB'}</span>
          </button>

          {/* Pair DualSense */}
          {!hidConnected && (
            <button
              ref={refs.connect}
              type="button"
              onClick={onConnect}
              className="flex items-center gap-2 hover:text-white transition-colors duration-100"
            >
              {isPad ? <TriangleGlyph className="w-4 h-4" /> : <KeyCap label="HID" />}
              <span>PAIR</span>
            </button>
          )}
        </div>

        {/* Right subtle hardware capability stamp */}
        <div className="hidden sm:flex items-center gap-2 text-white/30 text-[9px] tracking-[0.22em]">
          <span>WEBHID</span>
          <span>·</span>
          <span>60FPS</span>
        </div>
      </div>
    </footer>
  );
}
