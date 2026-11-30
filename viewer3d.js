// Fight Prep — 3D 筋トレビューア
// 人体モデル: Quaternius "Universal Base Characters" (CC0 1.0)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export { THREE };
export const DEG = Math.PI / 180;
export const AX = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const Q = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);

// ───────── 筋肉の領域定義（Tポーズ・左半身 +x 基準。右は自動ミラー） ─────────
export const MUSCLES = {
  delt_mid:   { name: '三角筋（中部）', shape: 'limb', a: V(0.115, 1.456, -0.078), b: V(0.37, 1.456, -0.078), t: [0.12, 0.86], dir: V(0, 1, 0.05),  w: [78, 34], rmax: 0.118 },
  delt_front: { name: '三角筋（前部）', shape: 'limb', a: V(0.115, 1.456, -0.078), b: V(0.37, 1.456, -0.078), t: [0.10, 0.80], dir: V(0, 0.45, 1),  w: [52, 26], rmax: 0.118 },
  delt_rear:  { name: '三角筋（後部）', shape: 'limb', a: V(0.115, 1.456, -0.078), b: V(0.37, 1.456, -0.078), t: [0.10, 0.80], dir: V(0, 0.45, -1), w: [52, 26], rmax: 0.118 },
  trap_upper: { name: '僧帽筋（上部）', shape: 'blob', c: V(0.085, 1.535, -0.095), r: V(0.095, 0.05, 0.075), nd: V(0, 1, -0.3), nmin: -0.2 },
  trap_mid:   { name: '僧帽筋（中部）・菱形筋', shape: 'cap', a: V(0.03, 1.33, -0.15), b: V(0.12, 1.43, -0.15), r: 0.065, nd: V(0, 0, -1), nmin: 0.25 },
  lats:       { name: '広背筋', shape: 'cap', a: V(0.10, 1.12, -0.09), b: V(0.15, 1.36, -0.10), r: 0.075, nd: V(0.6, 0, -1), nmin: 0.1 },
  erector:    { name: '脊柱起立筋', shape: 'cap', a: V(0.04, 0.98, -0.12), b: V(0.04, 1.38, -0.14), r: 0.05, nd: V(0, 0, -1), nmin: 0.3 },
  pec:        { name: '大胸筋', shape: 'cap', a: V(0.03, 1.36, 0.11), b: V(0.15, 1.39, 0.07), r: 0.075, nd: V(0, 0.15, 1), nmin: 0.2 },
  abs:        { name: '腹直筋', shape: 'cap', a: V(0.035, 1.0, 0.10), b: V(0.035, 1.30, 0.11), r: 0.055, nd: V(0, 0, 1), nmin: 0.3 },
  oblique:    { name: '腹斜筋', shape: 'cap', a: V(0.115, 1.0, 0.03), b: V(0.13, 1.26, 0.03), r: 0.065, nd: V(1, 0, 0.45), nmin: 0.15 },
  glute:      { name: '大臀筋', shape: 'blob', c: V(0.085, 0.92, -0.12), r: V(0.105, 0.12, 0.095), nd: V(0, 0, -1), nmin: -0.15 },
  quad:       { name: '大腿四頭筋', shape: 'limb', a: V(0.114, 0.97, -0.03), b: V(0.114, 0.54, -0.03), t: [0.08, 0.93], dir: V(0.15, 0, 1), w: [88, 62], rmax: 0.13 },
  ham:        { name: 'ハムストリング', shape: 'limb', a: V(0.114, 0.97, -0.03), b: V(0.114, 0.54, -0.03), t: [0.14, 0.9], dir: V(0, 0, -1), w: [70, 55], rmax: 0.13 },
  adductor:   { name: '内転筋', shape: 'limb', a: V(0.114, 0.97, -0.03), b: V(0.114, 0.54, -0.03), t: [0.1, 0.7], dir: V(-1, 0, 0), w: [45, 35], rmax: 0.13 },
  calf:       { name: 'ふくらはぎ', shape: 'limb', a: V(0.114, 0.54, -0.045), b: V(0.114, 0.09, -0.07), t: [0.06, 0.62], dir: V(0, 0, -1), w: [95, 70], rmax: 0.1 },
  biceps:     { name: '上腕二頭筋', shape: 'limb', a: V(0.20, 1.456, -0.075), b: V(0.463, 1.456, -0.075), t: [0.22, 0.92], dir: V(0, 0.2, 1), w: [62, 45], rmax: 0.1 },
  triceps:    { name: '上腕三頭筋', shape: 'limb', a: V(0.20, 1.456, -0.075), b: V(0.463, 1.456, -0.075), t: [0.2, 0.95], dir: V(0, 0.1, -1), w: [75, 55], rmax: 0.1 },
  forearm:    { name: '前腕', shape: 'limb', a: V(0.463, 1.455, -0.07), b: V(0.706, 1.455, -0.065), t: [0.05, 0.7], dir: V(0, -1, 0), w: [100, 80], rmax: 0.08 },
};

