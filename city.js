// 國北教大周邊 3D 城市＋比賽重播
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SK from 'three/addons/utils/SkeletonUtils.js';

export const TEAM = [0xE8572A, 0x2B7BE4, 0x2FAF6A, 0xE8B92A, 0x9B59D0, 0x1FB5B5, 0xE84A8A, 0x7A8B99];
const ZONES = ['西北', '東北', '西南', '東南'];
const zoneOf = (x, z) => ZONES[(z < 0 ? 0 : 2) + (x < 0 ? 0 : 1)];
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// 大樓外牆：窗戶格子（白天是玻璃，晚上一部分會亮）
function facadeTex(base, lit) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = lit ? '#000' : base; g.fillRect(0, 0, w, h);
    let s = 7;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      s = (s * 9301 + 49297) % 233280; const on = s / 233280;
      const X = x * 64 + 12, Y = y * 64 + 14;
      if (lit) { if (on < 0.45) { g.fillStyle = on < 0.2 ? '#ffd9a0' : '#ffe9c8'; g.fillRect(X, Y, 40, 34); } }
      else {
        const gr = g.createLinearGradient(X, Y, X + 40, Y + 34); gr.addColorStop(0, '#5f7f99'); gr.addColorStop(1, '#2c3e50');
        g.fillStyle = gr; g.fillRect(X, Y, 40, 34); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(X + 3, Y + 3, 10, 28);
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(X - 2, Y + 34, 44, 4);
        g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(x * 64, y * 64 + 62, 64, 2);          // 樓板線
      }
    }
  }, !lit);
}
// 一樓：店面玻璃門、鐵捲門、住家大門輪流出現，上面一條雨遮
function groundTex(base, lit) {
  return canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = lit ? '#000' : base; g.fillRect(0, 0, w, h);
    if (!lit) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, w, 7); g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, h - 5, w, 5); }
    for (let x = 0; x < 4; x++) {
      const X = x * 64, kind = [0, 1, 0, 2][x];
      if (kind === 0) {                                                  // 玻璃店面
        if (lit) { g.fillStyle = '#ffe2ad'; g.fillRect(X + 7, 14, 50, 45); }
        else { g.fillStyle = '#39505f'; g.fillRect(X + 7, 14, 50, 45); g.fillStyle = '#8fb1c4'; g.fillRect(X + 9, 16, 22, 41); g.fillRect(X + 33, 16, 22, 41); g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(X + 11, 18, 6, 37); }
      } else if (kind === 1) {                                           // 鐵捲門
        if (!lit) { g.fillStyle = '#9aa0a4'; g.fillRect(X + 7, 14, 50, 45); g.fillStyle = 'rgba(0,0,0,.18)'; for (let y = 17; y < 59; y += 5) g.fillRect(X + 7, y, 50, 1.5); }
      } else {                                                           // 住家大門＋小窗
        if (lit) { g.fillStyle = '#ffd9a0'; g.fillRect(X + 38, 20, 18, 16); }
        else { g.fillStyle = '#6b4a35'; g.fillRect(X + 10, 18, 20, 41); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(X + 19, 18, 1.5, 41); g.fillStyle = '#4d6a80'; g.fillRect(X + 38, 20, 18, 16); }
      }
    }
  }, !lit);
}
function signTex(text, sub, col) {
  return canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = col; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 26); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 66px "Noto Sans TC", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, sub ? 62 : h / 2); if (sub) { g.font = '36px "Noto Sans TC", sans-serif'; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText(sub, w / 2, 122); }
  });
}
function labelSprite(text, col) {
  const t = canvasTex(256, 72, (g, w, h) => {
    g.fillStyle = 'rgba(12,16,24,.78)'; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 18); g.fill();
    g.fillStyle = '#' + col.toString(16).padStart(6, '0'); g.fillRect(14, 20, 10, 32);
    g.fillStyle = '#fff'; g.font = `bold ${text.length > 6 ? 24 : 34}px "Noto Sans TC", sans-serif`; g.textBaseline = 'middle'; g.fillText(text.slice(0, 10), 34, h / 2 + 1);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(4.2, 1.18, 1); s.renderOrder = 10; return s;
}

export class City {
  constructor(canvas, opts = {}) {
    this.opts = opts;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, opts.lowPower ? 1 : 1.6)); r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(45, 1, 0.3, 2500);
    this.cam.position.set(260, 300, 360);
    this.ctl = new OrbitControls(this.cam, canvas); this.ctl.enableDamping = true; this.ctl.maxPolarAngle = Math.PI * 0.47;
    this.ctl.minDistance = 6; this.ctl.maxDistance = 900; this.ctl.target.set(0, 0, 0);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x4a4036, 0.55); this.scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1dc, 2.4); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 600 });
    this.scene.add(sun, sun.target);
    this.scene.fog = new THREE.Fog(0xb9cde0, 400, 1600);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x4f8fd8) }, bot: { value: new THREE.Color(0xdbe8f4) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying vec3 vP; void main(){ float k = smoothstep(-0.05, 0.55, vP.y); gl_FragColor = vec4(mix(bot, top, k), 1.0); }' }));
    this.scene.add(this.sky);
    this.composer = new EffectComposer(r); this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.5, 0.96); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.clock = new THREE.Clock(); this.riders = []; this.pins = []; this.pops = []; this.follow = -1;
    this.wx = { type: 'sun', zones: [] }; this.tod = 0.35;
    this._rain(); this._resize(); addEventListener('resize', () => this._resize());
    this.onFrame = null;
    r.setAnimationLoop(() => this._tick());
  }
  _resize() {
    const c = this.renderer.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }

  async load(base = './assets/', onProgress = () => {}, mapText = null) {
    onProgress(5, '下載地圖');
    this.map = mapText ? JSON.parse(mapText) : await (await fetch(base + 'map.json')).json();
    const ldImg = f => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = base + f; });
    [this.shopImg, ...this.shopInt] = await Promise.all([ldImg('shops.jpg'), ...[0, 1, 2, 3, 4, 5].map(i => ldImg(`shop_int_${i}.jpg`))]);   // 店面與店內景深圖（Gemini 繪製）
    const M = this.map; this.nodes = M.nodes.map(p => new THREE.Vector3(p[0], 0, p[1]));
    this.adj = M.nodes.map(() => []); for (const [a, b] of M.edges) { this.adj[a].push(b); this.adj[b].push(a); }
    this.eShape = new Map(); this.eWidth = new Map();
    M.edges.forEach(([a, b], i) => { this.eShape.set(a + '_' + b, (M.shapes && M.shapes[i]) || [M.nodes[a], M.nodes[b]]); this.eWidth.set(a + '_' + b, (M.widths && M.widths[i]) || 7); });
    onProgress(20, '蓋房子');
    // 路真的從房子底下穿過去的（資料沒標穿堂）：把那棟的一樓挑空，變成可以騎過去的通道
    for (const [key, sh] of this.eShape) for (let i = 1; i < sh.length; i++) {
      const a = sh[i - 1], b = sh[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 2)), ux = (b[0] - a[0]) / (L || 1), uz = (b[1] - a[1]) / (L || 1);
      for (let j = 0; j <= n; j++) { const x = lerp(a[0], b[0], j / n), z = lerp(a[1], b[1], j / n);
        for (const B of this.map.buildings) { if ((B.mh || 0) >= 1 || B.r.length < 3) continue; if (this._inside(B.r, x, z) && this._inside(B.r, x - uz * 2.5, z + ux * 2.5) && this._inside(B.r, x + uz * 2.5, z - ux * 2.5)) { B.mh = Math.min(4.5, Math.max(1, (B.h || 9) - 1.5)); B.pass = 1; } } }
    }
    this._ground(); this._roads(); this._buildings(); this._greenery(); this._lamps();
    onProgress(60, '牽機車');
    const gl = await new GLTFLoader().loadAsync(base + 'rider.glb', e => e.total && onProgress(60 + 35 * e.loaded / e.total, '牽機車'));
    gl.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.riderTpl = gl; onProgress(100, '完成');
  }

  // ---------- 城市 ----------
  _shape(ring) { const s = new THREE.Shape(); ring.forEach((p, i) => i ? s.lineTo(p[0], -p[1]) : s.moveTo(p[0], -p[1])); return s; }
  _ground() {
    const H = this.map.half + 60;
    const base = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), new THREE.MeshStandardMaterial({ color: 0x8d8f86, roughness: 0.95 }));
    base.rotation.x = -Math.PI / 2; base.receiveShadow = true; this.scene.add(base);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x7d8a72, roughness: 1 }));
    far.rotation.x = -Math.PI / 2; far.position.y = -0.05; this.scene.add(far);
    const COL = { garden: 0x6f9a52, grass: 0x78a656, park: 0x5f9447, forest: 0x4d7a3a, wood: 0x4d7a3a, playground: 0xc79a62, pitch: 0x4f9a5a, parking: 0x6e7176, water: 0x3f7fa8 };
    const groups = {};
    for (const g of this.map.ground) {
      if (g.r.length < 3) continue;
      const geo = new THREE.ShapeGeometry(this._shape(g.r)); geo.rotateX(-Math.PI / 2);
      const LAY = { parking: 1, playground: 2, pitch: 3, grass: 4, garden: 5, park: 6, forest: 7, wood: 7, water: 8 };
      geo.translate(0, 0.01 + (LAY[g.k] || 4) * 0.004, 0);
      (groups[g.k] = groups[g.k] || []).push(geo);
    }
    for (const [k, gs] of Object.entries(groups)) {
      const LAY = { parking: 1, playground: 2, pitch: 3, grass: 4, garden: 5, park: 6, forest: 7, wood: 7, water: 8 };
      const mat = new THREE.MeshStandardMaterial({ color: COL[k] || 0x7a9a5a, roughness: k === 'water' ? 0.08 : 0.92, metalness: k === 'water' ? 0.2 : 0,
        polygonOffset: true, polygonOffsetFactor: -(LAY[k] || 4), polygonOffsetUnits: -(LAY[k] || 4) * 4 });   // 平面一層一層疊，遠看才不會閃
      const m = new THREE.Mesh(mergeGeometries(gs), mat); m.receiveShadow = true; this.scene.add(m);
    }
  }
  _ribbon(pts, w, y) {
    const pos = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      pos.push(p[0] - dz * w / 2, y, p[1] + dx * w / 2, p[0] + dz * w / 2, y, p[1] - dx * w / 2);
      if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  _roads() {
    const NOCAR = ['footway', 'cycleway', 'path', 'pedestrian', 'steps'];
    // 路口：別條車道的節點落在這條路上、而且方向不同，就是一個路口
    const carR = this.map.roads.filter(r => r.p.length > 1 && !NOCAR.includes(r.k)), hwOf = r => Math.max(5, r.w || 7) / 2;
    const J = [];                                                          // {x,z,R,major}
    for (const r of carR) for (const o of carR) {
      if (o === r) continue;
      o.p.forEach((q, qi) => {
        for (let i = 1; i < r.p.length; i++) {
          const A = r.p[i - 1], B = r.p[i], dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx * dx + dz * dz; if (!L2) continue;
          const t = Math.max(0, Math.min(1, ((q[0] - A[0]) * dx + (q[1] - A[1]) * dz) / L2)); if (Math.hypot(q[0] - A[0] - dx * t, q[1] - A[1] - dz * t) > 1) continue;
          const C = o.p[qi ? qi - 1 : 1], ox = q[0] - C[0], oz = q[1] - C[1], cs = Math.abs(dx * ox + dz * oz) / (Math.sqrt(L2) * (Math.hypot(ox, oz) || 1));
          if (cs > 0.9) continue;                                          // 同方向＝同一條路的接續，不算路口
          J.push({ x: q[0], z: q[1], R: Math.max(hwOf(o), hwOf(r) * 0.6) + 3, major: hwOf(o) >= 3.2 && hwOf(r) >= 3.2 }); return;
        }
      });
    }
    // 大路口（兩條分隔道路交會）：四個角圍起來的中間也是柏油，不是分隔島
    const hulls = [], used = new Set(), MJ = J.filter(j => j.major);
    MJ.forEach((j, a) => {
      if (used.has(a)) return; const grp = [a]; used.add(a);
      for (let g = 0; g < grp.length; g++) MJ.forEach((k, b) => { if (!used.has(b) && Math.hypot(k.x - MJ[grp[g]].x, k.z - MJ[grp[g]].z) < 30) { used.add(b); grp.push(b); } });
      const pts = [...new Map(grp.map(i => [Math.round(MJ[i].x) + '_' + Math.round(MJ[i].z), [MJ[i].x, MJ[i].z]])).values()]; if (pts.length < 3) return;
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = [], up = []; for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of pts.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      const h = lo.slice(0, -1).concat(up.slice(0, -1)); if (h.length < 3) return;
      const cx = h.reduce((a, p) => a + p[0], 0) / h.length, cz = h.reduce((a, p) => a + p[1], 0) / h.length;
      hulls.push(h.map(p => { const d = Math.hypot(p[0] - cx, p[1] - cz) || 1; return [p[0] + (p[0] - cx) / d * 4, p[1] + (p[1] - cz) / d * 4]; }));
    });
    this._junc = J; this._hulls = hulls;
    const inJunc = (x, z) => J.some(j => Math.hypot(x - j.x, z - j.z) < j.R) || hulls.some(h => this._inside(h, x, z));
    const car = [], walk = [], line = [], curb = [], yellow = [], hullG = [];
    for (const r of this.map.roads) {
      if (r.p.length < 2) continue;
      if (['footway', 'cycleway', 'path', 'pedestrian', 'steps'].includes(r.k)) { walk.push(this._ribbon(r.p, Math.max(2.2, Math.min(r.w, 3.5)), 0.06)); continue; }
      const w = Math.max(5, r.w || 7);
      curb.push(this._ribbon(r.p, w + 2.6, 0.05)); car.push(this._ribbon(r.p, w, 0.08));
      const off = d => r.p.map((p, i) => { const A = r.p[Math.max(0, i - 1)], B = r.p[Math.min(r.p.length - 1, i + 1)], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; return [p[0] - (B[1] - A[1]) / L * d, p[1] + (B[0] - A[0]) / L * d]; });
      // 標線落在別條車道的路面上（路口、並排重疊的車道）就不畫，避免互相交叉重疊
      const clear = (x, z) => { if (inJunc(x, z)) return false; for (const o of this.map.roads) { if (o === r || o.p.length < 2 || NOCAR.includes(o.k)) continue; const hw = Math.max(5, o.w || 7) / 2 + 0.3;
        for (let i = 1; i < o.p.length; i++) { const A = o.p[i - 1], B = o.p[i], dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx * dx + dz * dz; if (!L2) continue; const t = ((x - A[0]) * dx + (z - A[1]) * dz) / L2, e = o.n && o.n === r.n ? 0 : hw / Math.sqrt(L2); if (t < -e || t > 1 + e) continue; if (Math.abs((x - A[0]) * dz - (z - A[1]) * dx) / Math.sqrt(L2) < hw) return false; } } return true; };
      const dash = pts => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s + 3 < L; s += 8) { const t0 = s / L, t1 = (s + 3) / L; if (!clear(lerp(a[0], b[0], (t0 + t1) / 2), lerp(a[1], b[1], (t0 + t1) / 2))) continue; line.push(this._ribbon([[lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)], [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)]], 0.2, 0.11)); } } };
      const solid = (pts, wd) => { let run = []; const flush = () => { if (run.length > 1) yellow.push(this._ribbon(run, wd, 0.11)); run = []; };
        for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 2));
          for (let j = 0; j < n; j++) { const p0 = [lerp(a[0], b[0], j / n), lerp(a[1], b[1], j / n)], p1 = [lerp(a[0], b[0], (j + 1) / n), lerp(a[1], b[1], (j + 1) / n)];
            if (clear((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2)) { if (!run.length) run.push(p0); run.push(p1); } else flush(); } }
        flush(); };
      const major = ['secondary', 'trunk', 'tertiary', 'primary'].includes(r.k);
      if (r.ow) {                                                         // 單向：車道之間畫白虛線
        const n = Math.max(1, Math.min(5, r.ln || Math.round(w / 3.4)));
        if (major || n > 1) for (let j = 1; j < n; j++) dash(off(-w / 2 + w * j / n));
      } else if (major) {                                                  // 雙向：中間雙黃線，每邊兩線道以上再畫白虛線
        solid(off(0.17), 0.14); solid(off(-0.17), 0.14);
        if (w >= 12) { dash(off(w / 4)); dash(off(-w / 4)); }
      } else if (r.k === 'residential' || r.k === 'unclassified') solid(r.p, 0.14);   // 巷道：單黃線
    }
    const tex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#3a3d42'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1600; i++) { const v = 40 + Math.random() * 40 | 0; g.fillStyle = `rgb(${v},${v + 2},${v + 6})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); } });
    this.roadMat = new THREE.MeshStandardMaterial({ color: 0x3b3e43, roughness: 0.9, metalness: 0.0 });
    const add = (gs, mat, lay) => { if (!gs.length) return; Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -lay, polygonOffsetUnits: -lay * 4 }); const m = new THREE.Mesh(mergeGeometries(gs), mat); m.receiveShadow = true; m.renderOrder = lay; this.scene.add(m); };
    add(curb, new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.9 }), 10);
    add(walk, new THREE.MeshStandardMaterial({ color: 0xc8b9a2, roughness: 0.9 }), 11);
    for (const h of hulls) { const g = new THREE.ShapeGeometry(this._shape(h)); g.rotateX(-Math.PI / 2); g.translate(0, 0.08, 0); g.deleteAttribute('uv'); g.computeVertexNormals(); car.push(g); }
    add(car, this.roadMat, 12);
    add(line, new THREE.MeshStandardMaterial({ color: 0xf2f0e6, roughness: 0.6, emissive: 0x222222 }), 14);
    add(yellow, new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.6, emissive: 0x2a2000 }), 15);
  }
  _buildings() {
    const PAL = [0xd9cfbd, 0xc9bca6, 0xb7bcbf, 0xe2d6c2, 0xa89a8a, 0xcdbfa8, 0x9aa6ad, 0xc4a98e, 0x8f9599];
    const tones = PAL.map(c => ({ sides: [], ground: [], col: c }));
    const roofs = [];
    let k = 0;
    for (const b of this.map.buildings) {
      if (b.r.length < 3) continue;
      const h = Math.max(4, b.h || 9) - (b.mh || 0); if (h <= 0.5) continue;
      // 相鄰大樓常共用同一面牆，牆面重疊會閃：每棟往內縮一點點，縮的量輪流不同
      const inset = 0.08 + (k % 3) * 0.12, cx = b.r.reduce((a, p) => a + p[0], 0) / b.r.length, cz = b.r.reduce((a, p) => a + p[1], 0) / b.r.length;
      const ring = b.r.map(p => { const dx = p[0] - cx, dz = p[1] - cz, L = Math.hypot(dx, dz) || 1, f = Math.max(0.5, (L - inset) / L); return [cx + dx * f, cz + dz * f]; });
      const geo = new THREE.ExtrudeGeometry(this._shape(ring), { depth: h + (k % 4) * 0.03, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2); geo.translate(0, b.mh || 0, 0);
      // 側面和屋頂分開（ExtrudeGeometry 的群組 0 是上下蓋、1 是側面）
      const gg = geo.groups;
      const pick = which => {
        const src = geo.index ? geo.toNonIndexed() : geo; const keep = [];
        for (const grp of gg) if (grp.materialIndex === which) for (let i = grp.start; i < grp.start + grp.count; i++) keep.push(i);
        const out = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'uv']) {
          const a = src.attributes[name], n = a.itemSize, arr = new Float32Array(keep.length * n);
          keep.forEach((v, i) => { for (let j = 0; j < n; j++) arr[i * n + j] = a.array[v * n + j]; });
          out.setAttribute(name, new THREE.BufferAttribute(arr, n));
        }
        return out;
      };
      roofs.push(pick(0));
      const tone = tones[(k++ * 7 + b.r.length) % tones.length], y0 = b.mh || 0, H = h + ((k - 1) % 4) * 0.03;
      const gH = y0 < 1 && H >= 6 ? 3.6 : 0, nf = Math.max(1, Math.round((H - gH) / 3.1));
      const n = ring.length; let area = 0; for (let i = 0; i < n; i++) { const A = ring[i], B = ring[(i + 1) % n]; area += A[0] * B[1] - B[0] * A[1]; }
      const sg = area > 0 ? 1 : -1; let seed = k * 13;
      for (let i = 0; i < n; i++) {
        const A = ring[i], B = ring[(i + 1) % n], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz); if (L < 0.05) continue;
        const nx = dz / L * sg, nz = -dx / L * sg, bays = Math.round(L / 3.5);
        const u0 = bays ? (seed = (seed * 5 + 3) % 4) : 0.02, u1 = bays ? u0 + bays : 0.12;   // 太窄的牆不放窗
        const quad = (ya, yb, va, vb, ua, ub, list) => {
          const P = sg > 0 ? [A, B] : [B, A], U = sg > 0 ? [ua, ub] : [ub, ua];
          const pos = [P[0][0], ya, P[0][1], P[0][0], yb, P[0][1], P[1][0], yb, P[1][1], P[0][0], ya, P[0][1], P[1][0], yb, P[1][1], P[1][0], ya, P[1][1]];
          const uv = [U[0], va, U[0], vb, U[1], vb, U[0], va, U[1], vb, U[1], va];
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
          g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 2, 3, 4, 5].flatMap(() => [nx, 0, nz]), 3)); list.push(g);
        };
        const v0 = (k * 3) % 4;
        quad(y0 + gH, y0 + H, v0, v0 + nf, u0, u1, tone.sides);
        if (gH) quad(y0, y0 + gH, 0, 1, bays ? u0 : 0.02, bays ? u1 : 0.1, tone.ground);
      }
    }
    this.litMats = [];
    for (const t of tones) {
      const c = '#' + t.col.toString(16).padStart(6, '0');
      for (const [list, mk, rx, ry] of [[t.sides, facadeTex, 1 / 4, 1 / 4], [t.ground, groundTex, 1 / 4, 1]]) {
        if (!list.length) continue;
        const map = mk(c, false), em = mk(c, true);
        for (const x of [map, em]) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rx, ry); }
        const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.75, side: THREE.DoubleSide });
        this.litMats.push(mat);
        const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = m.receiveShadow = true; this.scene.add(m); (this.bld = this.bld || []).push(m);
      }
    }
    const roof = new THREE.Mesh(mergeGeometries(roofs), new THREE.MeshStandardMaterial({ color: 0x8b8d8f, roughness: 0.9 }));
    roof.castShadow = roof.receiveShadow = true; this.scene.add(roof);
  }
  _greenery() {
    // 行道樹：沿著車道兩側每 14 公尺一棵；公園綠地裡撒一些
    const spots = [];
    for (const r of this.map.roads) {
      if (!['secondary', 'residential', 'tertiary', 'unclassified'].includes(r.k)) continue;
      const w = Math.max(5, r.w || 7) / 2 + 2.6;
      for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], b = r.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 4) continue;
        const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        for (let s = 6; s < L - 4; s += 14) for (const sd of [1, -1]) { const x = lerp(a[0], b[0], s / L) + nx * w * sd, z = lerp(a[1], b[1], s / L) + nz * w * sd; if (this._offRoad(x, z)) spots.push([x, z]); }
      }
    }
    let seed = 3; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    for (const g of this.map.ground) {
      if (!['park', 'garden', 'forest', 'wood', 'grass'].includes(g.k) || g.r.length < 3) continue;
      const xs = g.r.map(p => p[0]), zs = g.r.map(p => p[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const n = Math.min(14, ((x1 - x0) * (z1 - z0)) / 180 | 0);
      for (let i = 0; i < n; i++) { const x = lerp(x0, x1, rnd()), z = lerp(z0, z1, rnd()); if (this._inside(g.r, x, z) && this._offRoad(x, z)) spots.push([x, z]); }
    }
    for (const t of this.map.trees) { const q = this._curb(t); if (q && !this.map.buildings.some(b => (b.mh || 0) < 1 && this._inside(b.r, q[0], q[1]))) spots.push(q); }
    const trunk = new THREE.CylinderGeometry(0.18, 0.26, 2.6, 6); trunk.translate(0, 1.3, 0);
    const parts = [[0, 3.7, 0, 1.55], [0.9, 3.3, 0.3, 1.1], [-0.8, 3.4, -0.4, 1.15], [0.1, 4.5, -0.2, 1.05]].map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, 2); g.translate(x, y, z); return g; });
    const crown = mergeGeometries(parts);
    const tm = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x5b4433, roughness: 1 }), spots.length);
    const cm = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    spots.forEach((p, i) => {
      const s = 0.75 + rnd() * 0.4; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6);
      m4.compose(new THREE.Vector3(p[0], 0, p[1]), q, new THREE.Vector3(s, s * (0.9 + rnd() * 0.3), s)); tm.setMatrixAt(i, m4); cm.setMatrixAt(i, m4);
      cm.setColorAt(i, col.setHSL(0.25 + rnd() * 0.07, 0.42, 0.24 + rnd() * 0.08));
    });
    for (const m of [tm, cm]) { m.castShadow = true; m.receiveShadow = true; this.scene.add(m); }
    this.trees = cm;
  }
  // 落在車道上的樹、路燈移到路邊（真實資料裡它們在分隔島上，這裡的馬路沒有畫分隔島）
  _curb(p) {
    if (!this._cs) { this._cs = []; for (const r of this.map.roads) { if (['footway', 'pedestrian', 'cycleway'].includes(r.k)) continue; for (let i = 1; i < r.p.length; i++) this._cs.push([r.p[i - 1], r.p[i], r.w]); } }
    let x = p[0], z = p[1];
    for (let pass = 0; pass < 3; pass++) {
      let hit = null;
      for (const [A, B, w] of this._cs) {
        const dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / L2));
        const cx = A[0] + dx * t, cz = A[1] + dz * t, d = Math.hypot(x - cx, z - cz);
        if (d < w / 2 + 0.6 && (!hit || d - w / 2 < hit.m)) hit = { m: d - w / 2, cx, cz, d, w, nx: -dz / Math.sqrt(L2), nz: dx / Math.sqrt(L2) };
      }
      if (!hit) return (this._hulls || []).some(h => this._inside(h, x, z)) ? null : [x, z];
      let ux = hit.d > 0.05 ? (x - hit.cx) / hit.d : hit.nx, uz = hit.d > 0.05 ? (z - hit.cz) / hit.d : hit.nz;
      x = hit.cx + ux * (hit.w / 2 + 1.5); z = hit.cz + uz * (hit.w / 2 + 1.5);
    }
    return null;                                                        // 路口正中間，移不出去就不放
  }
  _inBld(x, z) {
    if (!this._bb) this._bb = this.map.buildings.filter(b => (b.mh || 0) < 1 && b.r.length > 2).map(b => { const xs = b.r.map(p => p[0]), zs = b.r.map(p => p[1]); return [Math.min(...xs) - 0.6, Math.max(...xs) + 0.6, Math.min(...zs) - 0.6, Math.max(...zs) + 0.6, b.r]; });
    for (const b of this._bb) if (x > b[0] && x < b[1] && z > b[2] && z < b[3]) { if (this._inside(b[4], x, z)) return true; for (const [ox, oz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) if (this._inside(b[4], x + ox, z + oz)) return true; }
    return false;
  }
  _offRoad(x, z) { if ((this._hulls || []).some(h => this._inside(h, x, z))) return false; const q = this._curb([x, z]); return !!q && q[0] === x && q[1] === z; }   // 不在車道上才種
  _inside(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  _lamps() {
    const L = this.map.lights.filter(p => p.length < 3).map(p => this._curb(p)).filter(Boolean);
    const pole = new THREE.CylinderGeometry(0.08, 0.12, 6, 6); pole.translate(0, 3, 0);
    const head = new THREE.SphereGeometry(0.35, 10, 8); head.translate(0, 6.1, 0);
    const pm = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x55595e, metalness: 0.6, roughness: 0.4 }), L.length);
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffd28a, emissiveIntensity: 0.2 });
    const hm = new THREE.InstancedMesh(head, this.lampMat, L.length); const m4 = new THREE.Matrix4();
    L.forEach((p, i) => { m4.makeTranslation(p[0], 0, p[1]); pm.setMatrixAt(i, m4); hm.setMatrixAt(i, m4); });
    pm.castShadow = true; this.scene.add(pm, hm);
  }

  // ---------- 天氣與時間 ----------
  _rain() {
    const N = 9000, pos = new Float32Array(N * 6);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rainLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaac4dd, transparent: true, opacity: 0.5 }));
    this.rainLines.frustumCulled = false; this.scene.add(this.rainLines);
    this.drops = Array.from({ length: N }, () => ({ x: 0, y: -99, z: 0, v: 0 }));
    // 雨區的烏雲（四個區各一塊）
    this.clouds = ZONES.map((z, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(this.map ? this.map.half : 400, 400), new THREE.MeshBasicMaterial({ color: 0x2a3340, transparent: true, opacity: 0, depthWrite: false }));
      m.rotation.x = Math.PI / 2; m.position.set((i % 2 ? 1 : -1) * 200, 140, (i < 2 ? -1 : 1) * 200); this.scene.add(m); return m;
    });
  }
  setWeather(wx, tod) {
    this.wx = wx || { type: 'sun', zones: [] }; if (tod != null) this.tod = tod;
  }
  _applyLight(dt) {
    const wx = this.wx, t = this.tod;                       // tod 0=早上 1=晚上
    const ang = lerp(0.25, 2.9, t), dayK = Math.max(0, Math.sin(ang));
    const tgt = this.ctl.target;
    this.sun.position.set(tgt.x + Math.cos(ang) * 260, 40 + dayK * 260, tgt.z + 140);
    this.sun.target.position.copy(tgt);
    const rainHere = (wx.type === 'rain' || wx.type === 'typhoon') && wx.zones.includes(zoneOf(tgt.x, tgt.z));
    const k = rainHere ? (wx.type === 'typhoon' ? 0.25 : 0.4) : 1;
    const warm = wx.type === 'hot' ? 1 : 0;
    this.sun.intensity = lerp(this.sun.intensity, (0.25 + 1.9 * dayK) * k * (1 + 0.12 * warm), dt * 2);
    this.sun.color.setHSL(lerp(0.07, 0.11, dayK), lerp(0.9, 0.35, dayK) + 0.2 * warm, lerp(0.6, 0.93, dayK));
    this.hemi.intensity = lerp(this.hemi.intensity, (0.18 + 0.5 * dayK) * (rainHere ? 0.75 : 1), dt * 2);
    const top = new THREE.Color().setHSL(0.6, 0.55, lerp(0.12, 0.55, dayK)), bot = new THREE.Color().setHSL(lerp(0.05, 0.58, dayK), 0.55, lerp(0.35, 0.86, dayK));
    if (rainHere) { top.lerp(new THREE.Color(0x4a525c), 0.7); bot.lerp(new THREE.Color(0x7d8690), 0.7); }
    if (warm) bot.lerp(new THREE.Color(0xffe2b0), 0.35);
    this.sky.material.uniforms.top.value.lerp(top, dt * 2); this.sky.material.uniforms.bot.value.lerp(bot, dt * 2);
    this.scene.fog.color.copy(this.sky.material.uniforms.bot.value);
    this.scene.fog.near = rainHere ? 50 : 650; this.scene.fog.far = rainHere ? 380 : 2300;
    const night = 1 - Math.min(1, dayK * 1.6);
    this.litMats && this.litMats.forEach(m => m.emissiveIntensity = night * 1.4);
    this.shopLights && this.shopLights.forEach(l => l.intensity = night * 9);
    if (this.lampMat) this.lampMat.emissiveIntensity = 0.2 + night * 3;
    if (this.roadMat) this.roadMat.roughness = lerp(this.roadMat.roughness, rainHere ? 0.58 : 0.9, dt);
    this.renderer.toneMappingExposure = lerp(0.75, 1.0, dayK);
    this.clouds.forEach((c, i) => { const on = (wx.type === 'rain' || wx.type === 'typhoon') && wx.zones.includes(ZONES[i]); c.material.opacity = lerp(c.material.opacity, on ? 0.55 : 0, dt * 1.5); });
    // 雨滴：只在下雨的區、鏡頭附近
    const a = this.rainLines.geometry.attributes.position.array, R = 90, wind = wx.type === 'typhoon' ? 9 : 1.5;
    this.drops.forEach((d, i) => {
      if (d.y < 0) {
        const x = tgt.x + (Math.random() - 0.5) * 2 * R, z = tgt.z + (Math.random() - 0.5) * 2 * R;
        const on = (wx.type === 'rain' || wx.type === 'typhoon') && wx.zones.includes(zoneOf(x, z)) && Math.random() < (wx.type === 'typhoon' ? 1 : 0.75);
        if (on) { d.x = x; d.z = z; d.y = 20 + Math.random() * 40; d.v = 28 + Math.random() * 10; } else { d.y = -1; a[i * 6 + 1] = a[i * 6 + 4] = -50; return; }
      }
      d.y -= d.v * dt; d.x += wind * dt;
      a[i * 6] = d.x; a[i * 6 + 1] = d.y; a[i * 6 + 2] = d.z; a[i * 6 + 3] = d.x - wind * 0.04; a[i * 6 + 4] = d.y + 1.1; a[i * 6 + 5] = d.z;
    });
    this.rainLines.geometry.attributes.position.needsUpdate = true;
    if (this.trees && wx.type === 'typhoon') this.trees.rotation.z = Math.sin(performance.now() / 300) * 0.004;
  }

  // ---------- 重播 ----------
  path(a, b) {                                        // 兩個路口之間的最短路線（BFS）
    if (a === b) return [a];
    const prev = new Int32Array(this.nodes.length).fill(-1); prev[a] = a; const q = [a];
    for (let h = 0; h < q.length; h++) { const u = q[h]; if (u === b) break; for (const v of this.adj[u]) if (prev[v] < 0) { prev[v] = u; q.push(v); } }
    if (prev[b] < 0) return [a, b];
    const out = [b]; while (out[out.length - 1] !== a) out.push(prev[out[out.length - 1]]); return out.reverse();
  }
  setPlayers(players) {
    for (const r of this.riders) this.scene.remove(r.obj, r.tag);
    this.riders = players.map((p, i) => {
      const col = p.color != null ? p.color : TEAM[i % TEAM.length];
      const obj = SK.clone(this.riderTpl.scene);
      obj.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); const n = o.material.name || ''; if (n.startsWith('tint_') && n !== 'tint_body') { o.material.color.setHex(col); if (n.includes('tint_vest')) o.material.color.multiplyScalar(0.62); } if (o.isSkinnedMesh) o.frustumCulled = false; } });
      const mix = new THREE.AnimationMixer(obj); const clip = n => this.riderTpl.animations.find(a => a.name === n);
      const act = {}; for (const n of ['Ride', 'Handoff', 'Cheer', 'Wave']) if (clip(n)) { act[n] = mix.clipAction(clip(n)); }
      act.Ride && act.Ride.play();
      const tag = labelSprite(p.name, col);
      this.scene.add(obj, tag);
      return { obj, tag, mix, act, col, name: p.name, pos: new THREE.Vector3(), head: 0, pose: 'Ride' };
    });
  }
  pose(i, name) {
    const r = this.riders[i]; if (!r || r.pose === name || !r.act[name]) return;
    const from = r.act[r.pose]; const to = r.act[name]; to.reset(); to.setLoop(name === 'Ride' ? THREE.LoopRepeat : THREE.LoopOnce, 1); to.clampWhenFinished = true;
    to.play(); if (from) to.crossFadeFrom(from, 0.25, false); r.pose = name;
    if (name !== 'Ride') setTimeout(() => this.pose(i, 'Ride'), 1300);
  }
  // 兩個相鄰路口之間真正的道路折線（含彎道）和路寬
  edgeLine(a, b) {
    const k = a < b ? a + '_' + b : b + '_' + a, sh = this.eShape.get(k);
    if (!sh) return { pts: [[this.nodes[a].x, this.nodes[a].z], [this.nodes[b].x, this.nodes[b].z]], w: 7 };
    return { pts: a < b ? sh : sh.slice().reverse(), w: this.eWidth.get(k) || 7 };
  }
  // 這一回合某台車走的整條線：[{x,z,w}]，照引擎記錄的實際路口順序
  _track(frames, k, i) {
    const pre = frames[k].state.p[i], cur = frames[Math.min(k + 1, frames.length - 1)].state.p[i];
    let seq = cur.path && cur.path.length ? [pre.node, ...cur.path] : (pre.node === cur.node ? [pre.node] : this.path(pre.node, cur.node));
    const out = [];
    for (let j = 1; j < seq.length; j++) { const e = this.edgeLine(seq[j - 1], seq[j]); e.pts.forEach((q, n) => { if (n || !out.length) out.push({ x: q[0], z: q[1], w: e.w }); }); }
    let L = 0; const cum = [0]; for (let j = 1; j < out.length; j++) { L += Math.hypot(out[j].x - out[j - 1].x, out[j].z - out[j - 1].z); cum.push(L); }
    return { pts: out, cum, L, moved: out.length > 1 && L > 0.5 };
  }
  // 依重播資料把每台車放到第 k 回合的位置；f 是 0~1 的回合內進度
  // 連續前進時等速不停頓；只有真的停下來（等單、塞車）前後才減速、加速。車靠右騎，停車時停在路邊或店門口。
  place(frames, k, f) {
    const last = frames.length - 1, cur = frames[Math.min(k + 1, last)].state;
    cur.p.forEach((p, i) => {
      const r = this.riders[i]; if (!r) return;
      if (r._pk !== k || r._pf !== frames) {
        r._pk = k; r._pf = frames; r._tr = this._track(frames, k, i);
        r._mPrev = k > 0 && this._track(frames, k - 1, i).moved; r._mNext = k + 1 < last && this._track(frames, k + 1, i).moved;
      }
      const tr = r._tr; f = Math.max(0, Math.min(1, f));
      if (tr.moved) {
        const eIn = t => t * t * (2 - t), eOut = t => 1 - eIn(1 - t);
        const u = r._mPrev && r._mNext ? f : !r._mPrev && !r._mNext ? ease(f) : !r._mPrev ? eIn(f) : eOut(f);
        const s = u * tr.L; let j = 1; while (j < tr.cum.length - 1 && tr.cum[j] < s) j++;
        const A = tr.pts[j - 1], B = tr.pts[j], seg = tr.cum[j] - tr.cum[j - 1] || 1, t = (s - tr.cum[j - 1]) / seg;
        const dx = (B.x - A.x) / seg, dz = (B.z - A.z) / seg;
        const lane = Math.max(0.9, Math.min(3.6, B.w * 0.25));               // 靠右騎
        const bx = A.x + (B.x - A.x) * t, bz = A.z + (B.z - A.z) * t;
        let ln = lane; while (ln > -4 && this._inBld(bx - dz * ln, bz + dx * ln)) ln -= 0.6;   // 窄巷貼著房子時往另一邊靠
        r.pos.set(bx - dz * ln, 0, bz + dx * ln);
        r.head = Math.atan2(dx, dz); r._dir = [dx, dz]; r._w = B.w; r.moving = true;
      } else {
        const n = this.nodes[p.node], door = this.door && this.door[p.node];
        const same = cur.p.filter((q, jj) => jj < i && q.node === p.node && !(q.path && q.path.length)).length;
        if (door) {                                                       // 在店門口排成一排
          const off = (same - 1) * 1.3;
          r.pos.set(door.x - door.nz * off, 0, door.z + door.nx * off); r.head = Math.atan2(-door.nx, -door.nz);
        } else {
          const d = r._dir || [0, 1], w = r._w || 7, side = Math.max(1.2, w / 2 - 0.9);
          r.pos.set(n.x - d[1] * side - d[0] * same * 2.2, 0, n.z + d[0] * side - d[1] * same * 2.2); r.head = Math.atan2(d[0], d[1]);
        }
        r.moving = false;
      }
    });
  }
  setPins(list) {                                    // list: [{xy, color, text, kind}]
    for (const p of this.pins) this.scene.remove(p);
    this.pins = list.map(o => {
      const g = new THREE.Group(); const c = o.color || 0xffc845;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 14), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6 }));
      cone.rotation.x = Math.PI; cone.position.y = 1.6; g.add(cone);
      if (o.text) { const s = labelSprite(o.text, c); s.position.y = 4.3; s.scale.multiplyScalar(0.8); g.add(s); }
      g.position.set(o.xy[0], o.y || 0, o.xy[1]); g.userData.base = Math.random() * 6; this.scene.add(g); return g;
    });
  }
  // 餐廳做成路邊的店面：貼在最近那棟房子面向馬路的牆上（招牌、遮雨棚、亮著的店門），沒有房子就蓋一間小店
  setRestaurants(rest) {
    for (const s of this.restSigns || []) this.scene.remove(s); this.shopLights = [];
    const KC = { 便當: '#c0392b', 炸物: '#d35400', 麵食: '#8e5a2b', 咖哩: '#b8860b', 早餐: '#16a085', 飲料: '#2e86c1' };
    this.door = {};
    const glass = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#ffe7b8'; g.fillRect(0, 0, w, h); g.fillStyle = '#5a4632'; g.fillRect(0, 0, w, 8); for (const x of [0, 84, 170, 248]) g.fillRect(x, 0, 8, h); g.fillStyle = 'rgba(120,80,30,.35)'; g.fillRect(8, 70, 76, 58); g.fillRect(178, 60, 70, 68); });
    this.restSigns = rest.map(r => {
      const g = new THREE.Group(), P = this.nodes[r.node], col = KC[r.kind] || '#444';
      // 找最近、夠寬、而且店面整個放得下的牆；店面一定和牆面平行
      const raw = (x, z) => this.map.buildings.some(b => (b.mh || 0) < 1 && this._inside(b.r, x, z));
      const cands = [];
      for (const b of this.map.buildings) {
        if ((b.mh || 0) >= 1) continue;
        for (let i = 0; i < b.r.length; i++) {
          const A = b.r[i], B = b.r[(i + 1) % b.r.length], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz); if (L < 5) continue;
          const W0 = Math.min(7.5, L * 0.9), m = W0 / 2 / L + 0.02, t = Math.max(m, Math.min(1 - m, ((P.x - A[0]) * dx + (P.z - A[1]) * dz) / (L * L)));
          const x = A[0] + dx * t, z = A[1] + dz * t, d = Math.hypot(P.x - x, P.z - z); if (d > 45) continue;
          let nx = dz / L, nz = -dx / L; if ((P.x - x) * nx + (P.z - z) * nz < 0) { nx = -nx; nz = -nz; }
          cands.push({ d, x, z, nx, nz, tx: dx / L, tz: dz / L, len: L, W: W0, h: b.h || 9 });
        }
      }
      cands.sort((a, b) => a.d - b.d);
      const DEP = 1.0;
      const fits = c => [-1, 0, 1].every(k => [0.5, 1.2, DEP + 0.3].every(o => { const x = c.x + c.tx * c.W / 2 * k + c.nx * o, z = c.z + c.tz * c.W / 2 * k + c.nz * o; return !raw(x, z) && this._offRoad(x, z); }));
      let best = cands.find(fits) || cands.find(c => [-1, 0, 1].every(k => [0.5, 1.6].every(o => !raw(c.x + c.tx * c.W / 2 * k + c.nx * o, c.z + c.tz * c.W / 2 * k + c.nz * o)))) || null;
      const deep = !!(best && fits(best));
      let W = 7;
      if (!best) {                                                     // 附近沒房子：路邊小店
        const nb = this.adj[r.node][0], Q = this.nodes[nb], dx = Q.x - P.x, dz = Q.z - P.z, L = Math.hypot(dx, dz) || 1;
        const nx = -dz / L, nz = dx / L, off = 9;
        best = { x: P.x - nx * off, z: P.z - nz * off, nx, nz, len: 8, h: 3.6 };
        const hut = new THREE.Mesh(new THREE.BoxGeometry(7, 3.6, 4), new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.8 })); hut.position.set(0, 1.8, -2.05); hut.castShadow = true; g.add(hut);
      }
      W = best.W || 7;
      const KI = ['便當', '炸物', '麵食', '咖哩', '早餐', '飲料'].indexOf(r.kind);
      let D = 0.12;
      if (deep && KI >= 0 && this.shopInt && this.shopInt[KI]) {     // 立體店鋪：從牆面往外凸出的店門，門口看進去是有景深的店內
        D = DEP; const S = Math.min(W, 4.6), H = 3.6, OP = 2.75, ox = (KI % 3) * 512, oy = (KI / 3 | 0) * 512;
        const col = ['#e2702a', '#d4372b', '#8a5a2e', '#c4902a', '#3f84c4', '#3fae98'][KI];   // 和店內圖的配色一致
        const std = o => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
        const cut = (img, sx, sy, sw, sh, w, h, alpha) => { const t = canvasTex(w, h, (c) => c.drawImage(img, sx, sy, sw, sh, 0, 0, w, h)); return t; };
        const plane = (w, h, mat, x, y, z, ry = 0, rx = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.receiveShadow = true; g.add(m); return m; };
        // 店內景深圖：一點透視的整間店，填滿門口開口；裁掉上方天花板一部分，讓比例對上開口
        const img = this.shopInt[KI], iw = img.width, ih = img.height, ow = S - 0.2, asp = ow / OP;
        const chh = Math.min(ih, Math.round(iw / asp)), cww = Math.min(iw, Math.round(ih * asp));
        const back = cut(img, (iw - cww) / 2, ih - chh, cww, chh, 1024, Math.round(1024 / asp));
        plane(ow, OP, std({ map: back, emissiveMap: back, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.9 }), 0, OP / 2, 0.05).name = 'shopInterior';
        plane(S, H - OP, std({ color: 0x3d3f43 }), 0, (H + OP) / 2, 0.05);
        // 側牆、天花板、地板
        const tile = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#e9e4da'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(0,0,0,.12)'; c.lineWidth = 2; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32, h); c.stroke(); c.beginPath(); c.moveTo(0, i * 32); c.lineTo(w, i * 32); c.stroke(); } });
        tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.repeat.set(D / 0.8, H / 0.8);
        const side = std({ map: tile, color: 0xf4efe6, side: THREE.DoubleSide });
        plane(D, H, side, -S / 2, H / 2, D / 2, Math.PI / 2); plane(D, H, side, S / 2, H / 2, D / 2, -Math.PI / 2);
        const flo = tile.clone(); flo.repeat.set(S / 0.6, D / 0.6); flo.needsUpdate = true;
        plane(S, D, std({ map: flo, color: 0xcfc8bb }), 0, 0.03, D / 2, 0, -Math.PI / 2);
        plane(S, D, std({ color: 0x575b60, side: THREE.DoubleSide }), 0, H, D / 2, 0, Math.PI / 2);
        plane(S * 0.7, 0.18, std({ color: 0xfff4dc, emissive: 0xfff1cf, emissiveIntensity: 1.2 }), 0, H - 0.02, D * 0.45, 0, Math.PI / 2);
        // 門面：兩側柱子、上方招牌板（寫店名）、遮雨棚
        const frame = std({ color: col, roughness: 0.6 });
        for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, H, 0.22), frame); p.position.set(sx * (S / 2 - 0.05), H / 2, D); p.castShadow = true; g.add(p); }
        const signT = canvasTex(512, 128, (c, w, h) => {
          c.fillStyle = col; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(0, h - 10, w, 10); c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(0, 0, w, 8);
          let fs = 64; c.font = `900 ${fs}px "Noto Sans TC", sans-serif`; while (c.measureText(r.name).width > 440 && fs > 30) { fs -= 4; c.font = `900 ${fs}px "Noto Sans TC", sans-serif`; }
          c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 8; c.strokeStyle = 'rgba(40,20,5,.7)'; c.strokeText(r.name, w / 2, h / 2 + 2); c.fillStyle = '#fff'; c.fillText(r.name, w / 2, h / 2 + 2);
        });
        const fas = new THREE.Mesh(new THREE.BoxGeometry(S + 0.1, H - OP, 0.25), [0, 1, 2, 3, 4, 5].map(i => i === 4 ? std({ map: signT, emissiveMap: signT, emissive: 0xffffff, emissiveIntensity: 0.3 }) : frame));
        fas.position.set(0, (H + OP) / 2, D); fas.castShadow = true; g.add(fas);
        const stripe = canvasTex(256, 32, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#fbf6ea' : col; c.fillRect(i * 32, 0, 32, h); } });
        const awn = new THREE.Mesh(new THREE.BoxGeometry(S + 0.3, 0.06, 1.1), std({ map: stripe, side: THREE.DoubleSide }));
        awn.position.set(0, OP + 0.05, D + 0.5); awn.rotation.x = 0.32; awn.castShadow = true; g.add(awn);
        // 屋頂蓋住，從上面看不會看到空的
        const roof = new THREE.Mesh(new THREE.BoxGeometry(S + 0.1, 0.12, D + 0.05), std({ color: 0x8a8f95 })); roof.position.set(0, H + 0.06, D / 2); roof.castShadow = true; g.add(roof);
        // 晚上店裡亮燈
        const pl = new THREE.PointLight(0xffe2b0, 0, 7, 1.6); pl.position.set(0, H - 0.5, D * 0.55); g.add(pl); (this.shopLights = this.shopLights || []).push(pl);
      } else if (this.shopImg && KI >= 0) {                                    // 放不下立體店的位置：整面貼圖，招牌位置寫上店名
        const S = Math.min(W, 5.6), tex = canvasTex(512, 512, (c, w, h) => {
          c.drawImage(this.shopImg, (KI % 3) * 512, (KI / 3 | 0) * 512, 512, 512, 0, 0, w, h);
          let fs = 58; c.font = `900 ${fs}px "Noto Sans TC", sans-serif`; while (c.measureText(r.name).width > 380 && fs > 30) { fs -= 4; c.font = `900 ${fs}px "Noto Sans TC", sans-serif`; }
          c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 9; c.strokeStyle = 'rgba(60,30,10,.85)'; c.strokeText(r.name, w / 2, 138); c.fillStyle = '#fff'; c.fillText(r.name, w / 2, 138);
        });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(S, S), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.85 }));
        face.position.set(0, S / 2, 0.12); g.add(face);
        const lip = new THREE.Mesh(new THREE.BoxGeometry(S + 0.3, 0.16, 1.1), new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 })); lip.position.set(0, S * 0.955, 0.55); lip.rotation.x = 0.3; lip.castShadow = true; g.add(lip);
      } else {
      const front = new THREE.Mesh(new THREE.PlaneGeometry(W, 2.9), new THREE.MeshStandardMaterial({ map: glass, emissiveMap: glass, emissive: 0xffffff, emissiveIntensity: 0.55 })); front.position.set(0, 1.45, 0.06); g.add(front);
      const awn = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.18, 1.6), new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 })); awn.position.set(0, 3.05, 0.8); awn.rotation.x = 0.22; awn.castShadow = true; g.add(awn);
      const board = new THREE.Mesh(new THREE.BoxGeometry(W, 1.5, 0.2), [0, 1, 2, 3, 4, 5].map(i => new THREE.MeshStandardMaterial(i === 4 ? { map: signTex(r.name, r.kind, col), emissive: 0xffffff, emissiveMap: signTex(r.name, r.kind, col), emissiveIntensity: 0.35 } : { color: 0x2a2a2a })));
      board.position.set(0, 4.15, 0.16); g.add(board);
      }
      g.position.set(best.x, 0, best.z); g.rotation.y = Math.atan2(best.nx, best.nz); this.scene.add(g);
      this.door[r.node] = { x: best.x + best.nx * (D + 2.4), z: best.z + best.nz * (D + 2.4), nx: best.nx, nz: best.nz, sx: best.x + best.nx * (D + 0.4), sz: best.z + best.nz * (D + 0.4) };
      return g;
    });
  }
  popAt(xy, text, color = '#ffd84a') { this.pops.push({ x: xy[0], z: xy[1], text, color, t: 0 }); }
  focus(i) { this.follow = i; this._fh = null; }
  overview() { this.follow = -1; this.ctl.target.set(0, 0, 0); this.cam.position.set(260, 320, 380); }

  _tick(step) {
    const raw = step || this.clock.getDelta(), dt = Math.min(0.5, raw);   // 畫面更新慢的電腦，鏡頭和車子也要跟得上比賽時間
    if (this.onFrame) this.onFrame(Math.min(0.5, raw));          // 比賽時間照真實時間走，慢的電腦也不會變慢動作
    for (const r of this.riders) {
      r.obj.position.lerp(r.pos, Math.min(1, dt * (r.moving ? 14 : 5)));
      let d = r.head - r.obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); r.obj.rotation.y += d * Math.min(1, dt * 8);
      r.tag.position.set(r.obj.position.x, r.obj.position.y + 2.7, r.obj.position.z);
      const dist = this.cam.position.distanceTo(r.obj.position); r.tag.scale.set(4.2, 1.18, 1).multiplyScalar(Math.max(1, dist / 45));
      r.mix.update(dt);
    }
    if (this.idle) { const a = performance.now() / 60000; this.cam.position.set(Math.cos(a) * 420, 260, Math.sin(a) * 420); this.ctl.target.set(0, 0, 0); }
    if (this.follow >= 0 && this.riders[this.follow]) {          // 跟車：從斜後上方看，鏡頭不會鑽進房子
      const r = this.riders[this.follow], p = r.obj.position, h = r.obj.rotation.y;
      // 行進方向慢慢跟，轉彎時鏡頭不會猛甩；被房子擋住就換高一點的角度
      this._fh = this._fh == null ? h : this._fh + Math.atan2(Math.sin(h - this._fh), Math.cos(h - this._fh)) * Math.min(1, dt * 2);
      const fh = this._fh, from = new THREE.Vector3(p.x, p.y + 1.5, p.z); this._ray = this._ray || new THREE.Raycaster();
      let want = null;
      for (const [back, up] of [[15, 11], [10, 24], [5, 46], [1, 70], [0.01, 120]]) {
        want = new THREE.Vector3(p.x - Math.sin(fh) * back, p.y + up, p.z - Math.cos(fh) * back);
        const dir = want.clone().sub(from), L = dir.length(); this._ray.set(from, dir.normalize()); this._ray.far = L;
        if (!this.bld || !this._ray.intersectObjects(this.bld, false).length) break;
      }
      this.ctl.target.lerp(new THREE.Vector3(p.x, p.y + 1, p.z), Math.min(1, dt * 5));
      // 鏡頭慢慢移過去的途中如果會被房子擋住（或卡在房子裡），就直接跳到不被擋的位置
      const next = this.cam.position.clone().lerp(want, Math.min(1, dt * 3)), d2 = next.clone().sub(from), L2 = d2.length();
      this._ray.set(from, d2.normalize()); this._ray.far = L2;
      this.cam.position.copy(this.bld && L2 > 0.01 && this._ray.intersectObjects(this.bld, false).length ? want : next);
    }
    const tt = performance.now() / 1000;
    this.pins.forEach(g => { g.children[0].position.y = 1.6 + Math.sin(tt * 3 + g.userData.base) * 0.3; g.children[0].rotation.y += dt * 2; });
    this._applyLight(dt);
    this.ctl.update();
    // 近平面跟著鏡頭距離調整：拉遠時深度精度才夠，地面、道路不會互相閃爍
    const dist = this.cam.position.distanceTo(this.ctl.target), near = Math.min(10, Math.max(0.3, dist * 0.012));
    if (Math.abs(near - this.cam.near) > 0.05) { this.cam.near = near; this.cam.updateProjectionMatrix(); }
    if (!this.noRender) this.composer.render();
    // 金額飄字
    if (this.pops.length && this.popLayer) {
      this.popLayer.innerHTML = '';
      this.pops = this.pops.filter(p => (p.t += dt) < 1.6);
      for (const p of this.pops) {
        const v = new THREE.Vector3(p.x, 3 + p.t * 3, p.z).project(this.cam); if (v.z > 1) continue;
        const e = document.createElement('div'); e.className = 'pop'; e.textContent = p.text; e.style.color = p.color;
        e.style.left = ((v.x + 1) / 2 * 100) + '%'; e.style.top = ((1 - v.y) / 2 * 100) + '%'; e.style.opacity = 1 - p.t / 1.6;
        this.popLayer.appendChild(e);
      }
    } else if (this.popLayer && this.popLayer.childElementCount) this.popLayer.innerHTML = '';
  }
}

