import { useCallback, useEffect, useRef, useState } from 'react';
import { dualsenseService, useDualSenseStatus } from '@shared/dualsense';
import type { ExperienceProps } from '@shared/experiences';
import { OpeningCurtain } from './components/OpeningCurtain';
import { SensorActivityStrip, type SensorDomRefs } from './components/SensorActivityStrip';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import { LimenAudioEngine } from './engine/audioEngine';
import {
  clamp,
  createInitialSingularityState,
  getWorldConfig,
  quantizeTouchpadNote,
  resolveModulation,
  selectChordFromStick,
  updateSingularityState,
} from './engine/harmonicEngine';
import { LimenInputAdapter } from './engine/input';
import { computeTactileOutput } from './engine/tactile';
import type {
  ActiveHarmony,
  InputSource,
  ModulationType,
  RGB,
  SensorActivityFlags,
  SingularityState,
  WorldId,
} from './engine/types';
import { LimenVisualEngine, renderLissajousScope } from './engine/visualEngine';

interface HudSnapshot {
  worldId: WorldId;
  harmony: ActiveHarmony;
  source: InputSource;
  sustainFreeze: boolean;
  droneActive: boolean;
  octaveOffset: number;
  singularity: SingularityState;
}

const MODULATION_COLORS: Record<Exclude<ModulationType, 'none'>, RGB> = {
  tonic: { r: 245, g: 245, b: 250 },
  mediant: { r: 155, g: 225, b: 255 },
  dominant: { r: 255, g: 168, b: 112 },
  parallel: { r: 214, g: 174, b: 255 },
};

let cachedGrainUrl: string | null = null;
function getGrainDataUrl(): string {
  if (cachedGrainUrl) return cachedGrainUrl;
  if (typeof document === 'undefined') return '';
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(size, size);
  let seed = 0x1337beef;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 24;
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainUrl = `url("${c.toDataURL('image/png')}")`;
  return cachedGrainUrl;
}

