/* 마법사 체스 3D — Three.js 고딕 성당 체스 + 브라우저 체스 AI + Gemini 해설(BYOK)
 * 체스 규칙과 AI(engine.js)는 전부 브라우저에서 돌고, Gemini는 해설·조언만 맡습니다. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as E from "./engine.js";

const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const API = "https://generativelanguage.googleapis.com/v1beta/models/";
const state = {
  lang: qs.get("lang") || localStorage.getItem("wc.lang") || "ko",
  key: localStorage.getItem("wc.key") || "",
  model: localStorage.getItem("wc.model") || "gemini-2.5-flash",
  level: +(localStorage.getItem("wc.level") || 2),
  side: localStorage.getItem("wc.side") || "w",
  autoCm: localStorage.getItem("wc.autoCm") !== "0",
  game: new E.Game(),
  sel: -1, busy: false, over: null, comments: [], hint: null, evalCp: 0, gen: 0,
};
const t = (k) => I18N[state.lang][k] ?? k;
const esc = (s = "") => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function toast(msg) { const el = $("#toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove("on"), 2600); }
const GLYPH = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙", k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const pname = (p) => I18N[state.lang].pieces[p.toUpperCase()];
function josa(w, pair) { // 한국어 조사: 받침 없으면 앞, 있으면 뒤 ("가/이", "를/을", "로/으로")
  w = String(w); const s = w.replace(/[+#!?]+$/, ""), c = s.slice(-1).charCodeAt(0);
  const jong = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : /[013678]$/.test(s) ? 1 : 0;
  const [a, b] = pair.split("/");
  if (pair === "로/으로") return w + (jong && jong !== 8 ? b : a);
  return w + (jong ? b : a);
}

/* =========================================================
 * 1. 렌더러 · 카메라 · 조명
 * ========================================================= */
const canvas = $("#c"), stage = $("#stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0814);
scene.fog = new THREE.FogExp2(0x0d0a1c, 0.028);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.3, 0);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 7; controls.maxDistance = 24; controls.maxPolarAngle = Math.PI * 0.46; controls.enablePan = false;
const camHome = (side) => camera.position.set(0, 10.5, side === "w" ? 10.5 : -10.5);
camHome(state.side);

scene.add(new THREE.HemisphereLight(0x8b7fd0, 0x2a1d12, 0.55));
const moon = new THREE.DirectionalLight(0xbfc8ff, 1.6);
moon.position.set(-9, 16, 6); moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 40 });
moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.02;
scene.add(moon);
const warm = new THREE.DirectionalLight(0xffb36b, 0.5); warm.position.set(8, 6, -6); scene.add(warm);

/* =========================================================
 * 2. 절차적 돌 텍스처 (캔버스 노이즈)
 * ========================================================= */
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }
function valueNoise(size, cells, seed) {
  const r = rng(seed), g = Array.from({ length: (cells + 1) * (cells + 1) }, r);
  const at = (x, y) => g[(y % cells) * (cells + 1) + (x % cells)];
  return (u, v) => {
    const x = u * cells, y = v * cells, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
function fbmFn(seed) { const os = [4, 8, 16, 32, 64].map((c, i) => valueNoise(0, c, seed + i * 31)); return (u, v) => os.reduce((s, n, i) => s + n(u, v) / 2 ** (i + 1), 0); }
function stoneCanvas(size, seed, paint) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(size, size), f = fbmFn(seed);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b] = paint(f(x / size, y / size), x / size, y / size), i = (y * size + x) * 4;
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); return cv;
}
const tex = (cv, rep = 1) => { const t2 = new THREE.CanvasTexture(cv); t2.wrapS = t2.wrapT = THREE.RepeatWrapping; t2.repeat.set(rep, rep); t2.colorSpace = THREE.SRGBColorSpace; t2.anisotropy = 4; return t2; };
const marbleCv = stoneCanvas(256, 11, (n, u, v) => { const vein = Math.abs(Math.sin((u * 3 + v * 5 + n * 6) * Math.PI)); const k = 0.82 + n * 0.22 - (vein < 0.08 ? 0.22 * (1 - vein / 0.08) : 0); return [236 * k, 226 * k, 205 * k]; });
const basaltCv = stoneCanvas(256, 23, (n, u, v) => { const vein = Math.abs(Math.sin((u * 4 - v * 3 + n * 7) * Math.PI)); const k = 0.6 + n * 0.55 + (vein < 0.05 ? 0.5 : 0); return [52 * k, 44 * k, 70 * k]; });
const greyCv = stoneCanvas(256, 37, (n) => { const k = 0.55 + n * 0.6; return [120 * k, 112 * k, 118 * k]; });
const MAT = {
  w: new THREE.MeshStandardMaterial({ map: tex(marbleCv), bumpMap: tex(marbleCv), bumpScale: 0.6, roughness: 0.42, metalness: 0.02 }),
  b: new THREE.MeshStandardMaterial({ map: tex(basaltCv), bumpMap: tex(basaltCv), bumpScale: 0.8, roughness: 0.3, metalness: 0.12 }),
  stone: new THREE.MeshStandardMaterial({ map: tex(greyCv, 2), bumpMap: tex(greyCv, 2), bumpScale: 1.2, roughness: 0.9 }),
};

