import * as THREE from 'three';
import { clamp, expSmoothingAlpha } from '@shared/math';
import type { NozzleSpec, PigmentSpec, SurfaceId } from '../types';
import { WALL_TEX_H, WALL_TEX_W, type ChromaPainterEngine } from './painter';

export const WALL_W = 8.0;
export const WALL_H = 5.0; // Exact 1536 / 960 = 1.6 aspect ratio

export interface ChromaSceneRenderState {
  aimX: number;
  aimY: number;
  distance: number;
  valveOpen: number;
  effectiveFlow: number;
  nozzle: NozzleSpec;
  nozzleAngleRad: number;
  pigment: PigmentSpec;
  surfaceId: SurfaceId;
  psi: number;
  topHitImpulse: number;
  bottomHitImpulse: number;
  manualShakeIntensity: number;
  peelReady: boolean;
  peelProgress: number;
  rulerActive: boolean;
  rulerAnchorX: number;
  rulerAnchorY: number;
  rulerAngleRad: number;
  isCalibrating: boolean;
  showcaseMode?: boolean;
  timeSec: number;
  dt: number;
}

const MIST_PARTICLE_COUNT = 64;
const STENCIL_SEGMENTS_X = 52;

interface MistPuff {
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
}

function createVolumetricConeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Vertical alpha fade: strong near nozzle tip (top), airy diffused toward wall (bottom)
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(0.08, 'rgba(255,255,255,0.68)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  // Subtle horizontal mist streaks along the cone
  ctx.globalCompositeOperation = 'multiply';
  for (let x = 0; x < 128; x += 2) {
    const streak = 0.72 + Math.sin(x * 0.45) * 0.16 + Math.cos(x * 1.1) * 0.12;
    const g = Math.round(streak * 255);
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    ctx.fillRect(x, 0, 2, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSoftParticleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.62)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createReticleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Dashed outer spray perimeter ring
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle inner precision hairline
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.stroke();

  // Four precision tick marks
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 3;
  const ticks: [number, number, number, number][] = [
    [128, 4, 128, 22],
    [128, 234, 128, 252],
    [4, 128, 22, 128],
    [234, 128, 252, 128],
  ];
  for (const [x1, y1, x2, y2] of ticks) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Center pinpoint
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.beginPath();
  ctx.arc(128, 128, 5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Real-time 3D PBR Architectural Gallery & Tactile Aerosol Can Renderer for CHROMA // 94.
 * Consumes live offscreen CanvasTextures from `ChromaPainterEngine` so fresh acrylic paint,
 * raised drips, wet-to-matte specular roughness, and 3D curling acetate stencils all react
 * physically to raking gallery spotlights and dynamic pigment bounce lighting.
 */
export class ChromaScene3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly painter: ChromaPainterEngine;

  // Dynamic PBR Textures driven by ChromaPainterEngine
  private readonly albedoTex: THREE.CanvasTexture;
  private readonly bumpTex: THREE.CanvasTexture;
  private readonly roughnessTex: THREE.CanvasTexture;
  private readonly acetateTex: THREE.CanvasTexture;

  // Main mural & curling 3D stencil
  private readonly wallMesh: THREE.Mesh;
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly stencilMesh: THREE.Mesh;
  private readonly stencilGeo: THREE.PlaneGeometry;
  private readonly stencilBasePos: Float32Array;
  private lastPeelProgress = -1;
  private lastSurfaceId: SurfaceId | null = null;

  // Lighting
  private readonly pigmentBounceLight: THREE.PointLight;
  private readonly keySpot: THREE.SpotLight;

  // Foreground 3D Metallic Aerosol Can Rig
  private readonly canRoot: THREE.Group;
  private readonly canBodyGroup: THREE.Group;
  private readonly canPigmentMat: THREE.MeshStandardMaterial;
  private readonly canPsiRingMat: THREE.MeshStandardMaterial;
  private readonly capGroup: THREE.Group;
  private readonly capShellMat: THREE.MeshStandardMaterial;
  private readonly capDotMat: THREE.MeshStandardMaterial;
  private readonly chiselSlitMesh: THREE.Mesh;
  private readonly nozzleTipMarker: THREE.Object3D;

  // Volumetric mist cone & floating 3D mist puffs
  private readonly mistConeMesh: THREE.Mesh;
  private readonly mistConeMat: THREE.MeshBasicMaterial;
  private readonly mistConeTex: THREE.CanvasTexture;
  private readonly mistPoints: THREE.Points;
  private readonly mistPointsGeo: THREE.BufferGeometry;
  private readonly mistPointsMat: THREE.PointsMaterial;
  private readonly mistPositions: Float32Array;
  private readonly mistPuffs: MistPuff[] = [];
  private mistSpawnCursor = 0;

  // Wall-projected 3D reticle & Freewall straight-edge ruler
  private readonly reticleMesh: THREE.Mesh;
  private readonly reticleMat: THREE.MeshBasicMaterial;
  private readonly rulerGroup: THREE.Group;

  // Reusable math scratch objects (zero per-frame GC)
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();
  private readonly canTargetPos = new THREE.Vector3();
  private readonly nozzleWorldPos = new THREE.Vector3();
  private readonly coneDir = new THREE.Vector3();
  private readonly coneMid = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly tempColor = new THREE.Color();
  private readonly whiteColor = new THREE.Color(0xffffff);

  // Smooth camera & can kinematics state
  private baseCameraZ = 6.35;
  private camX = 0;
  private camY = 0.05;
  private shakeOffsetY = 0;
  private shakeVelY = 0;
  private smoothedCapDepress = 0;

  constructor(canvas: HTMLCanvasElement, painter: ChromaPainterEngine) {
    this.painter = painter;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x06070a);
    this.scene.fog = new THREE.FogExp2(0x06070a, 0.036);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 40);
    this.camera.position.set(0, 0.05, this.baseCameraZ);

    // --- 1. Dynamic CanvasTextures ---
    this.albedoTex = new THREE.CanvasTexture(painter.compositeCanvas);
    this.albedoTex.colorSpace = THREE.SRGBColorSpace;
    this.albedoTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.albedoTex.minFilter = THREE.LinearMipmapLinearFilter;

    this.bumpTex = new THREE.CanvasTexture(painter.bumpCanvas);
    this.bumpTex.anisotropy = 4;

    this.roughnessTex = new THREE.CanvasTexture(painter.roughnessCanvas);
    this.roughnessTex.anisotropy = 4;

    this.acetateTex = new THREE.CanvasTexture(painter.acetateCanvas);
    this.acetateTex.colorSpace = THREE.SRGBColorSpace;
    this.acetateTex.anisotropy = 4;

    // --- 2. Main PBR Mural Wall ---
    const wallGeo = new THREE.PlaneGeometry(WALL_W, WALL_H);
    this.wallMat = new THREE.MeshStandardMaterial({
      map: this.albedoTex,
      bumpMap: this.bumpTex,
      bumpScale: 0.042,
      roughnessMap: this.roughnessTex,
      roughness: 1.0,
      metalness: 0.04,
    });
    this.wallMesh = new THREE.Mesh(wallGeo, this.wallMat);
    this.wallMesh.receiveShadow = true;
    this.scene.add(this.wallMesh);

    // --- 3. Architectural Concrete Gallery Alcove ---
    this.buildArchitecturalAlcove();

    // --- 4. 3D Curling Acetate Stencil Mesh ---
    this.stencilGeo = new THREE.PlaneGeometry(WALL_W, WALL_H, STENCIL_SEGMENTS_X, 1);
    this.stencilBasePos = new Float32Array(
      (this.stencilGeo.attributes.position as THREE.BufferAttribute).array as Float32Array
    );
    const stencilMat = new THREE.MeshStandardMaterial({
      map: this.acetateTex,
      transparent: true,
      roughness: 0.24,
      metalness: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
      alphaTest: 0.015,
    });
    this.stencilMesh = new THREE.Mesh(this.stencilGeo, stencilMat);
    this.stencilMesh.position.z = 0.026;
    this.stencilMesh.castShadow = true;
    this.stencilMesh.receiveShadow = true;
    this.scene.add(this.stencilMesh);

    // --- 5. Studio Gallery Lighting Rig ---
    const hemi = new THREE.HemisphereLight(0xdce6f5, 0x121319, 0.72);
    this.scene.add(hemi);

    this.keySpot = new THREE.SpotLight(0xfff1de, 46, 18, 0.82, 0.68, 1.35);
    this.keySpot.position.set(0.35, 3.65, 3.85);
    this.keySpot.target.position.set(0, -0.15, 0);
    this.keySpot.castShadow = true;
    this.keySpot.shadow.mapSize.set(1024, 1024);
    this.keySpot.shadow.bias = -0.0004;
    this.keySpot.shadow.normalBias = 0.02;
    this.scene.add(this.keySpot);
    this.scene.add(this.keySpot.target);

    // Cool gallery rim light from left
    const rimSpot = new THREE.SpotLight(0x88c4ff, 22, 16, 0.9, 0.75, 1.4);
    rimSpot.position.set(-4.6, 2.2, 3.2);
    rimSpot.target.position.set(0.6, -0.2, 0);
    this.scene.add(rimSpot);
    this.scene.add(rimSpot.target);

    // Warm concrete bounce fill from right
    const fillLight = new THREE.PointLight(0xffb480, 7.5, 14, 1.5);
    fillLight.position.set(4.5, -0.8, 2.8);
    this.scene.add(fillLight);

    // Dynamic pigment bounce light at wall impact point
    this.pigmentBounceLight = new THREE.PointLight(0xff5a1f, 0, 4.2, 1.6);
    this.pigmentBounceLight.position.set(0, 0, 0.55);
    this.scene.add(this.pigmentBounceLight);

    // --- 6. Foreground 3D Metallic Aerosol Can Rig ---
    this.canRoot = new THREE.Group();
    this.canBodyGroup = new THREE.Group();
    this.canRoot.add(this.canBodyGroup);

    this.canPigmentMat = new THREE.MeshStandardMaterial({
      color: 0xff5a1f,
      roughness: 0.34,
      metalness: 0.22,
    });
    this.canPsiRingMat = new THREE.MeshStandardMaterial({
      color: 0x38f2b8,
      emissive: 0x38f2b8,
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.4,
    });
    this.capShellMat = new THREE.MeshStandardMaterial({
      color: 0xf0f2f5,
      roughness: 0.42,
      metalness: 0.08,
    });
    this.capDotMat = new THREE.MeshStandardMaterial({
      color: 0xff5a1f,
      emissive: 0xff5a1f,
      emissiveIntensity: 0.4,
      roughness: 0.35,
    });
    this.capGroup = new THREE.Group();
    this.nozzleTipMarker = new THREE.Object3D();
    this.chiselSlitMesh = this.buildAerosolCanRig();
    this.scene.add(this.canRoot);

    // --- 7. Volumetric 3D Spray Mist Cone ---
    this.mistConeTex = createVolumetricConeTexture();
    // Open cylinder tapering from nozzle tip (top radius 0.016) to wall fan (bottom radius 0.42)
    // Shifted so y=0 is at the tip and y=-1 is at the impact wall.
    const coneGeo = new THREE.CylinderGeometry(0.016, 0.42, 1.0, 24, 1, true);
    coneGeo.translate(0, -0.5, 0);
    this.mistConeMat = new THREE.MeshBasicMaterial({
      map: this.mistConeTex,
      color: 0xff5a1f,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mistConeMesh = new THREE.Mesh(coneGeo, this.mistConeMat);
    this.mistConeMesh.visible = false;
    this.scene.add(this.mistConeMesh);

    // --- 8. Soft 3D Atmospheric Mist Puffs (recycled pool) ---
    this.mistPositions = new Float32Array(MIST_PARTICLE_COUNT * 3);
    for (let i = 0; i < MIST_PARTICLE_COUNT; i++) {
      this.mistPositions[i * 3 + 2] = -99; // hidden behind wall
      this.mistPuffs.push({ life: 0, maxLife: 0.4, vx: 0, vy: 0, vz: 0 });
    }
    this.mistPointsGeo = new THREE.BufferGeometry();
    this.mistPointsGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.mistPositions, 3)
    );
    this.mistPointsMat = new THREE.PointsMaterial({
      map: createSoftParticleTexture(),
      color: 0xff5a1f,
      size: 0.34,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.mistPoints = new THREE.Points(this.mistPointsGeo, this.mistPointsMat);
    this.mistPoints.frustumCulled = false;
    this.scene.add(this.mistPoints);

    // --- 9. Projected 3D Reticle & Masking Straight-Edge Ruler ---
    const reticleGeo = new THREE.PlaneGeometry(1, 1);
    this.reticleMat = new THREE.MeshBasicMaterial({
      map: createReticleTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.reticleMesh = new THREE.Mesh(reticleGeo, this.reticleMat);
    this.reticleMesh.position.z = 0.038;
    this.scene.add(this.reticleMesh);

    this.rulerGroup = this.buildMaskingRuler();
    this.rulerGroup.visible = false;
    this.scene.add(this.rulerGroup);
  }

  private buildArchitecturalAlcove(): void {
    const alcoveMat = new THREE.MeshStandardMaterial({
      color: 0x111318,
      roughness: 0.88,
      metalness: 0.08,
    });

    // Subtle matte gallery floor catching light bounce
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b0d12,
      roughness: 0.44,
      metalness: 0.16,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(13, 5.2), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -WALL_H * 0.5 - 0.02, 2.3);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Left & right architectural return walls
    const sideGeo = new THREE.PlaneGeometry(3.2, WALL_H + 0.8);
    const leftWall = new THREE.Mesh(sideGeo, alcoveMat);
    leftWall.position.set(-WALL_W * 0.5 - 0.04, 0.1, 1.55);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.receiveShadow = true;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideGeo, alcoveMat);
    rightWall.position.set(WALL_W * 0.5 + 0.04, 0.1, 1.55);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.receiveShadow = true;
    this.scene.add(rightWall);

    // Thin brushed architectural steel perimeter frame around the mural panel
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e26,
      roughness: 0.38,
      metalness: 0.72,
    });
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(WALL_W + 0.16, 0.08, 0.09), frameMat);
    topBar.position.set(0, WALL_H * 0.5 + 0.04, 0.03);
    this.scene.add(topBar);

    const botBar = new THREE.Mesh(new THREE.BoxGeometry(WALL_W + 0.16, 0.08, 0.09), frameMat);
    botBar.position.set(0, -WALL_H * 0.5 - 0.04, 0.03);
    this.scene.add(botBar);

    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, WALL_H + 0.16, 0.09), frameMat);
    leftBar.position.set(-WALL_W * 0.5 - 0.04, 0, 0.03);
    this.scene.add(leftBar);

    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, WALL_H + 0.16, 0.09), frameMat);
    rightBar.position.set(WALL_W * 0.5 + 0.04, 0, 0.03);
    this.scene.add(rightBar);

    // Overhead studio lighting track bar + 3 sculptural spotlights
    const trackBar = new THREE.Mesh(new THREE.BoxGeometry(WALL_W * 0.88, 0.055, 0.06), frameMat);
    trackBar.position.set(0, WALL_H * 0.5 + 0.36, 1.35);
    this.scene.add(trackBar);

    const lampHousingMat = new THREE.MeshStandardMaterial({
      color: 0x14161c,
      roughness: 0.35,
      metalness: 0.75,
    });
    const lampEmitterMat = new THREE.MeshBasicMaterial({ color: 0xffe8c8 });
    const lampXs = [-2.4, 0, 2.4];
    for (const lx of lampXs) {
      const lamp = new THREE.Group();
      lamp.position.set(lx, WALL_H * 0.5 + 0.25, 1.35);
      lamp.rotation.x = 0.62;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.085, 0.2, 16),
        lampHousingMat
      );
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.072, 16), lampEmitterMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.y = -0.101;
      lamp.add(body, lens);
      this.scene.add(lamp);
    }
  }

  private buildAerosolCanRig(): THREE.Mesh {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x262a33,
      roughness: 0.26,
      metalness: 0.84,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd6dce4,
      roughness: 0.16,
      metalness: 0.94,
    });
    const darkGripMat = new THREE.MeshStandardMaterial({
      color: 0x111318,
      roughness: 0.68,
      metalness: 0.18,
    });

    // Main metallic aerosol cylinder
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.145, 0.72, 28),
      steelMat
    );
    body.position.y = -0.36;
    body.castShadow = true;
    this.canBodyGroup.add(body);

    // Lower matte grip band
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.147, 0.147, 0.22, 28),
      darkGripMat
    );
    grip.position.y = -0.56;
    this.canBodyGroup.add(grip);

    // Active pigment color sleeve wrapping upper body
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1475, 0.1475, 0.24, 28),
      this.canPigmentMat
    );
    sleeve.position.y = -0.18;
    this.canBodyGroup.add(sleeve);

    // Chrome top crimp seam
    const crimp = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.011, 10, 28), chromeMat);
    crimp.rotation.x = Math.PI / 2;
    crimp.position.y = 0.0;
    this.canBodyGroup.add(crimp);

    // Tapered aluminum shoulder dome
    const dome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.142, 0.135, 28),
      chromeMat
    );
    dome.position.y = 0.068;
    this.canBodyGroup.add(dome);

    // Color donut around shoulder neck
    const colorDonut = new THREE.Mesh(
      new THREE.TorusGeometry(0.105, 0.022, 12, 28),
      this.canPigmentMat
    );
    colorDonut.rotation.x = Math.PI / 2;
    colorDonut.position.y = 0.065;
    this.canBodyGroup.add(colorDonut);

    // Glowing PSI telemetry collar ring
    const psiRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.072, 0.0085, 10, 24),
      this.canPsiRingMat
    );
    psiRing.rotation.x = Math.PI / 2;
    psiRing.position.y = 0.136;
    this.canBodyGroup.add(psiRing);

    // Chrome valve stem
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.065, 14), chromeMat);
    stem.position.y = 0.165;
    this.canBodyGroup.add(stem);

    // Depressible nozzle cap group
    this.capGroup.position.set(0, 0.215, 0);
    const capBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.048, 0.075, 20),
      this.capShellMat
    );
    this.capGroup.add(capBody);

    // Front orifice dot (faces -Z toward the mural wall!)
    const orifice = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, 0.016, 14),
      this.capDotMat
    );
    orifice.rotation.x = Math.PI / 2;
    orifice.position.set(0, 0.004, -0.046);
    this.capGroup.add(orifice);

    // Chisel calligraphy flat slit indicator (visible only when chisel nozzle active)
    const chiselSlit = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.01, 0.018),
      this.capDotMat
    );
    chiselSlit.position.set(0, 0.004, -0.048);
    chiselSlit.visible = false;
    this.capGroup.add(chiselSlit);

    // Exact world-space emitter point right in front of the nozzle orifice
    this.nozzleTipMarker.position.set(0, 0.004, -0.062);
    this.capGroup.add(this.nozzleTipMarker);

    this.canBodyGroup.add(this.capGroup);
    return chiselSlit;
  }

  private buildMaskingRuler(): THREE.Group {
    const g = new THREE.Group();

    // Semi-translucent acrylic / masking straight-edge slab
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0xffd278,
      emissive: 0xff9d2e,
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.34,
      roughness: 0.25,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(WALL_W * 1.4, 0.65, 0.018), bladeMat);
    // Offset upward along local +Y so the lower edge sits cleanly on the anchor cut line
    blade.position.y = -0.325;
    g.add(blade);

    // Crisp illuminated cut-edge rail
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffe4a0 });
    const edge = new THREE.Mesh(new THREE.BoxGeometry(WALL_W * 1.4, 0.016, 0.022), edgeMat);
    g.add(edge);

    g.position.z = 0.044;
    return g;
  }

  public resize(width: number, height: number): void {
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    const aspect = safeW / safeH;

    this.renderer.setSize(safeW, safeH, false);
    this.camera.aspect = aspect;

    // Fit entire 8.0 × 5.0 mural comfortably inside any viewport aspect with margin for HUD & alcove
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const halfTanV = Math.tan(vFovRad * 0.5);
    const fitZHeight = (WALL_H * 0.5 * 1.24) / halfTanV;
    const fitZWidth = (WALL_W * 0.5 * 1.18) / (halfTanV * aspect);
    this.baseCameraZ = Math.max(fitZHeight, fitZWidth, 5.8);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Raycasts normalized screen coordinates `(0..1, 0..1)` directly onto the 3D perspective wall,
   * returning exact UV-matched `(normX, normY)` for pixel-accurate mouse/pointer painting.
   */
  public projectPointerToWallUv(
    screenNormX: number,
    screenNormY: number
  ): { normX: number; normY: number } {
    this.ndc.set(screenNormX * 2 - 1, -(screenNormY * 2 - 1));
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.wallMesh, false);
    if (hits.length > 0 && hits[0].uv) {
      return {
        normX: clamp(hits[0].uv.x, 0.005, 0.995),
        normY: clamp(1 - hits[0].uv.y, 0.005, 0.995),
      };
    }
    return {
      normX: clamp(screenNormX, 0.005, 0.995),
      normY: clamp(screenNormY, 0.005, 0.995),
    };
  }

  private syncSurfaceMaterial(surfaceId: SurfaceId): void {
    if (this.lastSurfaceId === surfaceId) return;
    this.lastSurfaceId = surfaceId;
    if (surfaceId === 'brick') {
      this.wallMat.bumpScale = 0.078;
      this.wallMat.metalness = 0.02;
    } else if (surfaceId === 'steel') {
      this.wallMat.bumpScale = 0.024;
      this.wallMat.metalness = 0.56;
    } else if (surfaceId === 'paper') {
      this.wallMat.bumpScale = 0.018;
      this.wallMat.metalness = 0.0;
    } else {
      // raw concrete
      this.wallMat.bumpScale = 0.044;
      this.wallMat.metalness = 0.05;
    }
    this.wallMat.needsUpdate = true;
  }

  /**
   * Physically curls the 3D acetate stencil mesh forward into a rolled cylinder
   * as `peelProgress` sweeps from 0 -> 1 on the DualSense Touchpad.
   */
  private updateStencilCurl(peelProgress: number): void {
    const p = clamp(peelProgress, 0, 1);
    if (Math.abs(p - this.lastPeelProgress) < 0.0005) return;
    this.lastPeelProgress = p;

    const posAttr = this.stencilGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const base = this.stencilBasePos;

    if (p <= 0.001) {
      arr.set(base);
      posAttr.needsUpdate = true;
      this.stencilGeo.computeVertexNormals();
      return;
    }

    const leftEdge = -WALL_W * 0.5;
    const foldX = leftEdge + p * WALL_W * 1.04;
    const curlRadius = 0.42;

    for (let i = 0; i < posAttr.count; i++) {
      const i3 = i * 3;
      const bx = base[i3];
      const by = base[i3 + 1];

      if (bx < foldX) {
        const distPastFold = foldX - bx;
        // Wrap peeled acetate smoothly into a forward 3D roll
        const angle = Math.min(distPastFold / curlRadius, Math.PI * 1.85);
        const rx = foldX - Math.sin(angle) * curlRadius;
        const rz = (1 - Math.cos(angle)) * curlRadius;
        // Slight peel slack past 1.85 rad so edge drifts organically outward
        const extra = Math.max(0, distPastFold - curlRadius * Math.PI * 1.85);
        arr[i3] = rx + extra * 0.35;
        arr[i3 + 1] = by;
        arr[i3 + 2] = rz + extra * 0.25;
      } else {
        // Gentle spring lift just ahead of the peel hinge
        const ahead = bx - foldX;
        const lift = ahead < 0.35 ? Math.pow(1 - ahead / 0.35, 2) * 0.045 : 0;
        arr[i3] = bx;
        arr[i3 + 1] = by;
        arr[i3 + 2] = lift;
      }
    }

    posAttr.needsUpdate = true;
    this.stencilGeo.computeVertexNormals();
  }

  private syncTextures(): void {
    if (this.painter.albedoDirty) {
      this.albedoTex.needsUpdate = true;
      this.painter.albedoDirty = false;
    }
    if (this.painter.bumpDirty) {
      this.bumpTex.needsUpdate = true;
      this.painter.bumpDirty = false;
    }
    if (this.painter.roughnessDirty) {
      this.roughnessTex.needsUpdate = true;
      this.painter.roughnessDirty = false;
    }
    if (this.painter.acetateDirty) {
      this.acetateTex.needsUpdate = true;
      this.painter.acetateDirty = false;
    }
  }

  private stepMistPuffs(
    dt: number,
    spawning: boolean,
    impactX: number,
    impactY: number,
    pigmentHex: string,
    flow: number,
    distance: number
  ): void {
    this.mistPointsMat.color.set(pigmentHex);
    this.mistPointsMat.opacity = clamp(0.16 + flow * 0.22, 0.14, 0.36);

    if (spawning && flow > 0.04) {
      const spawns = flow > 0.5 ? 2 : 1;
      for (let s = 0; s < spawns; s++) {
        const idx = this.mistSpawnCursor % MIST_PARTICLE_COUNT;
        this.mistSpawnCursor++;
        const puff = this.mistPuffs[idx];
        puff.life = 0.001;
        puff.maxLife = 0.32 + Math.random() * 0.28;
        const spread = 0.08 + distance * 0.16;
        this.mistPositions[idx * 3] = impactX + (Math.random() - 0.5) * spread;
        this.mistPositions[idx * 3 + 1] = impactY + (Math.random() - 0.5) * spread;
        this.mistPositions[idx * 3 + 2] = 0.08 + Math.random() * 0.12;
        puff.vx = (Math.random() - 0.5) * 0.85;
        puff.vy = (Math.random() - 0.35) * 0.72;
        puff.vz = 0.45 + Math.random() * 0.65;
      }
    }

    for (let i = 0; i < MIST_PARTICLE_COUNT; i++) {
      const puff = this.mistPuffs[i];
      if (puff.life <= 0) continue;
      puff.life += dt;
      if (puff.life >= puff.maxLife) {
        puff.life = 0;
        this.mistPositions[i * 3 + 2] = -99;
      } else {
        const damp = Math.exp(-dt * 3.8);
        puff.vx *= damp;
        puff.vy *= damp;
        puff.vz *= damp;
        this.mistPositions[i * 3] += puff.vx * dt;
        this.mistPositions[i * 3 + 1] += puff.vy * dt;
        this.mistPositions[i * 3 + 2] += puff.vz * dt;
      }
    }

    (this.mistPointsGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public render(state: ChromaSceneRenderState): void {
    const dt = clamp(state.dt, 0.001, 0.05);

    this.syncTextures();
    this.syncSurfaceMaterial(state.surfaceId);

    // Show/hide & curl 3D acetate stencil
    const hasStencil = this.painter.hasActiveStencil();
    this.stencilMesh.visible = hasStencil;
    if (hasStencil) {
      this.updateStencilCurl(state.peelProgress);
    }

    // Wall impact point in 3D world space
    const impactX = (state.aimX - 0.5) * WALL_W;
    const impactY = (0.5 - state.aimY) * WALL_H;
    this.hitPoint.set(impactX, impactY, 0.02);

    // Smooth architectural camera parallax following wrist/pointer (or gallery showcase framing)
    const isShowcase = Boolean(state.showcaseMode);
    const camAlpha = expSmoothingAlpha(dt, isShowcase ? 2.6 : 4.2);
    const targetCamX = isShowcase
      ? (state.aimX - 0.5) * 0.72 + Math.sin(state.timeSec * 0.35) * 0.16
      : (state.aimX - 0.5) * 0.56;
    const targetCamY = isShowcase
      ? 0.08 + (0.5 - state.aimY) * 0.28
      : 0.05 + (0.5 - state.aimY) * 0.32;
    this.camX += (targetCamX - this.camX) * camAlpha;
    this.camY += (targetCamY - this.camY) * camAlpha;
    const targetZ = isShowcase ? this.baseCameraZ * 1.04 : this.baseCameraZ;
    this.camera.position.set(this.camX, this.camY, targetZ);
    this.camera.lookAt(this.camX * 0.2, this.camY * 0.18, 0);

    // --- Update Foreground 3D Aerosol Can Kinematics ---
    const hideTools = state.isCalibrating || isShowcase;
    this.canRoot.visible = !hideTools;
    if (!hideTools) {
      // Spring recoil on mixing ball impact / manual shake
      if (state.topHitImpulse > 0.05) {
        this.shakeVelY += state.topHitImpulse * 3.4;
      }
      if (state.bottomHitImpulse > 0.05) {
        this.shakeVelY -= state.bottomHitImpulse * 3.4;
      }
      if (state.manualShakeIntensity > 0.1) {
        this.shakeVelY += Math.sin(state.timeSec * 36) * state.manualShakeIntensity * 2.2 * dt * 24;
      }
      // Damped harmonic spring back to rest
      this.shakeVelY += -this.shakeOffsetY * 145 * dt;
      this.shakeVelY *= Math.exp(-dt * 12);
      this.shakeOffsetY = clamp(this.shakeOffsetY + this.shakeVelY * dt, -0.22, 0.22);

      // Distance along Z controlled physically by L2 trigger!
      const canZ = 0.92 + state.distance * 1.48;
      // Offset can slightly right & below the aim line so nozzle looks natural in foreground
      const canX = impactX * 0.88 + 0.52;
      const canY = impactY * 0.86 - 0.44 + this.shakeOffsetY;
      this.canTargetPos.set(canX, canY, canZ);
      this.canRoot.position.lerp(this.canTargetPos, expSmoothingAlpha(dt, 18));

      // Subtle tilt pointing toward impact + wrist roll
      const yawToWall = clamp((impactX - this.canRoot.position.x) * 0.42, -0.58, 0.45);
      const pitchToWall = clamp((impactY - this.canRoot.position.y) * 0.34, -0.45, 0.52);
      this.canBodyGroup.rotation.set(
        pitchToWall * 0.65,
        -yawToWall * 0.72,
        -state.nozzleAngleRad * 0.35 + yawToWall * 0.22
      );

      // Update active pigment & PSI ring colors
      this.canPigmentMat.color.set(state.pigment.hex);
      if (state.psi < 22) {
        const blink = 0.55 + 0.45 * Math.sin(state.timeSec * 16);
        this.canPsiRingMat.color.setHex(0xff3838);
        this.canPsiRingMat.emissive.setHex(0xff3838);
        this.canPsiRingMat.emissiveIntensity = 1.1 + blink * 1.6;
      } else if (state.psi < 45) {
        this.canPsiRingMat.color.setHex(0xffb830);
        this.canPsiRingMat.emissive.setHex(0xffb830);
        this.canPsiRingMat.emissiveIntensity = 1.2;
      } else {
        this.canPsiRingMat.color.setHex(0x38f2b8);
        this.canPsiRingMat.emissive.setHex(0x38f2b8);
        this.canPsiRingMat.emissiveIntensity = 1.3;
      }

      // Update interchangeable cap color & physical R2 depression
      this.smoothedCapDepress +=
        (state.valveOpen * 0.028 - this.smoothedCapDepress) * expSmoothingAlpha(dt, 24);
      this.capGroup.position.y = 0.215 - this.smoothedCapDepress;

      if (state.nozzle.id === 'skinny') {
        this.capShellMat.color.setHex(0x181a20);
        this.capDotMat.color.setHex(0xffffff);
        this.capDotMat.emissive.setHex(0xffffff);
        this.chiselSlitMesh.visible = false;
      } else if (state.nozzle.id === 'fat') {
        this.capShellMat.color.setHex(0xf4f4f6);
        this.capDotMat.color.setHex(0xff3d8b);
        this.capDotMat.emissive.setHex(0xff3d8b);
        this.chiselSlitMesh.visible = false;
      } else if (state.nozzle.id === 'chisel') {
        this.capShellMat.color.setHex(0xe8ebf0);
        this.capDotMat.color.setHex(0xff8c1a);
        this.capDotMat.emissive.setHex(0xff8c1a);
        this.chiselSlitMesh.visible = true;
        this.chiselSlitMesh.rotation.z = -state.nozzleAngleRad;
      } else {
        // soft cap
        this.capShellMat.color.setHex(0xdce2ea);
        this.capDotMat.color.setHex(0x38d9f2);
        this.capDotMat.emissive.setHex(0x38d9f2);
        this.chiselSlitMesh.visible = false;
      }
    }

    // --- Volumetric Aerosol Mist Cone & Pigment Bounce Light ---
    const spraying = !hideTools && state.effectiveFlow > 0.02;
    this.canRoot.updateMatrixWorld(true);
    this.nozzleTipMarker.getWorldPosition(this.nozzleWorldPos);

    if (spraying) {
      this.coneDir.subVectors(this.hitPoint, this.nozzleWorldPos);
      const len = Math.max(0.25, this.coneDir.length());
      this.coneDir.normalize();

      this.mistConeMesh.visible = true;
      this.mistConeMesh.position.copy(this.nozzleWorldPos);
      // Cone geometry goes from y=0 to y=-1, so align -Y with coneDir
      this.mistConeMesh.quaternion.setFromUnitVectors(
        this.upVec,
        this.coneMid.copy(this.coneDir).negate()
      );

      const fanRadiusWorld =
        ((state.nozzle.baseRadiusPx * 1.38 * (0.72 + state.distance * 1.48)) / WALL_TEX_W) *
        WALL_W *
        1.15;
      const fanWidth = Math.max(0.28, fanRadiusWorld / 0.42);
      const fanHeight = Math.max(0.2, (fanRadiusWorld * state.nozzle.aspectRatio) / 0.42);
      this.mistConeMesh.scale.set(fanWidth, len, fanHeight);

      const sputter =
        state.psi < 22 ? 0.35 + 0.65 * Math.abs(Math.sin(state.timeSec * 42)) : 1.0;
      this.mistConeMat.color.set(state.pigment.hex);
      this.mistConeMat.opacity = clamp(state.effectiveFlow * 0.42 * sputter, 0.05, 0.48);
      this.mistConeTex.offset.y = -(state.timeSec * 3.8) % 1;

      // Dynamic pigment bounce light illuminates wet gloss & mist!
      this.pigmentBounceLight.color.set(state.pigment.hex);
      this.pigmentBounceLight.position.set(impactX, impactY, 0.65);
      this.pigmentBounceLight.intensity = clamp(state.effectiveFlow * 5.2 * sputter, 0.5, 5.6);
    } else {
      this.mistConeMesh.visible = false;
      this.pigmentBounceLight.intensity *= Math.exp(-dt * 12);
    }

    this.stepMistPuffs(
      dt,
      spraying,
      impactX,
      impactY,
      state.pigment.hex,
      state.effectiveFlow,
      state.distance
    );

    // --- Projected 3D Reticle (stays visible while peelReady so user can keep detailing until they peel!) ---
    this.reticleMesh.visible = !hideTools && state.peelProgress <= 0.02;
    if (this.reticleMesh.visible) {
      const distScale = 0.72 + state.distance * 1.48;
      const rxWorld = ((state.nozzle.baseRadiusPx * 1.38 * distScale) / WALL_TEX_W) * WALL_W * 2;
      const ryWorld =
        ((state.nozzle.baseRadiusPx * 1.38 * distScale * state.nozzle.aspectRatio) / WALL_TEX_H) *
        WALL_H *
        2;
      this.reticleMesh.position.set(impactX, impactY, 0.042);
      this.reticleMesh.scale.set(Math.max(0.16, rxWorld), Math.max(0.12, ryWorld), 1);
      this.reticleMesh.rotation.z = -state.nozzleAngleRad;

      if (state.psi < 22) {
        this.tempColor.setHex(0xff4242);
      } else {
        this.tempColor.set(state.pigment.hex).lerp(this.whiteColor, 0.55);
      }
      this.reticleMat.color.copy(this.tempColor);
      this.reticleMat.opacity = spraying ? 0.45 : 0.85;
    }

    // --- 3D Masking Straight-Edge Ruler (Freewall) ---
    this.rulerGroup.visible = !hideTools && state.rulerActive;
    if (this.rulerGroup.visible) {
      const rulerX = (state.rulerAnchorX - 0.5) * WALL_W;
      const rulerY = (0.5 - state.rulerAnchorY) * WALL_H;
      this.rulerGroup.position.set(rulerX, rulerY, 0.048);
      this.rulerGroup.rotation.z = -state.rulerAngleRad;
    }

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.albedoTex.dispose();
    this.bumpTex.dispose();
    this.roughnessTex.dispose();
    this.acetateTex.dispose();
    this.mistConeTex.dispose();
    this.mistPointsGeo.dispose();
    this.mistPointsMat.dispose();
    this.reticleMat.map?.dispose();
    this.reticleMat.dispose();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    this.renderer.dispose();
  }
}
