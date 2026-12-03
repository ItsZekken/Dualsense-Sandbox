export type SurfaceType =
  | 'tarmac'
  | 'curb'
  | 'gravel'
  | 'wet'
  | 'puddle'
  | 'wood'
  | 'tunnel';

export type ChassisId = 'kei-9000' | 'stratos-b' | 's15-spec';
export type StageId =
  | 'proving-ground'
  | 'passo-alpina'
  | 'kiso-gravel'
  | 'monsoon-touge';

export type TransmissionMode = 'AUTO' | 'MANUAL';
export type AssistMode = 'LIGHT' | 'PRO';
export type SteeringMode = 'STICK' | 'GYRO';
export type GamePhase = 'title' | 'playing' | 'paused' | 'lap-summary';

export interface ChassisSpec {
  id: ChassisId;
  code: string;
  name: string;
  tagline: string;
  drivetrain: 'RWD' | 'AWD';
  massKg: number;
  wheelbase: number; // world units (px-like, ~1 unit = 0.08m)
  trackWidth: number;
  length: number;
  width: number;
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  finalDrive: number;
  gearRatios: number[]; // gears 1..6
  maxSteerAngle: number; // radians
  frontGrip: number;
  rearGrip: number;
  brakePower: number;
  defaultBrakeBias: number; // 0.45..0.75 (front bias)
  hasTurbo: boolean;
  maxBoostBar: number;
  spoolRate: number;
  dragCoeff: number;
  /** Audio timbre tuning */
  synth: {
    cylinders: number;
    harmonic2: number;
    harmonic3: number;
    subGain: number;
    distortion: number;
    filterBaseHz: number;
    filterSpanHz: number;
    exhaustPopProb: number;
  };
  /** Visual blueprint accent color */
  accentHex: string;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ZoneRect {
  id: string;
  label: string;
  sublabel?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  surface: SurfaceType;
  angle?: number;
}

export interface ZoneCircle {
  id: string;
  label: string;
  x: number;
  y: number;
  innerRadius: number;
  outerRadius: number;
  surface: SurfaceType;
}

export interface CurbStrip {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  side: 'left' | 'right' | 'both';
}

export interface PuddlePatch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
}

export interface TunnelSegment {
  /** Centerline point indices on closed circuit, or rect for proving ground */
  startIdx?: number;
  endIdx?: number;
  rect?: { x: number; y: number; w: number; h: number; angle?: number };
  label?: string;
}

export interface TrackPoint {
  x: number;
  y: number;
  nx: number; // unit normal pointing right of track direction
  ny: number;
  tx: number; // unit tangent
  ty: number;
  width: number; // half-width of road
  surface: SurfaceType;
  curbLeft: boolean;
  curbRight: boolean;
  inTunnel: boolean;
  distFromStart: number;
}

export interface SlalomGate {
  x: number;
  y: number;
  nx: number;
  ny: number;
  width: number;
  index: number;
}

export interface StageDefinition {
  id: StageId;
  code: string;
  name: string;
  subtitle: string;
  theme: 'day' | 'night';
  isCircuit: boolean;
  worldWidth: number;
  worldHeight: number;
  spawn: { x: number; y: number; heading: number };
  baseSurface: SurfaceType;
  /** Closed spline centerline for circuits (01, 02, 03) */
  points: TrackPoint[];
  totalLength: number;
  /** Architectural zones for Proving Ground (00) */
  zones: ZoneRect[];
  circles: ZoneCircle[];
  curbs: CurbStrip[];
  puddles: PuddlePatch[];
  tunnels: TunnelSegment[];
  slalomGates: SlalomGate[];
  /** Elevation / blueprint contour loops for aesthetic depth */
  contours: Vec2[][];
}

export interface WheelSample {
  x: number;
  y: number;
  surface: SurfaceType;
  onCurb: boolean;
  inPuddle: boolean;
  inTunnel: boolean;
  gripMultiplier: number;
}

