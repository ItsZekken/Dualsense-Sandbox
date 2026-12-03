import React, { useState } from 'react';
import { EXPEDITION_LOGS } from '../game/types';

interface ArchiveModalProps {
  unlockedLogIds: string[];
  latestLogId: string | null;
  volume: number;
  muted: boolean;
  usbConnected: boolean;
  usbDeviceName: string;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onConnectUsb: () => void;
  onClose: () => void;
}

export const ArchiveModal: React.FC<ArchiveModalProps> = ({
  unlockedLogIds,
  latestLogId,
  volume,
  muted,
  usbConnected,
  usbDeviceName,
  onVolumeChange,
  onToggleMute,
  onConnectUsb,
  onClose,
}) => {
  const defaultSelected =
    latestLogId && unlockedLogIds.includes(latestLogId)
      ? latestLogId
      : unlockedLogIds[unlockedLogIds.length - 1] || EXPEDITION_LOGS[0].id;

  const [selectedId, setSelectedId] = useState<string>(defaultSelected);
  const selectedLog =
    EXPEDITION_LOGS.find((l) => l.id === selectedId) || EXPEDITION_LOGS[0];
  const isUnlocked = unlockedLogIds.includes(selectedLog.id);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#030605]/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Expedition Orpheus Signal Archive"
    >
      <div className="w-full max-w-3xl bg-[#050b09] border border-[#38f2b8]/45 text-[#d6f7ec] flex flex-col max-h-[86vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#38f2b8]/25">
          <div>
            <h2 className="font-display text-base font-bold tracking-[0.16em] text-[#38f2b8] uppercase">
              SIGNAL ARCHIVE · EXPEDITION ORPHEUS
            </h2>
            <p className="font-mono-tech text-[11px] text-[#7bbba5] mt-0.5">
              DECODED {unlockedLogIds.length} OF {EXPEDITION_LOGS.length} TELEMETRY RECORDERS
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-mono-tech tracking-[0.12em] uppercase border border-[#38f2b8]/45 text-[#38f2b8] hover:bg-[#38f2b8]/14 cursor-pointer whitespace-nowrap shrink-0"
          >
            CLOSE [M]
          </button>
        </div>

        {/* Body: Log list + Reader */}
        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0">
          {/* Left selector list */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[#38f2b8]/20 p-3 flex flex-col gap-1.5 overflow-y-auto">
            {EXPEDITION_LOGS.map((log, idx) => {
              const open = unlockedLogIds.includes(log.id);
              const active = log.id === selectedId;
              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setSelectedId(log.id)}
                  className={`text-left px-3 py-2.5 border transition-colors cursor-pointer ${
                    active
                      ? 'border-[#38f2b8] bg-[#38f2b8]/12 text-[#d6f7ec]'
                      : 'border-transparent hover:border-[#38f2b8]/30 text-[#8ec4b2]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono-tech text-[10px] tracking-[0.12em]">
                    <span className={open ? 'text-[#f5a623]' : 'text-[#557a6d]'}>
                      0{idx + 1} · {log.code}
                    </span>
                    <span className={open ? 'text-[#38f2b8]' : 'text-[#557a6d]'}>
                      {open ? 'DECODED' : 'LOCKED'}
                    </span>
                  </div>
                  <div className="font-display text-xs font-semibold mt-1 truncate">
                    {open ? log.title : `SIGNAL UNRECOVERED (${log.depth})`}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right telemetry reader */}
          <div className="md:col-span-8 p-5 overflow-y-auto">
            {isUnlocked ? (
              <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tech text-[11px] text-[#f5a623] tracking-[0.1em]">
                  <span>{selectedLog.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedLog.depth}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedLog.timestamp}</span>
                </div>
                <h3 className="font-display text-xl font-bold text-[#e6fff7] mt-2">
                  {selectedLog.title}
                </h3>
                <div className="font-mono-tech text-[11px] text-[#7bbba5] mt-1 pb-3 border-b border-[#38f2b8]/20">
                  {selectedLog.vessel}
                </div>
                <div className="space-y-3.5 mt-4 text-sm leading-relaxed text-[#c9ece0]">
                  {selectedLog.body.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
                <div className="mt-5 pt-3 border-t border-[#38f2b8]/20 font-mono-tech text-[11px] tracking-[0.1em] text-[#38f2b8]">
                  {selectedLog.acousticNote}
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center py-10">
                <p className="font-mono-tech text-xs tracking-[0.16em] text-[#f5a623] uppercase">
                  ENCRYPTED MAGNETIC TAPE · {selectedLog.depth}
                </p>
                <p className="text-sm text-[#8ec4b2] max-w-sm mt-2 leading-relaxed">
                  Locate {selectedLog.code} using your directional hydrophone and active sonar, dock with the hull clamp, and crack its mechanical vault to decrypt this log.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer: Volume & USB HID Hardware Status */}
        <div className="px-5 py-3 border-t border-[#38f2b8]/25 flex flex-wrap items-center justify-between gap-4 bg-[#030806]">
          <div className="flex items-center gap-3">
            <label
              htmlFor="hadal-volume"
              className="font-mono-tech text-[11px] tracking-[0.12em] text-[#7bbba5] uppercase"
            >
              HYDROPHONE GAIN
            </label>
            <input
              id="hadal-volume"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              className="w-28 accent-[#38f2b8] cursor-pointer"
            />
            <button
              type="button"
              onClick={onToggleMute}
              className="px-2.5 py-1 border border-[#38f2b8]/35 font-mono-tech text-[10px] tracking-[0.12em] text-[#d6f7ec] hover:border-[#38f2b8] cursor-pointer"
            >
              {muted ? 'MUTED' : `${Math.round(volume * 100)}%`}
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono-tech text-[11px] text-[#8ec4b2]">
              {usbConnected ? `USB HID · ${usbDeviceName}` : 'USB HID · DISCONNECTED'}
            </span>
            <button
              type="button"
              onClick={onConnectUsb}
              className="px-3 py-1.5 border border-[#38f2b8]/55 font-mono-tech text-[10px] tracking-[0.12em] uppercase text-[#38f2b8] hover:bg-[#38f2b8]/14 cursor-pointer whitespace-nowrap shrink-0"
            >
              {usbConnected ? 'RE-PAIR DUALSENSE' : 'CONNECT DUALSENSE'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
