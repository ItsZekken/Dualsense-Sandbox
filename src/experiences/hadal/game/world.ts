import {
  EXPEDITION_LOGS,
  type HydrothermalVent,
  type RelicNode,
  type Vec2,
  type WallSegment,
} from './types';

export const MIN_DEPTH_M = 4200;
export const MAX_DEPTH_M = 10920;
export const WORLD_MAX_Y = 3360; // 4200 + 3360 * 2 = 10920m

export function yToDepthMeters(y: number): number {
  const meters = MIN_DEPTH_M + y * 2;
  return Math.max(MIN_DEPTH_M, Math.min(MAX_DEPTH_M, Math.round(meters)));
}

export function bearingDegrees(fromX: number, fromY: number, toX: number, toY: number): number {
  // Compass bearing: 0° = North (-Y), 90° = East (+X), 180° = South (+Y), 270° = West (-X)
  const rad = Math.atan2(toX - fromX, -(toY - fromY));
  const deg = (rad * 180) / Math.PI;
  return ((Math.round(deg) % 360) + 360) % 360;
}

export interface TrenchWorld {
  segments: WallSegment[];
  sealSegmentIndices: number[];
  vents: HydrothermalVent[];
  relics: RelicNode[];
  patrolWaypoints: Vec2[];
  spawn: Vec2;
  sealOpen: boolean;
}

function addPolyline(
  target: WallSegment[],
  pts: Array<[number, number]>,
  kind: WallSegment['kind'],
  closed = false
): number[] {
  const indices: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    indices.push(target.length);
    target.push({
      x1: pts[i][0],
      y1: pts[i][1],
      x2: pts[i + 1][0],
      y2: pts[i + 1][1],
      kind,
    });
  }
  if (closed && pts.length > 2) {
    indices.push(target.length);
    const last = pts[pts.length - 1];
    const first = pts[0];
    target.push({
      x1: last[0],
      y1: last[1],
      x2: first[0],
      y2: first[1],
      kind,
    });
  }
  return indices;
}

