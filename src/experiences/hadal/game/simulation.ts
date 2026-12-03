import { createDefaultOutputState } from './input';
import {
  type AppState,
  type AudioEvent,
  type BreachState,
  type ControllerState,
  type DecoyBuoy,
  type DecryptionState,
  type DualSenseOutputState,
  type EchoHit,
  type ExtractionState,
  type HudSnapshot,
  type PendingAudioEcho,
  type PlayMode,
  type ResonatorSequenceState,
  type SonarWave,
  type StalkerEntity,
} from './types';
import {
  bearingDegrees,
  castRayAgainstWorld,
  createTrenchWorld,
  resolveCircleWorldCollision,
  type CircleWallCollision,
  type RayHitResult,
  type TrenchWorld,
  yToDepthMeters,
} from './world';

const PLAYER_RADIUS = 18;
const MAX_SONAR_WAVES = 8;
const MAX_ECHO_HITS = 520;
const MAX_DECOYS_ACTIVE = 3;
const MAX_PENDING_ECHOES = 36;
const SONAR_WAVE_SPEED = 420; // world units/sec
const HYDROPHONE_HALF_CONE = 0.42; // ~24 deg half-width
const DOCK_RANGE = 76;

export interface PassiveShimmer {
  x: number;
  y: number;
  intensity: number;
  kind: 'relic' | 'stalker' | 'vent' | 'monolith';
}

export interface GameSimulation {
  appState: AppState;
  playMode: PlayMode;
  world: TrenchWorld;
  time: number;
  elapsedSeconds: number;
  hitstop: number;
  cameraShake: number;

  // Player bathysphere
  playerX: number;
  playerY: number;
  playerVx: number;
  playerVy: number;
  playerHeading: number;
  hydrophoneAngle: number;
  hull: number;
  noiseDb: number;
  silentRunning: boolean;
  inVent: boolean;
  passiveBoost: boolean;
  decoys: number;
  maxDecoys: number;

  // Checkpoint
  checkpointX: number;
  checkpointY: number;
  checkpointDepth: number;

  // R2 sonar capacitor tracking
  r2Prev: number;
  r2PeakDuringCharge: number;
  r2DetentFiredThisPull: boolean;
  sonarCooldown: number;
  sonarFlashTimer: number;

  // Stalker ("ANOMALY-00")
  stalker: StalkerEntity;
  threatLevel: number; // 0..5

  // Pooled active effects (zero per-frame GC)
  waves: SonarWave[];
  echoes: EchoHit[];
  echoCursor: number;
  decoysActive: DecoyBuoy[];
  pendingAudioEchoes: PendingAudioEcho[];
  shimmers: PassiveShimmer[];

  // Sub-modes
  extraction: ExtractionState;
  decryption: DecryptionState;
  resonator: ResonatorSequenceState;
  breach: BreachState;

  // Narrative / progress
  unlockedLogIds: string[];
  latestLogId: string | null;
  statusBanner: string;
  statusBannerTimer: number;
  statusBannerTone: 'phosphor' | 'amber' | 'crimson';
  victory: boolean;
  pingsFired: number;
  breachesSurvived: number;
  heartbeatPhase: number;
  hapticPulseTimer: number;
  hapticPulseLeft: number;
  hapticPulseRight: number;

  // Output DualSense hardware commands & audio event queue
  dualsenseOut: DualSenseOutputState;
  audioEvents: AudioEvent[];

  // Scratch structs for collision/raycast
  _rayHit: RayHitResult;
  _colHit: CircleWallCollision;
}

export function wrapAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

export function shortestAngleDiff(a: number, b: number): number {
  let diff = ((a - b + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createInitialStalker(world: TrenchWorld): StalkerEntity {
  const start = world.patrolWaypoints[0];
  const segments = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const radius = i === 0 ? 28 : Math.max(9, 26 * (1 - t * 0.68));
    segments.push({
      x: start.x - i * 24,
      y: start.y - i * 8,
      radius,
    });
  }
  return {
    x: start.x,
    y: start.y,
    vx: 0,
    vy: 0,
    heading: Math.PI * 0.5,
    state: 'DRIFTING',
    alertLevel: 0,
    targetX: start.x,
    targetY: start.y,
    investigateTimer: 0,
    disengageTimer: 0,
    groanTimer: 2.8,
    lastIlluminated: -10,
    patrolIndex: 1,
    segments,
  };
}

export function createSimulation(autostart = false): GameSimulation {
  const world = createTrenchWorld();

  const waves: SonarWave[] = [];
  for (let i = 0; i < MAX_SONAR_WAVES; i++) {
    waves.push({
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 400,
      speed: SONAR_WAVE_SPEED,
      power: 1,
      coneAngle: 0,
      coneHalfWidth: Math.PI,
      origin: 'player',
      hue: 'phosphor',
      rayCount: 64,
    });
  }

  const echoes: EchoHit[] = [];
  for (let i = 0; i < MAX_ECHO_HITS; i++) {
    echoes.push({
      x: 0,
      y: 0,
      intensity: 0,
      kind: 'rock',
      hue: 'phosphor',
      age: 99,
    });
  }

  const decoysActive: DecoyBuoy[] = [];
  for (let i = 0; i < MAX_DECOYS_ACTIVE; i++) {
    decoysActive.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 14,
      pingTimer: 0,
    });
  }

  return {
    appState: autostart ? 'playing' : 'title',
    playMode: 'NAVIGATION',
    world,
    time: 0,
    elapsedSeconds: 0,
    hitstop: 0,
    cameraShake: 0,

    playerX: world.spawn.x,
    playerY: world.spawn.y,
    playerVx: 0,
    playerVy: 0,
    playerHeading: Math.PI * 0.5,
    hydrophoneAngle: Math.PI * 0.5,
    hull: 100,
    noiseDb: 18,
    silentRunning: false,
    inVent: false,
    passiveBoost: false,
    decoys: 3,
    maxDecoys: 4,

    checkpointX: world.spawn.x,
    checkpointY: world.spawn.y,
    checkpointDepth: yToDepthMeters(world.spawn.y),

    r2Prev: 0,
    r2PeakDuringCharge: 0,
    r2DetentFiredThisPull: false,
    sonarCooldown: 0,
    sonarFlashTimer: 0,

    stalker: createInitialStalker(world),
    threatLevel: 0,

    waves,
    echoes,
    echoCursor: 0,
    decoysActive,
    pendingAudioEchoes: [],
    shimmers: [],

    extraction: {
      relicIndex: 0,
      ringIndex: 0,
      totalRings: 3,
      dialAngle: 0,
      lastTickAngle: 0,
      sweetSpotError: Math.PI,
      inSweetSpot: false,
      sweetSpotNotified: false,
      r2Tension: 0,
      r2PrevTension: 0,
      holdProgress: 0,
      overTorqueFlash: 0,
      pinSeatedFlash: 0,
      targetMin: 0.4,
      targetMax: 0.6,
      overTorqueLimit: 0.84,
    },

    decryption: {
      relicIndex: 0,
      tunerPos: 0.15,
      targetFreq: 0.5,
      phaseCoherence: 0,
      lockProgress: 0,
      decoded: false,
      revealTimer: 0,
    },

    resonator: {
      phase: 'AWAIT_PING',
      pingCount: 0,
      cardinalIndex: 0,
      cardinalAngles: [0.65, 2.35, 1.57],
      cardinalHold: 0,
      resonanceHold: 0,
      tunerPos: 0.12,
      targetPhase: 0.62,
      phaseHold: 0,
      completionTimer: 0,
    },

    breach: {
      active: false,
      clampProgress: 0,
      timeRemaining: 8.5,
      source: 'stalker',
      ruptureAngle: 0,
    },

    unlockedLogIds: [],
    latestLogId: null,
    statusBanner: 'DESCENT INITIATED · SQUEEZE R2 / SPACE TO PING TRENCH',
    statusBannerTimer: 6.5,
    statusBannerTone: 'phosphor',
    victory: false,
    pingsFired: 0,
    breachesSurvived: 0,
    heartbeatPhase: 0,
    hapticPulseTimer: 0,
    hapticPulseLeft: 0,
    hapticPulseRight: 0,

    dualsenseOut: createDefaultOutputState(),
    audioEvents: [],

    _rayHit: { hit: false, dist: 0, x: 0, y: 0, kind: 'rock' },
    _colHit: {
      collided: false,
      pushX: 0,
      pushY: 0,
      normalX: 0,
      normalY: 0,
      impactKind: 'rock',
    },
  };
}

export function triggerBanner(
  sim: GameSimulation,
  text: string,
  tone: 'phosphor' | 'amber' | 'crimson' = 'phosphor',
  duration = 4.2
): void {
  sim.statusBanner = text;
  sim.statusBannerTone = tone;
  sim.statusBannerTimer = duration;
}

export function triggerHapticPulse(
  sim: GameSimulation,
  left: number,
  right: number,
  duration: number
): void {
  sim.hapticPulseLeft = Math.max(sim.hapticPulseLeft, left);
  sim.hapticPulseRight = Math.max(sim.hapticPulseRight, right);
  sim.hapticPulseTimer = Math.max(sim.hapticPulseTimer, duration);
}