/* =========================================================
 * 3. 성당 환경: 바닥 · 기둥 · 스테인드글라스 · 촛불 · 먼지
 * ========================================================= */
{
  // 바닥 판석
  const floorCv = stoneCanvas(512, 5, (n, u, v) => { const gu = (u * 4) % 1, gv = (v * 4 + (Math.floor(u * 4) % 2) * 0.5) % 1; const groove = gu < 0.015 || gv < 0.015 ? 0.45 : 1; const k = (0.42 + n * 0.5) * groove; return [96 * k, 88 * k, 98 * k]; });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshStandardMaterial({ map: tex(floorCv, 9), roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.2; floor.receiveShadow = true; scene.add(floor);
  // 제단(받침대)
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 9.4, 0.7, 8), MAT.stone); dais.position.y = -0.85; dais.rotation.y = Math.PI / 8; dais.receiveShadow = true; scene.add(dais);
  // 기둥
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31, R = 13.5, g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 17, 12), MAT.stone); shaft.position.y = 7.3;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 1.8), MAT.stone); base.position.y = -0.8;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.65, 0.9, 12), MAT.stone); cap.position.y = 16;
    g.add(shaft, base, cap); g.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
    g.traverse((m) => { m.castShadow = false; m.receiveShadow = true; }); scene.add(g);
  }
  // 벽
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(19, 19, 30, 40, 1, true), new THREE.MeshStandardMaterial({ map: tex(greyCv, 6), color: 0x4a4458, roughness: 1, side: THREE.BackSide }));
  wall.position.y = 12; scene.add(wall);
  // 스테인드글라스 (뾰족 아치 창)
  const glassCv = document.createElement("canvas"); glassCv.width = 128; glassCv.height = 256;
  { const c = glassCv.getContext("2d"), r = rng(91), pal = ["#3b5bdb", "#c92a2a", "#e8b923", "#2b8a3e", "#7048e8", "#1c7ed6", "#e67700"];
    for (let y = 0; y < 256; y += 16) for (let x = 0; x < 128; x += 16) { c.fillStyle = pal[Math.floor(r() * pal.length)]; c.fillRect(x, y, 16, 16); }
    c.strokeStyle = "#120d08"; c.lineWidth = 3; for (let y = 0; y <= 256; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(128, y); c.stroke(); } for (let x = 0; x <= 128; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 256); c.stroke(); }
    c.lineWidth = 6; c.beginPath(); c.arc(64, 70, 38, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(64, 0); c.lineTo(64, 256); c.stroke(); }
  const glassTex = new THREE.CanvasTexture(glassCv); glassTex.colorSpace = THREE.SRGBColorSpace;
  const arch = new THREE.Shape(); arch.moveTo(-1.3, 0); arch.lineTo(-1.3, 4.5); arch.quadraticCurveTo(-1.3, 6.6, 0, 7.6); arch.quadraticCurveTo(1.3, 6.6, 1.3, 4.5); arch.lineTo(1.3, 0); arch.lineTo(-1.3, 0);
  const archGeo = new THREE.ShapeGeometry(arch); archGeo.computeBoundingBox();
  { const uv = archGeo.attributes.uv, p = archGeo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + 1.3) / 2.6, p.getY(i) / 7.6); }
  const glassMat = new THREE.MeshBasicMaterial({ map: glassTex, side: THREE.DoubleSide, color: 0xffffff });
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x9fb2ff, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8, w = new THREE.Mesh(archGeo, glassMat);
    w.position.set(Math.cos(a) * 18.8, 6, Math.sin(a) * 18.8); w.lookAt(0, 6, 0); scene.add(w);
    if (i % 2 === 0) { // 빛줄기
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.6, 18, 12, 1, true), beamMat);
      beam.position.set(Math.cos(a) * 13, 6, Math.sin(a) * 13); beam.lookAt(Math.cos(a) * 7, -1, Math.sin(a) * 7); beam.rotateX(Math.PI / 2); scene.add(beam);
    }
  }
  // 장미창
  const rose = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.MeshBasicMaterial({ map: glassTex })); rose.position.set(0, 17, -18.6); scene.add(rose);
}
// 촛대 4개 + 깜빡이는 불빛
const flames = [];
{
  const fc = document.createElement("canvas"); fc.width = fc.height = 64;
  const c = fc.getContext("2d"), gr = c.createRadialGradient(32, 36, 2, 32, 36, 30);
  gr.addColorStop(0, "rgba(255,250,220,1)"); gr.addColorStop(0.3, "rgba(255,190,90,.9)"); gr.addColorStop(1, "rgba(255,120,20,0)");
  c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  const flameMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(fc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const wax = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.6, emissive: 0x2a1a08 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.5, metalness: 0.7 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 2.4, 8), iron); pole.position.y = 0.0;
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.25, 0.12, 12), iron); dish.position.y = 1.22;
    g.add(pole, dish);
    [[0, 0, 0.55], [0.3, 0.15, 0.38], [-0.28, -0.12, 0.42]].forEach(([x, z, h]) => {
      const cd = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, h, 10), wax); cd.position.set(x, 1.28 + h / 2, z); g.add(cd);
      const f = new THREE.Sprite(flameMat); f.scale.set(0.28, 0.42, 1); f.position.set(x, 1.28 + h + 0.16, z); g.add(f); flames.push(f);
    });
    const L = new THREE.PointLight(0xff9a4a, 9, 14, 2); L.position.set(0, 2.3, 0); g.add(L); flames.push(L);
    g.position.set(Math.cos(a) * 7.2, -0.4, Math.sin(a) * 7.2); scene.add(g);
  }
}
// 떠다니는 먼지(마력 입자)
const dust = (() => {
  const N = 500, pos = new Float32Array(N * 3), r = rng(77);
  for (let i = 0; i < N; i++) { pos[i * 3] = (r() - 0.5) * 26; pos[i * 3 + 1] = r() * 14 - 0.5; pos[i * 3 + 2] = (r() - 0.5) * 26; }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffe2a8, size: 0.05, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(p); return p;
})();

/* =========================================================
 * 4. 체스판 (각인된 좌표가 있는 돌판)
 * ========================================================= */
