import { setPoseGraph, correctMeshes } from "./pgo.js?v=live1";
import { kittiWagon } from "./kitti_wagon.js";
import { mulranCar } from "./mulran_car.js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

// --- Constants & Touch Detection ---
const IS_TOUCH_DEVICE =
  window.matchMedia("(pointer: coarse)").matches ||
  /Android|iPad|iPhone|Tablet|Mobile/i.test(navigator.userAgent);
const MAX_DPR = IS_TOUCH_DEVICE ? 1.25 : 1.5;

const SEM_CLASSES = [
  { id: 0, name: "Road / Ground",        hex: "#7c8490", rgb: [0.486, 0.518, 0.565] },
  { id: 1, name: "Sidewalk / Terrain",   hex: "#d9be92", rgb: [0.851, 0.745, 0.573] },
  { id: 2, name: "Building / Facade",    hex: "#e87d63", rgb: [0.910, 0.490, 0.388] },
  { id: 3, name: "Vegetation / Trees",   hex: "#2ecc8f", rgb: [0.180, 0.800, 0.561] },
  { id: 4, name: "Poles / Streetlights", hex: "#facc15", rgb: [0.980, 0.800, 0.082] },
  { id: 5, name: "Vehicles (Parked)",    hex: "#38bdf8", rgb: [0.220, 0.741, 0.973] },
  { id: 6, name: "Fence / Structures",   hex: "#b97cf5", rgb: [0.725, 0.486, 0.961] },
];

// --- Renderer, Scene, Camera, Controls ---
const wrap = document.getElementById("canvas-wrap");
const renderer = new THREE.WebGLRenderer({
  antialias: !IS_TOUCH_DEVICE,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x0a1019, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
wrap.appendChild(renderer.domElement);

renderer.domElement.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  setStatus("WEBGL LOST — RECOVERING…", "err");
});
renderer.domElement.addEventListener("webglcontextrestored", () => {
  setStatus("READY", "ready");
});

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xdbeeff, 0x334155, 1.28));
const dir1 = new THREE.DirectionalLight(0xfff7e6, 1.45);
dir1.position.set(80, 60, 120);
scene.add(dir1);
const dir2 = new THREE.DirectionalLight(0x7ac2ff, 0.78);
dir2.position.set(-70, -50, 50);
scene.add(dir2);

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.15, 3200);
camera.up.set(0, 0, 1);
camera.position.set(-45, -45, 40);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxDistance = 1400;
controls.minDistance = 1.2;
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

const grid = new THREE.GridHelper(1000, 100, 0x1e293b, 0x111a2c);
grid.rotation.x = Math.PI / 2;
grid.position.z = -1.8;
grid.visible = false;
scene.add(grid);

const sharedPixelRatio = { value: renderer.getPixelRatio() };
const classColorUniform = SEM_CLASSES.map((c) => new THREE.Vector3(...c.rgb));
classColorUniform.push(new THREE.Vector3(0.64, 0.67, 0.71));
const clusterColorUniform = Array.from({ length: 24 }, (_, k) => {
  const c = new THREE.Color().setHSL((k * 0.61803398875) % 1.0, 0.72 + (k % 3) * 0.08, 0.54 + ((k + 1) % 3) * 0.06);
  return new THREE.Vector3(c.r, c.g, c.b);
});
const classMaskUniform = new Float32Array([1, 1, 1, 1, 1, 1, 1, 0]);

