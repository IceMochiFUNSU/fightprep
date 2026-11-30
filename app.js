'use strict';
/* =========================================================
   Fight Prep — GPS計測 試作版
   周回リピート（区間タイム自動計測・ゴール自動停止）
   試合模擬（1分 / 30秒 / 1分）
   ========================================================= */

const APP_VERSION = '0.8.1（試作）';
const STORE_KEY = 'fightprep.v1';
const DEFAULT_CENTER = { lat: 35.5430, lng: 139.5170 }; // 青葉台周辺（GPS取得までの仮の中心）
const SIM_PHASES = [
  { label: '1R', dur: 60000, work: true },
  { label: 'インターバル', dur: 30000, work: false },
  { label: '2R', dur: 60000, work: true },
];
const SIM_SET_REST = 180000;       // セット間の休憩の目安（3分）
const MAX_ACC = 35;                // これより精度が悪い点は使わない（m）
const MAX_SPEED = 9.5;             // これより速い移動はGPSの飛びとみなす（m/s）
const TRACK_COLORS = ['#ff9f0a', '#0a84ff', '#30d158', '#bf5af2', '#ff375f', '#64d2ff', '#ffd60a', '#ac8e68'];
const CP_META = {
  start: { label: 'スタート', short: 'S', color: '#30d158' },
  climb: { label: '上り終わり', short: '坂', color: '#ffd60a' },
  goal:  { label: 'ゴール', short: 'G', color: '#ff453a' },
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

/* ---------- 保存 ---------- */
const store = {
  data: null,
  load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') d = {};
    d.version = 1;
    d.course = Object.assign({ start: null, climb: null, goal: null, radius: 20 }, d.course || {});
    d.settings = Object.assign({ voice: true }, d.settings || {});
    d.sessions = Array.isArray(d.sessions) ? d.sessions : [];
    this.data = d;
  },
  save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); return true; }
    catch (e) { toast('保存に失敗しました：' + e.message); return false; }
  },
};

/* ---------- 計算・表示の補助 ---------- */
function dist(a, b) {
  const R = 6371000, k = Math.PI / 180;
  const dLat = (b.lat - a.lat) * k, dLng = (b.lng - a.lng) * k;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function offset(p, dx, dy) {
  return { lat: p.lat + dy / 111320, lng: p.lng + dx / (111320 * Math.cos(p.lat * Math.PI / 180)) };
}
function fmtTime(ms) {
  if (ms == null || !isFinite(ms)) return '--:--';
  const t = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
function fmtCountdown(ms) { return fmtTime(Math.ceil(Math.max(0, ms) / 1000) * 1000); }
function fmtPace(ms, m) {
  if (!m || m < 30 || !ms) return "--'--\"";
  const sec = (ms / 1000) / (m / 1000);
  if (!isFinite(sec) || sec > 1800) return "--'--\"";
  let mm = Math.floor(sec / 60), ss = Math.round(sec - mm * 60);
  if (ss === 60) { mm++; ss = 0; }
  return `${mm}'${String(ss).padStart(2, '0')}"`;
}
function fmtDist(m) { return m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m || 0) + ' m'; }
function fmtDate(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}(${'日月火水木金土'[d.getDay()]}) ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function speakTime(ms) {
  const t = Math.round(ms / 1000), m = Math.floor(t / 60), s = t % 60;
  return m ? `${m}分${s}秒` : `${s}秒`;
}
function pct(a, b) { return b > 0 ? Math.round(a / b * 100) + '%' : '--'; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

let toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

/* ---------- 時計（デモ再生では5倍速にする） ---------- */
const clock = {
  speed: 1, base: Date.now(), realBase: Date.now(),
  now() { return this.base + (Date.now() - this.realBase) * this.speed; },
  setSpeed(s) { this.base = this.now(); this.realBase = Date.now(); this.speed = s; },
};

/* ---------- 音と音声 ---------- */
const audio = {
  ctx: null,
  unlock() {
    try {
      if (!this.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) this.ctx = new C(); }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      if (this.ctx) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        g.gain.value = 0; o.connect(g).connect(this.ctx.destination);
        o.start(); o.stop(this.ctx.currentTime + 0.02);
      }
    } catch (e) { /* 無音で続行 */ }
    try { if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) {}
  },
  beep(freq = 880, dur = 0.15, times = 1, gap = 0.1) {
    if (!this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + 0.01;
      for (let i = 0; i < times; i++) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        const st = t0 + i * (dur + gap);
        o.type = 'square'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, st);
        g.gain.exponentialRampToValueAtTime(0.35, st + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
        o.connect(g).connect(this.ctx.destination);
        o.start(st); o.stop(st + dur + 0.03);
      }
    } catch (e) {}
  },
  say(text) {
    if (!store.data.settings.voice || !window.speechSynthesis) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP'; u.rate = 1.1;
      speechSynthesis.speak(u);
    } catch (e) {}
  },
};

/* ---------- 画面をつけっぱなしにする ---------- */
const wake = {
  lock: null,
  async request() {
    try {
      if ('wakeLock' in navigator && !this.lock) {
        this.lock = await navigator.wakeLock.request('screen');
        this.lock.addEventListener('release', () => { this.lock = null; });
      }
    } catch (e) { /* 非対応 or 拒否 */ }
  },
  release() { try { if (this.lock) this.lock.release(); } catch (e) {} this.lock = null; },
};

