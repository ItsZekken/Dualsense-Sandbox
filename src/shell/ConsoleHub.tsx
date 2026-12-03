import { useCallback, useEffect, useRef, useState } from 'react';
import { useDualSenseStatus } from '@shared/dualsense';
import { EXPERIENCES, type ExperienceMetadata } from '@shared/experiences';
import { ControlPromptsBar, type ControlPromptRefs } from './components/ControlPromptsBar';
import { HeroColumn } from './components/HeroColumn';
import { SensorLabModal, type SensorLabLiveRefs } from './components/SensorLabModal';
import { TopBar } from './components/TopBar';
import { HubAudioEngine } from './hubAudio';
import { HubInputController } from './hubInput';
import {
  SENSOR_LAB_PROFILES,
  wrapIndex,
  type InputModality,
} from './hubNavigation';

interface ConsoleHubProps {
  initialFocusedIndex: number;
  onFocusIndexChange: (index: number) => void;
  onLaunchExperience: (experience: ExperienceMetadata, index: number) => void;
}

export function ConsoleHub({
  initialFocusedIndex,
  onFocusIndexChange,
  onLaunchExperience,
}: ConsoleHubProps) {
  const [focusedIndex, setFocusedIndex] = useState<number>(initialFocusedIndex);
  const [launchingIndex, setLaunchingIndex] = useState<number | null>(null);
  const [labOpen, setLabOpen] = useState<boolean>(false);
  const [labProfileIndex, setLabProfileIndex] = useState<number>(2); // Default DETENT in Lab
  const [modality, setModality] = useState<InputModality>('kbm');
  const [muted, setMuted] = useState<boolean>(false);

  const { hidConnected, transport, gamepadConnected, connecting, connect } =
    useDualSenseStatus();

  const controllerRef = useRef<HubInputController | null>(null);
  const audioRef = useRef<HubAudioEngine | null>(null);
  if (!controllerRef.current) controllerRef.current = new HubInputController();
  if (!audioRef.current) audioRef.current = new HubAudioEngine();

  const telemetryRef = useRef(controllerRef.current.telemetry);

  // Refs synced for the 60fps loop (zero stale closures)
  const focusedIndexRef = useRef(focusedIndex);
  const launchingRef = useRef(false);
  const labOpenRef = useRef(labOpen);
  const labProfileRef = useRef(labProfileIndex);
  const modalityRef = useRef(modality);
  const launchTimeoutRef = useRef<number | null>(null);

  focusedIndexRef.current = focusedIndex;
  labOpenRef.current = labOpen;
  labProfileRef.current = labProfileIndex;
  modalityRef.current = modality;

  // Imperative 60fps DOM refs for active column R2 tension, bottom prompts, and Sensor Lab
  const tensionLayerRef = useRef<HTMLDivElement | null>(null);
  const r2BarRef = useRef<HTMLDivElement | null>(null);

  const promptRefs: ControlPromptRefs = {
    nav: useRef<HTMLDivElement | null>(null),
    launch: useRef<HTMLButtonElement | null>(null),
    lab: useRef<HTMLButtonElement | null>(null),
    connect: useRef<HTMLButtonElement | null>(null),
  };

  const labRefs: SensorLabLiveRefs = {
    leftStickDot: useRef<SVGCircleElement | null>(null),
    rightStickDot: useRef<SVGCircleElement | null>(null),
    l2Bar: useRef<HTMLDivElement | null>(null),
    r2Bar: useRef<HTMLDivElement | null>(null),
    l2Val: useRef<HTMLSpanElement | null>(null),
    r2Val: useRef<HTMLSpanElement | null>(null),
    gyroDot: useRef<SVGCircleElement | null>(null),
    gyroHorizon: useRef<SVGLineElement | null>(null),
    touchDot: useRef<HTMLDivElement | null>(null),
    touchCoords: useRef<HTMLSpanElement | null>(null),
  };

  const focusColumn = useCallback(
    (nextIndex: number, withFeedback = true) => {
      if (launchingRef.current) return;
      const clamped = wrapIndex(nextIndex, 0, EXPERIENCES.length);
      if (clamped === focusedIndexRef.current) return;
      focusedIndexRef.current = clamped;
      setFocusedIndex(clamped);
      onFocusIndexChange(clamped);
      if (withFeedback) {
        controllerRef.current?.triggerNavTick();
        audioRef.current?.playNavTick(EXPERIENCES[clamped].id);
      }
    },
    [onFocusIndexChange]
  );

  const triggerLaunch = useCallback(
    (index: number) => {
      if (launchingRef.current) return;
      launchingRef.current = true;
      const target = EXPERIENCES[index] ?? EXPERIENCES[0];
      focusedIndexRef.current = index;
      setFocusedIndex(index);
      onFocusIndexChange(index);
      setLaunchingIndex(index);
      controllerRef.current?.triggerLaunchPulse();
      controllerRef.current?.syncHardwareOutput(
        0.016,
        {
          focusedIndex: index,
          targetLightbar: target.lightbarRgb,
          labOpen: false,
          labProfileIndex: 0,
        },
        true
      );
      audioRef.current?.playLaunchConfirm();

      // ~280ms smooth column expansion + fade into experience
      launchTimeoutRef.current = window.setTimeout(() => {
        onLaunchExperience(target, index);
      }, 270);
    },
    [onFocusIndexChange, onLaunchExperience]
  );

  const handleToggleLab = useCallback(() => {
    if (launchingRef.current) return;
    setLabOpen((prev) => {
      const next = !prev;
      labOpenRef.current = next;
      controllerRef.current?.triggerNavTick();
      audioRef.current?.playLabTick(next);
      return next;
    });
  }, []);

  const handleCloseLab = useCallback(() => {
    if (!labOpenRef.current) return;
    labOpenRef.current = false;
    setLabOpen(false);
    controllerRef.current?.triggerNavTick();
    audioRef.current?.playLabTick(false);
  }, []);

  const handleSelectLabProfile = useCallback((idx: number) => {
    const next = wrapIndex(idx, 0, SENSOR_LAB_PROFILES.length);
    labProfileRef.current = next;
    setLabProfileIndex(next);
    controllerRef.current?.triggerNavTick();
    audioRef.current?.playLabTick(true);
  }, []);

  const handleTriggerLabBurst = useCallback(() => {
    controllerRef.current?.triggerLabBurst();
    audioRef.current?.playLaunchConfirm();
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleConnect = useCallback(() => {
    void connect();
  }, [connect]);

  // Main 60fps Hub loop: input polling, haptic/lightbar sync, and zero-re-render telemetry
  useEffect(() => {
    const controller = controllerRef.current;
    const audio = audioRef.current;
    if (!controller || !audio) return;

    controller.attach();
    document.body.dataset.state = 'hub';

    // Immediately sync initial lightbar + Player LED + R2 detent when entering Hub
    const initialExp = EXPERIENCES[focusedIndexRef.current] ?? EXPERIENCES[0];
    controller.syncHardwareOutput(
      0.016,
      {
        focusedIndex: focusedIndexRef.current,
        targetLightbar: initialExp.lightbarRgb,
        labOpen: labOpenRef.current,
        labProfileIndex: labProfileRef.current,
      },
      true
    );

    let rafId = 0;
    let lastMs = performance.now();

    const setPromptLit = (el: HTMLElement | null, active: boolean, accentHex: string) => {
      if (!el) return;
      el.style.color = active ? accentHex : '';
    };

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const actions = controller.poll(dt, labOpenRef.current);

      if (actions.modality !== modalityRef.current) {
        modalityRef.current = actions.modality;
        setModality(actions.modality);
      }

      if (actions.toggleMute) {
        setMuted((prev) => {
          const next = !prev;
          audio.setMuted(next);
          return next;
        });
      }

      if (actions.connectHid && !launchingRef.current) {
        void connect();
      }

      if (!launchingRef.current) {
        if (labOpenRef.current) {
          if (actions.back || actions.toggleLab) {
            handleCloseLab();
          } else if (actions.navDelta !== 0) {
            handleSelectLabProfile(labProfileRef.current + actions.navDelta);
          } else if (actions.confirm) {
            handleTriggerLabBurst();
          }
        } else {
          if (actions.toggleLab) {
            handleToggleLab();
          } else if (actions.navDelta !== 0) {
            focusColumn(focusedIndexRef.current + actions.navDelta, true);
          } else if (actions.confirm || actions.r2Launch) {
            triggerLaunch(focusedIndexRef.current);
          }
        }
      }

      const activeExp = EXPERIENCES[focusedIndexRef.current] ?? EXPERIENCES[0];
      controller.syncHardwareOutput(dt, {
        focusedIndex: focusedIndexRef.current,
        targetLightbar: activeExp.lightbarRgb,
        labOpen: labOpenRef.current,
        labProfileIndex: labProfileRef.current,
      });

      const tele = controller.telemetry;

      // 1. Subtle R2 physical pull tension zoom & hairline progress on active column
      if (tensionLayerRef.current) {
        const scale = 1 + tele.r2Tension * 0.032;
        tensionLayerRef.current.style.transform =
          tele.r2Tension > 0.005 ? `scale(${scale.toFixed(4)})` : '';
      }
      if (r2BarRef.current) {
        r2BarRef.current.style.transform = `scaleX(${tele.r2Tension.toFixed(3)})`;
      }

      // 2. Illuminate on-screen control prompts on live physical button presses
      setPromptLit(promptRefs.nav.current, tele.btnNav, activeExp.accentHex);
      setPromptLit(promptRefs.launch.current, tele.btnConfirm, activeExp.accentHex);
      setPromptLit(promptRefs.lab.current, tele.btnLab || tele.btnBack, '#9bd4ff');
      setPromptLit(promptRefs.connect.current, tele.btnConnect, '#38f2b8');

      // 3. Live 60fps Sensor Lab telemetry DOM updates
      if (labOpenRef.current) {
        if (labRefs.leftStickDot.current) {
          labRefs.leftStickDot.current.setAttribute('cx', (42 + tele.lx * 28).toFixed(1));
          labRefs.leftStickDot.current.setAttribute('cy', (42 + tele.ly * 28).toFixed(1));
        }
        if (labRefs.rightStickDot.current) {
          labRefs.rightStickDot.current.setAttribute('cx', (42 + tele.rx * 28).toFixed(1));
          labRefs.rightStickDot.current.setAttribute('cy', (42 + tele.ry * 28).toFixed(1));
        }
        if (labRefs.l2Bar.current) {
          labRefs.l2Bar.current.style.transform = `scaleX(${tele.l2.toFixed(3)})`;
        }
        if (labRefs.r2Bar.current) {
          labRefs.r2Bar.current.style.transform = `scaleX(${tele.r2.toFixed(3)})`;
        }
        if (labRefs.l2Val.current) {
          labRefs.l2Val.current.textContent = String(Math.round(tele.l2 * 100)).padStart(2, '0');
        }
        if (labRefs.r2Val.current) {
          labRefs.r2Val.current.textContent = String(Math.round(tele.r2 * 100)).padStart(2, '0');
        }
        if (labRefs.gyroDot.current) {
          labRefs.gyroDot.current.setAttribute('cx', (42 + tele.tiltX * 26).toFixed(1));
          labRefs.gyroDot.current.setAttribute('cy', (42 + tele.tiltY * 26).toFixed(1));
        }
        if (labRefs.gyroHorizon.current) {
          const tiltRad = tele.tiltX * 0.55;
          const dx = Math.cos(tiltRad) * 28;
          const dy = Math.sin(tiltRad) * 28;
          const cy = 42 + tele.tiltY * 14;
          labRefs.gyroHorizon.current.setAttribute('x1', (42 - dx).toFixed(1));
          labRefs.gyroHorizon.current.setAttribute('y1', (cy - dy).toFixed(1));
          labRefs.gyroHorizon.current.setAttribute('x2', (42 + dx).toFixed(1));
          labRefs.gyroHorizon.current.setAttribute('y2', (cy + dy).toFixed(1));
        }
        if (labRefs.touchDot.current) {
          const parent = labRefs.touchDot.current.parentElement;
          const pw = parent ? parent.clientWidth : 100;
          const ph = parent ? parent.clientHeight : 54;
          const tx = tele.touchX * pw;
          const ty = tele.touchY * ph;
          labRefs.touchDot.current.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
          labRefs.touchDot.current.style.opacity = tele.touchActive ? '1' : '0.2';
        }
        if (labRefs.touchCoords.current) {
          labRefs.touchCoords.current.textContent = tele.touchActive
            ? `${Math.round(tele.touchX * 100)}:${Math.round(tele.touchY * 100)}`
            : '—';
        }
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (launchTimeoutRef.current !== null) {
        window.clearTimeout(launchTimeoutRef.current);
      }
      controller.detach();
    };
  }, [
    connect,
    focusColumn,
    handleCloseLab,
    handleSelectLabProfile,
    handleToggleLab,
    handleTriggerLabBurst,
    triggerLaunch,
  ]);

  const activeExperience = EXPERIENCES[focusedIndex] ?? EXPERIENCES[0];

  return (
    <main className="relative w-screen h-[100dvh] overflow-hidden bg-[#06070a] text-[#e6e8ef]">
      {/* Floating Minimal Top Bar */}
      <TopBar
        hidConnected={hidConnected}
        transport={transport}
        gamepadConnected={gamepadConnected}
        connecting={connecting}
        muted={muted}
        accentHex={activeExperience.accentHex}
        onConnect={handleConnect}
        onToggleMute={handleToggleMute}
      />

      {/* Full-Viewport Scalable Multi-Column Hero Stage */}
      <section
        aria-label="DualSense Experiences"
        className="flex flex-row w-full h-full"
      >
        {EXPERIENCES.map((exp, idx) => {
          const isFocused = idx === focusedIndex;
          const isLaunchingThis = launchingIndex === idx;
          return (
            <HeroColumn
              key={exp.id}
              experience={exp}
              active={isFocused}
              launching={isLaunchingThis}
              isLast={idx === EXPERIENCES.length - 1}
              telemetryRef={telemetryRef}
              tensionLayerRef={isFocused ? tensionLayerRef : undefined}
              r2BarRef={isFocused ? r2BarRef : undefined}
              onHover={() => {
                if (!labOpenRef.current && !controllerRef.current?.isHoverSuppressed()) {
                  focusColumn(idx, true);
                }
              }}
              onSelect={() => {
                if (labOpenRef.current) return;
                if (idx !== focusedIndexRef.current) {
                  focusColumn(idx, true);
                } else {
                  triggerLaunch(idx);
                }
              }}
            />
          );
        })}
      </section>

      {/* Floating Bottom On-Screen Control Prompts */}
      <ControlPromptsBar
        modality={modality}
        hidConnected={hidConnected}
        labOpen={labOpen}
        refs={promptRefs}
        onLaunch={() => triggerLaunch(focusedIndexRef.current)}
        onToggleLab={handleToggleLab}
        onConnect={handleConnect}
      />

      {/* Translucent Controller-Ready Sensor Lab Overlay */}
      <SensorLabModal
        open={labOpen}
        hidConnected={hidConnected}
        profileIndex={labProfileIndex}
        refs={labRefs}
        onSelectProfile={handleSelectLabProfile}
        onTriggerBurst={handleTriggerLabBurst}
        onConnect={handleConnect}
        onClose={handleCloseLab}
      />

      {/* Smooth Launch Dissolve Veil (~270ms) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-50 bg-[#06070a] pointer-events-none transition-opacity duration-250"
        style={{ opacity: launchingIndex !== null ? 1 : 0 }}
      />
    </main>
  );
}
