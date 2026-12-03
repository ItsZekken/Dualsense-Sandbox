export type WorldId = 0 | 1 | 2 | 3;

export type InputSource = 'usb-hid' | 'bt-hid' | 'gamepad' | 'hybrid';

export type ModulationType =
  | 'none'
  | 'tonic'          // Cross (✕): Pure Tonic Resolution
  | 'mediant'        // Circle (○): Chromatic Mediant color shift
  | 'dominant'       // Square (□): Secondary Dominant tension
  | 'parallel';      // Triangle (△): Parallel Minor/Major borrow

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ChordDefinition {
  name: string;
  rootPc: number;          // 0 = C, ..., 11 = B
  pitchClasses: number[];  // Ordered voicing pitch classes (root first, 5 voices)
  extensions: number[];    // High-register touchpad upper extensions (pitch classes)
  tension: number;         // 0..1 harmonic tension score
}

export interface WorldConfig {
  id: WorldId;
  code: string;            // e.g. '01 // NOCTURNE'
  label: string;           // e.g. 'NOCTURNE'
  subtitle: string;
  keyCenter: string;
  // Color palette (precise scientific phosphor tones)
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  lightbarRgb: RGB;
  // Synthesis character
  osc1Type: OscillatorType;
  osc2Type: OscillatorType;
  detuneCents: number;
  baseCutoffHz: number;
  filterQ: number;
  attackSec: number;
  releaseSec: number;
  subGain: number;
  pluckMix: number;
  pluckFmRatio: number;
  delayTimeL: number;
  delayTimeR: number;
  delayFeedback: number;
  reverbMix: number;
  arpPattern: number[];    // Step intervals in beats (supports 7/8, 5/4, etc.)
  arpBpm: number;
  // Visual geometry mode
  geometryMode: 'nocturne' | 'glass' | 'monolith' | 'fractal';
  // DualSense adaptive trigger baseline tuning
  r2WallStart: number;     // 0..255 byte
  r2WallEnd: number;       // 0..255 byte
  r2WallForce: number;     // 0..255 byte
  l2PulseFreq: number;     // Hz-ish byte for mode 0x06
  l2PulseAmp: number;      // 0..255 byte
  // Harmonic map (center + 8 directional sectors + 4 face-button modulations)
  chords: {
    center: ChordDefinition;
    sectors: ChordDefinition[]; // 8 radial sectors around Left Stick
    tonic: ChordDefinition;
    mediant: ChordDefinition;
    dominant: ChordDefinition;
    parallel: ChordDefinition;
  };
}

export interface ActiveHarmony {
  chordName: string;
  rootPc: number;
  midiNotes: number[];     // 5 voice-led MIDI notes
  noteNames: string[];     // e.g. ['G3', 'Bb3', 'D4', 'F4', 'A4']
  extensions: number[];    // Pitch classes for touchpad ribbon
  tension: number;         // 0..1
  modulation: ModulationType;
  sectorIndex: number;     // -1 for center, 0..7 for radial
}

export interface SingularityState {
  phase: 'idle' | 'charging' | 'armed' | 'resolving';
  charge: number;          // 0..1
  resolutionDecay: number; // 1 -> 0 over ~7s after release
  flashIntensity: number;  // 1 -> 0 fast radiant veil
}

export interface ControllerState {
  source: InputSource;
  deviceName: string;
  // Analog sticks (-1..1, Y positive = up)
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  // Analog triggers (0..1)
  l2: number;
  r2: number;
  // D-pad direction (-1 = neutral, 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW)
  dpad: number;
  // Face buttons
  cross: boolean;
  circle: boolean;
  square: boolean;
  triangle: boolean;
  // Shoulder & system buttons
  l1: boolean;
  r1: boolean;
  l3: boolean;
  r3: boolean;
  create: boolean;
  options: boolean;
  touchpadClick: boolean;
  mute: boolean;
  // Motion sensors (normalized & filtered)
  gyroX: number;           // Pitch angular velocity (-1..1)
  gyroY: number;           // Yaw angular velocity (-1..1)
  gyroZ: number;           // Roll angular velocity (-1..1)
  accelX: number;          // Gravity X (-1..1)
  accelY: number;          // Gravity Y (-1..1)
  accelZ: number;          // Gravity Z (-1..1)
  tiltX: number;           // Filtered tilt vector X (-1..1)
  tiltY: number;           // Filtered tilt vector Y (-1..1)
  shakeEnergy: number;     // Instantaneous impulse magnitude (0..1+)
  // Touchpad finger 1
  touchActive: boolean;
  touchX: number;          // 0..1
  touchY: number;          // 0..1
  // Edge-triggered one-frame flags
  bloomTriggered: boolean;
  l1Pressed: boolean;
  r1Pressed: boolean;
  l3Pressed: boolean;
  optionsPressed: boolean;
  touchpadClicked: boolean;
  mutePressed: boolean;
  worldSwitchTarget: WorldId | null;
}

export interface SensorActivityFlags {
  harmony: number;   // 0..1 glow decay
  space: number;
  tension: number;
  gravity: number;
  ribbon: number;
  drone: number;
  bloom: number;
  octave: number;
}

export interface AudioMetrics {
  rms: number;          // 0..1 overall loudness
  subEnergy: number;    // 0..1 sub-bass energy (<120Hz)
  midEnergy: number;    // 0..1 mid energy
  highEnergy: number;   // 0..1 high shimmer energy
  transient: number;    // 0..1 rapid onset detector
}