const B_HALF = 4.6; // 테두리 포함 절반 크기
{
  const cv = document.createElement("canvas"), S = 1024; cv.width = cv.height = S;
  const c = cv.getContext("2d"), px = S / (B_HALF * 2), off = (B_HALF - 4) * px;
  const light = stoneCanvas(128, 3, (n) => { const k = 0.78 + n * 0.3; return [214 * k, 201 * k, 168 * k]; });
  const dark = stoneCanvas(128, 9, (n) => { const k = 0.6 + n * 0.5; return [74 * k, 62 * k, 96 * k]; });
  const frame = stoneCanvas(256, 13, (n) => { const k = 0.45 + n * 0.5; return [60 * k, 50 * k, 58 * k]; });
  c.drawImage(frame, 0, 0, S, S);
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const x = off + f * px, y = off + (7 - r) * px, src = (r + f) % 2 ? light : dark;
    c.drawImage(src, ((r * 37 + f * 53) % 64), ((r * 17 + f * 29) % 64), 64, 64, x, y, px, px);
  }
  c.strokeStyle = "rgba(10,6,4,.55)"; c.lineWidth = 3;
  for (let i = 0; i <= 8; i++) { c.beginPath(); c.moveTo(off + i * px, off); c.lineTo(off + i * px, off + 8 * px); c.stroke(); c.beginPath(); c.moveTo(off, off + i * px); c.lineTo(off + 8 * px, off + i * px); c.stroke(); }
  c.strokeStyle = "#b89442"; c.lineWidth = 5; c.strokeRect(off - 8, off - 8, 8 * px + 16, 8 * px + 16);
  c.fillStyle = "#d9b65e"; c.font = `600 ${px * 0.32}px Georgia, serif`; c.textAlign = "center"; c.textBaseline = "middle";
  for (let i = 0; i < 8; i++) {
    c.fillText("abcdefgh"[i], off + (i + 0.5) * px, off + 8 * px + off / 2); c.fillText(String(i + 1), off / 2, off + (7.5 - i) * px);
    c.save(); c.translate(off + (i + 0.5) * px, off / 2); c.rotate(Math.PI); c.fillText("abcdefgh"[i], 0, 0); c.restore();
    c.save(); c.translate(off + 8 * px + off / 2, off + (7.5 - i) * px); c.rotate(Math.PI); c.fillText(String(i + 1), 0, 0); c.restore();
  }
  const boardTex = new THREE.CanvasTexture(cv); boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.anisotropy = 8;
  const top = new THREE.MeshStandardMaterial({ map: boardTex, bumpMap: boardTex, bumpScale: 0.4, roughness: 0.55 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(B_HALF * 2, 0.45, B_HALF * 2), [MAT.stone, MAT.stone, top, MAT.stone, MAT.stone, MAT.stone]);
  board.position.y = -0.225; board.receiveShadow = true; board.castShadow = true; scene.add(board);
}
const sqPos = (sq) => new THREE.Vector3((sq & 7) - 3.5, 0, 3.5 - (sq >> 3));
const posSq = (x, z) => { const f = Math.floor(x + 4), r = Math.floor(4 - z); return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1; };

/* =========================================================
 * 5. 조각된 돌 기물 (Lathe + Extrude)
 * ========================================================= */
const lathe = (pts) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 36);
const BASE = [[0, 0], [0.37, 0], [0.37, 0.05], [0.33, 0.08], [0.34, 0.11], [0.29, 0.14], [0.27, 0.18]];
const PIECE = {
  P: () => [[lathe([...BASE, [0.17, 0.22], [0.12, 0.38], [0.19, 0.41], [0.19, 0.44], [0.09, 0.47], [0, 0.47]])], [new THREE.SphereGeometry(0.15, 24, 18), 0, 0.6, 0]],
  R: () => {
    const parts = [[lathe([...BASE, [0.25, 0.22], [0.21, 0.56], [0.28, 0.6], [0.3, 0.78], [0.21, 0.78], [0.21, 0.72], [0, 0.72]])]];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; parts.push([new THREE.BoxGeometry(0.11, 0.12, 0.09), Math.cos(a) * 0.255, 0.83, Math.sin(a) * 0.255, -a]); }
    return parts;
  },
  B: () => [[lathe([...BASE, [0.2, 0.22], [0.11, 0.56], [0.2, 0.6], [0.2, 0.63], [0.1, 0.66], [0, 0.66]])], [new THREE.SphereGeometry(0.15, 24, 18), 0, 0.8, 0, 0, 1.35], [new THREE.SphereGeometry(0.05, 12, 10), 0, 1.03, 0]],
  Q: () => {
    const parts = [[lathe([...BASE, [0.24, 0.22], [0.13, 0.66], [0.24, 0.7], [0.24, 0.74], [0.12, 0.77], [0.21, 0.95], [0.23, 0.98], [0, 0.98]])], [new THREE.SphereGeometry(0.075, 14, 12), 0, 1.05, 0]];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; parts.push([new THREE.SphereGeometry(0.04, 10, 8), Math.cos(a) * 0.21, 1.0, Math.sin(a) * 0.21]); }
    return parts;
  },
  K: () => [[lathe([...BASE, [0.25, 0.22], [0.14, 0.72], [0.25, 0.76], [0.25, 0.8], [0.13, 0.83], [0.2, 1.0], [0, 1.0]])], [new THREE.BoxGeometry(0.07, 0.3, 0.07), 0, 1.17, 0], [new THREE.BoxGeometry(0.22, 0.07, 0.07), 0, 1.2, 0]],
  N: () => {
    const s = new THREE.Shape();
    [[-0.2, 0], [0.2, 0], [0.18, 0.16], [0.1, 0.28], [0.3, 0.38], [0.36, 0.47], [0.31, 0.56], [0.1, 0.7], [0.06, 0.82], [-0.03, 0.73], [-0.17, 0.62], [-0.23, 0.38], [-0.2, 0]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    const head = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.035, bevelSegments: 3, curveSegments: 6 });
    head.translate(0, 0, -0.11);
    return [[lathe([...BASE, [0.26, 0.22], [0.24, 0.27], [0, 0.27]])], [head, 0, 0.26, 0, 0, 1, "head"]];
  },
};
const geoCache = {};
function makePiece(p) {
  const T = p.toUpperCase(), col = p === T ? "w" : "b";
  geoCache[T] ||= PIECE[T]();
  const g = new THREE.Group();
  for (const [geo, x = 0, y = 0, z = 0, ry = 0, sy = 1, tag] of geoCache[T]) {
    const m = new THREE.Mesh(geo, MAT[col]); m.position.set(x, y, z); m.rotation.y = ry; m.scale.y = sy;
    if (tag === "head") m.rotation.y = col === "w" ? 0.55 : Math.PI + 0.55; // 옆모습이 보이도록 비스듬히
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  }
  g.userData.piece = p;
  return g;
}
let meshes = Array(64).fill(null);
const pieceRoot = new THREE.Group(); scene.add(pieceRoot);
function syncAll() {
  meshes.forEach((m) => m && pieceRoot.remove(m));
  meshes = Array(64).fill(null);
  state.game.s.b.forEach((p, sq) => { if (!p) return; const m = makePiece(p); m.position.copy(sqPos(sq)); m.userData.sq = sq; pieceRoot.add(m); meshes[sq] = m; });
}