function smooth(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

function muscleMask(m, p, n) {
  let v = 0;
  if (m.shape === 'limb') {
    const ab = m._ab || (m._ab = m.b.clone().sub(m.a));
    const ap = p.clone().sub(m.a);
    const t = ap.dot(ab) / ab.lengthSq();
    const along = smooth(m.t[0] - 0.08, m.t[0] + 0.06, t) * (1 - smooth(m.t[1] - 0.08, m.t[1] + 0.06, t));
    if (along <= 0) return 0;
    const axisN = ab.clone().normalize();
    const radial = ap.clone().sub(axisN.clone().multiplyScalar(ap.dot(axisN)));
    const r = radial.length();
    const rm = 1 - smooth(m.rmax * 0.85, m.rmax * 1.1, r);
    if (rm <= 0) return 0;
    const dir = m.dir.clone().sub(axisN.clone().multiplyScalar(m.dir.dot(axisN))).normalize();
    const ang = Math.acos(Math.min(1, Math.max(-1, radial.normalize().dot(dir)))) / DEG;
    const tt = Math.min(1, Math.max(0, (t - m.t[0]) / (m.t[1] - m.t[0])));
    const w = m.w[0] + (m.w[1] - m.w[0]) * tt;
    v = along * rm * (1 - smooth(w * 0.55, w, ang));
  } else if (m.shape === 'blob') {
    const d = Math.sqrt(((p.x - m.c.x) / m.r.x) ** 2 + ((p.y - m.c.y) / m.r.y) ** 2 + ((p.z - m.c.z) / m.r.z) ** 2);
    v = 1 - smooth(0.55, 1.0, d);
  } else if (m.shape === 'cap') {
    const ab = m.b.clone().sub(m.a), ap = p.clone().sub(m.a);
    const t = Math.min(1, Math.max(0, ap.dot(ab) / ab.lengthSq()));
    const d = p.distanceTo(m.a.clone().add(ab.multiplyScalar(t)));
    v = 1 - smooth(m.r * 0.55, m.r, d);
  }
  if (v > 0 && m.nd) {
    const nd = m._nd || (m._nd = m.nd.clone().normalize());
    v *= smooth(m.nmin - 0.15, m.nmin + 0.15, n.dot(nd));
  }
  return v;
}

// ───────── リグ ─────────
// q[name] = 休止姿勢(Tポーズ)の世界座標で表した、親に対する追加回転。最後に apply() で一括反映。
class Rig {
  constructor(model) {
    this.b = {}; this.parent = {}; this.depth = {}; this.restPos = {}; this.restDir = {};
    model.updateMatrixWorld(true);
    model.traverse(o => {
      if (!o.isBone) return;
      this.b[o.name] = o;
      o.userData.rest = o.quaternion.clone();
      this.restPos[o.name] = o.getWorldPosition(new THREE.Vector3());
      this.restDir[o.name] = new THREE.Vector3(0, 1, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion())).normalize();
    });
    for (const k in this.b) {
      const p = this.b[k].parent; this.parent[k] = p && p.isBone ? p.name : null;
      let d = 0, x = k; while (this.parent[x]) { d++; x = this.parent[x]; } this.depth[k] = d;
    }
    this.order = Object.keys(this.b).sort((a, b) => this.depth[b] - this.depth[a]);
    this._pq = new THREE.Quaternion(); this._t = new THREE.Quaternion();
    this.len = (a, b) => this.restPos[a].distanceTo(this.restPos[b]);
    this.reset();
  }
  reset() {
    for (const k in this.b) this.b[k].quaternion.copy(this.b[k].userData.rest);
    this.q = {}; this.root = null; this.lift = 0; this.ballAway = 0; this.ballOffset = null; this.ballPos = null; this.barPos = null; this.barDir = null;
  }
  rotW(name, axis, angle) { this.rotWQ(name, Q(axis, angle)); }
  rotWQ(name, q) { if (!this.b[name]) return; this.q[name] = q.clone().multiply(this.q[name] || new THREE.Quaternion()); }
  set(name, q) { if (this.b[name]) this.q[name] = q.clone(); }
  cum(name) {
    const chain = []; let x = name; while (x) { chain.unshift(x); x = this.parent[x]; }
    const Qc = new THREE.Quaternion();
    for (const c of chain) if (this.q[c]) Qc.multiply(this.q[c]);
    return Qc;
  }
  pos(name) {
    const par = this.parent[name];
    if (!par) return this.restPos[name].clone();
    return this.pos(par).add(this.restPos[name].clone().sub(this.restPos[par]).applyQuaternion(this.cum(par)));
  }
  setRoot(worldPelvis) { this.root = worldPelvis.clone(); }
  shift() { return this.root ? this.root.clone().sub(this.restPos.pelvis) : new THREE.Vector3(); }
  toModel(w) { return w.clone().sub(this.shift()); }
  toWorld(m) { return m.clone().add(this.shift()); }
  wpos(name) { return this.toWorld(this.pos(name)); }
  aim(name, dirW, palm) {
    if (!this.b[name]) return;
    const P = this.parent[name] ? this.cum(this.parent[name]) : new THREE.Quaternion();
    const Pi = P.clone().invert();
    const r = this.restDir[name];
    const local = dirW.clone().normalize().applyQuaternion(Pi);
    let q = new THREE.Quaternion().setFromUnitVectors(r, local);
    if (palm) {
      const world = P.clone().multiply(q);
      const d = dirW.clone().normalize();
      const cur = palm.rest.clone().applyQuaternion(world); cur.sub(d.clone().multiplyScalar(cur.dot(d))).normalize();
      const des = palm.want.clone(); des.sub(d.clone().multiplyScalar(des.dot(d))).normalize();
      const ang = Math.atan2(d.dot(cur.clone().cross(des)), cur.dot(des));
      q = Pi.multiply(Q(d, ang)).multiply(world);
    }
    this.q[name] = q;
  }
  _twoBone(a, b, c, targetW, poleW) {
    const S = this.pos(a), T = this.toModel(targetW);
    const L1 = this.len(a, b), L2 = this.len(b, c);
    const D = T.clone().sub(S); let d = D.length();
    d = Math.min(Math.max(d, Math.abs(L1 - L2) + 1e-3), (L1 + L2) * 0.999);
    const u = D.normalize();
    const along = (L1 * L1 + d * d - L2 * L2) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    const v = poleW.clone().sub(u.clone().multiplyScalar(poleW.dot(u))).normalize();
    const K = S.clone().add(u.clone().multiplyScalar(along)).add(v.multiplyScalar(h));
    const E = S.clone().add(u.clone().multiplyScalar(d));
    return { upper: K.clone().sub(S), lower: E.sub(K) };
  }
  legIK(s, ankleW, poleW, footDirW) {
    const r = this._twoBone('thigh_' + s, 'calf_' + s, 'foot_' + s, ankleW, poleW);
    this.aim('thigh_' + s, r.upper); this.aim('calf_' + s, r.lower);
    if (footDirW) this.aim('foot_' + s, footDirW);
  }
  armIK(s, wristW, poleW, palmW) {
    const r = this._twoBone('upperarm_' + s, 'lowerarm_' + s, 'hand_' + s, wristW, poleW);
    this.aim('upperarm_' + s, r.upper);
    this.aim('lowerarm_' + s, r.lower, palmW ? { rest: V(0, -1, 0), want: palmW } : null);
  }
  apply() {
    for (const k of this.order) {
      const q = this.q[k]; if (!q) continue;
      const bone = this.b[k];
      bone.parent.getWorldQuaternion(this._pq);
      this._t.copy(this._pq).invert().multiply(q).multiply(this._pq);
      bone.quaternion.premultiply(this._t);
    }
  }
}

