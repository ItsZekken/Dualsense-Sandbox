import { useCallback, useEffect, useRef, useState } from 'react';
import { dualsenseService, useDualSenseStatus } from '@shared/dualsense';
import type { ExperienceProps } from '@shared/experiences';
import { ArchiveModal } from './components/ArchiveModal';
import { HudOverlay } from './components/HudOverlay';
import { OutcomeModal, PauseModal } from './components/StatusModals';
import { TitleScreen } from './components/TitleScreen';
import { HadalAudioEngine } from './game/audio';
import {
  HadalInputAdapter,
  createDefaultOutputState,
  createInitialControllerState,
} from './game/input';
import { CrtSonarRenderer } from './game/renderer';
import {
  buildHudSnapshot,
  createSimulation,
  emitSonarWave,
  respawnAtCheckpoint,
  stepSimulation,
  type GameSimulation,
} from './game/simulation';
import type { HudSnapshot } from './game/types';

export default function HadalExperience({ autoStart = false }: ExperienceProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<GameSimulation | null>(null);
  const driverRef = useRef<HadalInputAdapter | null>(null);
  const audioRef = useRef<HadalAudioEngine | null>(null);
  const rendererRef = useRef<CrtSonarRenderer | null>(null);
  const archiveOpenRef = useRef<boolean>(false);

  const {
    hidConnected: usbConnected,
    deviceName: usbDeviceName,
    statusMessage: usbMessage,
    connect: connectDualSense,
  } = useDualSenseStatus();

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [volume, setVolume] = useState(0.78);
  const [muted, setMuted] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const initialSim = createSimulation(autoStart);
    return buildHudSnapshot(initialSim, createInitialControllerState());
  });

  const syncBodyState = useCallback((state: HudSnapshot['appState']) => {
    document.body.dataset.state = state;
  }, []);

  const handleLaunch = useCallback(() => {
    const sim = simRef.current;
    const driver = driverRef.current;
    const audio = audioRef.current;
    if (!sim || !driver) return;

    audio?.init();
    audio?.setPaused(false);
    driver.clearHeldInputs();
    sim.appState = 'playing';
    syncBodyState('playing');
    emitSonarWave(sim, sim.playerX, sim.playerY, 0.85, 0, Math.PI, 'resonator', 'phosphor');

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    canvasRef.current?.focus();

    setHud(buildHudSnapshot(sim, driver.state));
  }, [syncBodyState]);

  const handleConnectUsb = useCallback(async () => {
    audioRef.current?.init();
    const res = await connectDualSense();
    if (res.ok) {
      driverRef.current?.sendOutput(createDefaultOutputState(), true);
    }
  }, [connectDualSense]);

  const handleTogglePause = useCallback(() => {
    const sim = simRef.current;
    const driver = driverRef.current;
    if (!sim || !driver) return;
    if (sim.appState === 'playing') {
      sim.appState = 'paused';
      archiveOpenRef.current = false;
      setArchiveOpen(false);
      driver.clearHeldInputs();
      audioRef.current?.setPaused(true);
      syncBodyState('paused');
      setHud(buildHudSnapshot(sim, driver.state));
    } else if (sim.appState === 'paused') {
      sim.appState = 'playing';
      driver.clearHeldInputs();
      audioRef.current?.setPaused(false);
      syncBodyState('playing');
      setHud(buildHudSnapshot(sim, driver.state));
    }
  }, [syncBodyState]);

  const handleRestartFull = useCallback(() => {
    const driver = driverRef.current;
    if (!driver) return;
    const fresh = createSimulation(true);
    simRef.current = fresh;
    rendererRef.current?.clearPersistence();
    driver.clearHeldInputs();
    archiveOpenRef.current = false;
    setArchiveOpen(false);
    audioRef.current?.init();
    audioRef.current?.setPaused(false);
    syncBodyState('playing');
    setHud(buildHudSnapshot(fresh, driver.state));
  }, [syncBodyState]);

  const handleRetryCheckpoint = useCallback(() => {
    const sim = simRef.current;
    const driver = driverRef.current;
    if (!sim || !driver) return;
    respawnAtCheckpoint(sim);
    rendererRef.current?.clearPersistence();
    driver.clearHeldInputs();
    audioRef.current?.setPaused(false);
    syncBodyState('playing');
    setHud(buildHudSnapshot(sim, driver.state));
  }, [syncBodyState]);

  const handleReturnTitle = useCallback(() => {
    const driver = driverRef.current;
    if (!driver) return;
    const fresh = createSimulation(false);
    simRef.current = fresh;
    rendererRef.current?.clearPersistence();
    driver.clearHeldInputs();
    archiveOpenRef.current = false;
    setArchiveOpen(false);
    audioRef.current?.setPaused(true);
    syncBodyState('title');
    setHud(buildHudSnapshot(fresh, driver.state));
  }, [syncBodyState]);

  const handleOpenArchive = useCallback(() => {
    const next = !archiveOpenRef.current;
    archiveOpenRef.current = next;
    setArchiveOpen(next);
  }, []);

  const handleVolumeChange = useCallback(
    (v: number) => {
      setVolume(v);
      if (v > 0 && muted) {
        setMuted(false);
        audioRef.current?.setMuted(false);
      }
      audioRef.current?.setVolume(v);
    },
    [muted]
  );

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const sim = createSimulation(autoStart);
    if (autoStart) {
      emitSonarWave(sim, sim.playerX, sim.playerY, 0.85, 0, Math.PI, 'resonator', 'phosphor');
    }
    simRef.current = sim;
    syncBodyState(sim.appState);

    const driver = new HadalInputAdapter();
    driver.attach(canvas);
    driverRef.current = driver;

    if (dualsenseService.isHidConnected()) {
      driver.sendOutput(createDefaultOutputState(), true);
    }

    const audio = new HadalAudioEngine();
    audioRef.current = audio;

    const renderer = new CrtSonarRenderer(canvas);
    rendererRef.current = renderer;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        renderer.resize(cr.width, cr.height);
      }
    });
    resizeObserver.observe(canvas);

    const onKeyDown = (e: KeyboardEvent) => {
      const curSim = simRef.current;
      if (!curSim) return;

      if (curSim.appState === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleLaunch();
        }
        return;
      }

      if (e.code === 'KeyM' && !e.repeat && curSim.appState === 'playing') {
        e.preventDefault();
        const next = !archiveOpenRef.current;
        archiveOpenRef.current = next;
        setArchiveOpen(next);
        return;
      }

      if (e.code === 'Escape') {
        if (archiveOpenRef.current) {
          archiveOpenRef.current = false;
          setArchiveOpen(false);
          return;
        }
        if (curSim.appState === 'paused') {
          handleTogglePause();
          return;
        }
        if (curSim.appState === 'playing' && curSim.playMode === 'NAVIGATION') {
          handleTogglePause();
          return;
        }
      }

      if (
        e.code === 'KeyP' &&
        !e.repeat &&
        (curSim.appState === 'playing' || curSim.appState === 'paused')
      ) {
        e.preventDefault();
        handleTogglePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onFirstGesture = () => {
      if (simRef.current?.appState === 'playing') {
        audio.init();
      }
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });

    let rafId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;
    let prevAppState = sim.appState;
    let prevPlayMode = sim.playMode;
    let prevBanner = sim.statusBanner;
    let prevCracked = 0;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const curSim = simRef.current;
      if (!curSim) return;

      const input = driver.poll(dt, curSim.playMode === 'EXTRACTION');

      // Allow DualSense Cross on title screen to launch smoothly
      if (curSim.appState === 'title' && input.justPressed.cross) {
        handleLaunch();
      }

      if (input.justPressed.options && curSim.appState === 'playing') {
        const next = !archiveOpenRef.current;
        archiveOpenRef.current = next;
        setArchiveOpen(next);
      }

      if (!archiveOpenRef.current) {
        stepSimulation(curSim, input, dt);
      }

      if (curSim.appState === 'playing' && !archiveOpenRef.current) {
        driver.sendOutput(curSim.dualsenseOut);
      }

      audio.update(curSim);
      renderer.render(curSim, input, dt);

      if (curSim.appState !== prevAppState) {
        syncBodyState(curSim.appState);
      }

      hudTimer += dt;
      const crackedNow = curSim.world.relics.filter((r) => r.cracked).length;
      const discreteChange =
        curSim.appState !== prevAppState ||
        curSim.playMode !== prevPlayMode ||
        curSim.statusBanner !== prevBanner ||
        crackedNow !== prevCracked;

      if (discreteChange || hudTimer >= 0.1) {
        hudTimer = 0;
        prevAppState = curSim.appState;
        prevPlayMode = curSim.playMode;
        prevBanner = curSim.statusBanner;
        prevCracked = crackedNow;
        if (curSim.appState !== 'title' || discreteChange) {
          setHud(buildHudSnapshot(curSim, input));
        }
      }
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onFirstGesture);
      driver.detach();
      audio.dispose();
      dualsenseService.resetToIdle();
    };
  }, [autoStart, handleLaunch, handleTogglePause, syncBodyState]);

  return (
    <main className="exp-hadal relative w-screen h-screen overflow-hidden bg-[#030605]">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        data-testid="crt-canvas"
        aria-label="HADAL 10920 P39 Phosphor Sonar Viewport"
        className="block w-full h-full cursor-crosshair outline-none"
      />

      {hud.appState === 'title' && (
        <TitleScreen
          usbConnected={usbConnected}
          usbMessage={usbMessage}
          onConnectUsb={handleConnectUsb}
          onLaunch={handleLaunch}
        />
      )}

      {hud.appState === 'playing' && (
        <HudOverlay
          hud={hud}
          usbConnected={usbConnected}
          muted={muted}
          onOpenArchive={handleOpenArchive}
          onToggleMute={handleToggleMute}
          onTogglePause={handleTogglePause}
          onConnectUsb={handleConnectUsb}
        />
      )}

      {archiveOpen && (
        <ArchiveModal
          unlockedLogIds={hud.unlockedLogIds}
          latestLogId={hud.latestLogId}
          volume={volume}
          muted={muted}
          usbConnected={usbConnected}
          usbDeviceName={usbDeviceName}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
          onConnectUsb={handleConnectUsb}
          onClose={() => {
            archiveOpenRef.current = false;
            setArchiveOpen(false);
          }}
        />
      )}

      {hud.appState === 'paused' && (
        <PauseModal
          hud={hud}
          onResume={handleTogglePause}
          onRestart={handleRestartFull}
          onReturnTitle={handleReturnTitle}
        />
      )}

      {hud.appState === 'gameover' && (
        <OutcomeModal
          hud={hud}
          onRetryCheckpoint={handleRetryCheckpoint}
          onRestartFull={handleRestartFull}
          onOpenArchive={() => {
            archiveOpenRef.current = true;
            setArchiveOpen(true);
          }}
        />
      )}
    </main>
  );
}