export function createTrenchWorld(): TrenchWorld {
  const segments: WallSegment[] = [];

  // Left outer trench wall (4200m down to 10920m)
  addPolyline(
    segments,
    [
      [-320, -40],
      [-380, 120],
      [-340, 310],
      [-230, 490],
      [-170, 680],
      [-240, 860],
      [-145, 1020],
      [-210, 1210],
      [-370, 1410],
      [-430, 1620],
      [-390, 1810],
      [-210, 1980],
      [-360, 2170],
      [-430, 2410],
      [-330, 2610],
      [-140, 2720],
      [-125, 2940],
      [-340, 3120],
      [-410, 3310],
      [-320, 3500],
      [-120, 3600],
      [120, 3600],
    ],
    'rock'
  );

  // Right outer trench wall
  addPolyline(
    segments,
    [
      [320, -40],
      [390, 140],
      [330, 320],
      [420, 510],
      [410, 720],
      [280, 890],
      [175, 1060],
      [250, 1250],
      [165, 1450],
      [240, 1660],
      [195, 1870],
      [370, 2060],
      [440, 2320],
      [410, 2580],
      [150, 2720],
      [135, 2940],
      [340, 3120],
      [410, 3310],
      [320, 3500],
      [120, 3600],
    ],
    'rock'
  );

  // Top ceiling cap above spawn so sonar catches upper shelf
  addPolyline(
    segments,
    [
      [-320, -40],
      [-140, -90],
      [0, -105],
      [140, -90],
      [320, -40],
    ],
    'rock'
  );

  // Interior rock islands & basalt pillars (for acoustic shadows & stealth cover)
  // Pillar 1: Upper cavern basalt fin
  addPolyline(
    segments,
    [
      [-95, 360],
      [-25, 320],
      [35, 390],
      [10, 470],
      [-75, 450],
    ],
    'rock',
    true
  );

  // Pillar 2: Mid-canyon split ridge
  addPolyline(
    segments,
    [
      [-70, 1340],
      [15, 1300],
      [55, 1400],
      [-5, 1495],
      [-90, 1445],
    ],
    'rock',
    true
  );

  // Pillar 3: Basal basin twin spires
  addPolyline(
    segments,
    [
      [-185, 2240],
      [-105, 2190],
      [-70, 2290],
      [-135, 2350],
      [-210, 2310],
    ],
    'rock',
    true
  );

  addPolyline(
    segments,
    [
      [115, 2140],
      [205, 2115],
      [230, 2225],
      [145, 2275],
      [90, 2210],
    ],
    'rock',
    true
  );

  // Sunken Expedition Orpheus hull debris (distinct acoustic reflectors)
  addPolyline(
    segments,
    [
      [145, 530],
      [210, 515],
      [228, 548],
    ],
    'debris'
  );

  addPolyline(
    segments,
    [
      [-310, 1615],
      [-260, 1580],
      [-225, 1610],
    ],
    'debris'
  );

  addPolyline(
    segments,
    [
      [150, 2465],
      [215, 2445],
      [245, 2480],
    ],
    'debris'
  );

  // Acoustic Seal Gate at y = 2740 (blocks chasm until 3 Black Boxes are cracked)
  const sealSegmentIndices = addPolyline(
    segments,
    [
      [-145, 2745],
      [-45, 2758],
      [45, 2758],
      [155, 2745],
    ],
    'seal'
  );

  // Node 04: THE RESONATOR — colossal geometric 8-sided acoustic monolith at 10,920m
  const monoCx = 0;
  const monoCy = 3350;
  const monoR = 112;
  const monoPts: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    monoPts.push([monoCx + Math.cos(a) * monoR, monoCy + Math.sin(a) * monoR]);
  }
  addPolyline(segments, monoPts, 'monolith', true);

  // Hydrothermal Vents (bubble masking zones that silence engine/sonar footprint)
  const vents: HydrothermalVent[] = [
    { id: 'vent-1', x: -160, y: 240, radius: 74, strength: 0.9 },
    { id: 'vent-2', x: 115, y: 730, radius: 78, strength: 0.92 },
    { id: 'vent-3', x: -120, y: 1170, radius: 72, strength: 0.9 },
    { id: 'vent-4', x: 60, y: 1680, radius: 82, strength: 0.94 },
    { id: 'vent-5', x: -240, y: 2450, radius: 85, strength: 0.94 },
    { id: 'vent-6', x: 185, y: 2370, radius: 76, strength: 0.9 },
  ];

  // 3 Sunken Black Box Relics + Node 04 (The Resonator)
  const relics: RelicNode[] = [
    {
      id: 'orpheus-01',
      index: 0,
      code: 'ORPHEUS-BB-01',
      title: 'Acoustic Black Box 01',
      depthMeters: 5480,
      x: 240,
      y: 640,
      radius: 26,
      cracked: false,
      isResonator: false,
      pinAngles: [1.15, 3.85, 5.42],
      pinBands: [
        { min: 0.36, max: 0.56 },
        { min: 0.48, max: 0.67 },
        { min: 0.58, max: 0.76 },
      ],
      targetFreq: 0.32,
      log: EXPEDITION_LOGS[0],
    },
    {
      id: 'orpheus-02',
      index: 1,
      code: 'ORPHEUS-BB-02',
      title: 'Acoustic Black Box 02',
      depthMeters: 7610,
      x: -245,
      y: 1705,
      radius: 26,
      cracked: false,
      isResonator: false,
      pinAngles: [0.68, 2.52, 4.74],
      pinBands: [
        { min: 0.4, max: 0.58 },
        { min: 0.54, max: 0.71 },
        { min: 0.62, max: 0.78 },
      ],
      targetFreq: 0.68,
      log: EXPEDITION_LOGS[1],
    },
    {
      id: 'orpheus-03',
      index: 2,
      code: 'ORPHEUS-BB-03',
      title: 'Acoustic Black Box 03',
      depthMeters: 9340,
      x: 225,
      y: 2570,
      radius: 26,
      cracked: false,
      isResonator: false,
      pinAngles: [1.92, 4.18, 5.75, 0.42],
      pinBands: [
        { min: 0.38, max: 0.54 },
        { min: 0.5, max: 0.66 },
        { min: 0.58, max: 0.73 },
        { min: 0.65, max: 0.79 },
      ],
      targetFreq: 0.46,
      log: EXPEDITION_LOGS[2],
    },
    {
      id: 'orpheus-04',
      index: 3,
      code: 'NODE-04 // RESONATOR',
      title: 'The Resonator',
      depthMeters: 10920,
      x: 0,
      y: 3170, // docking / synchronization point just north of the monolith core
      radius: 68,
      cracked: false,
      isResonator: true,
      pinAngles: [],
      pinBands: [],
      targetFreq: 0.58,
      log: EXPEDITION_LOGS[3],
    },
  ];

  // Patrol waypoints for Anomaly-00 across the mid and lower trench
  const patrolWaypoints: Vec2[] = [
    { x: 110, y: 920 },
    { x: -135, y: 1210 },
    { x: 95, y: 1570 },
    { x: -195, y: 1840 },
    { x: 160, y: 2040 },
    { x: -120, y: 2480 },
    { x: 25, y: 1900 },
    { x: -55, y: 1020 },
  ];

  return {
    segments,
    sealSegmentIndices,
    vents,
    relics,
    patrolWaypoints,
    spawn: { x: 0, y: 120 },
    sealOpen: false,
  };
}