export default function LimenExperience({ autoStart = false }: ExperienceProps) {
  const [entered, setEntered] = useState<boolean>(autoStart);
  const {
    hidConnected,
    connecting: connectingUsb,
    statusMessage,
    webHidSupported,
    connect: connectDualSense,
  } = useDualSenseStatus();
  const curtainStatus = statusMessage || null;

  const [hudVisible, setHudVisible] = useState(true);
  const [audioReactiveHaptics, setAudioReactiveHaptics] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.78);

  const initialWorld = getWorldConfig(0);
  const initialHarmony = selectChordFromStick(initialWorld, 0, 0, 'none', null, 0);

  const [hud, setHud] = useState<HudSnapshot>({
    worldId: 0,
    harmony: initialHarmony,
    source: 'hybrid',
    sustainFreeze: false,
    droneActive: false,
    octaveOffset: 0,
    singularity: createInitialSingularityState(),
  });

  const audioRef = useRef<LimenAudioEngine | null>(null);
  const controllerRef = useRef<LimenInputAdapter | null>(null);
  const visualRef = useRef<LimenVisualEngine | null>(null);

  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const sensorRefs: SensorDomRefs = {
    l2Fill: useRef<HTMLDivElement | null>(null),
    r2Fill: useRef<HTMLDivElement | null>(null),
    l2Val: useRef<HTMLSpanElement | null>(null),
    r2Val: useRef<HTMLSpanElement | null>(null),
    gyroDot: useRef<HTMLDivElement | null>(null),
    touchDot: useRef<HTMLDivElement | null>(null),
    hintHarmony: useRef<HTMLSpanElement | null>(null),
    hintSpace: useRef<HTMLSpanElement | null>(null),
    hintTension: useRef<HTMLSpanElement | null>(null),
    hintGravity: useRef<HTMLSpanElement | null>(null),
    hintRibbon: useRef<HTMLSpanElement | null>(null),
    hintDrone: useRef<HTMLSpanElement | null>(null),
    hintBloom: useRef<HTMLSpanElement | null>(null),
    hintOctave: useRef<HTMLSpanElement | null>(null),
  };

  const simRef = useRef({
    worldId: 0 as WorldId,
    octaveOffset: 0,
    sustainFreeze: false,
    droneActive: false,
    harmony: initialHarmony,
    singularity: createInitialSingularityState(),
    prevModulation: 'none' as ModulationType,
    prevChordKey: initialHarmony.chordName,
    bloomPulse: 0,
    clickPulse: 0,
    flashColor: null as RGB | null,
    flashColorDecay: 0,
    audioReactiveHaptics: true,
    isMuted: false,
    hudVisible: true,
    lastHudSyncMs: 0,
    lastSingularityPct: 0,
    activity: {
      harmony: 0,
      space: 0,
      tension: 0,
      gravity: 0,
      ribbon: 0,
      drone: 0,
      bloom: 0,
      octave: 0,
    } as SensorActivityFlags,
  });

  if (!audioRef.current) audioRef.current = new LimenAudioEngine();
  if (!controllerRef.current) controllerRef.current = new LimenInputAdapter();
  if (!visualRef.current) visualRef.current = new LimenVisualEngine();

  useEffect(() => {
    simRef.current.audioReactiveHaptics = audioReactiveHaptics;
  }, [audioReactiveHaptics]);

  useEffect(() => {
    simRef.current.isMuted = isMuted;
    audioRef.current?.setMuted(isMuted);
  }, [isMuted]);

  useEffect(() => {
    audioRef.current?.setMasterVolume(volume);
  }, [volume]);

  useEffect(() => {
    simRef.current.hudVisible = hudVisible;
  }, [hudVisible]);

  useEffect(() => {
    document.body.dataset.state = entered ? 'playing' : 'title';
  }, [entered]);

  useEffect(() => {
    const controller = controllerRef.current;
    controller?.attachListeners();
    return () => {
      controller?.detachListeners();
      audioRef.current?.dispose();
      dualsenseService.resetToIdle();
    };
  }, []);

  const handleConnectUsb = useCallback(async () => {
    const audio = audioRef.current;
    if (audio) {
      await audio.init().catch(() => {});
    }

    const res = await connectDualSense();
    if (res.ok) {
      setEntered(true);
      return;
    }
    if (!webHidSupported) {
      setTimeout(() => setEntered(true), 450);
    }
  }, [connectDualSense, webHidSupported]);

  const handleEnterWithoutUsb = useCallback(async () => {
    if (audioRef.current) {
      await audioRef.current.init().catch(() => {});
    }
    setEntered(true);
  }, []);

  // Allow DualSense Cross or Keyboard Enter/Space on the opening curtain to launch directly
  useEffect(() => {
    if (entered) return;
    let rafId = 0;
    const initHid = dualsenseService.getHidInput();
    const initGp = !initHid ? dualsenseService.getGamepadInput() : null;
    let prevCross = Boolean(initHid?.cross || initGp?.cross);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        void handleEnterWithoutUsb();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const watchCross = () => {
      rafId = requestAnimationFrame(watchCross);
      const hid = dualsenseService.getHidInput();
      const gp = !hid ? dualsenseService.getGamepadInput() : null;
      const curCross = Boolean(hid?.cross || gp?.cross);
      if (curCross && !prevCross) {
        prevCross = curCross;
        void handleEnterWithoutUsb();
        return;
      }
      prevCross = curCross;
    };
    rafId = requestAnimationFrame(watchCross);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [entered, handleEnterWithoutUsb]);

  const handleSelectWorld = useCallback((id: WorldId) => {
    controllerRef.current?.triggerWorldSwitch(id);
  }, []);

  const handleToggleHaptics = useCallback(() => {
    setAudioReactiveHaptics((prev) => !prev);
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const handleVolumeChange = useCallback((vol: number) => {
    const safeVol = clamp(vol, 0, 1);
    setVolume(safeVol);
    if (safeVol > 0.01 && simRef.current.isMuted) {
      setIsMuted(false);
    }
  }, []);

  const handleToggleHud = useCallback(() => {
    setHudVisible((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!entered) return;

    const canvas = mainCanvasRef.current;
    const visual = visualRef.current;
    const controller = controllerRef.current;
    const audio = audioRef.current;
    if (!canvas || !visual || !controller || !audio) return;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const handleResize = () => {
      visual.resize(canvas, window.innerWidth, window.innerHeight);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let lastMs = performance.now();
    const startMs = lastMs;

    const updateHintColor = (el: HTMLSpanElement | null, energy: number, accentHex: string) => {
      if (!el) return;
      if (energy > 0.08) {
        el.style.color = accentHex;
        el.style.opacity = (0.55 + energy * 0.45).toFixed(2);
      } else {
        el.style.color = 'rgba(255, 255, 255, 0.46)';
        el.style.opacity = '1';
      }
    };

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const timeSec = (nowMs - startMs) / 1000;

      const sim = simRef.current;
      const ctrl = controller.poll(dt);

      let hudDirty = false;

      if (ctrl.worldSwitchTarget !== null && ctrl.worldSwitchTarget !== sim.worldId) {
        sim.worldId = ctrl.worldSwitchTarget;
        sim.clickPulse = 0.85;
        const newW = getWorldConfig(sim.worldId);
        visual.triggerShockwave(0.5, 0.5, false);
        visual.triggerModulationFlash(
          newW.lightbarRgb.r,
          newW.lightbarRgb.g,
          newW.lightbarRgb.b,
          0.42
        );
        hudDirty = true;
      }

      if (ctrl.l1Pressed) {
        sim.octaveOffset = clamp(sim.octaveOffset - 1, -2, 2);
        sim.clickPulse = 0.72;
        sim.activity.octave = 1.0;
        hudDirty = true;
      }
      if (ctrl.r1Pressed) {
        sim.octaveOffset = clamp(sim.octaveOffset + 1, -2, 2);
        sim.clickPulse = 0.72;
        sim.activity.octave = 1.0;
        hudDirty = true;
      }
      if (ctrl.l3Pressed) {
        sim.sustainFreeze = !sim.sustainFreeze;
        sim.clickPulse = 0.8;
        sim.activity.harmony = 1.0;
        hudDirty = true;
      }
      if (ctrl.optionsPressed) {
        setHudVisible((prev) => !prev);
      }
      if (ctrl.mutePressed) {
        setIsMuted((prev) => !prev);
      }

      const world = getWorldConfig(sim.worldId);

      const modulation = resolveModulation({
        cross: ctrl.cross,
        circle: ctrl.circle,
        square: ctrl.square,
        triangle: ctrl.triangle,
      });

      if (modulation !== sim.prevModulation && modulation !== 'none') {
        const flashRgb = MODULATION_COLORS[modulation];
        sim.flashColor = flashRgb;
        sim.flashColorDecay = 1.0;
        sim.clickPulse = 0.65;
        visual.triggerModulationFlash(flashRgb.r, flashRgb.g, flashRgb.b, 0.45);
        visual.triggerShockwave(0.5 + ctrl.lx * 0.15, 0.5 - ctrl.ly * 0.15, false);
      }
      sim.prevModulation = modulation;

      const singStep = updateSingularityState(sim.singularity, dt, ctrl.r2, modulation);
      sim.singularity = singStep.next;

      const resolvingTonic = singStep.justResolved || sim.singularity.resolutionDecay > 0.65;
      if (!sim.sustainFreeze || singStep.justResolved || modulation !== 'none' || hudDirty) {
        const nextHarmony = selectChordFromStick(
          world,
          ctrl.lx,
          ctrl.ly,
          modulation,
          sim.harmony.midiNotes,
          sim.octaveOffset,
          resolvingTonic
        );
        const chordKey = `${nextHarmony.chordName}|${nextHarmony.noteNames.join(',')}|${nextHarmony.modulation}`;
        if (chordKey !== sim.prevChordKey) {
          sim.prevChordKey = chordKey;
          hudDirty = true;
        }
        sim.harmony = nextHarmony;
      }

      if (ctrl.touchpadClicked) {
        sim.droneActive = audio.toggleDrone(sim.harmony);
        sim.clickPulse = 0.9;
        sim.activity.drone = 1.0;
        visual.triggerShockwave(
          ctrl.touchActive ? ctrl.touchX : 0.5,
          ctrl.touchActive ? ctrl.touchY : 0.5,
          false
        );
        hudDirty = true;
      }

      if (ctrl.bloomTriggered) {
        audio.triggerHarmonicBloom(sim.harmony, world);
        visual.triggerShockwave(0.5 + ctrl.tiltX * 0.2, 0.5 + ctrl.tiltY * 0.2, false);
        sim.bloomPulse = 1.0;
        sim.activity.bloom = 1.0;
      }

      if (singStep.justResolved) {
        audio.triggerSingularityResolution(sim.harmony, world);
        visual.triggerShockwave(0.5, 0.5, true);
        sim.bloomPulse = 1.0;
        hudDirty = true;
      }

      const touchNoteMidi = quantizeTouchpadNote(
        sim.harmony,
        ctrl.touchX,
        ctrl.touchY,
        sim.octaveOffset
      );
      const audioMetrics = audio.update({
        dt,
        world,
        harmony: sim.harmony,
        rx: ctrl.rx,
        ry: ctrl.ry,
        l2: ctrl.l2,
        r2: ctrl.r2,
        tiltX: ctrl.tiltX,
        tiltY: ctrl.tiltY,
        gyroZ: ctrl.gyroZ,
        touchActive: ctrl.touchActive,
        touchX: ctrl.touchX,
        touchY: ctrl.touchY,
        touchNoteMidi,
        sustainFreeze: sim.sustainFreeze,
        singularity: sim.singularity,
      });

      sim.bloomPulse = Math.max(0, sim.bloomPulse - dt * 2.8);
      sim.clickPulse = Math.max(0, sim.clickPulse - dt * 9.0);
      sim.flashColorDecay = Math.max(0, sim.flashColorDecay - dt * 2.4);

      const tactile = computeTactileOutput({
        world,
        r2: ctrl.r2,
        l2: ctrl.l2,
        audio: audioMetrics,
        audioReactiveHaptics: sim.audioReactiveHaptics,
        singularity: sim.singularity,
        bloomPulse: sim.bloomPulse,
        clickPulse: sim.clickPulse,
        flashColor: sim.flashColorDecay > 0.05 ? sim.flashColor : null,
        timeSec,
      });
      controller.sendTactileOutput(tactile);

      visual.render(ctx, {
        dt,
        timeSec,
        world,
        harmony: sim.harmony,
        controller: ctrl,
        fftData: audio.fftData,
        audio: audioMetrics,
        singularity: sim.singularity,
        sustainFreeze: sim.sustainFreeze,
        droneActive: sim.droneActive,
      });

      const scopeCanvas = scopeCanvasRef.current;
      if (scopeCanvas && sim.hudVisible) {
        const sctx = scopeCanvas.getContext('2d');
        if (sctx) {
          renderLissajousScope(
            sctx,
            scopeCanvas.width,
            scopeCanvas.height,
            audio.scopeLeft,
            audio.scopeRight,
            world.primaryHex,
            timeSec,
            audioMetrics.rms
          );
        }
      }

      const act = sim.activity;
      const decay = dt * 1.9;
      act.harmony = Math.max(
        Math.hypot(ctrl.lx, ctrl.ly) > 0.08 || sim.sustainFreeze ? 1 : 0,
        act.harmony - decay
      );
      act.space = Math.max(Math.hypot(ctrl.rx, ctrl.ry) > 0.08 ? 1 : 0, act.space - decay);
      act.tension = Math.max(ctrl.r2 > 0.06 ? ctrl.r2 : 0, act.tension - decay);
      act.gravity = Math.max(ctrl.l2 > 0.06 ? ctrl.l2 : 0, act.gravity - decay);
      act.ribbon = Math.max(ctrl.touchActive ? 1 : 0, act.ribbon - decay);
      act.drone = Math.max(sim.droneActive ? 0.9 : 0, act.drone - decay);
      act.bloom = Math.max(0, act.bloom - decay * 0.85);
      act.octave = Math.max(0, act.octave - decay);

      if (sim.hudVisible) {
        if (sensorRefs.l2Fill.current) {
          sensorRefs.l2Fill.current.style.transform = `scaleX(${ctrl.l2.toFixed(3)})`;
        }
        if (sensorRefs.r2Fill.current) {
          sensorRefs.r2Fill.current.style.transform = `scaleX(${ctrl.r2.toFixed(3)})`;
          sensorRefs.r2Fill.current.style.backgroundColor =
            ctrl.r2 >= 0.72 ? '#FFF0C4' : world.primaryHex;
        }
        if (sensorRefs.l2Val.current) {
          sensorRefs.l2Val.current.textContent = String(Math.round(ctrl.l2 * 100)).padStart(2, '0');
        }
        if (sensorRefs.r2Val.current) {
          sensorRefs.r2Val.current.textContent = String(Math.round(ctrl.r2 * 100)).padStart(2, '0');
        }
        if (sensorRefs.gyroDot.current) {
          const gx = clamp(ctrl.tiltX, -1, 1) * 8;
          const gy = clamp(ctrl.tiltY, -1, 1) * 8;
          sensorRefs.gyroDot.current.style.transform = `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`;
        }
        if (sensorRefs.touchDot.current) {
          const tx = ctrl.touchX * 42;
          const ty = ctrl.touchY * 22;
          sensorRefs.touchDot.current.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
          sensorRefs.touchDot.current.style.opacity = ctrl.touchActive ? '1' : '0.25';
        }

        updateHintColor(sensorRefs.hintHarmony.current, act.harmony, world.accentHex);
        updateHintColor(sensorRefs.hintSpace.current, act.space, world.accentHex);
        updateHintColor(
          sensorRefs.hintTension.current,
          act.tension,
          ctrl.r2 >= 0.72 ? '#FFF0C4' : world.primaryHex
        );
        updateHintColor(sensorRefs.hintGravity.current, act.gravity, world.secondaryHex);
        updateHintColor(sensorRefs.hintRibbon.current, act.ribbon, '#FFFFFF');
        updateHintColor(sensorRefs.hintDrone.current, act.drone, world.primaryHex);
        updateHintColor(sensorRefs.hintBloom.current, act.bloom, world.accentHex);
        updateHintColor(sensorRefs.hintOctave.current, act.octave, world.accentHex);
      }

      const singPct = Math.round(sim.singularity.charge * 20);
      if (singPct !== sim.lastSingularityPct) {
        sim.lastSingularityPct = singPct;
        hudDirty = true;
      }

      if (hudDirty || nowMs - sim.lastHudSyncMs > 450) {
        sim.lastHudSyncMs = nowMs;
        setHud((prev) => {
          if (
            prev.worldId === sim.worldId &&
            prev.harmony.chordName === sim.harmony.chordName &&
            prev.harmony.modulation === sim.harmony.modulation &&
            prev.harmony.noteNames.join(' ') === sim.harmony.noteNames.join(' ') &&
            prev.source === ctrl.source &&
            prev.sustainFreeze === sim.sustainFreeze &&
            prev.droneActive === sim.droneActive &&
            prev.octaveOffset === sim.octaveOffset &&
            prev.singularity.phase === sim.singularity.phase &&
            Math.round(prev.singularity.charge * 20) === singPct
          ) {
            return prev;
          }
          return {
            worldId: sim.worldId,
            harmony: sim.harmony,
            source: ctrl.source,
            sustainFreeze: sim.sustainFreeze,
            droneActive: sim.droneActive,
            octaveOffset: sim.octaveOffset,
            singularity: { ...sim.singularity },
          };
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [entered]);

  const handleCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (audioRef.current && !audioRef.current.isReady()) {
      void audioRef.current.init().catch(() => {});
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    e.currentTarget.setPointerCapture(e.pointerId);
    controllerRef.current?.handlePointerDown(nx, ny);
  }, []);

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    controllerRef.current?.handlePointerMove(nx, ny);
  }, []);

  const handleCanvasPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    controllerRef.current?.handlePointerUp();
  }, []);

  const activeWorld = getWorldConfig(hud.worldId);

  return (
    <div
      className="exp-limen relative w-screen h-screen bg-[#050507] overflow-hidden"
      data-state={entered ? 'active' : 'curtain'}
      data-world={activeWorld.code}
      data-chord={hud.harmony.chordName}
    >
      {!entered && (
        <OpeningCurtain
          hidConnected={hidConnected}
          onConnectUsb={handleConnectUsb}
          onEnterWithoutUsb={handleEnterWithoutUsb}
          connecting={connectingUsb}
          statusNote={curtainStatus}
        />
      )}

      {entered && (
        <>
          <canvas
            ref={mainCanvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className="fixed inset-0 w-full h-full block cursor-crosshair touch-none"
            data-testid="limen-canvas"
            aria-label="LIMEN interactive harmonic physics field"
          />

          <div
            aria-hidden="true"
            className="fixed inset-0 pointer-events-none z-10 opacity-40"
            style={{
              backgroundImage: getGrainDataUrl(),
              backgroundRepeat: 'repeat',
            }}
          />

          <TopTelemetryBar
            visible={hudVisible}
            world={activeWorld}
            harmony={hud.harmony}
            source={hud.source}
            sustainFreeze={hud.sustainFreeze}
            droneActive={hud.droneActive}
            octaveOffset={hud.octaveOffset}
            singularity={hud.singularity}
            audioReactiveHaptics={audioReactiveHaptics}
            isMuted={isMuted}
            volume={volume}
            scopeCanvasRef={scopeCanvasRef}
            onSelectWorld={handleSelectWorld}
            onToggleHaptics={handleToggleHaptics}
            onToggleMute={handleToggleMute}
            onVolumeChange={handleVolumeChange}
            onConnectUsb={handleConnectUsb}
            onToggleHud={handleToggleHud}
            hidNotice={curtainStatus}
          />

          {!hudVisible && (
            <button
              type="button"
              onClick={handleToggleHud}
              aria-label="Show HUD overlay"
              className="fixed top-5 right-6 z-20 font-mono text-[10px] tracking-[0.16em] text-white/25 hover:text-white/75 transition-colors cursor-pointer"
            >
              SHOW HUD [H]
            </button>
          )}

          <SensorActivityStrip visible={hudVisible} world={activeWorld} refs={sensorRefs} />
        </>
      )}
    </div>
  );
}