/* ---------- GPS ---------- */
const gps = {
  watchId: null, last: null, lastReal: 0, listeners: [],
  ensure() {
    if (demo.active || this.watchId != null) return;
    if (!('geolocation' in navigator)) { showGpsBanner('この端末では位置情報が使えません。'); return; }
    this.watchId = navigator.geolocation.watchPosition(
      p => this.emit({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy || 99, t: clock.now() }),
      e => onGpsError(e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  },
  stop() { if (this.watchId != null) { navigator.geolocation.clearWatch(this.watchId); this.watchId = null; } },
  emit(pt) {
    this.last = pt; this.lastReal = Date.now();
    showGpsBanner(null);
    this.listeners.forEach(f => f(pt));
  },
};
function onGpsError(e) {
  if (e && e.code === 1) {
    showGpsBanner('位置情報が許可されていません。iPhoneの「設定 → プライバシーとセキュリティ → 位置情報サービス」で、Safari（またはこのアプリ）を「使用中のみ・正確な位置情報オン」にしてください。');
  }
}
function showGpsBanner(msg) {
  const el = $('#gpsBanner');
  if (!msg) { el.classList.add('hidden'); return; }
  el.textContent = msg; el.classList.remove('hidden');
}

/* ---------- デモ再生（架空のGPS） ---------- */
const demo = {
  active: false, timer: null, route: null, cum: null, total: 0, s: 0, course: null,
  start() {
    const c0 = gps.last ? { lat: gps.last.lat, lng: gps.last.lng } : (store.data.course.start || DEFAULT_CENTER);
    // 1周800mの四角いコース：南辺を東へ → 東辺を北へ（上り）→ 北辺を西へ → 西辺を南へ
    const A = offset(c0, -100, -100), B = offset(c0, 100, -100), C = offset(c0, 100, 100), D = offset(c0, -100, 100);
    this.route = [A, B, C, D, A];
    this.cum = [0];
    for (let i = 1; i < this.route.length; i++) this.cum.push(this.cum[i - 1] + dist(this.route[i - 1], this.route[i]));
    this.total = this.cum[this.cum.length - 1];
    this.course = { start: A, climb: offset(c0, 100, 20), goal: offset(c0, -100, -85), radius: 15 };
    this.s = 0;
    gps.stop();
    clock.setSpeed(5);
    this.active = true;
    this.timer = setInterval(() => this.tick(), 200); // 実時間200ms＝デモ内の1秒
  },
  stop() {
    clearInterval(this.timer); this.timer = null;
    this.active = false; this.course = null;
    clock.setSpeed(1);
    gps.ensure();
  },
  toStart() { this.s = 0; },
  speed() {
    if (R.state !== 'running' || !R.cur) return 1.3;          // 待機・休憩中は歩き
    if (R.mode === 'lap') {
      const el = clock.now() - R.cur.start;
      return el < 120000 ? 3.1 : 4.4;                         // 前半は上りで遅い
    }
    const ph = SIM_PHASES[R.cur.phase];
    if (!ph || !ph.work) return 1.3;
    return R.cur.phase === 0 ? 4.6 : 4.0;
  },
  pointAt(s) {
    s = ((s % this.total) + this.total) % this.total;
    for (let i = 1; i < this.cum.length; i++) {
      if (s <= this.cum[i]) {
        const a = this.route[i - 1], b = this.route[i], f = (s - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1] || 1);
        return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
      }
    }
    return this.route[0];
  },
  tick() {
    this.s += this.speed() * (0.92 + Math.random() * 0.16);
    const p = offset(this.pointAt(this.s), (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4);
    gps.emit({ lat: p.lat, lng: p.lng, acc: 4 + Math.random() * 5, t: clock.now() });
  },
};
function activeCourse() { return demo.active ? demo.course : store.data.course; }
function courseReady(c) { return !!(c && c.start && c.goal); }

/* ---------- 通過判定（ゲート） ---------- */
// 半径内に入ったら「いちばん近づいた瞬間」を記録し、半径から出たか4秒更新がなければ確定する
function newGate(p) { return { p, state: 'wait', best: null, lastImprove: 0 }; }
function gateStep(g, pt, radius) {
  const d = dist(pt, g.p);
  if (g.state === 'wait') {
    if (d <= radius) { g.state = 'inside'; g.best = { d, t: pt.t }; g.lastImprove = pt.t; }
    return false;
  }
  if (g.state === 'inside') {
    if (d < g.best.d) { g.best = { d, t: pt.t }; g.lastImprove = pt.t; }
    if (d > radius || pt.t - g.lastImprove > 4000) { g.state = 'done'; return true; }
  }
  return false;
}
function gateStale(g, now) {
  if (g && g.state === 'inside' && now - g.lastImprove > 4000) { g.state = 'done'; return true; }
  return false;
}
function packPt(pt, start) { return [+pt.lat.toFixed(6), +pt.lng.toFixed(6), Math.round((pt.t - start) / 100) / 10]; }

/* ---------- 計測の本体 ---------- */
const R = {
  mode: 'lap',          // lap | sim
  state: 'idle',        // idle | countdown | running | result
  session: null, cur: null, cdEnd: 0, cdLast: 0, restStart: 0, restCue: false, hiddenAt: null,

  isActive() { return this.state === 'countdown' || this.state === 'running'; },

  setMode(m) {
    if (this.session) { toast('計測中はモードを切り替えられません。「終了」を押してから切り替えてください。'); return; }
    this.mode = m; renderModeSeg(); renderRepList(); render();
  },

  start() {
    audio.unlock();
    wake.request();
    gps.ensure();
    if (!this.session) {
      const c = activeCourse();
      this.session = {
        id: 's' + Date.now().toString(36), type: this.mode, date: Date.now(), demo: demo.active, items: [],
        course: this.mode === 'lap' && c ? { start: c.start, climb: c.climb, goal: c.goal, radius: c.radius } : null,
      };
    }
    if (demo.active && this.mode === 'lap') demo.toStart();
    this.state = 'countdown';
    this.cdEnd = clock.now() + 3000;
    this.cdLast = 4;
    trackLine.setLatLngs([]);
    renderModeSeg(); render();
  },

  begin(now) {
    this.state = 'running';
    audio.beep(1320, 0.45);
    const base = { start: now, dist: 0, track: [], lastPt: null };
    if (this.mode === 'lap') {
      const c = activeCourse();
      base.climbMs = null;
      base.gates = {
        climb: c && c.climb ? newGate(c.climb) : null,
        goal: c && c.goal ? newGate(c.goal) : null,
      };
      audio.say(`${this.session.items.length + 1}本目、スタート`);
    } else {
      base.phase = 0; base.phaseStart = now; base.dists = [0, 0, 0]; base.cues = {};
      audio.say('1ラウンド、スタート');
    }
    this.cur = base;
    if (gps.last && Date.now() - gps.lastReal < 3000) this.addPoint(Object.assign({}, gps.last, { t: now }));
    render();
  },

  onPoint(pt) { if (this.state === 'running' && this.cur) this.addPoint(pt); },

  addPoint(pt) {
    const c = this.cur;
    if (!c || pt.acc > MAX_ACC || pt.t < c.start) return;
    if (this.mode === 'lap') { this.checkGates(pt); if (this.state !== 'running') return; }
    const last = c.lastPt;
    if (!last) { c.lastPt = pt; c.track.push(packPt(pt, c.start)); trackLine.addLatLng([pt.lat, pt.lng]); return; }
    const d = dist(last, pt), dt = (pt.t - last.t) / 1000;
    if (dt <= 0 || d / dt > MAX_SPEED) return;                        // GPSの飛び
    if (d < Math.max(2.5, Math.min(pt.acc, 20) * 0.35)) return;       // 止まっている時のブレ
    c.dist += d;
    if (this.mode === 'sim' && c.phase < c.dists.length) c.dists[c.phase] += d;
    c.lastPt = pt;
    c.track.push(packPt(pt, c.start));
    trackLine.addLatLng([pt.lat, pt.lng], d / dt);
  },

  checkGates(pt) {
    const c = this.cur, g = c.gates, radius = (activeCourse() || {}).radius || 20, el = pt.t - c.start;
    if (g.climb && g.climb.state !== 'done' && gateStep(g.climb, pt, radius)) this.onClimb();
    const armed = g.goal && ((g.climb ? g.climb.state === 'done' : true) && el > 30000 || el > 150000);
    if (armed && g.goal.state !== 'done' && gateStep(g.goal, pt, radius)) this.finishRep(g.goal.best.t, false);
  },

  onClimb() {
    const c = this.cur;
    c.climbMs = c.gates.climb.best.t - c.start;
    audio.beep(990, 0.12, 2);
    audio.say(`上り、${speakTime(c.climbMs)}`);
  },

  finishRep(endT, manual) {
    const c = this.cur;
    const total = Math.round(endT - c.start);
    const item = {
      start: Date.now() - Math.round((clock.now() - c.start) / clock.speed),
      totalMs: total,
      climbMs: c.climbMs != null ? Math.round(c.climbMs) : null,
      secondMs: c.climbMs != null ? Math.round(total - c.climbMs) : null,
      dist: Math.round(c.dist), manual: !!manual, track: c.track,
    };
    this.session.items.push(item);
    this.persist();
    this.cur = null; this.state = 'result'; this.restStart = endT; this.restCue = false;
    audio.beep(660, 0.3, 3);
    audio.say(`${manual ? 'ストップ' : 'ゴール'}。${speakTime(total)}`);
    renderRepList(); render();
  },

  finishSet(endT) {
    const c = this.cur;
    const item = {
      start: Date.now() - Math.round((clock.now() - c.start) / clock.speed),
      r1: Math.round(c.dists[0]), rest: Math.round(c.dists[1]), r2: Math.round(c.dists[2]), track: c.track,
    };
    this.session.items.push(item);
    this.persist();
    this.cur = null; this.state = 'result'; this.restStart = endT; this.restCue = false;
    audio.beep(660, 0.3, 3);
    audio.say(`終了。1ラウンド${item.r1}メートル、2ラウンド${item.r2}メートル`);
    renderRepList(); render();
  },

  persist() {
    const list = store.data.sessions;
    if (!list.some(s => s.id === this.session.id)) list.push(this.session);
    store.save();
  },

  tick() {
    const now = clock.now();
    if (this.state === 'countdown') {
      const left = Math.ceil((this.cdEnd - now) / 1000);
      if (left !== this.cdLast && left > 0) { this.cdLast = left; audio.beep(880, 0.12); }
      if (now >= this.cdEnd) this.begin(this.cdEnd);
      return;
    }
    if (this.state === 'running' && this.mode === 'lap') {
      const g = this.cur.gates;
      if (gateStale(g.climb, now)) this.onClimb();
      if (gateStale(g.goal, now)) this.finishRep(g.goal.best.t, false);
      return;
    }
    if (this.state === 'running' && this.mode === 'sim') {
      const c = this.cur, ph = SIM_PHASES[c.phase], left = ph.dur - (now - c.phaseStart);
      if (ph.work && left <= 10000 && !c.cues['10w' + c.phase]) { c.cues['10w' + c.phase] = 1; audio.say('ラスト10秒'); }
      if (!ph.work && left <= 10000 && !c.cues.r10) { c.cues.r10 = 1; audio.say('あと10秒'); }
      if (!ph.work) {
        const s = Math.ceil(left / 1000);
        if (s >= 1 && s <= 3 && !c.cues['cd' + s]) { c.cues['cd' + s] = 1; audio.beep(880, 0.12); }
      }
      if (left <= 0) {
        const end = c.phaseStart + ph.dur;
        c.phase++;
        if (c.phase >= SIM_PHASES.length) { this.finishSet(end); return; }
        c.phaseStart = end;
        if (SIM_PHASES[c.phase].work) { audio.beep(1320, 0.45); audio.say('2ラウンド、スタート'); }
        else { audio.beep(660, 0.25, 3); audio.say('インターバル。歩いて呼吸を整えて'); }
      }
      return;
    }
    if (this.state === 'result' && this.mode === 'sim' && !this.restCue && now - this.restStart >= SIM_SET_REST) {
      this.restCue = true; audio.beep(880, 0.2, 2); audio.say('3分経過。次のセットにいけます');
    }
  },

  mainButton() {
    const now = clock.now();
    if (this.state === 'idle' || this.state === 'result') { this.start(); return; }
    if (this.state === 'countdown') {
      this.state = this.session && this.session.items.length ? 'result' : 'idle';
      if (this.state === 'idle') { this.session = null; wake.release(); renderModeSeg(); }
      render(); return;
    }
    if (this.state === 'running') {
      if (this.mode === 'lap') { this.finishRep(now, true); return; }
      if (confirm('このセットを中止しますか？（このセットの記録は保存されません）')) {
        this.cur = null;
        this.state = this.session.items.length ? 'result' : 'idle';
        if (this.state === 'idle') { this.session = null; wake.release(); renderModeSeg(); }
        trackLine.setLatLngs([]);
        render();
      }
    }
  },

  endSession() {
    if (this.isActive()) return;
    const n = this.session ? this.session.items.length : 0;
    const sid = this.session && this.session.id;
    this.session = null; this.cur = null; this.state = 'idle';
    wake.release();
    trackLine.setLatLngs([]);
    renderModeSeg(); renderRepList(); render();
    if (n) toast(`保存しました（${n}${this.mode === 'lap' ? '本' : 'セット'}）`);
    if (n) openRpe(sid);
  },
};

/* ---------- 地図 ---------- */
function makeMap(el, opts = {}) {
  const map = L.map(el, Object.assign({ zoomControl: false, attributionControl: true, zoomSnap: 0.25 }, opts))
    .setView([DEFAULT_CENTER.lat, DEFAULT_CENTER.lng], 16);
  // 国土地理院の淡色地図を、色反転でダーク化（キー不要・日本の地図が細かい）
  L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
    maxZoom: 20, maxNativeZoom: 18, className: 'darktiles',
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>',
  }).addTo(map);
  map.attributionControl.setPrefix(false);
  return map;
}

