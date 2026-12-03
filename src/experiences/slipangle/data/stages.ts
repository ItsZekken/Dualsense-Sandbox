import type {
  CurbStrip,
  PuddlePatch,
  SlalomGate,
  StageDefinition,
  StageId,
  SurfaceQueryResult,
  SurfaceType,
  TrackPoint,
  TunnelSegment,
  Vec2,
  WheelSample,
  ZoneCircle,
  ZoneRect,
} from '../types/motorsport';

export const SURFACE_GRIP: Record<SurfaceType, number> = {
  tarmac: 1.0,
  curb: 0.94,
  gravel: 0.66,
  wet: 0.74,
  puddle: 0.34,
  wood: 0.78,
  tunnel: 0.98,
};

export const SURFACE_DRAG: Record<SurfaceType, number> = {
  tarmac: 0.0,
  curb: 0.05,
  gravel: 0.28,
  wet: 0.08,
  puddle: 0.62,
  wood: 0.06,
  tunnel: 0.0,
};

interface ControlNode {
  x: number;
  y: number;
  width?: number;
  surface?: SurfaceType;
  tunnel?: boolean;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function buildClosedTrack(
  nodes: ControlNode[],
  samplesPerSegment: number,
  defaultWidth: number,
  baseSurface: SurfaceType,
  enableApexCurbs: boolean
): { points: TrackPoint[]; totalLength: number; tunnels: TunnelSegment[] } {
  const n = nodes.length;
  const raw: {
    x: number;
    y: number;
    width: number;
    surface: SurfaceType;
    inTunnel: boolean;
  }[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = nodes[(i - 1 + n) % n];
    const p1 = nodes[i];
    const p2 = nodes[(i + 1) % n];
    const p3 = nodes[(i + 2) % n];
    const w1 = p1.width ?? defaultWidth;
    const w2 = p2.width ?? defaultWidth;

    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t);
      const width = w1 + (w2 - w1) * t;
      const surface = t < 0.5 ? (p1.surface ?? baseSurface) : (p2.surface ?? baseSurface);
      const inTunnel = Boolean(p1.tunnel && p2.tunnel);
      raw.push({ x, y, width, surface, inTunnel });
    }
  }

  const m = raw.length;
  const points: TrackPoint[] = [];
  let accumDist = 0;

  for (let i = 0; i < m; i++) {
    const prev = raw[(i - 1 + m) % m];
    const curr = raw[i];
    const next = raw[(i + 1) % m];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty; // right-hand normal in canvas coords (+x right, +y down)
    const ny = tx;

    if (i > 0) {
      accumDist += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    }

    // Estimate signed curvature to auto-place apex curbs on corners
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const segLen = Math.hypot(v1x, v1y) + Math.hypot(v2x, v2y) || 1;
    const cross = (v1x * v2y - v1y * v2x) / (segLen * segLen);

    let curbLeft = false;
    let curbRight = false;
    if (enableApexCurbs && curr.surface !== 'wood' && !curr.inTunnel) {
      // Right turn (cross > 0 in canvas y-down): apex is on right, exit curb on left
      if (cross > 0.0024) curbRight = true;
      if (cross < -0.0024) curbLeft = true;
    }

    points.push({
      x: curr.x,
      y: curr.y,
      tx,
      ty,
      nx,
      ny,
      width: curr.width,
      surface: curr.inTunnel ? 'tunnel' : curr.surface,
      curbLeft,
      curbRight,
      inTunnel: curr.inTunnel,
      distFromStart: accumDist,
    });
  }

  // Smoothly expand curbs by 2 points on either side for clean continuous strips
  if (enableApexCurbs) {
    const origL = points.map((p) => p.curbLeft);
    const origR = points.map((p) => p.curbRight);
    for (let i = 0; i < m; i++) {
      if (origL[(i - 1 + m) % m] || origL[(i + 1) % m]) {
        if (points[i].surface !== 'wood' && !points[i].inTunnel) points[i].curbLeft = true;
      }
      if (origR[(i - 1 + m) % m] || origR[(i + 1) % m]) {
        if (points[i].surface !== 'wood' && !points[i].inTunnel) points[i].curbRight = true;
      }
    }
  }

  // Extract contiguous tunnel segments for roof rendering
  const tunnels: TunnelSegment[] = [];
  let inSeg = false;
  let startIdx = 0;
  for (let i = 0; i < m; i++) {
    if (points[i].inTunnel && !inSeg) {
      inSeg = true;
      startIdx = i;
    } else if (!points[i].inTunnel && inSeg) {
      inSeg = false;
      tunnels.push({ startIdx, endIdx: i - 1 });
    }
  }
  if (inSeg) {
    tunnels.push({ startIdx, endIdx: m - 1 });
  }

  const last = points[m - 1];
  const first = points[0];
  const totalLength = accumDist + Math.hypot(first.x - last.x, first.y - last.y);

  return { points, totalLength, tunnels };
}