function pushEchoHit(
  sim: GameSimulation,
  x: number,
  y: number,
  intensity: number,
  kind: EchoHit['kind'],
  hue: EchoHit['hue']
): void {
  const slot = sim.echoes[sim.echoCursor];
  sim.echoCursor = (sim.echoCursor + 1) % MAX_ECHO_HITS;
  slot.x = x;
  slot.y = y;
  slot.intensity = intensity;
  slot.kind = kind;
  slot.hue = hue;
  slot.age = 0;
}

export function emitSonarWave(
  sim: GameSimulation,
  x: number,
  y: number,
  power: number,
  coneAngle: number,
  coneHalfWidth: number,
  origin: SonarWave['origin'],
  hue: SonarWave['hue']
): void {
  // Reuse inactive wave slot or oldest slot
  let wave = sim.waves.find((w) => !w.active);
  if (!wave) {
    wave = sim.waves[0];
  }

  wave.active = true;
  wave.x = x;
  wave.y = y;
  wave.radius = 10;
  wave.maxRadius = origin === 'resonator' ? 760 : power >= 0.8 ? 640 : 285;
  wave.speed = origin === 'resonator' ? 350 : SONAR_WAVE_SPEED;
  wave.power = power;
  wave.coneAngle = coneAngle;
  wave.coneHalfWidth = coneHalfWidth;
  wave.origin = origin;
  wave.hue = hue;
  wave.rayCount = power >= 0.8 ? 108 : 34;

  // Immediate raycast for discrete wall echoes (scheduled in audio by distance!)
  const rayCount = wave.rayCount;
  const startAngle = coneAngle - coneHalfWidth;
  const span = coneHalfWidth * 2;
  let audioEchoBucket = 0;

  for (let i = 0; i < rayCount; i++) {
    const frac = rayCount === 1 ? 0.5 : i / (rayCount - 1);
    const angle = startAngle + frac * span;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const hit = castRayAgainstWorld(sim.world, x, y, dx, dy, wave.maxRadius, sim._rayHit);

    if (hit.hit) {
      const distNorm = 1 - hit.dist / wave.maxRadius;
      const intensity = Math.max(0.25, Math.min(1, 0.35 + distNorm * 0.75 * power));
      const echoHue: EchoHit['hue'] =
        hit.kind === 'monolith'
          ? 'harmonic'
          : hit.kind === 'debris' || hit.kind === 'seal'
            ? 'amber'
            : hue;

      // Delay visual hit slightly by setting negative age = -arrivalTime so it paints right as wave arrives!
      const arrival = hit.dist / wave.speed;
      const slot = sim.echoes[sim.echoCursor];
      sim.echoCursor = (sim.echoCursor + 1) % MAX_ECHO_HITS;
      slot.x = hit.x;
      slot.y = hit.y;
      slot.intensity = intensity;
      slot.kind = hit.kind;
      slot.hue = echoHue;
      slot.age = -arrival;

      // Schedule a clean sample of discrete wall-bounce audio echoes (up to 6 per ping)
      if (
        origin === 'player' &&
        power >= 0.7 &&
        i % Math.floor(rayCount / 6) === 0 &&
        audioEchoBucket < 6 &&
        sim.pendingAudioEchoes.length < MAX_PENDING_ECHOES
      ) {
        audioEchoBucket++;
        sim.pendingAudioEchoes.push({
          delay: Math.min(1.6, arrival * 1.45),
          x: hit.x,
          y: hit.y,
          gain: Math.max(0.08, distNorm * 0.42),
          pitch: hit.kind === 'monolith' ? 1.5 : hit.kind === 'debris' ? 1.12 : 0.96,
        });
      }
    }
  }

  // Paint relics, vents, and Stalker if inside sonar cone & range
  for (let i = 0; i < sim.world.relics.length; i++) {
    const relic = sim.world.relics[i];
    const rx = relic.x - x;
    const ry = relic.y - y;
    const dist = Math.hypot(rx, ry);
    if (dist <= wave.maxRadius) {
      const ang = Math.atan2(ry, rx);
      if (Math.abs(shortestAngleDiff(ang, coneAngle)) <= coneHalfWidth + 0.08) {
        const arrival = dist / wave.speed;
        const slot = sim.echoes[sim.echoCursor];
        sim.echoCursor = (sim.echoCursor + 1) % MAX_ECHO_HITS;
        slot.x = relic.x;
        slot.y = relic.y;
        slot.intensity = 1.0;
        slot.kind = relic.isResonator ? 'monolith' : 'relic';
        slot.hue = relic.isResonator ? 'harmonic' : 'amber';
        slot.age = -arrival;
      }
    }
  }

  for (let i = 0; i < sim.world.vents.length; i++) {
    const v = sim.world.vents[i];
    const dist = Math.hypot(v.x - x, v.y - y);
    if (dist <= wave.maxRadius) {
      const ang = Math.atan2(v.y - y, v.x - x);
      if (Math.abs(shortestAngleDiff(ang, coneAngle)) <= coneHalfWidth + 0.1) {
        const arrival = dist / wave.speed;
        const slot = sim.echoes[sim.echoCursor];
        sim.echoCursor = (sim.echoCursor + 1) % MAX_ECHO_HITS;
        slot.x = v.x;
        slot.y = v.y;
        slot.intensity = 0.65;
        slot.kind = 'vent';
        slot.hue = 'phosphor';
        slot.age = -arrival;
      }
    }
  }

  // Check Stalker illumination
  const st = sim.stalker;
  const stDist = Math.hypot(st.x - x, st.y - y);
  if (stDist <= wave.maxRadius) {
    const ang = Math.atan2(st.y - y, st.x - x);
    if (Math.abs(shortestAngleDiff(ang, coneAngle)) <= coneHalfWidth + 0.14) {
      st.lastIlluminated = sim.time;
      const arrival = stDist / wave.speed;
      for (let s = 0; s < st.segments.length; s++) {
        const seg = st.segments[s];
        const slot = sim.echoes[sim.echoCursor];
        sim.echoCursor = (sim.echoCursor + 1) % MAX_ECHO_HITS;
        slot.x = seg.x;
        slot.y = seg.y;
        slot.intensity = s === 0 ? 1.0 : Math.max(0.45, 1 - s * 0.07);
        slot.kind = 'stalker';
        slot.hue = 'crimson';
        slot.age = -(arrival + s * 0.03);
      }
    }
  }

  // Check Resonator harmonic reply when player pings near Node 04!
  if (origin === 'player' && power >= 0.7 && sim.world.sealOpen) {
    const monoDist = Math.hypot(0 - x, 3350 - y);
    if (monoDist < 680) {
      sim.audioEvents.push({
        type: 'resonator_reply',
        x: 0,
        y: 3350,
        intensity: 1,
      });
      // Echo back from the monolith core
      const replyWave = sim.waves.find((w) => !w.active && w !== wave) ?? sim.waves[1];
      replyWave.active = true;
      replyWave.x = 0;
      replyWave.y = 3350;
      replyWave.radius = 60;
      replyWave.maxRadius = 720;
      replyWave.speed = 340;
      replyWave.power = 1;
      replyWave.coneAngle = 0;
      replyWave.coneHalfWidth = Math.PI;
      replyWave.origin = 'resonator';
      replyWave.hue = 'harmonic';
      replyWave.rayCount = 64;

      if (sim.playMode === 'RESONATOR' && sim.resonator.phase === 'AWAIT_PING') {
        sim.resonator.pingCount++;
        sim.resonator.phase = 'CARDINAL_SYNC';
        sim.resonator.cardinalIndex = 0;
        sim.resonator.cardinalHold = 0;
        triggerBanner(
          sim,
          'MONOLITH ANSWERED · SWEEP HYDROPHONE TO LOCK 3 CARDINAL TONES',
          'phosphor',
          5.5
        );
      }
    }
  }

  if (origin === 'player') {
    sim.pingsFired++;
    sim.sonarFlashTimer = power >= 0.8 ? 0.55 : 0.25;
    // Alert Stalker if loud ping and not inside vent
    if (power >= 0.8) {
      const noiseMultiplier = sim.inVent ? 0.45 : 1.0;
      broadcastAcousticEvent(sim, x, y, 112 * noiseMultiplier);
    } else {
      const noiseMultiplier = sim.inVent ? 0.25 : 0.6;
      broadcastAcousticEvent(sim, x, y, 52 * noiseMultiplier);
    }
  }
}

export function broadcastAcousticEvent(
  sim: GameSimulation,
  x: number,
  y: number,
  dbLevel: number
): void {
  sim.noiseDb = Math.max(sim.noiseDb, Math.min(120, dbLevel));

  const st = sim.stalker;
  // Stalker does not cross below 8500m (chasm zone) when quiescent at bottom
  if (y > 2760) return;

  const dist = Math.hypot(st.x - x, st.y - y);
  const hearingRadius = 210 + dbLevel * 7.8;

  if (dist < hearingRadius && st.state !== 'DISENGAGING') {
    const strength = Math.max(0.15, 1 - dist / hearingRadius) * (dbLevel / 100);
    st.alertLevel = Math.min(1, st.alertLevel + strength * 0.72);
    st.targetX = x;
    st.targetY = y;
    st.investigateTimer = Math.max(st.investigateTimer, 6.5);

    if (st.alertLevel >= 0.72 || (dbLevel >= 95 && dist < 440)) {
      st.state = 'HUNTING';
    } else if (st.alertLevel >= 0.28 && st.state === 'DRIFTING') {
      st.state = 'INVESTIGATING';
    }
  }
}

