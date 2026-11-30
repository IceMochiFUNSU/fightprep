// 種目データ ＋ 動き（ポーズ関数）
// pose(rig, p, t, ph): p = 可動域 0(ボトム)〜1(トップ)、t = 経過秒、ph = 局面 {key, u}
// 回転は「休止姿勢(Tポーズ)の世界座標」。rig.legIK / armIK で手足の先を目標位置へ合わせる。
// 呼ぶ順番：ルート位置 → 体幹 → 脚 → 腕（IK は親の姿勢を前提に計算するため）
import { AX, DEG, Q, V } from './viewer3d.js';

const lerp = (a, b, t) => a + (b - a) * t;
const sm = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const SIDES = [['l', 1], ['r', -1]];
const FOOT_REST = V(0, -0.445, 0.896);           // 足の骨の向き（かかと→つま先）
const ANKLE_Y = 0.086;                           // 足裏が床にあるときの足首の高さ

const footFlat = (yaw = 0) => FOOT_REST.clone().applyAxisAngle(AX.Y, yaw * DEG);
const footPointed = (yaw = 0, k = 1) => FOOT_REST.clone().lerp(V(0, -0.92, 0.4), k).normalize().applyAxisAngle(AX.Y, yaw * DEG);

// 足を床に置く。x,z = 足首の位置、yaw = つま先の開き（外向き +）
function plant(rig, s, x, z, o = {}) {
  const k = s === 'l' ? 1 : -1;
  const yaw = k * (o.yaw || 0);
  rig.legIK(s, V(x, o.y != null ? o.y : ANKLE_Y, z), o.pole || V(0.25 * k, 0, 1).applyAxisAngle(AX.Y, yaw * DEG), o.dir || footFlat(yaw));
}
// 体幹の傾き：pitch 前傾(+)、yaw 左回旋(+)。骨盤と背骨に配分
function trunk(rig, pitch = 0, yaw = 0, share = { pelvis: [0.6, 0.4], s1: [0.18, 0.2], s2: [0.12, 0.2], s3: [0.1, 0.2] }) {
  const put = (b, [ps, ys]) => rig.rotWQ(b, Q(AX.Y, yaw * ys * DEG).multiply(Q(AX.X, pitch * ps * DEG)));
  put('pelvis', share.pelvis); put('spine_01', share.s1); put('spine_02', share.s2); put('spine_03', share.s3);
}
// 腕をまっすぐ垂らす（重りを持って下げた状態）
function hang(rig, s, k, o = {}) {
  const sh = rig.wpos('upperarm_' + s);
  const w = sh.add(V(k * (o.dx || 0.02), -(o.drop || 0.455), o.dz || 0));
  rig.armIK(s, w, o.pole || V(k * 0.3, 0, -1), o.palm || V(-k, 0, 0));
}
// 手を握る（amt: 1 = ダンベルを握り込む / 0.35 = ボールを抱える）
export function grip(rig, side, k, amt = 1) {
  const curl = [55, 78, 52];
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const extra = f === 'pinky' ? 6 : f === 'ring' ? 3 : 0;
    for (let j = 3; j >= 1; j--) rig.rotW(`${f}_0${j}_${side}`, AX.Z, -k * (curl[j - 1] + extra) * amt * DEG);
  }
  rig.rotW(`thumb_03_${side}`, AX.Z, -k * 25 * amt * DEG);
  rig.rotW(`thumb_02_${side}`, AX.Z, -k * 15 * amt * DEG);
  rig.rotW(`thumb_01_${side}`, AX.Y, -k * 12 * amt * DEG);
}
function standSoft(rig, knee = 7) {
  for (const [s] of SIDES) {
    rig.rotW('foot_' + s, AX.X, -knee * DEG);
    rig.rotW('calf_' + s, AX.X, 2 * knee * DEG);
    rig.rotW('thigh_' + s, AX.X, -knee * DEG);
  }
}
function breathe(rig, t, amt = 1.2) { rig.rotW('spine_03', AX.X, Math.sin(t * 2.1) * amt * DEG); }
// 両手でボールを持つ：中心 B、体の左向き left、前向き f
function holdBall(rig, B, left, f, reach = 0.4) {
  // 腕が届く範囲にボールを収める（肩の中点から reach 以内）
  const S = rig.wpos('upperarm_l').add(rig.wpos('upperarm_r')).multiplyScalar(0.5);
  const d = B.clone().sub(S); if (d.length() > reach) B = S.add(d.setLength(reach));
  rig.ballPos = B.clone();
  for (const [s, k] of SIDES) {
    const w = B.clone().add(left.clone().multiplyScalar(k * 0.155)).sub(f.clone().multiplyScalar(0.085));
    rig.armIK(s, w, V(0, -1, 0).add(left.clone().multiplyScalar(k * 0.7)), left.clone().multiplyScalar(-k));
    grip(rig, s, k, 0.35);
  }
}