/* =========================================================
 * 6. 하이라이트: 마법진 · 이동 가능 칸 · 마지막 수 · 체크
 * ========================================================= */
const runeTex = (() => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 256; const c = cv.getContext("2d");
  c.translate(128, 128); c.strokeStyle = "#ffd77a"; c.shadowColor = "#ffb000"; c.shadowBlur = 12;
  c.lineWidth = 5; c.beginPath(); c.arc(0, 0, 112, 0, Math.PI * 2); c.stroke();
  c.lineWidth = 2.5; c.beginPath(); c.arc(0, 0, 88, 0, Math.PI * 2); c.stroke();
  c.fillStyle = "#ffd77a"; c.font = "bold 22px serif"; c.textAlign = "center";
  "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃ".split("").forEach((ch, i) => { c.save(); c.rotate((i / 12) * Math.PI * 2); c.fillText(ch, 0, -94); c.restore(); });
  c.beginPath(); for (let i = 0; i <= 5; i++) { const a = (i * 4 * Math.PI) / 5 - Math.PI / 2; c.lineTo(Math.cos(a) * 80, Math.sin(a) * 80); } c.stroke();
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return tx;
})();
const glowMat = (color, opacity = 0.9, map = null) => new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const rune = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), glowMat(0xffffff, 1, runeTex)); rune.rotation.x = -Math.PI / 2; rune.position.y = 0.012; rune.visible = false; scene.add(rune);
const marks = new THREE.Group(); scene.add(marks);
const dotGeo = new THREE.CircleGeometry(0.14, 24), ringGeo = new THREE.RingGeometry(0.36, 0.46, 32), sqGeo = new THREE.PlaneGeometry(0.98, 0.98);
const lastMarks = new THREE.Group(); scene.add(lastMarks);
const hintMarks = new THREE.Group(); scene.add(hintMarks);
function flat(geo, mat, sq, y = 0.006) { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.copy(sqPos(sq)); m.position.y = y; return m; }
function showTargets(sq) {
  marks.clear();
  if (sq < 0) { rune.visible = false; return; }
  rune.visible = true; rune.position.x = sqPos(sq).x; rune.position.z = sqPos(sq).z;
  for (const m of state.game.moves().filter((x) => x.from === sq)) marks.add(m.capture ? flat(ringGeo, glowMat(0xff5a6e), m.to, 0.01) : flat(dotGeo, glowMat(0x7fd8ff), m.to, 0.01));
}
function showLast() {
  lastMarks.clear();
  const h = state.game.hist[state.game.hist.length - 1];
  if (h) [h.m.from, h.m.to].forEach((sq) => lastMarks.add(flat(sqGeo, glowMat(0xffc04d, 0.22), sq, 0.004)));
  const st = state.game.status();
  if (st.check || st.reason === "mate") lastMarks.add(flat(new THREE.CircleGeometry(0.5, 32), glowMat(0xff2a2a, 0.55), E.kingSq(state.game.s.b, state.game.s.turn), 0.008));
}
function showHint(m) {
  hintMarks.clear(); state.hint = m;
  if (!m) return;
  [m.from, m.to].forEach((sq, i) => hintMarks.add(flat(sqGeo, glowMat(i ? 0x6dff9a : 0x3fbf70, 0.6), sq, 0.005)));
}

/* =========================================================
 * 7. 애니메이션: 공중부양 이동 · 부서지는 기물 · 마력 섬광
 * ========================================================= */