// ───────── 小道具 ─────────
const MAT = {
  metal: () => new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.9, roughness: 0.28 }),
  rubber: () => new THREE.MeshStandardMaterial({ color: 0x1c1d21, metalness: 0.1, roughness: 0.55 }),
};
function makeDumbbell() {
  const g = new THREE.Group();
  const metal = MAT.metal(), rubber = MAT.rubber();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.20, 20), metal));
  for (const s of [1, -1]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 6), rubber); plate.position.y = s * 0.085; g.add(plate);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.054, 16), metal); cap.position.y = s * 0.085; g.add(cap);
  }
  return g;
}
function makeBarbell() {
  const g = new THREE.Group();
  const metal = MAT.metal(), rubber = MAT.rubber();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.9, 20), metal));
  for (const s of [1, -1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 20), metal); sleeve.position.y = s * 0.77; g.add(sleeve);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.055, 40), rubber); plate.position.y = s * 0.66; g.add(plate);
    const plate2 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 40), rubber); plate2.position.y = s * 0.705; g.add(plate2);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 20), metal); collar.position.y = s * 0.62; g.add(collar);
  }
  return g;
}
function makeMedBall() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 40, 28), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.7, metalness: 0.05 })));
  const seam = new THREE.Mesh(new THREE.TorusGeometry(0.1205, 0.004, 8, 64), new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.5 }));
  g.add(seam);
  const seam2 = seam.clone(); seam2.rotation.y = Math.PI / 2; g.add(seam2);
  return g;
}
function makeBench(o) {
  const g = new THREE.Group();
  const w = o.w || 0.3, l = o.l || 1.2, h = o.h || 0.45;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.07, l), new THREE.MeshStandardMaterial({ color: 0x2a2b31, roughness: 0.6 }));
  pad.position.y = h - 0.035; g.add(pad);
  const legM = new THREE.MeshStandardMaterial({ color: 0x55585f, metalness: 0.7, roughness: 0.35 });
  for (const z of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h - 0.07, 0.05), legM);
    leg.position.set(0, (h - 0.07) / 2, z * (l / 2 - 0.12)); g.add(leg);
  }
  g.position.set(o.x || 0, 0, o.z || 0); g.rotation.y = (o.rot || 0) * DEG;
  return g;
}