function buildOrganicContour(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  steps = 40
): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wobble =
      1 +
      0.11 * Math.sin(a * 3 + seed) +
      0.07 * Math.cos(a * 5 - seed * 1.4);
    pts.push({
      x: cx + Math.cos(a) * rx * wobble,
      y: cy + Math.sin(a) * ry * wobble,
    });
  }
  return pts;
}

function createProvingGround(): StageDefinition {
  const worldWidth = 3400;
  const worldHeight = 2400;

  const zones: ZoneRect[] = [
    {
      id: 'gravel-pit',
      label: 'ZONE B // GRAVEL RALLY PIT',
      sublabel: 'LOOSE AGGREGATE · μ 0.66',
      x: 220,
      y: 220,
      w: 840,
      h: 700,
      surface: 'gravel',
    },
    {
      id: 'cobble-corridor',
      label: 'ZONE C // WOOD PLANK & RUMBLE CORRIDOR',
      sublabel: 'RESONANT DECKING + ASYMMETRIC CURBS · μ 0.78',
      x: 1180,
      y: 230,
      w: 1120,
      h: 310,
      surface: 'wood',
    },
    {
      id: 'hydroplane-lane',
      label: 'ZONE D // HYDROPLANE BASIN',
      sublabel: 'WET ASPHALT + STANDING PUDDLES · μ 0.34–0.74',
      x: 2420,
      y: 240,
      w: 760,
      h: 880,
      surface: 'wet',
    },
    {
      id: 'echo-tunnel',
      label: 'ZONE E // ACOUSTIC CONCRETE TUNNEL',
      sublabel: 'REVERB CHAMBER · HEADLIGHTS AUTO',
      x: 1220,
      y: 1860,
      w: 960,
      h: 250,
      surface: 'tunnel',
    },
    {
      id: 'slalom-apron',
      label: 'ZONE F // SLALOM TRANSITION LANE',
      sublabel: 'WEIGHT TRANSFER & COUNTER-STEER CALIBRATION',
      x: 220,
      y: 1320,
      w: 860,
      h: 780,
      surface: 'tarmac',
    },
  ];

  const circles: ZoneCircle[] = [
    {
      id: 'skidpad-outer',
      label: 'ZONE A // CONCENTRIC SKIDPAD (R240 / R430)',
      x: 1700,
      y: 1160,
      innerRadius: 240,
      outerRadius: 430,
      surface: 'tarmac',
    },
    {
      id: 'skidpad-wet-ring',
      label: 'INNER WET RING',
      x: 1700,
      y: 1160,
      innerRadius: 110,
      outerRadius: 240,
      surface: 'wet',
    },
  ];

  const curbs: CurbStrip[] = [
    // Staggered left & right rumble strips along the Cobble Corridor
    { x1: 1240, y1: 252, x2: 2240, y2: 252, width: 22, side: 'left' },
    { x1: 1240, y1: 518, x2: 2240, y2: 518, width: 22, side: 'right' },
    // Extra chicane rumble strips leading into the tunnel (clear of Zone E callout text)
    { x1: 1350, y1: 1675, x2: 2050, y2: 1675, width: 20, side: 'left' },
    { x1: 1350, y1: 1765, x2: 2050, y2: 1765, width: 20, side: 'right' },
    // Gravel border rumble strip
    { x1: 1072, y1: 300, x2: 1072, y2: 880, width: 18, side: 'both' },
  ];

  const puddles: PuddlePatch[] = [
    { x: 2630, y: 420, rx: 145, ry: 72, rotation: 0.14 },
    { x: 2940, y: 630, rx: 165, ry: 80, rotation: -0.18 },
    { x: 2660, y: 890, rx: 155, ry: 76, rotation: 0.22 },
    { x: 1860, y: 1160, rx: 75, ry: 48, rotation: 1.5 },
  ];

  const tunnels: TunnelSegment[] = [
    {
      rect: { x: 1220, y: 1860, w: 960, h: 250 },
      label: 'CONCRETE TUNNEL // 120M',
    },
  ];

  const slalomGates: SlalomGate[] = [];
  for (let i = 0; i < 6; i++) {
    slalomGates.push({
      x: 340 + i * 125,
      y: 1710 + (i % 2 === 0 ? -70 : 70),
      nx: 0,
      ny: 1,
      width: 115,
      index: i + 1,
    });
  }

  return {
    id: 'proving-ground',
    code: '00 // PROVING GROUND',
    name: 'PROVING GROUND',
    subtitle: 'Tactile Surface Sandbox · Skidpad, Gravel, Planks, Puddles & Tunnel',
    theme: 'day',
    isCircuit: false,
    worldWidth,
    worldHeight,
    spawn: { x: 1700, y: 1505, heading: 0 }, // Open tarmac south of skidpad facing East
    baseSurface: 'tarmac',
    points: [],
    totalLength: 0,
    zones,
    circles,
    curbs,
    puddles,
    tunnels,
    slalomGates,
    contours: [
      buildOrganicContour(3000, 1950, 320, 220, 1.2),
      buildOrganicContour(3000, 1950, 210, 145, 1.2),
      buildOrganicContour(3000, 1950, 110, 75, 1.2),
    ],
  };
}

