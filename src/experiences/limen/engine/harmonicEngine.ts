import { clamp, safeFinite } from '@shared/math';
import type {
  ActiveHarmony,
  ChordDefinition,
  ModulationType,
  SingularityState,
  WorldConfig,
  WorldId,
} from './types';

export { clamp, safeFinite };

const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFreq(midi: number): number {
  const safeMidi = clamp(midi, 12, 127);
  return 440 * Math.pow(2, (safeMidi - 69) / 12);
}

export function midiToNoteName(midi: number, preferSharps = false): string {
  const rounded = Math.round(clamp(midi, 0, 127));
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  const names = preferSharps ? NOTE_NAMES_SHARP : NOTE_NAMES_FLAT;
  return `${names[pc]}${octave}`;
}

export const WORLDS: readonly WorldConfig[] = [
  {
    id: 0,
    code: '01 // NOCTURNE',
    label: 'NOCTURNE',
    subtitle: 'Romantic Minor · Bowed Felt & Deep Sustain',
    keyCenter: 'G minor',
    primaryHex: '#E5C590',
    secondaryHex: '#A6ADB8',
    accentHex: '#F3DFBA',
    lightbarRgb: { r: 220, g: 175, b: 105 },
    osc1Type: 'triangle',
    osc2Type: 'sawtooth',
    detuneCents: 6.5,
    baseCutoffHz: 920,
    filterQ: 1.6,
    attackSec: 0.28,
    releaseSec: 1.9,
    subGain: 0.28,
    pluckMix: 0.22,
    pluckFmRatio: 2.0,
    delayTimeL: 0.375,
    delayTimeR: 0.5625,
    delayFeedback: 0.42,
    reverbMix: 0.48,
    arpPattern: [0.5, 0.5, 0.5, 0.5, 0.75, 0.25],
    arpBpm: 76,
    geometryMode: 'nocturne',
    r2WallStart: 0xa4,
    r2WallEnd: 0xc2,
    r2WallForce: 0xdc,
    l2PulseFreq: 18,
    l2PulseAmp: 0x55,
    chords: {
      center: {
        name: 'Gm9',
        rootPc: 7,
        pitchClasses: [7, 10, 2, 5, 9],
        extensions: [9, 0, 2, 5, 7],
        tension: 0.22,
      },
      sectors: [
        { name: 'EbMaj7#11', rootPc: 3, pitchClasses: [3, 7, 10, 2, 9], extensions: [9, 2, 5, 7, 10], tension: 0.35 },
        { name: 'Cm9', rootPc: 0, pitchClasses: [0, 3, 7, 10, 2], extensions: [2, 5, 7, 9, 10], tension: 0.28 },
        { name: 'D7b9', rootPc: 2, pitchClasses: [2, 6, 9, 0, 3], extensions: [3, 6, 9, 10, 0], tension: 0.72 },
        { name: 'AbMaj7 (bII)', rootPc: 8, pitchClasses: [8, 0, 3, 7, 10], extensions: [10, 2, 3, 7, 8], tension: 0.58 },
        { name: 'F13sus4', rootPc: 5, pitchClasses: [5, 10, 0, 3, 2], extensions: [2, 5, 7, 9, 0], tension: 0.44 },
        { name: 'BbMaj9', rootPc: 10, pitchClasses: [10, 2, 5, 9, 0], extensions: [0, 4, 5, 9, 10], tension: 0.25 },
        { name: 'G7/B (V/iv)', rootPc: 11, pitchClasses: [11, 2, 5, 7, 9], extensions: [9, 0, 2, 5, 7], tension: 0.64 },
        { name: 'A7#11 (V/V)', rootPc: 9, pitchClasses: [9, 1, 4, 7, 3], extensions: [3, 6, 7, 9, 1], tension: 0.76 },
      ],
      tonic: { name: 'Gm(add9)', rootPc: 7, pitchClasses: [7, 10, 2, 7, 9], extensions: [9, 2, 5, 7, 10], tension: 0.08 },
      mediant: { name: 'BMaj7#11', rootPc: 11, pitchClasses: [11, 3, 6, 10, 5], extensions: [5, 8, 10, 1, 3], tension: 0.56 },
      dominant: { name: 'D7alt', rootPc: 2, pitchClasses: [2, 6, 10, 0, 3], extensions: [3, 5, 8, 10, 0], tension: 0.88 },
      parallel: { name: 'GMaj9', rootPc: 7, pitchClasses: [7, 11, 2, 6, 9], extensions: [9, 1, 4, 6, 11], tension: 0.3 },
    },
  },
  {
    id: 1,
    code: '02 // GLASS',
    label: 'GLASS',
    subtitle: 'Open Lydian · Crystalline Plucks & 7/8 Cascades',
    keyCenter: 'D Lydian',
    primaryHex: '#9AE6FF',
    secondaryHex: '#EBF8FF',
    accentHex: '#C4F1FF',
    lightbarRgb: { r: 120, g: 215, b: 255 },
    osc1Type: 'triangle',
    osc2Type: 'sine',
    detuneCents: 3.2,
    baseCutoffHz: 2300,
    filterQ: 2.1,
    attackSec: 0.04,
    releaseSec: 1.35,
    subGain: 0.2,
    pluckMix: 0.65,
    pluckFmRatio: 3.0,
    delayTimeL: 0.268, // Polyrhythmic dotted feel
    delayTimeR: 0.357,
    delayFeedback: 0.48,
    reverbMix: 0.42,
    arpPattern: [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25], // 7/8 subdivision cascade
    arpBpm: 118,
    geometryMode: 'glass',
    r2WallStart: 0xa6,
    r2WallEnd: 0xbe,
    r2WallForce: 0xc8,
    l2PulseFreq: 28,
    l2PulseAmp: 0x45,
    chords: {
      center: {
        name: 'DMaj9',
        rootPc: 2,
        pitchClasses: [2, 6, 9, 1, 4],
        extensions: [4, 8, 9, 11, 1],
        tension: 0.18,
      },
      sectors: [
        { name: 'E(add9)/D', rootPc: 2, pitchClasses: [2, 4, 8, 11, 6], extensions: [6, 8, 11, 1, 4], tension: 0.34 },
        { name: 'F#m11', rootPc: 6, pitchClasses: [6, 9, 1, 4, 11], extensions: [11, 1, 4, 8, 9], tension: 0.3 },
        { name: 'G#m7b5', rootPc: 8, pitchClasses: [8, 11, 2, 6, 9], extensions: [9, 1, 4, 6, 11], tension: 0.62 },
        { name: 'A(add9)', rootPc: 9, pitchClasses: [9, 1, 4, 11, 6], extensions: [6, 8, 11, 1, 4], tension: 0.22 },
        { name: 'Bm9', rootPc: 11, pitchClasses: [11, 2, 6, 9, 1], extensions: [1, 4, 6, 8, 11], tension: 0.26 },
        { name: 'C#m7sus4', rootPc: 1, pitchClasses: [1, 6, 8, 11, 4], extensions: [4, 6, 8, 11, 2], tension: 0.42 },
        { name: 'D6/9#11', rootPc: 2, pitchClasses: [2, 6, 8, 11, 4], extensions: [4, 8, 9, 11, 1], tension: 0.38 },
        { name: 'Asus2/E', rootPc: 4, pitchClasses: [4, 9, 11, 4, 6], extensions: [6, 8, 11, 1, 4], tension: 0.28 },
      ],
      tonic: { name: 'Dsus2(add#11)', rootPc: 2, pitchClasses: [2, 4, 8, 9, 1], extensions: [1, 4, 6, 8, 11], tension: 0.1 },
      mediant: { name: 'FMaj9#11', rootPc: 5, pitchClasses: [5, 9, 0, 4, 11], extensions: [11, 2, 4, 7, 9], tension: 0.54 },
      dominant: { name: 'A13#11', rootPc: 9, pitchClasses: [9, 1, 3, 7, 6], extensions: [6, 8, 11, 1, 3], tension: 0.78 },
      parallel: { name: 'Dm9(11)', rootPc: 2, pitchClasses: [2, 5, 9, 0, 4], extensions: [4, 7, 9, 0, 2], tension: 0.45 },
    },
  },
  {
    id: 2,
    code: '03 // MONOLITH',
    label: 'MONOLITH',
    subtitle: 'Dark Shoegaze · Tape Swarms & Tectonic Sub',
    keyCenter: 'C# Phrygian',
    primaryHex: '#E0635A',
    secondaryHex: '#9C8A88',
    accentHex: '#F2A29B',
    lightbarRgb: { r: 215, g: 58, b: 48 },
    osc1Type: 'sawtooth',
    osc2Type: 'sawtooth',
    detuneCents: 16.5,
    baseCutoffHz: 640,
    filterQ: 2.8,
    attackSec: 0.52,
    releaseSec: 2.8,
    subGain: 0.42,
    pluckMix: 0.16,
    pluckFmRatio: 1.5,
    delayTimeL: 0.52,
    delayTimeR: 0.78,
    delayFeedback: 0.58,
    reverbMix: 0.68,
    arpPattern: [1.0, 0.75, 0.75, 1.5],
    arpBpm: 62,
    geometryMode: 'monolith',
    r2WallStart: 0x9c,
    r2WallEnd: 0xc6,
    r2WallForce: 0xff,
    l2PulseFreq: 12,
    l2PulseAmp: 0x8a,
    chords: {
      center: {
        name: 'C#m(addb9)',
        rootPc: 1,
        pitchClasses: [1, 4, 8, 11, 2],
        extensions: [2, 6, 8, 11, 4],
        tension: 0.42,
      },
      sectors: [
        { name: 'DMaj7/C#', rootPc: 1, pitchClasses: [1, 2, 6, 9, 1], extensions: [4, 6, 9, 11, 2], tension: 0.55 },
        { name: 'AMaj7#11', rootPc: 9, pitchClasses: [9, 1, 4, 8, 3], extensions: [3, 6, 8, 11, 1], tension: 0.36 },
        { name: 'F#m9', rootPc: 6, pitchClasses: [6, 9, 1, 4, 8], extensions: [8, 11, 1, 4, 6], tension: 0.32 },
        { name: 'B7sus4(b9)', rootPc: 11, pitchClasses: [11, 4, 6, 9, 0], extensions: [0, 4, 6, 9, 11], tension: 0.74 },
        { name: 'EMaj9', rootPc: 4, pitchClasses: [4, 8, 11, 3, 6], extensions: [6, 10, 11, 3, 4], tension: 0.24 },
        { name: 'G#m(b6)', rootPc: 8, pitchClasses: [8, 11, 3, 4, 6], extensions: [6, 11, 1, 3, 4], tension: 0.6 },
        { name: 'D#dim7', rootPc: 3, pitchClasses: [3, 6, 9, 0, 3], extensions: [6, 9, 0, 2, 4], tension: 0.84 },
        { name: 'C#5(sus4)', rootPc: 1, pitchClasses: [1, 6, 8, 1, 6], extensions: [6, 8, 11, 1, 4], tension: 0.3 },
      ],
      tonic: { name: 'C#m9 (Cathedral)', rootPc: 1, pitchClasses: [1, 4, 8, 11, 3], extensions: [3, 6, 8, 11, 1], tension: 0.12 },
      mediant: { name: 'BbMaj7#5', rootPc: 10, pitchClasses: [10, 2, 6, 9, 0], extensions: [0, 4, 6, 9, 10], tension: 0.68 },
      dominant: { name: 'G#7b9#5', rootPc: 8, pitchClasses: [8, 0, 4, 6, 9], extensions: [9, 0, 3, 6, 8], tension: 0.92 },
      parallel: { name: 'C#Maj9', rootPc: 1, pitchClasses: [1, 5, 8, 0, 3], extensions: [3, 7, 8, 0, 5], tension: 0.25 },
    },
  },
  {
    id: 3,
    code: '04 // FRACTAL',
    label: 'FRACTAL',
    subtitle: 'Electro-Acoustic · Glassy FM Bells & Polyrhythm',
    keyCenter: 'E Dorian',
    primaryHex: '#B794F6',
    secondaryHex: '#F3EFE6',
    accentHex: '#DDD0FB',
    lightbarRgb: { r: 168, g: 118, b: 245 },
    osc1Type: 'sine',
    osc2Type: 'triangle',
    detuneCents: 4.5,
    baseCutoffHz: 1850,
    filterQ: 3.4,
    attackSec: 0.025,
    releaseSec: 1.15,
    subGain: 0.26,
    pluckMix: 0.72,
    pluckFmRatio: 3.5,
    delayTimeL: 0.214,
    delayTimeR: 0.321,
    delayFeedback: 0.46,
    reverbMix: 0.44,
    arpPattern: [0.25, 0.5, 0.25, 0.25, 0.5], // 5/4 syncopated kinetic pulse
    arpBpm: 126,
    geometryMode: 'fractal',
    r2WallStart: 0xa8,
    r2WallEnd: 0xc0,
    r2WallForce: 0xd4,
    l2PulseFreq: 34,
    l2PulseAmp: 0x66,
    chords: {
      center: {
        name: 'Em11',
        rootPc: 4,
        pitchClasses: [4, 7, 11, 2, 9],
        extensions: [9, 1, 4, 6, 11],
        tension: 0.24,
      },
      sectors: [
        { name: 'A13', rootPc: 9, pitchClasses: [9, 1, 4, 7, 6], extensions: [6, 11, 1, 4, 7], tension: 0.4 },
        { name: 'CMaj7#5', rootPc: 0, pitchClasses: [0, 4, 8, 11, 2], extensions: [2, 6, 8, 11, 4], tension: 0.66 },
        { name: 'F#m9', rootPc: 6, pitchClasses: [6, 9, 1, 4, 8], extensions: [8, 11, 1, 4, 9], tension: 0.32 },
        { name: 'B7b13', rootPc: 11, pitchClasses: [11, 3, 7, 9, 0], extensions: [0, 3, 6, 9, 11], tension: 0.8 },
        { name: 'GMaj9#11', rootPc: 7, pitchClasses: [7, 11, 2, 6, 1], extensions: [1, 4, 6, 9, 11], tension: 0.34 },
        { name: 'C#m7b5', rootPc: 1, pitchClasses: [1, 4, 7, 11, 2], extensions: [2, 6, 7, 11, 4], tension: 0.58 },
        { name: 'D(add9)/F#', rootPc: 6, pitchClasses: [6, 9, 2, 4, 1], extensions: [1, 4, 6, 9, 11], tension: 0.28 },
        { name: 'Em(Maj9)', rootPc: 4, pitchClasses: [4, 7, 11, 3, 6], extensions: [6, 9, 11, 3, 4], tension: 0.62 },
      ],
      tonic: { name: 'Em9', rootPc: 4, pitchClasses: [4, 7, 11, 2, 6], extensions: [6, 9, 11, 2, 4], tension: 0.1 },
      mediant: { name: 'AbMaj9#11', rootPc: 8, pitchClasses: [8, 0, 3, 7, 2], extensions: [2, 5, 7, 10, 0], tension: 0.6 },
      dominant: { name: 'B7#9b13', rootPc: 11, pitchClasses: [11, 3, 7, 9, 2], extensions: [2, 5, 7, 9, 3], tension: 0.9 },
      parallel: { name: 'EMaj9', rootPc: 4, pitchClasses: [4, 8, 11, 3, 6], extensions: [6, 10, 11, 3, 8], tension: 0.28 },
    },
  },
];