export function getNextObjectiveRelic(sim: GameSimulation) {
  for (let i = 0; i < sim.world.relics.length; i++) {
    if (!sim.world.relics[i].cracked) return sim.world.relics[i];
  }
  return sim.world.relics[sim.world.relics.length - 1];
}

export function findDockableRelic(sim: GameSimulation) {
  for (let i = 0; i < sim.world.relics.length; i++) {
    const r = sim.world.relics[i];
    if (r.cracked) continue;
    if (r.isResonator && !sim.world.sealOpen) continue;
    const dist = Math.hypot(sim.playerX - r.x, sim.playerY - r.y);
    if (dist <= r.radius + DOCK_RANGE) {
      return r;
    }
  }
  return null;
}

export function enterExtractionMode(sim: GameSimulation, relicIndex: number): void {
  const relic = sim.world.relics[relicIndex];
  if (!relic || relic.cracked) return;

  if (relic.isResonator) {
    sim.playMode = 'RESONATOR';
    sim.playerVx *= 0.2;
    sim.playerVy *= 0.2;
    sim.resonator.phase = 'AWAIT_PING';
    sim.resonator.cardinalIndex = 0;
    sim.resonator.cardinalHold = 0;
    sim.resonator.resonanceHold = 0;
    sim.resonator.phaseHold = 0;
    sim.resonator.completionTimer = 0;
    sim.audioEvents.push({ type: 'dock_clunk', x: relic.x, y: relic.y, intensity: 0.9 });
    triggerHapticPulse(sim, 140, 90, 0.22);
    triggerBanner(
      sim,
      'NODE 04 // THE RESONATOR · FIRE FULL R2 SONAR PING TO INITIATE CONTACT',
      'phosphor',
      6.0
    );
    return;
  }

  sim.playMode = 'EXTRACTION';
  sim.playerVx = 0;
  sim.playerVy = 0;

  const ex = sim.extraction;
  ex.relicIndex = relicIndex;
  ex.ringIndex = 0;
  ex.totalRings = relic.pinAngles.length;
  ex.dialAngle = 0;
  ex.lastTickAngle = 0;
  ex.sweetSpotError = Math.PI;
  ex.inSweetSpot = false;
  ex.sweetSpotNotified = false;
  ex.r2Tension = 0;
  ex.r2PrevTension = 0;
  ex.holdProgress = 0;
  ex.overTorqueFlash = 0;
  ex.pinSeatedFlash = 0;
  ex.targetMin = relic.pinBands[0].min;
  ex.targetMax = relic.pinBands[0].max;
  ex.overTorqueLimit = Math.min(0.92, relic.pinBands[0].max + 0.17);

  sim.audioEvents.push({ type: 'dock_clunk', x: relic.x, y: relic.y, intensity: 1.0 });
  triggerHapticPulse(sim, 210, 150, 0.2);
  triggerBanner(
    sim,
    `MAG-CLAMP LOCKED · ${relic.code} · ROTATE DIAL TO FEEL NOTCH, THEN HOLD R2 IN BAND`,
    'amber',
    5.5
  );
}

export function triggerHullBreach(
  sim: GameSimulation,
  source: 'stalker' | 'impact',
  angle: number
): void {
  if (sim.breach.active) return;

  // Hull steps: 100 -> 65 -> 30 -> 0
  if (sim.hull > 65) sim.hull = 65;
  else if (sim.hull > 30) sim.hull = 30;
  else sim.hull = 0;

  sim.hitstop = 0.06;
  sim.cameraShake = 1.0;
  triggerHapticPulse(sim, 255, 230, 0.45);
  sim.audioEvents.push({ type: 'hull_impact', x: sim.playerX, y: sim.playerY, intensity: 1.0 });

  if (sim.hull <= 0) {
    sim.appState = 'gameover';
    sim.victory = false;
    sim.audioEvents.push({ type: 'implosion', intensity: 1.0 });
    triggerBanner(sim, 'PRESSURE HULL IMPLOSION · CHECKPOINT TELEMETRY PRESERVED', 'crimson', 8);
    return;
  }

  sim.playMode = 'BREACH';
  sim.breach.active = true;
  sim.breach.clampProgress = 0;
  sim.breach.timeRemaining = 8.5;
  sim.breach.source = source;
  sim.breach.ruptureAngle = angle;

  sim.audioEvents.push({ type: 'breach_alarm', x: sim.playerX, y: sim.playerY, intensity: 1.0 });
  triggerBanner(
    sim,
    'BULKHEAD BREACH · HOLD BOTH L2 + R2 (SHIFT + SPACE) TO SEAL CLAMPS',
    'crimson',
    8.0
  );
}

export function respawnAtCheckpoint(sim: GameSimulation): void {
  sim.appState = 'playing';
  sim.playMode = 'NAVIGATION';
  sim.playerX = sim.checkpointX;
  sim.playerY = sim.checkpointY;
  sim.playerVx = 0;
  sim.playerVy = 0;
  sim.hull = 100;
  sim.noiseDb = 18;
  sim.breach.active = false;
  sim.breach.clampProgress = 0;
  sim.decoys = Math.max(sim.decoys, 2);

  // Push Stalker safely away from checkpoint
  const st = sim.stalker;
  st.state = 'DRIFTING';
  st.alertLevel = 0;
  st.disengageTimer = 4.0;
  st.x = sim.checkpointX + 260;
  st.y = Math.min(2550, Math.max(820, sim.checkpointY + 340));
  for (let i = 0; i < st.segments.length; i++) {
    st.segments[i].x = st.x - i * 24;
    st.segments[i].y = st.y;
  }

  triggerBanner(sim, `RESTORED AT ${sim.checkpointDepth}m CHECKPOINT · HULL INTEGRITY 100%`, 'phosphor', 4.5);
}