function createPassoAlpina(): StageDefinition {
  const nodes: ControlNode[] = [
    { x: 960, y: 520, width: 105, surface: 'tarmac' }, // Start/Finish straight
    { x: 1840, y: 500, width: 105, surface: 'tarmac' },
    { x: 2580, y: 560, width: 100, surface: 'tarmac' },
    { x: 2940, y: 900, width: 96, surface: 'tarmac' }, // Turn 1 fast sweeper
    { x: 2740, y: 1360, width: 92, surface: 'tarmac' },
    { x: 2240, y: 1220, width: 90, surface: 'tarmac' }, // Chicane entry
    { x: 1960, y: 1560, width: 92, surface: 'tarmac', tunnel: true }, // Tunnel 1
    { x: 2320, y: 2020, width: 94, surface: 'tarmac', tunnel: true },
    { x: 2760, y: 2260, width: 96, surface: 'tarmac' }, // Southern hairpin
    { x: 2440, y: 2560, width: 94, surface: 'tarmac' },
    { x: 1720, y: 2460, width: 96, surface: 'tarmac' },
    { x: 1260, y: 2180, width: 94, surface: 'tarmac' },
    { x: 760, y: 2380, width: 92, surface: 'tarmac' }, // Western switchback
    { x: 460, y: 1980, width: 94, surface: 'tarmac' },
    { x: 660, y: 1500, width: 94, surface: 'tarmac', tunnel: true }, // Tunnel 2
    { x: 520, y: 980, width: 98, surface: 'tarmac', tunnel: true },
    { x: 640, y: 600, width: 102, surface: 'tarmac' },
  ];

  const { points, totalLength, tunnels } = buildClosedTrack(nodes, 16, 98, 'tarmac', true);
  const start = points[0];

  return {
    id: 'passo-alpina',
    code: '01 // PASSO ALPINA',
    name: 'PASSO ALPINA',
    subtitle: 'Dry Tarmac Circuit · Apex Curbs, Two Stone Tunnels & Live Ghost',
    theme: 'day',
    isCircuit: true,
    worldWidth: 3400,
    worldHeight: 2950,
    spawn: {
      x: start.x,
      y: start.y,
      heading: Math.atan2(start.ty, start.tx),
    },
    baseSurface: 'gravel', // Runoff outside tarmac circuit is gravel
    points,
    totalLength,
    zones: [],
    circles: [],
    curbs: [],
    puddles: [],
    tunnels,
    slalomGates: [],
    contours: [
      buildOrganicContour(1550, 1120, 440, 290, 0.7),
      buildOrganicContour(1550, 1120, 300, 190, 0.7),
      buildOrganicContour(1550, 1120, 160, 100, 0.7),
      buildOrganicContour(1120, 1780, 260, 180, 2.4),
      buildOrganicContour(1120, 1780, 140, 95, 2.4),
      buildOrganicContour(2960, 1760, 270, 210, 4.1),
    ],
  };
}

