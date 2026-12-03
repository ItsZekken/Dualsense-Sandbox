export type AppState = 'title' | 'playing' | 'paused' | 'gameover';

export type PlayMode =
  | 'NAVIGATION'
  | 'EXTRACTION'
  | 'DECRYPTION'
  | 'RESONATOR'
  | 'BREACH';

export type InputSource = 'dualsense-usb' | 'gamepad' | 'kbm';

export type TriggerMode = 0x00 | 0x01 | 0x02 | 0x06;

export interface AdaptiveTriggerSpec {
  mode: TriggerMode;
  param0: number;
  param1: number;
  param2: number;
}

export interface DualSenseOutputState {
  rumbleRight: number; // 0..255 high-frequency
  rumbleLeft: number; // 0..255 low-frequency
  r2: AdaptiveTriggerSpec;
  l2: AdaptiveTriggerSpec;
  playerLedLevel: number; // 0..5 -> mapped to [0x00, 0x04, 0x0A, 0x0E, 0x1B, 0x1F]
  lightbarR: number; // 0..255
  lightbarG: number; // 0..255
  lightbarB: number; // 0..255
}

export interface TouchpadPoint {
  active: boolean;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  rawX: number; // 0..1919
  rawY: number; // 0..1079
}

export interface ControllerState {
  source: InputSource;
  leftX: number; // -1..1
  leftY: number; // -1..1
  rightX: number; // -1..1
  rightY: number; // -1..1
  l2: number; // 0..1
  r2: number; // 0..1
  dpad: number; // 0=N, 2=E, 4=S, 6=W, 8=neutral
  square: boolean;
  cross: boolean;
  circle: boolean;
  triangle: boolean;
  l1: boolean;
  r1: boolean;
  create: boolean;
  options: boolean;
  l3: boolean;
  r3: boolean;
  touchpadClick: boolean;
  mute: boolean;
  gyroX: number; // smoothed rad/s-ish normalized
  gyroY: number;
  gyroZ: number;
  accelX: number;
  accelY: number;
  accelZ: number;
  touchpad: TouchpadPoint;
  // Mouse / pointer helpers for KB+M aiming & touchpad drag fallback
  pointerAngle: number | null;
  pointerDragActive: boolean;
  pointerDragX: number; // 0..1 horizontal normalized
  // Edge-triggered one-shots
  justPressed: {
    cross: boolean;
    circle: boolean;
    square: boolean;
    triangle: boolean;
    options: boolean;
    pause: boolean;
    r2Detent: boolean;
  };
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'rock' | 'debris' | 'seal' | 'monolith';
}

export interface HydrothermalVent {
  id: string;
  x: number;
  y: number;
  radius: number;
  strength: number;
}

export interface RelicNode {
  id: string;
  index: number; // 0..3 (3 is Node 04: The Resonator)
  code: string;
  title: string;
  depthMeters: number;
  x: number;
  y: number;
  radius: number;
  cracked: boolean;
  isResonator: boolean;
  pinAngles: number[]; // target angles in radians (0..2PI)
  pinBands: Array<{ min: number; max: number }>; // R2 target band 0..1
  targetFreq: number; // 0.14..0.86 touchpad normalized
  log: TelemetryLog;
}

export interface TelemetryLog {
  id: string;
  code: string;
  depth: string;
  timestamp: string;
  vessel: string;
  title: string;
  body: string[];
  acousticNote: string;
}

export type StalkerAIState = 'DRIFTING' | 'INVESTIGATING' | 'HUNTING' | 'DISENGAGING';

export interface StalkerSegment {
  x: number;
  y: number;
  radius: number;
}

export interface StalkerEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  state: StalkerAIState;
  alertLevel: number; // 0..1
  targetX: number;
  targetY: number;
  investigateTimer: number;
  disengageTimer: number;
  groanTimer: number;
  lastIlluminated: number;
  patrolIndex: number;
  segments: StalkerSegment[];
}

export interface SonarWave {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  speed: number;
  power: number; // 0.35 for quiet pulse, 1.0 for full ping
  coneAngle: number; // center angle for narrow pulse
  coneHalfWidth: number; // PI for 360 full ping, smaller for narrow pulse
  origin: 'player' | 'decoy' | 'resonator';
  hue: 'phosphor' | 'amber' | 'crimson' | 'harmonic';
  rayCount: number;
}