function updateStalker(sim: GameSimulation, dt: number): void {
  const st = sim.stalker;
  st.groanTimer -= dt;

  const dxPlayer = sim.playerX - st.x;
  const dyPlayer = sim.playerY - st.y;
  const distPlayer = Math.hypot(dxPlayer, dyPlayer);

  // Check if an active decoy buoy draws Stalker's attention
  let decoyTarget: DecoyBuoy | null = null;
  let decoyBestDist = 680;
  for (let i = 0; i < sim.decoysActive.length; i++) {
    const d = sim.decoysActive[i];
    if (!d.active) continue;
    const dd = Math.hypot(d.x - st.x, d.y - st.y);
    if (dd < decoyBestDist) {
      decoyBestDist = dd;
      decoyTarget = d;
    }
  }

  if (decoyTarget && st.state !== 'DISENGAGING') {
    st.targetX = decoyTarget.x;
    st.targetY = decoyTarget.y;
    st.state = 'INVESTIGATING';
    st.investigateTimer = Math.max(st.investigateTimer, 3.5);
    st.alertLevel = Math.max(0.35, st.alertLevel - dt * 0.14);
  } else {
    // Passive hearing of player thruster / engine noise
    const effectiveNoise = sim.silentRunning
      ? 4
      : sim.inVent
        ? sim.noiseDb * 0.35
        : sim.noiseDb;

    if (
      sim.playerY < 2760 &&
      st.state !== 'DISENGAGING' &&
      effectiveNoise > 28 &&
      distPlayer < 160 + effectiveNoise * 4.2
    ) {
      st.targetX = sim.playerX;
      st.targetY = sim.playerY;
      st.alertLevel = Math.min(1, st.alertLevel + dt * 0.24);
      st.investigateTimer = Math.max(st.investigateTimer, 4.5);
      if (st.alertLevel > 0.72) st.state = 'HUNTING';
      else if (st.state === 'DRIFTING') st.state = 'INVESTIGATING';
    } else if (sim.silentRunning || sim.inVent || sim.playerY > 2760) {
      // Quiet stealth causes alert to decay steadily
      st.alertLevel = Math.max(0, st.alertLevel - dt * 0.18);
      if (st.state === 'HUNTING' && st.alertLevel < 0.42) {
        st.state = 'INVESTIGATING';
      }
    }
  }

  // State machine movement
  let desiredSpeed = 62;
  if (st.state === 'DISENGAGING') {
    st.disengageTimer -= dt;
    desiredSpeed = 145;
    if (st.disengageTimer <= 0) {
      st.state = 'DRIFTING';
      st.alertLevel = 0.15;
    }
  } else if (st.state === 'DRIFTING') {
    const wp = sim.world.patrolWaypoints[st.patrolIndex];
    st.targetX = wp.x;
    st.targetY = wp.y;
    if (Math.hypot(wp.x - st.x, wp.y - st.y) < 55) {
      st.patrolIndex = (st.patrolIndex + 1) % sim.world.patrolWaypoints.length;
    }
    desiredSpeed = 68;
  } else if (st.state === 'INVESTIGATING') {
    st.investigateTimer -= dt;
    desiredSpeed = 112;
    if (
      st.investigateTimer <= 0 ||
      (!decoyTarget && Math.hypot(st.targetX - st.x, st.targetY - st.y) < 35)
    ) {
      st.state = 'DRIFTING';
      st.alertLevel = Math.max(0, st.alertLevel - 0.3);
    }
  } else if (st.state === 'HUNTING') {
    if (!sim.silentRunning && !sim.inVent && sim.playerY < 2760) {
      st.targetX = sim.playerX;
      st.targetY = sim.playerY;
    }
    desiredSpeed = 158;
    // If player vanished into silent running + vent, lose lock after brief search
    if (Math.hypot(st.targetX - st.x, st.targetY - st.y) < 32 && (sim.silentRunning || sim.inVent)) {
      st.state = 'INVESTIGATING';
      st.investigateTimer = 2.6;
      st.alertLevel = 0.35;
    }
  }

  // Steer smoothly toward target
  const desiredHeading = Math.atan2(st.targetY - st.y, st.targetX - st.x);
  const diff = shortestAngleDiff(desiredHeading, st.heading);
  const turnRate = st.state === 'HUNTING' ? 2.8 : 1.7;
  st.heading += Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));

  // Subtle serpentine undulation
  const sway = Math.sin(sim.time * 2.6) * 0.16;
  const moveAngle = st.heading + sway;
  st.vx += (Math.cos(moveAngle) * desiredSpeed - st.vx) * Math.min(1, dt * 3.5);
  st.vy += (Math.sin(moveAngle) * desiredSpeed - st.vy) * Math.min(1, dt * 3.5);

  st.x += st.vx * dt;
  st.y += st.vy * dt;

  // Keep Stalker above the 9,680m chasm gate (respects lore!)
  if (st.y > 2680) {
    st.y = 2680;
    st.vy = -Math.abs(st.vy);
  }

  // Spine follow kinematics for segmented silhouette
  st.segments[0].x = st.x;
  st.segments[0].y = st.y;
  for (let i = 1; i < st.segments.length; i++) {
    const prev = st.segments[i - 1];
    const curr = st.segments[i];
    const dx = prev.x - curr.x;
    const dy = prev.y - curr.y;
    const d = Math.hypot(dx, dy) || 1;
    const spacing = 22;
    curr.x = prev.x - (dx / d) * spacing;
    curr.y = prev.y - (dy / d) * spacing;
  }

  // Spatialized sub-harmonic groans
  if (st.groanTimer <= 0 && distPlayer < 950) {
    st.groanTimer = st.state === 'HUNTING' ? 2.1 : st.state === 'INVESTIGATING' ? 3.8 : 6.4;
    sim.audioEvents.push({
      type: 'stalker_groan',
      x: st.x,
      y: st.y,
      intensity: Math.max(0.2, Math.min(1, 1 - distPlayer / 950)),
      pitch: st.state === 'HUNTING' ? 1.18 : 0.88,
    });
  }

  // Ram check against bathysphere (only when hunting/investigating closely and not already in breach)
  if (
    sim.playMode !== 'BREACH' &&
    sim.playMode !== 'RESONATOR' &&
    st.state !== 'DISENGAGING' &&
    distPlayer < PLAYER_RADIUS + 26
  ) {
    const ramAngle = Math.atan2(st.y - sim.playerY, st.x - sim.playerX);
    // Knock bathysphere back
    sim.playerVx -= Math.cos(ramAngle) * 140;
    sim.playerVy -= Math.sin(ramAngle) * 140;

    // Stalker circles away briefly so player has fair window to clamp breach
    st.state = 'DISENGAGING';
    st.disengageTimer = 7.5;
    st.targetX = st.x + Math.cos(ramAngle) * 380;
    st.targetY = Math.min(2550, Math.max(600, st.y + Math.sin(ramAngle) * 340));
    st.alertLevel = 0.25;

    triggerHullBreach(sim, 'stalker', ramAngle);
  }

  // Compute live 0..5 threat meter (drives Player LEDs & HUD)
  const prox = Math.max(0, 1 - distPlayer / 680);
  const stateBonus = st.state === 'HUNTING' ? 0.52 : st.state === 'INVESTIGATING' ? 0.22 : 0;
  const rawThreat = Math.min(1, prox * 0.72 + stateBonus + st.alertLevel * 0.25);
  sim.threatLevel = Math.min(5, Math.floor(rawThreat * 5.6));
}

function updateExtraction(sim: GameSimulation, input: ControllerState, dt: number): void {
  const ex = sim.extraction;
  const relic = sim.world.relics[ex.relicIndex];
  if (!relic) {
    sim.playMode = 'NAVIGATION';
    return;
  }

  if (ex.overTorqueFlash > 0) ex.overTorqueFlash = Math.max(0, ex.overTorqueFlash - dt);
  if (ex.pinSeatedFlash > 0) ex.pinSeatedFlash = Math.max(0, ex.pinSeatedFlash - dt);

  // Circle / Esc undocks immediately back to navigation
  if (input.justPressed.circle) {
    sim.playMode = 'NAVIGATION';
    triggerBanner(sim, 'MAG-CLAMP RELEASED · NAVIGATION RESUMED', 'phosphor', 2.8);
    return;
  }

  // Stage 1: Blind Pin Tumbler Alignment via Left Stick (or A/D)
  const stickMag = Math.hypot(input.leftX, input.leftY);
  if (input.source !== 'kbm' && stickMag > 0.35) {
    // Direct radial stick mapping for analog thumbstick feel
    const stickAngle = wrapAngle(Math.atan2(input.leftY, input.leftX));
    const diff = shortestAngleDiff(stickAngle, ex.dialAngle);
    ex.dialAngle = wrapAngle(ex.dialAngle + diff * Math.min(1, dt * 11));
  } else if (Math.abs(input.leftX) > 0.05 || Math.abs(input.leftY) > 0.05) {
    // Smooth rotary dial turn on KB+M (A/D or Left/Right)
    const speed = input.l2 > 0.3 ? 1.05 : 2.35; // L2 fine-tunes dial speed
    ex.dialAngle = wrapAngle(ex.dialAngle + input.leftX * speed * dt);
  }

  const targetAngle = relic.pinAngles[ex.ringIndex] ?? 0;
  const err = Math.abs(shortestAngleDiff(ex.dialAngle, targetAngle));
  ex.sweetSpotError = err;

  // Tactile micro-ticks as dial sweeps near notch
  const tickSpacing = err < 0.32 ? 0.08 : err < 0.8 ? 0.17 : 0.32;
  const movedSinceTick = Math.abs(shortestAngleDiff(ex.dialAngle, ex.lastTickAngle));
  if (movedSinceTick >= tickSpacing) {
    ex.lastTickAngle = ex.dialAngle;
    const proximity = Math.max(0, 1 - err / 1.1);
    sim.audioEvents.push({
      type: 'tumbler_tick',
      intensity: 0.25 + proximity * 0.75,
      pitch: 0.9 + proximity * 0.45,
    });
    triggerHapticPulse(sim, Math.round(proximity * 45), Math.round(60 + proximity * 140), 0.045);
  }

  const sweetSpotTolerance = 0.165; // ~9.5 degrees
  ex.inSweetSpot = err <= sweetSpotTolerance;
  if (ex.inSweetSpot && !ex.sweetSpotNotified) {
    ex.sweetSpotNotified = true;
    sim.audioEvents.push({ type: 'tumbler_detent', intensity: 1.0 });
    triggerHapticPulse(sim, 95, 220, 0.085);
  } else if (!ex.inSweetSpot) {
    ex.sweetSpotNotified = false;
  }

  // Stage 2: Spring-Loaded Tension Extraction via R2
  ex.r2PrevTension = ex.r2Tension;
  ex.r2Tension = input.r2;
  const r2Velocity = (ex.r2Tension - ex.r2PrevTension) / Math.max(0.004, dt);

  if (ex.r2Tension > 0.06) {
    const overTorqued =
      ex.r2Tension >= ex.overTorqueLimit ||
      (r2Velocity > 4.2 && ex.r2Tension > ex.targetMax);

    if (overTorqued) {
      // Snap failure -> metallic CLANG + Stalker alert!
      ex.holdProgress = 0;
      ex.overTorqueFlash = 0.7;
      sim.cameraShake = 0.55;
      sim.audioEvents.push({ type: 'overtorque_clang', x: sim.playerX, y: sim.playerY, intensity: 1.0 });
      triggerHapticPulse(sim, 240, 240, 0.25);
      broadcastAcousticEvent(sim, sim.playerX, sim.playerY, 108);
      triggerBanner(
        sim,
        'OVER-TORQUE SNAP · METALLIC CLANG BROADCAST TO TRENCH',
        'crimson',
        3.2
      );
      return;
    }

    if (ex.inSweetSpot && ex.r2Tension >= ex.targetMin && ex.r2Tension <= ex.targetMax) {
      ex.holdProgress = Math.min(1, ex.holdProgress + dt / 0.8);
      if (ex.holdProgress >= 1) {
        // Pin seated!
        sim.audioEvents.push({ type: 'pin_chunk', intensity: 1.0 });
        triggerHapticPulse(sim, 190, 150, 0.16);
        ex.ringIndex++;
        ex.holdProgress = 0;
        ex.pinSeatedFlash = 0.45;
        ex.sweetSpotNotified = false;

        if (ex.ringIndex >= ex.totalRings) {
          // Vault unsealed -> transition to Stage 3 Touchpad Decryption
          sim.playMode = 'DECRYPTION';
          sim.decryption.relicIndex = ex.relicIndex;
          sim.decryption.targetFreq = relic.targetFreq;
          sim.decryption.tunerPos = relic.targetFreq > 0.5 ? 0.16 : 0.84;
          sim.decryption.phaseCoherence = 0;
          sim.decryption.lockProgress = 0;
          sim.decryption.decoded = false;
          sim.decryption.revealTimer = 0;
          sim.audioEvents.push({ type: 'vault_unseal', intensity: 1.0 });
          triggerHapticPulse(sim, 170, 110, 0.35);
          triggerBanner(
            sim,
            'VAULT UNSEALED · SLIDE TOUCHPAD OR DRAG MOUSE TO PHASE-LOCK SIGNAL',
            'amber',
            5.0
          );
        } else {
          const band = relic.pinBands[ex.ringIndex];
          ex.targetMin = band.min;
          ex.targetMax = band.max;
          ex.overTorqueLimit = Math.min(0.92, band.max + 0.17);
          triggerBanner(
            sim,
            `PIN ${ex.ringIndex}/${ex.totalRings} SEATED · ALIGN NEXT TUMBLER RING`,
            'amber',
            2.6
          );
        }
      }
    } else {
      ex.holdProgress = Math.max(0, ex.holdProgress - dt * 1.4);
    }
  } else {
    ex.holdProgress = Math.max(0, ex.holdProgress - dt * 1.8);
  }
}