export interface SurfaceQueryResult {
  centerSurface: SurfaceType;
  inTunnel: boolean;
  tunnelFactor: number;
  wheels: {
    fl: WheelSample;
    fr: WheelSample;
    rl: WheelSample;
    rr: WheelSample;
  };
  leftCurbHit: boolean;
  rightCurbHit: boolean;
  inPuddle: boolean;
  offTrack: boolean;
  nearestTrackIdx: number;
  distToCenterline: number;
  wallPushX: number;
  wallPushY: number;
  wallImpact: number;
}

export interface ControlInput {
  steer: number; // -1..1
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  gyroTiltX: number; // -1..1 smoothed
  gyroTiltY: number; // -1..1 smoothed
  touchpadActive: boolean;
  touchpadX: number; // 0..1
  touchpadY: number; // 0..1
  source: 'dualsense' | 'gamepad' | 'keyboard';
}

export interface TelemetrySample {
  time: number;
  speedKmh: number;
  throttle: number;
  brake: number;
  absActive: boolean;
  rearSlip: number; // 0..1
  slipAngleDeg: number;
  gLat: number;
  gLong: number;
  surface: SurfaceType;
  rpmRatio: number;
}

export interface GhostFrame {
  time: number;
  x: number;
  y: number;
  heading: number;
  steerAngle: number;
  brakeLights: boolean;
  progress: number; // 0..1 along circuit
}

export interface LapSummary {
  stageId: StageId;
  chassisId: ChassisId;
  lapNumber: number;
  lapTime: number;
  bestLapTime: number | null;
  isNewBest: boolean;
  peakDriftAngleDeg: number;
  driftFlowScore: number;
  absEngagementPct: number;
  topSpeedKmh: number;
  samples: TelemetrySample[];
}

export interface VehiclePhysicsState {
  x: number;
  y: number;
  heading: number; // radians (0 = +X east)
  vx: number; // world units/s
  vy: number;
  forwardSpeed: number; // signed local forward speed (m/s-scaled)
  lateralSpeed: number; // signed local lateral speed
  speedKmh: number;
  yawRate: number; // rad/s
  steerAngle: number; // current front wheel steer rad
  slipAngleRad: number;
  slipAngleDeg: number;
  rearSlipRatio: number; // 0..1 wheelspin/oversteer slip intensity
  frontSlipRatio: number; // 0..1 understeer/lockup intensity
  absActive: boolean;
  tractionBreakaway: boolean;
  hydroplaning: number; // 0..1
  weightFront: number; // 0..1 longitudinal weight on front axle
  weightLeft: number; // 0..1 lateral weight on left side
  gLat: number; // lateral Gs
  gLong: number; // longitudinal Gs
  gear: number; // 1..6 (0 = neutral/reverse? we keep 1..6 forward + -1 reverse)
  rpm: number;
  rpmRatio: number; // 0..1
  boostBar: number; // 0..maxBoostBar
  bovFlutterTimer: number; // >0 triggers turbo stututu
  shiftCutTimer: number; // >0 torque cut during shift
  shiftClunkImpulse: number; // decays quickly for haptics/audio
  revMatchFlashTimer: number; // >0 white lightbar flash
  exhaustPopImpulse: number; // >0 triggers crackle
  handbrakePulse: number;
  throttleApplied: number;
  brakeApplied: number;
  handbrakeApplied: boolean;
  surface: SurfaceType;
  leftCurbHit: boolean;
  rightCurbHit: boolean;
  curbPhase: number;
  woodPhase: number;
  inTunnel: boolean;
  tunnelMix: number; // 0..1 smooth transition
  wallImpact: number; // 0..1
  wheelPositions: {
    fl: Vec2;
    fr: Vec2;
    rl: Vec2;
    rr: Vec2;
  };
  wheelSurfaces: {
    fl: SurfaceType;
    fr: SurfaceType;
    rl: SurfaceType;
    rr: SurfaceType;
  };
  // Lap & drift telemetry
  lapNumber: number;
  lapTime: number;
  bestLapTime: number | null;
  liveDeltaSec: number | null;
  lastCheckpointIdx: number;
  trackProgress: number; // 0..1
  peakDriftAngleDeg: number;
  driftFlowScore: number;
  currentDriftChain: number;
  topSpeedKmh: number;
  absSampleCount: number;
  totalSampleCount: number;
  slalomPassed: number;
}