function createKisoGravel(): StageDefinition {
  const nodes: ControlNode[] = [
    { x: 860, y: 540, width: 108, surface: 'gravel' }, // Start on packed rally dirt
    { x: 1620, y: 480, width: 106, surface: 'gravel' },
    { x: 2240, y: 620, width: 82, surface: 'wood' }, // Wooden Plank Bridge 1
    { x: 2740, y: 760, width: 82, surface: 'wood' },
    { x: 2960, y: 1200, width: 102, surface: 'gravel' }, // Sweeping gravel drift
    { x: 2560, y: 1620, width: 96, surface: 'tarmac' }, // Brief Tarmac Hairpin
    { x: 2880, y: 2040, width: 96, surface: 'tarmac' },
    { x: 2420, y: 2460, width: 108, surface: 'gravel' },
    { x: 1760, y: 2360, width: 108, surface: 'gravel' },
    { x: 1360, y: 1940, width: 104, surface: 'gravel' },
    { x: 960, y: 2340, width: 104, surface: 'gravel' },
    { x: 500, y: 2100, width: 82, surface: 'wood' }, // Wooden Plank Bridge 2
    { x: 520, y: 1540, width: 82, surface: 'wood' },
    { x: 840, y: 1180, width: 104, surface: 'gravel' },
    { x: 520, y: 780, width: 104, surface: 'gravel' },
  ];

  const { points, totalLength, tunnels } = buildClosedTrack(nodes, 16, 102, 'gravel', true);
  const start = points[0];

  return {
    id: 'kiso-gravel',
    code: '02 // KISO GRAVEL',
    name: 'KISO GRAVEL',
    subtitle: 'Mixed-Surface Rally · Loose Dirt, Wooden Plank Bridges & Tarmac Hairpins',
    theme: 'day',
    isCircuit: true,
    worldWidth: 3400,
    worldHeight: 2850,
    spawn: {
      x: start.x,
      y: start.y,
      heading: Math.atan2(start.ty, start.tx),
    },
    baseSurface: 'gravel',
    points,
    totalLength,
    zones: [],
    circles: [],
    curbs: [],
    puddles: [
      { x: 1680, y: 2370, rx: 95, ry: 48, rotation: -0.1 },
    ],
    tunnels,
    slalomGates: [],
    contours: [
      buildOrganicContour(1650, 1280, 460, 310, 1.9),
      buildOrganicContour(1650, 1280, 310, 200, 1.9),
      buildOrganicContour(1650, 1280, 150, 100, 1.9),
      buildOrganicContour(2300, 1180, 240, 160, 3.2),
    ],
  };
}

function createMonsoonTouge(): StageDefinition {
  const nodes: ControlNode[] = [
    { x: 880, y: 540, width: 98, surface: 'wet' },
    { x: 1740, y: 480, width: 98, surface: 'wet' },
    { x: 2480, y: 540, width: 96, surface: 'wet' },
    { x: 2880, y: 920, width: 94, surface: 'wet' },
    { x: 2440, y: 1280, width: 92, surface: 'wet' },
    { x: 2820, y: 1720, width: 92, surface: 'wet' },
    { x: 2540, y: 2240, width: 94, surface: 'wet' },
    { x: 1940, y: 2420, width: 94, surface: 'wet', tunnel: true },
    { x: 1320, y: 2280, width: 94, surface: 'wet', tunnel: true },
    { x: 760, y: 2380, width: 92, surface: 'wet' },
    { x: 480, y: 1920, width: 92, surface: 'wet' },
    { x: 960, y: 1600, width: 90, surface: 'wet' },
    { x: 520, y: 1180, width: 94, surface: 'wet' },
    { x: 560, y: 740, width: 96, surface: 'wet' },
  ];

  const { points, totalLength, tunnels } = buildClosedTrack(nodes, 16, 94, 'wet', true);
  const start = points[0];

  // Place standing cobalt puddles along key braking & apex zones
  const puddleIndices = [24, 56, 84, 118, 162, 198];
  const puddles: PuddlePatch[] = puddleIndices
    .filter((idx) => idx < points.length && !points[idx].inTunnel)
    .map((idx, i) => {
      const p = points[idx];
      const offset = (i % 2 === 0 ? 1 : -1) * (p.width * 0.25);
      return {
        x: p.x + p.nx * offset,
        y: p.y + p.ny * offset,
        rx: 88,
        ry: 46,
        rotation: Math.atan2(p.ty, p.tx),
      };
    });

  return {
    id: 'monsoon-touge',
    code: '03 // MONSOON TOUGE',
    name: 'MONSOON TOUGE',
    subtitle: 'Night Rain Stage · Sweeping Headlights, Standing Puddles & Hairpins',
    theme: 'night',
    isCircuit: true,
    worldWidth: 3360,
    worldHeight: 2820,
    spawn: {
      x: start.x,
      y: start.y,
      heading: Math.atan2(start.ty, start.tx),
    },
    baseSurface: 'gravel',
    points,
    totalLength,
    zones: [],
    circles: [],
    curbs: [],
    puddles,
    tunnels,
    slalomGates: [],
    contours: [
      buildOrganicContour(1640, 1260, 420, 290, 5.1),
      buildOrganicContour(1640, 1260, 270, 185, 5.1),
      buildOrganicContour(1640, 1260, 140, 95, 5.1),
    ],
  };
}

