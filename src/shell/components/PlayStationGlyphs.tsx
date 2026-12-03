import type { SensorBadgeId } from '@shared/experiences';

interface GlyphProps {
  className?: string;
}

export function CrossGlyph({ className = 'w-4 h-4' }: GlyphProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M6.8 6.8L13.2 13.2M13.2 6.8L6.8 13.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function CircleGlyph({ className = 'w-4 h-4' }: GlyphProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      <circle cx="10" cy="10" r="4" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function SquareGlyph({ className = 'w-4 h-4' }: GlyphProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      <rect x="6.5" y="6.5" width="7" height="7" rx="0.6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function TriangleGlyph({ className = 'w-4 h-4' }: GlyphProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M10 6L14 13H6L10 6Z" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" />
    </svg>
  );
}

export function DpadHorizGlyph({ className = 'w-5 h-4' }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 18" fill="none" className={className} aria-hidden="true">
      <path d="M9 5L4 9L9 13V5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M15 5L20 9L15 13V5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function BumperPill({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center justify-center h-[18px] px-1.5 rounded-[3px] border border-current/45 font-mono text-[9px] font-medium tracking-[0.06em] leading-none">
      {label}
    </span>
  );
}

export function KeyCap({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center justify-center h-[18px] min-w-[20px] px-1.5 rounded-[2px] border border-current/35 bg-white/[0.03] font-mono text-[9px] font-medium tracking-[0.06em] leading-none">
      {label}
    </span>
  );
}

export function SensorMicroIcon({ sensor }: { sensor: SensorBadgeId }) {
  switch (sensor) {
    case 'L2/R2':
      return (
        <svg viewBox="0 0 14 14" fill="none" className="w-3 h-3" aria-hidden="true">
          <path d="M3 3.5H9.5C10.6 3.5 11.5 4.4 11.5 5.5V10.5H5.5L3 3.5Z" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" />
          <path d="M5.5 7H9" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      );
    case 'GYRO':
      return (
        <svg viewBox="0 0 14 14" fill="none" className="w-3 h-3" aria-hidden="true">
          <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.1" />
          <ellipse cx="7" cy="7" rx="5" ry="2.1" stroke="currentColor" strokeWidth="1.05" />
          <circle cx="7" cy="7" r="1" fill="currentColor" />
        </svg>
      );
    case 'ACCEL':
      return (
        <svg viewBox="0 0 14 14" fill="none" className="w-3 h-3" aria-hidden="true">
          <path d="M7 2V12M4.5 4.5L7 2L9.5 4.5M4.5 9.5L7 12L9.5 9.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'TOUCH':
      return (
        <svg viewBox="0 0 14 14" fill="none" className="w-3 h-3" aria-hidden="true">
          <rect x="2" y="3.2" width="10" height="7.6" rx="1.2" stroke="currentColor" strokeWidth="1.15" />
          <circle cx="7" cy="7" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'HRTF':
      return (
        <svg viewBox="0 0 14 14" fill="none" className="w-3 h-3" aria-hidden="true">
          <path d="M2.5 8.5V6.5C2.5 4 4.5 2 7 2C9.5 2 11.5 4 11.5 6.5V8.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
          <rect x="2" y="7.5" width="2" height="3.8" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
          <rect x="10" y="7.5" width="2" height="3.8" rx="0.8" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      );
  }
}