export function getWorldConfig(id: WorldId): WorldConfig {
  return WORLDS[id] ?? WORLDS[0];
}

/**
 * Nearest-neighbor voice-leading:
 * Voice 0 anchors the bass root cleanly near `bassAnchor` (default ~48 + octaveShift*12),
 * while upper voices (1..N-1) find the permutation of target pitch classes that minimizes
 * total absolute semitone displacement from previous voices, keeping voicings compact and smooth.
 */
export function voiceLeadChord(
  prevNotes: readonly number[] | null,
  targetPitchClasses: readonly number[],
  octaveOffset = 0
): number[] {
  const safeOctave = clamp(Math.round(octaveOffset), -2, 2);
  const shift = safeOctave * 12;
  const count = targetPitchClasses.length;
  if (count === 0) return [];

  const rootPc = ((targetPitchClasses[0] % 12) + 12) % 12;
  const bassCenter = 54 + shift; // F#3 / G3 chamber bass baseline (sub-osc plays octave below)

  // Place bass voice nearest to previous bass (or bassCenter) within [48+shift, 59+shift]
  const bassTargetRef = prevNotes && prevNotes.length > 0 ? prevNotes[0] : bassCenter;
  const bassMin = 48 + shift;
  const bassMax = 59 + shift;
  let bestBass = nearestMidiForPc(rootPc, bassTargetRef, bassMin, bassMax);
  bestBass = clamp(bestBass, 31, 72);

  if (count === 1) return [bestBass];

  const upperPcs = targetPitchClasses.slice(1).map((pc) => ((pc % 12) + 12) % 12);
  const upperMin = Math.max(bestBass + 2, 53 + shift);
  const upperMax = Math.min(84 + shift, 96);

  // If no previous upper voices, build a balanced open voicing rising above bass
  if (!prevNotes || prevNotes.length < count) {
    const result = [bestBass];
    let cursor = bestBass + 2;
    for (let i = 0; i < upperPcs.length; i++) {
      const pc = upperPcs[i];
      let note = cursor;
      while (((note % 12) + 12) % 12 !== pc) {
        note++;
      }
      if (note > upperMax) note -= 12;
      result.push(note);
      cursor = note + 1;
    }
    return result;
  }

  const prevUpper = prevNotes.slice(1, count);
  const n = upperPcs.length;

  // For n <= 4 (5-voice chord has 4 upper voices => 4! = 24 permutations), exact optimal assignment!
  const perms = generatePermutations(n);
  let bestCost = Number.POSITIVE_INFINITY;
  let bestUpper: number[] = [];

  for (let p = 0; p < perms.length; p++) {
    const perm = perms[p];
    let cost = 0;
    const candidate = new Array<number>(n);

    for (let i = 0; i < n; i++) {
      const pc = upperPcs[perm[i]];
      const prev = prevUpper[i];
      const mapped = nearestMidiForPc(pc, prev, upperMin, upperMax);
      candidate[i] = mapped;
      cost += Math.abs(mapped - prev);
    }

    // Penalize duplicate unison clashes or extreme spread to preserve lush studio voicings
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (candidate[i] === candidate[j]) {
          cost += 9;
        }
      }
    }

    if (cost < bestCost) {
      bestCost = cost;
      bestUpper = candidate;
    }
  }

  // Sort upper voices low-to-high so oscillator registers stay clean and non-crossing
  bestUpper.sort((a, b) => a - b);
  return [bestBass, ...bestUpper];
}

