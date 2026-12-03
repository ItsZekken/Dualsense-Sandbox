import type { ComponentType, LazyExoticComponent, RefObject } from 'react';
import type { RGB } from '../dualsense/protocol';

export type ExperienceId = 'limen' | 'hadal' | 'slipangle' | 'chroma';

export type SensorBadgeId = 'L2/R2' | 'GYRO' | 'ACCEL' | 'TOUCH' | 'HRTF';

export interface HubLiveTelemetry {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  l2: number;
  r2: number;
  tiltX: number; // -1..1 smooth gyro/accel tilt X
  tiltY: number; // -1..1 smooth gyro/accel tilt Y
  accelMag: number;
  touchActive: boolean;
  touchX: number; // 0..1
  touchY: number; // 0..1
  // Active button highlights for on-screen prompts
  btnNav: boolean;
  btnConfirm: boolean;
  btnLab: boolean;
  btnConnect: boolean;
  btnBack: boolean;
  r2Tension: number; // 0..1 visual pull tension toward launch detent
}

export function createInitialHubTelemetry(): HubLiveTelemetry {
  return {
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    l2: 0,
    r2: 0,
    tiltX: 0,
    tiltY: 0,
    accelMag: 1,
    touchActive: false,
    touchX: 0.5,
    touchY: 0.5,
    btnNav: false,
    btnConfirm: false,
    btnLab: false,
    btnConnect: false,
    btnBack: false,
    r2Tension: 0,
  };
}

export interface HeroArtProps {
  active: boolean;
  accentHex: string;
  secondaryHex: string;
  surfaceHex: string;
  telemetryRef: RefObject<HubLiveTelemetry>;
}

export interface ExperienceProps {
  /** Called when the user exits back to the Console Hub. */
  onExitToHub?: () => void;
  /** Skip the experience's internal opening curtain/title if desired. */
  autoStart?: boolean;
}

export interface ExperienceMetadata {
  id: ExperienceId;
  index: string; // '01', '02', '03'
  code: string;
  title: string;
  tag: string; // Strictly 2-word technical label
  accentHex: string;
  secondaryHex: string;
  surfaceHex: string;
  lightbarRgb: RGB;
  sensors: readonly SensorBadgeId[];
  heroArt: ComponentType<HeroArtProps>;
  component: LazyExoticComponent<ComponentType<ExperienceProps>>;
}

export type ExperienceDefinition = ExperienceMetadata;
