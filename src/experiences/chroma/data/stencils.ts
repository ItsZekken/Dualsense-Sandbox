import type { StencilContractSpec } from '../types';

/**
 * 4 High-Aesthetic Multi-Layer Vector Stencil Contracts
 * Coordinates are normalized [0..1] × [0..1] inside the centered architectural mural frame.
 */
export const STENCIL_CONTRACTS: readonly StencilContractSpec[] = [
  {
    id: 'origami-crane',
    index: '01',
    code: '01 // ORIGAMI CRANE',
    title: 'ORIGAMI CRANE',
    recommendedSurface: 'paper',
    layers: [
      {
        id: 'crane-sun',
        label: 'SOLAR DISC',
        suggestedPigmentId: 'vermilion',
        shapes: [
          { kind: 'circle', cx: 0.58, cy: 0.36, r: 0.22 },
          { kind: 'rect', x: 0.16, y: 0.78, w: 0.68, h: 0.045 },
        ],
      },
      {
        id: 'crane-shadow',
        label: 'FOLD STRUCTURE',
        suggestedPigmentId: 'charcoal',
        shapes: [
          // Lower wing + tail base
          {
            kind: 'polygon',
            points: [
              [0.24, 0.58],
              [0.54, 0.48],
              [0.44, 0.76],
              [0.18, 0.66],
            ],
          },
          // Back tail spire
          {
            kind: 'polygon',
            points: [
              [0.54, 0.48],
              [0.82, 0.24],
              [0.64, 0.62],
            ],
          },
          // Neck + head silhouette
          {
            kind: 'polygon',
            points: [
              [0.29, 0.49],
              [0.2, 0.25],
              [0.12, 0.3],
              [0.21, 0.34],
              [0.24, 0.56],
            ],
          },
        ],
      },
      {
        id: 'crane-crest',
        label: 'UPPER WING HIGHLIGHT',
        suggestedPigmentId: 'ivory',
        shapes: [
          // Prominent folded upper wing facet
          {
            kind: 'polygon',
            points: [
              [0.28, 0.52],
              [0.5, 0.16],
              [0.64, 0.46],
              [0.44, 0.57],
            ],
          },
          // Crisp wing ridge accent
          {
            kind: 'polygon',
            points: [
              [0.56, 0.51],
              [0.75, 0.33],
              [0.62, 0.58],
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'optic-monolith',
    index: '02',
    code: '02 // OPTIC MONOLITH',
    title: 'OPTIC MONOLITH',
    recommendedSurface: 'concrete',
    layers: [
      {
        id: 'monolith-portal',
        label: 'KINETIC PORTAL',
        suggestedPigmentId: 'tech-cyan',
        shapes: [
          { kind: 'ring', cx: 0.5, cy: 0.46, rOuter: 0.34, rInner: 0.24 },
          { kind: 'ring', cx: 0.5, cy: 0.46, rOuter: 0.16, rInner: 0.1 },
        ],
      },
      {
        id: 'monolith-slab',
        label: 'OBSIDIAN PILLARS',
        suggestedPigmentId: 'obsidian',
        shapes: [
          { kind: 'rect', x: 0.35, y: 0.14, w: 0.12, h: 0.72 },
          { kind: 'rect', x: 0.53, y: 0.14, w: 0.12, h: 0.72 },
          { kind: 'rect', x: 0.2, y: 0.82, w: 0.6, h: 0.05 },
        ],
      },
      {
        id: 'monolith-prism',
        label: 'SIGNAL PRISM',
        suggestedPigmentId: 'signal-yellow',
        shapes: [
          {
            kind: 'polygon',
            points: [
              [0.5, 0.27],
              [0.64, 0.53],
              [0.36, 0.53],
            ],
          },
          { kind: 'rect', x: 0.18, y: 0.44, w: 0.14, h: 0.045 },
          { kind: 'rect', x: 0.68, y: 0.44, w: 0.14, h: 0.045 },
        ],
      },
    ],
  },
  {
    id: 'soundwave-torii',
    index: '03',
    code: '03 // SOUNDWAVE TORII',
    title: 'SOUNDWAVE TORII',
    recommendedSurface: 'steel',
    layers: [
      {
        id: 'torii-indigo',
        label: 'ACOUSTIC FIELD',
        suggestedPigmentId: 'deep-indigo',
        shapes: [
          { kind: 'rect', x: 0.15, y: 0.2, w: 0.7, h: 0.62 },
        ],
      },
      {
        id: 'torii-ochre',
        label: 'HARMONIC HALO',
        suggestedPigmentId: 'ochre',
        shapes: [
          { kind: 'circle', cx: 0.5, cy: 0.42, r: 0.19 },
          // Acoustic equalizer bars
          { kind: 'rect', x: 0.21, y: 0.68, w: 0.055, h: 0.14 },
          { kind: 'rect', x: 0.31, y: 0.62, w: 0.055, h: 0.2 },
          { kind: 'rect', x: 0.635, y: 0.62, w: 0.055, h: 0.2 },
          { kind: 'rect', x: 0.735, y: 0.68, w: 0.055, h: 0.14 },
        ],
      },
      {
        id: 'torii-gate',
        label: 'CORAL TORII',
        suggestedPigmentId: 'coral',
        shapes: [
          // Top Kasagi lintel
          {
            kind: 'polygon',
            points: [
              [0.16, 0.24],
              [0.84, 0.24],
              [0.8, 0.31],
              [0.2, 0.31],
            ],
          },
          // Lower Nuki beam
          { kind: 'rect', x: 0.24, y: 0.39, w: 0.52, h: 0.055 },
          // Twin pillars
          { kind: 'rect', x: 0.31, y: 0.31, w: 0.075, h: 0.53 },
          { kind: 'rect', x: 0.615, y: 0.31, w: 0.075, h: 0.53 },
        ],
      },
      {
        id: 'torii-chalk',
        label: 'WAVE CRESTS',
        suggestedPigmentId: 'chalk-white',
        shapes: [
          { kind: 'rect', x: 0.465, y: 0.31, w: 0.07, h: 0.1 },
          { kind: 'rect', x: 0.44, y: 0.58, w: 0.12, h: 0.045 },
          { kind: 'rect', x: 0.41, y: 0.67, w: 0.18, h: 0.045 },
          { kind: 'rect', x: 0.45, y: 0.76, w: 0.1, h: 0.045 },
        ],
      },
    ],
  },
  {
    id: 'anatomy-of-noise',
    index: '04',
    code: '04 // ANATOMY OF NOISE',
    title: 'ANATOMY OF NOISE',
    recommendedSurface: 'brick',
    layers: [
      {
        id: 'noise-carbon',
        label: 'BRUTALIST GRID',
        suggestedPigmentId: 'charcoal',
        shapes: [
          { kind: 'rect', x: 0.16, y: 0.16, w: 0.3, h: 0.68 },
          { kind: 'rect', x: 0.52, y: 0.48, w: 0.32, h: 0.36 },
        ],
      },
      {
        id: 'noise-orange',
        label: 'SIGNAL SLASH',
        suggestedPigmentId: 'chrome-orange',
        shapes: [
          {
            kind: 'polygon',
            points: [
              [0.14, 0.72],
              [0.74, 0.14],
              [0.86, 0.24],
              [0.26, 0.82],
            ],
          },
          { kind: 'circle', cx: 0.7, cy: 0.28, r: 0.1 },
        ],
      },
      {
        id: 'noise-cyan',
        label: 'INTERFERENCE RINGS',
        suggestedPigmentId: 'cyan-ink',
        shapes: [
          { kind: 'arcBand', cx: 0.46, cy: 0.52, rOuter: 0.29, rInner: 0.22, startDeg: 185, endDeg: 355 },
          { kind: 'arcBand', cx: 0.54, cy: 0.48, rOuter: 0.24, rInner: 0.17, startDeg: 5, endDeg: 175 },
        ],
      },
      {
        id: 'noise-cream',
        label: 'PRINT REGISTRATION',
        suggestedPigmentId: 'ivory',
        shapes: [
          { kind: 'rect', x: 0.22, y: 0.22, w: 0.18, h: 0.055 },
          { kind: 'rect', x: 0.22, y: 0.31, w: 0.12, h: 0.045 },
          { kind: 'rect', x: 0.58, y: 0.64, w: 0.2, h: 0.05 },
          { kind: 'rect', x: 0.58, y: 0.73, w: 0.13, h: 0.045 },
        ],
      },
    ],
  },
] as const;

export function getContractByIndex(index: number): StencilContractSpec {
  const safe = ((index % STENCIL_CONTRACTS.length) + STENCIL_CONTRACTS.length) % STENCIL_CONTRACTS.length;
  return STENCIL_CONTRACTS[safe];
}