function nearestMidiForPc(pc: number, target: number, minMidi: number, maxMidi: number): number {
  let best = minMidi;
  let bestDist = Number.POSITIVE_INFINITY;
  const startOct = Math.floor(minMidi / 12) - 1;
  const endOct = Math.ceil(maxMidi / 12) + 1;

  for (let oct = startOct; oct <= endOct; oct++) {
    const midi = oct * 12 + pc;
    if (midi < minMidi || midi > maxMidi) continue;
    const dist = Math.abs(midi - target);
    if (dist < bestDist) {
      bestDist = dist;
      best = midi;
    }
  }

  // Fallback if range is narrower than 12 semitones
  if (!Number.isFinite(bestDist)) {
    const approxOct = Math.round((target - pc) / 12);
    return clamp(approxOct * 12 + pc, 28, 96);
  }
  return best;
}

const PERM_CACHE = new Map<number, number[][]>();

function generatePermutations(n: number): number[][] {
  const cached = PERM_CACHE.get(n);
  if (cached) return cached;
  const results: number[][] = [];
  const arr = Array.from({ length: n }, (_, i) => i);

  function permute(start: number) {
    if (start === n) {
      results.push(arr.slice());
      return;
    }
    for (let i = start; i < n; i++) {
      const tmp = arr[start];
      arr[start] = arr[i];
      arr[i] = tmp;
      permute(start + 1);
      arr[i] = arr[start];
      arr[start] = tmp;
    }
  }

  permute(0);
  PERM_CACHE.set(n, results);
  return results;
}