function makeFloor() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.0), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.002;
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.18, 1.2, 128), new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.35 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.001;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.18, 128), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9 }));
  disc.rotation.x = -Math.PI / 2;
  const g = new THREE.Group(); g.add(disc, ring, shadow); g.userData.shadow = shadow; return g;
}

const VIEW_OFF = { diag: V(2.3, 0.6, 3.3), front: V(0, 0.25, 4.1), side: V(4.0, 0.3, 0.3), back: V(-0.4, 0.5, -4.1), top: V(0.8, 2.7, 1.9) };

// ───────── ビューア本体 ─────────
export class ExerciseViewer {
  constructor(container, opts = {}) {
    this.el = container;
    this.modelUrl = opts.modelUrl || 'models/hero.gltf';
    this.onPhase = opts.onPhase || (() => {});
    this.speed = 1; this.playing = true; this.time = 0; this.mode = 'clay';
    this.colors = { primary: new THREE.Color(0xff4d12), secondary: new THREE.Color(0xffa424) };

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x0b0b0c);
    s.fog = new THREE.Fog(0x0b0b0c, 5.5, 12);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
    this.camera.position.set(2.3, 1.6, 3.3);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(0, 1.0, 0);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false; this.controls.minDistance = 1.2; this.controls.maxDistance = 7;
    this.controls.minPolarAngle = 10 * DEG; this.controls.maxPolarAngle = 100 * DEG;
    this.controls.addEventListener('start', () => { this.camGoal = null; });