function updateDecryption(sim: GameSimulation, input: ControllerState, dt: number): void {
  const dec = sim.decryption;
  const relic = sim.world.relics[dec.relicIndex];
  if (!relic) {
    sim.playMode = 'NAVIGATION';
    return;
  }

  if (dec.decoded) {
    dec.revealTimer += dt;
    if (dec.revealTimer >= 1.35 || input.justPressed.cross || input.justPressed.circle) {
      finishRelicUnlock(sim, dec.relicIndex);
    }
    return;
  }

  if (input.justPressed.circle) {
    sim.playMode = 'NAVIGATION';
    return;
  }

  // Slide DualSense Touchpad horizontally, or drag mouse, or A/D / Left Stick fallback
  if (input.touchpad.active) {
    dec.tunerPos += (input.touchpad.x - dec.tunerPos) * Math.min(1, dt * 18);
  } else if (input.pointerDragActive) {
    dec.tunerPos += (input.pointerDragX - dec.tunerPos) * Math.min(1, dt * 18);
  } else if (Math.abs(input.leftX) > 0.08) {
    dec.tunerPos = Math.max(0, Math.min(1, dec.tunerPos + input.leftX * 0.42 * dt));
  }

  const dist = Math.abs(dec.tunerPos - dec.targetFreq);
  dec.phaseCoherence = Math.max(0, 1 - dist / 0.18);

  if (dist < 0.042) {
    dec.lockProgress = Math.min(1, dec.lockProgress + dt / 1.15);
    if (dec.lockProgress >= 1) {
      dec.decoded = true;
      dec.revealTimer = 0;
      sim.audioEvents.push({ type: 'log_decoded', intensity: 1.0 });
      triggerHapticPulse(sim, 130, 180, 0.25);
    }
  } else {
    dec.lockProgress = Math.max(0, dec.lockProgress - dt * 0.8);
  }
}

export function finishRelicUnlock(sim: GameSimulation, relicIndex: number): void {
  const relic = sim.world.relics[relicIndex];
  if (!relic) return;

  relic.cracked = true;
  if (!sim.unlockedLogIds.includes(relic.log.id)) {
    sim.unlockedLogIds.push(relic.log.id);
  }
  sim.latestLogId = relic.log.id;

  // Replenish decoys & save depth checkpoint
  sim.decoys = Math.min(sim.maxDecoys, sim.decoys + 2);
  sim.checkpointX = sim.playerX;
  sim.checkpointY = sim.playerY;
  sim.checkpointDepth = yToDepthMeters(sim.playerY);
  sim.hull = Math.min(100, sim.hull + 35);

  sim.playMode = 'NAVIGATION';

  // Check if all 3 Black Boxes are cracked -> unlock chasm seal to 10,920m!
  const boxesCracked = sim.world.relics.filter((r) => !r.isResonator && r.cracked).length;
  if (boxesCracked >= 3 && !sim.world.sealOpen) {
    sim.world.sealOpen = true;
    sim.audioEvents.push({ type: 'seal_open', x: 0, y: 2750, intensity: 1.0 });
    triggerHapticPulse(sim, 220, 140, 0.55);
    sim.cameraShake = 0.6;
    triggerBanner(
      sim,
      'ALL 3 BLACK BOXES DECODED · CHASM SEAL OPEN AT 9,680m · DESCEND TO 10,920m',
      'phosphor',
      7.5
    );
  } else {
    triggerBanner(
      sim,
      `${relic.code} DECODED · LOG ARCHIVED [M] · +2 DECOYS & CHECKPOINT SAVED`,
      'phosphor',
      5.5
    );
  }
}

function updateResonatorSequence(sim: GameSimulation, input: ControllerState, dt: number): void {
  const res = sim.resonator;

  if (input.justPressed.circle && res.phase !== 'COMPLETE') {
    sim.playMode = 'NAVIGATION';
    return;
  }

  // Keep player gently centered above the monolith
  sim.playerX += (0 - sim.playerX) * Math.min(1, dt * 1.5);
  sim.playerY += (3160 - sim.playerY) * Math.min(1, dt * 1.5);

  // Update hydrophone aim in resonator mode
  updateHydrophoneAim(sim, input, dt);

  if (res.phase === 'AWAIT_PING') {
    if (input.justPressed.r2Detent || (sim.r2Prev >= 0.72 && input.r2 < 0.72)) {
      emitSonarWave(sim, sim.playerX, sim.playerY, 1.0, 0, Math.PI, 'player', 'harmonic');
      sim.audioEvents.push({ type: 'sonar_ping', x: sim.playerX, y: sim.playerY, intensity: 1.0 });
    }
  } else if (res.phase === 'CARDINAL_SYNC') {
    const targetAng = res.cardinalAngles[res.cardinalIndex];
    const err = Math.abs(shortestAngleDiff(sim.hydrophoneAngle, targetAng));
    if (err < 0.24) {
      res.cardinalHold = Math.min(1, res.cardinalHold + dt / 1.05);
      if (res.cardinalHold >= 1) {
        sim.audioEvents.push({
          type: 'harmonic_lock',
          intensity: 1,
          pitch: 1 + res.cardinalIndex * 0.25,
        });
        triggerHapticPulse(sim, 140, 200, 0.2);
        res.cardinalIndex++;
        res.cardinalHold = 0;

        if (res.cardinalIndex >= 3) {
          res.phase = 'RESONANCE_PULL';
          res.resonanceHold = 0;
          triggerBanner(
            sim,
            'CARDINAL HARMONICS LOCKED · PULL R2 PAST DETENT & HOLD TO RESONATE',
            'phosphor',
            5.5
          );
        }
      }
    } else {
      res.cardinalHold = Math.max(0, res.cardinalHold - dt * 0.65);
    }
  } else if (res.phase === 'RESONANCE_PULL') {
    if (input.r2 >= 0.74) {
      res.resonanceHold = Math.min(1, res.resonanceHold + dt / 1.8);
      if (res.resonanceHold >= 1) {
        res.phase = 'PHASE_TUNE';
        res.phaseHold = 0;
        sim.audioEvents.push({ type: 'resonator_reply', x: 0, y: 3350, intensity: 1.0 });
        emitSonarWave(sim, 0, 3350, 1.0, 0, Math.PI, 'resonator', 'harmonic');
        triggerHapticPulse(sim, 210, 210, 0.35);
        triggerBanner(
          sim,
          'RESONANCE PEAK · SWEEP TOUCHPAD OR DRAG MOUSE TO LOCK FINAL CARRIER PHASE',
          'phosphor',
          5.5
        );
      }
    } else {
      res.resonanceHold = Math.max(0, res.resonanceHold - dt * 0.9);
    }
  } else if (res.phase === 'PHASE_TUNE') {
    if (input.touchpad.active) {
      res.tunerPos += (input.touchpad.x - res.tunerPos) * Math.min(1, dt * 16);
    } else if (input.pointerDragActive) {
      res.tunerPos += (input.pointerDragX - res.tunerPos) * Math.min(1, dt * 16);
    } else if (Math.abs(input.leftX) > 0.08) {
      res.tunerPos = Math.max(0, Math.min(1, res.tunerPos + input.leftX * 0.4 * dt));
    }

    const err = Math.abs(res.tunerPos - res.targetPhase);
    if (err < 0.045) {
      res.phaseHold = Math.min(1, res.phaseHold + dt / 1.3);
      if (res.phaseHold >= 1) {
        res.phase = 'COMPLETE';
        res.completionTimer = 0;
        const node04 = sim.world.relics[3];
        node04.cracked = true;
        if (!sim.unlockedLogIds.includes(node04.log.id)) {
          sim.unlockedLogIds.push(node04.log.id);
        }
        sim.latestLogId = node04.log.id;
        sim.audioEvents.push({ type: 'victory_chord', intensity: 1.0 });
        emitSonarWave(sim, 0, 3350, 1.0, 0, Math.PI, 'resonator', 'harmonic');
        triggerHapticPulse(sim, 200, 180, 0.7);
        triggerBanner(
          sim,
          '10,920m HARMONIC SYNCHRONIZATION COMPLETE · THE TRENCH ANSWERED',
          'phosphor',
          8.0
        );
      }
    } else {
      res.phaseHold = Math.max(0, res.phaseHold - dt * 0.7);
    }
  } else if (res.phase === 'COMPLETE') {
    res.completionTimer += dt;
    if (Math.floor((res.completionTimer - dt) * 1.1) < Math.floor(res.completionTimer * 1.1)) {
      emitSonarWave(sim, 0, 3350, 1.0, 0, Math.PI, 'resonator', 'harmonic');
    }
    if (res.completionTimer >= 4.2) {
      sim.victory = true;
      sim.appState = 'gameover';
    }
  }
}