/* ペースで色分けしたルート線（Nike Run風） */
const PACE_STOPS = [[2.3, [255, 69, 58]], [3.0, [255, 159, 10]], [3.7, [255, 214, 10]], [4.4, [48, 209, 88]]]; // m/s → 色
function paceColor(v) {
  if (v == null || !isFinite(v)) return '#ff6a1a';
  const S = PACE_STOPS;
  if (v <= S[0][0]) return `rgb(${S[0][1]})`;
  for (let i = 1; i < S.length; i++) {
    if (v <= S[i][0]) {
      const t = (v - S[i - 1][0]) / (S[i][0] - S[i - 1][0]);
      const c = S[i - 1][1].map((a, k) => Math.round(a + (S[i][1][k] - a) * t));
      return `rgb(${c})`;
    }
  }
  return `rgb(${S[S.length - 1][1]})`;
}
class RouteLine {
  constructor(map, opts = {}) {
    this.w = opts.weight || 6;
    this.group = L.layerGroup().addTo(map);
    this.glow = L.polyline([], { color: opts.glow || '#ff6a1a', weight: this.w + 12, opacity: 0.16, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.group);
    this.casing = L.polyline([], { color: '#000', weight: this.w + 4, opacity: 0.6, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.group);
    this.segs = L.layerGroup().addTo(this.group);
    this.start = null; this.prev = null; this.vs = [];
  }
  setLatLngs(arr) {
    this.glow.setLatLngs([]); this.casing.setLatLngs([]); this.segs.clearLayers();
    this.prev = null; this.vs = [];
    if (this.start) { this.start.remove(); this.start = null; }
    (arr || []).forEach(ll => this.addLatLng(ll));
  }
  addLatLng(ll, v) {
    this.glow.addLatLng(ll); this.casing.addLatLng(ll);
    if (!this.prev) {
      this.start = L.marker(ll, { icon: L.divIcon({ className: 'pin-start', iconSize: [14, 14] }), interactive: false }).addTo(this.group);
    } else {
      if (v != null) { this.vs.push(v); if (this.vs.length > 4) this.vs.shift(); }
      const sv = this.vs.length ? this.vs.reduce((a, b) => a + b, 0) / this.vs.length : null;
      L.polyline([this.prev, ll], { color: paceColor(sv), weight: this.w, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(this.segs);
    }
    this.prev = ll;
  }
  remove() { this.group.remove(); }
}
// 保存済みトラック [[lat,lng,tSec],...] をペース色で描く
function drawPacedTrack(layer, track, opts = {}) {
  const g = L.layerGroup().addTo(layer);
  const rl = new RouteLine(g, opts);
  for (let i = 0; i < track.length; i++) {
    const p = track[i], q = track[i - 1];
    let v = null;
    if (q) { const dt = p[2] - q[2]; if (dt > 0) v = dist({ lat: q[0], lng: q[1] }, { lat: p[0], lng: p[1] }) / dt; }
    rl.addLatLng([p[0], p[1]], v);
  }
  if (track.length > 1) {
    const e = track[track.length - 1];
    L.marker([e[0], e[1]], { icon: L.divIcon({ className: 'pin-end', iconSize: [16, 16] }), interactive: false }).addTo(g);
  }
  return g;
}
function drawCourse(layer, c) {
  layer.clearLayers();
  if (!c) return;
  ['start', 'climb', 'goal'].forEach(k => {
    const p = c[k]; if (!p) return;
    const m = CP_META[k];
    L.circle([p.lat, p.lng], { radius: c.radius || 20, color: m.color, weight: 1.5, opacity: 0.7, dashArray: '4 5', fillColor: m.color, fillOpacity: 0.08, interactive: false }).addTo(layer);
    L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'cp', html: `<span style="--c:${m.color}">${m.short}</span>`, iconSize: [26, 26] }), title: m.label }).addTo(layer);
  });
}

let runMap, runCourseLayer, trackLine, posMarker, accCircle, follow = true, firstFix = true;
let courseMap, courseLayer, courseMe, pickMode = null;
let detailMap, detailLayer, detailRepLayer, detailId = null, detailSel = null;
function detailRep(s) {
  if (detailSel != null && s.items[detailSel]) return detailSel;
  if (s.type === 'lap' && s.items.length) { let b = 0; s.items.forEach((it, i) => { if (it.totalMs < s.items[b].totalMs) b = i; }); return b; }
  return 0;
}
function showDetailRep(s, idx) {
  detailSel = idx;
  detailRepLayer.clearLayers();
  s.items.forEach((it, i) => {
    if (i === idx || !(it.track || []).length) return;
    L.polyline(it.track.map(p => [p[0], p[1]]), { color: '#ffffff', weight: 3, opacity: 0.22, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(detailRepLayer);
  });
  const it = s.items[idx];
  if (it && (it.track || []).length > 1) drawPacedTrack(detailRepLayer, it.track, { weight: 7 });
  document.querySelectorAll('#detailBody tr[data-rep]').forEach(tr => tr.classList.toggle('sel', +tr.dataset.rep === idx));
}

function initMaps() {
  runMap = makeMap('runMap');
  runCourseLayer = L.layerGroup().addTo(runMap);
  trackLine = new RouteLine(runMap, { weight: 7 });
  accCircle = L.circle([0, 0], { radius: 1, color: '#0a84ff', weight: 0, fillOpacity: 0.12, interactive: false });
  posMarker = L.marker([0, 0], { icon: L.divIcon({ className: 'me', html: '<i></i>', iconSize: [22, 22] }), interactive: false, zIndexOffset: 1000 });
  runMap.on('dragstart', () => { follow = false; });
  drawCourse(runCourseLayer, activeCourse());
}

gps.listeners.push(pt => {
  const ll = [pt.lat, pt.lng];
  if (!runMap.hasLayer(posMarker)) { posMarker.addTo(runMap); accCircle.addTo(runMap); }
  posMarker.setLatLng(ll); accCircle.setLatLng(ll); accCircle.setRadius(pt.acc);
  if (firstFix) { firstFix = false; runMap.setView(ll, 17); }
  else if (follow) runMap.panTo(ll, { animate: false });
  if (courseMe) { courseMe.setLatLng(ll); if (!courseMap.hasLayer(courseMe)) courseMe.addTo(courseMap); }
  R.onPoint(pt);
});

/* ---------- 描画 ---------- */
function renderModeSeg() {
  $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === R.mode));
  $('#modeSeg').classList.toggle('locked', !!R.session);
}

function renderGpsPill() {
  const el = $('#gpsPill');
  el.className = 'pill';
  if (!gps.last || Date.now() - gps.lastReal > 6000) { el.textContent = gps.last ? 'GPS 待機中' : 'GPS 取得中'; return; }
  const a = Math.round(gps.last.acc);
  el.textContent = `GPS ±${a}m`;
  el.classList.add(a <= 10 ? 'good' : a <= 20 ? 'ok' : 'bad');
}

function render() {
  const now = clock.now(), s = R.state, m = R.mode;
  const items = R.session ? R.session.items : [];
  let phase = '', big = '0:00', bigCls = '', sub = '';
  let st = m === 'lap' ? [['--', '距離'], ['--', 'ペース'], ['--', '上りタイム']] : [['--', '1Rの距離'], ['--', '2Rの距離'], ['--', '2R ÷ 1R']];

  if (s === 'idle') {
    const c = activeCourse();
    phase = m === 'lap' ? '周回リピート' : '試合模擬（1分 / 30秒 / 1分）';
    big = m === 'lap' ? '0:00' : '1:00';
    sub = m === 'lap'
      ? (courseReady(c) ? (c.climb ? 'コース登録済み：上り区間とゴールを自動計測' : 'コース登録済み：ゴール通過で自動停止') : 'コース未登録：ストップは手動（右上の「コース」で登録できます）')
      : 'スタートの3秒後に1Rが始まります';
  } else if (s === 'countdown') {
    phase = m === 'lap' ? `${items.length + 1}本目` : `${items.length + 1}セット目`;
    big = String(Math.max(1, Math.ceil((R.cdEnd - now) / 1000)));
    sub = 'まもなくスタート';
  } else if (s === 'running' && m === 'lap') {
    const c = R.cur, el = now - c.start;
    phase = `${items.length + 1}本目　走行中`;
    big = fmtTime(el); bigCls = 'work';
    st = [[fmtDist(c.dist), '距離'], [fmtPace(el, c.dist), 'ペース'],
          [c.climbMs != null ? fmtTime(c.climbMs) : '計測中', '上りタイム']];
    sub = gateHint(c);
  } else if (s === 'running' && m === 'sim') {
    const c = R.cur, ph = SIM_PHASES[c.phase], left = ph.dur - (now - c.phaseStart);
    phase = `${items.length + 1}セット目　${ph.label}`;
    big = fmtCountdown(left); bigCls = ph.work ? 'work' : 'rest';
    sub = ph.work ? '全力で動き続ける' : '歩いて呼吸を整える';
    const r1 = Math.round(c.dists[0]), r2 = Math.round(c.dists[2]);
    st = [[r1 + ' m', '1Rの距離'], [c.phase >= 2 ? r2 + ' m' : '--', '2Rの距離'], [c.phase >= 2 ? pct(r2, r1) : '--', '2R ÷ 1R']];
  } else if (s === 'result' && m === 'lap') {
    const last = items[items.length - 1], rest = now - R.restStart;
    phase = `${items.length}本目 完了 — 休憩中`;
    big = fmtTime(last.totalMs);
    sub = `休憩 ${fmtTime(rest)}　｜　準備ができたら「次の1本」`;
    st = [[fmtDist(last.dist), '距離'], [fmtPace(last.totalMs, last.dist), 'ペース'],
          [last.climbMs != null ? fmtTime(last.climbMs) : '--', '上りタイム']];
  } else if (s === 'result' && m === 'sim') {
    const last = items[items.length - 1], left = SIM_SET_REST - (now - R.restStart);
    phase = `${items.length}セット目 完了 — セット間の休憩`;
    big = left > 0 ? fmtCountdown(left) : '+' + fmtTime(-left); bigCls = 'rest';
    sub = left > 0 ? '次のセットまで（目安3分）' : '3分経過。準備ができたら「次のセット」';
    st = [[last.r1 + ' m', '1Rの距離'], [last.r2 + ' m', '2Rの距離'], [pct(last.r2, last.r1), '2R ÷ 1R']];
  }

  $('#phaseLabel').textContent = phase;
  const bt = $('#bigTime'); bt.textContent = big; bt.className = 'bigtime ' + bigCls;
  $('#subLine').textContent = sub;
  [1, 2, 3].forEach(i => { $('#st' + i).textContent = st[i - 1][0]; $('#st' + i + 'l').textContent = st[i - 1][1]; });

  const btn = $('#btnMain');
  btn.className = 'primary';
  if (s === 'idle') btn.textContent = 'スタート';
  else if (s === 'countdown') { btn.textContent = 'キャンセル'; btn.classList.add('cancel'); }
  else if (s === 'running') { btn.textContent = m === 'lap' ? 'ストップ' : '中止'; btn.classList.add('stop'); }
  else { btn.textContent = m === 'lap' ? '次の1本' : '次のセット'; btn.classList.add('next'); }
  $('#btnEnd').classList.toggle('hidden', s !== 'result');

  $('#demoBanner').classList.toggle('hidden', !demo.active);
  renderGpsPill();

  if (!$('#lockOverlay').classList.contains('hidden')) {
    $('#lkPhase').textContent = phase;
    const lt = $('#lkTime'); lt.textContent = big; lt.className = 'lk-time ' + bigCls;
    $('#lkSub').textContent = s === 'running' && m === 'lap' ? `${st[0][0]}　${st[1][0]}` : sub;
  }
}

