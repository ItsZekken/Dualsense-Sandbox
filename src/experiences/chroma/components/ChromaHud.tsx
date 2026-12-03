import { Download, RotateCcw, Trash2, Volume2, VolumeX } from 'lucide-react';
import {
  NOZZLES,
  PIGMENTS,
  SURFACES,
  getNozzleById,
  getPigmentById,
  getSurfaceById,
} from '../data/palettes';
import { getContractByIndex } from '../data/stencils';
import type { ChromaHudSnapshot, ChromaMode, NozzleId, SurfaceId } from '../types';

interface ChromaHudProps {
  hud: ChromaHudSnapshot;
  onSelectMode: (mode: ChromaMode) => void;
  onSelectNozzle: (id: NozzleId) => void;
  onSelectPigment: (id: string) => void;
  onSelectSurface: (id: SurfaceId) => void;
  onNextContract: () => void;
  onPeelStencil: () => void;
  onToggleGrip: () => void;
  onRecenter: () => void;
  onUndo: () => void;
  onClear: () => void;
  onExportPng: () => void;
  onToggleMute: () => void;
}

export function ChromaHud({
  hud,
  onSelectMode,
  onSelectNozzle,
  onSelectPigment,
  onSelectSurface,
  onNextContract,
  onPeelStencil,
  onToggleGrip,
  onRecenter,
  onUndo,
  onClear,
  onExportPng,
  onToggleMute,
}: ChromaHudProps) {
  const nozzle = getNozzleById(hud.nozzleId);
  const pigment = getPigmentById(hud.pigmentId);
  const surface = getSurfaceById(hud.surfaceId);
  const contract = getContractByIndex(hud.contractIndex);
  const isPad = hud.inputSource === 'dualsense-hid' || hud.inputSource === 'gamepad';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-5">
      {/* Top Edge Minimal Telemetry Bar */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Mode + Contract / Surface */}
        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          <div className="flex border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md">
            <button
              type="button"
              onClick={() => onSelectMode('contracts')}
              className={`px-3 py-1.5 font-mono text-[10px] tracking-[0.2em] uppercase transition-colors ${
                hud.mode === 'contracts'
                  ? 'bg-[#ff5a1f] text-[#0b0c0e] font-bold'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              CONTRACTS
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('freewall')}
              className={`px-3 py-1.5 font-mono text-[10px] tracking-[0.2em] uppercase transition-colors ${
                hud.mode === 'freewall'
                  ? 'bg-[#ff5a1f] text-[#0b0c0e] font-bold'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              FREEWALL
            </button>
          </div>

          {hud.mode === 'contracts' ? (
            <button
              type="button"
              onClick={onNextContract}
              className="px-3 py-1.5 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md font-mono text-[10px] tracking-[0.18em] text-white/85 hover:border-white/40 uppercase"
            >
              {contract.code} · L{String(hud.layerIndex + 1).padStart(2, '0')}/
              {String(hud.layerTotal).padStart(2, '0')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const idx = SURFACES.findIndex((s) => s.id === hud.surfaceId);
                onSelectSurface(SURFACES[(idx + 1) % SURFACES.length].id);
              }}
              className="px-3 py-1.5 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md font-mono text-[10px] tracking-[0.18em] text-white/85 hover:border-white/40 uppercase"
            >
              {surface.label}
            </button>
          )}
        </div>

        {/* Top-Right: PSI Gauge + Grip Badge + Utility Actions */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {/* PSI Meter */}
          <div className="px-3 py-1.5 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md flex items-center gap-2.5">
            <span className="font-mono text-[9px] tracking-[0.2em] text-white/45 uppercase">
              PSI
            </span>
            <div className="w-16 h-1.5 bg-white/10 overflow-hidden">
              <div
                className="h-full origin-left transition-transform duration-75"
                style={{
                  transform: `scaleX(${(hud.psi / 100).toFixed(3)})`,
                  backgroundColor: hud.lowPressure ? '#ff3b30' : '#38f2b8',
                }}
              />
            </div>
            <span
              className={`font-mono text-[10px] font-semibold tabular-nums ${
                hud.lowPressure ? 'text-[#ff3b30] animate-pulse' : 'text-white/90'
              }`}
            >
              {Math.round(hud.psi)}%
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleGrip}
            title="Toggle CAN / STANDARD Grip [△ / G]"
            className="px-2.5 py-1.5 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md font-mono text-[10px] tracking-[0.18em] text-[#22d3ee] hover:border-[#22d3ee]/60 uppercase"
          >
            {hud.gripMode === 'CAN' ? 'CAN' : 'STD'}
          </button>

          <button
            type="button"
            onClick={onRecenter}
            title="Recenter Gyro [R1 / R]"
            className="px-2.5 py-1.5 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md font-mono text-[10px] tracking-[0.16em] text-white/70 hover:text-white uppercase"
          >
            ZERO
          </button>

          {hud.mode === 'freewall' && (
            <>
              <button
                type="button"
                onClick={onUndo}
                disabled={hud.undoCount === 0}
                title="Undo [○ / Z]"
                className="h-7 w-7 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md flex items-center justify-center text-white/70 hover:text-white disabled:opacity-30"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClear}
                title="Clear Wall"
                className="h-7 w-7 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md flex items-center justify-center text-white/70 hover:text-[#ff5a1f]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onExportPng}
            title="Save Mural PNG"
            className="h-7 w-7 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md flex items-center justify-center text-white/70 hover:text-[#38f2b8]"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title="Toggle Audio [M]"
            className="h-7 w-7 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md flex items-center justify-center text-white/70 hover:text-white"
          >
            {hud.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Top-Center Contextual Action Cue (Never blocks the mural center!) */}
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 pointer-events-none">
        {hud.lowPressure && (
          <div className="px-4 py-1.5 border border-[#ff3b30]/60 bg-[#0b0c0e]/85 backdrop-blur-md font-mono text-[10px] tracking-[0.22em] text-[#ff5a3c] uppercase">
            LOW PSI · {isPad ? 'SHAKE CAN' : 'HOLD SPACE / SHAKE MOUSE'}
          </div>
        )}
        {hud.mode === 'contracts' && hud.peelReady && (
          <div className="pointer-events-auto flex items-center gap-3 px-3.5 py-2 border border-[#38f2b8]/65 bg-[#0b0c0e]/90 backdrop-blur-md shadow-[0_10px_30px_rgba(0,0,0,0.45)]">
            <div className="flex flex-col">
              <span className="font-mono text-[9.5px] font-semibold tracking-[0.2em] text-[#38f2b8] uppercase">
                LAYER {hud.layerIndex + 1}/{hud.layerTotal} READY ({Math.round(hud.coveragePct)}%)
              </span>
              <span className="font-mono text-[8.5px] tracking-[0.14em] text-white/55 uppercase">
                {isPad
                  ? 'KEEP PAINTING · OR SLIDE TOUCHPAD → / PRESS [✕]'
                  : 'KEEP DETAILING · OR PEEL STENCIL WHEN READY'}
              </span>
            </div>
            <button
              type="button"
              onClick={onPeelStencil}
              className="px-3 py-1.5 bg-[#38f2b8] text-[#07090c] font-mono text-[10px] font-bold tracking-[0.18em] uppercase hover:brightness-110 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
            >
              {hud.peelProgress > 0.02
                ? `PEELING ${Math.round(hud.peelProgress * 100)}%`
                : isPad
                  ? 'PEEL [✕]'
                  : 'PEEL STENCIL [ENTER]'}
            </button>
          </div>
        )}
      </div>

      {/* Bottom Edge: Nozzles + Pigment Swatches + Coverage Readout */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* Nozzles */}
        <div className="flex items-center gap-1 pointer-events-auto bg-[#0b0c0e]/78 backdrop-blur-md border border-white/15 p-1">
          {NOZZLES.map((cap) => {
            const active = cap.id === hud.nozzleId;
            return (
              <button
                key={cap.id}
                type="button"
                onClick={() => onSelectNozzle(cap.id)}
                className={`px-2.5 py-1 font-mono text-[9.5px] tracking-[0.16em] uppercase transition-colors ${
                  active
                    ? 'bg-white text-[#0b0c0e] font-bold'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {cap.label}
              </button>
            );
          })}
        </div>

        {/* Pigment Swatch Rail */}
        <div className="flex items-center gap-2 pointer-events-auto bg-[#0b0c0e]/78 backdrop-blur-md border border-white/15 px-3 py-1.5">
          <div className="flex items-center gap-1.5">
            {PIGMENTS.map((p) => {
              const selected = p.id === hud.pigmentId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPigment(p.id)}
                  aria-label={p.name}
                  title={p.name}
                  className={`w-4 h-4 rounded-full transition-transform ${
                    selected ? 'scale-125 ring-2 ring-white ring-offset-1 ring-offset-[#0b0c0e]' : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: p.hex }}
                />
              );
            })}
          </div>
          <span className="hidden md:inline font-mono text-[9.5px] tracking-[0.18em] text-white/75 uppercase pl-2 border-l border-white/15">
            {pigment.name}
          </span>
        </div>

        {/* Right Readout: Layer Coverage (Contracts) or Ruler & Cap Status (Freewall) */}
        <div className="flex items-center gap-3 px-3 py-1.5 border border-white/15 bg-[#0b0c0e]/78 backdrop-blur-md font-mono text-[10px] tracking-[0.18em] uppercase">
          {hud.mode === 'contracts' ? (
            <>
              <span className="text-white/45">{hud.layerLabel}</span>
              <div className="relative w-16 h-1.5 bg-white/10 overflow-hidden">
                <div
                  className="h-full origin-left transition-transform duration-100"
                  style={{
                    transform: `scaleX(${Math.min(1, hud.coveragePct / 100).toFixed(3)})`,
                    backgroundColor: hud.peelReady ? '#38f2b8' : '#ff5a1f',
                  }}
                />
                {/* 85% ready threshold tick */}
                <div className="absolute top-0 bottom-0 left-[85%] w-px bg-white/45" />
              </div>
              <span
                className={`font-bold tabular-nums ${
                  hud.peelReady ? 'text-[#38f2b8]' : 'text-white'
                }`}
              >
                {Math.round(hud.coveragePct)}%
              </span>
            </>
          ) : (
            <>
              <span className="text-white/45">{nozzle.code}</span>
              <span className={hud.rulerActive ? 'text-[#ff5a1f] font-bold' : 'text-white/40'}>
                {hud.rulerActive ? 'RULER ON' : isPad ? 'L2+□ RULER' : 'F RULER'}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