export function resolveModulation(buttons: {
  cross: boolean;
  circle: boolean;
  square: boolean;
  triangle: boolean;
}): ModulationType {
  // Priority: Dominant (Square) > Parallel (Triangle) > Mediant (Circle) > Tonic (Cross)
  if (buttons.square) return 'dominant';
  if (buttons.triangle) return 'parallel';
  if (buttons.circle) return 'mediant';
  if (buttons.cross) return 'tonic';
  return 'none';
}

export function selectChordFromStick(
  world: WorldConfig,
  lx: number,
  ly: number,
  modulation: ModulationType,
  prevNotes: readonly number[] | null,
  octaveOffset = 0,
  forceTonicResolution = false
): ActiveHarmony {
  const safeLx = clamp(lx, -1, 1);
  const safeLy = clamp(ly, -1, 1);
  const mag = Math.hypot(safeLx, safeLy);

  let chord: ChordDefinition;
  let sectorIndex = -1;

  if (forceTonicResolution) {
    chord = world.chords.tonic;
  } else if (modulation !== 'none') {
    chord = world.chords[modulation];
  } else if (mag < 0.26) {
    chord = world.chords.center;
  } else {
    // Map stick angle (0..2PI) into 8 directional harmonic sectors
    const angle = Math.atan2(safeLy, safeLx); // -PI..PI
    const normalized = (angle + Math.PI * 2 + Math.PI / 8) % (Math.PI * 2);
    sectorIndex = Math.floor((normalized / (Math.PI * 2)) * 8) % 8;
    chord = world.chords.sectors[sectorIndex] ?? world.chords.center;
  }

  const preferSharps = world.id === 1 || world.id === 2 || world.id === 3;
  const midiNotes = voiceLeadChord(prevNotes, chord.pitchClasses, octaveOffset);
  const noteNames = midiNotes.map((m) => midiToNoteName(m, preferSharps));

  return {
    chordName: chord.name,
    rootPc: chord.rootPc,
    midiNotes,
    noteNames,
    extensions: chord.extensions,
    tension: forceTonicResolution ? 0.05 : chord.tension,
    modulation: forceTonicResolution ? 'tonic' : modulation,
    sectorIndex,
  };
}