    s.add(new THREE.HemisphereLight(0xc9d4ff, 0x1a1410, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2.5, 4, 3); s.add(key);
    const fill = new THREE.DirectionalLight(0x9fb4ff, 0.6); fill.position.set(-3, 2, 1.5); s.add(fill);
    const rim = new THREE.DirectionalLight(0xff8a4a, 1.6); rim.position.set(-1.5, 2.5, -3.5); s.add(rim);
    const rim2 = new THREE.DirectionalLight(0x7fa8ff, 1.0); rim2.position.set(2.5, 2, -3); s.add(rim2);
    this.floor = makeFloor(); s.add(this.floor);

    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(s, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.uniforms = { uPulse: { value: 0 }, uC1: { value: this.colors.primary }, uC2: { value: this.colors.secondary }, uClay: { value: 1 } };

    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(container);
    this.resize();
    this.clock = new THREE.Clock();
    r.setAnimationLoop(() => this.frame());
  }

  async load() {
    const gltf = await new GLTFLoader().loadAsync(this.modelUrl);
    this.model = gltf.scene;
    this.scene.add(this.model);
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      if (o.name === 'SuperHero_Male' || (o.material && o.material.name === 'MI_Superhero_Male')) this.body = o;
      else this.extras = (this.extras || []).concat(o);
    });
    this.rig = new Rig(this.model);
    this._setupBodyMaterial();
    this.grip = {};
    for (const [s, k] of [['l', 1], ['r', -1]]) this.grip[s] = this.rig.b['hand_' + s].worldToLocal(V(k * 0.818, 1.425, -0.058));
    return this;
  }

  _setupBodyMaterial() {
    const m = this.body.material;
    this.realMap = m.map; this.realRough = m.roughnessMap;
    const u = this.uniforms;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aM1;\nattribute float aM2;\nvarying float vM1;\nvarying float vM2;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvM1 = aM1; vM2 = aM2;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vM1;\nvarying float vM2;\nuniform float uPulse;\nuniform vec3 uC1;\nuniform vec3 uC2;\nuniform float uClay;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, uC1 * 0.55, clamp(vM1, 0.0, 1.0) * 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, uC2 * 0.45, clamp(vM2, 0.0, 1.0) * 0.6);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 vdir = normalize(vViewPosition);
          float fres = pow(1.0 - clamp(dot(normal, vdir), 0.0, 1.0), 2.5);
          totalEmissiveRadiance += vec3(0.32, 0.40, 0.55) * fres * 0.35 * uClay;
          float p1 = vM1 * (0.30 + 0.95 * uPulse);
          totalEmissiveRadiance += uC1 * p1 * (0.9 + 1.2 * fres);
          totalEmissiveRadiance += uC2 * vM2 * (0.18 + 0.22 * uPulse) * (0.8 + fres);`);
    };
    m.customProgramCacheKey = () => 'fp-muscle';
    this.setLook('clay');
    const n = this.body.geometry.attributes.position.count;
    this.body.geometry.setAttribute('aM1', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.body.geometry.setAttribute('aM2', new THREE.BufferAttribute(new Float32Array(n), 1));
  }

  setLook(mode) {
    this.mode = mode;
    const m = this.body.material;
    if (mode === 'clay') {
      m.map = null; m.roughnessMap = null; m.metalnessMap = null;
      m.color.set(0x8c929c); m.roughness = 0.52; m.metalness = 0.0;
      if (m.normalScale) m.normalScale.set(1.25, 1.25);
      this.uniforms.uClay.value = 1;
    } else {
      m.map = this.realMap; m.roughnessMap = this.realRough; m.color.set(0xffffff); m.roughness = 1; m.metalness = 0;
      if (m.normalScale) m.normalScale.set(1, 1);
      this.uniforms.uClay.value = 0.3;
    }
    m.needsUpdate = true;
    for (const o of this.extras || []) {
      o.material.color && o.material.color.set(mode === 'clay' ? 0x5d636c : 0xffffff);
      if (mode === 'clay') { o.userData.map = o.userData.map || o.material.map; o.material.map = null; }
      else if (o.userData.map) o.material.map = o.userData.map;
      o.material.needsUpdate = true;
    }
  }

  // 'quad@l' のように @l/@r で片側だけ
  setMuscles(primary = [], secondary = []) {
    const parse = (arr) => arr.map(k => { const [key, side] = k.split('@'); return { m: MUSCLES[key], side }; }).filter(x => x.m);
    const P1 = parse(primary), P2 = parse(secondary);
    const g = this.body.geometry, P = g.attributes.position, N = g.attributes.normal;
    const a1 = g.attributes.aM1.array, a2 = g.attributes.aM2.array;
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    const cen = new THREE.Vector3(); let cw = 0;
    const anchorSide = (P1[0] && P1[0].side) || 'l';
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i);
      const side = p.x >= 0 ? 'l' : 'r';
      if (side === 'r') { p.x = -p.x; n.x = -n.x; }
      let v1 = 0, v2 = 0, v0 = 0;
      for (let j = 0; j < P1.length; j++) {
        const x = P1[j]; if (x.side && x.side !== side) continue;
        const mv = muscleMask(x.m, p, n); v1 = Math.max(v1, mv); if (j === 0) v0 = mv;
      }
      for (const x of P2) if (!x.side || x.side === side) v2 = Math.max(v2, muscleMask(x.m, p, n));
      a1[i] = v1; a2[i] = v2 * (1 - v1);
      if (side === anchorSide && v0 > 0.6) { cen.add(V(side === 'r' ? -p.x : p.x, p.y, p.z)); cw++; }
    }
    g.attributes.aM1.needsUpdate = true; g.attributes.aM2.needsUpdate = true;
    if (this.anchor) this.anchor.removeFromParent();
    this.anchor = null;
    if (cw) {
      cen.multiplyScalar(1 / cw);
      this.rig.reset(); this.model.position.set(0, 0, 0); this.model.updateMatrixWorld(true);
      let best = null, bd = 1e9;
      const hint = this.ex && this.ex.anchorBone;
      if (hint && this.rig.b[hint]) best = this.rig.b[hint];
      else for (const k in this.rig.b) {
        if (/index|middle|ring|pinky|thumb|eye|jaw|ik_|root|clavicle|neck|head/i.test(k)) continue;
        const d = this.rig.restPos[k].distanceTo(cen);
        if (d < bd) { bd = d; best = this.rig.b[k]; }
      }
      this.anchor = new THREE.Object3D(); this.anchor.position.copy(cen);
      this.scene.add(this.anchor); best.attach(this.anchor);
    }
  }

  setExercise(ex) {
    this.ex = ex; this.time = 0;
    this.rig.reset(); this.model.position.set(0, 0, 0); this.model.updateMatrixWorld(true);
    for (const d of this.props || []) d.obj.removeFromParent();
    this.props = [];
    const addDb = (s) => {
      const db = makeDumbbell();
      db.quaternion.setFromUnitVectors(V(0, 1, 0), V(0, 0, 1));
      db.position.copy(this.grip[s]);
      this.rig.b['hand_' + s].add(db); this.props.push({ obj: db, type: 'db' });
    };
    for (const pr of ex.props || []) {
      if (pr.type === 'dumbbells') { addDb('l'); addDb('r'); }
      else if (pr.type === 'dumbbell') addDb(pr.hand);
      else if (pr.type === 'barbell') { const bb = makeBarbell(); this.scene.add(bb); this.props.push({ obj: bb, type: 'barbell' }); }
      else if (pr.type === 'mball') { const mb = makeMedBall(); this.scene.add(mb); this.props.push({ obj: mb, type: 'mball', fly: pr.fly }); }
      else if (pr.type === 'bench') { const b = makeBench(pr); this.scene.add(b); this.props.push({ obj: b, type: 'static' }); }
    }
    this.setMuscles(ex.primary, ex.secondary);
    const t = ex.tempo; this.cycle = t.up + t.top + t.down + t.bottom;
    const cam = ex.cam || {};
    this.camTarget = V(0, cam.ty != null ? cam.ty : 1.0, cam.tz || 0);
    this.camScale = cam.dist || 1;
    this.setView(cam.view || 'diag', true);
  }

  phaseAt(time) {
    const t = this.ex.tempo; let x = time % this.cycle;
    const L = Object.assign({ up: '挙上', top: 'キープ', down: 'ゆっくり下ろす', bottom: '脱力しすぎない' }, this.ex.phases || {});
    const E = Object.assign({ up: 1, top: 1, down: 0.72, bottom: 0.25 }, this.ex.effort || {});
    const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
    if (x < t.up) return { p: ease(x / t.up), u: x / t.up, effort: E.up, label: L.up, key: 'up' };
    x -= t.up;
    if (x < t.top) return { p: 1, u: x / t.top, effort: E.top, label: L.top, key: 'top' };
    x -= t.top;
    if (x < t.down) return { p: 1 - ease(x / t.down), u: x / t.down, effort: E.down, label: L.down, key: 'down' };
    x -= t.down;
    return { p: 0, u: x / t.bottom, effort: E.bottom, label: L.bottom, key: 'bottom' };
  }

  setView(v, instant) {
    const T = this.camTarget || V(0, 1.0, 0);
    const off = (v === 'diag' && this.ex && this.ex.cam && this.ex.cam.off) ? this.ex.cam.off : VIEW_OFF[v];
    const P = off.clone().multiplyScalar(this.camScale || 1).add(T);
    this.camGoal = { pos: P, target: T };
    if (instant) { this.camera.position.copy(P); this.controls.target.copy(T); this.camGoal = null; }
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
  }

  _gripWorld(s) { return this.rig.b['hand_' + s].localToWorld(this.grip[s].clone()); }

  _updateProps() {
    for (const pr of this.props || []) {
      if (pr.type === 'barbell') {
        const L = this._gripWorld('l'), R = this._gripWorld('r');
        if (this.rig.barPos) {
          pr.obj.position.copy(this.rig.barPos).add(V(0, this.rig.lift || 0, 0));
          pr.obj.quaternion.setFromUnitVectors(V(0, 1, 0), (this.rig.barDir || L.sub(R)).clone().normalize());
        } else {
          pr.obj.position.copy(L).add(R).multiplyScalar(0.5);
          pr.obj.quaternion.setFromUnitVectors(V(0, 1, 0), L.sub(R).normalize());
        }
      } else if (pr.type === 'mball') {
        const L = this._gripWorld('l'), R = this._gripWorld('r');
        const c = this.rig.ballPos ? this.rig.ballPos.clone().add(V(0, this.rig.lift || 0, 0)) : L.clone().add(R).multiplyScalar(0.5);
        if (this.rig.ballOffset) c.add(this.rig.ballOffset);
        const away = this.rig.ballAway || 0;
        if (pr.fly && away > 0) c.add(pr.fly.clone().multiplyScalar(away * 2.2)).add(V(0, away * 0.15, 0));
        pr.obj.position.copy(c);
        pr.obj.rotation.y += 0.015;
      }
    }
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    if (this.camGoal) {
      this.camera.position.lerp(this.camGoal.pos, 0.08); this.controls.target.lerp(this.camGoal.target, 0.08);
      if (this.camera.position.distanceTo(this.camGoal.pos) < 0.01) this.camGoal = null;
    }
    this.controls.update();
    if (this.model && this.ex) {
      if (this.playing) this.time += dt * this.speed;
      const ph = this.phaseAt(this.time);
      const rig = this.rig;
      rig.reset(); this.model.position.set(0, 0, 0);
      this.ex.pose(rig, ph.p, this.time, ph);
      rig.apply();
      if (rig.root) this.model.position.copy(rig.shift());
      else {
        this.model.updateMatrixWorld(true);
        let m = 1e9;
        for (const k of ['foot_l', 'foot_r', 'ball_l', 'ball_r']) m = Math.min(m, rig.b[k].getWorldPosition(V(0, 0, 0)).y - rig.restPos[k].y);
        this.model.position.y = -m;
      }
      this.model.position.y += rig.lift || 0;
      this.model.updateMatrixWorld(true);
      this._updateProps();
      const sh = this.floor.userData.shadow;
      const pp = rig.b.pelvis.getWorldPosition(V(0, 0, 0));
      sh.position.x = pp.x; sh.position.z = pp.z;
      this.uniforms.uPulse.value += (ph.effort - this.uniforms.uPulse.value) * 0.12;
      this.onPhase(ph, this);
    }
    this.composer.render();
  }

  anchorScreen() {
    if (!this.anchor) return null;
    const p = this.anchor.getWorldPosition(new THREE.Vector3()).project(this.camera);
    if (p.z > 1) return null;
    return { x: (p.x * 0.5 + 0.5) * this.el.clientWidth, y: (-p.y * 0.5 + 0.5) * this.el.clientHeight };
  }

  dispose() { this.renderer.setAnimationLoop(null); this._ro.disconnect(); this.renderer.dispose(); }
}