export const STAGES: StageDefinition[] = [
  createProvingGround(),
  createPassoAlpina(),
  createKisoGravel(),
  createMonsoonTouge(),
];

export function getStageDefinition(id: StageId): StageDefinition {
  return STAGES.find((s) => s.id === id) ?? STAGES[0];
}

function pointInPuddle(x: number, y: number, puddle: PuddlePatch): boolean {
  const dx = x - puddle.x;
  const dy = y - puddle.y;
  const c = Math.cos(-puddle.rotation);
  const s = Math.sin(-puddle.rotation);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const nx = lx / puddle.rx;
  const ny = ly / puddle.ry;
  return nx * nx + ny * ny <= 1;
}

function pointOnCurbStrip(x: number, y: number, curb: CurbStrip): boolean {
  const vx = curb.x2 - curb.x1;
  const vy = curb.y2 - curb.y1;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((x - curb.x1) * vx + (y - curb.y1) * vy) / lenSq));
  const px = curb.x1 + vx * t;
  const py = curb.y1 + vy * t;
  const dist = Math.hypot(x - px, y - py);
  return dist <= curb.width * 0.55;
}

function findNearestTrackPoint(stage: StageDefinition, x: number, y: number): {
  idx: number;
  dist: number;
  signedOffset: number;
} {
  const pts = stage.points;
  const len = pts.length;
  if (len === 0) return { idx: 0, dist: 0, signedOffset: 0 };

  // Coarse search step 4, then local refine for speed
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < len; i += 4) {
    const dx = x - pts[i].x;
    const dy = y - pts[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  let refinedIdx = bestIdx;
  let refinedDistSq = bestDistSq;
  for (let offset = -5; offset <= 5; offset++) {
    const idx = (bestIdx + offset + len) % len;
    const dx = x - pts[idx].x;
    const dy = y - pts[idx].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < refinedDistSq) {
      refinedDistSq = d2;
      refinedIdx = idx;
    }
  }

  const p = pts[refinedIdx];
  const dx = x - p.x;
  const dy = y - p.y;
  const signedOffset = dx * p.nx + dy * p.ny;
  return {
    idx: refinedIdx,
    dist: Math.sqrt(refinedDistSq),
    signedOffset,
  };
}

function sampleSinglePoint(stage: StageDefinition, x: number, y: number): WheelSample {
  let surface: SurfaceType = stage.baseSurface;
  let onCurb = false;
  let inPuddle = false;
  let inTunnel = false;

  if (stage.isCircuit && stage.points.length > 0) {
    const nearest = findNearestTrackPoint(stage, x, y);
    const p = stage.points[nearest.idx];
    const absOff = Math.abs(nearest.signedOffset);
    const curbBandInner = p.width - 14;
    const curbBandOuter = p.width + 16;

    if (absOff <= p.width) {
      surface = p.surface;
      inTunnel = p.inTunnel;
    } else {
      surface = stage.baseSurface;
    }

    if (absOff >= curbBandInner && absOff <= curbBandOuter) {
      if (nearest.signedOffset < 0 && p.curbLeft) {
        onCurb = true;
        surface = 'curb';
      } else if (nearest.signedOffset > 0 && p.curbRight) {
        onCurb = true;
        surface = 'curb';
      }
    }
  } else {
    // Proving Ground zones & circles
    for (const c of stage.circles) {
      const d = Math.hypot(x - c.x, y - c.y);
      if (d >= c.innerRadius && d <= c.outerRadius) {
        surface = c.surface;
      }
    }
    for (const z of stage.zones) {
      if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) {
        surface = z.surface;
        if (z.surface === 'tunnel') inTunnel = true;
      }
    }
    for (const curb of stage.curbs) {
      if (pointOnCurbStrip(x, y, curb)) {
        onCurb = true;
        surface = 'curb';
      }
    }
  }

  for (const puddle of stage.puddles) {
    if (pointInPuddle(x, y, puddle)) {
      inPuddle = true;
      surface = 'puddle';
      break;
    }
  }

  return {
    x,
    y,
    surface,
    onCurb,
    inPuddle,
    inTunnel,
    gripMultiplier: SURFACE_GRIP[surface],
  };
}