/**
 * Quantizes touchpad X/Y (0..1) to upper chord extensions (9ths, 11ths, #11s, 13ths)
 * across a sparkling high register (C5..G6).
 */
export function quantizeTouchpadNote(
  harmony: ActiveHarmony,
  touchX: number,
  touchY: number,
  octaveOffset = 0
): number {
  const x = clamp(touchX, 0, 1);
  const y = clamp(touchY, 0, 1);
  const pool = harmony.extensions.length > 0 ? harmony.extensions : [harmony.rootPc];

  // Build 2 octaves of upper extensions sorted ascending
  const notes: number[] = [];
  const baseOct = 5 + clamp(Math.round(octaveOffset * 0.5), -1, 1);
  for (let oct = baseOct; oct <= baseOct + 1; oct++) {
    for (let i = 0; i < pool.length; i++) {
      notes.push((oct + 1) * 12 + (((pool[i] % 12) + 12) % 12));
    }
  }
  notes.sort((a, b) => a - b);

  // X sweeps pitch across the extension ladder; Y adds subtle octave shimmer lift near top
  const combined = clamp(x * 0.82 + (1 - y) * 0.18, 0, 0.9999);
  const idx = Math.floor(combined * notes.length);
  return clamp(notes[idx] ?? 72, 60, 103);
}