function gateHint(c) {
  const g = c.gates, p = gps.last;
  if (!g.goal && !g.climb) return 'コース未登録：ゴールで「ストップ」を押してください';
  if (!p) return '';
  if (g.climb && g.climb.state !== 'done') return `上り終わりまで 約${Math.round(dist(p, g.climb.p))} m`;
  if (g.goal) return `ゴールまで 約${Math.round(dist(p, g.goal.p))} m（通過で自動停止）`;
  return '';
}

function prevSession(type, isDemo, excludeId) {
  return store.data.sessions
    .filter(s => s.type === type && !!s.demo === !!isDemo && s.id !== excludeId && s.items.length)
    .sort((a, b) => b.date - a.date)[0] || null;
}

function renderRepList() {
  const el = $('#repList');
  const items = R.session ? R.session.items : [];
  const prev = prevSession(R.mode, demo.active, R.session && R.session.id);
  let html = '';
  if (R.mode === 'lap') {
    const best = items.length ? Math.min(...items.map(i => i.totalMs)) : null;
    items.forEach((it, i) => {
      html += `<div class="rep"><span><b class="${it.totalMs === best && items.length > 1 ? 'best' : ''}">${i + 1}本目　${fmtTime(it.totalMs)}</b>${it.manual ? ' <small>手動</small>' : ''}</span>
        <small>上り ${it.climbMs != null ? fmtTime(it.climbMs) : '--'}　後半 ${it.secondMs != null ? fmtTime(it.secondMs) : '--'}</small></div>`;
    });
    if (prev) {
      const f = prev.items[0];
      html += `<div class="rep prev"><span>前回（${fmtDate(prev.date)}）1本目</span><small>${fmtTime(f.totalMs)}　上り ${f.climbMs != null ? fmtTime(f.climbMs) : '--'}</small></div>`;
    }
  } else {
    items.forEach((it, i) => {
      html += `<div class="rep"><span><b>${i + 1}セット目</b></span><small>1R ${it.r1}m　2R ${it.r2}m　${pct(it.r2, it.r1)}</small></div>`;
    });
    if (prev) {
      const f = prev.items[0];
      html += `<div class="rep prev"><span>前回（${fmtDate(prev.date)}）1セット目</span><small>1R ${f.r1}m　2R ${f.r2}m</small></div>`;
    }
  }
  el.innerHTML = html;
}

/* ---------- 履歴 ---------- */
function sessionSummary(s) {
  if (s.type === 'lap') {
    const best = Math.min(...s.items.map(i => i.totalMs));
    const climbs = s.items.filter(i => i.climbMs != null).map(i => i.climbMs);
    return {
      main: `${s.items.length}本　ベスト ${fmtTime(best)}`,
      sub: climbs.length ? `上りベスト ${fmtTime(Math.min(...climbs))}　｜　1本目 ${fmtTime(s.items[0].totalMs)}` : `1本目 ${fmtTime(s.items[0].totalMs)}`,
    };
  }
  const r1 = Math.round(s.items.reduce((a, i) => a + i.r1, 0) / s.items.length);
  const r2 = Math.round(s.items.reduce((a, i) => a + i.r2, 0) / s.items.length);
  return { main: `${s.items.length}セット　1R平均 ${r1} m`, sub: `2R平均 ${r2} m　｜　2R ÷ 1R ${pct(r2, r1)}` };
}

function renderHistory() {
  const runs = store.data.sessions.filter(s => s.items && s.items.length).map(s => ({ t: s.date, s }));
  const byDay = {};
  strengthLogs().forEach(l => { const k = dayKey(new Date(l.date)); (byDay[k] = byDay[k] || { t: l.date, logs: [] }).logs.push(l); });
  const strs = Object.values(byDay).map(v => ({ t: v.t, str: v.logs }));
  const gyms = Object.keys(store.data.checks || {}).filter(k => (store.data.checks[k] || []).includes('gym'))
    .map(k => { const [y, mo, da] = k.split('-').map(Number); return { t: new Date(y, mo - 1, da, 12).getTime(), gym: true }; });
  const list = runs.concat(strs, gyms).sort((a, b) => b.t - a.t);
  const el = $('#historyList');
  if (!list.length) { el.innerHTML = '<p class="empty">まだ記録がありません。<br>ラン・ジム・筋トレをやると、ここに並びます。</p>'; return; }
  const dOnly = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}(${DOW[d.getDay()]})`; };
  el.innerHTML = list.map(x => {
    if (x.gym) return `<div class="card nolink"><div class="t"><span>${dOnly(x.t)}</span><span><span class="tag gym">ジム</span></span></div><div class="m">キックジム</div></div>`;
    if (x.str) {
      const sets = x.str.map(l => { const kg = Math.max(0, ...l.sets.map(z => z.kg || 0)); return `${EX_NAME[l.ex] || l.ex} ${kg ? kg + 'kg' : '自重'}×${l.sets.map(z => z.reps).join('/')}`; });
      const td = new Date(x.t), rp = (strengthDays()[`${td.getFullYear()}-${td.getMonth() + 1}-${td.getDate()}`] || {}).rpe;  // exercise.html の日付キー（0埋めなし）
      return `<div class="card nolink"><div class="t"><span>${dOnly(x.t)}</span><span><span class="tag str">筋トレ</span></span></div><div class="m">${x.str.length} / 16 種目${rp ? `　<small style="color:var(--muted);font-size:13px">きつさ ${rp}</small>` : ''}</div><div class="s">${esc(sets.join('　'))}</div></div>`;
    }
    const s = x.s, sm = sessionSummary(s);
    return `<button class="card" data-id="${esc(s.id)}">
      <div class="t"><span>${fmtDate(s.date)}</span><span><span class="tag ${s.type}">${s.type === 'lap' ? '周回リピート' : '試合模擬'}</span>${s.demo ? '<span class="tag demo">デモ</span>' : ''}</span></div>
      <div class="m">${sm.main}</div><div class="s">${sm.sub}</div></button>`;
  }).join('');
}

function openDetail(id) {
  const s = store.data.sessions.find(x => x.id === id);
  if (!s) return;
  if (detailId !== id) detailSel = null;
  detailId = id;
  $('#detail').classList.remove('hidden');
  $('#detailTitle').textContent = `${fmtDate(s.date)}　${s.type === 'lap' ? '周回リピート' : '試合模擬'}`;
  if (!detailMap) { detailMap = makeMap('detailMap'); detailLayer = L.layerGroup().addTo(detailMap); }
  setTimeout(() => {
    detailMap.invalidateSize();
    detailLayer.clearLayers();
    if (s.course) { const cl = L.layerGroup().addTo(detailLayer); drawCourse(cl, s.course); }
    const bounds = [];
    s.items.forEach(it => (it.track || []).forEach(p => bounds.push([p[0], p[1]])));
    detailRepLayer = L.layerGroup().addTo(detailLayer);
    showDetailRep(s, detailRep(s));
    if (bounds.length) detailMap.fitBounds(bounds, { padding: [28, 28] });
  }, 60);

  let html = '';
  if (s.type === 'lap') {
    const best = Math.min(...s.items.map(i => i.totalMs));
    const climbs = s.items.filter(i => i.climbMs != null).map(i => i.climbMs);
    const bestClimb = climbs.length ? Math.min(...climbs) : null;
    html += `<table><tr><th>本数</th><th>タイム</th><th>上り</th><th>後半</th><th>距離</th><th>ペース</th></tr>`;
    s.items.forEach((it, i) => {
      html += `<tr data-rep="${i}"><td><span class="swatch"></span>${i + 1}本目${it.manual ? '<small>（手動）</small>' : ''}</td>
        <td class="${it.totalMs === best ? 'best' : ''}">${fmtTime(it.totalMs)}</td>
        <td class="${it.climbMs != null && it.climbMs === bestClimb ? 'best' : ''}">${it.climbMs != null ? fmtTime(it.climbMs) : '--'}</td>
        <td>${it.secondMs != null ? fmtTime(it.secondMs) : '--'}</td>
        <td>${Math.round(it.dist)} m</td><td>${fmtPace(it.totalMs, it.dist)}</td></tr>`;
    });
    html += '</table>';
    if (s.items.length > 1) {
      const drop = s.items[s.items.length - 1].totalMs - s.items[0].totalMs;
      html += `<p class="note">最後の1本は1本目より ${drop >= 0 ? '+' : '-'}${Math.abs(Math.round(drop / 1000))}秒。落ち幅が小さいほど、後半まで出力を保てている目安になります。</p>`;
    }
  } else {
    html += `<table><tr><th>セット</th><th>1R</th><th>2R</th><th>2R ÷ 1R</th></tr>`;
    s.items.forEach((it, i) => {
      html += `<tr data-rep="${i}"><td><span class="swatch"></span>${i + 1}セット目</td><td>${it.r1} m</td><td>${it.r2} m</td><td>${pct(it.r2, it.r1)}</td></tr>`;
    });
    html += '</table><p class="note">「2R ÷ 1R」が100%に近いほど、2Rで失速していない目安になります。GPSの誤差があるため、数mの差は誤差の範囲として見てください。</p>';
  }
  html = rpeLine(s) + `<p class="note tapnote">行をタップすると、その${s.type === 'lap' ? '本' : 'セット'}のルートを地図に表示します</p>` + html;
  $('#detailBody').innerHTML = html;
  $('#detailBody').onclick = (e) => { const tr = e.target.closest('tr[data-rep]'); if (tr) showDetailRep(s, +tr.dataset.rep); };
  document.querySelectorAll('#detailBody tr[data-rep]').forEach(tr => tr.classList.toggle('sel', +tr.dataset.rep === detailRep(s)));
}

/* ---------- コース設定 ---------- */
function renderCourse() {
  const c = store.data.course;
  ['start', 'climb', 'goal'].forEach(k => {
    $('#cp-' + k).textContent = c[k] ? `登録済み（${c[k].lat.toFixed(5)}, ${c[k].lng.toFixed(5)}）` : '未登録';
  });
  $$('.cp-row button[data-act="tap"]').forEach(b => b.classList.toggle('on', b.closest('.cp-row').dataset.cp === pickMode));
  $('#courseHint').textContent = pickMode
    ? `地図をタップして「${CP_META[pickMode].label}」の場所を指定してください。`
    : '「地図で」を押してから地図をタップすると、その地点を登録できます。現地なら「現在地」でも登録できます。';
  $('#radiusSel').value = String(c.radius || 20);
  if (courseLayer) drawCourse(courseLayer, c);
  if (runCourseLayer) drawCourse(runCourseLayer, activeCourse());
}

function setCheckpoint(k, ll) {
  if (R.session) { toast('計測中はコースを変更できません'); return; }
  store.data.course[k] = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) };
  store.save();
  pickMode = null;
  renderCourse();
  toast(`${CP_META[k].label}を登録しました`);
}

function initCourseView() {
  if (courseMap) { courseMap.invalidateSize(); renderCourse(); return; }
  courseMap = makeMap('courseMap');
  courseLayer = L.layerGroup().addTo(courseMap);
  courseMe = L.marker([0, 0], { icon: L.divIcon({ className: 'me', html: '<i></i>', iconSize: [22, 22] }), interactive: false, zIndexOffset: 1000 });
  const c = store.data.course;
  const pts = ['start', 'climb', 'goal'].map(k => c[k]).filter(Boolean);
  if (pts.length) courseMap.fitBounds(pts.map(p => [p.lat, p.lng]), { padding: [60, 60], maxZoom: 17 });
  else if (gps.last) courseMap.setView([gps.last.lat, gps.last.lng], 17);
  courseMap.on('click', e => { if (pickMode) setCheckpoint(pickMode, e.latlng); });
  renderCourse();
}

/* ---------- ロック画面 ---------- */
function showLock() { $('#lockOverlay').classList.remove('hidden'); render(); }
function hideLock() { $('#lockOverlay').classList.add('hidden'); }

/* ---------- バックアップ ---------- */
async function exportData() {
  const json = JSON.stringify(Object.assign({}, store.data, { strength: { logs: strengthLogs(), days: strengthDays() } }));
  const d = new Date();
  const name = `fightprep-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Fight Prep バックアップ' }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