// --- Semantic material for corrected world coordinates ---
const meshMaterial = new THREE.ShaderMaterial({
  side: THREE.FrontSide,
  toneMapped: false,
  uniforms: {
    uShadeMode: { value: 0 },
    uTtaMode: { value: 1 },
    uBrightness: { value: 1.08 },
    uMinConf: { value: 0.0 },
    uClipZ: { value: 1e6 },
    uClassColors: { value: classColorUniform },
    uClusterColors: { value: clusterColorUniform },
    uClassMask: { value: classMaskUniform },
    uAsphaltContrast: { value: 0.80 },
  },
  vertexShader: `
    attribute float aSem;
    attribute float aConf;
    attribute float aFeat;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    flat varying float vSem;
    varying float vConf;
    flat varying float vFeat;
    void main() {
      vNormal = normalize(normal);
      vWorldPos = position;
      vSem = aSem;
      vConf = aConf;
      vFeat = aFeat;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform int uShadeMode;
    uniform int uTtaMode;
    uniform float uBrightness;
    uniform float uMinConf;
    uniform float uClipZ;
    uniform vec3 uClassColors[8];
    uniform vec3 uClusterColors[24];
    uniform float uClassMask[8];
    uniform float uAsphaltContrast;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    flat varying float vSem;
    varying float vConf;
    flat varying float vFeat;

    vec3 viridis(float x) {
      x = clamp(x, 0.0, 1.0);
      vec3 c0 = vec3(0.267, 0.005, 0.329);
      vec3 c1 = vec3(0.127, 0.566, 0.551);
      vec3 c2 = vec3(0.993, 0.906, 0.144);
      return x < 0.5 ? mix(c0, c1, x * 2.0) : mix(c1, c2, (x - 0.5) * 2.0);
    }

    void main() {
      if (vWorldPos.z > uClipZ) discard;
      if (vConf < uMinConf) discard;

      int pSem = int(vSem + 0.5);
      int ttaCls = pSem - (pSem / 8) * 8;
      int clusterId = pSem / 8;

      int pFeat = int(vFeat + 0.5);
      int hasFeat = pFeat / 32768;
      int rem15 = pFeat - hasFeat * 32768;
      int rawClsBit = rem15 / 4096;
      int rgb12 = rem15 - rawClsBit * 4096;
      int b4 = rgb12 / 256;
      int rg8 = rgb12 - b4 * 256;
      int g4 = rg8 / 16;
      int r4 = rg8 - g4 * 16;
      int rawCls = (hasFeat > 0) ? rawClsBit : ttaCls;
      int ci = clamp((uTtaMode == 0) ? rawCls : ttaCls, 0, 7);

      if (uShadeMode == 0 && uClassMask[ci] < 0.5) discard;

      vec3 n = normalize(vNormal);
      if (!gl_FrontFacing) n = -n;
      vec3 viewDir = normalize(cameraPosition - vWorldPos);

      vec3 lKey  = normalize(vec3(0.45, 0.35, 0.85));
      vec3 lFill = normalize(vec3(-0.65, -0.45, 0.58));
      vec3 lBack = normalize(vec3(-0.20, 0.75, 0.55));
      float diff1 = max(dot(n, lKey), 0.0);
      float diff2 = max(dot(n, lFill), 0.0);
      float diff3 = max(dot(n, lBack), 0.0);
      float light = (0.50 + 0.28 * diff1 + 0.14 * diff2 + 0.10 * diff3) * uBrightness;
      vec3 halfVec = normalize(lKey + viewDir);
      float spec = pow(max(dot(n, halfVec), 0.0), 28.0) * 0.18;
      float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0) * 0.13;

      vec3 baseCol;
      if (uShadeMode == 0) {
        if (uTtaMode == 2) {
          bool flipped = (hasFeat > 0) && (ttaCls != rawCls);
          baseCol = flipped
            ? mix(uClassColors[ttaCls], vec3(1.0, 0.22, 0.68), 0.52)
            : (uClassColors[ttaCls] * 0.36 + vec3(0.06, 0.08, 0.12));
        } else {
          baseCol = uClassColors[ci];
          if (ci == 0) baseCol *= uAsphaltContrast;
        }
      } else if (uShadeMode == 5) {
        baseCol = (hasFeat > 0) ? (vec3(float(r4), float(g4), float(b4)) / 15.0) : vec3(0.42, 0.46, 0.52);
        light = (0.64 + 0.22 * diff1 + 0.10 * diff2 + 0.06 * diff3) * uBrightness;
      } else if (uShadeMode == 6) {
        baseCol = (clusterId >= 0 && clusterId < 24) ? uClusterColors[clusterId] : vec3(0.42, 0.46, 0.52);
      } else if (uShadeMode == 4) {
        if (vConf >= 0.85)      baseCol = vec3(0.20, 0.88, 0.62);
        else if (vConf >= 0.67) baseCol = vec3(0.28, 0.86, 0.90);
        else if (vConf >= 0.35) baseCol = vec3(0.32, 0.60, 1.00);
        else                    baseCol = vec3(1.00, 0.62, 0.22);
      } else if (uShadeMode == 1) {
        baseCol = viridis((vWorldPos.z + 2.5) / 14.0);
      } else if (uShadeMode == 2) {
        baseCol = 0.5 + 0.5 * n;
        light = (0.76 + 0.24 * diff1) * uBrightness;
      } else {
        baseCol = vec3(0.86, 0.89, 0.92);
      }

      vec3 col = baseCol * light + vec3(spec) + vec3(0.65, 0.85, 1.0) * rim;
      float mx = max(col.r, max(col.g, col.b));
      if (mx > 1.0) col /= (0.55 + 0.45 * mx);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
});

const laneMat = new THREE.ShaderMaterial({
  transparent: true,
  depthTest: true,
  depthWrite: false,
  toneMapped: false,
  uniforms: {
    uClipZ: meshMaterial.uniforms.uClipZ,
    uPixelRatio: sharedPixelRatio,
    uLaneCut: { value: 0.08 },
    uLaneSize: { value: 1.5 },
    uLanePalette: { value: 1 },
  },
  vertexShader: `
    attribute float aScore;
    uniform float uPixelRatio;
    uniform float uLaneSize;
    varying float vScore;
    varying vec3 vWorldPos;
    void main() {
      vec3 wp = position;
      wp.z += 0.08;
      vWorldPos = wp;
      vScore = aScore;
      vec4 mvPos = modelViewMatrix * vec4(wp, 1.0);
      mvPos.z = min(-0.25, mvPos.z + 0.14);
      gl_Position = projectionMatrix * mvPos;
      gl_PointSize = clamp(uLaneSize * uPixelRatio * (340.0 / max(1.0, -mvPos.z)), 2.6 * uPixelRatio, 12.0 * uPixelRatio);
    }
  `,
  fragmentShader: `
    uniform float uClipZ;
    uniform float uLaneCut;
    uniform int uLanePalette;
    varying float vScore;
    varying vec3 vWorldPos;
    void main() {
      if (vWorldPos.z > uClipZ) discard;
      if (vScore < uLaneCut) discard;
      float d = length(gl_PointCoord - vec2(0.5));
      if (d > 0.5) discard;
      float hot = clamp((vScore - uLaneCut) / max(0.08, 1.0 - uLaneCut), 0.0, 1.0);
      vec3 c;
      if (uLanePalette == 2) c = mix(vec3(0.25, 0.92, 1.0), vec3(0.85, 1.0, 1.0), hot);
      else                   c = mix(vec3(1.0, 0.80, 0.22), vec3(1.0, 0.96, 0.65), hot);
      float alpha = smoothstep(0.5, 0.28, d) * (0.84 + 0.16 * hot);
      gl_FragColor = vec4(c, alpha);
    }
  `,
});

// --- Scene Groups & Ego Vehicle Rig ---
const meshGroup = new THREE.Group();
const overlayGroup = new THREE.Group();
const laneGroup = new THREE.Group();
const egoGroup = new THREE.Group();
scene.add(meshGroup, overlayGroup, laneGroup, egoGroup);

let cachedKittiRig = null;
let cachedMulranRig = null;
let activeRigKind = "";

function buildPedestrianRig() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 1.15, 16),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.35, roughness: 0.38 })
  );
  body.rotation.x = Math.PI / 2;
  body.position.z = -0.58;
  g.add(body);
  const puck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.12, 18),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x0ea5e9, emissiveIntensity: 0.45, metalness: 0.5, roughness: 0.25 })
  );
  puck.rotation.x = Math.PI / 2;
  g.add(puck);
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.28, 12),
    new THREE.MeshBasicMaterial({ color: 0x34d399 })
  );
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(0.26, 0, 0.0);
  g.add(nose);
  return g;
}

function setEgoRig(kind) {
  if (activeRigKind === kind) return;
  while (egoGroup.children.length > 0) egoGroup.remove(egoGroup.children[0]);
  activeRigKind = kind;
  if (kind === "kitti") {
    if (!cachedKittiRig) cachedKittiRig = kittiWagon();
    egoGroup.add(cachedKittiRig);
  } else if (kind === "mulran") {
    if (!cachedMulranRig) {
      cachedMulranRig = new THREE.Group();
      cachedMulranRig.position.set(1.7042, -0.021, 1.8047);
      cachedMulranRig.add(mulranCar());
    }
    egoGroup.add(cachedMulranRig);
  } else {
    egoGroup.add(buildPedestrianRig());
  }
}

// --- Native Browser gzip Decompression (zero external libraries!) ---
async function gunzipArrayBuffer(ab) {
  const u8 = new Uint8Array(ab);
  if (u8.length < 2 || u8[0] !== 0x1f || u8[1] !== 0x8b) {
    return ab;
  }
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("gzip");
    const stream = new Response(ab).body.pipeThrough(ds);
    return await new Response(stream).arrayBuffer();
  }
  throw new Error("DecompressionStream('gzip') is not supported in this browser.");
}

// --- UMSH02 Decoder (Uint16 delta XYZ + 2B Octahedral normals + Uint16 delta indexed tris) ---
function decodeUmsh02(ab) {
  const dv = new DataView(ab);
  if (ab.byteLength < 36) throw new Error("UMSH02 truncated header");
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== "UMSH") throw new Error(`Bad UMSH magic: ${magic}`);
  const ver = dv.getUint32(4, true);
  if (ver !== 2) throw new Error(`Unsupported UMSH version: ${ver}`);
  const V = dv.getUint32(8, true);
  const T = dv.getUint32(12, true);
  const flags = dv.getUint32(16, true);
  const hasFeat = (flags & 1) !== 0;
  const minX = dv.getFloat32(20, true);
  const minY = dv.getFloat32(24, true);
  const minZ = dv.getFloat32(28, true);
  const scale = dv.getFloat32(32, true);

  let off = 36;
  const pos = new Float32Array(V * 3);
  let accX = 0, accY = 0, accZ = 0;
  for (let i = 0; i < V; i++) { accX = (accX + dv.getUint16(off, true)) & 0xFFFF; off += 2; pos[i * 3] = minX + accX * scale; }
  for (let i = 0; i < V; i++) { accY = (accY + dv.getUint16(off, true)) & 0xFFFF; off += 2; pos[i * 3 + 1] = minY + accY * scale; }
  for (let i = 0; i < V; i++) { accZ = (accZ + dv.getUint16(off, true)) & 0xFFFF; off += 2; pos[i * 3 + 2] = minZ + accZ * scale; }

  const nxOff = off; off += V;
  const nyOff = off; off += V;
  const norm = new Int8Array(V * 3);
  for (let i = 0; i < V; i++) {
    const ox = dv.getInt8(nxOff + i) / 127.0;
    const oy = dv.getInt8(nyOff + i) / 127.0;
    const nz = 1.0 - Math.abs(ox) - Math.abs(oy);
    let nx = ox, ny = oy;
    if (nz < 0.0) {
      const sx = ox >= 0.0 ? 1.0 : -1.0;
      const sy = oy >= 0.0 ? 1.0 : -1.0;
      nx = (1.0 - Math.abs(oy)) * sx;
      ny = (1.0 - Math.abs(ox)) * sy;
    }
    const invL = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
    norm[i * 3] = Math.max(-127, Math.min(127, Math.round(nx * invL * 127.0)));
    norm[i * 3 + 1] = Math.max(-127, Math.min(127, Math.round(ny * invL * 127.0)));
    norm[i * 3 + 2] = Math.max(-127, Math.min(127, Math.round(nz * invL * 127.0)));
  }

  const sem = new Uint8Array(ab.slice(off, off + V)); off += V;
  const conf = new Uint8Array(ab.slice(off, off + V)); off += V;
  const feat = new Uint16Array(V);
  if (flags & 3) {
    const loOff = off; off += V;
    const hiOff = off; off += V;
    for (let i = 0; i < V; i++) {
      feat[i] = dv.getUint8(loOff + i) | (dv.getUint8(hiOff + i) << 8);
    }
  }

  const idx = new Uint16Array(T * 3);
  let accI = 0;
  for (let i = 0; i < T * 3; i++) {
    accI = (accI + dv.getUint16(off, true)) & 0xFFFF;
    off += 2;
    idx[i] = accI;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geom.setAttribute("normal", new THREE.BufferAttribute(norm, 3, true));
  geom.setAttribute("aSem", new THREE.BufferAttribute(sem, 1, false));
  geom.setAttribute("aConf", new THREE.BufferAttribute(conf, 1, true));
  if (flags & 2) geom.userData.kf = feat;
  geom.setAttribute("aFeat", new THREE.BufferAttribute(hasFeat ? feat : new Uint16Array(V), 1, false));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  geom.computeBoundingSphere();
  return geom;
}

// --- ULAN01 Decoder ---
function decodeUlan01(ab) {
  const dv = new DataView(ab);
  if (ab.byteLength < 28) throw new Error("ULAN01 truncated header");
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== "ULAN") throw new Error(`Bad ULAN magic: ${magic}`);
  const N = dv.getUint32(8, true);
  const minX = dv.getFloat32(12, true);
  const minY = dv.getFloat32(16, true);
  const minZ = dv.getFloat32(20, true);
  const scale = dv.getFloat32(24, true);

  let off = 28;
  const pos = new Float32Array(N * 3);
  let ax = 0, ay = 0, az = 0;
  for (let i = 0; i < N; i++) { ax = (ax + dv.getUint16(off, true)) & 0xFFFF; off += 2; pos[i * 3] = minX + ax * scale; }
  for (let i = 0; i < N; i++) { ay = (ay + dv.getUint16(off, true)) & 0xFFFF; off += 2; pos[i * 3 + 1] = minY + ay * scale; }
  for (let i = 0; i < N; i++) { az = (az + dv.getUint16(off, true)) & 0xFFFF; off += 2; pos[i * 3 + 2] = minZ + az * scale; }
  const score = new Uint8Array(ab.slice(off, off + N));

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geom.setAttribute("aScore", new THREE.BufferAttribute(score, 1, true));
  geom.computeBoundingSphere();
  return geom;
}

// --- State ---
let catalog = [];
let activeAbort = null;
let activeManifest = null;
let activeDatasetId = "";
let loadedMeshes = [];
let laneEnabled = true;
let sceneMinZ = -2.0;
let sceneMaxZ = 14.0;
let zSlicePct = 100;
let camMode = "orbit";
let tourPlaying = false;
let tourSpeed = 1.0;
let tourProgress = 0.0; // 0 .. traj.length - 1
let insideDist = 2.6;
let insideHeight = 1.65;
let topZoomHeight = 120.0;
let userInteracting = false;
const heldKeys = new Set();
const egoPos = new THREE.Vector3();
const egoFwd = new THREE.Vector3(1, 0, 0);
const followAnchor = new THREE.Vector3();
let followYaw = 0;

// --- UI Refs ---
const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");
const topMeta = document.getElementById("top-meta");
const topRatio = document.getElementById("top-ratio");
const dsSubtitle = document.getElementById("ds-subtitle");
const barStream = document.getElementById("bar-stream");
const valStreamPct = document.getElementById("val-stream-pct");
const valStreamMeta = document.getElementById("val-stream-meta");
const mapListEl = document.getElementById("map-list");
const btnTour = document.getElementById("btn-tour");
const slTour = document.getElementById("sl-tour");
const lblTourPos = document.getElementById("lbl-tour-pos");
const laneStatEl = document.getElementById("lane-stat");
const confLegend = document.getElementById("conf-legend");

function setStatus(txt, mode = "ready") {
  statusText.textContent = txt;
  statusDot.className = "pulse-dot" + (mode === "loading" ? " loading" : (mode === "err" ? " err" : ""));
  statusText.style.color = mode === "err" ? "#ef4444" : (mode === "loading" ? "#38bdf8" : "#34d399");
}

function fmtNum(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "k";
  return String(n);
}

let updateDetail = null;
const previews = new Map();

function removePreview(index) {
  const mesh = previews.get(index);
  if (!mesh) return;
  meshGroup.remove(mesh);
  mesh.geometry.dispose();
  previews.delete(index);
}

async function readBinary(url, signal, priority = "auto", progress) {
  const response = await fetch(url + "?v=pgolive1", { signal, priority });
  if (!response.ok) throw new Error(url + " HTTP " + response.status);
  if (progress && response.body) {
    let bytes = 0;
    const meter = new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (!signal.aborted) progress(bytes);
        controller.enqueue(chunk);
      }
    });
    return gunzipArrayBuffer(await new Response(response.body.pipeThrough(meter)).arrayBuffer());
  }
  return gunzipArrayBuffer(await response.arrayBuffer());
}

function setLanes(buffer) {
  const points = new THREE.Points(decodeUlan01(buffer), laneMat);
  points.renderOrder = 3;
  for (const old of [...laneGroup.children]) {
    laneGroup.remove(old);
    old.geometry.dispose();
  }
  laneGroup.visible = laneEnabled;
  laneGroup.add(points);
}

function showOverview(buffer, manifest, withLanes) {
  const view = new DataView(buffer);
  let offset = 0;
  function block() {
    const size = view.getUint32(offset, true);
    offset += 4;
    if (offset + size > buffer.byteLength) throw new Error("Incomplete overview");
    offset += size;
    return size ? buffer.slice(offset - size, offset) : null;
  }
  const geometries = manifest.tiles.map(() => {
    const raw = block();
    return raw ? decodeUmsh02(raw) : null;
  });
  correctMeshes(geometries.filter(g => g?.userData.kf));
  geometries.forEach((geometry, i) => {
    removePreview(i);
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, meshMaterial);
    previews.set(i, mesh);
    meshGroup.add(mesh);
  });
  if (withLanes && manifest.has_lanes) setLanes(block());
}

// Prioritize nearby surfaces in the current frustum. Re-evaluate after every
// request so a camera jump never queues the rest of the old view.
function detailStream(base, manifest, signal, fallback) {
  const { tiles, voxel_size: voxel } = manifest;
  const spheres = tiles.map(t => new THREE.Sphere(new THREE.Vector3(t.cx, t.cy, t.cz), t.rad));
  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const complete = new Set();
  const pending = new Set();
  const retry = new Map();
  const lanes = tiles.length;
  let next = 0;
  let bytes = 0;

  async function load(i) {
    pending.add(i);
    try {
      const file = i === lanes ? manifest.lanes_file : tiles[i].file;
      const raw = await readBinary(base + "/" + file, signal);
      if (signal.aborted) return;
      if (i === lanes) {
        setLanes(raw);
        bytes += manifest.lanes_gz_bytes;
      } else {
        const geometry = decodeUmsh02(raw);
        if (geometry.userData.kf) correctMeshes([geometry]);
        const mesh = new THREE.Mesh(geometry, meshMaterial);
        removePreview(i);
        meshGroup.add(mesh);
        loadedMeshes.push(mesh);
        bytes += tiles[i].gz_bytes;
      }
      complete.add(i);
      retry.delete(i);
    } catch (err) {
      if (signal.aborted) return;
      retry.set(i, performance.now() + 10000);
      console.warn("Detail unavailable, retrying later", err);
    } finally {
      pending.delete(i);
      next = 0;
    }
  }

  return now => {
    if (now < next || signal.aborted) return;
    next = now + 150;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const distance = camera.position.distanceTo(controls.target);
    const close = distance < voxel * 400 || camMode === "inside" || camMode === "follow";
    const queue = [];
    function request(i, rank) {
      if (!complete.has(i) && !pending.has(i) && !(retry.get(i) > now)) queue.push({ i, rank });
    }
    if (meshGroup.visible && (fallback || close)) {
      spheres.forEach((s, i) => {
        const d = s.distanceToPoint(camera.position);
        if (fallback || (d < voxel * 340 && frustum.intersectsSphere(s))) {
          request(i, d + 0.5 * s.center.distanceTo(controls.target));
        }
      });
    }
    if (manifest.has_lanes && laneEnabled && (fallback || close || !meshGroup.visible)) request(lanes, voxel * 220);
    queue.sort((a, b) => a.rank - b.rank);
    for (const { i } of queue) {
      if (pending.size >= 4) break;
      load(i);
    }
    const busy = pending.size > 0;
    if (fallback) {
      const pct = Math.round(100 * loadedMeshes.length / tiles.length);
      barStream.style.width = valStreamPct.textContent = pct + "%";
    }
    const note = retry.size ? "Retrying detail" : busy ? "Adding detail" : "Detail ready";
    const label = bytes || busy || retry.size ? note + " · " + (bytes / 1048576).toFixed(2) + " MB extra" : "Overview ready · zoom for detail";
    if (valStreamMeta.textContent !== label) {
      valStreamMeta.textContent = label;
      setStatus(busy ? "REFINING…" : retry.size ? "PARTIAL" : "READY", busy || retry.size ? "loading" : "ready");
    }
  };
}

// Warm small previews only on fast desktop connections, one map at a time.
async function warmMaps(signal) {
  const net = navigator.connection;
  if (IS_TOUCH_DEVICE || net?.saveData || (net?.effectiveType && net.effectiveType !== "4g")) return;
  for (const d of catalog) {
    if (d.id === activeDatasetId || warmed.has(d.id)) continue;
    await new Promise(resolve => setTimeout(resolve, 350));
    if (signal.aborted || document.hidden || camMode !== "orbit") return;
    try {
      await Promise.all(["manifest.json", "quick-v2.bin"].map(async file => {
        const res = await fetch("./data/" + d.id + "/" + file + "?v=pgolive1", { signal, priority: "low" });
        if (!res.ok) throw new Error("Preview not cached");
        await res.arrayBuffer();
      }));
      warmed.add(d.id);
    } catch { return; }
  }
}
const warmed = new Set();

function clearScene() {
  updateDetail = null;
  for (const index of previews.keys()) removePreview(index);
  dsClsCountsTta.fill(0);
  dsClsCountsRaw.fill(0);
  updateSemanticBarChart();
  for (const m of loadedMeshes) {
    meshGroup.remove(m);
    m.geometry.dispose();
  }
  loadedMeshes = [];
  while (laneGroup.children.length > 0) {
    const ch = laneGroup.children[0];
    laneGroup.remove(ch);
    ch.geometry?.dispose();
  }
  while (overlayGroup.children.length > 0) {
    const ch = overlayGroup.children[0];
    overlayGroup.remove(ch);
    ch.geometry?.dispose();
    ch.material?.dispose();
  }
}

function updateClipZ() {
  if (zSlicePct >= 100) {
    meshMaterial.uniforms.uClipZ.value = 1e6;
    document.getElementById("val-z-slice").textContent = "100% (Off)";
  } else {
    const cutZ = sceneMinZ + (zSlicePct / 100.0) * Math.max(4.0, sceneMaxZ - sceneMinZ);
    meshMaterial.uniforms.uClipZ.value = cutZ;
    document.getElementById("val-z-slice").textContent = `${zSlicePct}% (Z≤${cutZ.toFixed(1)}m)`;
  }
}

const trajectoryWidth = document.getElementById("trajectory-width");
const trajectoryValue = document.getElementById("trajectory-value");
trajectoryWidth.addEventListener("input", () => {
  const width = trajectoryWidth.valueAsNumber;
  trajectoryValue.textContent = width + " px";
  const line = overlayGroup.getObjectByName("trajectory");
  if (line) line.material.linewidth = width;
});

function buildTrajAndLoops(manifest) {
  const tr = manifest.trajectory || [];
  if (tr.length >= 2) {
    const pts = [];
    for (let i = 0; i < tr.length; i++) pts.push(tr[i][0], tr[i][1], tr[i][2] + 0.20);
    const tg = new LineGeometry().setPositions(pts);
    const line = new Line2(tg, new LineMaterial({
      color: 0x00ccff, linewidth: trajectoryWidth.valueAsNumber, worldUnits: false,
      transparent: true, opacity: 0.96, depthWrite: false, toneMapped: false
    }));
    line.name = "trajectory";
    line.renderOrder = 3.5;
    overlayGroup.add(line);
  }
  const arcs = manifest.loop_arcs || [];
  if (arcs.length > 0) {
    const av = [];
    for (let i = 0; i < arcs.length; i++) {
      const [ax, ay, az, bx, by, bz] = arcs[i];
      const span = Math.hypot(bx - ax, by - ay, bz - az);
      const peakH = Math.max(3.5, Math.min(14.0, 3.5 + span * 0.18));
      const segs = 16;
      for (let s = 0; s < segs; s++) {
        const u0 = s / segs, u1 = (s + 1) / segs;
        av.push(ax + (bx - ax) * u0, ay + (by - ay) * u0, az + (bz - az) * u0 + Math.sin(u0 * Math.PI) * peakH + 0.6);
        av.push(ax + (bx - ax) * u1, ay + (by - ay) * u1, az + (bz - az) * u1 + Math.sin(u1 * Math.PI) * peakH + 0.6);
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(av, 3));
    const arcLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.92 }));
    arcLines.renderOrder = 4;
    overlayGroup.add(arcLines);
  }
}

function updateEgoFromTour(snapCam = false) {
  const tr = activeManifest?.trajectory || [];
  if (tr.length === 0) return;
  const maxIdx = tr.length - 1;
  const fIdx = Math.max(0, Math.min(maxIdx, tourProgress));
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(maxIdx, i0 + 1);
  const u = fIdx - i0;
  const p0 = tr[i0], p1 = tr[i1];
  const x = p0[0] + (p1[0] - p0[0]) * u;
  const y = p0[1] + (p1[1] - p0[1]) * u;
  const z = p0[2] + (p1[2] - p0[2]) * u;
  const fx = p0[3] + (p1[3] - p0[3]) * u;
  const fy = p0[4] + (p1[4] - p0[4]) * u;
  const fl = Math.hypot(fx, fy) || 1.0;

  egoPos.set(x, y, z);
  egoFwd.set(fx / fl, fy / fl, 0);
  egoGroup.position.copy(egoPos);
  egoGroup.rotation.set(0, 0, Math.atan2(egoFwd.y, egoFwd.x));

  lblTourPos.textContent = `${i0 + 1} / ${tr.length}`;
  slTour.value = maxIdx > 0 ? String(Math.round((fIdx / maxIdx) * 1000)) : "0";

  if (snapCam) snapCameraToMode(camMode);
}

function fitDefaultCamera(manifest) {
  if (manifest?.default_cam) {
    camera.position.set(...manifest.default_cam.eye);
    controls.target.set(...manifest.default_cam.target);
    if (manifest.ego_rig === "mulran") {
      // Include the entire route and leave room for open side panels.
      const back = camera.position.clone().sub(controls.target).normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, back).normalize();
      const up = new THREE.Vector3().crossVectors(back, right);
      const gutter = Math.max(...[leftPanel, rightPanel].map(panel =>
        panel.classList.contains("collapsed") ? 0 : panel.offsetWidth + 14));
      const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const tx = tangent * camera.aspect * Math.max(0.48, 1 - 2 * gutter / innerWidth) * 0.95;
      const ty = tangent * 0.85;
      // Center the projected route between the two limiting frustum planes.
      function fitAxis(axis, slope) {
        let positive = -Infinity, negative = -Infinity;
        for (const tile of manifest.tiles) {
          const v = new THREE.Vector3(tile.cx, tile.cy, tile.cz).sub(controls.target);
          const depth = v.dot(back) + tile.rad * Math.hypot(1, 1 / slope);
          positive = Math.max(positive, depth + v.dot(axis) / slope);
          negative = Math.max(negative, depth - v.dot(axis) / slope);
        }
        controls.target.addScaledVector(axis, (positive - negative) * slope / 2);
        return (positive + negative) / 2;
      }
      const distance = Math.min(2300, Math.max(fitAxis(right, tx), fitAxis(up, ty)));
      camera.position.copy(controls.target).addScaledVector(back, distance);
      controls.maxDistance = Math.max(1400, distance * 1.1);
    } else {
      controls.maxDistance = 1400;
    }
    controls.update();
  }
}

function snapCameraToMode(mode) {
  if (mode === "orbit") {
    fitDefaultCamera(activeManifest);
    return;
  }
  const tr = activeManifest?.trajectory || [];
  if (tr.length === 0) return;
  if (mode === "follow") {
    followAnchor.set(egoPos.x + egoFwd.x * 6.0, egoPos.y + egoFwd.y * 6.0, egoPos.z + 1.0);
    followYaw = egoGroup.rotation.z;
    controls.target.copy(followAnchor);
    camera.position.set(
      egoPos.x - egoFwd.x * 24.0,
      egoPos.y - egoFwd.y * 24.0,
      egoPos.z + 16.0
    );
  } else if (mode === "inside") {
    insideDist = 2.6;
    insideHeight = 1.65;
    camera.position.set(egoPos.x - egoFwd.x * insideDist, egoPos.y - egoFwd.y * insideDist, egoPos.z + insideHeight);
    controls.target.set(egoPos.x + egoFwd.x * 18.0, egoPos.y + egoFwd.y * 18.0, egoPos.z + 1.2);
  } else if (mode === "top") {
    controls.target.set(egoPos.x, egoPos.y, egoPos.z);
    camera.position.set(egoPos.x, egoPos.y - 0.1, egoPos.z + topZoomHeight);
  }
}

function setCamMode(mode, snap = true) {
  camMode = mode;
  document.querySelectorAll("#cam-row .chip").forEach((x) => x.classList.toggle("active", x.dataset.cam === mode));
  if (snap) snapCameraToMode(mode);
}

function syncFeatureButtons(hasFeat) {
  document.getElementById("btn-shade-pca").disabled = !hasFeat;
  document.getElementById("btn-shade-clu").disabled = !hasFeat;
  document.querySelectorAll("#tta-row .chip").forEach((b) => { b.disabled = !hasFeat && Number(b.dataset.tta) !== 1; });
  if (!hasFeat && (meshMaterial.uniforms.uShadeMode.value === 5 || meshMaterial.uniforms.uShadeMode.value === 6)) {
    meshMaterial.uniforms.uShadeMode.value = 0;
    document.querySelectorAll("#shade-row .chip").forEach((x) => x.classList.toggle("active", Number(x.dataset.shade) === 0));
  }
}

function highlightActiveMapCard() {
  mapListEl.querySelectorAll(".map-card").forEach((c) => {
    c.classList.toggle("active", c.dataset.id === activeDatasetId);
  });
}

async function loadDataset(dsId) {
  if (activeAbort) activeAbort.abort();
  const abort = new AbortController();
  activeAbort = abort;
  activeDatasetId = dsId;
  activeManifest = null;
  tourPlaying = false;
  tourProgress = 0;
  btnTour.textContent = "▶ Tour Drive";
  highlightActiveMapCard();
  clearScene();
  setStatus("FETCHING MANIFEST…", "loading");
  barStream.style.width = "0%";
  valStreamPct.textContent = "0%";
  valStreamMeta.textContent = `Opening data/${dsId}/manifest.json …`;


  try {
    const base = `./data/${dsId}`;
    const preview = readBinary(base + "/quick-v2.bin", abort.signal, "high").catch(err => {
      if (!abort.signal.aborted) console.warn("Preview unavailable", err);
      return null;
    });
    const res = await fetch(`${base}/manifest.json?v=pgolive1`, { signal: abort.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const manifest = await res.json();
    if (abort.signal.aborted) return;

    setPoseGraph(manifest.pgo_table);
    activeManifest = manifest;
    setMeshVisible(meshGroup.visible || !manifest.has_lanes);
    const st = manifest.stats;
    dsSubtitle.textContent = manifest.subtitle;
    sceneMinZ = manifest.bounds.min[2];
    sceneMaxZ = manifest.bounds.max[2];
    updateClipZ();
    setEgoRig(manifest.ego_rig || "pedestrian");
    syncFeatureButtons(!!manifest.has_feat);
    meshMaterial.uniforms.uAsphaltContrast.value = laneEnabled && manifest.has_lanes ? 0.78 : 1.0;

    document.getElementById("stat-gz").textContent = `${st.gz_total_mb.toFixed(1)} MB`;
    document.getElementById("stat-ratio").textContent = `${st.compression_ratio.toFixed(1)}×`;
    document.getElementById("stat-tris").textContent = fmtNum(st.num_tris);
    document.getElementById("stat-raw").textContent = `${st.raw_vbo_mb.toFixed(1)} MB`;
    document.getElementById("stat-verts").textContent = fmtNum(st.num_verts);
    document.getElementById("stat-tiles").textContent = `${st.num_tiles} · ${manifest.voxel_size.toFixed(2)}m`;
    document.getElementById("stat-loops").textContent = `${st.num_loops} loops · ${fmtNum(st.lane_pts)}`;
    topMeta.textContent = `${manifest.title} · ${manifest.sensor}`;

    laneStatEl.textContent = manifest.has_lanes ? `${fmtNum(st.lane_pts)} pts` : "No intensity";

    buildTrajAndLoops(manifest);
    fitDefaultCamera(manifest);
    setCamMode("orbit", false);
    updateEgoFromTour(false);

    const info = catalog.find(d => d.id === dsId).overview;
    dsClsCountsTta.set(info.counts[0]);
    dsClsCountsRaw.set(info.counts[1]);
    updateSemanticBarChart();
    const total = info.quick + info.size;
    topRatio.textContent = (total / 1048576).toFixed(1) + " MB overview";
    let received = 0;
    function progress(bytes) {
      received = Math.max(received, bytes);
      const pct = Math.min(99, Math.round(100 * received / total));
      barStream.style.width = valStreamPct.textContent = pct + "%";
    }
    setStatus("STREAMING…", "loading");
    valStreamMeta.textContent = "Loading overview…";
    let settled = false;
    const firstView = preview.then(buffer => {
      if (!buffer || settled || abort.signal.aborted) return;
      showOverview(buffer, manifest, false);
      progress(info.quick);
      setStatus("REFINING…", "loading");
    }).catch(err => console.warn("Skipping damaged preview", err));
    await Promise.race([firstView, new Promise(resolve => setTimeout(resolve, 1200))]);
    if (abort.signal.aborted) return;
    let fallback = false;
    try {
      const buffer = await readBinary(base + "/overview-v2.bin", abort.signal, "high",
        bytes => progress(info.quick + bytes));
      if (abort.signal.aborted) return;
      showOverview(buffer, manifest, true);
    } catch (err) {
      if (abort.signal.aborted) return;
      console.warn("Falling back to original tiles", err);
      fallback = true;
      await firstView;
      if (abort.signal.aborted) return;
    }
    settled = true;
    updateDetail = detailStream(base, manifest, abort.signal, fallback);
    if (!fallback) {
      barStream.style.width = valStreamPct.textContent = "100%";
      setStatus("READY", "ready");
      warmMaps(abort.signal);
    }
  } catch (err) {
    if (abort.signal.aborted) return;
    abort.abort();
    console.error(err);
    setStatus("LOAD ERROR", "err");
    valStreamMeta.textContent = `Error: ${err.message}`;
  }
}

// --- Build Semantic Legend + 100% Stacked Occupancy Bar Chart ---
const legendEl = document.getElementById("semantic-legend");
const semStackBarEl = document.getElementById("sem-stack-bar");
const dsClsCountsTta = new Float64Array(7);
const dsClsCountsRaw = new Float64Array(7);
const legPctEls = [];
const legBarEls = [];
const semStackSegEls = [];

if (semStackBarEl) {
  SEM_CLASSES.forEach((c) => {
    const seg = document.createElement("div");
    seg.className = "sem-stack-seg";
    seg.style.width = "0%";
    seg.style.background = c.hex;
    seg.title = `${c.name}: 0.0%`;
    semStackBarEl.appendChild(seg);
    semStackSegEls.push(seg);
  });
}

function updateSemanticBarChart() {
  const arr = (meshMaterial.uniforms.uTtaMode.value === 0) ? dsClsCountsRaw : dsClsCountsTta;
  let tot = 0;
  for (let i = 0; i < 7; i++) tot += arr[i];
  for (let i = 0; i < 7; i++) {
    const p = tot > 0 ? (arr[i] * 100.0) / tot : 0.0;
    if (legPctEls[i]) legPctEls[i].textContent = `${p.toFixed(1)}%`;
    if (legBarEls[i]) legBarEls[i].style.width = `${p.toFixed(1)}%`;
    if (semStackSegEls[i]) {
      semStackSegEls[i].style.width = `${p.toFixed(2)}%`;
      semStackSegEls[i].title = `${SEM_CLASSES[i].name}: ${p.toFixed(1)}%`;
    }
  }
}

SEM_CLASSES.forEach((c, i) => {
  const item = document.createElement("div");
  item.className = "leg-item";
  item.innerHTML = `
    <div class="leg-top">
      <div class="leg-left"><span class="swatch" style="background:${c.hex}"></span><span>${c.name}</span></div>
      <span class="mono" style="font-size:10.4px;color:#cbd5e1" id="leg-pct-${c.id}">0.0%</span>
    </div>
    <div class="leg-bar-track"><div class="leg-bar-fill" id="leg-bar-${c.id}" style="width:0%;background:${c.hex}"></div></div>
  `;
  item.addEventListener("click", () => {
    const next = classMaskUniform[c.id] > 0.5 ? 0.0 : 1.0;
    classMaskUniform[c.id] = next;
    item.classList.toggle("dim", next < 0.5);
  });
  legendEl.appendChild(item);
  legPctEls[i] = document.getElementById(`leg-pct-${c.id}`);
  legBarEls[i] = document.getElementById(`leg-bar-${c.id}`);
});

// --- CloudCompare Double-Click / Touch Double-Tap Surface Pivot Picker ---
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const pivotTarget = new THREE.Vector3();
let pivotGlide = false;
let pivotPulseAge = 99.0;
const pivotMarker = new THREE.Group();
pivotMarker.visible = false;
pivotMarker.renderOrder = 25;
{
  const rMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 0.9, 32),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false })
  );
  rMesh.name = "ring";
  pivotMarker.add(rMesh);
  const ag = new THREE.BufferGeometry();
  const s = 1.3;
  ag.setAttribute("position", new THREE.Float32BufferAttribute([-s,0,0,s,0,0, 0,-s,0,0,s,0, 0,0,-s,0,0,s], 3));
  ag.setAttribute("color", new THREE.Float32BufferAttribute([1,.3,.3,1,.3,.3, .2,1,.5,.2,1,.5, .2,.8,1,.2,.8,1], 3));
  pivotMarker.add(new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false })));
}
scene.add(pivotMarker);

function pickLanePoint(ray) {
  if (!laneEnabled || !laneGroup.visible || laneGroup.children.length === 0) return null;
  const ptsObj = laneGroup.children[0];
  const posAttr = ptsObj?.geometry?.attributes?.position;
  const scAttr = ptsObj?.geometry?.attributes?.aScore;
  if (!posAttr || !scAttr) return null;
  const pos = posAttr.array;
  const sc = scAttr.array;
  const n = posAttr.count;
  const laneCutByte = Math.round(laneMat.uniforms.uLaneCut.value * 255.0);
  const clipZ = meshMaterial.uniforms.uClipZ.value;
  const ox = ray.origin.x, oy = ray.origin.y, oz = ray.origin.z;
  const dx = ray.direction.x, dy = ray.direction.y, dz = ray.direction.z;
  const step = n > 300000 ? 2 : 1;
  let bestAng = 0.032;
  let bestDist = Infinity;
  let hx = 0, hy = 0, hz = 0;
  for (let i = 0; i < n; i += step) {
    if (sc[i] < laneCutByte) continue;
    const px = pos[i * 3];
    const py = pos[i * 3 + 1];
    const pz = pos[i * 3 + 2] + 0.08;
    if (pz > clipZ) continue;
    const vx = px - ox, vy = py - oy, vz = pz - oz;
    const proj = vx * dx + vy * dy + vz * dz;
    if (proj <= 0.2) continue;
    const cx = vx - dx * proj, cy = vy - dy * proj, cz = vz - dz * proj;
    const ang = Math.hypot(cx, cy, cz) / proj;
    if (ang < bestAng || (ang < bestAng * 1.15 && proj < bestDist)) {
      bestAng = ang;
      bestDist = proj;
      hx = px; hy = py; hz = pz;
    }
  }
  return Number.isFinite(bestDist) ? { point: new THREE.Vector3(hx, hy, hz), dist: bestDist } : null;
}

function applyPivotAt(cx, cy) {
  const rect = renderer.domElement.getBoundingClientRect();
  _ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
  _ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
  _raycaster.setFromCamera(_ndc, camera);
  const hits = meshGroup.visible ? _raycaster.intersectObjects(meshGroup.children, false) : [];
  const meshHit = hits.length > 0 ? hits[0] : null;
  const laneHit = pickLanePoint(_raycaster.ray);
  let chosen = null;
  if (laneHit && (!meshHit || laneHit.dist <= meshHit.distance + 0.35)) {
    chosen = laneHit.point;
  } else if (meshHit) {
    chosen = meshHit.point;
  }
  if (!chosen) return;
  if (camMode !== "orbit") setCamMode("orbit", false);
  pivotTarget.copy(chosen);
  pivotGlide = true;
  pivotPulseAge = 0;
  pivotMarker.position.copy(pivotTarget);
  pivotMarker.visible = true;
}
renderer.domElement.addEventListener("dblclick", (e) => applyPivotAt(e.clientX, e.clientY));
let _lastTapMs = 0, _lastTapX = 0, _lastTapY = 0;
renderer.domElement.addEventListener("pointerup", (e) => {
  if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
  const now = performance.now();
  if (now - _lastTapMs > 40 && now - _lastTapMs < 320 && Math.hypot(e.clientX - _lastTapX, e.clientY - _lastTapY) < 28) {
    _lastTapMs = 0;
    applyPivotAt(e.clientX, e.clientY);
  } else {
    _lastTapMs = now; _lastTapX = e.clientX; _lastTapY = e.clientY;
  }
});

controls.addEventListener("start", () => { userInteracting = true; pivotGlide = false; });
controls.addEventListener("end", () => { userInteracting = false; });
renderer.domElement.addEventListener("wheel", (e) => {
  if (camMode === "inside") {
    const f = e.deltaY > 0 ? 1.12 : 0.89;
    insideDist = Math.max(0.25, Math.min(35.0, insideDist * f));
    insideHeight = Math.max(0.85, Math.min(18.0, 1.35 + insideDist * 0.24));
  } else if (camMode === "top") {
    topZoomHeight = Math.max(12.0, Math.min(600.0, topZoomHeight * (e.deltaY > 0 ? 1.12 : 0.89)));
  }
}, { passive: true });
let _pinchD = 0;
renderer.domElement.addEventListener("touchstart", (e) => {
  _pinchD = e.touches.length === 2 ? Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY) : 0;
}, { passive: true });
renderer.domElement.addEventListener("touchmove", (e) => {
  if (e.touches.length === 2 && _pinchD > 1.0) {
    const nd = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const ratio = _pinchD / Math.max(1.0, nd);
    _pinchD = nd;
    if (camMode === "inside") {
      insideDist = Math.max(0.25, Math.min(35.0, insideDist * ratio));
      insideHeight = Math.max(0.85, Math.min(18.0, 1.35 + insideDist * 0.24));
    } else if (camMode === "top") {
      topZoomHeight = Math.max(12.0, Math.min(600.0, topZoomHeight * ratio));
    }
  }
}, { passive: true });

// --- Controls Wiring ---
btnTour.addEventListener("click", () => {
  tourPlaying = !tourPlaying;
  btnTour.textContent = tourPlaying ? "⏸ Pause Tour" : "▶ Tour Drive";
  if (tourPlaying && camMode === "orbit") setCamMode("follow", true);
});
document.getElementById("btn-reset-view").addEventListener("click", () => setCamMode("orbit", true));
slTour.addEventListener("input", (e) => {
  const tr = activeManifest?.trajectory || [];
  if (tr.length < 2) return;
  tourProgress = (Number(e.target.value) / 1000.0) * (tr.length - 1);
  updateEgoFromTour(false);
});
document.getElementById("speed-row").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  tourSpeed = Number(b.dataset.speed);
  document.querySelectorAll("#speed-row .chip").forEach((x) => x.classList.toggle("active", x === b));
});
document.getElementById("cam-row").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (b) setCamMode(b.dataset.cam, true);
});
document.getElementById("shade-row").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b || b.disabled) return;
  const sm = Number(b.dataset.shade);
  meshMaterial.uniforms.uShadeMode.value = sm;
  confLegend.style.display = sm === 4 ? "grid" : "none";
  document.querySelectorAll("#shade-row .chip").forEach((x) => x.classList.toggle("active", x === b));
});
document.getElementById("tta-row").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b || b.disabled) return;
  meshMaterial.uniforms.uTtaMode.value = Number(b.dataset.tta);
  if (meshMaterial.uniforms.uShadeMode.value !== 0) {
    meshMaterial.uniforms.uShadeMode.value = 0;
    confLegend.style.display = "none";
    document.querySelectorAll("#shade-row .chip").forEach((x) => x.classList.toggle("active", Number(x.dataset.shade) === 0));
  }
  document.querySelectorAll("#tta-row .chip").forEach((x) => x.classList.toggle("active", x === b));
  updateSemanticBarChart();
});
const meshButton = document.getElementById("btn-mesh");
function setMeshVisible(visible) {
  meshGroup.visible = visible;
  meshButton.textContent = visible ? "Mesh ON" : "Mesh OFF";
  meshButton.setAttribute("aria-pressed", String(visible));
  if (!visible && activeManifest?.has_lanes && !laneEnabled) {
    document.querySelector('#lane-row [data-lane="1"]').click();
  }
  pivotMarker.visible = false;
  syncOverlays();
}
function syncOverlays() {
  const show = meshGroup.visible || !activeManifest?.has_lanes;
  overlayGroup.visible = show && document.getElementById("chk-traj").checked;
  egoGroup.visible = show && document.getElementById("chk-ego").checked;
  grid.visible = show && document.getElementById("chk-grid").checked;
}
meshButton.addEventListener("click", () => setMeshVisible(!meshGroup.visible));
document.getElementById("lane-row").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  if (b.dataset.lane !== undefined) {
    laneEnabled = b.dataset.lane === "1";
    if (!laneEnabled && !meshGroup.visible) setMeshVisible(true);
    laneGroup.visible = laneEnabled;
    meshMaterial.uniforms.uAsphaltContrast.value = (laneEnabled && activeManifest?.has_lanes) ? 0.78 : 1.0;
    document.querySelectorAll("#lane-row [data-lane]").forEach((x) => x.classList.toggle("active", x === b));
  } else if (b.dataset.lanepal !== undefined) {
    laneMat.uniforms.uLanePalette.value = Number(b.dataset.lanepal);
    document.querySelectorAll("#lane-row [data-lanepal]").forEach((x) => x.classList.toggle("active", x === b));
  }
});
document.getElementById("sl-lane-cut").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  laneMat.uniforms.uLaneCut.value = v / 100.0;
  document.getElementById("lbl-lane-cut").textContent = String(v);
});
document.getElementById("sl-lane-size").addEventListener("input", (e) => {
  const v = Number(e.target.value) / 10.0;
  laneMat.uniforms.uLaneSize.value = v;
  document.getElementById("lbl-lane-size").textContent = `${v.toFixed(1)}×`;
});
document.getElementById("rng-min-conf").addEventListener("input", (e) => {
  const pct = Number(e.target.value);
  meshMaterial.uniforms.uMinConf.value = pct / 100.0;
  document.getElementById("val-min-conf").textContent = pct === 0 ? "0% (All)" : `≥${pct}%`;
});
document.getElementById("rng-z-slice").addEventListener("input", (e) => {
  zSlicePct = Number(e.target.value);
  updateClipZ();
});
document.getElementById("rng-bright").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  meshMaterial.uniforms.uBrightness.value = v;
  document.getElementById("val-bright").textContent = `${v.toFixed(2)}×`;
});
document.getElementById("chk-cutaway").addEventListener("change", (e) => {
  meshMaterial.side = e.target.checked ? THREE.FrontSide : THREE.DoubleSide;
  meshMaterial.needsUpdate = true;
});
for (const id of ["chk-traj", "chk-ego", "chk-grid"]) {
  document.getElementById(id).addEventListener("change", syncOverlays);
}

// Drawers + Fullscreen
const leftPanel = document.getElementById("left-panel");
const rightPanel = document.getElementById("right-panel");
const btnLeft = document.getElementById("btn-toggle-left");
const btnRight = document.getElementById("btn-toggle-right");
function setDrawer(panel, btn, open) {
  panel.classList.toggle("collapsed", !open);
  btn.classList.toggle("active", open);
}
btnLeft.addEventListener("click", () => setDrawer(leftPanel, btnLeft, leftPanel.classList.contains("collapsed")));
btnRight.addEventListener("click", () => setDrawer(rightPanel, btnRight, rightPanel.classList.contains("collapsed")));
if (IS_TOUCH_DEVICE || window.innerWidth <= 1180) {
  setDrawer(rightPanel, btnRight, false);
  if (window.innerWidth <= 900) setDrawer(leftPanel, btnLeft, false);
  const hint = document.querySelector(".controls-hint");
  if (hint && IS_TOUCH_DEVICE) hint.textContent = "Double-Tap: Pivot · 1-Finger: Orbit · 2-Finger: Zoom/Pan";
}
document.getElementById("btn-fullscreen").addEventListener("click", () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
});

window.addEventListener("keydown", (e) => {
  if (e.code === "KeyM" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.isContentEditable) {
    if (!e.repeat) meshButton.click();
    return;
  }
  if (e.target.matches("input,button,select,textarea")) return;
  const k = e.key.toLowerCase();
  if (e.code === "Space") {
    e.preventDefault();
    btnTour.click();
  } else if (k === "c") {
    const chk = document.getElementById("chk-cutaway");
    chk.checked = !chk.checked;
    meshMaterial.side = chk.checked ? THREE.FrontSide : THREE.DoubleSide;
    meshMaterial.needsUpdate = true;
  } else if ("wasdqe".includes(k)) {
    heldKeys.add(k);
    if (camMode !== "orbit") setCamMode("orbit", false);
  }
});
window.addEventListener("keyup", (e) => heldKeys.delete(e.key.toLowerCase()));
window.addEventListener("resize", () => {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  renderer.setPixelRatio(dpr);
  sharedPixelRatio.value = dpr;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Render Loop ---
let prevT = performance.now();
let emaFps = 60.0;
let fpsHudT = 0;
const _flyF = new THREE.Vector3(), _flyR = new THREE.Vector3(), _flyD = new THREE.Vector3();
const _desEye = new THREE.Vector3(), _desTgt = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const rawDt = Math.max(0.001, (now - prevT) * 0.001);
  const dt = Math.min(0.05, rawDt);
  prevT = now;

  emaFps = emaFps * 0.9 + Math.min(120, 1 / rawDt) * 0.1;
  if (now - fpsHudT > 400) {
    fpsHudT = now;
    document.getElementById("stat-fps").textContent = `${emaFps.toFixed(0)} FPS (${meshGroup.children.length} tiles)`;
  }

  if (tourPlaying && activeManifest?.trajectory?.length > 1) {
    tourProgress += dt * 7.5 * tourSpeed;
    const maxI = activeManifest.trajectory.length - 1;
    if (tourProgress >= maxI) tourProgress = 0;
    updateEgoFromTour(false);
  }

  if (pivotGlide) {
    controls.target.lerp(pivotTarget, 1.0 - Math.exp(-18.0 * dt));
    if (controls.target.distanceToSquared(pivotTarget) < 1e-4) {
      controls.target.copy(pivotTarget);
      pivotGlide = false;
    }
  }
  if (pivotMarker.visible) {
    pivotPulseAge += dt;
    const s = Math.max(2.0, camera.position.distanceTo(controls.target)) * 0.015;
    pivotMarker.scale.set(s, s, s);
    pivotMarker.getObjectByName("ring")?.quaternion.copy(camera.quaternion);
    if (pivotPulseAge > 2.4 && !userInteracting) pivotMarker.visible = false;
  }

  if (heldKeys.size > 0) {
    camera.getWorldDirection(_flyF);
    _flyR.crossVectors(_flyF, camera.up).normalize();
    _flyD.set(0, 0, 0);
    const spd = 34.0 * dt;
    if (heldKeys.has("w")) _flyD.addScaledVector(_flyF, spd);
    if (heldKeys.has("s")) _flyD.addScaledVector(_flyF, -spd);
    if (heldKeys.has("d")) _flyD.addScaledVector(_flyR, spd);
    if (heldKeys.has("a")) _flyD.addScaledVector(_flyR, -spd);
    if (heldKeys.has("e")) _flyD.z += spd;
    if (heldKeys.has("q")) _flyD.z -= spd;
    camera.position.add(_flyD);
    controls.target.add(_flyD);
  } else if (activeManifest?.trajectory?.length > 0) {
    if (camMode === "follow") {
      _desTgt.set(egoPos.x + egoFwd.x * 6.0, egoPos.y + egoFwd.y * 6.0, egoPos.z + 1.0);
      // Carry the user's orbit and pan in the vehicle frame, including across ±pi.
      const blend = 1 - Math.exp(-9 * dt);
      const delta = egoGroup.rotation.z - followYaw;
      const turn = Math.atan2(Math.sin(delta), Math.cos(delta)) * blend;
      followYaw += turn;
      controls.target.sub(followAnchor).applyAxisAngle(camera.up, turn);
      camera.position.sub(followAnchor).applyAxisAngle(camera.up, turn);
      followAnchor.lerp(_desTgt, blend);
      controls.target.add(followAnchor);
      camera.position.add(followAnchor);
    } else if (camMode === "inside" && !userInteracting) {
      const a = 1.0 - Math.exp(-10.0 * dt);
      _desEye.set(egoPos.x - egoFwd.x * insideDist, egoPos.y - egoFwd.y * insideDist, egoPos.z + insideHeight);
      _desTgt.set(egoPos.x + egoFwd.x * 18.0, egoPos.y + egoFwd.y * 18.0, egoPos.z + 1.2);
      camera.position.lerp(_desEye, a);
      controls.target.lerp(_desTgt, a);
    } else if (camMode === "top" && !userInteracting) {
      const a = 1.0 - Math.exp(-7.5 * dt);
      _desTgt.set(egoPos.x, egoPos.y, egoPos.z);
      _desEye.set(egoPos.x, egoPos.y - 0.1, egoPos.z + topZoomHeight);
      controls.target.lerp(_desTgt, a);
      camera.position.lerp(_desEye, a);
    }
  }

  controls.update();
  updateDetail?.(now);
  renderer.render(scene, camera);
}

// --- Boot: Load Catalog & Auto-Open First Map ---
async function boot() {
  try {
    const r = await fetch("./data/catalog.json?v=pgolive1");
    const cat = await r.json();
    catalog = cat.datasets || [];
    mapListEl.innerHTML = "";
    catalog.forEach((d) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "map-card";
      btn.dataset.id = d.id;
      const badges = [];
      if (d.stats.num_loops > 0) badges.push(`<span class="mini-badge">${d.stats.num_loops} Loops</span>`);
      if (d.has_lanes) badges.push(`<span class="mini-badge lane">HD Lanes</span>`);
      if (d.has_feat) badges.push(`<span class="mini-badge feat">PCA/TTA</span>`);
      btn.innerHTML = `
        <div class="map-head">
          <span class="map-title">${d.title}</span>
          <span class="map-gz mono">${((d.overview.size + d.overview.quick) / 1048576).toFixed(1)} MB</span>
        </div>
        <div class="map-meta">
          <span>${fmtNum(d.stats.num_tris)} tris · ${d.stats.compression_ratio.toFixed(0)}×</span>
          ${badges.join("")}
        </div>
      `;
      // Warm only the small overview on desktop hover, never the full tiles.
      let warmTimer;
      btn.addEventListener("pointerenter", e => {
        if (warmed.has(d.id) || e.pointerType !== "mouse" || d.id === activeDatasetId || navigator.connection?.saveData) return;
        warmTimer = setTimeout(() => {
          for (const file of ["manifest.json", "quick-v2.bin"]) {
            fetch(`./data/${d.id}/${file}?v=pgolive1`, { priority: "low" })
              .then(response => response.arrayBuffer()).catch(() => {});
          }
        }, 100);
      });
      btn.addEventListener("pointerleave", () => clearTimeout(warmTimer));
      btn.addEventListener("click", () => {
        clearTimeout(warmTimer);
        if (d.id !== activeDatasetId || activeAbort?.signal.aborted) loadDataset(d.id);
      });
      mapListEl.appendChild(btn);
    });
    if (catalog.length > 0) {
      const params = new URLSearchParams(location.search);
      const want = params.get("map");
      const pick = catalog.find((x) => x.id === want) ? want : catalog[0].id;
      await loadDataset(pick);
    }
  } catch (err) {
    console.error(err);
    setStatus("CATALOG ERROR", "err");
    valStreamMeta.textContent = err.message;
  }
}

boot();
animate();