const tweens = [];
const tween = (dur, fn) => new Promise((done) => tweens.push({ t: 0, dur, fn, done }));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
let fast = false; // 스크린샷·되돌리기용 즉시 모드
async function glide(mesh, to, high = 0.9) {
  const a = mesh.position.clone(), b = sqPos(to);
  if (fast) { mesh.position.copy(b); return; }
  await tween(0.62, (k) => { const e = ease(k); mesh.position.lerpVectors(a, b, e); mesh.position.y = Math.sin(Math.PI * e) * high; mesh.rotation.y = Math.sin(Math.PI * e) * 0.25; });
  mesh.rotation.y = 0;
}
const shards = [];
const shardGeo = new THREE.IcosahedronGeometry(1, 0);
function shatter(mesh) {
  const p = mesh.userData.piece, col = p === p.toUpperCase() ? "w" : "b", h = { P: 0.75, N: 0.9, B: 1.05, R: 0.9, Q: 1.1, K: 1.25 }[p.toUpperCase()];
  const origin = mesh.position.clone(); pieceRoot.remove(mesh);
  const mat = MAT[col].clone(); mat.transparent = true;
  const N = fast ? 0 : 46;
  for (let i = 0; i < N; i++) {
    const s = new THREE.Mesh(shardGeo, mat); const sc = 0.035 + Math.random() * 0.08;
    s.scale.set(sc, sc * (0.6 + Math.random()), sc); s.castShadow = true;
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.25, y = Math.random() * h;
    s.position.set(origin.x + Math.cos(a) * r, y + 0.05, origin.z + Math.sin(a) * r);
    s.userData = { v: new THREE.Vector3(Math.cos(a) * (1 + Math.random() * 2.2), 1.5 + Math.random() * 3.2, Math.sin(a) * (1 + Math.random() * 2.2)), w: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9), life: 0, mat };
    scene.add(s); shards.push(s);
  }
  if (!fast) flash(origin, col === "w" ? 0x9b7bff : 0xffb44d);
}
const flashes = [];
const flashTex = (() => { const cv = document.createElement("canvas"); cv.width = cv.height = 128; const c = cv.getContext("2d"); const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,.6)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv); })();
function flash(pos, color) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  sp.position.copy(pos).setY(0.6); scene.add(sp);
  const L = new THREE.PointLight(color, 30, 8, 2); L.position.copy(pos).setY(1); scene.add(L);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 40), glowMat(color, 0.9)); ring.rotation.x = -Math.PI / 2; ring.position.copy(pos).setY(0.02); scene.add(ring);
  flashes.push({ sp, L, ring, life: 0 });
}

/* =========================================================
 * 8. 렌더 루프
 * ========================================================= */
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), time = clock.elapsedTime;
  for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; tw.t += dt; const k = Math.min(1, tw.t / tw.dur); tw.fn(k); if (k >= 1) { tweens.splice(i, 1); tw.done(); } }
  for (let i = shards.length - 1; i >= 0; i--) {
    const s = shards[i], u = s.userData; u.life += dt;
    u.v.y -= 9.8 * dt; s.position.addScaledVector(u.v, dt);
    if (s.position.y < 0.03) { s.position.y = 0.03; u.v.y *= -0.35; u.v.x *= 0.7; u.v.z *= 0.7; u.w.multiplyScalar(0.7); }
    s.rotation.x += u.w.x * dt; s.rotation.y += u.w.y * dt; s.rotation.z += u.w.z * dt;
    if (u.life > 1.6) u.mat.opacity = Math.max(0, 1 - (u.life - 1.6) / 0.8);
    if (u.life > 2.4) { scene.remove(s); shards.splice(i, 1); }
  }
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i]; f.life += dt; const k = f.life / 0.7;
    f.sp.scale.setScalar(0.5 + k * 3.2); f.sp.material.opacity = Math.max(0, 1 - k);
    f.L.intensity = Math.max(0, 30 * (1 - k)); f.ring.scale.setScalar(1 + k * 4); f.ring.material.opacity = Math.max(0, 0.9 * (1 - k));
    if (k >= 1) { scene.remove(f.sp, f.L, f.ring); flashes.splice(i, 1); }
  }
  flames.forEach((f, i) => { const n = 0.85 + Math.sin(time * 13 + i * 7.1) * 0.08 + Math.sin(time * 23 + i) * 0.06; if (f.isPointLight) f.intensity = 9 * n; else f.scale.y = 0.42 * n; });
  rune.rotation.z = time * 0.8; rune.material.opacity = 0.75 + Math.sin(time * 4) * 0.25;
  if (state.sel >= 0 && meshes[state.sel]) meshes[state.sel].position.y = 0.12 + Math.sin(time * 3) * 0.05;
  dust.rotation.y = time * 0.012; dust.position.y = Math.sin(time * 0.3) * 0.15;
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
function resize() { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 0.9 ? 58 : 42; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(stage); resize();
requestAnimationFrame(frame);

/* =========================================================
 * 9. 대국 진행
 * ========================================================= */
async function animateMove(m) {
  const victimSq = m.ep ? m.to + (m.piece === "P" ? -8 : 8) : m.to;
  const mover = meshes[m.from], victim = m.capture ? meshes[victimSq] : null;
  meshes[m.from] = null; if (victim) meshes[victimSq] = null;
  const jobs = [glide(mover, m.to, m.piece.toUpperCase() === "N" ? 1.4 : 0.9)];
  if (victim) jobs.push(new Promise((r) => (fast ? r(shatter(victim)) : setTimeout(() => { shatter(victim); r(); }, 380))));
  if (m.castle) {
    const home = m.piece === "K" ? 0 : 56, [rf, rt] = m.castle === "K" ? [home + 7, home + 5] : [home, home + 3];
    const rook = meshes[rf]; meshes[rf] = null; meshes[rt] = rook; rook.userData.sq = rt; jobs.push(glide(rook, rt, 1.1));
  }
  await Promise.all(jobs);
  mover.position.y = 0;
  if (m.promo) { pieceRoot.remove(mover); const q = makePiece(m.promo); q.position.copy(sqPos(m.to)); pieceRoot.add(q); meshes[m.to] = q; q.userData.sq = m.to; if (!fast) flash(sqPos(m.to), 0x7fd8ff); }
  else { meshes[m.to] = mover; mover.userData.sq = m.to; }
}
async function doMove(m, by) {
  const before = state.game.s, prevEval = state.evalCp;
  const notation = state.game.play(m);
  state.sel = -1; showTargets(-1); showHint(null);
  await animateMove(m);
  state.evalCp = E.evaluate(state.game.s);
  showLast(); renderPanel();
  return { notation, before, by, prevEval };
}
const playerTurn = () => state.game.s.turn === state.side && !state.over && !state.busy;
async function onSquare(sq) {
  if (!playerTurn() || sq < 0) return;
  const p = state.game.s.b[sq];
  if (state.sel >= 0) {
    const cands = state.game.moves().filter((m) => m.from === state.sel && m.to === sq);
    if (cands.length) {
      let m = cands[0];
      if (cands.length > 1) { m = await choosePromo(cands); if (!m) return; }
      if (meshes[state.sel]) meshes[state.sel].position.y = 0;
      state.busy = true;
      const info = await doMove(m, "you");
      state.busy = false;
      if (!checkOver()) aiTurn(info); else commentate([info], state.over);
      return;
    }
    if (meshes[state.sel]) meshes[state.sel].position.y = 0;
  }
  state.sel = p && E.colorOf(p) === state.side && state.sel !== sq ? sq : -1;
  showTargets(state.sel);
}
function choosePromo(cands) {
  return new Promise((res) => {
    const box = $("#promo"), btns = $("#promoBtns");
    btns.innerHTML = cands.map((m, i) => `<button data-i="${i}">${GLYPH[m.promo]}</button>`).join("");
    box.hidden = false;
    btns.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; box.hidden = true; res(cands[+b.dataset.i]); };
  });
}
async function aiTurn(playerInfo) {
  const gen = state.gen;
  state.busy = true; renderPanel();
  await new Promise((r) => setTimeout(r, fast ? 0 : 250));
  const t0 = performance.now(), r = E.bestMove(state.game.s, state.level);
  const wait = fast ? 0 : Math.max(0, 650 - (performance.now() - t0));
  await new Promise((rr) => setTimeout(rr, wait));
  if (gen !== state.gen || !r) { state.busy = false; renderPanel(); return; }
  const info = await doMove(r.move, "ai");
  state.busy = false; renderPanel();
  const over = checkOver();
  commentate([playerInfo, info].filter(Boolean), over);
}
function checkOver() {
  const st = state.game.status();
  if (!st.over) { state.over = null; $("#banner").hidden = true; return false; }
  state.over = st;
  const won = st.result === (state.side === "w" ? "1-0" : "0-1"), draw = st.result === "1/2";
  $("#banner").hidden = false;
  $("#banner").innerHTML = `${draw ? t(st.reason) : won ? t("youWin") : t("youLose")}<small>${st.reason === "mate" ? t("mate") + " · " : ""}${st.result.replace("1/2", "½-½")}</small>`;
  renderPanel();
  return true;
}