function importData(file) {
  const fr = new FileReader();
  fr.onload = () => {
    let d;
    try { d = JSON.parse(fr.result); } catch (e) { toast('ファイルを読み込めませんでした'); return; }
    if (!d || !Array.isArray(d.sessions)) { toast('このアプリのバックアップではないようです'); return; }
    const have = new Set(store.data.sessions.map(s => s.id));
    const add = d.sessions.filter(s => s && s.id && Array.isArray(s.items) && !have.has(s.id));
    if (!confirm(`記録 ${add.length}件を追加します。よろしいですか？`)) return;
    store.data.sessions.push(...add);
    if (Array.isArray(d.weights)) { const have = new Set((store.data.weights || []).map(w => w.d)); store.data.weights = (store.data.weights || []).concat(d.weights.filter(w => w && w.d && !have.has(w.d))); }
    if (d.checks && typeof d.checks === 'object') { store.data.checks = store.data.checks || {}; Object.keys(d.checks).forEach(k => { store.data.checks[k] = Array.from(new Set([...(store.data.checks[k] || []), ...(d.checks[k] || [])])); }); }
    if (d.strength && Array.isArray(d.strength.logs)) {
      const cur = strengthLogs(), have = new Set(cur.map(l => l.ex + '@' + l.date));
      const merged = cur.concat(d.strength.logs.filter(l => l && l.ex && !have.has(l.ex + '@' + l.date))).sort((a, b) => a.date - b.date);
      const days = Object.assign({}, d.strength.days || {}, strengthDays());
      try { localStorage.setItem(STRENGTH_KEY, JSON.stringify({ logs: merged, days })); } catch (e) {}
    }
    const c = store.data.course;
    if (!c.start && !c.goal && d.course) store.data.course = Object.assign({ radius: 20 }, d.course);
    store.save();
    renderCourse(); renderHistory(); renderRepList(); renderHome();
    toast(`${add.length}件を追加しました`);
  };
  fr.readAsText(file);
}

/* ---------- イベント ---------- */
/* ---------- ホーム ---------- */
const FIGHT_DATE = new Date(2027, 0, 17);   // XSTREAM1（日）
const STRENGTH_KEY = 'fightprep.strength.v1';
const EX_NAME = {
  rdl: 'ルーマニアンデッドリフト', bulgarian: 'ブルガリアンスクワット', squat: 'バーベルスクワット', lunge: 'フロントランジ',
  jump_squat: 'ジャンプスクワット', box_jump: 'ボックスジャンプ', mb_throw: 'メディシンボール回旋投げ', russian_twist: 'ロシアンツイスト',
  crunch: '腹筋（クランチ）', one_arm_row: 'ワンハンドロウ', bench_press: 'ベンチプレス', bench_dips: 'ベンチディップス',
  shoulder_press: 'ショルダープレス', side_raise: 'サイドレイズ', front_raise: 'フロントレイズ', arm_curl: 'アームカール',
};
// 曜日ごとの予定の種類
const KIND = {
  lap:  { short: '外周', name: '朝ラン：外周リピート', desc: '外周を1周ずつ全力→休憩をくり返す。上りの区間タイムも自動で記録', mode: 'lap', btn: '周回リピートで計測する' },
  hill: { short: '坂',   name: '朝ラン：坂ダッシュ',   desc: '坂で 1分ダッシュ → 30秒休み → 1分ダッシュ。試合と同じリズムで距離を比べる', mode: 'sim', btn: '試合模擬（1分×2）で計測する' },
  gym:  { short: 'ジム', name: 'キックジム',           desc: '技術・ミット・スパー', check: 'gym' },
  rest: { short: '休',   name: '休み',                 desc: '回復日。軽いストレッチ程度' },
};
const DEFAULT_PLAN = ['gym', 'lap', 'hill', 'lap', 'hill', 'lap', 'gym'];   // 日〜土
const DOW = '日月火水木金土';

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function planFor(dow) { const p = store.data.settings.plan; return (p && KIND[p[dow]]) ? p[dow] : DEFAULT_PLAN[dow]; }
function strengthDays() { try { return (JSON.parse(localStorage.getItem(STRENGTH_KEY)) || {}).days || {}; } catch (e) { return {}; } }
// 筋トレの下書き（✓を付けたが「記録する」を押していない種目）
function strengthDraft() { try { const d = JSON.parse(localStorage.getItem('fightprep.strength.draft.v1')); const n = d && d.items ? Object.values(d.items).filter(v => v.done).length : 0; return n ? { n, day: d.day } : null; } catch (e) { return null; } }
function strengthLogs() { try { return (JSON.parse(localStorage.getItem(STRENGTH_KEY)) || { logs: [] }).logs || []; } catch (e) { return []; } }

// 日付ごとの実績：run（実走のみ。デモは除く）・strength・gym
function doneMap() {
  const m = {};
  const add = (k, what) => { (m[k] = m[k] || new Set()).add(what); };
  store.data.sessions.forEach(s => { if (!s.demo && s.items && s.items.length) add(dayKey(new Date(s.date)), 'run'); });
  strengthLogs().forEach(l => add(dayKey(new Date(l.date)), 'strength'));
  const ch = store.data.checks || {};
  Object.keys(ch).forEach(k => (ch[k] || []).forEach(w => add(k, w)));
  return m;
}
function isDone(done, d, kind) {
  const s = done[dayKey(d)]; if (!s) return false;
  if (kind === 'lap' || kind === 'hill') return s.has('run');
  if (kind === 'gym') return s.has('gym');
  return false;
}
// その週末（土日）に筋トレを記録したか
function weekendStrength(done, d) {
  const sat = addDays(d, d.getDay() === 0 ? -1 : 6 - d.getDay());
  return [sat, addDays(sat, 1)].find(x => done[dayKey(x)] && done[dayKey(x)].has('strength')) || null;
}

