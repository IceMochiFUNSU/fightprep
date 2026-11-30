// Fight Prep — 3D 筋トレビューア
// 人体モデル: Quaternius "Universal Base Characters" (CC0 1.0)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const DEG = Math.PI / 180;
export const AX = { X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0), Z: new THREE.Vector3(0, 0, 1) };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ───────── 筋肉の領域定義（Tポーズ・左半身 +x 基準。右は自動ミラー） ─────────
// limb: 腕や脚に沿った帯。a→b の軸上 t 範囲、軸まわりの向き dir と角度幅 w[始点,終点]
// blob: 楕円体。normalMin で面の向きを制限
export const MUSCLES = {
  delt_mid:   { name: '三角筋（中部）', shape: 'limb', a: V(0.115, 1.456, -0.078), b: V(0.37, 1.456, -0.078), t: [0.12, 0.86], dir: V(0, 1, 0.05),  w: [78, 34], rmax: 0.118 },
  delt_front: { name: '三角筋（前部）', shape: 'limb', a: V(0.115, 1.456, -0.078), b: V(0.37, 1.456, -0.078), t: [0.10, 0.80], dir: V(0, 0.45, 1),  w: [52, 26], rmax: 0.118 },
  delt_rear:  { name: '三角筋（後部）', shape: 'limb', a: V(0.115, 1.456, -0.078), b: V(0.37, 1.456, -0.078), t: [0.10, 0.80], dir: V(0, 0.45, -1), w: [52, 26], rmax: 0.118 },
  trap_upper: { name: '僧帽筋（上部）', shape: 'blob', c: V(0.085, 1.535, -0.095), r: V(0.095, 0.05, 0.075), normalMin: V(0, -0.15, 0) },
};

function smooth(e0, e1, x) { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

function muscleMask(m, p, n) {
  if (m.shape === 'limb') {
    const ab = m._ab || (m._ab = m.b.clone().sub(m.a));
    const L2 = ab.lengthSq();
    const ap = p.clone().sub(m.a);
    const t = ap.dot(ab) / L2;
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
    return along * rm * (1 - smooth(w * 0.55, w, ang));
  }
  if (m.shape === 'blob') {
    const d = Math.sqrt(((p.x - m.c.x) / m.r.x) ** 2 + ((p.y - m.c.y) / m.r.y) ** 2 + ((p.z - m.c.z) / m.r.z) ** 2);
    let v = 1 - smooth(0.55, 1.0, d);
    if (m.normalMin && n.y < m.normalMin.y) v *= 0;
    return v;
  }
  return 0;
}

// ───────── リグ：骨をワールド軸で回す ─────────
class Rig {
  constructor(root) {
    this.b = {};
    root.traverse(o => { if (o.isBone) { this.b[o.name] = o; o.userData.rest = o.quaternion.clone(); } });
    this._q = new THREE.Quaternion(); this._pq = new THREE.Quaternion(); this._t = new THREE.Quaternion();
  }
  reset() { for (const k in this.b) this.b[k].quaternion.copy(this.b[k].userData.rest); }
  // 「休止姿勢の世界座標」での回転を加える。子→親の順で呼ぶこと
  rotWQ(name, qWorld) {
    const bone = this.b[name]; if (!bone) return;
    bone.parent.getWorldQuaternion(this._pq);
    this._t.copy(this._pq).invert().multiply(qWorld).multiply(this._pq);
    bone.quaternion.premultiply(this._t);
  }
  rotW(name, axis, angle) { this._q.setFromAxisAngle(axis, angle); this.rotWQ(name, this._q); }
}
export const Q = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);

