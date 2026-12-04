<div align="center">

# `DUALSENSE // SANDBOX`

**Controller-ready WebHID playground engineered for the Sony PlayStation 5 DualSense & DualSense Edge.**  
*Adaptive Triggers · Dual-Actuator Haptics · 6-Axis IMU · Capacitive Touchpad · RGB Lightbar · Procedural Binaural Audio*

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-FF5A1F?style=flat-square&logo=github&logoColor=white)](https://itszekken.github.io/Dualsense-Sandbox/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![WebHID](https://img.shields.io/badge/WebHID-USB%20%2B%20Bluetooth-0070D1?style=flat-square&logo=playstation&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/API/WebHID_API)
[![Tests](https://img.shields.io/badge/Tests-32%20Passing-38F2B8?style=flat-square)](#development)

</div>

---

## Overview

**DualSense Sandbox** is a console-first web application built around a unified **WebHID** hardware core and four procedural experiences (Canvas 2D, Three.js PBR, and procedural Web Audio API). Pair your DualSense once from the Hub and move seamlessly between experiences with native adaptive trigger effects, live lightbar telemetry, player LED slot indicators, and a built-in **Sensor Lab**.

> **Live Demo (HTTPS / WebHID-ready):** [itszekken.github.io/Dualsense-Sandbox](https://itszekken.github.io/Dualsense-Sandbox/)

---

## Experiences

| Slot | Title | Focus | DualSense Capabilities |
| :--- | :--- | :--- | :--- |
| **`01`** | **LIMEN** | `BINAURAL SYNTH` | Harmonic physics field · `R2` tension wall & singularity coil · `L2` gravity pulse · 6-axis IMU tilt & shake harmonic bloom · Capacitive touchpad pitch ribbon · 3D HRTF binaural audio |
| **`02`** | **HADAL // 10920** | `SONAR SURVIVAL` | Blind P39 phosphor CRT sonar descent (`4,200m → 10,920m`) · `R2` sonar breakaway detent & tactile safe-cracking · `L2` silent running · Gyro hydrophone aiming · Touchpad carrier tuning |
| **`03`** | **SLIPANGLE // 01** | `TRACTION PHYSICS` | Architectural top-down drift & telemetry sandbox · `L2` progressive hydraulic brake slope + ABS shudder · `R2` throttle load + traction breakaway flutter · Asymmetric left/right curb rumble · Live 5-LED RPM tachometer · Touchpad brake bias |
| **`04`** | **CHROMA // 94** | `GYRO AEROSOL` | Vertical 90° **Can Grip** gyro spray painting · 1D steel mixing ball shake physics & PSI recharge · `R2` adaptive pneumatic valve & low-PSI sputter · Surface relief heightmaps & gravity drips · Multi-layer acetate stencils peeled via **Touchpad** |

---

## Hardware Architecture (`WebHID`)

The shared hardware layer (`src/shared/dualsense/`) follows Sony DualSense (`0x054C:0x0CE6`) and DualSense Edge (`0x054C:0x0DF2`) firmware specifications and Linux `hid-playstation.c` conventions:

- **USB & Bluetooth Extended Transport:** Supports both **USB (`0x01` / `0x02`, 47-byte)** and **Bluetooth Extended (`0x31`, 77-byte)** with Feature Report `0x05` IMU/touchpad wake handshake, rolling 4-bit `seq_tag`, mandatory `DS_OUTPUT_BT_TAG (0x10)`, and IEEE CRC32 (`0xA2` seed).
- **Official PS5 SDK Adaptive Triggers (11-byte blocks):**
  - `0x05` **Off** — clean motor disengage with zero residual buzz
  - `0x21` **Feedback / SlopeFeedback** — 10-zone bit-packed continuous & progressive resistance
  - `0x25` **Weapon** — crisp mechanical detent wall & breakaway click
  - `0x26` **Vibration** — frequency-controlled zone oscillation
- **Dirty-State Trigger Gating:** Caches the last 11-byte `R2`/`L2` payload and only raises the `0x04`/`0x08` trigger update flags when a profile changes, eliminating 30Hz worm-gear chatter while rumble, Lightbar RGB, and Player LEDs update smoothly.
- **Cold-Start Lightbar Unlock:** Dispatches `valid_flag2 = 0x02` + `lightbar_setup = 0x02` on connection so host RGB takes immediate control over the firmware startup pulse.
- **Graceful Fallbacks:** Works out of the box with standard **HTML5 Gamepad API** (including dual-rumble fallback) and **Keyboard & Mouse**.

---

## Console Hub Controls

| Action | DualSense | Keyboard / Mouse |
| :--- | :--- | :--- |
| **Select Experience** | `D-Pad ◀ ▶` · `L-Stick` · `L1 / R1` | `←` `→` · `A / D` · Hover |
| **Launch Experience** | `✕` or pull `R2` past physical detent (`>72%`) | `Enter` · `Space` · Click |
| **Open / Close Sensor Lab** | `□` (open) · `○` (close) | `Tab` · `Esc` |
| **Pair DualSense (WebHID)** | `△` | Top-right status pill |
| **Toggle Hub UI Audio** | `Mute` button | `M` |
| **Return to Hub (in-game)** | Hold `PS` or `Create + Options` (`0.8s`) | Hold `Shift + Esc` (`0.8s`) or top `← HUB` pill |

---

## Project Structure

```text
src/
├── App.tsx                      # Top-level Hub ↔ Experience router
├── index.css                    # Tailwind v4 + scoped experience themes (.exp-*)
├── shared/                      # Zero-duplication core libraries
│   ├── math.ts                  # Clamping, smoothing, stick deadzone math
│   ├── dualsense/
│   │   ├── protocol.ts          # USB 0x01/0x02 + BT 0x31/CRC32 + 11B trigger encoders
│   │   ├── hidService.ts        # Singleton WebHID + Gamepad hardware service
│   │   ├── gamepad.ts           # Standard Gamepad API polling & dual-rumble
│   │   ├── keyboard.ts          # Focus-safe keyboard tracker
│   │   └── useDualSenseStatus.ts
│   ├── audio/webAudio.ts        # Shared AudioContext, compressor bus, noise & waveshapers
│   └── experiences/
│       ├── types.ts             # ExperienceMetadata & ExperienceProps contract
│       └── registry.ts          # Central lazy-loaded experience registry
├── shell/                       # Console OS UI
│   ├── ConsoleHub.tsx           # 4-column full-viewport elastic Hero stage
│   ├── ExperienceHost.tsx       # Smooth transitions + radial HOLD · HUB exit ring
│   ├── hubNavigation.ts         # Pure navigation, stick debounce & R2 detent state machine
│   ├── hubInput.ts              # Hub DualSense input, lightbar & micro-tick haptics
│   ├── hubAudio.ts              # Procedural Web Audio UI sound design
│   ├── art/                     # 60fps procedural Canvas 2D Hero artworks
│   └── components/              # TopBar, HeroColumn, ControlPromptsBar, SensorLabModal, SVG glyphs
└── experiences/                 # Code-split, self-contained experiences
    ├── limen/
    ├── hadal/
    ├── slipangle/
    └── chroma/
```

### Adding a New Experience

1. Create a module under `src/experiences/<name>/` exporting a default React component accepting `ExperienceProps`.
2. Add a single entry to [`src/shared/experiences/registry.ts`](src/shared/experiences/registry.ts) with its metadata, `lightbarRgb`, `sensors`, `heroArt`, and `lazy(() => import(...))`. The Console Hub scales automatically.

---

## Development

### Requirements
- **Node.js** `>= 20`
- **Chromium-based browser** (Chrome / Edge / Brave) over `localhost` or `HTTPS` for full **WebHID** access.
- Close exclusive HID remappers (Steam Input, DS4Windows, DualSenseX) if WebHID reports a device lock error.

### Commands

```bash
# Install dependencies
npm install

# Start development server (http://localhost:3000)
npm run dev

# Strict TypeScript check
npm run lint

# Run all unit tests (protocol, Hub navigation, and all 4 engines)
npm test

# Production build (code-split chunks per experience)
npm run build
```
