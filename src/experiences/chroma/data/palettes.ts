import type { NozzleId, NozzleSpec, PigmentSpec, SurfaceId, SurfaceSpec } from '../types';

export const PIGMENTS: readonly PigmentSpec[] = [
  { id: 'chrome-orange', name: 'CHROME 94', hex: '#ff5a1f', rgb: { r: 255, g: 90, b: 31 } },
  { id: 'vermilion', name: 'VERMILION', hex: '#e84426', rgb: { r: 232, g: 68, b: 38 } },
  { id: 'coral', name: 'CORAL INK', hex: '#ff5a3c', rgb: { r: 255, g: 90, b: 60 } },
  { id: 'signal-yellow', name: 'SIGNAL YLW', hex: '#facc15', rgb: { r: 250, g: 204, b: 21 } },
  { id: 'ochre', name: 'OCHRE', hex: '#e09f3e', rgb: { r: 224, g: 159, b: 62 } },
  { id: 'tech-cyan', name: 'TECH CYAN', hex: '#14b8d4', rgb: { r: 20, g: 184, b: 212 } },
  { id: 'cyan-ink', name: 'CYAN RISO', hex: '#22d3ee', rgb: { r: 34, g: 211, b: 238 } },
  { id: 'deep-indigo', name: 'INDIGO', hex: '#1d2b53', rgb: { r: 29, g: 43, b: 83 } },
  { id: 'charcoal', name: 'CHARCOAL', hex: '#1b1d22', rgb: { r: 27, g: 29, b: 34 } },
  { id: 'obsidian', name: 'OBSIDIAN', hex: '#12151a', rgb: { r: 18, g: 21, b: 26 } },
  { id: 'ivory', name: 'IVORY', hex: '#f1eadc', rgb: { r: 241, g: 234, b: 220 } },
  { id: 'chalk-white', name: 'CHALK WHT', hex: '#f4f1ea', rgb: { r: 244, g: 241, b: 234 } },
] as const;

export function getPigmentById(id: string): PigmentSpec {
  return PIGMENTS.find((p) => p.id === id) ?? PIGMENTS[0];
}

export const NOZZLES: readonly NozzleSpec[] = [
  {
    id: 'skinny',
    code: '01 SKINNY',
    label: 'SKINNY',
    baseRadiusPx: 14,
    aspectRatio: 1.0,
    density: 26,
    hardness: 0.78,
    psiDrainRate: 4.5,
    dripFactor: 0.72,
    hissCenterHz: 5400,
    hissQ: 1.9,
  },
  {
    id: 'soft',
    code: '02 SOFT',
    label: 'SOFT',
    baseRadiusPx: 30,
    aspectRatio: 1.0,
    density: 42,
    hardness: 0.38,
    psiDrainRate: 6.8,
    dripFactor: 0.88,
    hissCenterHz: 3600,
    hissQ: 1.1,
  },
  {
    id: 'fat',
    code: '03 FAT',
    label: 'FAT',
    baseRadiusPx: 54,
    aspectRatio: 1.0,
    density: 74,
    hardness: 0.56,
    psiDrainRate: 11.5,
    dripFactor: 1.38,
    hissCenterHz: 2450,
    hissQ: 0.85,
  },
  {
    id: 'chisel',
    code: '04 CHISEL',
    label: 'CHISEL',
    baseRadiusPx: 42,
    aspectRatio: 0.22,
    density: 54,
    hardness: 0.74,
    psiDrainRate: 8.2,
    dripFactor: 1.12,
    hissCenterHz: 4200,
    hissQ: 1.45,
  },
] as const;

export function getNozzleById(id: NozzleId): NozzleSpec {
  return NOZZLES.find((n) => n.id === id) ?? NOZZLES[0];
}

export const SURFACES: readonly SurfaceSpec[] = [
  {
    id: 'concrete',
    code: '01 RAW CONCRETE',
    label: 'RAW CONCRETE',
    baseHex: '#25272b',
    grainStrength: 0.42,
    absorbency: 0.58,
  },
  {
    id: 'brick',
    code: '02 WEATHERED BRICK',
    label: 'WEATHERED BRICK',
    baseHex: '#3a2621',
    grainStrength: 0.62,
    absorbency: 0.52,
  },
  {
    id: 'steel',
    code: '03 SUBWAY STEEL',
    label: 'SUBWAY STEEL',
    baseHex: '#1f252c',
    grainStrength: 0.24,
    absorbency: 0.28, // slick metal drips much more readily!
  },
  {
    id: 'paper',
    code: '04 ARCHIVAL PAPER',
    label: 'ARCHIVAL PAPER',
    baseHex: '#e6e0d3',
    grainStrength: 0.34,
    absorbency: 0.86, // absorbent archival stock resists drips
  },
] as const;

export function getSurfaceById(id: SurfaceId): SurfaceSpec {
  return SURFACES.find((s) => s.id === id) ?? SURFACES[0];
}