// ───────── 小道具 ─────────
function makeDumbbell() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.9, roughness: 0.28 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1c1d21, metalness: 0.1, roughness: 0.55 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.0145, 0.20, 20), metal);
  g.add(handle);
  for (const s of [1, -1]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 6), rubber);
    plate.position.y = s * 0.085; g.add(plate);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.054, 16), metal);
    cap.position.y = s * 0.085; g.add(cap);
  }
  g.rotation.x = Math.PI / 2; // 持ち手を前後(z)方向に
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
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.8, 96), new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.35 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.001;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.78, 96), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9 }));
  disc.rotation.x = -Math.PI / 2;
  const g = new THREE.Group(); g.add(disc, ring, shadow); return g;
}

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
    s.fog = new THREE.Fog(0x0b0b0c, 5, 11);

    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
    this.camera.position.set(2.0, 1.55, 3.0);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(0, 1.05, 0);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false; this.controls.minDistance = 1.6; this.controls.maxDistance = 6;
    this.controls.minPolarAngle = 15 * DEG; this.controls.maxPolarAngle = 100 * DEG;
    this.controls.addEventListener('start', () => { this.camGoal = null; });

    s.add(new THREE.HemisphereLight(0xc9d4ff, 0x1a1410, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2.5, 4, 3); s.add(key);
    const fill = new THREE.DirectionalLight(0x9fb4ff, 0.6); fill.position.set(-3, 2, 1.5); s.add(fill);
    const rim = new THREE.DirectionalLight(0xff8a4a, 1.6); rim.position.set(-1.5, 2.5, -3.5); s.add(rim);
    const rim2 = new THREE.DirectionalLight(0x7fa8ff, 1.0); rim2.position.set(2.5, 2, -3); s.add(rim2);
    s.add(makeFloor());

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
    this.rig = new Rig(this.model);
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      if (o.name === 'SuperHero_Male' || (o.material && o.material.name === 'MI_Superhero_Male')) this.body = o;
      else this.extras = (this.extras || []).concat(o);
    });
    this._setupBodyMaterial();
    this.model.updateMatrixWorld(true);
    this.restFootY = this.rig.b.foot_l.getWorldPosition(new THREE.Vector3()).y;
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

  // 筋肉マスクを頂点ごとに計算（休止姿勢の座標で）
  setMuscles(primary = [], secondary = []) {
    const g = this.body.geometry, P = g.attributes.position, N = g.attributes.normal;
    const a1 = g.attributes.aM1.array, a2 = g.attributes.aM2.array;
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    const cen = new THREE.Vector3(); let cw = 0;
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i);
      const left = p.x >= 0;
      if (!left) { p.x = -p.x; n.x = -n.x; }
      let v1 = 0, v2 = 0;
      for (const k of primary) v1 = Math.max(v1, muscleMask(MUSCLES[k], p, n));
      for (const k of secondary) v2 = Math.max(v2, muscleMask(MUSCLES[k], p, n));
      a1[i] = v1; a2[i] = v2 * (1 - v1);
      if (left && v1 > 0.6) { cen.add(p); cw++; }
    }
    g.attributes.aM1.needsUpdate = true; g.attributes.aM2.needsUpdate = true;
    // 主働筋ラベル用のアンカー（左側の重心を最寄りの骨にぶら下げる）
    if (this.anchor) this.anchor.removeFromParent();
    if (cw) {
      cen.multiplyScalar(1 / cw);
      this.rig.reset(); this.model.position.y = 0; this.model.updateMatrixWorld(true);
      let best = null, bd = 1e9; const bp = new THREE.Vector3();
      for (const k in this.rig.b) {
        if (!/_l$/.test(k) && !/spine|neck|pelvis/.test(k)) continue;
        this.rig.b[k].getWorldPosition(bp); const d = bp.distanceTo(cen);
        if (d < bd && !/index|middle|ring|pinky|thumb/.test(k)) { bd = d; best = this.rig.b[k]; }
      }
      // 三角筋の場合、上腕骨に付ける方が自然
      if (primary.some(k => /delt/.test(k))) best = this.rig.b.upperarm_l;
      this.anchor = new THREE.Object3D(); this.anchor.position.copy(cen);
      this.scene.add(this.anchor); best.attach(this.anchor);
    }
  }

  setExercise(ex) {
    this.ex = ex; this.time = 0;
    this.rig.reset(); this.model.position.y = 0; this.model.updateMatrixWorld(true);
    for (const d of this.props || []) d.removeFromParent();
    this.props = [];
    if (ex.props === 'dumbbells') {
      for (const s of ['l', 'r']) {
        const sign = s === 'l' ? 1 : -1;
        const db = makeDumbbell();
        db.position.set(sign * 0.785, 1.428, -0.062);
        this.scene.add(db); this.rig.b['hand_' + s].attach(db); this.props.push(db);
      }
    }
    this.setMuscles(ex.primary, ex.secondary);
    const t = ex.tempo; this.cycle = t.up + t.top + t.down + t.bottom;
  }

  // 現在の可動域 p(0〜1)と力の入り具合
  phaseAt(time) {
    const t = this.ex.tempo; let x = time % this.cycle;
    const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
    if (x < t.up) return { p: ease(x / t.up), effort: 1, label: '挙上', key: 'up', rem: t.up - x };
    x -= t.up;
    if (x < t.top) return { p: 1, effort: 1, label: 'キープ', key: 'top', rem: t.top - x };
    x -= t.top;
    if (x < t.down) return { p: 1 - ease(x / t.down), effort: 0.72, label: 'ゆっくり下ろす', key: 'down', rem: t.down - x };
    x -= t.down;
    return { p: 0, effort: 0.22, label: '脱力しすぎない', key: 'bottom', rem: t.bottom - (x) };
  }

  setView(v) {
    const T = new THREE.Vector3(0, 1.05, 0);
    const P = { diag: V(2.0, 1.55, 3.0), front: V(0, 1.3, 3.7), side: V(3.7, 1.3, 0.2), back: V(-0.4, 1.5, -3.7), top: V(0.8, 3.3, 1.6) }[v];
    this.camGoal = { pos: P, target: T };
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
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
      this.rig.reset(); this.model.position.y = 0;
      this.ex.pose(this.rig, ph.p, this.time);
      this.model.updateMatrixWorld(true);
      const fy = this.rig.b.foot_l.getWorldPosition(new THREE.Vector3()).y;
      this.model.position.y = this.restFootY - fy;
      const target = ph.effort;
      this.uniforms.uPulse.value += (target - this.uniforms.uPulse.value) * 0.12;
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