export const R2_WALL_THRESHOLD = 0.72;
export const SINGULARITY_CHARGE_SECONDS = 2.5;
export const SINGULARITY_DECAY_SECONDS = 7.0;

export function createInitialSingularityState(): SingularityState {
  return {
    phase: 'idle',
    charge: 0,
    resolutionDecay: 0,
    flashIntensity: 0,
  };
}

/**
 * Updates the hidden "Resonance Singularity" climax state machine.
 * - Hold tension modulation (square or triangle) AND push R2 > 0.72 past wall for ~2.5s.
 * - Once charged (`armed`), releasing R2 (< 0.52) triggers the colossal consonant resolution!
 */
export function updateSingularityState(
  prev: SingularityState,
  dt: number,
  r2: number,
  modulation: ModulationType
): { next: SingularityState; justResolved: boolean } {
  const safeDt = clamp(dt, 0, 0.25);
  const holdingTension = modulation === 'dominant' || modulation === 'parallel';
  const pastWall = r2 >= R2_WALL_THRESHOLD;
  let justResolved = false;

  let { phase, charge, resolutionDecay, flashIntensity } = prev;

  // Always decay resolution tail & flash smoothly
  if (resolutionDecay > 0) {
    resolutionDecay = Math.max(0, resolutionDecay - safeDt / SINGULARITY_DECAY_SECONDS);
  }
  if (flashIntensity > 0) {
    flashIntensity = Math.max(0, flashIntensity - safeDt * 1.4);
  }

  if (phase === 'armed') {
    if (r2 < 0.52) {
      // Trigger colossal consonant resolution!
      phase = 'resolving';
      charge = 0;
      resolutionDecay = 1.0;
      flashIntensity = 1.0;
      justResolved = true;
    } else {
      charge = 1.0;
    }
  } else if (holdingTension && pastWall) {
    charge = Math.min(1.0, charge + safeDt / SINGULARITY_CHARGE_SECONDS);
    phase = charge >= 1.0 ? 'armed' : 'charging';
  } else {
    charge = Math.max(0, charge - safeDt * 0.65);
    if (resolutionDecay > 0.01) {
      phase = 'resolving';
    } else if (charge > 0.01) {
      phase = 'charging';
    } else {
      phase = 'idle';
    }
  }

  return {
    next: { phase, charge, resolutionDecay, flashIntensity },
    justResolved,
  };
}