export interface EchoHit {
  x: number;
  y: number;
  intensity: number; // 0..1
  kind: 'rock' | 'debris' | 'seal' | 'monolith' | 'relic' | 'stalker' | 'vent';
  hue: 'phosphor' | 'amber' | 'crimson' | 'harmonic';
  age: number;
}

export interface DecoyBuoy {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  pingTimer: number;
}

export interface PendingAudioEcho {
  delay: number;
  x: number;
  y: number;
  gain: number;
  pitch: number;
}

export interface ExtractionState {
  relicIndex: number;
  ringIndex: number;
  totalRings: number;
  dialAngle: number; // radians 0..2PI
  lastTickAngle: number;
  sweetSpotError: number; // abs radians from target
  inSweetSpot: boolean;
  sweetSpotNotified: boolean;
  r2Tension: number; // 0..1
  r2PrevTension: number;
  holdProgress: number; // 0..1 (target 0.8s)
  overTorqueFlash: number; // seconds
  pinSeatedFlash: number; // seconds
  targetMin: number;
  targetMax: number;
  overTorqueLimit: number;
}

export interface DecryptionState {
  relicIndex: number;
  tunerPos: number; // 0..1
  targetFreq: number; // 0..1
  phaseCoherence: number; // 0..1
  lockProgress: number; // 0..1
  decoded: boolean;
  revealTimer: number;
}

export interface ResonatorSequenceState {
  phase: 'AWAIT_PING' | 'CARDINAL_SYNC' | 'RESONANCE_PULL' | 'PHASE_TUNE' | 'COMPLETE';
  pingCount: number;
  cardinalIndex: number; // 0, 1, 2
  cardinalAngles: [number, number, number];
  cardinalHold: number; // 0..1
  resonanceHold: number; // 0..1
  tunerPos: number; // 0..1
  targetPhase: number; // 0..1
  phaseHold: number; // 0..1
  completionTimer: number; // 0..5.5s cinematic reveal
}

export interface BreachState {
  active: boolean;
  clampProgress: number; // 0..1 (2.0s hold of L2 + R2)
  timeRemaining: number; // countdown before second implosion damage
  source: 'stalker' | 'impact';
  ruptureAngle: number;
}

export interface AudioEvent {
  type:
    | 'sonar_ping'
    | 'sonar_pulse'
    | 'sonar_echo'
    | 'resonator_reply'
    | 'dock_clunk'
    | 'tumbler_tick'
    | 'tumbler_detent'
    | 'pin_chunk'
    | 'overtorque_clang'
    | 'vault_unseal'
    | 'log_decoded'
    | 'decoy_launch'
    | 'decoy_ping'
    | 'hull_impact'
    | 'breach_alarm'
    | 'breach_sealed'
    | 'stalker_groan'
    | 'seal_open'
    | 'harmonic_lock'
    | 'victory_chord'
    | 'implosion';
  x?: number;
  y?: number;
  intensity?: number;
  pitch?: number;
}

export interface HudSnapshot {
  appState: AppState;
  playMode: PlayMode;
  depthMeters: number;
  hull: number; // 0..100
  noiseDb: number; // 0..120
  decoys: number;
  maxDecoys: number;
  crackedCount: number;
  activeTargetCode: string;
  activeTargetTitle: string;
  targetBearingDeg: number;
  targetDistanceM: number;
  canDock: boolean;
  dockTargetLabel: string;
  silentRunning: boolean;
  inVent: boolean;
  passiveBoost: boolean;
  stalkerState: StalkerAIState;
  threatLevel: number; // 0..5
  r2Charge: number; // 0..1
  l2Pull: number; // 0..1
  breachProgress: number;
  breachTimeRemaining: number;
  extractionRing: number;
  extractionTotalRings: number;
  extractionInSweetSpot: boolean;
  extractionOverTorque: boolean;
  decryptionCoherence: number;
  decryptionDecoded: boolean;
  resonatorPhase: ResonatorSequenceState['phase'];
  resonatorStep: number;
  statusBanner: string;
  statusBannerTone: 'phosphor' | 'amber' | 'crimson';
  unlockedLogIds: string[];
  latestLogId: string | null;
  victory: boolean;
  elapsedSeconds: number;
  pingsFired: number;
  breachesSurvived: number;
  checkpointDepth: number;
  inputSource: InputSource;
  activeButtons: {
    move: boolean;
    aim: boolean;
    r2: boolean;
    l2: boolean;
    cross: boolean;
    circle: boolean;
    square: boolean;
    triangle: boolean;
    touchpad: boolean;
  };
}