export function sampleTrackAt(
  stage: StageDefinition,
  x: number,
  y: number,
  heading: number,
  wheelbase: number,
  trackWidth: number
): SurfaceQueryResult {
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const halfWb = wheelbase * 0.5;
  const halfTw = trackWidth * 0.5;

  // Forward vector = (cosH, sinH), Right vector = (-sinH, cosH)
  const rx = -sinH;
  const ry = cosH;

  const fl = sampleSinglePoint(
    stage,
    x + cosH * halfWb - rx * halfTw,
    y + sinH * halfWb - ry * halfTw
  );
  const fr = sampleSinglePoint(
    stage,
    x + cosH * halfWb + rx * halfTw,
    y + sinH * halfWb + ry * halfTw
  );
  const rl = sampleSinglePoint(
    stage,
    x - cosH * halfWb - rx * halfTw,
    y - sinH * halfWb - ry * halfTw
  );
  const rr = sampleSinglePoint(
    stage,
    x - cosH * halfWb + rx * halfTw,
    y - sinH * halfWb + ry * halfTw
  );

  const center = sampleSinglePoint(stage, x, y);

  let nearestTrackIdx = 0;
  let distToCenterline = 0;
  let offTrack = false;
  let wallPushX = 0;
  let wallPushY = 0;
  let wallImpact = 0;

  if (stage.isCircuit && stage.points.length > 0) {
    const nearest = findNearestTrackPoint(stage, x, y);
    nearestTrackIdx = nearest.idx;
    const p = stage.points[nearest.idx];
    distToCenterline = Math.abs(nearest.signedOffset);
    offTrack = distToCenterline > p.width + 14;

    // Soft architectural guardrails well past gravel runoff so player never leaves world
    const barrierDist = p.width + 95;
    if (distToCenterline > barrierDist) {
      const sign = nearest.signedOffset >= 0 ? -1 : 1;
      const pen = distToCenterline - barrierDist;
      wallPushX = p.nx * sign * pen;
      wallPushY = p.ny * sign * pen;
      wallImpact = Math.min(1, pen / 18);
    }
  } else {
    // Proving ground perimeter walls
    const margin = 90;
    if (x < margin) {
      wallPushX = margin - x;
      wallImpact = Math.min(1, wallPushX / 15);
    } else if (x > stage.worldWidth - margin) {
      wallPushX = stage.worldWidth - margin - x;
      wallImpact = Math.min(1, -wallPushX / 15);
    }
    if (y < margin) {
      wallPushY = margin - y;
      wallImpact = Math.max(wallImpact, Math.min(1, wallPushY / 15));
    } else if (y > stage.worldHeight - margin) {
      wallPushY = stage.worldHeight - margin - y;
      wallImpact = Math.max(wallImpact, Math.min(1, -wallPushY / 15));
    }
  }

  const inTunnel =
    center.inTunnel || fl.inTunnel || fr.inTunnel || rl.inTunnel || rr.inTunnel;

  return {
    centerSurface: center.surface,
    inTunnel,
    tunnelFactor: inTunnel ? 1 : 0,
    wheels: { fl, fr, rl, rr },
    leftCurbHit: fl.onCurb || rl.onCurb,
    rightCurbHit: fr.onCurb || rr.onCurb,
    inPuddle: fl.inPuddle || fr.inPuddle || rl.inPuddle || rr.inPuddle,
    offTrack,
    nearestTrackIdx,
    distToCenterline,
    wallPushX,
    wallPushY,
    wallImpact,
  };
}
