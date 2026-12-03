import { Download, Eye, EyeOff, Paintbrush } from 'lucide-react';
import type { ContractReport } from '../types';

interface ContractCompleteCardProps {
  report: ContractReport;
  hidden: boolean;
  onToggleHidden: () => void;
  onSavePng: () => void;
  onNextContract: () => void;
  onTouchUpFreewall: () => void;
}

/**
 * Non-obstructive Gallery Showcase Dock anchored along the bottom edge so the finished
 * 3D mural remains 100% unobstructed and brightly lit under the gallery spotlights.
 */
export function ContractCompleteCard({
  report,
  hidden,
  onToggleHidden,
  onSavePng,
  onNextContract,
  onTouchUpFreewall,
}: ContractCompleteCardProps) {
  const gradeColor =
    report.grade === 'S' ? '#38f2b8' : report.grade === 'A' ? '#ff5a1f' : '#facc15';

  if (hidden) {
    return (
      <div className="fixed bottom-4 right-4 z-30 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleHidden}
          className="flex items-center gap-2 px-3 py-1.5 border border-white/20 bg-[#0b0c0e]/75 backdrop-blur-md text-white/80 hover:text-white hover:border-white/45 font-mono text-[10px] tracking-[0.18em] uppercase transition-colors cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          SHOW SUMMARY [H]
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Mural Complete Gallery Summary"
      className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-4xl border border-white/15 bg-[#0b0d11]/86 backdrop-blur-md px-5 py-3.5 text-[#f1f2f5] shadow-[0_14px_40px_rgba(0,0,0,0.55)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Left: Grade + Mural Title + Compact Telemetry */}
          <div className="flex items-center gap-4">
            <div
              className="font-display text-4xl font-extrabold leading-none pr-4 border-r border-white/12"
              style={{ color: gradeColor }}
            >
              {report.grade}
            </div>

            <div>
              <div className="font-mono text-[9px] tracking-[0.24em] text-[#ff5a1f] uppercase">
                {report.contractCode} · COMPLETE
              </div>
              <div className="font-display text-lg font-bold tracking-[0.04em] uppercase leading-tight">
                {report.contractTitle}
              </div>
            </div>

            <div className="hidden md:flex items-center gap-4 pl-4 border-l border-white/12 font-mono tabular-nums">
              <div>
                <div className="text-[8px] tracking-[0.2em] text-white/45 uppercase">COV</div>
                <div className="text-xs font-bold">{Math.round(report.coveragePct)}%</div>
              </div>
              <div>
                <div className="text-[8px] tracking-[0.2em] text-white/45 uppercase">DRIP</div>
                <div className="text-xs font-bold">{Math.round(report.dripDisciplinePct)}%</div>
              </div>
              <div>
                <div className="text-[8px] tracking-[0.2em] text-white/45 uppercase">PSI</div>
                <div className="text-xs font-bold">{Math.round(report.pressureControlPct)}%</div>
              </div>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleHidden}
              title="Hide bar to admire full mural [H / ○]"
              className="flex items-center gap-1.5 px-3 py-2 border border-white/15 hover:border-white/45 text-white/75 hover:text-white font-mono text-[10px] tracking-[0.16em] uppercase transition-colors cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              ADMIRE [H]
            </button>

            <button
              type="button"
              onClick={onTouchUpFreewall}
              title="Keep this mural and paint freely on top"
              className="flex items-center gap-1.5 px-3 py-2 border border-white/15 hover:border-white/45 text-white/80 hover:text-white font-mono text-[10px] tracking-[0.16em] uppercase transition-colors cursor-pointer"
            >
              <Paintbrush className="w-3.5 h-3.5" />
              TOUCH UP
            </button>

            <button
              type="button"
              onClick={onSavePng}
              className="flex items-center gap-1.5 px-3 py-2 border border-white/25 hover:border-[#38f2b8] text-white hover:text-[#38f2b8] font-mono text-[10px] tracking-[0.16em] uppercase transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              SAVE PNG
            </button>

            <button
              type="button"
              onClick={onNextContract}
              className="px-4 py-2 bg-[#ff5a1f] text-[#0b0c0e] font-mono text-[10px] font-bold tracking-[0.18em] uppercase hover:brightness-110 transition-all whitespace-nowrap cursor-pointer"
            >
              NEXT MURAL [✕]
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