export const PALETTE = {
  void: '#030605',
  phosphor: '#38f2b8',
  phosphorSoft: 'rgba(56, 242, 184, 0.28)',
  phosphorDim: '#16684f',
  stealth: '#ff2e4c',
  stealthSoft: 'rgba(255, 46, 76, 0.28)',
  amber: '#f5a623',
  amberSoft: 'rgba(245, 166, 35, 0.28)',
  harmonic: '#8bf7ff',
} as const;

export const EXPEDITION_LOGS: TelemetryLog[] = [
  {
    id: 'orpheus-01',
    code: 'ORPHEUS-BB-01',
    depth: '5,480 m',
    timestamp: '2029-11-04 · 03:18 UTC',
    vessel: 'DSV ORPHEUS · DR. K. VANCE (ACOUSTICS)',
    title: 'Hydrophone Calibration Drift',
    body: [
      'At five thousand four hundred meters the trench walls stopped returning clean multipath.',
      'Our 1.42 kHz active sonar came back 190 milliseconds late—and shifted upward by exactly a perfect fifth. Rock does not transpose pitch.',
      'We killed main thrusters and sat inside the eastern vent plume for forty minutes. Something ninety meters long drifted directly overhead without displacing a single bubble column. It hunts strictly by pressure wave.'
    ],
    acousticNote: 'CARRIER HARMONIC +702 CENTS · SOURCE BEARING 184° SSW'
  },
  {
    id: 'orpheus-02',
    code: 'ORPHEUS-BB-02',
    depth: '7,610 m',
    timestamp: '2029-11-04 · 08:42 UTC',
    vessel: 'DSV ORPHEUS · ENG. M. SATO (HULL SYSTEMS)',
    title: 'Pressure Bulkhead Sympathy',
    body: [
      'Two titanium hull ribs began humming at 44 hertz while the reactor was fully cold-ironed.',
      'The biologist thinks the stalking organism—we logged it as Anomaly-00—is not the origin of the signal. It is guarding the acoustic corridor. Every time we ping full power it arrives in seconds, yet it refuses to cross below eight thousand five hundred meters.',
      'Jettisoned Recorder 02 inside the choke canyon so recovery teams have our bearing vector. If you hear brass ringing in your helmet, cut power and clamp L2.'
    ],
    acousticNote: 'HULL SYMPATHETIC RESONANCE · 44.0 Hz / 88.0 Hz'
  },
  {
    id: 'orpheus-03',
    code: 'ORPHEUS-BB-03',
    depth: '9,340 m',
    timestamp: '2029-11-04 · 14:07 UTC',
    vessel: 'DSV ORPHEUS · CAPT. E. LINDBERG',
    title: 'Abyssal Chasm Unlock Coordinates',
    body: [
      'We cracked the basal fracture shelf at 9,400 meters. The thermal inversion disappears completely—the abyssal water down here is crystal still and 1.1 degrees Celsius.',
      'Triangulating all three recorder echoes exposed an artificial acoustic shadow on the floor at 10,920 meters: a regular polyhedral structure seven hundred meters across, standing upright in pitch blackness.',
      'We do not have enough battery reserve to synchronize with it and return. I am releasing the acoustic lock on the lower chasm gate. Whoever recovers these three boxes—descend, ping it once, and listen.'
    ],
    acousticNote: 'CHASM GATE ACOUSTIC SEAL DISENGAGED · DESCENT VECTOR 10,920 m'
  },
  {
    id: 'orpheus-04',
    code: 'NODE-04 // RESONATOR',
    depth: '10,920 m',
    timestamp: 'PHASE LOCK · 00:00:00',
    vessel: 'BATHYSPHERE HADAL-IV · HARMONIC ARCHIVE',
    title: 'The Trench Answered',
    body: [
      'At 10,920 meters the monolith returned our 1,420 Hz ping with three phase-locked cardinal overtones—mapping the entire planetary crust as a single standing-wave cavity.',
      'Expedition Orpheus did not vanish in a hull collapse. Their acoustic signature is still folded inside the monolith harmonic buffer, repeating a slow, clear beacon across the Pacific floor.',
      'Standing-wave phase synchronized. Acoustic predator Anomaly-00 retreated into deep quiescence. Ascent ballast unlocked.'
    ],
    acousticNote: 'PLANETARY ACOUSTIC CAVITY LOCKED · 1420 / 2130 / 2840 Hz'
  }
];