function renderHome() {
  renderWeight();
  const today = startOfDay(new Date());
  const done = doneMap();
  const days = Math.round((FIGHT_DATE - today) / 864e5);

  $('#hmToday').textContent = `${today.getMonth() + 1}/${today.getDate()}(${DOW[today.getDay()]})`;
  $('#hmDays').textContent = days > 0 ? days : (days === 0 ? '当日' : '--');
  // 残りの週末・ジム日（試合前日まで）
  let we = 0, gymDays = 0;
  for (let d = today; d < FIGHT_DATE; d = addDays(d, 1)) {
    if (d.getDay() === 6) we++;
    if (planFor(d.getDay()) === 'gym') gymDays++;
  }
  const weeks = Math.ceil(days / 7);
  $('#hmMeta').innerHTML = days > 0
    ? `<span><b>${weeks}</b>週前</span><span>残りの週末 <b>${we}</b>回</span><span>ジム予定 <b>${gymDays}</b>日</span>`
    : '';
  // 0〜84日（12週）を基準にバーを描く：満タン＝試合当日
  $('#hmBar').style.width = Math.max(0, Math.min(100, (1 - days / 84) * 100)) + '%';

  // 今日のメニュー
  const kind = planFor(today.getDay());
  const K = KIND[kind];
  const dk = dayKey(today);
  let html = `<div class="hm-task ${isDone(done, today, kind) ? 'done' : ''}">
    <div class="hm-tt"><span class="hm-k k-${kind}">${K.short}</span><b>${K.name}</b>${isDone(done, today, kind) ? '<span class="ok">✓ 記録あり</span>' : ''}</div>
    <p>${K.desc}</p>
    ${K.mode ? `<button class="wide hm-go" data-mode="${K.mode}">${K.btn}</button>` : ''}
    ${K.check ? `<button class="wide hm-chk ${isDone(done, today, kind) ? 'on' : ''}" data-chk="${K.check}">${isDone(done, today, kind) ? '行った ✓（タップで取り消し）' : '行った'}</button>` : ''}
  </div>`;
  if (today.getDay() === 0 || today.getDay() === 6) {
    const ws = weekendStrength(done, today);
    const tdN = new Set(strengthLogs().filter(l => dayKey(new Date(l.date)) === dk).map(l => l.ex)).size;
    html += `<div class="hm-task ${ws ? 'done' : ''}">
      <div class="hm-tt"><span class="hm-k k-str">筋</span><b>筋トレ（土日どちらか）</b>${ws ? `<span class="ok">✓ ${DOW[ws.getDay()]}曜に実施</span>` : ''}</div>
      <p>${tdN ? `今日 ${tdN} / 16 種目おわり。` : ws ? '今週末の分は記録済み。' : (today.getDay() === 6 ? '今日か明日のどちらかで1回。16種目を順番にやって、終わったらタップ。' : '昨日やってなければ今日。16種目を順番にやって、終わったらタップ。')}</p>
      <button class="wide hm-go" data-view="strength">${tdN ? '続きをやる' : '今日の筋トレを始める（16種目）'}</button>
    </div>`;
  }
  const sd = strengthDraft();
  if (sd) html += `<button class="banner hm-go" data-view="strength" style="width:100%;border:0;text-align:left;font-weight:800">筋トレの未記録が ${sd.n} 種目あります → 「筋トレ」の一番下で記録</button>`;
  if (days > 0 && days <= 7) html += `<p class="banner">試合週。量は落として、疲れを抜く方向で（目安）。</p>`;
  $('#hmTodayList').innerHTML = html;

  // 今週（月〜日）
  const mon = addDays(today, -((today.getDay() + 6) % 7));
  let wk = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(mon, i), dow = d.getDay(), k = planFor(dow);
    const past = d < today, isT = d.getTime() === today.getTime();
    const ok = isDone(done, d, k);
    const str = (dow === 0 || dow === 6) ? weekendStrength(done, d) : null;
    const strHere = done[dayKey(d)] && done[dayKey(d)].has('strength');
    const fight = d.getTime() === FIGHT_DATE.getTime();
    wk += `<div class="hm-d ${isT ? 'today' : ''} ${past ? 'past' : ''}">
      <small>${DOW[dow]}</small><b>${d.getDate()}</b>
      ${fight ? '<span class="hm-k k-fight">試合</span>' : `<span class="hm-k k-${k}">${KIND[k].short}</span>`}
      <i class="${ok ? 'on' : (k === 'rest' ? 'none' : '')}">${k === 'rest' ? '' : (ok ? '●' : '○')}</i>
      ${(dow === 0 || dow === 6) ? `<span class="hm-s ${strHere ? 'on' : (str ? 'none' : '')}">筋${strHere ? '●' : (str ? '' : '○')}</span>` : (strHere ? '<span class="hm-s on">筋●</span>' : '')}
    </div>`;
  }
  $('#hmWeek').innerHTML = wk;

  // 最近の記録（実走とジム・筋トレをまとめて新しい順）
  const ev = [];
  store.data.sessions.filter(s => s.items && s.items.length).forEach(s => {
    const sm = sessionSummary(s);
    ev.push({ t: s.date, tag: s.type === 'lap' ? '周回' : '模擬', cls: s.type, main: sm.main, demo: s.demo });
  });
  const byDay = {};
  strengthLogs().forEach(l => { const k = dayKey(new Date(l.date)); (byDay[k] = byDay[k] || { t: l.date, ex: [] }).ex.push(EX_NAME[l.ex] || l.ex); });
  Object.values(byDay).forEach(v => ev.push({ t: v.t, tag: '筋トレ', cls: 'str', main: `${v.ex.length}種目：${v.ex.slice(0, 3).join('・')}${v.ex.length > 3 ? ' ほか' : ''}` }));
  Object.keys(store.data.checks || {}).forEach(k => { if ((store.data.checks[k] || []).includes('gym')) { const [y, mo, da] = k.split('-').map(Number); ev.push({ t: new Date(y, mo - 1, da, 12).getTime(), tag: 'ジム', cls: 'gym', main: 'キックジム', dateOnly: true }); } });
  ev.sort((a, b) => b.t - a.t);
  $('#hmRecent').innerHTML = ev.length ? ev.slice(0, 5).map(e => {
    const d = new Date(e.t);
    const ds = e.dateOnly ? `${d.getMonth() + 1}/${d.getDate()}(${DOW[d.getDay()]})` : fmtDate(e.t);
    return `<div class="hm-r"><span class="tag ${e.cls}">${e.tag}</span>${e.demo ? '<span class="tag demo">デモ</span>' : ''}<b>${esc(e.main)}</b><small>${ds}</small></div>`;
  }).join('') : '<p class="empty" style="padding:10px 0">まだ記録がありません。</p>';

  // 曜日ごとの予定（変更できる）
  const order = [1, 2, 3, 4, 5, 6, 0];
  $('#hmPlan').innerHTML = order.map(dow => `<div class="row"><label>${DOW[dow]}曜</label>
    <select data-dow="${dow}">${Object.keys(KIND).map(k => `<option value="${k}" ${planFor(dow) === k ? 'selected' : ''}>${KIND[k].name}</option>`).join('')}</select></div>`).join('');
}

// 今日のチェック（ジムの「行った」など）を切り替える
function toggleCheck(w) {
  const k = dayKey(new Date());
  const ch = store.data.checks = store.data.checks || {};
  const l = ch[k] = ch[k] || [];
  if (l.includes(w)) ch[k] = l.filter(x => x !== w); else l.push(w);
  if (!ch[k].length) delete ch[k];
  store.save();
}
function renderGymChk() {
  const on = ((store.data.checks || {})[dayKey(new Date())] || []).includes('gym');
  const b = $('#tmGymChk');
  b.classList.toggle('on', on);
  b.textContent = on ? '今日のジム：行った ✓（タップで取り消し）' : '今日のジム：行った';
}

function bindHome() {
  $('#view-home').addEventListener('click', e => {
    const go = e.target.closest('.hm-go');
    if (go) { if (go.dataset.view) { showView(go.dataset.view); return; } showView('run'); R.setMode(go.dataset.mode); return; }
    const ck = e.target.closest('.hm-chk');
    if (ck) { toggleCheck(ck.dataset.chk); renderHome(); }
  });
  $('#hmPlan').addEventListener('change', e => {
    const s = e.target.closest('select'); if (!s) return;
    const plan = (store.data.settings.plan || DEFAULT_PLAN).slice();
    plan[+s.dataset.dow] = s.value;
    store.data.settings.plan = plan; store.save(); renderHome();
    toast(`${DOW[+s.dataset.dow]}曜を「${KIND[s.value].name}」にしました`);
  });
}

/* ---------- 体重 ---------- */
const WEIGHT_LIMIT = 67.5;
function weights() { return (store.data.weights || []).slice().sort((a, b) => a.d < b.d ? -1 : 1); }
function renderWeight() {
  const w = weights(), last = w[w.length - 1];
  $('#wtNow').textContent = last ? last.kg.toFixed(1) : '--';
  if (!last) { $('#wtDiff').textContent = ''; $('#wtSub').textContent = '朝、トイレの後に量ると日ごとの比較がしやすい（目安）'; return; }
  const diff = +(last.kg - WEIGHT_LIMIT).toFixed(1);
  const el = $('#wtDiff');
  el.textContent = diff > 0 ? `リミットまで −${diff.toFixed(1)}kg` : `リミット内（${Math.abs(diff).toFixed(1)}kg 余裕）`;
  el.className = 'wt-diff ' + (diff > 0 ? 'over' : 'in');
  const [y, m, d] = last.d.split('-').map(Number);
  const wk = w.filter(x => x.d <= dayKey(addDays(new Date(y, m - 1, d), -7))).pop();
  const wkTxt = wk ? `　｜　1週間前（${+wk.d.slice(5, 7)}/${+wk.d.slice(8)}）比 ${(last.kg - wk.kg >= 0 ? '+' : '')}${(last.kg - wk.kg).toFixed(1)}kg` : '';
  $('#wtSub').textContent = `最終記録 ${m}/${d}${wkTxt}`;
}
function saveWeight() {
  const v = parseFloat(($('#wtInput').value || '').replace(',', '.'));
  if (!(v > 30 && v < 200)) { toast('体重を数字で入れてください（例 70.2）'); return; }
  const k = dayKey(new Date());
  const list = (store.data.weights || []).filter(x => x.d !== k);
  list.push({ d: k, kg: Math.round(v * 10) / 10 });
  store.data.weights = list; store.save();
  $('#wtInput').value = ''; $('#wtInput').blur();
  renderWeight(); toast(`今日の体重 ${v.toFixed(1)}kg を記録しました`);
}

/* ---------- きつさ（RPE）・心拍 ---------- */
let rpeTarget = null, rpeVal = null;
function openRpe(id) {
  const s = store.data.sessions.find(x => x.id === id); if (!s) return;
  rpeTarget = id; rpeVal = s.rpe || null;
  $('#rpeBtns').innerHTML = Array.from({ length: 10 }, (_, i) => `<button data-v="${i + 1}" class="${rpeVal === i + 1 ? 'on' : ''}">${i + 1}</button>`).join('');
  $('#hrInput').value = s.hr || '';
  $('#rpeSheet').classList.remove('hidden');
}
function closeRpe() { $('#rpeSheet').classList.add('hidden'); rpeTarget = null; }
function saveRpe() {
  const s = store.data.sessions.find(x => x.id === rpeTarget);
  if (s) {
    if (rpeVal) s.rpe = rpeVal; else delete s.rpe;
    const hr = parseInt($('#hrInput').value, 10);
    if (hr > 60 && hr < 240) s.hr = hr; else delete s.hr;
    store.save(); toast('きつさを記録しました');
    if (detailId === s.id) openDetail(s.id);
  }
  closeRpe(); renderHome();
}
function rpeLine(s) {
  return `<div class="cond"><span>きつさ <b>${s.rpe ? 'RPE ' + s.rpe : '--'}</b></span><span>最高心拍 <b>${s.hr ? s.hr + ' bpm' : '--'}</b></span><button class="link" data-rpe="${s.id}">${s.rpe || s.hr ? '編集' : '入力'}</button></div>`;
}

