// The 3D dance stage: renderer, lights, glossy floor, backdrop, effects and
// a camera that always frames the whole line of dancers on any screen.

import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const THEMES = {
  dark: {
    top: '#05030f', bottom: '#1b0b3a', glow: '#6d28d9',
    floor: '#0b0a18', floorOpacity: 0.82, grid: '#7c5cff', gridStrength: 0.75,
    sign: '#bfefff', signGlow: 1, hemiSky: '#a5b4fc', hemiGround: '#1e1033', hemi: 0.75, key: 2.2,
    rimA: '#ff3d9a', rimB: '#22d3ee', rim: 2.4, beam: 0.2, particle: 1, exposure: 1.05, env: 0.35,
    barA: '#7c3aed', barB: '#22d3ee',
  },
  light: {
    top: '#cfe0ff', bottom: '#fbf3ff', glow: '#f9c6e8',
    floor: '#e6e2f4', floorOpacity: 0.86, grid: '#7c5cff', gridStrength: 0.4,
    sign: '#3b1d8f', signGlow: 0.25, hemiSky: '#ffffff', hemiGround: '#b9aee0', hemi: 1.25, key: 2.0,
    rimA: '#ff7ab8', rimB: '#5aa9ff', rim: 1.3, beam: 0.07, particle: 0.75, exposure: 1.0, env: 0.55,
    barA: '#a78bfa', barB: '#f472b6',
  },
};

const QUALITY = {
  high: { dpr: 2, shadow: 2048, reflection: 1024, particles: 800, antialias: true },
  medium: { dpr: 1.5, shadow: 1024, reflection: 512, particles: 450, antialias: true },
  low: { dpr: 1, shadow: 0, reflection: 0, particles: 160, antialias: false },
};

export function detectQuality() {
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced in QUALITY) return forced;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'low';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|software/i.test(name)) return 'low';
  const memory = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
  if (memory <= 2 || cores <= 3) return 'low';
  if (matchMedia('(pointer: coarse)').matches || memory <= 4) return 'medium';
  return 'high';
}

export const VIEWS = ['cinematic', 'front', 'angle', 'high', 'low', 'women', 'men'];

const VIEW_POSE = {
  cinematic: { yaw: 0, pitch: 0.09 },
  front: { yaw: 0, pitch: 0.06 },
  angle: { yaw: 0.45, pitch: 0.13 },
  high: { yaw: 0, pitch: 0.4 },
  low: { yaw: 0, pitch: -0.025 },
  women: { yaw: -0.16, pitch: 0.07, from: 0, to: 5 },
  men: { yaw: 0.16, pitch: 0.07, from: 5, to: 10 },
};

const FOV = 30;

export class Stage {
  constructor(canvas, quality = detectQuality()) {
    this.canvas = canvas;
    this.quality = quality;
    const q = QUALITY[quality];

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = q.shadow > 0;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.palette = {};
    this.themeName = 'dark';
    for (const [k, v] of Object.entries(THEMES.dark)) this.palette[k] = typeof v === 'string' ? new THREE.Color(v) : v;
    this._targetColors = {};
    for (const name of Object.keys(THEMES)) {
      this._targetColors[name] = {};
      for (const [k, v] of Object.entries(THEMES[name])) {
        this._targetColors[name][k] = typeof v === 'string' ? new THREE.Color(v) : v;
      }
    }

    this._buildBackground();
    this._buildLights(q);
    this._buildFloor(q);
    this._buildSign();
    this._buildBars();
    this._buildBeams();
    this._buildParticles(q);
    this._buildBlobs();

    this.view = 'cinematic';
    this.positions = [];
    this.spacing = 0.86;
    this.widthFactor = 1;
    this.size = { w: 1, h: 1 };
    this.insets = { top: 0, bottom: 0, logo: 0, side: 8 };
    this._goalPos = new THREE.Vector3(0, 1.5, 12);
    this._goalTarget = new THREE.Vector3(0, 1, 0);
    this._target = new THREE.Vector3(0, 1, 0);
    this._dir = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._upv = new THREE.Vector3();
    this._rel = new THREE.Vector3();
    this._points = Array.from({ length: 44 }, () => new THREE.Vector3());
    this._pointCount = 0;
    this._snap = true;
    this._slow = 0;
    this._applyTheme(1);
  }

  /* ---------------------------------------------------------------- */
  /* Construction                                                      */

