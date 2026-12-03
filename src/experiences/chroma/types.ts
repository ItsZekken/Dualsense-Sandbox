import type { RGB } from '@shared/dualsense';

export type ChromaMode = 'contracts' | 'freewall';

export type GripMode = 'CAN' | 'STANDARD';

export type NozzleId = 'skinny' | 'soft' | 'fat' | 'chisel';

export type SurfaceId = 'concrete' | 'brick' | 'steel' | 'paper';

export type ChromaInputSource = 'dualsense-hid' | 'gamepad' | 'kbm';

export interface PigmentSpec {
  id: string;
  name: string;
  hex: string;
  rgb: RGB;
}

export interface NozzleSpec {
  id: NozzleId;
  code: string; // '01 SKINNY', etc.
  label: string;
  baseRadiusPx: number;
  aspectRatio: number; // 1 for round, ~0.24 for flat calligraphic chisel
  density: number; // particles per stroke step
  hardness: number; // 0..1 core opacity vs soft overspray
  psiDrainRate: number; // PSI drained per second at full R2
  dripFactor: number; // multiplier on wetness accumulation
  hissCenterHz: number;
  hissQ: number;
}

export interface SurfaceSpec {
  id: SurfaceId;
  code: string;
  label: string;
  baseHex: string;
  grainStrength: number; // how much heightmap modulates paint catch
  absorbency: number; // higher = dries faster, resists drips (paper > concrete > brick > steel)
}

export type StencilShape =
  | { kind: 'polygon'; points: readonly [number, number][] }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; rotateDeg?: number }
  | { kind: 'circle'; cx: number; cy: number; r: number }
  | { kind: 'ring'; cx: number; cy: number; rOuter: number; rInner: number }
  | { kind: 'arcBand'; cx: number; cy: number; rOuter: number; rInner: number; startDeg: number; endDeg: number };

export interface StencilLayerSpec {
  id: string;
  label: string;
  suggestedPigmentId: string;
  shapes: readonly StencilShape[];
}

export interface StencilContractSpec {
  id: string;
  index: string; // '01'..'04'
  code: string;
  title: string;
  recommendedSurface: SurfaceId;
  layers: readonly StencilLayerSpec[];
}

export interface ContractReport {
  contractId: string;
  contractCode: string;
  contractTitle: string;
  coveragePct: number; // 0..100
  dripDisciplinePct: number; // 0..100
  pressureControlPct: number; // 0..100
  grade: 'S' | 'A' | 'B';
  layerCount: number;
}

export interface ChromaHudSnapshot {
  mode: ChromaMode;
  gripMode: GripMode;
  gripReady: boolean;
  inputSource: ChromaInputSource;
  psi: number; // 0..100
  lowPressure: boolean;
  nozzleId: NozzleId;
  pigmentId: string;
  surfaceId: SurfaceId;
  contractIndex: number;
  layerIndex: number;
  layerTotal: number;
  layerLabel: string;
  coveragePct: number; // 0..100
  peelReady: boolean;
  peelProgress: number; // 0..1
  rulerActive: boolean;
  undoCount: number;
  activeDrips: number;
  muted: boolean;
}
