import { useCallback, useEffect, useRef, useState } from 'react';
import { dualsenseService, useDualSenseStatus } from '@shared/dualsense';
import type { ExperienceProps } from '@shared/experiences';
import { clamp } from '@shared/math';
import { ChromaHud } from './components/ChromaHud';
import { ContractCompleteCard } from './components/ContractCompleteCard';
import { GripCalibrationOverlay } from './components/GripCalibrationOverlay';
import {
  NOZZLES,
  PIGMENTS,
  SURFACES,
  getNozzleById,
  getPigmentById,
  getSurfaceById,
} from './data/palettes';
import { STENCIL_CONTRACTS, getContractByIndex } from './data/stencils';
import { ChromaAudioEngine } from './engine/audio';
import { createCanPhysicsState, stepCanPhysics } from './engine/canPhysics';
import { computeChromaHaptics } from './engine/haptics';
import { ChromaInputAdapter } from './engine/input';
import { ChromaPainterEngine, evaluateStencilCoverage } from './engine/painter';
import { ChromaScene3D } from './engine/scene3d';
import type {
  ChromaHudSnapshot,
  ChromaMode,
  ContractReport,
  GripMode,
  NozzleId,
  SurfaceId,
} from './types';

const STENCIL_PEEL_COVERAGE_THRESHOLD = 85;
const VERTICAL_UNLOCK_HOLD_SEC = 0.65;