export const EXERCISES = {
  // ───────────────────────── 脚・体幹（試合直結）─────────────────────────
  rdl: {
    id: 'rdl', name: 'ルーマニアンデッドリフト', en: 'Romanian Deadlift (RDL)', equip: 'バーベル', category: '脚・お尻', priority: '試合直結（蹴りの土台）',
    primary: ['ham', 'glute'], secondary: ['erector', 'forearm'],
    props: [{ type: 'barbell' }],
    tempo: { up: 1.2, top: 0.4, down: 2.4, bottom: 0.35 },
    effort: { up: 1, top: 0.45, down: 0.85, bottom: 0.9 },
    phases: { up: 'お尻を前へ押して立つ', top: '直立・お尻を締める', down: 'お尻を後ろへ引く', bottom: 'ハムが張ったら切り返す' },
    tempoText: '下ろし 2〜3秒 → 張ったら切り返し → 立つ 1秒',
    last: { text: '目安：40kg × 8回 × 3セット', kg: 40, reps: 8, sets: 3 },
    target: '太ももの裏（ハムストリング）とお尻。蹴りで股関節を伸ばす力と、ハムの肉離れ予防',
    steps: [
      '足は腰幅。バーは太ももの前、手は肩幅で順手',
      '膝は軽く緩めて、その角度のまま固定',
      'お尻を真後ろへ引き、バーを太もも〜すねに沿わせて下ろす',
      '背中は真っ直ぐのまま。ハムが張ったところ（すね中ほどが目安）で止める',
      'お尻を前へ押し出すように立ち上がり、トップでお尻を締める',
    ],
    mistakes: [
      { bad: '背中が丸まる', fix: '胸を軽く張って、下ろす深さを浅くする' },
      { bad: 'スクワットのように膝が前に出る', fix: '動くのは股関節だけ。膝の角度は最初で固定' },
      { bad: 'バーが体から離れる', fix: '脚をなでるように、バーを体に沿わせる' },
      { bad: 'トップで腰を反らす', fix: '立ち切ったらお尻を締めて止める。反らさない' },
    ],
    cam: { ty: 0.85, dist: 1.0, view: 'side' },
    pose(rig, p) {
      const h = lerp(80, 2, p);
      rig.setRoot(V(0, lerp(0.915, 0.942, p), lerp(-0.25, -0.05, p)));
      trunk(rig, h, 0, { pelvis: [0.62, 0], s1: [0.16, 0], s2: [0.12, 0], s3: [0.1, 0] });
      rig.rotW('neck_01', AX.X, -h * 0.28 * DEG);
      for (const [s, k] of SIDES) plant(rig, s, k * 0.13, -0.07, { yaw: 5, pole: V(0.05 * k, 0, 1) });
      for (const [s, k] of SIDES) { hang(rig, s, k, { dx: 0.02, drop: 0.455, dz: 0.01, palm: V(0, 0, -1), pole: V(k * 0.4, 0, -1) }); grip(rig, s, k); }
    },
  },

  bulgarian: {
    id: 'bulgarian', name: 'ブルガリアンスクワット', en: 'Bulgarian Split Squat', equip: 'ダンベル ＋ ベンチ', category: '脚・お尻', priority: '試合直結（片脚の安定）',
    primary: ['quad@l', 'glute@l'], secondary: ['ham@l', 'adductor@l'],
    sideNote: '（前脚）',
    props: [{ type: 'dumbbells' }, { type: 'bench', x: 0, z: -0.78, w: 0.34, l: 1.0, h: 0.46, rot: 90 }],
    tempo: { up: 1.0, top: 0.35, down: 2.0, bottom: 0.4 },
    phases: { up: '前足のかかとで押して立つ', top: 'トップ（膝は伸ばしきらない）', down: '真下へ沈む', bottom: '後ろ膝が床の手前' },
    tempoText: '下ろし 2秒 → 立つ 1秒（左右それぞれ）',
    last: { text: '目安：8kg × 8回 × 左右3セット', kg: 8, reps: 8, sets: 3 },
    target: '前脚の太もも前とお尻。片脚で踏ん張る力＝蹴り・ステップの安定',
    steps: [
      'ベンチに背を向け、後ろ足の甲をベンチに乗せる',
      '前足はベンチから大股1歩ぶん前。つま先は正面',
      '上体を少しだけ前傾。ダンベルは体の横に垂らす',
      '後ろ膝を床へ向けて真下に沈む。前膝はつま先の方向へ',
      '前足のかかと〜足裏全体で床を押して立つ。左右同じ回数',
    ],
    mistakes: [
      { bad: '前膝が内側に入る', fix: '膝は人差し指〜中指の方向へ向けたまま' },
      { bad: '後ろ足で押してしまう', fix: '後ろ足は添えるだけ。体重の8割は前足' },
      { bad: '足の幅が狭くグラつく', fix: '左右の足を線路のように少し横にずらす' },
      { bad: '前のかかとが浮く', fix: '前足をもう少し前に置き直す' },
    ],
    cam: { ty: 0.72, dist: 1.0, view: 'diag' },
    pose(rig, p) {
      rig.setRoot(V(0, lerp(0.56, 0.80, p), lerp(-0.09, -0.12, p)));
      trunk(rig, lerp(16, 8, p), 0, { pelvis: [0.6, 0], s1: [0.25, 0], s2: [0.15, 0], s3: [0, 0] });
      plant(rig, 'l', 0.14, 0.30, { yaw: 4, pole: V(0.1, 0, 1) });
      rig.legIK('r', V(-0.14, 0.53, -0.66), V(0, -1, 0.25), V(0, -0.35, -1));
      for (const [s, k] of SIDES) { hang(rig, s, k, { dx: 0.05, drop: 0.46, dz: 0.03 }); grip(rig, s, k); }
    },
  },

  jump_squat: {
    id: 'jump_squat', name: 'ジャンプスクワット', en: 'Jump Squat', equip: '自重', category: '脚・瞬発力', priority: '試合直結（爆発力）',
    primary: ['quad', 'glute', 'calf'], secondary: ['ham'],
    props: [],
    tempo: { up: 0.42, top: 0.48, down: 0.6, bottom: 0.55 },
    effort: { up: 1, top: 0.55, down: 0.85, bottom: 0.5 },
    phases: { up: '腕を振って一気に跳ぶ', top: '空中：体は一直線', down: 'つま先から静かに着地', bottom: 'しゃがんで溜める' },
    tempoText: '溜め → 全力で跳ぶ → 静かに着地（1回ずつリセット）',
    last: { text: '目安：6回 × 4セット（毎回全力）', kg: 0, reps: 6, sets: 4 },
    target: '太もも前・お尻・ふくらはぎ。床を一気に押す力＝踏み込みと蹴りのスピード',
    steps: [
      '足は肩幅、つま先は少し外向き',
      '腕を後ろに引きながら、太ももが床と平行の少し上までしゃがむ',
      '腕を前上へ振り上げ、床を一気に押して真上に跳ぶ',
      '空中では体を一直線に。つま先まで伸ばす',
      'つま先 → かかとの順で静かに着地し、そのまま沈んで衝撃を吸収',
    ],
    mistakes: [
      { bad: '着地で膝が内側に入る', fix: '膝はつま先の方向。着地の音を小さくする意識' },
      { bad: '回数をこなすために低く跳ぶ', fix: '毎回全力で跳べる回数で止める（6回前後）' },
      { bad: '着地で膝が伸びたまま', fix: '着地と同時に膝と股関節を曲げて吸収' },
      { bad: '前のめりに跳ぶ', fix: '真上に跳んで、同じ場所に着地' },
    ],
    cam: { ty: 0.95, dist: 1.1, view: 'diag' },
    pose(rig, p, t, ph) {
      const u = ph.u;
      const heel = ph.key === 'up' ? sm(0.55, 1, u) : ph.key === 'top' ? 1 : ph.key === 'down' ? 1 - sm(0, 0.3, u) : 0;
      if (ph.key === 'top') rig.lift = 0.26 * Math.sin(Math.PI * u);
      const h = lerp(40, 3, p);
      rig.setRoot(V(0, lerp(0.60, 0.935, p) + heel * 0.065, lerp(-0.17, -0.05, p)));
      trunk(rig, h, 0, { pelvis: [0.55, 0], s1: [0.25, 0], s2: [0.15, 0], s3: [0.05, 0] });
      rig.rotW('neck_01', AX.X, -h * 0.4 * DEG);
      for (const [s, k] of SIDES) {
        plant(rig, s, k * 0.17, -0.07, { yaw: 10, y: ANKLE_Y + heel * 0.075, dir: footPointed(k * 10, heel), pole: V(0.35 * k, 0, 1) });
      }
      // 腕振り：体の横に下ろした状態から、後ろ(-)〜前上(+)へ振る
      const th = lerp(-50, 150, p) * DEG;
      for (const [s, k] of SIDES) {
        grip(rig, s, k, 0.5);
        rig.rotW('lowerarm_' + s, AX.Y, -k * 18 * DEG);
        rig.rotWQ('upperarm_' + s, Q(AX.X, -th).multiply(Q(AX.Z, -k * 78 * DEG)));
      }
    },
  },

  box_jump: {
    id: 'box_jump', name: 'ボックスジャンプ', en: 'Box Jump (Step Down)', equip: '公園のベンチ・台（膝の高さ以下）', category: '脚・瞬発力', priority: '試合直結（爆発力）',
    primary: ['quad', 'glute', 'calf'], secondary: ['ham'],
    props: [{ type: 'bench', x: 0, z: 0.64, w: 0.45, l: 1.3, h: 0.45, rot: 90 }],
    tempo: { bottom: 0.6, up: 0.55, top: 1.0, down: 1.6 },
    effort: { bottom: 0.65, up: 1, top: 0.6, down: 0.35 },
    phases: { bottom: '腕を引いて溜める', up: '一気に跳び乗る', top: '台の上で静かに立つ', down: '片足ずつ歩いて降りる' },
    tempoText: '溜め → 全力で跳び乗る → 立つ → 歩いて降りる（1回ずつリセット）',
    last: { text: '目安：5回 × 3〜4セット（毎回全力・休憩は長め）', kg: 0, reps: 5, sets: 4 },
    target: '太もも前・お尻・ふくらはぎ。床を一気に押す力と、着地でピタッと止まる力＝踏み込み・前蹴り・膝蹴りの瞬発力',
    steps: [
      '台はぐらつかず、濡れていないものを選ぶ。高さは膝くらいまで',
      '台の手前（足1つ分くらい）に立ち、足は腰幅',
      '腕を後ろに引きながら軽くしゃがみ、腕を振り上げて台へ跳ぶ',
      '台の中央に両足で、膝を軽く曲げて静かに着地。立ち上がる',
      '跳び降りずに、片足ずつ歩いて降りる。1回ごとに構え直す',
    ],
    mistakes: [
      { bad: '台から跳び降りる', fix: '片足ずつ歩いて降りる（アキレス腱と膝への負担を減らす）' },
      { bad: '着地がドスンと大きい', fix: '台が高すぎるサイン。低い台に変える' },
      { bad: '着地で膝が内側に入る', fix: '膝はつま先の方向。足は腰幅のまま着地' },
      { bad: '疲れても回数を続ける', fix: '毎回全力で跳べる回数で止める。つまずきやすくなる' },
    ],
    cam: { ty: 1.02, tz: 0.3, dist: 1.25, view: 'side' },
    pose(rig, p, t, ph) {
      const u = ph.u, E = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
      const BOX = 0.45, ZB = 0.62;                 // 台の上での足首の z
      const lv = (a, b, k) => a.clone().lerp(b, k);
      const SQ_F = V(0, 0.66, -0.11), SQ_B = V(0, BOX + 0.68, ZB - 0.11), ST_B = V(0, BOX + 0.935, ZB - 0.05), ST_F = V(0, 0.935, -0.05);
      let pel, aL = V(0.13, ANKLE_Y, 0), aR = V(-0.13, ANKLE_Y, 0), pitch, arm, tipL = 0, tipR = 0;
      const top = (s) => V(s * 0.13, BOX + ANKLE_Y, ZB);
      if (ph.key === 'bottom') {                   // 立ち → しゃがんで溜める
        const k = E(u / 0.8);
        pel = lv(ST_F, SQ_F, k); pitch = lerp(3, 34, k); arm = lerp(0, -50, k);
      } else if (ph.key === 'up') {                // 跳び乗り（放物線）
        const k = E(u);
        pel = lv(SQ_F, SQ_B, k).add(V(0, 0.2 * Math.sin(Math.PI * u), 0));
        const hop = V(0, 0.2 * Math.sin(Math.PI * u), 0);
        aL = lv(aL, top(1), k).add(hop); aR = lv(aR, top(-1), k).add(hop);
        tipL = tipR = 0.6 * Math.sin(Math.PI * Math.min(1, u * 1.6));
        pitch = lerp(34, 30, k); arm = lerp(-50, 70, E(u * 1.4));
      } else if (ph.key === 'top') {               // 台の上で立ち上がる
        const k = E((u - 0.15) / 0.6);
        pel = lv(SQ_B, ST_B, k); aL = top(1); aR = top(-1); pitch = lerp(30, 3, k); arm = lerp(70, 0, k);
      } else {                                     // 右足 → 左足の順に歩いて降りる
        const k1 = E(u / 0.5), k2 = E((u - 0.5) / 0.5);
        const mid = V(0, 0.90, 0.24);
        pel = u < 0.5 ? lv(ST_B, mid, k1) : lv(mid, ST_F, k2);
        const fr = V(-0.13, ANKLE_Y, 0.02), fl = V(0.13, ANKLE_Y, 0);
        aR = lv(top(-1), fr, k1).add(V(0, 0.07 * Math.sin(Math.PI * k1), 0)); tipR = 0.5 * Math.sin(Math.PI * k1);
        aL = u < 0.5 ? top(1) : lv(top(1), fl, k2).add(V(0, 0.07 * Math.sin(Math.PI * k2), 0)); tipL = u < 0.5 ? 0 : 0.5 * Math.sin(Math.PI * k2);
        pitch = u < 0.5 ? lerp(3, 18, k1) : lerp(18, 3, k2); arm = 6;
      }
      rig.setRoot(pel);
      trunk(rig, pitch, 0, { pelvis: [0.55, 0], s1: [0.25, 0], s2: [0.15, 0], s3: [0.05, 0] });
      rig.rotW('neck_01', AX.X, -pitch * 0.35 * DEG);
      rig.legIK('l', aL, V(0.25, 0, 1), footPointed(4, tipL));
      rig.legIK('r', aR, V(-0.25, 0, 1), footPointed(-4, tipR));
      const th = arm * DEG;
      for (const [s, k] of SIDES) {
        grip(rig, s, k, 0.5);
        rig.rotW('lowerarm_' + s, AX.Y, -k * 18 * DEG);
        rig.rotWQ('upperarm_' + s, Q(AX.X, -th).multiply(Q(AX.Z, -k * 78 * DEG)));
      }
    },
  },

  mb_throw: {
    id: 'mb_throw', name: 'メディシンボール回旋投げ', en: 'Medicine Ball Rotational Throw', equip: 'メディシンボール ＋ 壁', category: '体幹・回旋', priority: '試合直結（パンチ・蹴りの回旋）',
    primary: ['oblique'], secondary: ['abs', 'glute', 'delt_front'],
    props: [{ type: 'mball', fly: V(0.92, 0, 0.38) }],
    tempo: { up: 0.35, top: 1.1, down: 0.8, bottom: 0.7 },
    effort: { up: 1, top: 0.5, down: 0.35, bottom: 0.65 },
    phases: { up: '腰 → 胸 → 腕の順で回して投げる', top: 'フォロースルー（壁から返る）', down: 'キャッチして戻す', bottom: '後ろ腰に溜める' },
    tempoText: '溜め → 全力で投げる → キャッチして戻す（左右それぞれ）',
    last: { text: '目安：3kgボール × 6回 × 左右3セット', kg: 3, reps: 6, sets: 3 },
    target: 'わき腹（腹斜筋）。下半身の回転を上半身に伝える＝パンチと蹴りの威力',
    steps: [
      '壁に対して横向きに立つ。足は肩幅より広め、膝を軽く曲げる',
      'ボールを胸の前で持ち、壁と反対側の腰の横まで回して溜める',
      '後ろ足で床を押して腰を先に回し、胸・腕の順でついてくる',
      '腕は伸ばしたまま、壁に向かって全力で投げる',
      '跳ね返りをキャッチして、また溜める。左右とも行う',
    ],
    mistakes: [
      { bad: '腕だけで投げる', fix: '腰から先に回す。腕は最後に振られるだけ' },
      { bad: '後ろ足のかかとが床に張り付いたまま', fix: '投げる瞬間、後ろ足のかかとを返して腰を回しきる' },
      { bad: '背中が丸まる', fix: '胸を張ったまま回る' },
      { bad: '疲れても回数を続ける', fix: '毎回全力で投げられる回数で止める' },
    ],
    cam: { ty: 1.0, dist: 1.12, view: 'front' },
    pose(rig, p, t, ph) {
      const Y = lerp(-58, 66, p);
      const Yr = Y * DEG;
      rig.setRoot(V(lerp(-0.05, 0.06, p), 0.865, -0.03));
      trunk(rig, 8, Y, { pelvis: [0.6, 0.42], s1: [0.2, 0.2], s2: [0.2, 0.2], s3: [0, 0.18] });
      rig.rotW('neck_01', AX.Y, -Y * 0.25 * DEG);
      const pivot = sm(0.55, 1, p);
      const kneePole = (k) => V(0.3 * k, 0, 1).applyAxisAngle(AX.Y, Yr * 0.45);
      plant(rig, 'l', 0.31, -0.03, { yaw: 15, pole: kneePole(1) });
      plant(rig, 'r', -0.31, -0.03 - pivot * 0.03, { yaw: lerp(12, 55, pivot), y: ANKLE_Y + pivot * 0.06, dir: footPointed(-lerp(12, 55, pivot), pivot * 0.7), pole: kneePole(-1) });
      if (ph.key === 'top') rig.ballAway = Math.sin(Math.PI * ph.u);
      const f = V(Math.sin(Yr), 0, Math.cos(Yr)), left = V(Math.cos(Yr), 0, -Math.sin(Yr));
      const B = V(lerp(-0.05, 0.06, p), lerp(1.0, 1.25, p), -0.03).add(f.clone().multiplyScalar(lerp(0.3, 0.6, p)));
      holdBall(rig, B, left, f, lerp(0.42, 0.5, p));
    },
  },

  russian_twist: {
    id: 'russian_twist', name: 'ロシアンツイスト', en: 'Russian Twist (Medicine Ball)', equip: 'メディシンボール', category: '体幹・回旋', priority: '試合直結（回旋の持久力）',
    primary: ['oblique', 'abs'], secondary: ['delt_front'],
    props: [{ type: 'mball' }],
    tempo: { up: 0.85, top: 0.25, down: 0.85, bottom: 0.25 },
    effort: { up: 1, top: 0.9, down: 1, bottom: 0.9 },
    phases: { up: '左へひねる', top: 'ボールを床の近くへ', down: '右へひねる', bottom: '反対側も同じ深さで' },
    tempoText: '片側 1秒ずつ、反動を使わず往復',
    last: { text: '目安：3kgボール × 左右20回 × 3セット', kg: 3, reps: 20, sets: 3 },
    target: '腹斜筋と腹直筋。ひねりの力をラウンド終盤まで保つ持久力',
    steps: [
      '床に座り、膝を曲げてかかとを床につける',
      '背中を真っ直ぐ保ったまま、上体を後ろへ約45°倒す',
      'ボールを胸の前で持つ',
      'おへそごと左右にひねり、ボールを体の横の床近くまで運ぶ',
      '慣れたら、かかとを浮かせて行う',
    ],
    mistakes: [
      { bad: '腕だけ左右に振る', fix: '胸とおへそごと向きを変える' },
      { bad: '背中が丸まる', fix: '倒す角度を浅くして、胸を張る' },
      { bad: '勢いで速く振る', fix: '片側1秒。切り返しで一瞬止める' },
      { bad: '息を止める', fix: 'ひねるたびに短く吐く' },
    ],
    cam: { ty: 0.5, dist: 0.9, view: 'diag', off: V(1.2, 1.9, 3.2) },
    pose(rig, p) {
      const a = lerp(-42, 42, p);
      rig.setRoot(V(0, 0.19, -0.06));
      rig.rotWQ('pelvis', Q(AX.Y, a * 0.12 * DEG).multiply(Q(AX.X, -30 * DEG)));
      for (const b of ['spine_01', 'spine_02', 'spine_03']) rig.rotWQ(b, Q(AX.X, (b === 'spine_01' ? -6 : 0) * DEG).multiply(Q(AX.Y, a * 0.29 * DEG)));
      rig.rotWQ('neck_01', Q(AX.X, 20 * DEG).multiply(Q(AX.Y, -a * 0.15 * DEG)));
      for (const [s, k] of SIDES) rig.legIK(s, V(k * 0.14, 0.10, 0.46), V(0.25 * k, 1, 0.2), V(0, 0.15, 1));
      const cq = rig.cum('spine_03');
      const f = V(0, 0, 1).applyQuaternion(cq), left = V(1, 0, 0).applyQuaternion(cq);
      const s = Math.abs(a) / 42;
      const B = rig.wpos('spine_03').add(f.clone().multiplyScalar(0.36)).add(V(0, -0.13 - 0.12 * s * s, 0));
      holdBall(rig, B, left, f);
    },
  },

  // ───────────────────────── 上半身（見た目枠）─────────────────────────
  side_raise: {
    id: 'side_raise', name: 'サイドレイズ', en: 'Dumbbell Lateral Raise', equip: 'ダンベル', category: '肩', priority: '見た目枠（肩幅）',
    primary: ['delt_mid'], secondary: ['delt_front', 'delt_rear', 'trap_upper'],
    props: [{ type: 'dumbbells' }],
    anchorBone: 'upperarm_l',
    tempo: { up: 1.0, top: 0.35, down: 1.8, bottom: 0.45 },
    tempoText: '上げ 1秒 → 止め → 下ろし 2秒',
    last: { text: '8kg × 10回 × 3セット', kg: 8, reps: 10, sets: 3 },
    target: '肩の横（三角筋 中部）。肩幅のシルエットを作る筋肉',
    steps: [
      '足は腰幅。膝を軽く緩め、上体をわずかに前傾',
      'ダンベルは体の横〜少し前。肘は軽く曲げて固定',
      '肘から先に上げるイメージで、肩の高さまで横に上げる',
      'トップで一瞬止める。小指側がわずかに上でもOK',
      '2秒かけて下ろし、下で完全に脱力しきらずに次へ',
    ],
    mistakes: [
      { bad: '反動で振り上げる', fix: '重量を落として、上げ1秒・下ろし2秒を守る' },
      { bad: '肩がすくむ（首が短くなる）', fix: '肩を下げたまま、腕だけを横に遠くへ伸ばす' },
      { bad: '肩より高く上げる', fix: '肩の高さで止める。上げすぎると僧帽筋に逃げる' },
      { bad: '肘が伸びきる／曲がりすぎる', fix: '肘の角度は最初から最後まで固定' },
    ],
    pose(rig, p, t) {
      const down = lerp(80, 1, p) * DEG;
      const fwd = lerp(14, 22, p) * DEG;
      const elbow = lerp(12, 16, p) * DEG;
      for (const [s, k] of SIDES) {
        grip(rig, s, k);
        rig.rotW('hand_' + s, AX.Z, k * lerp(4, -6, p) * DEG);
        rig.rotW('lowerarm_' + s, AX.Y, -k * elbow);
        rig.rotWQ('upperarm_' + s, Q(AX.Y, -k * fwd).multiply(Q(AX.Z, -k * down)));
      }
      rig.rotW('neck_01', AX.X, -3 * DEG);
      breathe(rig, t);
      rig.rotW('spine_01', AX.X, 7 * DEG);
      standSoft(rig, 7);
    },
  },
};

// 図鑑の並び順と、まだ3D化していない種目
export const ORDER = ['rdl', 'bulgarian', 'jump_squat', 'box_jump', 'mb_throw', 'russian_twist', 'side_raise'];
export const COMING = [
  { name: 'アームカール', category: '腕' }, { name: 'ショルダープレス', category: '肩' }, { name: 'スクワット', category: '脚' },
  { name: '腹筋（クランチ）', category: '体幹' }, { name: 'フロントランジ', category: '脚' }, { name: 'ベンチプレス', category: '胸' },
  { name: 'ベンチディップス', category: '腕' }, { name: 'フロントレイズ', category: '肩' }, { name: 'ワンハンドロウ', category: '背中' },
];
