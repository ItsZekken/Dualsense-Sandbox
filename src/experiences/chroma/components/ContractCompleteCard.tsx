import type { ContractReport } from '../types';

interface ContractCompleteCardProps {
  report: ContractReport;
  onSavePng: () => void;
  onNextContract: () => void;
  onOpenFreewall: () => void;
}

/**
 * Editorial Risograph / Print-House Contract Completion Sheet.
 */
export function ContractCompleteCard({
  report,
  onSavePng,
  onNextContract,
  onOpenFreewall,
}: ContractCompleteCardProps) {
  const gradeColor =
    report.grade === 'S' ? '#38f2b8' : report.grade === 'A' ? '#ff5a1f' : '#facc15';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Contract Complete"
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#0b0c0e]/82 backdrop-blur-md p-6"
    >
      <div className="w-full max-w-lg border border-white/15 bg-[#0e1014]/96 p-7 text-[#f1f2f5]">
        <div className="flex items-start justify-between border-b border-white/10 pb-5 mb-6">
          <div>
            <div className="font-mono text-[10px] tracking-[0.26em] text-[#ff5a1f] uppercase">
              {report.contractCode} · PRINTED
            </div>
            <h2 className="font-display text-3xl font-bold tracking-[0.04em] uppercase mt-1">
              {report.contractTitle}
            </h2>
          </div>
          <div
            className="font-display text-5xl font-extrabold leading-none"
            style={{ color: gradeColor }}
          >
            {report.grade}
          </div>
        </div>

        {/* Print-House Telemetry Strip */}
        <div className="grid grid-cols-3 gap-4 border-b border-white/10 pb-6 mb-6 font-mono tabular-nums">
          <div>
            <div className="text-[9px] tracking-[0.2em] text-white/45 uppercase">COVERAGE</div>
            <div className="text-xl font-bold mt-1">{Math.round(report.coveragePct)}%</div>
          </div>
          <div>
            <div className="text-[9px] tracking-[0.2em] text-white/45 uppercase">
              DRIP DISCIPLINE
            </div>
            <div className="text-xl font-bold mt-1">{Math.round(report.dripDisciplinePct)}%</div>
          </div>
          <div>
            <div className="text-[9px] tracking-[0.2em] text-white/45 uppercase">
              PSI CONTROL
            </div>
            <div className="text-xl font-bold mt-1">{Math.round(report.pressureControlPct)}%</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onNextContract}
            className="flex-1 px-4 py-3 bg-[#ff5a1f] text-[#0b0c0e] font-mono text-[11px] font-bold tracking-[0.18em] uppercase hover:brightness-110 transition-all whitespace-nowrap"
          >
            NEXT CONTRACT [✕]
          </button>
          <button
            type="button"
            onClick={onSavePng}
            className="px-4 py-3 border border-white/25 hover:border-white text-white font-mono text-[11px] tracking-[0.18em] uppercase transition-colors whitespace-nowrap"
          >
            SAVE PNG
          </button>
          <button
            type="button"
            onClick={onOpenFreewall}
            className="px-4 py-3 border border-white/15 hover:border-white/45 text-white/70 hover:text-white font-mono text-[11px] tracking-[0.18em] uppercase transition-colors whitespace-nowrap"
          >
            FREEWALL
          </button>
        </div>
      </div>
    </div>
  );
}