function updateBreach(sim: GameSimulation, input: ControllerState, dt: number): void {
  const br = sim.breach;
  br.timeRemaining -= dt;

  const clamping = input.l2 >= 0.65 && input.r2 >= 0.65;
  if (clamping) {
    br.clampProgress = Math.min(1, br.clampProgress + dt / 2.0);
    if (br.clampProgress >= 1) {
      br.active = false;
      sim.playMode = 'NAVIGATION';
      sim.breachesSurvived++;
      sim.audioEvents.push({ type: 'breach_sealed', intensity: 1.0 });
      triggerHapticPulse(sim, 180, 140, 0.25);
      triggerBanner(
        sim,
        `BULKHEAD CLAMPS LOCKED · HULL INTEGRITY ${sim.hull}%`,
        'phosphor',
        4.0
      );
      return;
    }
  } else {
    br.clampProgress = Math.max(0, br.clampProgress - dt * 0.35);
  }

  if (br.timeRemaining <= 0) {
    // Failed to clamp in time -> secondary rupture
    br.active = false;
    sim.hull = Math.max(0, sim.hull - 35);
    if (sim.hull <= 0) {
      sim.appState = 'gameover';
      sim.victory = false;
      sim.audioEvents.push({ type: 'implosion', intensity: 1.0 });
    } else {
      br.active = true;
      br.timeRemaining = 7.5;
      sim.cameraShake = 0.85;
      sim.audioEvents.push({ type: 'breach_alarm', intensity: 1.0 });
      triggerBanner(sim, 'SECONDARY RUPTURE · HOLD L2 + R2 NOW', 'crimson', 5.0);
    }
  }
}

function updateHydrophoneAim(sim: GameSimulation, input: ControllerState, dt: number): void {
  // Fused aiming: Gyroscope yaw/roll + Right Stick + Mouse fallback
  const rStickMag = Math.hypot(input.rightX, input.rightY);
  if (rStickMag > 0.16) {
    const desired = Math.atan2(input.rightY, input.rightX);
    const diff = shortestAngleDiff(desired, sim.hydrophoneAngle);
    sim.hydrophoneAngle = wrapAngle(sim.hydrophoneAngle + diff * Math.min(1, dt * 11));
  } else if (input.source === 'dualsense-usb' && Math.abs(input.gyroY) + Math.abs(input.gyroZ) > 0.015) {
    // Tilt/turn controller in hands to sweep directional hydrophone smoothly
    sim.hydrophoneAngle = wrapAngle(sim.hydrophoneAngle + (input.gyroZ * 4.5 - input.gyroY * 3.0) * dt);
  } else if (input.pointerAngle !== null && input.source === 'kbm') {
    const diff = shortestAngleDiff(input.pointerAngle, sim.hydrophoneAngle);
    sim.hydrophoneAngle = wrapAngle(sim.hydrophoneAngle + diff * Math.min(1, dt * 14));
  }
}

function updatePassiveShimmers(sim: GameSimulation): void {
  sim.shimmers.length = 0;
  const coneHalf = sim.passiveBoost ? HYDROPHONE_HALF_CONE * 1.45 : HYDROPHONE_HALF_CONE;
  const range = sim.passiveBoost ? 640 : 460;

  // Relics emit faint passive beacon ticks inside hydrophone cone
  for (let i = 0; i < sim.world.relics.length; i++) {
    const r = sim.world.relics[i];
    if (r.cracked) continue;
    if (r.isResonator && !sim.world.sealOpen) continue;
    const dx = r.x - sim.playerX;
    const dy = r.y - sim.playerY;
    const dist = Math.hypot(dx, dy);
    if (dist < range) {
      const ang = Math.atan2(dy, dx);
      const diff = Math.abs(shortestAngleDiff(ang, sim.hydrophoneAngle));
      if (diff <= coneHalf) {
        const focus = 1 - diff / coneHalf;
        sim.shimmers.push({
          x: r.x,
          y: r.y,
          intensity: Math.min(1, (0.35 + focus * 0.65) * (1 - dist / (range * 1.15))),
          kind: r.isResonator ? 'monolith' : 'relic',
        });
      }
    }
  }

  // Hydrothermal vents bubble softly inside hydrophone cone
  for (let i = 0; i < sim.world.vents.length; i++) {
    const v = sim.world.vents[i];
    const dx = v.x - sim.playerX;
    const dy = v.y - sim.playerY;
    const dist = Math.hypot(dx, dy);
    if (dist < range * 0.85) {
      const ang = Math.atan2(dy, dx);
      const diff = Math.abs(shortestAngleDiff(ang, sim.hydrophoneAngle));
      if (diff <= coneHalf + 0.15) {
        sim.shimmers.push({
          x: v.x,
          y: v.y,
          intensity: 0.45 * (1 - dist / (range * 0.9)),
          kind: 'vent',
        });
      }
    }
  }

  // Anomaly-00 faint water displacement shimmer when aimed directly at it
  const st = sim.stalker;
  const stDx = st.x - sim.playerX;
  const stDy = st.y - sim.playerY;
  const stDist = Math.hypot(stDx, stDy);
  if (stDist < range * 1.15) {
    const ang = Math.atan2(stDy, stDx);
    const diff = Math.abs(shortestAngleDiff(ang, sim.hydrophoneAngle));
    if (diff <= coneHalf) {
      const focus = 1 - diff / coneHalf;
      sim.shimmers.push({
        x: st.x,
        y: st.y,
        intensity: Math.min(1, (0.4 + focus * 0.6) * (1 - stDist / (range * 1.25))),
        kind: 'stalker',
      });
    }
  }
}

