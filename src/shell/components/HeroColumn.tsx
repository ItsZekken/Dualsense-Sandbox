import type { RefObject } from 'react';
import type { ExperienceMetadata, HubLiveTelemetry } from '@shared/experiences';
import { SensorMicroIcon } from './PlayStationGlyphs';

interface HeroColumnProps {
  experience: ExperienceMetadata;
  active: boolean;
  launching: boolean;
  isLast: boolean;
  telemetryRef: RefObject<HubLiveTelemetry>;
  tensionLayerRef?: RefObject<HTMLDivElement | null>;
  r2BarRef?: RefObject<HTMLDivElement | null>;
  onHover: () => void;
  onSelect: () => void;
}

export function HeroColumn({
  experience,
  active,
  launching,
  isLast,
  telemetryRef,
  tensionLayerRef,
  r2BarRef,
  onHover,
  onSelect,
}: HeroColumnProps) {
  const Art = experience.heroArt;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={active}
      aria-label={`${experience.index} ${experience.title} — ${experience.tag}`}
      onPointerEnter={onHover}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          onSelect();
        }
      }}
      style={{
        flexGrow: launching ? 6 : active ? 1.55 : 0.82,
        flexBasis: 0,
        transition:
          'flex-grow 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease, border-color 300ms ease',
      }}
      className={`group relative h-full min-w-0 overflow-hidden cursor-pointer select-none outline-none ${
        !isLast ? 'border-r border-white/[0.08]' : ''
      }`}
    >
      {/* Procedural Hero Art Canvas (scales slightly under R2 pull tension when focused) */}
      <div
        ref={active ? tensionLayerRef : undefined}
        className="absolute inset-0 will-change-transform"
        style={{
          opacity: active ? 1 : 0.56,
          transition: 'opacity 360ms ease',
        }}
      >
        <Art
          active={active}
          accentHex={experience.accentHex}
          secondaryHex={experience.secondaryHex}
          surfaceHex={experience.surfaceHex}
          telemetryRef={telemetryRef}
        />
      </div>

      {/* Architectural vertical vignette for ultra-clean text contrast */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: active
            ? 'linear-gradient(180deg, rgba(6,7,10,0.45) 0%, rgba(6,7,10,0.04) 36%, rgba(6,7,10,0.18) 65%, rgba(6,7,10,0.84) 100%)'
            : 'linear-gradient(180deg, rgba(6,7,10,0.65) 0%, rgba(6,7,10,0.34) 45%, rgba(6,7,10,0.88) 100%)',
        }}
      />

      {/* Focused luminous 1px hairline accent frame */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none transition-opacity duration-300"
        style={{
          opacity: active ? 1 : 0,
          boxShadow: `inset 0 0 0 1px ${experience.accentHex}55`,
        }}
      />

      {/* Top accent hairline indicator */}
      <div
        aria-hidden="true"
        className="absolute top-0 inset-x-0 h-[1.5px] pointer-events-none transition-opacity duration-300"
        style={{
          opacity: active ? 0.95 : 0,
          background: `linear-gradient(90deg, transparent, ${experience.accentHex}, transparent)`,
        }}
      />

      {/* Minimalist Architectural Content Overlay (Zero Paragraphs) */}
      <div className="relative z-10 h-full flex flex-col justify-between px-4 sm:px-6 lg:px-7 pt-20 pb-20 pointer-events-none">
        {/* Top Row: Index Number Only */}
        <div className="flex items-center justify-between">
          <span
            className="font-mono text-xs tracking-[0.28em] tabular-nums transition-colors duration-300"
            style={{
              color: active ? experience.accentHex : 'rgba(255,255,255,0.34)',
            }}
          >
            {experience.index}
          </span>
          <span
            className="w-6 h-[1px] transition-all duration-300"
            style={{
              backgroundColor: active ? experience.accentHex : 'rgba(255,255,255,0.12)',
              opacity: active ? 0.85 : 0.4,
            }}
          />
        </div>

        {/* Bottom Lockup: Title + 2-Word Tag + Sensor Micro-Chips */}
        <div
          className="transition-transform duration-300 min-w-0"
          style={{
            transform: active ? 'translateY(0px)' : 'translateY(6px)',
          }}
        >
          <div
            className="font-mono text-[9px] sm:text-[10px] tracking-[0.24em] uppercase mb-2 truncate transition-colors duration-300"
            style={{
              color: active ? experience.accentHex : 'rgba(255,255,255,0.42)',
            }}
          >
            {experience.tag}
          </div>

          <h2
            className="font-display text-xl sm:text-2xl lg:text-3xl font-bold tracking-[0.05em] uppercase leading-tight break-words transition-colors duration-300"
            style={{
              color: active ? '#f4f6fa' : 'rgba(255,255,255,0.58)',
            }}
          >
            {experience.title}
          </h2>

          {/* Sensor Capability Micro-Chips */}
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            {experience.sensors.map((sensor) => (
              <span
                key={sensor}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 border font-mono text-[8.5px] sm:text-[9px] tracking-[0.14em] uppercase transition-colors duration-300 whitespace-nowrap"
                style={{
                  borderColor: active ? `${experience.accentHex}44` : 'rgba(255,255,255,0.10)',
                  backgroundColor: active ? 'rgba(6,7,10,0.58)' : 'rgba(6,7,10,0.36)',
                  color: active ? 'rgba(244,246,250,0.88)' : 'rgba(255,255,255,0.38)',
                }}
              >
                <SensorMicroIcon sensor={sensor} />
                <span>{sensor}</span>
              </span>
            ))}
          </div>

          {/* R2 Detent Pull Tension Hairline (only visible on active column while pulling R2) */}
          {active && (
            <div className="mt-5 h-[2px] w-full bg-white/[0.08] overflow-hidden">
              <div
                ref={r2BarRef}
                className="h-full w-full origin-left will-change-transform"
                style={{
                  transform: 'scaleX(0)',
                  backgroundColor: experience.accentHex,
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
