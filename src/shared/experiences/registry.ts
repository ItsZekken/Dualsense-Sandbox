import { lazy } from 'react';
import {
  ChromaHeroArt,
  HadalHeroArt,
  LimenHeroArt,
  SlipangleHeroArt,
} from '@shell/art';
import type { ExperienceId, ExperienceMetadata } from './types';

export const EXPERIENCES: readonly ExperienceMetadata[] = [
  {
    id: 'limen',
    index: '01',
    code: '01 // LIMEN',
    title: 'LIMEN',
    tag: 'BINAURAL SYNTH',
    accentHex: '#e6c387',
    secondaryHex: '#a796ff',
    surfaceHex: '#050507',
    lightbarRgb: { r: 224, g: 186, b: 122 },
    sensors: ['L2/R2', 'GYRO', 'TOUCH', 'HRTF'],
    heroArt: LimenHeroArt,
    component: lazy(() => import('@experiences/limen')),
  },
  {
    id: 'hadal',
    index: '02',
    code: '02 // HADAL',
    title: 'HADAL // 10920',
    tag: 'SONAR SURVIVAL',
    accentHex: '#38f2b8',
    secondaryHex: '#f5a623',
    surfaceHex: '#030605',
    lightbarRgb: { r: 24, g: 210, b: 156 },
    sensors: ['L2/R2', 'GYRO', 'TOUCH', 'HRTF'],
    heroArt: HadalHeroArt,
    component: lazy(() => import('@experiences/hadal')),
  },
  {
    id: 'slipangle',
    index: '03',
    code: '03 // SLIPANGLE',
    title: 'SLIPANGLE // 01',
    tag: 'TRACTION PHYSICS',
    accentHex: '#e03424',
    secondaryHex: '#f2ede4',
    surfaceHex: '#0d0e11',
    lightbarRgb: { r: 235, g: 48, b: 32 },
    sensors: ['L2/R2', 'GYRO', 'TOUCH', 'HRTF'],
    heroArt: SlipangleHeroArt,
    component: lazy(() => import('@experiences/slipangle')),
  },
  {
    id: 'chroma',
    index: '04',
    code: '04 // CHROMA',
    title: 'CHROMA // 94',
    tag: 'GYRO AEROSOL',
    accentHex: '#ff5a1f',
    secondaryHex: '#22d3ee',
    surfaceHex: '#0b0c0e',
    lightbarRgb: { r: 255, g: 90, b: 31 },
    sensors: ['GYRO', 'ACCEL', 'L2/R2', 'TOUCH'],
    heroArt: ChromaHeroArt,
    component: lazy(() => import('@experiences/chroma')),
  },
] as const;

export function getExperienceById(id: ExperienceId): ExperienceMetadata {
  return EXPERIENCES.find((exp) => exp.id === id) ?? EXPERIENCES[0];
}