/* ---------- ジムタイマー ---------- */
const TM_PRESETS = { fight: { round: 60, rest: 30, rounds: 2, prep: 10 }, gym: { round: 180, rest: 60, rounds: 3, prep: 10 } };
const TM_LIMITS = { round: [15, 600], rest: [0, 300], rounds: [1, 15], prep: [0, 30] };
const tm = {
  state: 'idle', phases: [], startAt: 0, pausedAt: 0, pausedAcc: 0, idx: -1, warned: -1, cdLast: null,
  cfg() {
    const t = store.data.settings.timer = Object.assign({ preset: 'fight', custom: { ...TM_PRESETS.fight }, warn: true }, store.data.settings.timer || {});
    return t.preset === 'custom' ? t.custom : TM_PRESETS[t.preset];
  },
  build() {
    const c = this.cfg(), ph = [];
    if (c.prep) ph.push({ k: 'prep', dur: c.prep * 1000 });
    for (let i = 1; i <= c.rounds; i++) {
      ph.push({ k: 'round', n: i, dur: c.round * 1000 });
      if (i < c.rounds && c.rest) ph.push({ k: 'rest', n: i, dur: c.rest * 1000 });
    }
    this.phases = ph;
  },
  elapsed() { return (this.state === 'paused' ? this.pausedAt : Date.now()) - this.startAt - this.pausedAcc; },
  locate(el) {
    let acc = 0;
    for (let i = 0; i < this.phases.length; i++) { if (el < acc + this.phases[i].dur) return { i, left: acc + this.phases[i].dur - el }; acc += this.phases[i].dur; }
    return null;
  },
  main() {
    audio.unlock();
    if (this.state === 'idle' || this.state === 'done') {
      this.build(); this.startAt = Date.now(); this.pausedAcc = 0; this.idx = -1; this.warned = -1; this.cdLast = null;
      this.state = 'running'; wake.request();
    } else if (this.state === 'running') { this.state = 'paused'; this.pausedAt = Date.now(); }
    else if (this.state === 'paused') { this.pausedAcc += Date.now() - this.pausedAt; this.state = 'running'; wake.request(); }
    this.render();
  },
  reset() { this.state = 'idle'; this.idx = -1; if (!R.session) wake.release(); this.render(); },
  tick() {
    if (this.state !== 'running') return;
    const loc = this.locate(this.elapsed());
    if (!loc) {
      this.state = 'done'; audio.beep(660, 0.7, 3, 0.25); audio.say('終了。おつかれさま');
      if (!R.session) wake.release(); this.render(); return;
    }
    const p = this.phases[loc.i];
    if (loc.i !== this.idx) {
      this.idx = loc.i; this.cdLast = null;
      if (p.k === 'round') { audio.beep(1050, 0.35, 3, 0.12); audio.say(`ラウンド${p.n}、スタート`); }
      else if (p.k === 'rest') { audio.beep(660, 0.7, 1); audio.say('休憩'); }
      else if (p.k === 'prep') audio.say('準備');
    }
    const s = Math.ceil(loc.left / 1000);
    if (p.k === 'round' && store.data.settings.timer.warn && p.dur > 20000 && s <= 10 && this.warned !== loc.i) {
      this.warned = loc.i; audio.beep(1600, 0.04, 6, 0.06); audio.say('ラスト10秒');
    }
    if (p.k !== 'round' && s <= 3 && s >= 1 && this.cdLast !== s) { this.cdLast = s; audio.beep(880, 0.1); }
    this.render(loc);
  },
  render(loc) {
    if (!$('#view-timer').classList.contains('active') && this.state === 'running') return;
    const c = this.cfg(), t = store.data.settings.timer;
    $$('#tmPresets button').forEach(b => b.classList.toggle('on', b.dataset.p === t.preset));
    $('#tmPresets').classList.toggle('locked', this.state !== 'idle' && this.state !== 'done');
    $('#tmPresetPill').textContent = `${fmtSec(c.round)} × ${c.rounds}　休 ${fmtSec(c.rest)}`;
    $$('#tmSettings .step').forEach(el => { const k = el.dataset.k; el.querySelector('b').textContent = k === 'rounds' ? c[k] + ' 本' : fmtSec(c[k]); });
    $('#tmWarn').checked = !!t.warn;
    const face = $('#tmFace'), ring = $('#tmRing');
    let phase = '準備OK', time = fmtSec(c.round), round = `全${c.rounds}ラウンド`, frac = 1, cls = '';
    if (this.state === 'done') { phase = '終了'; time = '0:00'; round = 'おつかれさま'; frac = 0; cls = 'done'; }
    else if (this.state !== 'idle') {
      loc = loc || this.locate(this.elapsed());
      if (loc) {
        const p = this.phases[loc.i];
        phase = p.k === 'round' ? 'ラウンド' : p.k === 'rest' ? '休憩' : '準備';
        cls = p.k;
        time = fmtSec(Math.ceil(loc.left / 1000));
        round = p.k === 'round' ? `${p.n} / ${c.rounds}` : p.k === 'rest' ? `次は ${p.n + 1}R` : `まもなく 1R`;
        frac = loc.left / p.dur;
        if (p.k === 'round' && loc.left <= 10000 && t.warn) cls += ' warn';
      }
      if (this.state === 'paused') phase += '（一時停止）';
    }
    face.className = 'tm-face ' + cls;
    ring.style.strokeDashoffset = String(100 * (1 - frac));
    $('#tmPhase').textContent = phase; $('#tmTime').textContent = time; $('#tmRound').textContent = round;
    const mb = $('#tmMain');
    mb.textContent = this.state === 'running' ? '一時停止' : this.state === 'paused' ? '再開' : this.state === 'done' ? 'もう一度' : 'スタート';
    mb.className = 'primary' + (this.state === 'running' ? ' cancel' : '');
    $('#tmSettings').classList.toggle('locked', this.state === 'running' || this.state === 'paused');
  },
  step(k, d) {
    if (this.state === 'running' || this.state === 'paused') return;
    const t = store.data.settings.timer;
    if (t.preset !== 'custom') { t.custom = { ...TM_PRESETS[t.preset] }; t.preset = 'custom'; }
    const [lo, hi] = TM_LIMITS[k];
    t.custom[k] = Math.max(lo, Math.min(hi, t.custom[k] + d));
    store.save(); this.render();
  },
};
function fmtSec(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

function bindTimer() {
  tm.cfg();
  $('#tmMain').addEventListener('click', () => tm.main());
  $('#tmReset').addEventListener('click', () => tm.reset());
  $('#tmPresets').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || (tm.state !== 'idle' && tm.state !== 'done')) return;
    store.data.settings.timer.preset = b.dataset.p; store.save(); tm.state = 'idle'; tm.render();
  });
  $('#tmSettings').addEventListener('click', e => { const b = e.target.closest('.step button'); if (b) tm.step(b.closest('.step').dataset.k, +b.dataset.d); });
  $('#tmWarn').addEventListener('change', e => { store.data.settings.timer.warn = e.target.checked; store.save(); });
  setInterval(() => tm.tick(), 100);
}

