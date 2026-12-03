import { useCallback, useEffect, useRef, useState } from 'react';
import { dualsenseService, useDualSenseStatus } from '@shared/dualsense';
import type { ExperienceProps } from '@shared/experiences';
import { CockpitHud, type HudLiveRefs } from './components/CockpitHud';
import { PitWallSheet, formatLapTime } from './components/PitWallSheet';
import { TitleOverlay } from './components/TitleOverlay';
import { CHASSIS_LIST, getChassisSpec } from './data/chassis';
import { STAGES, getStageDefinition } from './data/stages';
import { MotorsportAudioEngine } from './engine/audio';
import { computeHapticsFromPhysics } from './engine/haptics';
import { SlipangleInputAdapter } from './engine/input';
import {
  createInitialVehicleState,
  interpolateGhostFrame,
  stepVehiclePhysics,
} from './engine/physics';
import { ArchitecturalTrackRenderer } from './engine/renderer';
import type {
  AssistMode,
  ChassisId,
  ControlInput,
  GamePhase,
  GhostFrame,
  LapSummary,
  StageId,
  SteeringMode,
  SurfaceType,
  TelemetrySample,
  TransmissionMode,
  VehiclePhysicsState,
} from './types/motorsport';

const SURFACE_LABELS: Record<SurfaceType, string> = {
  tarmac: 'DRY TARMAC',
  curb: 'APEX CURB',
  gravel: 'LOOSE GRAVEL',
  wet: 'WET ASPHALT',
  puddle: 'HYDROPLANE PUDDLE',
  wood: 'WOOD PLANK BRIDGE',
  tunnel: 'CONCRETE TUNNEL',
};

const SPARK_HISTORY = 108;