// 把引擎的重播資料變成可以播放的時間軸
export class Replay {
  constructor(city, res, names, hooks = {}) {
    this.city = city; this.res = res; this.F = res.frames; this.k = 0; this.f = 0; this.speed = 1; this.playing = true; this.hooks = hooks;
    this.scene = this.F[0].scene; this.done = new Set();
    city.setRestaurants(this.scene.rest);
    city.setPlayers(names.map((n, i) => ({ name: n.name || n, color: n.color })));
    city.place(this.F, 0, 0);
    this.turnSec = 3.4;                                                // 一回合的秒數：慢一點，才來得及看清楚和讀講評
  }
  get T() { return this.F.length - 1; }
  seek(k) { this.k = Math.max(0, Math.min(this.T - 1, k)); this.f = 0; this._turn(); }
  _turn() {
    const st = this.F[Math.min(this.k + 1, this.T)].state, sc = this.scene, city = this.city;
    const wx = st.wx || { type: st.rain ? 'rain' : 'sun', zones: st.rain ? ['西北', '東北', '西南', '東南'] : [] };
    city.setWeather(wx, Math.min(1, this.k / Math.max(1, sc.turns)));
    const N = city.nodes, rn = new Map(sc.rest.map(r => [r.node, r]));
    const byRest = {}; for (const o of st.open) byRest[o[1]] = (byRest[o[1]] || 0) + 1;
    const pins = Object.entries(byRest).map(([n, c]) => { const d = city.door && city.door[n]; return { xy: d ? [d.sx, d.sz] : [N[n].x, N[n].z], text: `${c} 單`, color: 0xffc845, y: 6.4 }; });
    const me = this.hooks.focus ? this.hooks.focus() : -1;               // 我背包裡的單要送到哪裡
    if (me >= 0 && st.p[me]) for (const oid of st.p[me].bag) { const o = st.od && st.od[oid]; if (o) pins.push({ xy: [N[o[1]].x, N[o[1]].z], text: `送這裡 $${o[2]}`, color: city.riders[me] ? city.riders[me].col : 0x4cd98a, y: 0 }); }
    city.setPins(pins);
    for (const e of st.ev) {
      const who = e.who; if (who == null) continue;
      const p = city.riders[who] && city.riders[who].pos;
      if (e.type === 'take') { city.pose(who, 'Handoff'); if (p) city.popAt([p.x, p.z], '取餐', '#ffffff'); }
      if (e.type === 'drop' && p) { const q = e.node != null ? N[e.node] : p; city.popAt([q.x, q.z], e.pay ? `+$${e.pay}` : '逾時 $0', e.kind === 'ok' ? '#ffd84a' : e.kind === 'late' ? '#ffb05a' : '#ff6b6b'); if (e.kind === 'ok') city.pose(who, 'Cheer'); }
      if ((e.type === 'slip' || e.type === 'crowd' || e.type === 'wind') && p) city.popAt([p.x, p.z], e.type === 'slip' ? '打滑' : e.type === 'wind' ? '強風' : '塞車', '#9fd3ff');
    }
    this.hooks.turn && this.hooks.turn(this.k, st);
  }
  tick(dt) {
    if (!this.playing || this.k >= this.T) return;
    this.f += dt * this.speed / this.turnSec;
    if (this.f >= 1) {
      this.f = 0; this.k++;
      if (this.k >= this.T) { this.k = this.T - 1; this.f = 1; this.city.place(this.F, this.k, 1); this.playing = false; this.hooks.end && this.hooks.end(); return; }
      this._turn();
    }
    this.city.place(this.F, this.k, this.f);
  }
}