function updateDualSenseOutput(sim: GameSimulation, input: ControllerState): void {
  const out = sim.dualsenseOut;

  // Base ambient rumble
  let rLeft = 0;
  let rRight = 0;

  if (sim.hapticPulseTimer > 0) {
    rLeft = Math.max(rLeft, sim.hapticPulseLeft);
    rRight = Math.max(rRight, sim.hapticPulseRight);
  }

  if (sim.playMode === 'BREACH') {
    // Intense vibrating hydraulic clamp resistance on BOTH L2 & R2 (mode 0x06)
    out.r2.mode = 0x06;
    out.r2.param0 = 0x24; // freq
    out.r2.param1 = 0xee; // high amplitude
    out.r2.param2 = 0x10; // early start
    out.l2.mode = 0x06;
    out.l2.param0 = 0x24;
    out.l2.param1 = 0xee;
    out.l2.param2 = 0x10;

    const clamping = input.l2 >= 0.65 && input.r2 >= 0.65;
    rLeft = Math.max(rLeft, clamping ? 185 : 120);
    rRight = Math.max(rRight, clamping ? 160 : 95);
    out.playerLedLevel = 5;

    const strobe = Math.sin(sim.time * 22) > 0;
    out.lightbarR = strobe ? 255 : 90;
    out.lightbarG = 12;
    out.lightbarB = 24;
  } else if (sim.playMode === 'EXTRACTION') {
    // Dynamic spring resistance on R2 (mode 0x01 / 0x02) + gold lock-picking lightbar
    const ex = sim.extraction;
    out.r2.mode = ex.inSweetSpot ? 0x02 : 0x01;
    out.r2.param0 = Math.round(ex.targetMin * 220);
    out.r2.param1 = ex.inSweetSpot ? Math.round(ex.targetMax * 235) : 0xb0;
    out.r2.param2 = ex.inSweetSpot ? 0xe0 : 0x80;

    out.l2.mode = 0x01;
    out.l2.param0 = 0x20;
    out.l2.param1 = 0x60;
    out.l2.param2 = 0x00;

    out.playerLedLevel = Math.min(5, Math.round(ex.holdProgress * 5));
    if (ex.overTorqueFlash > 0) {
      out.lightbarR = 255;
      out.lightbarG = 30;
      out.lightbarB = 30;
    } else if (ex.inSweetSpot) {
      out.lightbarR = 255;
      out.lightbarG = 188;
      out.lightbarB = 42;
    } else {
      out.lightbarR = 165;
      out.lightbarG = 105;
      out.lightbarB = 22;
    }
  } else if (sim.playMode === 'DECRYPTION') {
    // Static grain haptics during touchpad frequency tuning
    const dec = sim.decryption;
    const staticNoise = (1 - dec.phaseCoherence) * (input.touchpad.active || input.pointerDragActive ? 1 : 0.25);
    rRight = Math.max(rRight, Math.round(staticNoise * 95));
    rLeft = Math.max(rLeft, Math.round(dec.lockProgress * 80));

    out.r2.mode = 0x00;
    out.l2.mode = 0x00;
    out.playerLedLevel = Math.min(5, Math.round(dec.phaseCoherence * 5));
    out.lightbarR = Math.round(245 * (1 - dec.phaseCoherence) + 56 * dec.phaseCoherence);
    out.lightbarG = Math.round(166 * (1 - dec.phaseCoherence) + 242 * dec.phaseCoherence);
    out.lightbarB = Math.round(35 * (1 - dec.phaseCoherence) + 184 * dec.phaseCoherence);
  } else if (sim.playMode === 'RESONATOR') {
    // Harmonized pulsing triggers at 10,920m
    out.r2.mode = 0x06;
    out.r2.param0 = 0x16;
    out.r2.param1 = 0xb8;
    out.r2.param2 = 0x28;
    out.l2.mode = 0x06;
    out.l2.param0 = 0x16;
    out.l2.param1 = 0x90;
    out.l2.param2 = 0x28;
    const hum = 0.5 + 0.5 * Math.sin(sim.time * 4.5);
    rLeft = Math.max(rLeft, Math.round(55 + hum * 70));
    rRight = Math.max(rRight, Math.round(45 + hum * 65));
    out.playerLedLevel = Math.min(5, Math.round(2 + hum * 3));
    out.lightbarR = Math.round(70 + hum * 75);
    out.lightbarG = 240;
    out.lightbarB = 255;
  } else {
    // NAVIGATION MODE
    // R2: Breakaway detent wall at ~72% travel (mode 0x02)
    out.r2.mode = 0x02;
    out.r2.param0 = 0x98; // start detent wall around ~60-70%
    out.r2.param1 = 0xd2; // breakaway edge at ~75%
    out.r2.param2 = 0xe8; // crisp heavy force

    // L2: Hydraulic resistance pulse for Silent Running & Ballast Clamp (mode 0x06)
    out.l2.mode = 0x06;
    out.l2.param0 = 0x14; // low hydraulic pulse freq
    out.l2.param1 = 0x9c; // medium-heavy resistance
    out.l2.param2 = 0x20;

    // Heartbeat pulse during silent running
    if (sim.silentRunning) {
      const hb = Math.pow(Math.max(0, Math.sin(sim.heartbeatPhase)), 8);
      rLeft = Math.max(rLeft, Math.round(hb * (65 + sim.threatLevel * 18)));
    } else if (sim.threatLevel >= 3) {
      const tremor = 0.5 + 0.5 * Math.sin(sim.time * 12);
      rLeft = Math.max(rLeft, Math.round(tremor * sim.threatLevel * 18));
    }

    out.playerLedLevel = sim.threatLevel;

    // Lightbar mirrors cockpit state
    if (sim.threatLevel >= 4) {
      const pulse = 0.5 + 0.5 * Math.sin(sim.time * 16);
      out.lightbarR = Math.round(140 + pulse * 115);
      out.lightbarG = 14;
      out.lightbarB = 34;
    } else if (sim.silentRunning) {
      out.lightbarR = 145;
      out.lightbarG = 16;
      out.lightbarB = 32;
    } else if (sim.sonarFlashTimer > 0) {
      out.lightbarR = 56;
      out.lightbarG = 255;
      out.lightbarB = 198;
    } else {
      out.lightbarR = 18;
      out.lightbarG = 132;
      out.lightbarB = 98;
    }
  }

  out.rumbleLeft = Math.min(255, Math.max(0, Math.round(rLeft)));
  out.rumbleRight = Math.min(255, Math.max(0, Math.round(rRight)));
}

/**
 * Main deterministic simulation step. Pure state mutation with clamped dt.
 */
export function stepSimulation(
  sim: GameSimulation,
  input: ControllerState,
  rawDt: number
): void {
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  sim.audioEvents.length = 0;

  // Decay screen shake and haptic pulses in real dt
  sim.cameraShake = Math.max(0, sim.cameraShake - dt * 2.4);
  if (sim.hapticPulseTimer > 0) {
    sim.hapticPulseTimer = Math.max(0, sim.hapticPulseTimer - dt);
    if (sim.hapticPulseTimer === 0) {
      sim.hapticPulseLeft = 0;
      sim.hapticPulseRight = 0;
    }
  }
  if (sim.sonarFlashTimer > 0) {
    sim.sonarFlashTimer = Math.max(0, sim.sonarFlashTimer - dt);
  }
  if (sim.statusBannerTimer > 0) {
    sim.statusBannerTimer = Math.max(0, sim.statusBannerTimer - dt);
  }

  // Title background live ambient sweep (invulnerable)
  if (sim.appState === 'title') {
    sim.time += dt;
    if (Math.floor((sim.time - dt) / 3.4) < Math.floor(sim.time / 3.4)) {
      emitSonarWave(sim, sim.playerX, sim.playerY, 0.9, 0, Math.PI, 'resonator', 'phosphor');
    }
    advanceWavesAndEchoes(sim, dt);
    return;
  }

  if (sim.appState !== 'playing') {
    return;
  }

  // Sim-level hitstop (renders continue, physics pause briefly on heavy impact)
  if (sim.hitstop > 0) {
    sim.hitstop = Math.max(0, sim.hitstop - dt);
    return;
  }

  sim.time += dt;
  sim.elapsedSeconds += dt;
  sim.heartbeatPhase += dt * (sim.threatLevel >= 3 ? 5.6 : 3.2);
  if (sim.sonarCooldown > 0) sim.sonarCooldown = Math.max(0, sim.sonarCooldown - dt);

  // Decay ambient noise back to resting cabin hum
  const baseNoise = sim.silentRunning ? 6 : 16;
  sim.noiseDb += (baseNoise - sim.noiseDb) * Math.min(1, dt * 1.9);

  // Check if inside any hydrothermal vent bubble plume
  sim.inVent = false;
  for (let i = 0; i < sim.world.vents.length; i++) {
    const v = sim.world.vents[i];
    if (Math.hypot(sim.playerX - v.x, sim.playerY - v.y) <= v.radius) {
      sim.inVent = true;
      break;
    }
  }

  // Advance waves, echoes, pending discrete audio echoes, and decoys
  advanceWavesAndEchoes(sim, dt);
  updateDecoys(sim, dt);

  // Mode-specific player control
  if (sim.playMode === 'BREACH') {
    updateBreach(sim, input, dt);
  } else if (sim.playMode === 'EXTRACTION') {
    updateExtraction(sim, input, dt);
  } else if (sim.playMode === 'DECRYPTION') {
    updateDecryption(sim, input, dt);
  } else if (sim.playMode === 'RESONATOR') {
    updateResonatorSequence(sim, input, dt);
  } else {
    updateNavigation(sim, input, dt);
  }

  // World stays live in the background during Extraction & Decryption (stealth still matters!)
  if (sim.playMode !== 'RESONATOR') {
    updateStalker(sim, dt);
  } else {
    sim.threatLevel = 0;
  }

  updatePassiveShimmers(sim);
  updateDualSenseOutput(sim, input);
  sim.r2Prev = input.r2;
}