export default function ChromaExperience({ autoStart = false }: ExperienceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const painterRef = useRef<ChromaPainterEngine | null>(null);
  const inputRef = useRef<ChromaInputAdapter | null>(null);
  const audioRef = useRef<ChromaAudioEngine | null>(null);

  const { hidConnected, connect: connectDualSense } = useDualSenseStatus();

  const [gripReady, setGripReady] = useState<boolean>(autoStart);
  const [verticalProgress, setVerticalProgress] = useState<number>(0);
  const [completedReport, setCompletedReport] = useState<ContractReport | null>(null);
  const [showcaseUiHidden, setShowcaseUiHidden] = useState<boolean>(false);

  const initialContract = getContractByIndex(0);
  const initialLayer = initialContract.layers[0];

  const [hud, setHud] = useState<ChromaHudSnapshot>({
    mode: 'contracts',
    gripMode: hidConnected ? 'CAN' : 'STANDARD',
    gripReady: autoStart,
    inputSource: hidConnected ? 'dualsense-hid' : 'kbm',
    psi: 88,
    lowPressure: false,
    nozzleId: 'soft',
    pigmentId: initialLayer.suggestedPigmentId,
    surfaceId: initialContract.recommendedSurface,
    contractIndex: 0,
    layerIndex: 0,
    layerTotal: initialContract.layers.length,
    layerLabel: initialLayer.label,
    coveragePct: 0,
    peelReady: false,
    peelProgress: 0,
    rulerActive: false,
    undoCount: 0,
    activeDrips: 0,
    muted: false,
  });

  // Mutable 60fps simulation refs (zero React re-renders during painting)
  const simRef = useRef({
    mode: 'contracts' as ChromaMode,
    gripMode: (hidConnected ? 'CAN' : 'STANDARD') as GripMode,
    gripReady: autoStart,
    nozzleId: 'soft' as NozzleId,
    pigmentId: initialLayer.suggestedPigmentId,
    surfaceId: initialContract.recommendedSurface as SurfaceId,
    contractIndex: 0,
    layerIndex: 0,
    layerCoverages: [] as number[],
    coveragePct: 0,
    peelReady: false,
    peelProgress: 0,
    peelVelocity: 0,
    peelSnapImpulse: 0,
    autoPeeling: false,
    rulerActive: false,
    rulerAnchorX: 0.5,
    rulerAnchorY: 0.5,
    rulerAngleRad: 0,
    wasSprayingStroke: false,
    muted: false,
    can: createCanPhysicsState(88),
    reportOpen: false,
  });

  const loadContractLayer = useCallback(
    (contractIdx: number, layerIdx: number, resetWall: boolean) => {
      const sim = simRef.current;
      const contract = getContractByIndex(contractIdx);
      const layer = contract.layers[layerIdx];
      if (!layer) return;

      sim.contractIndex = ((contractIdx % STENCIL_CONTRACTS.length) + STENCIL_CONTRACTS.length) % STENCIL_CONTRACTS.length;
      sim.layerIndex = layerIdx;
      sim.pigmentId = layer.suggestedPigmentId;
      sim.coveragePct = 0;
      sim.peelReady = false;
      sim.peelProgress = 0;
      sim.peelVelocity = 0;
      sim.autoPeeling = false;
      sim.reportOpen = false;
      setCompletedReport(null);
      setShowcaseUiHidden(false);

      if (resetWall) {
        sim.surfaceId = contract.recommendedSurface;
        sim.layerCoverages = [];
        sim.can = createCanPhysicsState(90);
        painterRef.current?.setSurface(getSurfaceById(contract.recommendedSurface));
        painterRef.current?.clearWall();
      }
      painterRef.current?.setStencilLayer(layer);
    },
    []
  );

  const handleConfirmGrip = useCallback((mode: GripMode) => {
    const sim = simRef.current;
    sim.gripMode = mode;
    sim.gripReady = true;
    setGripReady(true);
    audioRef.current?.init();
    audioRef.current?.triggerCapClick();
    inputRef.current?.recenter();
    document.body.dataset.state = 'playing';
  }, []);

  const handleSelectMode = useCallback(
    (nextMode: ChromaMode) => {
      const sim = simRef.current;
      sim.mode = nextMode;
      sim.rulerActive = false;
      sim.reportOpen = false;
      setCompletedReport(null);
      audioRef.current?.triggerCapClick();
      if (nextMode === 'contracts') {
        loadContractLayer(sim.contractIndex, 0, true);
      } else {
        painterRef.current?.setStencilLayer(null);
        painterRef.current?.clearWall();
        sim.can = createCanPhysicsState(92);
        sim.coveragePct = 0;
        sim.peelReady = false;
        sim.peelProgress = 0;
      }
    },
    [loadContractLayer]
  );

  const handleSelectNozzle = useCallback((id: NozzleId) => {
    simRef.current.nozzleId = id;
    audioRef.current?.triggerCapClick();
  }, []);

  const handleSelectPigment = useCallback((id: string) => {
    simRef.current.pigmentId = id;
    audioRef.current?.triggerCapClick();
  }, []);

  const handleSelectSurface = useCallback((id: SurfaceId) => {
    simRef.current.surfaceId = id;
    painterRef.current?.setSurface(getSurfaceById(id));
    audioRef.current?.triggerCapClick();
  }, []);

  const handleNextContract = useCallback(() => {
    const sim = simRef.current;
    sim.mode = 'contracts';
    loadContractLayer(sim.contractIndex + 1, 0, true);
    audioRef.current?.triggerCapClick();
  }, [loadContractLayer]);

  const handlePeelStencil = useCallback(() => {
    const sim = simRef.current;
    if (sim.mode === 'contracts' && sim.peelReady && !sim.autoPeeling) {
      sim.autoPeeling = true;
      audioRef.current?.init();
    }
  }, []);

  const handleTouchUpFreewall = useCallback(() => {
    const sim = simRef.current;
    sim.mode = 'freewall';
    sim.reportOpen = false;
    sim.peelReady = false;
    sim.peelProgress = 0;
    sim.autoPeeling = false;
    setCompletedReport(null);
    setShowcaseUiHidden(false);
    painterRef.current?.setStencilLayer(null);
    audioRef.current?.triggerCapClick();
  }, []);

  const handleToggleGrip = useCallback(() => {
    const sim = simRef.current;
    sim.gripMode = sim.gripMode === 'CAN' ? 'STANDARD' : 'CAN';
    inputRef.current?.recenter();
    audioRef.current?.triggerCapClick();
  }, []);

  const handleRecenter = useCallback(() => {
    inputRef.current?.recenter();
    audioRef.current?.triggerCapClick();
  }, []);

  const handleUndo = useCallback(() => {
    if (simRef.current.mode !== 'freewall') return;
    if (painterRef.current?.undo()) {
      audioRef.current?.triggerCapClick();
    }
  }, []);

  const handleClear = useCallback(() => {
    if (simRef.current.mode !== 'freewall') return;
    painterRef.current?.pushUndoSnapshot();
    painterRef.current?.clearWall();
    audioRef.current?.triggerCapClick();
  }, []);

  const handleExportPng = useCallback(() => {
    const dataUrl = painterRef.current?.exportPngDataUrl();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = `chroma-94-${Date.now()}.png`;
    link.href = dataUrl;
    link.click();
    audioRef.current?.triggerCapClick();
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = !simRef.current.muted;
    simRef.current.muted = next;
    audioRef.current?.setMuted(next);
  }, []);

  const handleConnectHid = useCallback(async () => {
    audioRef.current?.init();
    const res = await connectDualSense();
    if (res.ok) {
      simRef.current.gripMode = 'CAN';
      inputRef.current?.recenter();
    }
  }, [connectDualSense]);

  // Main 60fps simulation, painting, haptics & procedural audio loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initialSurf = getSurfaceById(simRef.current.surfaceId);
    const painter = new ChromaPainterEngine(initialSurf);
    const scene3d = new ChromaScene3D(canvas, painter);
    const input = new ChromaInputAdapter();
    const audio = new ChromaAudioEngine();

    painterRef.current = painter;
    inputRef.current = input;
    audioRef.current = audio;

    const syncResize = () => {
      scene3d.resize(window.innerWidth, window.innerHeight);
    };
    syncResize();
    window.addEventListener('resize', syncResize);

    // Load initial stencil layer
    const startContract = getContractByIndex(0);
    painter.setStencilLayer(startContract.layers[0]);

    input.attach(canvas);
    document.body.dataset.state = simRef.current.gripReady ? 'playing' : 'title';

    const onFirstPointer = () => {
      audio.init();
    };
    window.addEventListener('pointerdown', onFirstPointer, { passive: true });

    let rafId = 0;
    let lastMs = performance.now();
    const startMs = lastMs;
    let hudTimer = 0;

    const completeLayerPeel = () => {
      const sim = simRef.current;
      const contract = getContractByIndex(sim.contractIndex);
      sim.layerCoverages.push(sim.coveragePct);
      sim.peelSnapImpulse = 1.0;
      audio.triggerPeelSnap();

      const nextLayerIdx = sim.layerIndex + 1;
      if (nextLayerIdx < contract.layers.length) {
        loadContractLayer(sim.contractIndex, nextLayerIdx, false);
      } else {
        // Finished all layers -> compute editorial print-house contract report!
        painter.setStencilLayer(null);
        sim.peelReady = false;
        sim.peelProgress = 0;
        sim.reportOpen = true;

        const avgCoverage =
          sim.layerCoverages.reduce((a, b) => a + b, 0) /
          Math.max(1, sim.layerCoverages.length);
        const dripDiscipline = clamp(100 - painter.totalDripsSpawned * 4.5, 30, 100);
        const pressureControl =
          sim.can.spraySamplesTotal > 0
            ? clamp((sim.can.spraySamplesGoodPsi / sim.can.spraySamplesTotal) * 100, 20, 100)
            : 95;
        const composite = avgCoverage * 0.45 + dripDiscipline * 0.3 + pressureControl * 0.25;
        const grade: ContractReport['grade'] =
          composite >= 88 ? 'S' : composite >= 74 ? 'A' : 'B';

        setCompletedReport({
          contractId: contract.id,
          contractCode: contract.code,
          contractTitle: contract.title,
          coveragePct: avgCoverage,
          dripDisciplinePct: dripDiscipline,
          pressureControlPct: pressureControl,
          grade,
          layerCount: contract.layers.length,
        });
      }
    };

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const timeSec = (nowMs - startMs) / 1000;

      const sim = simRef.current;
      const frame = input.poll(dt, sim.gripMode, sim.mode === 'contracts' && sim.peelReady);

      if (frame.toggleMute) {
        sim.muted = !sim.muted;
        audio.setMuted(sim.muted);
      }

      // --- Phase A: Diegetic Grip Calibration Overlay ---
      if (!sim.gripReady) {
        const progress = clamp(frame.verticalHoldSec / VERTICAL_UNLOCK_HOLD_SEC, 0, 1);
        setVerticalProgress(progress);

        if (progress >= 1 || frame.confirm) {
          handleConfirmGrip(
            frame.source === 'dualsense-hid' ? 'CAN' : 'STANDARD'
          );
        } else if (frame.toggleGrip) {
          handleConfirmGrip('STANDARD');
        }

        const pigment = getPigmentById(sim.pigmentId);
        const nozzle = getNozzleById(sim.nozzleId);
        scene3d.render({
          aimX: 0.5,
          aimY: 0.5,
          distance: 0.35,
          valveOpen: 0,
          effectiveFlow: 0,
          nozzle,
          nozzleAngleRad: frame.nozzleAngleRad,
          pigment,
          surfaceId: sim.surfaceId,
          psi: sim.can.psi,
          topHitImpulse: 0,
          bottomHitImpulse: 0,
          manualShakeIntensity: 0,
          peelReady: false,
          peelProgress: 0,
          rulerActive: false,
          rulerAnchorX: 0.5,
          rulerAnchorY: 0.5,
          rulerAngleRad: 0,
          isCalibrating: true,
          timeSec,
          dt,
        });
        input.sendHaptics(
          computeChromaHaptics({
            psi: sim.can.psi,
            nozzleId: sim.nozzleId,
            valveOpen: 0,
            pigmentRgb: pigment.rgb,
            topHitImpulse: 0,
            bottomHitImpulse: 0,
            peelVelocity: 0,
            peelSnapImpulse: 0,
            rulerActive: false,
            isCalibrating: true,
            timeSec,
          })
        );
        return;
      }

      // --- Phase B: Finished Mural Gallery Showcase ---
      if (sim.reportOpen) {
        if (frame.confirm) {
          handleNextContract();
        }
        if (frame.toggleShowcaseUi) {
          setShowcaseUiHidden((prev) => !prev);
        }
        const pigment = getPigmentById(sim.pigmentId);
        const nozzle = getNozzleById(sim.nozzleId);
        painter.stepDrips(dt);
        scene3d.render({
          aimX: frame.aimX,
          aimY: frame.aimY,
          distance: frame.distance,
          valveOpen: 0,
          effectiveFlow: 0,
          nozzle,
          nozzleAngleRad: frame.nozzleAngleRad,
          pigment,
          surfaceId: sim.surfaceId,
          psi: sim.can.psi,
          topHitImpulse: 0,
          bottomHitImpulse: 0,
          manualShakeIntensity: 0,
          peelReady: false,
          peelProgress: 0,
          rulerActive: false,
          rulerAnchorX: 0.5,
          rulerAnchorY: 0.5,
          rulerAngleRad: 0,
          isCalibrating: false,
          showcaseMode: true,
          timeSec,
          dt,
        });
        input.sendHaptics(
          computeChromaHaptics({
            psi: sim.can.psi,
            nozzleId: sim.nozzleId,
            valveOpen: 0,
            pigmentRgb: pigment.rgb,
            topHitImpulse: 0,
            bottomHitImpulse: 0,
            peelVelocity: 0,
            peelSnapImpulse: sim.peelSnapImpulse,
            rulerActive: false,
            isCalibrating: true,
            timeSec,
          })
        );
        sim.peelSnapImpulse = Math.max(0, sim.peelSnapImpulse - dt * 10);
        return;
      }

      // --- Phase C: Active Painting & Tactile Can Physics ---
      if (frame.valveOpen > 0.06 || frame.manualShakeIntensity > 0.1 || frame.peelActive) {
        audio.init();
      }

      if (frame.toggleGrip) {
        sim.gripMode = sim.gripMode === 'CAN' ? 'STANDARD' : 'CAN';
        input.recenter();
        audio.triggerCapClick();
      }

      if (frame.toggleMode) {
        handleSelectMode(sim.mode === 'contracts' ? 'freewall' : 'contracts');
      }

      if (frame.cycleSurfaceOrContract) {
        if (sim.mode === 'contracts') {
          loadContractLayer(sim.contractIndex + 1, 0, true);
        } else {
          const idx = SURFACES.findIndex((s) => s.id === sim.surfaceId);
          const next = SURFACES[(idx + 1) % SURFACES.length];
          sim.surfaceId = next.id;
          painter.setSurface(next);
        }
        audio.triggerCapClick();
      }

      if (frame.directNozzle) {
        sim.nozzleId = frame.directNozzle;
        audio.triggerCapClick();
      } else if (frame.nozzleDelta !== 0) {
        const idx = NOZZLES.findIndex((n) => n.id === sim.nozzleId);
        const next = NOZZLES[(idx + frame.nozzleDelta + NOZZLES.length) % NOZZLES.length];
        sim.nozzleId = next.id;
        audio.triggerCapClick();
      }

      if (frame.pigmentDelta !== 0) {
        const idx = PIGMENTS.findIndex((p) => p.id === sim.pigmentId);
        const next = PIGMENTS[(idx + frame.pigmentDelta + PIGMENTS.length) % PIGMENTS.length];
        sim.pigmentId = next.id;
        audio.triggerCapClick();
      }

      if (frame.undo && sim.mode === 'freewall') {
        if (painter.undo()) audio.triggerCapClick();
      }

      // Project mouse screen coords cleanly onto the 3D perspective wall UV (gyro/stick aim directly in wall UV)
      const wallAim =
        frame.source === 'kbm'
          ? scene3d.projectPointerToWallUv(frame.aimX, frame.aimY)
          : { normX: frame.aimX, normY: frame.aimY };

      if (frame.toggleRuler && sim.mode === 'freewall') {
        sim.rulerActive = !sim.rulerActive;
        if (sim.rulerActive) {
          sim.rulerAnchorX = wallAim.normX;
          sim.rulerAnchorY = wallAim.normY;
          sim.rulerAngleRad = frame.nozzleAngleRad;
        }
        audio.triggerCapClick();
      }

      if (sim.rulerActive) {
        // Rotate masking straight-edge live with wrist roll
        sim.rulerAngleRad = frame.nozzleAngleRad;
      }

      const nozzle = getNozzleById(sim.nozzleId);
      const pigment = getPigmentById(sim.pigmentId);

      // Step 1D steel mixing ball & pressurized PSI simulation
      const { impact, effectiveFlow } = stepCanPhysics(sim.can, {
        dt,
        gripMode: sim.gripMode,
        accelX: frame.imu.accelX,
        accelY: frame.imu.accelY,
        accelZ: frame.imu.accelZ,
        manualShakeIntensity: frame.manualShakeIntensity,
        valveOpen: frame.peelActive ? 0 : frame.valveOpen,
        nozzle,
      });

      if (impact) {
        audio.triggerBallClink(impact.end, impact.intensity);
      }

      // Intentional Stencil Peel: either press [Enter / ✕] / click button for smooth 3D roll,
      // OR slide finger rightward on DualSense Touchpad. Never hijacks spraying!
      if (sim.mode === 'contracts' && sim.peelReady && frame.confirm && !sim.autoPeeling) {
        sim.autoPeeling = true;
      }

      const peelingNow =
        sim.mode === 'contracts' && sim.peelReady && (sim.autoPeeling || frame.peelActive);

      // Push Undo snapshot at start of each new Freewall stroke
      const sprayingNow = effectiveFlow > 0.02 && !peelingNow;
      if (sprayingNow && !sim.wasSprayingStroke && sim.mode === 'freewall') {
        painter.pushUndoSnapshot();
      }
      sim.wasSprayingStroke = sprayingNow;

      // Apply pressurized velvety aerosol paint stroke onto live PBR maps
      if (sprayingNow) {
        const cov = painter.applySpray({
          normX: wallAim.normX,
          normY: wallAim.normY,
          flow: effectiveFlow,
          distance: frame.distance,
          nozzle,
          nozzleAngleRad: frame.nozzleAngleRad,
          pigment,
          lowPressure: sim.can.psi < 22,
          rulerActive: sim.mode === 'freewall' && sim.rulerActive,
          rulerAnchorX: sim.rulerAnchorX,
          rulerAnchorY: sim.rulerAnchorY,
          rulerAngleRad: sim.rulerAngleRad,
          dt,
        });
        if (sim.mode === 'contracts') {
          sim.coveragePct = cov;
          if (!sim.peelReady && cov >= STENCIL_PEEL_COVERAGE_THRESHOLD) {
            sim.peelReady = true;
            painter.refreshAcetateOverlay(true);
          }
        }
      } else {
        painter.endStroke();
        if (sim.mode === 'contracts') {
          sim.coveragePct = evaluateStencilCoverage(painter.coverageGrid);
        }
      }

      // Handle Intentional 3D Stencil Peel Ritual (Smooth Auto-Peel OR DualSense Touchpad Swipe)
      sim.peelSnapImpulse = Math.max(0, sim.peelSnapImpulse - dt * 11);
      if (sim.mode === 'contracts' && sim.peelReady && sim.autoPeeling) {
        sim.peelProgress = Math.min(1, sim.peelProgress + dt * 1.65);
        sim.peelVelocity = 0.72;
        if (sim.peelProgress >= 0.96) {
          sim.autoPeeling = false;
          completeLayerPeel();
        }
      } else if (sim.mode === 'contracts' && sim.peelReady && frame.peelActive) {
        const nextPeel = Math.max(sim.peelProgress, frame.peelX);
        const delta = Math.max(0, nextPeel - sim.peelProgress, Math.abs(frame.peelDeltaX));
        sim.peelProgress = nextPeel;
        sim.peelVelocity = clamp(delta * 18, 0, 1);

        if (sim.peelProgress >= 0.9) {
          completeLayerPeel();
        }
      } else {
        // If user released touchpad past halfway, finish rolling smoothly; otherwise settle cleanly
        if (sim.peelProgress >= 0.58 && sim.peelReady) {
          sim.autoPeeling = true;
        } else if (sim.peelProgress > 0) {
          sim.peelProgress = Math.max(0, sim.peelProgress - dt * 2.8);
        }
        sim.peelVelocity = Math.max(0, sim.peelVelocity - dt * 8);
      }

      // Step glossy gravity drips & render 3D PBR architectural scene
      painter.stepDrips(dt);
      scene3d.render({
        aimX: wallAim.normX,
        aimY: wallAim.normY,
        distance: frame.distance,
        valveOpen: frame.peelActive ? 0 : frame.valveOpen,
        effectiveFlow: sprayingNow ? effectiveFlow : 0,
        nozzle,
        nozzleAngleRad: frame.nozzleAngleRad,
        pigment,
        surfaceId: sim.surfaceId,
        psi: sim.can.psi,
        topHitImpulse: sim.can.topHitImpulse,
        bottomHitImpulse: sim.can.bottomHitImpulse,
        manualShakeIntensity: frame.manualShakeIntensity,
        peelReady: sim.mode === 'contracts' && sim.peelReady,
        peelProgress: sim.peelProgress,
        rulerActive: sim.mode === 'freewall' && sim.rulerActive,
        rulerAnchorX: sim.rulerAnchorX,
        rulerAnchorY: sim.rulerAnchorY,
        rulerAngleRad: sim.rulerAngleRad,
        isCalibrating: false,
        timeSec,
        dt,
      });

      // Update Web Audio & DualSense 30Hz Haptics
      audio.update({
        effectiveFlow: sprayingNow ? effectiveFlow : 0,
        valveOpen: frame.valveOpen,
        distance: frame.distance,
        psi: sim.can.psi,
        nozzle,
        peelVelocity: sim.peelVelocity,
      });

      input.sendHaptics(
        computeChromaHaptics({
          psi: sim.can.psi,
          nozzleId: sim.nozzleId,
          valveOpen: sprayingNow ? frame.valveOpen : 0,
          pigmentRgb: pigment.rgb,
          topHitImpulse: sim.can.topHitImpulse,
          bottomHitImpulse: sim.can.bottomHitImpulse,
          peelVelocity: sim.peelVelocity,
          peelSnapImpulse: sim.peelSnapImpulse,
          rulerActive: sim.mode === 'freewall' && sim.rulerActive,
          isCalibrating: false,
          timeSec,
        })
      );

      // Throttled HUD React sync (~12Hz)
      hudTimer += dt;
      if (hudTimer >= 0.08) {
        hudTimer = 0;
        const contract = getContractByIndex(sim.contractIndex);
        const layer = contract.layers[sim.layerIndex] ?? contract.layers[0];
        setHud({
          mode: sim.mode,
          gripMode: sim.gripMode,
          gripReady: sim.gripReady,
          inputSource: frame.source,
          psi: sim.can.psi,
          lowPressure: sim.can.psi < 22,
          nozzleId: sim.nozzleId,
          pigmentId: sim.pigmentId,
          surfaceId: sim.surfaceId,
          contractIndex: sim.contractIndex,
          layerIndex: sim.layerIndex,
          layerTotal: contract.layers.length,
          layerLabel: layer.label,
          coveragePct: sim.coveragePct,
          peelReady: sim.peelReady,
          peelProgress: sim.peelProgress,
          rulerActive: sim.rulerActive,
          undoCount: painter.getUndoCount(),
          activeDrips: painter.getActiveDripCount(),
          muted: sim.muted,
        });
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncResize);
      window.removeEventListener('pointerdown', onFirstPointer);
      input.detach();
      audio.dispose();
      scene3d.dispose();
      dualsenseService.resetToIdle();
    };
  }, [handleConfirmGrip, handleNextContract, handleSelectMode, loadContractLayer]);

  return (
    <main className="exp-chroma relative w-screen h-[100dvh] overflow-hidden bg-[#0b0c0e]">
      <canvas
        ref={canvasRef}
        data-testid="chroma-canvas"
        aria-label="CHROMA 94 Aerosol Mural Canvas"
        className={`block w-full h-full touch-none ${
          !gripReady || completedReport ? 'cursor-default' : 'cursor-none'
        }`}
      />

      {!gripReady && (
        <GripCalibrationOverlay
          hidConnected={hidConnected}
          verticalProgress={verticalProgress}
          onConfirmGrip={handleConfirmGrip}
          onConnectHid={() => void handleConnectHid()}
        />
      )}

      {gripReady && !completedReport && (
        <ChromaHud
          hud={hud}
          onSelectMode={handleSelectMode}
          onSelectNozzle={handleSelectNozzle}
          onSelectPigment={handleSelectPigment}
          onSelectSurface={handleSelectSurface}
          onNextContract={handleNextContract}
          onPeelStencil={handlePeelStencil}
          onToggleGrip={handleToggleGrip}
          onRecenter={handleRecenter}
          onUndo={handleUndo}
          onClear={handleClear}
          onExportPng={handleExportPng}
          onToggleMute={handleToggleMute}
        />
      )}

      {completedReport && (
        <ContractCompleteCard
          report={completedReport}
          hidden={showcaseUiHidden}
          onToggleHidden={() => setShowcaseUiHidden((prev) => !prev)}
          onSavePng={handleExportPng}
          onNextContract={handleNextContract}
          onTouchUpFreewall={handleTouchUpFreewall}
        />
      )}
    </main>
  );
}