export default function SlipangleExperience({ autoStart = false }: ExperienceProps) {
  const [phase, setPhase] = useState<GamePhase>(autoStart ? 'playing' : 'title');
  const [stageId, setStageId] = useState<StageId>('proving-ground');
  const [chassisId, setChassisId] = useState<ChassisId>('kei-9000');
  const [transmission, setTransmission] = useState<TransmissionMode>('AUTO');
  const [assist, setAssist] = useState<AssistMode>('LIGHT');
  const [steeringMode, setSteeringMode] = useState<SteeringMode>('STICK');
  const [brakeBias, setBrakeBias] = useState<number>(0.58);
  const [muted, setMuted] = useState<boolean>(false);
  const [showTelemetry, setShowTelemetry] = useState<boolean>(true);
  const [inputSource, setInputSource] = useState<'dualsense' | 'gamepad' | 'keyboard'>('keyboard');
  const [titleFocusRow, setTitleFocusRow] = useState<number>(0);
  const [dpadNavActive, setDpadNavActive] = useState<boolean>(false);
  const [pitFocusSection, setPitFocusSection] = useState<number>(0);
  const [activeSummary, setActiveSummary] = useState<LapSummary | null>(null);

  const {
    hidConnected,
    deviceName,
    statusMessage,
    connect: connectDualSense,
  } = useDualSenseStatus();
  const hidStatusMessage = statusMessage || (hidConnected ? `HID Active: ${deviceName}` : '');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ArchitecturalTrackRenderer | null>(null);
  const controllerRef = useRef<SlipangleInputAdapter | null>(null);
  const audioRef = useRef<MotorsportAudioEngine | null>(null);

  const phaseRef = useRef<GamePhase>(phase);
  const stageIdRef = useRef<StageId>(stageId);
  const chassisIdRef = useRef<ChassisId>(chassisId);
  const transmissionRef = useRef<TransmissionMode>(transmission);
  const assistRef = useRef<AssistMode>(assist);
  const steeringModeRef = useRef<SteeringMode>(steeringMode);
  const brakeBiasRef = useRef<number>(brakeBias);
  const showTelemetryRef = useRef<boolean>(showTelemetry);
  const titleFocusRowRef = useRef<number>(titleFocusRow);
  const pitFocusSectionRef = useRef<number>(pitFocusSection);

  const physicsRef = useRef<VehiclePhysicsState>(
    createInitialVehicleState(getStageDefinition('proving-ground'), getChassisSpec('kei-9000'))
  );
  const bestLapsRef = useRef<Partial<Record<StageId, number>>>({});
  const bestGhostsRef = useRef<Partial<Record<StageId, GhostFrame[]>>>({});
  const currentGhostRef = useRef<GhostFrame[]>([]);
  const lapSamplesRef = useRef<TelemetrySample[]>([]);
  const sparkBufferRef = useRef<
    Array<{ throttle: number; brake: number; abs: boolean; slip: number }>
  >([]);
  const sampleTimerRef = useRef<number>(0);
  const ghostTimerRef = useRef<number>(0);
  const demoAngleRef = useRef<number>(0);

  const hudRefs = useRef<HudLiveRefs>({
    lapTimeEl: null,
    deltaEl: null,
    gearEl: null,
    speedEl: null,
    rpmFillEl: null,
    rpmTextEl: null,
    gDotEl: null,
    gReadoutEl: null,
    l2BarEl: null,
    r2BarEl: null,
    absTagEl: null,
    slipTagEl: null,
    surfaceEl: null,
    driftEl: null,
    sparkCanvas: null,
  });

  useEffect(() => {
    phaseRef.current = phase;
    const bodyState =
      phase === 'title'
        ? 'title'
        : phase === 'playing'
          ? 'playing'
          : phase === 'lap-summary'
            ? 'gameover'
            : 'paused';
    document.body.dataset.state = bodyState;
  }, [phase]);

  useEffect(() => {
    stageIdRef.current = stageId;
  }, [stageId]);

  useEffect(() => {
    chassisIdRef.current = chassisId;
  }, [chassisId]);

  useEffect(() => {
    transmissionRef.current = transmission;
  }, [transmission]);

  useEffect(() => {
    assistRef.current = assist;
  }, [assist]);

  useEffect(() => {
    steeringModeRef.current = steeringMode;
  }, [steeringMode]);

  useEffect(() => {
    brakeBiasRef.current = brakeBias;
  }, [brakeBias]);

  useEffect(() => {
    showTelemetryRef.current = showTelemetry;
  }, [showTelemetry]);

  useEffect(() => {
    titleFocusRowRef.current = titleFocusRow;
  }, [titleFocusRow]);

  useEffect(() => {
    pitFocusSectionRef.current = pitFocusSection;
  }, [pitFocusSection]);

  const buildCurrentSessionSummary = useCallback((): LapSummary => {
    const s = physicsRef.current;
    const absPct = s.totalSampleCount > 0 ? (s.absSampleCount / s.totalSampleCount) * 100 : 0;
    return {
      stageId: stageIdRef.current,
      chassisId: chassisIdRef.current,
      lapNumber: s.lapNumber,
      lapTime: s.lapTime,
      bestLapTime: bestLapsRef.current[stageIdRef.current] ?? s.bestLapTime,
      isNewBest: false,
      peakDriftAngleDeg: s.peakDriftAngleDeg,
      driftFlowScore: Math.round(s.driftFlowScore),
      absEngagementPct: absPct,
      topSpeedKmh: s.topSpeedKmh,
      samples: lapSamplesRef.current.slice(),
    };
  }, []);

  const resetRunForStage = useCallback((nextStageId: StageId, nextChassisId: ChassisId) => {
    const stage = getStageDefinition(nextStageId);
    const chassis = getChassisSpec(nextChassisId);
    const bestLap = bestLapsRef.current[nextStageId] ?? null;

    const fresh = createInitialVehicleState(stage, chassis, bestLap);
    physicsRef.current = fresh;
    currentGhostRef.current = [];
    lapSamplesRef.current = [];
    sparkBufferRef.current = [];
    sampleTimerRef.current = 0;
    ghostTimerRef.current = 0;

    rendererRef.current?.setStage(stage);
    rendererRef.current?.resetCameraToCar(fresh);
    audioRef.current?.applyChassisVoice(chassis);
  }, []);

  const handleSelectStage = useCallback(
    (nextStageId: StageId) => {
      setStageId(nextStageId);
      stageIdRef.current = nextStageId;
      resetRunForStage(nextStageId, chassisIdRef.current);
    },
    [resetRunForStage]
  );

  const handleSelectChassis = useCallback((nextChassisId: ChassisId) => {
    const spec = getChassisSpec(nextChassisId);
    setChassisId(nextChassisId);
    chassisIdRef.current = nextChassisId;
    setBrakeBias(spec.defaultBrakeBias);
    brakeBiasRef.current = spec.defaultBrakeBias;
    audioRef.current?.applyChassisVoice(spec);
  }, []);

  const handleStartPlaying = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    controllerRef.current?.clearHeldKeys();
    const stage = getStageDefinition(stageIdRef.current);
    const chassis = getChassisSpec(chassisIdRef.current);

    if (phaseRef.current === 'title') {
      resetRunForStage(stage.id, chassis.id);
    }
    audioRef.current?.unlockAndStart(chassis);
    setPhase('playing');
    phaseRef.current = 'playing';
    document.body.dataset.state = 'playing';
  }, [resetRunForStage]);

  const handleOpenPitWall = useCallback(() => {
    audioRef.current?.suspend();
    setActiveSummary(buildCurrentSessionSummary());
    setPitFocusSection(0);
    setPhase('paused');
  }, [buildCurrentSessionSummary]);

  const handleResume = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    controllerRef.current?.clearHeldKeys();
    const chassis = getChassisSpec(chassisIdRef.current);
    audioRef.current?.unlockAndStart(chassis);
    setPhase('playing');
    phaseRef.current = 'playing';
    document.body.dataset.state = 'playing';
  }, []);

  const handleRestart = useCallback(() => {
    resetRunForStage(stageIdRef.current, chassisIdRef.current);
    handleResume();
  }, [handleResume, resetRunForStage]);

  const handleReturnTitle = useCallback(() => {
    audioRef.current?.suspend();
    resetRunForStage(stageIdRef.current, chassisIdRef.current);
    setPhase('title');
  }, [resetRunForStage]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = audioRef.current ? audioRef.current.toggleMute() : !muted;
    setMuted(nextMuted);
  }, [muted]);

  const handleConnectDualSense = useCallback(async () => {
    await connectDualSense();
  }, [connectDualSense]);

  useEffect(() => {
    if (phase !== 'title') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleStartPlaying();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handleStartPlaying]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initialStage = getStageDefinition(stageIdRef.current);
    const renderer = new ArchitecturalTrackRenderer(canvas, initialStage);
    const controller = new SlipangleInputAdapter();
    const audio = new MotorsportAudioEngine();

    rendererRef.current = renderer;
    controllerRef.current = controller;
    audioRef.current = audio;

    const handleResize = () => {
      renderer.resize(window.innerWidth, window.innerHeight);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    if (phaseRef.current === 'title') {
      physicsRef.current.x = 1700;
      physicsRef.current.y = 1160 + 325;
      physicsRef.current.heading = 0;
      physicsRef.current.vx = 185;
      physicsRef.current.vy = 0;
    }

    let rafId = 0;
    let lastMs = performance.now();
    let lastSource: ControlInput['source'] = 'keyboard';
    let hudTextTimer = 0;
    let pausedCanvasNeedsPaint = true;
    let lastStagePainted: StageId = stageIdRef.current;
    let lastChassisPainted: ChassisId = chassisIdRef.current;

    const setTextIfChanged = (el: HTMLElement | null, val: string) => {
      if (el && el.textContent !== val) el.textContent = val;
    };

    const drawSparkline = (
      stage: ReturnType<typeof getStageDefinition>,
      chassis: ReturnType<typeof getChassisSpec>
    ) => {
      const sparkCanvas = hudRefs.current.sparkCanvas;
      if (!sparkCanvas || !showTelemetryRef.current) return;
      const sCtx = sparkCanvas.getContext('2d');
      if (!sCtx) return;

      const w = sparkCanvas.width;
      const ht = sparkCanvas.height;
      const buf = sparkBufferRef.current;
      sCtx.clearRect(0, 0, w, ht);

      sCtx.strokeStyle =
        stage.theme === 'night' ? 'rgba(229,233,240,0.12)' : 'rgba(20,20,22,0.12)';
      sCtx.lineWidth = 1;
      sCtx.beginPath();
      sCtx.moveTo(0, ht * 0.5);
      sCtx.lineTo(w, ht * 0.5);
      sCtx.stroke();

      if (buf.length <= 1) return;
      const stepX = w / (SPARK_HISTORY - 1);

      sCtx.strokeStyle = 'rgba(224, 52, 36, 0.34)';
      sCtx.lineWidth = 2;
      for (let i = 0; i < buf.length; i++) {
        if (buf[i].abs) {
          const x = i * stepX;
          sCtx.beginPath();
          sCtx.moveTo(x, 0);
          sCtx.lineTo(x, ht);
          sCtx.stroke();
        }
      }

      sCtx.strokeStyle = stage.theme === 'night' ? '#34d399' : '#141416';
      sCtx.lineWidth = 1.4;
      sCtx.beginPath();
      for (let i = 0; i < buf.length; i++) {
        const x = i * stepX;
        const y = ht - 3 - buf[i].throttle * (ht - 8);
        if (i === 0) sCtx.moveTo(x, y);
        else sCtx.lineTo(x, y);
      }
      sCtx.stroke();

      sCtx.strokeStyle = '#e03424';
      sCtx.lineWidth = 1.4;
      sCtx.beginPath();
      for (let i = 0; i < buf.length; i++) {
        const x = i * stepX;
        const y = ht - 3 - buf[i].brake * (ht - 8);
        if (i === 0) sCtx.moveTo(x, y);
        else sCtx.lineTo(x, y);
      }
      sCtx.stroke();

      sCtx.strokeStyle = chassis.accentHex;
      sCtx.lineWidth = 1.1;
      sCtx.setLineDash([2, 2]);
      sCtx.beginPath();
      for (let i = 0; i < buf.length; i++) {
        const x = i * stepX;
        const y = ht - 3 - buf[i].slip * (ht - 8);
        if (i === 0) sCtx.moveTo(x, y);
        else sCtx.lineTo(x, y);
      }
      sCtx.stroke();
      sCtx.setLineDash([]);
    };

    let lastRpmScale = '';
    let lastRpmColor = '';
    let lastGTransform = '';
    let lastL2Scale = '';
    let lastR2Scale = '';
    let lastR2Color = '';

    const updateHudDom = (
      state: VehiclePhysicsState,
      stage: ReturnType<typeof getStageDefinition>,
      dt: number
    ) => {
      const h = hudRefs.current;

      if (h.rpmFillEl) {
        const ratio = Math.max(0.05, Math.min(1, state.rpmRatio));
        const nextScale = `scaleX(${ratio.toFixed(2)})`;
        if (nextScale !== lastRpmScale) {
          lastRpmScale = nextScale;
          h.rpmFillEl.style.transform = nextScale;
        }
        const nextCol =
          ratio > 0.9
            ? '#e03424'
            : ratio > 0.72
              ? '#d97706'
              : stage.theme === 'night'
                ? '#f1f5f9'
                : '#141416';
        if (nextCol !== lastRpmColor) {
          lastRpmColor = nextCol;
          h.rpmFillEl.style.backgroundColor = nextCol;
        }
      }
      if (h.gDotEl) {
        const gx = Math.max(-24, Math.min(24, state.gLat * 16));
        const gy = Math.max(-24, Math.min(24, -state.gLong * 16));
        const nextG = `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`;
        if (nextG !== lastGTransform) {
          lastGTransform = nextG;
          h.gDotEl.style.transform = nextG;
        }
      }
      if (h.l2BarEl) {
        const nextL2 = `scaleY(${state.brakeApplied.toFixed(2)})`;
        if (nextL2 !== lastL2Scale) {
          lastL2Scale = nextL2;
          h.l2BarEl.style.transform = nextL2;
        }
      }
      if (h.r2BarEl) {
        const nextR2 = `scaleY(${state.throttleApplied.toFixed(2)})`;
        if (nextR2 !== lastR2Scale) {
          lastR2Scale = nextR2;
          h.r2BarEl.style.transform = nextR2;
        }
        const nextR2Col = state.tractionBreakaway
          ? '#d97706'
          : stage.theme === 'night'
            ? '#34d399'
            : '#141416';
        if (nextR2Col !== lastR2Color) {
          lastR2Color = nextR2Col;
          h.r2BarEl.style.backgroundColor = nextR2Col;
        }
      }

      hudTextTimer += dt;
      if (hudTextTimer < 0.066) return;
      hudTextTimer = 0;

      setTextIfChanged(h.lapTimeEl, formatLapTime(state.lapTime));
      if (h.deltaEl) {
        if (stage.isCircuit) {
          if (state.liveDeltaSec !== null) {
            const sign = state.liveDeltaSec >= 0 ? '+' : '';
            setTextIfChanged(h.deltaEl, `${sign}${state.liveDeltaSec.toFixed(2)}s`);
            h.deltaEl.style.color = state.liveDeltaSec <= 0 ? '#16a34a' : '#e03424';
          } else if (state.bestLapTime !== null) {
            setTextIfChanged(h.deltaEl, `BEST ${formatLapTime(state.bestLapTime)}`);
            h.deltaEl.style.color = '';
          } else {
            setTextIfChanged(h.deltaEl, `LAP ${state.lapNumber}`);
            h.deltaEl.style.color = '';
          }
        } else {
          setTextIfChanged(
            h.deltaEl,
            state.slalomPassed > 0 ? `GATES ${state.slalomPassed}` : 'OPEN SANDBOX'
          );
        }
      }
      if (h.driftEl) {
        setTextIfChanged(
          h.driftEl,
          state.slipAngleDeg > 6
            ? `SLIP ${Math.round(state.slipAngleDeg)}° · FLOW ${Math.round(state.driftFlowScore)}`
            : `SLIP ${Math.round(state.slipAngleDeg)}°`
        );
        h.driftEl.style.color = state.slipAngleDeg > 14 ? '#e03424' : '';
      }
      setTextIfChanged(h.gearEl, String(state.gear));
      setTextIfChanged(h.speedEl, String(Math.round(state.speedKmh)).padStart(3, '0'));
      setTextIfChanged(h.rpmTextEl, `${Math.round(state.rpm)} RPM`);
      const gMag = Math.hypot(state.gLat, state.gLong);
      setTextIfChanged(h.gReadoutEl, `${gMag.toFixed(1)}G`);
      if (h.absTagEl) {
        setTextIfChanged(h.absTagEl, state.absActive ? 'ABS' : 'L2');
        h.absTagEl.style.color = state.absActive ? '#e03424' : '';
      }
      if (h.slipTagEl) {
        setTextIfChanged(h.slipTagEl, state.tractionBreakaway ? 'SLIP' : 'R2');
        h.slipTagEl.style.color = state.tractionBreakaway ? '#d97706' : '';
      }
      if (h.surfaceEl) {
        setTextIfChanged(h.surfaceEl, SURFACE_LABELS[state.surface]);
        h.surfaceEl.style.color =
          state.surface === 'puddle'
            ? '#1b5cff'
            : state.surface === 'curb'
              ? '#e03424'
              : '';
      }
    };

    const tick = (nowMs: number) => {
      const rawDt = (nowMs - lastMs) / 1000;
      lastMs = nowMs;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      const stage = getStageDefinition(stageIdRef.current);
      const chassis = getChassisSpec(chassisIdRef.current);
      const { control, actions, touchpadDeltaX } = controller.sampleFrame(
        dt,
        steeringModeRef.current
      );

      if (control.source !== lastSource) {
        lastSource = control.source;
        setInputSource(control.source);
      }

      if (actions.mute) {
        const nextMuted = audio.toggleMute();
        setMuted(nextMuted);
      }

      if (Math.abs(touchpadDeltaX) > 0.003) {
        const nextBias = Math.max(
          0.45,
          Math.min(0.75, brakeBiasRef.current + touchpadDeltaX * 0.45)
        );
        brakeBiasRef.current = nextBias;
        setBrakeBias(nextBias);
      }

      const currentPhase = phaseRef.current;
      if (
        currentPhase === 'playing' ||
        currentPhase === 'title' ||
        stageIdRef.current !== lastStagePainted ||
        chassisIdRef.current !== lastChassisPainted
      ) {
        pausedCanvasNeedsPaint = true;
        lastStagePainted = stageIdRef.current;
        lastChassisPainted = chassisIdRef.current;
      }

      if (currentPhase === 'title') {
        if (actions.down) {
          setDpadNavActive(true);
          setTitleFocusRow((r) => (r + 1) % 4);
        } else if (actions.up) {
          setDpadNavActive(true);
          setTitleFocusRow((r) => (r + 3) % 4);
        } else if (actions.left || actions.right) {
          setDpadNavActive(true);
          const dir = actions.right ? 1 : -1;
          if (titleFocusRowRef.current === 1) {
            const idx = STAGES.findIndex((s) => s.id === stageIdRef.current);
            const next = STAGES[(idx + dir + STAGES.length) % STAGES.length];
            handleSelectStage(next.id);
          } else if (titleFocusRowRef.current === 2) {
            const idx = CHASSIS_LIST.findIndex((c) => c.id === chassisIdRef.current);
            const next = CHASSIS_LIST[(idx + dir + CHASSIS_LIST.length) % CHASSIS_LIST.length];
            handleSelectChassis(next.id);
          }
        } else if (actions.confirm) {
          if (titleFocusRowRef.current === 3) {
            void handleConnectDualSense();
          } else {
            handleStartPlaying();
          }
        }

        demoAngleRef.current += dt * 0.62;
        const a = demoAngleRef.current;
        const demoInput: ControlInput = {
          steer: -0.44 + Math.sin(a * 2) * 0.08,
          throttle: 0.72,
          brake: 0,
          handbrake: false,
          shiftUp: false,
          shiftDown: false,
          gyroTiltX: 0,
          gyroTiltY: 0,
          touchpadActive: false,
          touchpadX: 0.5,
          touchpadY: 0.5,
          source: 'keyboard',
        };
        const stepOut = stepVehiclePhysics(
          physicsRef.current,
          demoInput,
          chassis,
          stage,
          { transmission: 'AUTO', assist: 'LIGHT', brakeBias: 0.58 },
          dt,
          [],
          null
        );
        physicsRef.current = stepOut.state;
        renderer.render(stepOut.state, chassis, null, dt, {
          isTitleDemo: true,
          gyroLookX: 0,
          gyroLookY: 0,
          showVectors: true,
        });
        controller.sendHaptics(
          computeHapticsFromPhysics(stepOut.state, chassis, nowMs / 1000, false)
        );
      } else if (currentPhase === 'playing') {
        if (actions.options) {
          handleOpenPitWall();
        } else {
          if (actions.triangle) {
            const nextTx: TransmissionMode =
              transmissionRef.current === 'AUTO' ? 'MANUAL' : 'AUTO';
            transmissionRef.current = nextTx;
            setTransmission(nextTx);
          }
          if (actions.touchpadClick) {
            const nextShow = !showTelemetryRef.current;
            showTelemetryRef.current = nextShow;
            setShowTelemetry(nextShow);
          }
          if (actions.l3) {
            const nextSteer: SteeringMode = steeringModeRef.current === 'STICK' ? 'GYRO' : 'STICK';
            steeringModeRef.current = nextSteer;
            setSteeringMode(nextSteer);
          }
          if (actions.square) {
            resetRunForStage(stageIdRef.current, chassisIdRef.current);
          }
          if (actions.cycleChassis) {
            const idx = CHASSIS_LIST.findIndex((c) => c.id === chassisIdRef.current);
            const next = CHASSIS_LIST[(idx + 1) % CHASSIS_LIST.length];
            handleSelectChassis(next.id);
          }

          if (!audio.isRunning() && (control.throttle > 0.05 || control.brake > 0.05)) {
            audio.unlockAndStart(chassis);
          }

          const bestGhost = bestGhostsRef.current[stage.id] ?? null;
          const stepOut = stepVehiclePhysics(
            physicsRef.current,
            control,
            chassis,
            stage,
            {
              transmission: transmissionRef.current,
              assist: assistRef.current,
              brakeBias: brakeBiasRef.current,
            },
            dt,
            lapSamplesRef.current,
            bestGhost
          );
          physicsRef.current = stepOut.state;

          sampleTimerRef.current += dt;
          if (sampleTimerRef.current >= 0.066) {
            sampleTimerRef.current = 0;
            sparkBufferRef.current.push({
              throttle: stepOut.state.throttleApplied,
              brake: stepOut.state.brakeApplied,
              abs: stepOut.state.absActive,
              slip: stepOut.state.rearSlipRatio,
            });
            if (sparkBufferRef.current.length > SPARK_HISTORY) {
              sparkBufferRef.current.shift();
            }
            drawSparkline(stage, chassis);
            if (lapSamplesRef.current.length < 2400) {
              lapSamplesRef.current.push({
                time: stepOut.state.lapTime,
                speedKmh: stepOut.state.speedKmh,
                throttle: stepOut.state.throttleApplied,
                brake: stepOut.state.brakeApplied,
                absActive: stepOut.state.absActive,
                rearSlip: stepOut.state.rearSlipRatio,
                slipAngleDeg: stepOut.state.slipAngleDeg,
                gLat: stepOut.state.gLat,
                gLong: stepOut.state.gLong,
                surface: stepOut.state.surface,
                rpmRatio: stepOut.state.rpmRatio,
              });
            }
          }

          if (stage.isCircuit) {
            ghostTimerRef.current += dt;
            if (ghostTimerRef.current >= 0.083) {
              ghostTimerRef.current = 0;
              currentGhostRef.current.push({
                time: stepOut.state.lapTime,
                x: stepOut.state.x,
                y: stepOut.state.y,
                heading: stepOut.state.heading,
                steerAngle: stepOut.state.steerAngle,
                brakeLights: stepOut.state.brakeApplied > 0.15,
                progress: stepOut.state.trackProgress,
              });
            }
          }

          if (stepOut.completedLap) {
            if (stepOut.completedLap.isNewBest) {
              bestLapsRef.current[stage.id] = stepOut.completedLap.lapTime;
              bestGhostsRef.current[stage.id] = currentGhostRef.current.slice();
            }
            currentGhostRef.current = [];
            lapSamplesRef.current = [];
            audio.suspend();
            setActiveSummary(stepOut.completedLap);
            setPitFocusSection(0);
            setPhase('lap-summary');
          }

          audio.update(stepOut.state, chassis, {
            curbThumpLeft: stepOut.curbThumpLeft,
            curbThumpRight: stepOut.curbThumpRight,
            woodClatter: stepOut.woodClatter,
            puddleSplash: stepOut.puddleSplash,
            gearChanged: stepOut.gearChanged,
          });

          controller.sendHaptics(
            computeHapticsFromPhysics(stepOut.state, chassis, nowMs / 1000, true)
          );

          const ghostFrame = interpolateGhostFrame(bestGhost, stepOut.state.lapTime);
          renderer.render(stepOut.state, chassis, ghostFrame, dt, {
            isTitleDemo: false,
            gyroLookX: steeringModeRef.current === 'STICK' ? control.gyroTiltX : 0,
            gyroLookY: steeringModeRef.current === 'STICK' ? control.gyroTiltY : 0,
            showVectors: showTelemetryRef.current,
          });
          updateHudDom(stepOut.state, stage, dt);
        }
      } else {
        if (actions.options || actions.back) {
          handleResume();
        } else if (actions.down) {
          setPitFocusSection((s) => (s + 1) % 4);
        } else if (actions.up) {
          setPitFocusSection((s) => (s + 3) % 4);
        } else if (actions.left || actions.right) {
          const dir = actions.right ? 1 : -1;
          if (pitFocusSectionRef.current === 1) {
            const idx = STAGES.findIndex((s) => s.id === stageIdRef.current);
            const next = STAGES[(idx + dir + STAGES.length) % STAGES.length];
            handleSelectStage(next.id);
          } else if (pitFocusSectionRef.current === 2) {
            const idx = CHASSIS_LIST.findIndex((c) => c.id === chassisIdRef.current);
            const next = CHASSIS_LIST[(idx + dir + CHASSIS_LIST.length) % CHASSIS_LIST.length];
            handleSelectChassis(next.id);
          } else if (pitFocusSectionRef.current === 3) {
            const nextBias = Math.max(0.45, Math.min(0.75, brakeBiasRef.current + dir * 0.02));
            brakeBiasRef.current = nextBias;
            setBrakeBias(nextBias);
          }
        } else if (actions.confirm && pitFocusSectionRef.current === 0) {
          handleResume();
        } else if (actions.triangle) {
          const nextTx: TransmissionMode =
            transmissionRef.current === 'AUTO' ? 'MANUAL' : 'AUTO';
          transmissionRef.current = nextTx;
          setTransmission(nextTx);
        }

        if (pausedCanvasNeedsPaint) {
          pausedCanvasNeedsPaint = false;
          renderer.render(physicsRef.current, chassis, null, 0.016, {
            isTitleDemo: false,
            gyroLookX: 0,
            gyroLookY: 0,
            showVectors: showTelemetryRef.current,
          });
        }
        controller.sendHaptics(
          computeHapticsFromPhysics(physicsRef.current, chassis, nowMs / 1000, false)
        );
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      controller.dispose();
      audio.dispose();
      dualsenseService.resetToIdle();
    };
  }, [
    handleConnectDualSense,
    handleOpenPitWall,
    handleResume,
    handleSelectChassis,
    handleSelectStage,
    handleStartPlaying,
    resetRunForStage,
  ]);

  const currentStage = getStageDefinition(stageId);
  const currentChassis = getChassisSpec(chassisId);

  return (
    <main className="exp-slipangle relative w-full h-full overflow-hidden">
      <canvas ref={canvasRef} data-testid="track-canvas" className="block w-full h-full" />

      {phase === 'title' && (
        <TitleOverlay
          selectedStage={stageId}
          selectedChassis={chassisId}
          focusRow={titleFocusRow}
          dpadNavActive={dpadNavActive}
          hidConnected={hidConnected}
          hidStatusMessage={hidStatusMessage}
          onSelectStage={handleSelectStage}
          onSelectChassis={handleSelectChassis}
          onStart={handleStartPlaying}
          onConnectDualSense={handleConnectDualSense}
        />
      )}

      {phase === 'playing' && (
        <CockpitHud
          stage={currentStage}
          chassis={currentChassis}
          transmission={transmission}
          assist={assist}
          steeringMode={steeringMode}
          brakeBias={brakeBias}
          hidConnected={hidConnected}
          inputSource={inputSource}
          muted={muted}
          showTelemetry={showTelemetry}
          refs={hudRefs}
          onToggleMute={handleToggleMute}
          onResetCar={handleRestart}
          onOpenMenu={handleOpenPitWall}
        />
      )}

      {(phase === 'paused' || phase === 'lap-summary') && activeSummary && (
        <PitWallSheet
          mode={phase === 'lap-summary' ? 'lap-summary' : 'paused'}
          summary={activeSummary}
          selectedStage={stageId}
          selectedChassis={chassisId}
          transmission={transmission}
          assist={assist}
          steeringMode={steeringMode}
          brakeBias={brakeBias}
          hidConnected={hidConnected}
          hidStatusMessage={hidStatusMessage}
          focusSection={pitFocusSection}
          onResume={handleResume}
          onRestart={handleRestart}
          onReturnTitle={handleReturnTitle}
          onSelectStage={handleSelectStage}
          onSelectChassis={handleSelectChassis}
          onToggleTransmission={() =>
            setTransmission((t) => (t === 'AUTO' ? 'MANUAL' : 'AUTO'))
          }
          onToggleAssist={() => setAssist((a) => (a === 'LIGHT' ? 'PRO' : 'LIGHT'))}
          onToggleSteering={() =>
            setSteeringMode((m) => (m === 'STICK' ? 'GYRO' : 'STICK'))
          }
          onChangeBrakeBias={(b) => setBrakeBias(b)}
          onConnectDualSense={handleConnectDualSense}
        />
      )}
    </main>
  );
}