/* ---------- グラフ ---------- */
function lineChart({ series, ref, unit, fmtY = v => v, invert = false, height = 170 }) {
  const all = series.flatMap(s => s.pts);
  if (!all.length) return '<p class="g-empty">まだ記録がありません</p>';
  const W = 360, H = height, L = 40, Rr = 12, T = 14, B = 24;
  const ts = all.map(p => p.t), vs = all.map(p => p.v).concat(ref != null ? [ref] : []);
  let t0 = Math.min(...ts), t1 = Math.max(...ts);
  if (t1 - t0 < 864e5) { t0 -= 864e5 * 1.5; t1 += 864e5 * 1.5; }
  let v0 = Math.min(...vs), v1 = Math.max(...vs);
  const pad = (v1 - v0) * 0.15 || Math.max(1, Math.abs(v1) * 0.03);
  v0 -= pad; v1 += pad;
  const X = t => L + (t - t0) / (t1 - t0) * (W - L - Rr);
  const Y = v => invert ? T + (v - v0) / (v1 - v0) * (H - T - B) : H - B - (v - v0) / (v1 - v0) * (H - T - B);
  let g = `<svg viewBox="0 0 ${W} ${H}" class="chart">`;
  for (let i = 0; i <= 3; i++) {
    const v = v0 + (v1 - v0) * i / 3, y = Y(v);
    g += `<line x1="${L}" x2="${W - Rr}" y1="${y}" y2="${y}" class="gl"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" class="gt">${fmtY(v)}</text>`;
  }
  if (ref != null) g += `<line x1="${L}" x2="${W - Rr}" y1="${Y(ref)}" y2="${Y(ref)}" class="gref"/><text x="${W - Rr}" y="${Y(ref) - 5}" text-anchor="end" class="gref-t">リミット ${ref}${unit}</text>`;
  const dl = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
  g += `<text x="${L}" y="${H - 6}" class="gt">${dl(t0)}</text><text x="${W - Rr}" y="${H - 6}" text-anchor="end" class="gt">${dl(t1)}</text>`;
  series.forEach(s => {
    const pts = s.pts.slice().sort((a, b) => a.t - b.t);
    if (pts.length > 1) g += `<polyline points="${pts.map(p => `${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round"/>`;
    pts.forEach(p => { g += `<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.2" fill="${s.color}"/>`; });
  });
  g += '</svg>';
  const legend = series.length > 1 ? `<div class="g-leg">${series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>` : '';
  return g + legend;
}
function renderGraphs() {
  const el = $('#graphView');
  const w = weights().map(x => { const [y, m, d] = x.d.split('-').map(Number); return { t: new Date(y, m - 1, d, 7).getTime(), v: x.kg }; });
  const runs = store.data.sessions.filter(s => s.items && s.items.length);
  const real = runs.filter(s => !s.demo);
  const useDemo = !real.length && runs.length;
  const src = useDemo ? runs : real;
  const laps = src.filter(s => s.type === 'lap'), sims = src.filter(s => s.type === 'sim');
  const sec = ms => ms / 1000;
  const fmtS = v => { const t = Math.round(v); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  let h = '';
  if (useDemo) h += '<p class="banner">実走の記録がまだないので、デモの記録で表示しています。</p>';
  const last = w[w.length - 1];
  h += `<div class="gcard"><div class="gh"><b>体重</b><small>${last ? `最新 ${last.v.toFixed(1)}kg` : 'ホームから記録'}</small></div>${lineChart({ series: [{ name: '体重', color: '#ff6a1a', pts: w }], ref: WEIGHT_LIMIT, unit: 'kg', fmtY: v => v.toFixed(1) })}</div>`;
  h += `<div class="gcard"><div class="gh"><b>外周リピート</b><small>下に行くほど速い</small></div>${lineChart({
    series: [
      { name: 'ベスト', color: '#ffd60a', pts: laps.map(s => ({ t: s.date, v: sec(Math.min(...s.items.map(i => i.totalMs))) })) },
      { name: '1本目', color: '#ff6a1a', pts: laps.map(s => ({ t: s.date, v: sec(s.items[0].totalMs) })) },
      { name: '上りベスト', color: '#30d158', pts: laps.filter(s => s.items.some(i => i.climbMs != null)).map(s => ({ t: s.date, v: sec(Math.min(...s.items.filter(i => i.climbMs != null).map(i => i.climbMs))) })) },
    ], invert: true, fmtY: fmtS })}</div>`;
  h += `<div class="gcard"><div class="gh"><b>試合模擬（坂ダッシュ）</b><small>1分あたりの平均距離</small></div>${lineChart({
    series: [
      { name: '1R', color: '#0a84ff', pts: sims.map(s => ({ t: s.date, v: avg(s.items.map(i => i.r1)) })) },
      { name: '2R', color: '#ff453a', pts: sims.map(s => ({ t: s.date, v: avg(s.items.map(i => i.r2)) })) },
    ], fmtY: v => Math.round(v) + 'm' })}</div>`;
  const rs = src.filter(s => s.rpe), hs = src.filter(s => s.hr);
  h += `<div class="gcard"><div class="gh"><b>きつさ（RPE）・最高心拍</b><small>ラン終了後に入力</small></div>${lineChart({ series: [{ name: 'RPE', color: '#bf5af2', pts: rs.map(s => ({ t: s.date, v: s.rpe })) }], fmtY: v => v.toFixed(1), height: 130 })}${hs.length ? lineChart({ series: [{ name: '最高心拍', color: '#ff453a', pts: hs.map(s => ({ t: s.date, v: s.hr })) }], fmtY: v => Math.round(v), height: 130 }) : ''}</div>`;
  h += '<p class="hint">GPSの誤差があるので、1回ごとの上下より「数週間の流れ」で見るのがおすすめ（目安）。</p>';
  el.innerHTML = h;
}
function setHistMode(m) {
  $$('#histSeg button').forEach(b => b.classList.toggle('on', b.dataset.h === m));
  $('#historyList').classList.toggle('hidden', m !== 'list');
  $('#graphView').classList.toggle('hidden', m !== 'graph');
  if (m === 'graph') renderGraphs(); else renderHistory();
}

function bindExtras() {
  $('#wtSave').addEventListener('click', saveWeight);
  $('#wtInput').addEventListener('keydown', e => { if (e.key === 'Enter') saveWeight(); });
  $('#rpeBtns').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; rpeVal = +b.dataset.v; $$('#rpeBtns button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#rpeSave').addEventListener('click', saveRpe);
  $('#rpeSkip').addEventListener('click', closeRpe);
  $('#histSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setHistMode(b.dataset.h); });
  $('#detailBody').addEventListener('click', e => { const b = e.target.closest('[data-rpe]'); if (b) { e.stopPropagation(); openRpe(b.dataset.rpe); } });
  bindTimer();
}

// タブにない画面は、親のタブを光らせる（コース→ラン、設定→ホーム）
const PARENT_TAB = { course: 'run', settings: 'home' };
function showView(v) {
  const wasActive = $('#view-' + v).classList.contains('active');
  $$('.view').forEach(el => el.classList.toggle('active', el.id === 'view-' + v));
  $$('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.view === (PARENT_TAB[v] || v)));
  if (v === 'strength') {
    // 初回に読み込む。表示中にもう一度タブを押したら「今日の筋トレ」へ戻す
    const f = $('#stFrame');
    if (!f.getAttribute('src') || wasActive) f.setAttribute('src', 'exercise.html?today=1&v=0.8.1');
  }
  if (v === 'home') renderHome();
  if (v === 'run') setTimeout(() => runMap.invalidateSize(), 50);
  if (v === 'history') setHistMode($('#histSeg button.on').dataset.h);
  if (v === 'timer') { tm.render(); renderGymChk(); }
  if (v === 'course') setTimeout(initCourseView, 50);
}

function bind() {
  $$('.tabbar button').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
  $('#btnSettings').addEventListener('click', () => showView('settings'));
  $('#settingsBack').addEventListener('click', () => showView('home'));
  $('#btnCourse').addEventListener('click', () => showView('course'));
  $('#courseBack').addEventListener('click', () => showView('run'));
  $('#tmGymChk').addEventListener('click', () => { toggleCheck('gym'); renderGymChk(); toast(((store.data.checks || {})[dayKey(new Date())] || []).includes('gym') ? '今日のジムを記録しました' : '取り消しました'); });
  $$('#modeSeg button').forEach(b => b.addEventListener('click', () => R.setMode(b.dataset.mode)));
  $('#btnMain').addEventListener('click', () => R.mainButton());
  $('#btnEnd').addEventListener('click', () => R.endSession());
  $('#btnFollow').addEventListener('click', () => { follow = true; if (gps.last) runMap.setView([gps.last.lat, gps.last.lng], Math.max(runMap.getZoom(), 17)); });
  $('#btnLock').addEventListener('click', showLock);

  const ub = $('#btnUnlock');
  let holdT = null;
  ub.addEventListener('pointerdown', e => { e.preventDefault(); ub.classList.add('holding'); holdT = setTimeout(() => { ub.classList.remove('holding'); hideLock(); }, 1200); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => ub.addEventListener(ev, () => { clearTimeout(holdT); ub.classList.remove('holding'); }));
  ub.addEventListener('contextmenu', e => e.preventDefault());

  $('#historyList').addEventListener('click', e => { const c = e.target.closest('.card'); if (c && c.dataset.id) openDetail(c.dataset.id); });
  $('#detailBack').addEventListener('click', () => { $('#detail').classList.add('hidden'); detailId = null; });
  $('#detailDel').addEventListener('click', () => {
    if (!detailId) return;
    if (R.session && R.session.id === detailId) { toast('計測中の記録は削除できません'); return; }
    if (!confirm('この記録を削除しますか？（元に戻せません）')) return;
    store.data.sessions = store.data.sessions.filter(s => s.id !== detailId);
    store.save();
    $('#detail').classList.add('hidden'); detailId = null;
    renderHistory(); renderRepList();
  });

  $$('.cp-row').forEach(row => {
    const k = row.dataset.cp;
    row.querySelector('[data-act="tap"]').addEventListener('click', () => { pickMode = pickMode === k ? null : k; renderCourse(); });
    row.querySelector('[data-act="here"]').addEventListener('click', () => {
      if (demo.active) { toast('デモ再生中は現在地で登録できません'); return; }
      if (!gps.last || Date.now() - gps.lastReal > 6000) { toast('GPSを取得中です。少し待ってからもう一度押してください'); return; }
      if (gps.last.acc > 20) { toast(`GPSの誤差が大きいです（±${Math.round(gps.last.acc)}m）。少し待ってからもう一度押してください`); return; }
      setCheckpoint(k, gps.last);
    });
  });
  $('#radiusSel').addEventListener('change', e => { store.data.course.radius = +e.target.value; store.save(); renderCourse(); });
  $('#voiceChk').checked = store.data.settings.voice;
  $('#voiceChk').addEventListener('change', e => { store.data.settings.voice = e.target.checked; store.save(); });
  $('#btnClearCourse').addEventListener('click', () => {
    if (R.session) { toast('計測中はコースを変更できません'); return; }
    if (!confirm('登録したスタート・上り終わり・ゴールを消しますか？')) return;
    Object.assign(store.data.course, { start: null, climb: null, goal: null });
    store.save(); renderCourse(); render();
  });

  $('#btnDemo').addEventListener('click', () => {
    if (R.session) { toast('計測中は切り替えられません'); return; }
    if (demo.active) demo.stop(); else demo.start();
    $('#btnDemo').textContent = demo.active ? 'デモ再生を終了する' : 'デモ再生を開始（5倍速）';
    $('#btnDemo').classList.toggle('on', demo.active);
    firstFix = true; follow = true;
    drawCourse(runCourseLayer, activeCourse());
    if (demo.active) { toast('デモ再生を開始しました。「ラン」でスタートを押してください'); showView('run'); }
    renderRepList(); render();
  });

  $('#btnExport').addEventListener('click', exportData);
  $('#importFile').addEventListener('change', e => { const f = e.target.files[0]; if (f) importData(f); e.target.value = ''; });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (R.isActive()) R.hiddenAt = Date.now();
    } else {
      if (R.session) wake.request();
      if (R.hiddenAt) {
        const sec = Math.round((Date.now() - R.hiddenAt) / 1000);
        R.hiddenAt = null;
        if (sec >= 3) toast(`画面が消えていた約${sec}秒間は、GPSが記録されていない可能性があります`, 4500);
      }
    }
  });
}

/* ---------- 起動 ---------- */
function boot() {
  store.load();
  $('#verLabel').textContent = APP_VERSION;
  initMaps();
  bind(); bindHome(); bindExtras();
  renderModeSeg(); renderRepList(); render(); renderHome();
  gps.ensure();
  setInterval(() => { R.tick(); render(); }, 100);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
document.addEventListener('DOMContentLoaded', boot);