/* =========================================================
 * 10. 해설: 로컬 템플릿(키 없이) + Gemini(키 있을 때)
 * ========================================================= */
function describeMove(info) {
  const h = state.game.hist.find((x) => x.san === info.notation && x.s === info.before) || {}, m = h.m || {};
  return { san: info.notation, by: info.by, piece: m.piece, capture: m.capture, castle: m.castle, promo: m.promo, check: /\+|#/.test(info.notation), mate: info.notation.endsWith("#"), center: [27, 28, 35, 36].includes(m.to), develop: m.piece && "NBnb".includes(m.piece) && [0, 7, 56, 63, 1, 6, 57, 62, 2, 5, 58, 61].includes(m.from) };
}
function localComment(infos, over) {
  const ko = state.lang === "ko", d = infos.map(describeMove), you = d.find((x) => x.by === "you"), ai = d.find((x) => x.by === "ai");
  const ev = state.evalCp * (state.side === "w" ? 1 : -1), pick = (a) => a[(localComment.n = (localComment.n || 0) + 1) % a.length];
  const lines = [];
  const say = (x, who) => {
    const P = x.piece ? pname(x.piece) : "";
    if (x.mate) return ko ? `${x.san}! 마지막 주문이 완성되었습니다. 왕이 더는 숨을 곳이 없군요.` : `${x.san}! The final spell is cast — the king has nowhere to hide.`;
    if (x.castle) return ko ? `${who} 캐슬링으로 왕을 성벽 뒤로 숨겼습니다. 현명한 방어 주문이죠.` : `${who} castled, tucking the king behind the walls — a wise warding spell.`;
    if (x.promo) return ko ? `폰이 끝줄에 닿아 ${josa(pname(x.promo), "로/으로")} 승격했습니다! 돌이 빛나며 새 모습으로 깨어납니다.` : `The pawn reached the last rank and became a ${pname(x.promo)}!`;
    if (x.capture) return ko ? pick([`${who} ${josa(P, "가/이")} ${josa(pname(x.capture), "를/을")} 부숴 버렸습니다! 돌 조각이 성당 바닥에 흩어지네요.`, `${x.san} — ${pname(x.capture)} 하나가 산산조각 났습니다. 기물 수를 다시 세어 볼 시간입니다.`, `${x.san}! ${josa(pname(x.capture), "가/이")} 마력의 일격에 돌가루가 되었습니다.`])
      : pick([`${who} ${P} shattered a ${pname(x.capture)}! Stone shards scatter across the cathedral floor.`, `${x.san} — a ${pname(x.capture)} crumbles to dust. Time to recount the material.`, `${x.san}! The ${pname(x.capture)} turns to dust under a magical blow.`]);
    if (x.check) return ko ? `${x.san}, 체크! 왕의 주위에 경고의 룬이 붉게 타오릅니다.` : `${x.san}, check! Warning runes blaze red around the king.`;
    if (x.center) return ko ? `${josa(x.san, "로/으로")} 중앙에 깃발을 꽂았습니다. 중앙을 쥔 자가 마력의 흐름을 쥡니다.` : `${x.san} plants a flag in the center — whoever holds the center holds the flow of magic.`;
    if (x.develop) return ko ? `${x.san}, ${josa(P, "가/이")} 전장으로 나왔습니다. 기물 전개는 모든 마법의 기초죠.` : `${x.san} brings the ${P} into play. Development is the foundation of all magic.`;
    return ko ? pick([`${x.san}. 조용하지만 의미 있는 한 수입니다.`, `${x.san} — 다음 수를 준비하는 포석이군요.`]) : pick([`${x.san}. Quiet, but meaningful.`, `${x.san} — preparing the next idea.`]);
  };
  if (you) lines.push(say(you, ko ? "당신의" : "Your"));
  if (ai) lines.push(say(ai, ko ? "모르그렌의" : "Morgren's"));
  const tip = ev > 150 ? (ko ? "형세가 유리합니다. 기물을 교환해 단순하게 만들면 승리가 가까워집니다." : "You are ahead — trade pieces to simplify toward victory.")
    : ev < -150 ? (ko ? "형세가 불리합니다. 상대의 약한 왕을 노리거나 함정을 파 보세요. '마법사의 조언'을 눌러도 좋습니다." : "You are behind — look for tactics against the king, or press Wizard's advice.")
    : (ko ? "형세는 팽팽합니다. 아직 나오지 않은 기물을 전개하고 왕의 안전을 챙기세요." : "The balance is even — develop your remaining pieces and keep your king safe.");
  const mood = over ? "triumphant" : d.some((x) => x.check || x.capture) ? "tense" : "calm";
  return { comment: lines.join(" "), tip: over ? "" : tip, mood };
}
async function gemini(prompt, schema) {
  const r = await fetch(API + encodeURIComponent(state.model) + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": state.key },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.8, responseMimeType: "application/json", responseSchema: schema } }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  return JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "{}");
}
const CM_SCHEMA = { type: "OBJECT", properties: { comment: { type: "STRING", description: "1~3문장 해설" }, tip: { type: "STRING", description: "플레이어에게 주는 다음 수 조언 1문장" }, mood: { type: "STRING", enum: ["calm", "tense", "triumphant", "worried"] } }, required: ["comment", "mood"] };
const persona = () => `당신은 고딕 성당에서 마법사 체스를 중계하는 늙고 유쾌한 해설 마법사 '아르카누스'입니다. ${t("lang")}로, 마법·돌·룬 같은 은유를 살짝 섞되 실제 체스 개념(중앙, 전개, 왕 안전, 핀, 포크, 교환, 재료 차이)을 정확히 설명하세요. 플레이어는 ${state.side === "w" ? "백" : "흑"}, 상대 AI는 대마법사 '모르그렌'(난이도 ${state.level}/3)입니다.`;
async function commentate(infos, over, forceLocal) {
  if (!infos.length) return;
  const useG = state.key && state.autoCm && !forceLocal;
  if (!useG) { addComment({ ...localComment(infos, over), src: "local" }); return; }
  const id = addComment({ comment: t("thinking"), mood: "calm", src: "gemini", pending: true });
  try {
    const d = infos.map(describeMove);
    const r = await gemini(`${persona()}
현재 FEN: ${E.fen(state.game.s)}
최근 기보: ${state.game.hist.slice(-12).map((h) => h.san).join(" ")}
방금 둔 수: ${d.map((x) => `${x.by === "you" ? "플레이어" : "모르그렌"} ${x.san}${x.capture ? ` (${pname(x.capture)} 잡음)` : ""}`).join(", ")}
엔진 평가(백 기준, 폰 단위): ${(state.evalCp / 100).toFixed(1)}
${over ? `대국 종료: ${over.result} (${over.reason})` : ""}
comment: 방금 수들을 1~3문장으로 해설. tip: 플레이어의 다음 수를 위한 구체적 조언 1문장(정답 수를 직접 말하지는 말 것).`, CM_SCHEMA);
    updateComment(id, { ...r, src: "gemini" });
  } catch (e) {
    updateComment(id, { ...localComment(infos, over), src: "local", err: e.message });
  }
}
async function hint() {
  if (!playerTurn()) return;
  const r = E.bestMove(state.game.s, 3, 900);
  if (!r) return;
  showHint(r.move);
  const notation = E.san(state.game.s, r.move), ko = state.lang === "ko";
  if (!state.key) {
    addComment({ comment: ko ? `수정구에 ${josa(notation, "가/이")} 비칩니다. ${pname(r.move.piece)}의 움직임을 살펴보세요 — 초록 칸이 출발점과 도착점입니다.` : `The crystal ball shows ${notation}. Watch the ${pname(r.move.piece)} — the green squares mark from and to.`, mood: "calm", src: "local", hint: true });
    return;
  }
  const id = addComment({ comment: t("thinking"), mood: "calm", src: "gemini", pending: true });
  try {
    const g = await gemini(`${persona()}
현재 FEN: ${E.fen(state.game.s)} (플레이어 차례)
엔진 추천 수: ${notation} (평가 ${(r.score / 100).toFixed(1)}, 플레이어 기준)
comment: 이 수가 왜 좋은지 2문장으로, 마법사 말투로. tip: 이 수 다음에 노릴 계획 1문장.`, CM_SCHEMA);
    updateComment(id, { ...g, src: "gemini", hint: true });
  } catch (e) { updateComment(id, { comment: `${t("fail")}: ${e.message}`, mood: "worried", src: "local" }); }
}
function addComment(c) { c.id = Math.random().toString(36).slice(2); state.comments.push(c); renderComments(); return c.id; }
function updateComment(id, c) { const i = state.comments.findIndex((x) => x.id === id); if (i >= 0) state.comments[i] = { ...c, id }; renderComments(); }

/* =========================================================
 * 11. 패널 렌더링
 * ========================================================= */
function renderComments() {
  const box = $("#comment");
  box.innerHTML = state.comments.length ? state.comments.slice(-8).map((c) => `<div class="cm ${c.mood || ""}"><div class="who">${c.hint ? "🔮 " : "🧙 "}${state.lang === "ko" ? "아르카누스" : "Arcanus"}<i>${c.src === "gemini" ? t("gemini") : t("local")}</i></div>${esc(c.comment)}${c.tip ? `<div class="tip">💡 ${esc(c.tip)}</div>` : ""}</div>`).join("")
    : `<p class="muted" style="margin:0">${t("commentEmpty")}</p>`;
  box.scrollTop = box.scrollHeight;
}
function renderPanel() {
  const st = state.game.status(), el = $("#status");
  el.className = "status" + (st.check ? " check" : "");
  el.textContent = state.over ? (state.over.reason === "mate" ? t("mate") : t(state.over.reason)) : state.game.s.turn === state.side ? (st.check ? t("check") + " " : "") + t("yourTurn") : t("aiTurn");
  const H = state.game.hist;
  $("#moves").innerHTML = H.reduce((a, h, i) => (i % 2 ? a : a + `<li><b>${esc(h.san)}</b>${H[i + 1] ? `<span>${esc(H[i + 1].san)}</span>` : ""}</li>`), "");
  $("#moves").scrollTop = 1e6;
  const lost = { w: [], b: [] };
  H.forEach((h) => h.m.capture && lost[E.colorOf(h.m.capture)].push(h.m.capture));
  const order = "QRBNP";
  const row = (c) => lost[c].sort((a, b) => order.indexOf(a.toUpperCase()) - order.indexOf(b.toUpperCase())).map((p) => GLYPH[p]).join("");
  $("#caps").innerHTML = `<span class="w">${row("w") || "&nbsp;"}</span><span class="b">${row("b") || "&nbsp;"}</span>`;
  $("#evalFill").style.height = `${50 + Math.max(-46, Math.min(46, state.evalCp / 12))}%`;
  $("#undoBtn").disabled = state.busy || !H.length; $("#hintBtn").disabled = !playerTurn();
}
function render() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
  $("#langBtn").textContent = state.lang === "ko" ? "EN" : "한국어";
  $("#levelSel").value = state.level; $("#sideSel").value = state.side; $("#autoCm").checked = state.autoCm;
  renderPanel(); renderComments();
  if (state.over) checkOver();
}

/* =========================================================
 * 12. 입력 · 버튼
 * ========================================================= */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let down = null;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; // 드래그(회전)는 무시
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pieceRoot.children, true)[0];
  if (hit) { let o = hit.object; while (o.parent !== pieceRoot) o = o.parent; return onSquare(o.userData.sq); }
  const p = new THREE.Vector3(); if (ray.ray.intersectPlane(plane, p)) onSquare(posSq(p.x, p.z));
});
function newGame(silent) {
  state.gen++; state.game.reset(); state.over = null; state.sel = -1; state.evalCp = 0; state.busy = false; state.comments = [];
  shards.splice(0).forEach((s) => scene.remove(s));
  syncAll(); showTargets(-1); showLast(); showHint(null); camHome(state.side); $("#banner").hidden = true; $("#promo").hidden = true;
  render();
  if (state.side === "b") aiTurn(null);
  if (!silent) toast(t("newGame"));
}
$("#newBtn").onclick = () => newGame();
$("#undoBtn").onclick = () => {
  if (state.busy) return;
  state.gen++;
  state.game.undo();
  if (state.game.s.turn !== state.side) state.game.undo();
  state.over = null; state.sel = -1; state.evalCp = E.evaluate(state.game.s);
  syncAll(); showTargets(-1); showLast(); showHint(null); $("#banner").hidden = true; render();
};
$("#hintBtn").onclick = hint;
$("#flipBtn").onclick = () => { const p = camera.position; p.set(-p.x, p.y, -p.z); };
$("#levelSel").onchange = (e) => { state.level = +e.target.value; localStorage.setItem("wc.level", state.level); };
$("#sideSel").onchange = (e) => { state.side = e.target.value; localStorage.setItem("wc.side", state.side); newGame(); };
$("#autoCm").onchange = (e) => { state.autoCm = e.target.checked; localStorage.setItem("wc.autoCm", state.autoCm ? "1" : "0"); };
$("#langBtn").onclick = () => { state.lang = state.lang === "ko" ? "en" : "ko"; localStorage.setItem("wc.lang", state.lang); render(); };
function openKey() { $("#keyIn").value = state.key; $("#modelIn").value = state.model; $("#keyDlg").showModal(); }
$("#keyBtn").onclick = openKey;
$("#keySave").onclick = () => {
  state.key = $("#keyIn").value.trim(); state.model = $("#modelIn").value.trim() || "gemini-2.5-flash";
  localStorage.setItem("wc.key", state.key); localStorage.setItem("wc.model", state.model); toast(t("saved"));
};

/* =========================================================
 * 13. 데모(?demo) · 자동화용 훅
 * ========================================================= */
async function playScript(list, comment = true) {
  for (let i = 0; i < list.length; i++) {
    const m = E.fromSan(state.game.s, list[i]); if (!m) break;
    const info = await doMove(m, state.game.s.turn === state.side ? "you" : "ai");
    if (comment && info.by === "ai") commentate([{ notation: state.game.hist[state.game.hist.length - 2]?.san, before: state.game.hist[state.game.hist.length - 2]?.s, by: "you" }, info], null, true);
  }
  checkOver();
}
window.wc = {
  E, state, scene, camera, controls,
  async play(list, instant = true) { fast = instant; await playScript(list); fast = false; },
  camera(x, y, z) { camera.position.set(x, y, z); controls.update(); },
  select(name) { onSquare(E.sqFrom(name)); },
  hint, newGame,
};
newGame(true);
if (qs.has("demo")) { state.side = "w"; state.level = 2; fast = true; await playScript(["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Ng5", "d5", "exd5", "Nxd5"]); fast = false; render(); }
window.wcReady = true;