export interface RayHitResult {
  hit: boolean;
  dist: number;
  x: number;
  y: number;
  kind: WallSegment['kind'];
}

/**
 * Pure 2D ray-segment intersection test writing into `out` (zero GC allocation).
 */
export function castRayAgainstWorld(
  world: TrenchWorld,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  out: RayHitResult
): RayHitResult {
  out.hit = false;
  out.dist = maxDist;
  out.x = ox + dx * maxDist;
  out.y = oy + dy * maxDist;
  out.kind = 'rock';

  const segs = world.segments;
  const segCount = segs.length;

  for (let i = 0; i < segCount; i++) {
    const seg = segs[i];
    if (world.sealOpen && seg.kind === 'seal') continue;

    const sx = seg.x2 - seg.x1;
    const sy = seg.y2 - seg.y1;
    const denom = dx * sy - dy * sx;
    if (denom > -1e-7 && denom < 1e-7) continue;

    const qpx = seg.x1 - ox;
    const qpy = seg.y1 - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    if (t <= 0 || t >= out.dist) continue;

    const u = (qpx * dy - qpy * dx) / denom;
    if (u < 0 || u > 1) continue;

    out.hit = true;
    out.dist = t;
    out.x = ox + dx * t;
    out.y = oy + dy * t;
    out.kind = seg.kind;
  }

  return out;
}

export interface CircleWallCollision {
  collided: boolean;
  pushX: number;
  pushY: number;
  normalX: number;
  normalY: number;
  impactKind: WallSegment['kind'];
}

/**
 * Resolves circle vs all active world segments into `out` (zero allocations).
 */
export function resolveCircleWorldCollision(
  world: TrenchWorld,
  cx: number,
  cy: number,
  radius: number,
  out: CircleWallCollision
): CircleWallCollision {
  out.collided = false;
  out.pushX = 0;
  out.pushY = 0;
  out.normalX = 0;
  out.normalY = 0;
  out.impactKind = 'rock';

  let px = cx;
  let py = cy;
  const rSq = radius * radius;
  const segs = world.segments;

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (world.sealOpen && seg.kind === 'seal') continue;

    const abx = seg.x2 - seg.x1;
    const aby = seg.y2 - seg.y1;
    const abLenSq = abx * abx + aby * aby;
    if (abLenSq < 1e-6) continue;

    let t = ((px - seg.x1) * abx + (py - seg.y1) * aby) / abLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;

    const closestX = seg.x1 + t * abx;
    const closestY = seg.y1 + t * aby;
    const dx = px - closestX;
    const dy = py - closestY;
    const distSq = dx * dx + dy * dy;

    if (distSq < rSq) {
      const dist = Math.sqrt(distSq);
      let nx = 0;
      let ny = -1;
      if (dist > 1e-5) {
        nx = dx / dist;
        ny = dy / dist;
      } else {
        const len = Math.sqrt(abLenSq);
        nx = -aby / len;
        ny = abx / len;
      }
      const pen = radius - dist;
      px += nx * pen;
      py += ny * pen;
      out.collided = true;
      out.pushX = px - cx;
      out.pushY = py - cy;
      out.normalX = nx;
      out.normalY = ny;
      out.impactKind = seg.kind;
    }
  }

  return out;
}
