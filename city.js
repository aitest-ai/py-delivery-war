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
      const X = x * 64 + 12, Y = y * 64 + 16;
      if (lit) { if (on < 0.45) { g.fillStyle = on < 0.2 ? '#ffd9a0' : '#ffe9c8'; g.fillRect(X, Y, 40, 34); } }
      else {
        const gr = g.createLinearGradient(X, Y, X + 40, Y + 34); gr.addColorStop(0, '#5f7f99'); gr.addColorStop(1, '#2c3e50');
        g.fillStyle = gr; g.fillRect(X, Y, 40, 34); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(X + 3, Y + 3, 10, 28);
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(X - 2, Y + 34, 44, 4);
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
    g.fillStyle = '#fff'; g.font = 'bold 34px "Noto Sans TC", sans-serif'; g.textBaseline = 'middle'; g.fillText(text.slice(0, 6), 34, h / 2 + 1);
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
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.5, 0.92); this.composer.addPass(this.bloom);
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
    const M = this.map; this.nodes = M.nodes.map(p => new THREE.Vector3(p[0], 0, p[1]));
    this.adj = M.nodes.map(() => []); for (const [a, b] of M.edges) { this.adj[a].push(b); this.adj[b].push(a); }
    onProgress(20, '蓋房子');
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
      geo.translate(0, g.k === 'water' ? 0.035 : 0.015 + (g.k === 'parking' ? 0.006 : 0), 0);
      (groups[g.k] = groups[g.k] || []).push(geo);
    }
    for (const [k, gs] of Object.entries(groups)) {
      const mat = new THREE.MeshStandardMaterial({ color: COL[k] || 0x7a9a5a, roughness: k === 'water' ? 0.08 : 0.92, metalness: k === 'water' ? 0.2 : 0 });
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
    const car = [], walk = [], line = [], curb = [];
    for (const r of this.map.roads) {
      if (r.p.length < 2) continue;
      if (['footway', 'cycleway', 'path', 'pedestrian', 'steps'].includes(r.k)) { walk.push(this._ribbon(r.p, Math.max(2.2, Math.min(r.w, 3.5)), 0.05)); continue; }
      const w = Math.max(5, r.w || 7);
      curb.push(this._ribbon(r.p, w + 2.6, 0.04)); car.push(this._ribbon(r.p, w, 0.07));
      if (['secondary', 'trunk', 'tertiary', 'primary'].includes(r.k)) {
        // 中線虛線
        for (let i = 1; i < r.p.length; i++) {
          const a = r.p[i - 1], b = r.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          for (let s = 0; s + 3 < L; s += 8) { const t0 = s / L, t1 = (s + 3) / L; line.push(this._ribbon([[lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)], [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1)]], 0.25, 0.09)); }
        }
      }
    }
    const tex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#3a3d42'; g.fillRect(0, 0, w, h); for (let i = 0; i < 1600; i++) { const v = 40 + Math.random() * 40 | 0; g.fillStyle = `rgb(${v},${v + 2},${v + 6})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); } });
    this.roadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.85, metalness: 0.0 });
    const add = (gs, mat) => { if (!gs.length) return; const m = new THREE.Mesh(mergeGeometries(gs), mat); m.receiveShadow = true; this.scene.add(m); };
    add(curb, new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.9 }));
    add(car, this.roadMat);
    add(walk, new THREE.MeshStandardMaterial({ color: 0xc8b9a2, roughness: 0.9 }));
    add(line, new THREE.MeshStandardMaterial({ color: 0xf2f0e6, roughness: 0.6, emissive: 0x222222 }));
  }
  _buildings() {
    const PAL = [0xd9cfbd, 0xc9bca6, 0xb7bcbf, 0xe2d6c2, 0xa89a8a, 0xcdbfa8, 0x9aa6ad, 0xc4a98e, 0x8f9599];
    const tones = PAL.map(c => ({ sides: [], col: c }));
    const roofs = [];
    let k = 0;
    for (const b of this.map.buildings) {
      if (b.r.length < 3) continue;
      const h = Math.max(4, b.h || 9) - (b.mh || 0); if (h <= 0.5) continue;
      const geo = new THREE.ExtrudeGeometry(this._shape(b.r), { depth: h, bevelEnabled: false });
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
      tones[(k++ * 7 + b.r.length) % tones.length].sides.push(pick(1)); roofs.push(pick(0));
    }
    this.litMats = [];
    for (const t of tones) {
      if (!t.sides.length) continue;
      const c = '#' + t.col.toString(16).padStart(6, '0');
      const map = facadeTex(c, false), em = facadeTex(c, true);
      for (const x of [map, em]) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(1 / 14, 1 / 12); }
      const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.75 });
      this.litMats.push(mat);
      const m = new THREE.Mesh(mergeGeometries(t.sides), mat); m.castShadow = m.receiveShadow = true; this.scene.add(m); (this.bld = this.bld || []).push(m);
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
        for (let s = 6; s < L - 4; s += 14) for (const sd of [1, -1]) spots.push([lerp(a[0], b[0], s / L) + nx * w * sd, lerp(a[1], b[1], s / L) + nz * w * sd]);
      }
    }
    let seed = 3; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    for (const g of this.map.ground) {
      if (!['park', 'garden', 'forest', 'wood', 'grass'].includes(g.k) || g.r.length < 3) continue;
      const xs = g.r.map(p => p[0]), zs = g.r.map(p => p[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const n = Math.min(14, ((x1 - x0) * (z1 - z0)) / 180 | 0);
      for (let i = 0; i < n; i++) { const x = lerp(x0, x1, rnd()), z = lerp(z0, z1, rnd()); if (this._inside(g.r, x, z)) spots.push([x, z]); }
    }
    for (const t of this.map.trees) spots.push(t);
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
  _inside(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  _lamps() {
    const L = this.map.lights.filter(p => p.length < 3);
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
    this.sun.intensity = lerp(this.sun.intensity, (0.25 + 2.6 * dayK) * k * (1 + 0.25 * warm), dt * 2);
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
    if (this.lampMat) this.lampMat.emissiveIntensity = 0.2 + night * 3;
    if (this.roadMat) this.roadMat.roughness = lerp(this.roadMat.roughness, rainHere ? 0.25 : 0.85, dt);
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
  // 依重播資料把每台車放到第 k 回合的位置；f 是 0~1 的回合內進度
  place(frames, k, f) {
    const cur = frames[Math.min(k + 1, frames.length - 1)].state, pre = frames[k].state;
    cur.p.forEach((p, i) => {
      const r = this.riders[i]; if (!r) return;
      const a = pre.p[i].node, b = p.node; const path = r._pk === k ? r._path : (r._pk = k, r._path = this.path(a, b));
      const s = ease(Math.min(1, f)) * (path.length - 1); const j = Math.min(path.length - 2, Math.floor(s));
      let P;
      if (path.length < 2) P = this.nodes[b].clone();
      else { P = this.nodes[path[j]].clone().lerp(this.nodes[path[j + 1]], s - j); const d = this.nodes[path[j + 1]].clone().sub(this.nodes[path[j]]); if (d.lengthSq() > 0.01) r.head = Math.atan2(d.x, d.z); }
      // 同一個路口的車左右錯開
      const same = cur.p.filter((q, jj) => jj < i && q.node === p.node).length;
      P.x += (same % 2 ? 1 : -1) * Math.ceil(same / 2) * 1.6 * Math.cos(r.head); P.z -= (same % 2 ? 1 : -1) * Math.ceil(same / 2) * 1.6 * Math.sin(r.head);
      r.pos.copy(P);
    });
  }
  setPins(list) {                                    // list: [{xy, color, text, kind}]
    for (const p of this.pins) this.scene.remove(p);
    this.pins = list.map(o => {
      const g = new THREE.Group(); const c = o.color || 0xffc845;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 14), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6 }));
      cone.rotation.x = Math.PI; cone.position.y = 1.6; g.add(cone);
      if (o.text) { const s = labelSprite(o.text, c); s.position.y = 4.3; s.scale.multiplyScalar(0.8); g.add(s); }
      g.position.set(o.xy[0], 0, o.xy[1]); g.userData.base = Math.random() * 6; this.scene.add(g); return g;
    });
  }
  setRestaurants(rest) {
    for (const s of this.restSigns || []) this.scene.remove(s);
    const KC = { 便當: '#c0392b', 炸物: '#d35400', 麵食: '#8e5a2b', 咖哩: '#b8860b', 早餐: '#16a085', 飲料: '#2e86c1' };
    this.restSigns = rest.map(r => {
      const g = new THREE.Group(); const p = this.nodes[r.node];
      const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.2), new THREE.MeshStandardMaterial({ map: signTex(r.name, r.kind, KC[r.kind] || '#444'), emissive: 0xffffff, emissiveIntensity: 0.25, side: THREE.DoubleSide }));
      board.position.y = 5.2; g.add(board);
      const poleG = new THREE.CylinderGeometry(0.1, 0.1, 5, 6); poleG.translate(0, 2.5, 0);
      for (const s of [-3, 3]) { const m = new THREE.Mesh(poleG, new THREE.MeshStandardMaterial({ color: 0x333 })); m.position.x = s; g.add(m); }
      const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.8, 40), new THREE.MeshBasicMaterial({ color: KC[r.kind] || '#fff', transparent: true, opacity: 0.6 }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; g.add(ring);
      g.position.copy(p); g.lookAt(p.x + 1, 0, p.z + 1); this.scene.add(g); g.userData.board = board; return g;
    });
  }
  popAt(xy, text, color = '#ffd84a') { this.pops.push({ x: xy[0], z: xy[1], text, color, t: 0 }); }
  focus(i) { this.follow = i; }
  overview() { this.follow = -1; this.ctl.target.set(0, 0, 0); this.cam.position.set(260, 320, 380); }

  _tick() {
    const raw = this.clock.getDelta(), dt = Math.min(0.05, raw);
    if (this.onFrame) this.onFrame(Math.min(0.5, raw));          // 比賽時間照真實時間走，慢的電腦也不會變慢動作
    for (const r of this.riders) {
      r.obj.position.lerp(r.pos, Math.min(1, dt * 12));
      let d = r.head - r.obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); r.obj.rotation.y += d * Math.min(1, dt * 8);
      r.tag.position.set(r.obj.position.x, r.obj.position.y + 2.7, r.obj.position.z);
      const dist = this.cam.position.distanceTo(r.obj.position); r.tag.scale.set(4.2, 1.18, 1).multiplyScalar(Math.max(1, dist / 45));
      r.mix.update(dt);
    }
    if (this.idle) { const a = performance.now() / 60000; this.cam.position.set(Math.cos(a) * 420, 260, Math.sin(a) * 420); this.ctl.target.set(0, 0, 0); }
    if (this.follow >= 0 && this.riders[this.follow]) {          // 跟車：從斜後上方看，鏡頭不會鑽進房子
      const r = this.riders[this.follow], p = r.obj.position, h = r.obj.rotation.y;
      let want = new THREE.Vector3(p.x - Math.sin(h) * 14, p.y + 12, p.z - Math.cos(h) * 14);
      // 鏡頭和騎士之間被房子擋住：改從正上方斜看
      const from = new THREE.Vector3(p.x, p.y + 1.5, p.z), dir = want.clone().sub(from); const L = dir.length();
      this._ray = this._ray || new THREE.Raycaster(); this._ray.set(from, dir.normalize()); this._ray.far = L;
      if (this.bld && this._ray.intersectObjects(this.bld, false).length) want = new THREE.Vector3(p.x - Math.sin(h) * 5, p.y + 48, p.z - Math.cos(h) * 5);
      this.ctl.target.lerp(new THREE.Vector3(p.x, p.y + 1, p.z), Math.min(1, dt * 5)); this.cam.position.lerp(want, Math.min(1, dt * 2.5));
    }
    const tt = performance.now() / 1000;
    this.pins.forEach(g => { g.children[0].position.y = 1.6 + Math.sin(tt * 3 + g.userData.base) * 0.3; g.children[0].rotation.y += dt * 2; });
    this._applyLight(dt);
    this.ctl.update(); this.composer.render();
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
    this.turnSec = 1.6;
  }
  get T() { return this.F.length - 1; }
  seek(k) { this.k = Math.max(0, Math.min(this.T - 1, k)); this.f = 0; this._turn(); }
  _turn() {
    const st = this.F[Math.min(this.k + 1, this.T)].state, sc = this.scene, city = this.city;
    const wx = st.wx || { type: st.rain ? 'rain' : 'sun', zones: st.rain ? ['西北', '東北', '西南', '東南'] : [] };
    city.setWeather(wx, Math.min(1, this.k / Math.max(1, sc.turns)));
    const N = city.nodes, rn = new Map(sc.rest.map(r => [r.node, r]));
    const byRest = {}; for (const o of st.open) byRest[o[1]] = (byRest[o[1]] || 0) + 1;
    city.setPins(Object.entries(byRest).map(([n, c]) => ({ xy: [N[n].x, N[n].z], text: `${c} 單`, color: 0xffc845 })));
    for (const e of st.ev) {
      const who = e.who; if (who == null) continue;
      const p = city.riders[who] && city.riders[who].pos;
      if (e.type === 'take') { city.pose(who, 'Handoff'); }
      if (e.type === 'drop' && p) { city.popAt([p.x, p.z], e.pay ? `+$${e.pay}` : '逾時 $0', e.kind === 'ok' ? '#ffd84a' : e.kind === 'late' ? '#ffb05a' : '#ff6b6b'); if (e.kind === 'ok') city.pose(who, 'Cheer'); }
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