function updateNavigation(sim: GameSimulation, input: ControllerState, dt: number): void {
  sim.silentRunning = input.l2 >= 0.45;
  sim.passiveBoost = input.triangle;

  // Hydrophone aiming
  updateHydrophoneAim(sim, input, dt);

  // Bathysphere movement with realistic underwater inertia & quadratic drag
  let thrustX = input.leftX;
  let thrustY = input.leftY;
  const mag = Math.hypot(thrustX, thrustY);
  if (mag > 1) {
    thrustX /= mag;
    thrustY /= mag;
  }

  if (sim.silentRunning) {
    // Cut thrusters and engage heavy ballast inertial brakes
    const brake = Math.exp(-5.4 * dt);
    sim.playerVx *= brake;
    sim.playerVy *= brake;
    sim.noiseDb = Math.min(sim.noiseDb, 10);
  } else {
    const accel = 265;
    sim.playerVx += thrustX * accel * dt;
    sim.playerVy += thrustY * accel * dt;

    // Fluid drag
    const drag = Math.exp(-2.15 * dt);
    sim.playerVx *= drag;
    sim.playerVy *= drag;

    const speed = Math.hypot(sim.playerVx, sim.playerVy);
    if (speed > 8) {
      const targetHeading = Math.atan2(sim.playerVy, sim.playerVx);
      const diff = shortestAngleDiff(targetHeading, sim.playerHeading);
      sim.playerHeading = wrapAngle(sim.playerHeading + diff * Math.min(1, dt * 6));
    }

    // Engine noise scales proportionally to thrust & speed (masked in vents)
    const speedNorm = Math.min(1, speed / 145);
    const engineDb = 16 + speedNorm * 58 + mag * 14;
    const maskedDb = sim.inVent ? engineDb * 0.42 : engineDb;
    sim.noiseDb = Math.max(sim.noiseDb, maskedDb);
  }

  sim.playerX += sim.playerVx * dt;
  sim.playerY += sim.playerVy * dt;

  // Wall collision check
  const col = resolveCircleWorldCollision(
    sim.world,
    sim.playerX,
    sim.playerY,
    PLAYER_RADIUS,
    sim._colHit
  );
  if (col.collided) {
    sim.playerX += col.pushX;
    sim.playerY += col.pushY;

    const impactSpeed = -(sim.playerVx * col.normalX + sim.playerVy * col.normalY);
    if (impactSpeed > 18) {
      // Bounce with damping
      sim.playerVx += col.normalX * impactSpeed * 1.25;
      sim.playerVy += col.normalY * impactSpeed * 1.25;
      sim.playerVx *= 0.6;
      sim.playerVy *= 0.6;

      if (impactSpeed > 118) {
        triggerHullBreach(sim, 'impact', Math.atan2(-col.normalY, -col.normalX));
      } else {
        sim.cameraShake = Math.max(sim.cameraShake, Math.min(0.45, impactSpeed / 140));
        sim.audioEvents.push({
          type: 'hull_impact',
          x: sim.playerX,
          y: sim.playerY,
          intensity: Math.min(0.7, impactSpeed / 120),
        });
        triggerHapticPulse(sim, 110, 90, 0.12);
        broadcastAcousticEvent(sim, sim.playerX, sim.playerY, 45 + impactSpeed * 0.4);
      }
    }
  }

  // R2 Active Sonar Capacitor:
  // - Squeezing 15%..68% and releasing fires quiet narrow short-range pulse
  // - Snapping past physical breakaway detent (>75%) fires thunderous full-power 360 ping!
  if (!sim.silentRunning && sim.sonarCooldown <= 0) {
    if (input.r2 > 0.12) {
      sim.r2PeakDuringCharge = Math.max(sim.r2PeakDuringCharge, input.r2);
      if (input.r2 >= 0.75 && !sim.r2DetentFiredThisPull) {
        sim.r2DetentFiredThisPull = true;
        sim.sonarCooldown = 1.05;
        emitSonarWave(
          sim,
          sim.playerX,
          sim.playerY,
          1.0,
          sim.hydrophoneAngle,
          Math.PI,
          'player',
          'phosphor'
        );
        sim.audioEvents.push({
          type: 'sonar_ping',
          x: sim.playerX,
          y: sim.playerY,
          intensity: 1.0,
        });
        triggerHapticPulse(sim, 195, 130, 0.22);
      }
    } else {
      // Released trigger
      if (
        !sim.r2DetentFiredThisPull &&
        sim.r2PeakDuringCharge >= 0.15 &&
        sim.r2PeakDuringCharge < 0.75
      ) {
        sim.sonarCooldown = 0.5;
        emitSonarWave(
          sim,
          sim.playerX,
          sim.playerY,
          0.38,
          sim.hydrophoneAngle,
          0.55,
          'player',
          'phosphor'
        );
        sim.audioEvents.push({
          type: 'sonar_pulse',
          x: sim.playerX,
          y: sim.playerY,
          intensity: 0.48,
        });
        triggerHapticPulse(sim, 45, 75, 0.08);
      }
      sim.r2PeakDuringCharge = 0;
      sim.r2DetentFiredThisPull = false;
    }
  } else if (input.r2 < 0.1) {
    sim.r2PeakDuringCharge = 0;
    sim.r2DetentFiredThisPull = false;
  }

  // Square (Q): Launch Acoustic Decoy Buoy
  if (input.justPressed.square && sim.decoys > 0) {
    const slot = sim.decoysActive.find((d) => !d.active) ?? sim.decoysActive[0];
    slot.active = true;
    slot.x = sim.playerX + Math.cos(sim.hydrophoneAngle) * 24;
    slot.y = sim.playerY + Math.sin(sim.hydrophoneAngle) * 24;
    slot.vx = Math.cos(sim.hydrophoneAngle) * 190 + sim.playerVx * 0.35;
    slot.vy = Math.sin(sim.hydrophoneAngle) * 190 + sim.playerVy * 0.35;
    slot.life = slot.maxLife;
    slot.pingTimer = 0.35;
    sim.decoys--;
    sim.audioEvents.push({ type: 'decoy_launch', x: slot.x, y: slot.y, intensity: 0.85 });
    triggerHapticPulse(sim, 95, 130, 0.12);
    triggerBanner(sim, `ACOUSTIC DECOY LAUNCHED · ${sim.decoys} REMAINING`, 'amber', 2.6);
  }

  // Cross (E): Dock with nearby Black Box Relic or Node 04
  if (input.justPressed.cross) {
    const dockable = findDockableRelic(sim);
    if (dockable) {
      enterExtractionMode(sim, dockable.index);
    }
  }
}

function advanceWavesAndEchoes(sim: GameSimulation, dt: number): void {
  for (let i = 0; i < sim.waves.length; i++) {
    const w = sim.waves[i];
    if (!w.active) continue;
    w.radius += w.speed * dt;
    if (w.radius >= w.maxRadius) {
      w.active = false;
    }
  }

  for (let i = 0; i < sim.echoes.length; i++) {
    const e = sim.echoes[i];
    if (e.age < 6.0) {
      e.age += dt;
    }
  }

  // Fire delayed raycasted wall-bounce audio echoes
  for (let i = sim.pendingAudioEchoes.length - 1; i >= 0; i--) {
    const pe = sim.pendingAudioEchoes[i];
    pe.delay -= dt;
    if (pe.delay <= 0) {
      sim.audioEvents.push({
        type: 'sonar_echo',
        x: pe.x,
        y: pe.y,
        intensity: pe.gain,
        pitch: pe.pitch,
      });
      sim.pendingAudioEchoes.splice(i, 1);
    }
  }
}

function updateDecoys(sim: GameSimulation, dt: number): void {
  for (let i = 0; i < sim.decoysActive.length; i++) {
    const d = sim.decoysActive[i];
    if (!d.active) continue;
    d.life -= dt;
    if (d.life <= 0) {
      d.active = false;
      continue;
    }

    const drag = Math.exp(-1.8 * dt);
    d.vx *= drag;
    d.vy *= drag;
    d.x += d.vx * dt;
    d.y += d.vy * dt;

    const col = resolveCircleWorldCollision(sim.world, d.x, d.y, 10, sim._colHit);
    if (col.collided) {
      d.x += col.pushX;
      d.y += col.pushY;
      d.vx *= -0.4;
      d.vy *= -0.4;
    }

    d.pingTimer -= dt;
    if (d.pingTimer <= 0) {
      d.pingTimer = 2.1;
      emitSonarWave(sim, d.x, d.y, 0.55, 0, Math.PI, 'decoy', 'amber');
      sim.audioEvents.push({ type: 'decoy_ping', x: d.x, y: d.y, intensity: 0.75 });
      pushEchoHit(sim, d.x, d.y, 0.9, 'debris', 'amber');
      broadcastAcousticEvent(sim, d.x, d.y, 104);
    }
  }
}

export function buildHudSnapshot(sim: GameSimulation, input: ControllerState): HudSnapshot {
  const nextRelic = getNextObjectiveRelic(sim);
  const dockable = findDockableRelic(sim);
  const crackedCount = sim.world.relics.filter((r) => r.cracked).length;
  const distUnits = Math.hypot(nextRelic.x - sim.playerX, nextRelic.y - sim.playerY);

  return {
    appState: sim.appState,
    playMode: sim.playMode,
    depthMeters: yToDepthMeters(sim.playerY),
    hull: Math.round(sim.hull),
    noiseDb: Math.round(sim.noiseDb),
    decoys: sim.decoys,
    maxDecoys: sim.maxDecoys,
    crackedCount,
    activeTargetCode: nextRelic.code,
    activeTargetTitle: nextRelic.title,
    targetBearingDeg: bearingDegrees(sim.playerX, sim.playerY, nextRelic.x, nextRelic.y),
    targetDistanceM: Math.round(distUnits * 2),
    canDock: Boolean(dockable) && sim.playMode === 'NAVIGATION',
    dockTargetLabel: dockable ? dockable.code : '',
    silentRunning: sim.silentRunning,
    inVent: sim.inVent,
    passiveBoost: sim.passiveBoost,
    stalkerState: sim.stalker.state,
    threatLevel: sim.threatLevel,
    r2Charge: input.r2,
    l2Pull: input.l2,
    breachProgress: sim.breach.clampProgress,
    breachTimeRemaining: Number(sim.breach.timeRemaining.toFixed(1)),
    extractionRing: sim.extraction.ringIndex + 1,
    extractionTotalRings: sim.extraction.totalRings,
    extractionInSweetSpot: sim.extraction.inSweetSpot,
    extractionOverTorque: sim.extraction.overTorqueFlash > 0,
    decryptionCoherence: sim.decryption.phaseCoherence,
    decryptionDecoded: sim.decryption.decoded,
    resonatorPhase: sim.resonator.phase,
    resonatorStep: sim.resonator.cardinalIndex + 1,
    statusBanner: sim.statusBannerTimer > 0 ? sim.statusBanner : '',
    statusBannerTone: sim.statusBannerTone,
    unlockedLogIds: [...sim.unlockedLogIds],
    latestLogId: sim.latestLogId,
    victory: sim.victory,
    elapsedSeconds: Math.floor(sim.elapsedSeconds),
    pingsFired: sim.pingsFired,
    breachesSurvived: sim.breachesSurvived,
    checkpointDepth: sim.checkpointDepth,
    inputSource: input.source,
    activeButtons: {
      move: Math.hypot(input.leftX, input.leftY) > 0.15,
      aim: Math.hypot(input.rightX, input.rightY) > 0.15 || Math.abs(input.gyroZ) > 0.04,
      r2: input.r2 > 0.12,
      l2: input.l2 > 0.2,
      cross: input.cross,
      circle: input.circle,
      square: input.square,
      triangle: input.triangle,
      touchpad: input.touchpad.active || input.pointerDragActive,
    },
  };
}
