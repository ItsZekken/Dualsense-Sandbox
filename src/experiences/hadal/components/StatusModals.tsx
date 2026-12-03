import React from 'react';
import type { HudSnapshot } from '../game/types';

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  onResume,
  onRestart,
  onReturnTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#030605]/86 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Simulation Paused"
    >
      <div className="w-full max-w-md bg-[#050b09] border border-[#38f2b8]/50 p-6 text-center">
        <div className="font-mono-tech text-[11px] tracking-[0.2em] text-[#7bbba5] uppercase">
          DSV HADAL-IV · STANDBY
        </div>
        <h2 className="font-display text-2xl font-bold tracking-[0.14em] text-[#38f2b8] mt-1.5 uppercase">
          DIVE PAUSED
        </h2>

        <div className="grid grid-cols-3 gap-2 my-6 border-y border-[#38f2b8]/20 py-4 font-mono-tech">
          <div>
            <div className="text-[10px] text-[#7bbba5] tracking-[0.12em]">DEPTH</div>
            <div className="text-base font-bold text-[#d6f7ec] mt-1">{hud.depthMeters}m</div>
          </div>
          <div>
            <div className="text-[10px] text-[#7bbba5] tracking-[0.12em]">SIGNALS</div>
            <div className="text-base font-bold text-[#f5a623] mt-1">{hud.crackedCount}/4</div>
          </div>
          <div>
            <div className="text-[10px] text-[#7bbba5] tracking-[0.12em]">HULL</div>
            <div className="text-base font-bold text-[#38f2b8] mt-1">{hud.hull}%</div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 font-mono-tech text-xs font-bold tracking-[0.16em] uppercase bg-[#38f2b8] text-[#030605] hover:bg-[#64f7c9] cursor-pointer"
          >
            RESUME DIVE
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 font-mono-tech text-xs tracking-[0.14em] uppercase border border-[#38f2b8]/45 text-[#38f2b8] hover:bg-[#38f2b8]/12 cursor-pointer"
          >
            RESTART FROM 4,200m
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="w-full py-2.5 font-mono-tech text-xs tracking-[0.14em] uppercase border border-[#38f2b8]/25 text-[#8ec4b2] hover:border-[#38f2b8]/55 hover:text-[#d6f7ec] cursor-pointer"
          >
            RETURN TO TERMINAL
          </button>
        </div>
      </div>
    </div>
  );
};

interface OutcomeModalProps {
  hud: HudSnapshot;
  onRetryCheckpoint: () => void;
  onRestartFull: () => void;
  onOpenArchive: () => void;
}

export const OutcomeModal: React.FC<OutcomeModalProps> = ({
  hud,
  onRetryCheckpoint,
  onRestartFull,
  onOpenArchive,
}) => {
  const isVictory = hud.victory;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#030605]/88 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isVictory ? 'Abyssal Resonance Complete' : 'Pressure Hull Implosion'}
    >
      <div
        className={`w-full max-w-lg bg-[#050b09] border p-7 text-center ${
          isVictory ? 'border-[#8bf7ff]/65' : 'border-[#ff2e4c]/65'
        }`}
      >
        <div
          className={`font-mono-tech text-[11px] tracking-[0.2em] uppercase ${
            isVictory ? 'text-[#8bf7ff]' : 'text-[#ff2e4c]'
          }`}
        >
          {isVictory ? '10,920m · HARMONIC PHASE LOCKED' : 'CRITICAL BULKHEAD FAILURE'}
        </div>

        <h2
          className={`font-display text-3xl font-bold tracking-[0.1em] mt-2 uppercase ${
            isVictory ? 'text-[#e6ffff]' : 'text-[#ff2e4c]'
          }`}
        >
          {isVictory ? 'THE TRENCH ANSWERED' : 'HULL IMPLOSION'}
        </h2>

        <p className="text-sm text-[#a9e8d3] mt-3 leading-relaxed">
          {isVictory
            ? 'Node 04 synchronized across the abyssal cavity. Expedition Orpheus telemetry is preserved inside the harmonic buffer and your ascent ballast has released.'
            : `Pressure hull collapsed at ${hud.depthMeters.toLocaleString()} meters. Your black-box checkpoint at ${hud.checkpointDepth.toLocaleString()} meters remains intact.`}
        </p>

        <div className="grid grid-cols-3 gap-3 my-6 border-y border-[#38f2b8]/20 py-4 font-mono-tech">
          <div>
            <div className="text-[10px] text-[#7bbba5] tracking-[0.12em]">DIVE TIME</div>
            <div className="text-lg font-bold text-[#d6f7ec] mt-1">
              {formatElapsed(hud.elapsedSeconds)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#7bbba5] tracking-[0.12em]">SIGNALS</div>
            <div className="text-lg font-bold text-[#f5a623] mt-1">
              {hud.crackedCount} / 4
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#7bbba5] tracking-[0.12em]">
              {isVictory ? 'SONAR PINGS' : 'BREACHES'}
            </div>
            <div className="text-lg font-bold text-[#38f2b8] mt-1">
              {isVictory ? hud.pingsFired : hud.breachesSurvived}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          {!isVictory && (
            <button
              type="button"
              data-start="true"
              onClick={onRetryCheckpoint}
              className="w-full sm:w-auto px-6 py-3 font-mono-tech text-xs font-bold tracking-[0.14em] uppercase bg-[#38f2b8] text-[#030605] hover:bg-[#64f7c9] cursor-pointer whitespace-nowrap shrink-0"
            >
              RETRY CHECKPOINT ({hud.checkpointDepth}m)
            </button>
          )}

          <button
            type="button"
            data-start={isVictory ? 'true' : undefined}
            onClick={onRestartFull}
            className={`w-full sm:w-auto px-6 py-3 font-mono-tech text-xs font-bold tracking-[0.14em] uppercase cursor-pointer whitespace-nowrap shrink-0 ${
              isVictory
                ? 'bg-[#8bf7ff] text-[#030605] hover:bg-[#b5fbff]'
                : 'border border-[#38f2b8]/45 text-[#38f2b8] hover:bg-[#38f2b8]/12'
            }`}
          >
            {isVictory ? 'DIVE AGAIN' : 'NEW DIVE (4,200m)'}
          </button>

          {isVictory && (
            <button
              type="button"
              onClick={onOpenArchive}
              className="w-full sm:w-auto px-5 py-3 font-mono-tech text-xs tracking-[0.14em] uppercase border border-[#38f2b8]/50 text-[#38f2b8] hover:bg-[#38f2b8]/12 cursor-pointer whitespace-nowrap shrink-0"
            >
              READ ARCHIVE
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