  _buildBackground() {
    this.bgUniforms = {
      uTop: { value: this.palette.top }, uBottom: { value: this.palette.bottom },
      uGlow: { value: this.palette.glow }, uPulse: { value: 0 },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(90, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, uniforms: this.bgUniforms,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uGlow; uniform float uPulse; varying vec3 vDir;
          void main(){
            vec3 col = mix(uBottom, uTop, smoothstep(-0.02, 0.42, vDir.y));
            float halo = exp(-8.0 * (vDir.x*vDir.x*0.9 + pow(vDir.y - 0.04, 2.0)*5.0)) * step(vDir.z, 0.0);
            col = mix(col, uGlow, clamp(halo * (0.55 + 0.35*uPulse), 0.0, 1.0));
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    sky.renderOrder = -10;
    this.scene.add(sky);
  }

  _buildLights(q) {
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x222233, 1);
    this.scene.add(this.hemi);

    const key = new THREE.DirectionalLight(0xfff1e0, 2);
    key.position.set(2.5, 6.5, 6);
    if (q.shadow) {
      key.castShadow = true;
      key.shadow.mapSize.set(q.shadow, q.shadow);
      const cam = key.shadow.camera;
      cam.left = -6; cam.right = 6; cam.top = 4.5; cam.bottom = -4.5; cam.near = 1; cam.far = 18;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.025;
      key.shadow.radius = 4;
    }
    this.key = key;
    this.scene.add(key);

    this.rimA = new THREE.DirectionalLight(0xff3d9a, 2);
    this.rimA.position.set(-6, 3, -4);
    this.rimB = new THREE.DirectionalLight(0x22d3ee, 2);
    this.rimB.position.set(6, 3.5, -4);
    this.scene.add(this.rimA, this.rimB);
  }

  _buildFloor(q) {
    const geometry = new THREE.CircleGeometry(13, 72);
    if (q.reflection) {
      this.mirror = new Reflector(geometry, { textureWidth: q.reflection, textureHeight: q.reflection, color: 0x8a8a8a, clipBias: 0.003 });
      this.mirror.rotation.x = -Math.PI / 2;
      this.mirror.position.y = -0.004;
      this.scene.add(this.mirror);
    }
    this.floorMaterial = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.25, transparent: !!q.reflection });
    this.floor = new THREE.Mesh(geometry, this.floorMaterial);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    this.gridUniforms = { uColor: { value: this.palette.grid }, uStrength: { value: 0.7 }, uPulse: { value: 0 }, uBeat: { value: 0 } };
    const grid = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.gridUniforms,
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 uColor; uniform float uStrength; uniform float uPulse; uniform float uBeat; varying vec2 vP;
        void main(){
          float r = length(vP);
          vec2 g = abs(fract(vP / 1.1) - 0.5);
          float lines = smoothstep(0.485, 0.5, max(g.x, g.y));
          float rim = smoothstep(0.07, 0.0, abs(r - 6.2)) + 0.6 * smoothstep(0.04, 0.0, abs(r - 6.55));
          float f = fract(uBeat);
          float wave = smoothstep(0.35, 0.0, abs(r - f * 8.0)) * (1.0 - f) * uPulse;
          float a = (lines * 0.28 + rim * (0.7 + 0.5 * uPulse) + wave * 0.55) * smoothstep(11.0, 4.0, r) * uStrength;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    }));
    grid.rotation.x = -Math.PI / 2;
    grid.position.y = 0.004;
    grid.renderOrder = 1;
    this.scene.add(grid);
  }

  _buildSign() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 256;
    this.signCanvas = canvas;
    this.signTexture = new THREE.CanvasTexture(canvas);
    this.signTexture.colorSpace = THREE.SRGBColorSpace;
    this.signMaterial = new THREE.MeshBasicMaterial({ map: this.signTexture, transparent: true, depthWrite: false, toneMapped: false });
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), this.signMaterial);
    this.sign.position.set(0, 3, -3);
    this.scene.add(this.sign);
    this._drawSign();
    document.fonts?.load('800 150px Cairo').then(() => this._drawSign());
  }

  _drawSign() {
    const g = this.signCanvas.getContext('2d');
    g.clearRect(0, 0, 1024, 256);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 150px Cairo, "Segoe UI", sans-serif';
    if ('letterSpacing' in g) g.letterSpacing = '14px';
    g.shadowColor = 'rgba(255,255,255,0.95)';
    g.fillStyle = '#fff';
    for (const blur of [38, 18, 0]) { g.shadowBlur = blur; g.fillText('CODE LAB', 512, 120); }
    g.fillRect(262, 212, 500, 7);
    this.signTexture.needsUpdate = true;
  }

  _buildBars() {
    const count = 56;
    const geometry = new THREE.BoxGeometry(0.16, 1, 0.08);
    geometry.translate(0, 0.5, 0);
    this.bars = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, toneMapped: false }), count);
    this.bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._barDummy = new THREE.Object3D();
    this._barHeight = new Float32Array(count);
    for (let i = 0; i < count; i++) this.bars.setColorAt(i, new THREE.Color());
    this.bars.frustumCulled = false;
    this.scene.add(this.bars);
    this._barColor = new THREE.Color();
  }

  _buildBeams() {
    const geometry = new THREE.ConeGeometry(0.9, 8, 24, 1, true);
    geometry.translate(0, -4, 0);          // pivot at the lamp
    this.beams = [];
    for (let i = 0; i < 6; i++) {
      const uniforms = { uColor: { value: new THREE.Color() }, uOpacity: { value: 0.1 } };
      const beam = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms,
        vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0); gl_FragColor = vec4(uColor, uOpacity * edge * smoothstep(0.0, 0.9, vY)); \n#include <colorspace_fragment>\n }',
      }));
      beam.position.set((i - 2.5) * 2.1, 6.6, -2.6);
      this.beams.push(beam);
      this.scene.add(beam);
    }
  }

  _buildParticles(q) {
    const n = q.particles;
    const pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 17;
      pos[i * 3 + 1] = Math.random() * 6;
      pos[i * 3 + 2] = -4.5 + Math.random() * 6.5;
      seed[i] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.particleUniforms = {
      uTime: { value: 0 }, uPulse: { value: 0 }, uPixel: { value: 1 }, uOpacity: { value: 1 },
      uA: { value: this.palette.rimA }, uB: { value: this.palette.rimB },
    };
    this.particles = new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.particleUniforms,
      vertexShader: `
        attribute float seed; uniform float uTime; uniform float uPulse; uniform float uPixel; varying float vSeed; varying float vFade;
        void main(){
          vec3 p = position;
          p.y = mod(p.y + uTime * (0.12 + seed * 0.3), 6.0);
          p.x += sin(uTime * 0.6 + seed * 40.0) * 0.18;
          vSeed = seed;
          vFade = smoothstep(0.0, 0.5, p.y) * smoothstep(6.0, 4.5, p.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = uPixel * (16.0 + seed * 34.0) * (1.0 + uPulse * 1.3 * step(0.55, seed)) / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uA; uniform vec3 uB; uniform float uOpacity; uniform float uPulse; varying float vSeed; varying float vFade;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.08, d) * vFade * uOpacity * (0.55 + 0.45 * uPulse);
          gl_FragColor = vec4(mix(uA, uB, step(0.5, fract(vSeed * 7.0))), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  /** Soft contact shadows (also the only shadows on low-end devices). */
  _buildBlobs() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.6)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const material = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false });
    const geometry = new THREE.PlaneGeometry(0.85, 0.65);
    geometry.rotateX(-Math.PI / 2);
    this.blobs = Array.from({ length: 10 }, () => {
      const m = new THREE.Mesh(geometry, material);
      m.position.y = 0.008;
      m.renderOrder = 2;
      this.scene.add(m);
      return m;
    });
  }

  /* ---------------------------------------------------------------- */
  /* Layout and camera                                                 */

  /** Where each dancer stands, depending on the shape of the screen. */
  layout(count) {
    const aspect = this.size.w / this.size.h;
    let spacing, gap, factor;
    if (aspect < 0.8) { spacing = 0.52; gap = 0.14; factor = 0.35; }
    else if (aspect < 1.25) { spacing = 0.66; gap = 0.2; factor = 0.65; }
    else { spacing = 0.86; gap = 0.36; factor = 1; }
    this.spacing = spacing;
    this.widthFactor = factor;
    this.positions.length = count;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * spacing + (i < count / 2 ? -gap / 2 : gap / 2);
      (this.positions[i] ||= new THREE.Vector3()).set(x, 0, 0);
      this.blobs[i]?.position.set(x, 0.008, 0);
    }
    return this.positions;
  }

  resize(width, height, insets) {
    this.size.w = Math.max(1, width);
    this.size.h = Math.max(1, height);
    Object.assign(this.insets, insets);
    const q = QUALITY[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr));
    this.renderer.setSize(this.size.w, this.size.h, false);
    this.particleUniforms.uPixel.value = this.renderer.getPixelRatio() * this.size.h / 800;
    this.camera.aspect = this.size.w / this.size.h;
    this._snap = true;
  }

  setView(view) {
    this.view = view;
    this._placeSignPending = true;
  }

  _frame(yaw, pitch, dolly) {
    const pose = VIEW_POSE[this.view];
    const { w, h } = this.size, { top, bottom, side } = this.insets;
    const from = pose.from ?? 0, to = pose.to ?? this.positions.length;
    let n = 0;
    // Room for outstretched arms at both ends of the line (narrower on phones).
    const reach = 0.5 + 0.34 * this.widthFactor;
    for (let i = from; i < to; i++) {
      const p = this.positions[i];
      if (!p) continue;
      this._points[n++].set(p.x - reach, 0, 0.35);
      this._points[n++].set(p.x + reach, 0, 0.35);
      this._points[n++].set(p.x - reach, 1.93, 0);
      this._points[n++].set(p.x + reach, 1.93, 0);
    }
    if (!n) return;
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < n; i++) { minX = Math.min(minX, this._points[i].x); maxX = Math.max(maxX, this._points[i].x); }
    const target = this._goalTarget.set((minX + maxX) / 2, 0.97, 0);

    const dir = this._dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const right = this._right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = this._upv.crossVectors(dir, right);

    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const usableH = Math.max(110, h - top - bottom);
    const ty = tan * usableH / h;
    const tx = tan * (w / h) * (w - side * 2) / w;

    let distance = 0;
    for (let pass = 0; pass < 3; pass++) {
      distance = 1;
      for (let i = 0; i < n; i++) {
        const r = this._rel.subVectors(this._points[i], target);
        const z = r.dot(dir);
        distance = Math.max(distance, z + Math.abs(r.dot(right)) / tx, z + Math.abs(r.dot(up)) / ty);
      }
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) {
        const r = this._rel.subVectors(this._points[i], target);
        const s = r.dot(up) / (distance - r.dot(dir));
        lo = Math.min(lo, s); hi = Math.max(hi, s);
      }
      target.addScaledVector(up, ((lo + hi) / 2) * distance);
    }
    this._goalPos.copy(dir).multiplyScalar(distance * dolly).add(target);

    // Centre the picture in the space left free by the header and the controls.
    const centre = top + usableH / 2;
    this.camera.setViewOffset(w, h, 0, h / 2 - centre, w, h);
  }

  /** Hang the CODE LAB sign in the free band above the name tags. */
  _placeSign() {
    const pose = VIEW_POSE[this.view];
    const { w, h } = this.size, { logo, logoTop } = this.insets;
    const cam = this.camera;
    cam.position.copy(this._goalPos);
    cam.lookAt(this._goalTarget);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const z = -3.2;
    const widthPx = Math.min(w * 0.72, 620, Math.max(logo, 40) * 4.2);
    const centreY = (logoTop ?? 60) + logo / 2;
    const v = this._rel.set(0, 1 - (centreY / h) * 2, 0.5).unproject(cam).sub(cam.position);
    const k = (z - cam.position.z) / v.z;
    this.sign.position.copy(cam.position).addScaledVector(v, k);
    this.sign.position.x = this._goalTarget.x + (pose.yaw ? -Math.tan(pose.yaw) * 3.2 : 0);
    const distance = this.sign.position.distanceTo(cam.position);
    const worldPerPx = 2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / h;
    this.sign.scale.setScalar((widthPx * worldPerPx) / 4);
    this.sign.lookAt(cam.position.x, this.sign.position.y, cam.position.z);

    // Equalizer bars follow the width of the line.
    const total = (this.positions.at(-1)?.x ?? 4) * 2 + 5;
    this._barSpan = total;
    this._placeSignPending = false;
  }

  _camera(dt, clock) {
    const pose = VIEW_POSE[this.view];
    let yaw = pose.yaw, pitch = pose.pitch, dolly = 1;
    if (this.view === 'cinematic') {
      yaw += Math.sin(clock * 0.19) * 0.17;
      pitch += Math.sin(clock * 0.13) * 0.045;
      dolly = 1.015 + Math.sin(clock * 0.23) * 0.015;
    } else if (this.view !== 'front') {
      yaw += Math.sin(clock * 0.21) * 0.025;
    }
    if (this._snap || this._placeSignPending) {
      this._frame(pose.yaw, pose.pitch, 1);
      this._placeSign();
    }
    this._frame(yaw, pitch, dolly);
    const k = this._snap ? 1 : 1 - Math.exp(-dt * 4);
    if (this._snap) this.camera.position.copy(this._goalPos);
    this.camera.position.lerp(this._goalPos, k);
    this._target.lerp(this._goalTarget, k);
    this.camera.lookAt(this._target);
    this._snap = false;
  }

  /* ---------------------------------------------------------------- */

  setTheme(name, instant = false) {
    this.themeName = name === 'light' ? 'light' : 'dark';
    if (instant) this._applyTheme(1);
  }

  _applyTheme(k) {
    const goal = this._targetColors[this.themeName], p = this.palette;
    for (const key in goal) {
      if (goal[key].isColor) p[key].lerp(goal[key], k);
      else p[key] += (goal[key] - p[key]) * k;
    }
    this.hemi.color.copy(p.hemiSky);
    this.hemi.groundColor.copy(p.hemiGround);
    this.hemi.intensity = p.hemi;
    this.key.intensity = p.key;
    this.rimA.color.copy(p.rimA);
    this.rimB.color.copy(p.rimB);
    this.floorMaterial.color.copy(p.floor);
    this.floorMaterial.opacity = this.mirror ? p.floorOpacity : 1;
    this.renderer.toneMappingExposure = p.exposure;
    this.scene.environmentIntensity = p.env;
    this.signMaterial.color.copy(p.sign);
    this.gridUniforms.uStrength.value = p.gridStrength;
  }

  update(dt, clock, features, beat, playing) {
    this._applyTheme(1 - Math.exp(-dt * 4));
    const p = this.palette, pulse = features.pulse, onBeat = playing ? Math.pow(0.5 + 0.5 * Math.cos(beat * Math.PI * 2), 3) : 0;
    const hit = Math.max(pulse, onBeat * 0.8);

    this.bgUniforms.uPulse.value = hit;
    this.gridUniforms.uPulse.value = playing ? 0.4 + 0.6 * hit : 0;
    this.gridUniforms.uBeat.value = Math.max(0, beat);
    this.particleUniforms.uTime.value = clock;
    this.particleUniforms.uPulse.value = hit;
    this.particleUniforms.uOpacity.value = p.particle;
    this.rimA.intensity = p.rim * (0.75 + 0.5 * (playing ? Math.max(0, Math.sin(beat * Math.PI)) : 0.3));
    this.rimB.intensity = p.rim * (0.75 + 0.5 * (playing ? Math.max(0, -Math.sin(beat * Math.PI)) : 0.3));
    this.signMaterial.opacity = 0.82 + 0.18 * hit * p.signGlow;

    for (let i = 0; i < this.beams.length; i++) {
      const beam = this.beams[i], u = beam.material.uniforms;
      beam.rotation.z = Math.sin(clock * (0.5 + i * 0.07) + i * 1.7) * 0.5;
      beam.rotation.x = 0.12 + Math.sin(clock * 0.37 + i) * 0.16;
      u.uColor.value.copy(i % 2 ? p.rimB : p.rimA);
      u.uOpacity.value = p.beam * (0.7 + 0.8 * hit);
    }

    const bars = this.bars, n = bars.count, span = this._barSpan || 14, dummy = this._barDummy;
    for (let i = 0; i < n; i++) {
      const centre = Math.abs(i - (n - 1) / 2) / (n / 2);
      const level = centre < 0.33 ? features.bass : centre < 0.7 ? features.mid : features.high * 1.4;
      const goal = 0.12 + level * (0.55 + 0.5 * Math.abs(Math.sin(i * 2.4 + Math.floor(beat * 2) * 1.3))) * 1.5;
      this._barHeight[i] += (goal - this._barHeight[i]) * Math.min(1, dt * 14);
      dummy.position.set((i / (n - 1) - 0.5) * span, 0, -4.4);
      dummy.scale.set(1, this._barHeight[i], 1);
      dummy.updateMatrix();
      bars.setMatrixAt(i, dummy.matrix);
      bars.setColorAt(i, this._barColor.copy(p.barA).lerp(p.barB, i / n));
    }
    bars.instanceMatrix.needsUpdate = true;
    bars.instanceColor.needsUpdate = true;

    this._camera(dt, clock);
  }

  render(dt) {
    this.renderer.render(this.scene, this.camera);
    // If the device cannot keep up, step the quality down once or twice.
    if (dt > 1 / 34 && dt < 0.25) this._slow += dt;
    else this._slow = Math.max(0, this._slow - dt * 0.5);
    if (this._slow > 3 && this.quality !== 'low') this._degrade();
  }

  _degrade() {
    this._slow = 0;
    this.quality = this.quality === 'high' ? 'medium' : 'low';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].dpr));
    this.renderer.setSize(this.size.w, this.size.h, false);
    this.particleUniforms.uPixel.value = this.renderer.getPixelRatio() * this.size.h / 800;
    this.particles.geometry.setDrawRange(0, QUALITY[this.quality].particles);
    if (this.quality === 'low') {
      if (this.mirror) { this.scene.remove(this.mirror); this.mirror.dispose(); this.mirror = null; }
      this.floorMaterial.opacity = 1;
      this.key.castShadow = false;
    }
  }
}
