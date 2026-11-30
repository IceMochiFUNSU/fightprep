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
  // ───────────────────────── 脚・体幹─────────────────────────
  rdl: {
    id: 'rdl', name: 'ルーマニアンデッドリフト', en: 'Dumbbell Romanian Deadlift', equip: 'ダンベル', category: '脚・お尻', priority: '蹴りの土台',
    primary: ['ham', 'glute'], secondary: ['erector', 'forearm'],
    props: [{ type: 'dumbbells' }],
    tempo: { up: 1.2, top: 0.4, down: 2.4, bottom: 0.35 },
    effort: { up: 1, top: 0.45, down: 0.85, bottom: 0.9 },
    phases: { up: 'お尻を前へ押して立つ', top: '直立・お尻を締める', down: 'お尻を後ろへ引く', bottom: 'ハムが張ったら切り返す' },
    tempoText: '下ろし 2〜3秒 → 張ったら切り返し → 立つ 1秒',
    last: { text: '目安：片手14kg × 8回 × 3セット', kg: 14, reps: 8, sets: 3 },
    target: '太ももの裏（ハムストリング）とお尻。蹴りで股関節を伸ばす力と、ハムの肉離れ予防',
    steps: [
      '足は腰幅。ダンベルを両手に持ち、太ももの前に下げる（手のひらは体側）',
      '膝は軽く緩めて、その角度のまま固定',
      'お尻を真後ろへ引き、ダンベルを太もも〜すねに沿わせて下ろす',
      '背中は真っ直ぐのまま。ハムが張ったところ（すね中ほどが目安）で止める',
      'お尻を前へ押し出すように立ち上がり、トップでお尻を締める',
    ],
    mistakes: [
      { bad: '背中が丸まる', fix: '胸を軽く張って、下ろす深さを浅くする' },
      { bad: 'スクワットのように膝が前に出る', fix: '動くのは股関節だけ。膝の角度は最初で固定' },
      { bad: 'ダンベルが体から離れる', fix: '脚をなでるように、ダンベルを体の近くに保つ' },
      { bad: 'トップで腰を反らす', fix: '立ち切ったらお尻を締めて止める。反らさない' },
    ],
    cam: { ty: 0.85, dist: 1.0, view: 'side' },
    pose(rig, p) {
      const h = lerp(80, 2, p);
      rig.setRoot(V(0, lerp(0.915, 0.942, p), lerp(-0.25, -0.05, p)));
      trunk(rig, h, 0, { pelvis: [0.62, 0], s1: [0.16, 0], s2: [0.12, 0], s3: [0.1, 0] });
      rig.rotW('neck_01', AX.X, -h * 0.28 * DEG);
      for (const [s, k] of SIDES) plant(rig, s, k * 0.13, -0.07, { yaw: 5, pole: V(0.05 * k, 0, 1) });
      for (const [s, k] of SIDES) { hang(rig, s, k, { dx: -0.01, drop: 0.455, dz: lerp(0.02, 0.15, p), palm: V(0, 0, -1), pole: V(k * 0.4, 0, -1) }); grip(rig, s, k); }
    },
  },

  bulgarian: {
    id: 'bulgarian', name: 'ブルガリアンスクワット', en: 'Bulgarian Split Squat', equip: 'ダンベル ＋ ベンチ', category: '脚・お尻', priority: '片脚の安定',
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
      rig.legIK('r', V(-0.14, 0.565, -0.66), V(0, -1, 0.25), V(0, -0.12, -1));
      for (const [s, k] of SIDES) { hang(rig, s, k, { dx: 0.09, drop: 0.46, dz: 0.0 }); grip(rig, s, k); }
    },
  },

  jump_squat: {
    id: 'jump_squat', name: 'ジャンプスクワット', en: 'Jump Squat', equip: '自重', category: '脚・瞬発力', priority: '爆発力',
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
        plant(rig, s, k * 0.17, -0.07, { yaw: 10, y: ANKLE_Y + heel * 0.11, dir: footPointed(k * 10, heel), pole: V(0.35 * k, 0, 1) });
      }
      // 腕振り：体の横に下ろした状態から、後ろ(-)〜前上(+)へ振る
      const th = lerp(-50, 110, p) * DEG; // 真上まで上げると肩のメッシュが潰れるため前上方で止める
      for (const [s, k] of SIDES) {
        grip(rig, s, k, 0.5);
        rig.rotW('lowerarm_' + s, AX.Y, -k * 18 * DEG);
        rig.rotWQ('upperarm_' + s, Q(AX.X, -th).multiply(Q(AX.Z, -k * 78 * DEG)));
      }
    },
  },

  box_jump: {
    id: 'box_jump', name: 'ボックスジャンプ', en: 'Box Jump (Step Down)', equip: '公園のベンチ・台（膝の高さ以下）', category: '脚・瞬発力', priority: '爆発力',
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
        // 台の上で後ろへ引いてから下ろす（台の角を足が突き抜けないように）
        const stepDown = (from, to, k) => V(from.x, lerp(from.y, to.y, sm(0.5, 1, k)) + 0.06 * Math.sin(Math.PI * Math.min(1, k * 1.6)), lerp(from.z, to.z, sm(0, 0.5, k)));
        aR = stepDown(top(-1), fr, k1); tipR = 0.5 * Math.sin(Math.PI * k1);
        aL = u < 0.5 ? top(1) : stepDown(top(1), fl, k2); tipL = u < 0.5 ? 0 : 0.5 * Math.sin(Math.PI * k2);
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
    id: 'mb_throw', name: 'メディシンボール回旋投げ', en: 'Medicine Ball Rotational Throw', equip: 'メディシンボール ＋ 壁', category: '体幹・回旋', priority: 'パンチ・蹴りの回旋',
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
      plant(rig, 'r', -0.31, -0.03 - pivot * 0.03, { yaw: lerp(12, 55, pivot), y: ANKLE_Y + pivot * 0.1, dir: footPointed(-lerp(12, 55, pivot), pivot * 0.7), pole: kneePole(-1) });
      if (ph.key === 'top') rig.ballAway = Math.sin(Math.PI * ph.u);
      const f = V(Math.sin(Yr), 0, Math.cos(Yr)), left = V(Math.cos(Yr), 0, -Math.sin(Yr));
      const B = V(lerp(-0.05, 0.06, p), lerp(1.0, 1.25, p), -0.03).add(f.clone().multiplyScalar(lerp(0.3, 0.6, p)));
      holdBall(rig, B, left, f, lerp(0.42, 0.5, p));
    },
  },

  russian_twist: {
    id: 'russian_twist', name: 'ロシアンツイスト', en: 'Russian Twist (Medicine Ball)', equip: 'メディシンボール', category: '体幹・回旋', priority: '回旋の持久力',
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
      rig.setRoot(V(0, 0.19, -0.09));
      rig.rotWQ('pelvis', Q(AX.Y, a * 0.12 * DEG).multiply(Q(AX.X, -30 * DEG)));
      for (const b of ['spine_01', 'spine_02', 'spine_03']) rig.rotWQ(b, Q(AX.X, (b === 'spine_01' ? -6 : 0) * DEG).multiply(Q(AX.Y, a * 0.29 * DEG)));
      rig.rotWQ('neck_01', Q(AX.X, 20 * DEG).multiply(Q(AX.Y, -a * 0.15 * DEG)));
      for (const [s, k] of SIDES) rig.legIK(s, V(k * 0.14, 0.10, 0.46), V(0.25 * k, 1, 0.2), V(0, 0.15, 1));
      const cq = rig.cum('spine_03');
      const f = V(0, 0, 1).applyQuaternion(cq), left = V(1, 0, 0).applyQuaternion(cq);
      const s = Math.abs(a) / 42;
      const B = rig.wpos('spine_03').add(f.clone().multiplyScalar(0.43)).add(V(0, -0.13 - 0.12 * s * s, 0));
      holdBall(rig, B, left, f);
    },
  },

  // ───────────────────────── 上半身─────────────────────────
  side_raise: {
    id: 'side_raise', name: 'サイドレイズ', en: 'Dumbbell Lateral Raise', equip: 'ダンベル', category: '肩', priority: '肩の安定・肩幅',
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
  // ───────────────────────── 脚（ジム）─────────────────────────
  squat: {
    id: 'squat', name: 'ダンベルスクワット', en: 'Dumbbell Squat', equip: 'ダンベル', category: '脚・お尻', priority: '脚の土台',
    primary: ['quad', 'glute'], secondary: ['adductor', 'ham', 'erector'],
    props: [{ type: 'dumbbells' }],
    tempo: { up: 1.1, top: 0.45, down: 2.0, bottom: 0.3 },
    effort: { up: 1, top: 0.35, down: 0.8, bottom: 0.95 },
    phases: { up: '足裏全体で床を押して立つ', top: '直立・息を整える', down: 'お尻を引きながらしゃがむ', bottom: '太ももが床と平行' },
    tempoText: '下ろし 2秒 → 切り返し → 立つ 1秒',
    last: { text: '目安：片手12kg × 8回 × 3セット', kg: 12, reps: 8, sets: 3 },
    target: '太もも前とお尻。下半身の土台＝踏ん張り・蹴りの安定とラウンド終盤の脚',
    steps: [
      'ダンベルを両手に持ち、肩の前に乗せるように構える（手のひらは内側、肘は前下）',
      '足は肩幅、つま先は少し外。胸を張って肩甲骨を軽く寄せる',
      '息を吸ってお腹を固め、お尻を少し後ろへ引きながらしゃがむ',
      '太ももが床と平行になるまで。膝はつま先の方向へ',
      '足裏全体で床を押して立ち上がる。立ち切ってから息を吐く',
    ],
    mistakes: [
      { bad: '膝が内側に入る', fix: '膝をつま先の方向へ押し出す意識' },
      { bad: 'かかとが浮く', fix: '体重は足裏の真ん中〜かかと。しゃがみを浅くしてもOK' },
      { bad: '腰が丸まる（ボトムで尻が巻き込む）', fix: '丸まる手前の深さで止める' },
      { bad: '立つときにお尻だけ先に上がる', fix: '胸とお尻を同時に上げる' },
    ],
    cam: { ty: 0.95, dist: 1.05, view: 'diag' },
    pose(rig, p) {
      const h = lerp(38, 3, p);
      rig.setRoot(V(0, lerp(0.56, 0.94, p), lerp(-0.2, -0.05, p)));
      trunk(rig, h, 0, { pelvis: [0.55, 0], s1: [0.25, 0], s2: [0.15, 0], s3: [0.05, 0] });
      rig.rotW('neck_01', AX.X, -h * 0.5 * DEG);
      for (const [s, k] of SIDES) plant(rig, s, k * 0.19, -0.06, { yaw: 18, pole: V(0.45 * k, 0, 1) });
      // ダンベルを肩にかつぐ（膝と当たらない持ち方）
      const cq = rig.cum('spine_03');
      const f = V(0, 0, 1).applyQuaternion(cq), up = V(0, 1, 0).applyQuaternion(cq), left = V(1, 0, 0).applyQuaternion(cq);
      for (const [s, k] of SIDES) {
        const w = rig.wpos('upperarm_' + s).add(f.clone().multiplyScalar(0.13)).add(up.clone().multiplyScalar(0.05)).add(left.clone().multiplyScalar(-k * 0.02));
        rig.armIK(s, w, up.clone().multiplyScalar(-1).add(f.clone().multiplyScalar(0.5)).add(left.clone().multiplyScalar(k * 0.4)), left.clone().multiplyScalar(-k));
        grip(rig, s, k);
      }
    },
  },

  lunge: {
    id: 'lunge', name: 'フロントランジ', en: 'Dumbbell Forward Lunge', equip: 'ダンベル', category: '脚・お尻', priority: '踏み込み',
    sideNote: '（前脚）',
    primary: ['quad@l', 'glute@l'], secondary: ['ham@l', 'adductor@l'],
    props: [{ type: 'dumbbells' }],
    tempo: { down: 1.7, bottom: 0.3, up: 1.0, top: 0.5 },
    effort: { up: 1, top: 0.3, down: 0.8, bottom: 0.9 },
    phases: { down: '前に踏み出して真下へ沈む', bottom: '後ろ膝が床の手前', up: '前足で床を押して戻る', top: '直立（左右交互）' },
    tempoText: '踏み出して 2秒で沈む → 1秒で戻る（左右交互）',
    last: { text: '目安：8kg × 左右10回 × 3セット', kg: 8, reps: 10, sets: 3 },
    target: '前脚の太もも前とお尻。前に踏み込んで止まる力＝パンチの踏み込みと戻り',
    steps: [
      '足は腰幅で直立。ダンベルは体の横',
      '片足を大きく1歩前へ踏み出す',
      '上体は真っ直ぐのまま、後ろ膝を床へ向けて真下に沈む',
      '前足のかかとで床を押して、元の位置へ戻る',
      '左右交互に行う',
    ],
    mistakes: [
      { bad: '歩幅が狭く、前膝がつま先より大きく前に出る', fix: '歩幅を広げて、すねを立てる' },
      { bad: '前膝が内側に入る', fix: '膝は人差し指の方向' },
      { bad: '上体が前に倒れる', fix: '胸を張って、頭の真下にお尻を下ろす' },
      { bad: '戻るときに後ろ足で蹴る', fix: '前足だけで戻る' },
    ],
    cam: { ty: 0.85, tz: 0.15, dist: 1.05, view: 'diag' },
    pose(rig, p) {
      const step = sm(0.5, 1, p);                   // 前足の位置（1=揃った状態）
      const sink = sm(0, 0.6, p);                   // 1=立ち、0=ボトム
      const z = lerp(0.64, -0.05, step);
      rig.setRoot(V(0, lerp(0.56, 0.935, sink) - 0.04 * Math.sin(Math.PI * step), lerp(0.2, -0.05, sm(0.25, 1, p))));
      trunk(rig, lerp(6, 3, p), 0, { pelvis: [0.6, 0], s1: [0.25, 0], s2: [0.15, 0], s3: [0, 0] });
      plant(rig, 'l', 0.13, z, { yaw: 4, y: ANKLE_Y + 0.07 * Math.sin(Math.PI * step), pole: V(0.1, 0, 1) });
      const heel = 1 - sm(0.45, 0.9, p);
      plant(rig, 'r', -0.13, -0.05, { yaw: 4, y: ANKLE_Y + heel * 0.085, dir: footPointed(-4, heel * 0.6), pole: V(-0.05, -0.6, 1) });
      for (const [s, k] of SIDES) { hang(rig, s, k, { dx: 0.085, drop: 0.46, dz: 0.0 }); grip(rig, s, k); }
    },
  },

  // ───────────────────────── 体幹 ─────────────────────────
  crunch: {
    id: 'crunch', name: '腹筋（クランチ）', en: 'Crunch', equip: '自重・マット', category: '体幹', priority: 'ボディを打たれても耐える腹',
    primary: ['abs'], secondary: ['oblique'],
    props: [],
    tempo: { up: 1.0, top: 0.6, down: 1.6, bottom: 0.4 },
    effort: { up: 1, top: 1, down: 0.7, bottom: 0.3 },
    phases: { up: 'おへそを覗き込むように丸める', top: '息を吐き切って止める', down: 'ゆっくり戻す', bottom: '頭は床につけきらない' },
    tempoText: '丸める 1秒 → 止め → 戻す 2秒',
    last: { text: '目安：15回 × 3セット', kg: 0, reps: 15, sets: 3 },
    target: 'お腹の前（腹直筋）。ボディへの打撃に耐える腹圧と、体幹の安定',
    steps: [
      '仰向けで膝を立て、足裏を床につける',
      '腕は伸ばして、手のひらを太ももの上に置く',
      '息を吐きながら、手を膝のほうへ滑らせて背中を丸め、肩甲骨が床から離れるまで起こす',
      'トップで1秒止める。腰は床につけたまま',
      '息を吸いながらゆっくり戻し、頭が床につく手前で次へ',
    ],
    mistakes: [
      { bad: '首だけで起き上がる', fix: 'あごと胸の間にこぶし1つ。おへそを見る' },
      { bad: '反動をつけて上体を起こしきる', fix: '肩甲骨が浮く所まででOK。ゆっくり' },
      { bad: '腰が反って浮く', fix: '腰を床に押しつけたまま行う' },
      { bad: '息を止める', fix: '丸めながら吐き切る' },
    ],
    cam: { ty: 0.28, tz: 0.12, dist: 1.0, view: 'diag', off: V(2.6, 1.5, 1.9) },
    pose(rig, p) {
      const c = lerp(0, 40, p);
      rig.setRoot(V(0, 0.14, 0.05));
      rig.rotW('pelvis', AX.X, (-90 + p * 4) * DEG);
      rig.rotW('spine_01', AX.X, c * 0.3 * DEG); rig.rotW('spine_02', AX.X, c * 0.35 * DEG); rig.rotW('spine_03', AX.X, c * 0.35 * DEG);
      rig.rotW('neck_01', AX.X, 12 * DEG);
      for (const [s, k] of SIDES) rig.legIK(s, V(k * 0.15, ANKLE_Y, 0.46), V(0.15 * k, 1, 0.2), footFlat(k * 4));
      // 腕は伸ばして、手を太ももの上から膝へ滑らせる（腕を胸の前で組むとIKが破綻するため）
      const f = V(0, 0, 1).applyQuaternion(rig.cum('spine_03'));
      for (const [s, k] of SIDES) {
        const sh = rig.wpos('upperarm_' + s), d = rig.wpos('calf_' + s).sub(sh);
        const w = sh.clone().add(d.setLength(Math.min(0.5, d.length() - 0.05))).add(f.clone().multiplyScalar(0.03));
        rig.armIK(s, w, V(k, 0, 0).add(f.clone().multiplyScalar(-0.5)), f.clone().multiplyScalar(-1));
        grip(rig, s, k, 0.15);
      }
    },
  },

  // ───────────────────────── 上半身─────────────────────────
  bench_press: {
    id: 'bench_press', name: 'ダンベルベンチプレス', en: 'Dumbbell Bench Press', equip: 'ダンベル ＋ ベンチ', category: '胸', priority: 'パンチを押し出す力',
    primary: ['pec'], secondary: ['delt_front', 'triceps'],
    props: [{ type: 'dumbbells' }, { type: 'bench', x: 0, z: -0.2, w: 0.3, l: 1.15, h: 0.45 }],
    tempo: { up: 1.0, top: 0.35, down: 2.0, bottom: 0.3 },
    effort: { up: 1, top: 0.4, down: 0.8, bottom: 0.95 },
    phases: { up: '胸の横からまっすぐ押し上げる', top: '肘を伸ばしきって止める', down: '胸の横へゆっくり下ろす', bottom: '胸がしっかり伸びる' },
    tempoText: '下ろし 2秒 → 一瞬止める → 押し上げ 1秒',
    last: { text: '目安：片手14kg × 8回 × 3セット', kg: 14, reps: 8, sets: 3 },
    target: '胸（大胸筋）。押す力の土台。週1回で十分',
    steps: [
      'ダンベルを太ももに乗せて座り、膝で押し上げながら仰向けになる',
      '肩甲骨を寄せて下げ、足裏は床にしっかりつける',
      'ダンベルは胸の横。手のひらは足の方向、手首を立てる',
      '肘を斜め下へ、胸の横まで2秒かけて下ろす',
      '胸がしっかり伸びたら、肩の真上へ押し上げる（上でダンベル同士を軽く寄せる）',
    ],
    mistakes: [
      { bad: 'お尻が浮く', fix: 'お尻と肩はベンチにつけたまま' },
      { bad: '肘が真横に開く（肩が痛くなる）', fix: '脇は45°くらいに閉じる' },
      { bad: '下ろした反動で押し上げる', fix: '下で一瞬止めてから押す' },
      { bad: '終わりにダンベルを横へ落とす', fix: '胸の上に戻してから太ももへ下ろし、起き上がる。2回余裕を残す' },
    ],
    cam: { ty: 0.72, tz: -0.1, dist: 1.0, view: 'diag', off: V(3.0, 1.3, 0.9) },
    pose(rig, p) {
      rig.setRoot(V(0, 0.585, 0.15));
      rig.rotW('pelvis', AX.X, -90 * DEG);
      rig.rotW('spine_03', AX.X, -6 * DEG);
      rig.rotW('neck_01', AX.X, 8 * DEG);
      for (const [s, k] of SIDES) rig.legIK(s, V(k * 0.32, ANKLE_Y, 0.62), V(0.3 * k, 1, 0.2), footFlat(k * 18));
      const y = lerp(0.70, 1.0, p), z = lerp(-0.2, -0.27, p), x = lerp(0.36, 0.2, p);
      for (const [s, k] of SIDES) { rig.armIK(s, V(k * x, y, z), V(k, -1, 0.2), V(0, 0, 1)); grip(rig, s, k); }
    },
  },

  bench_dips: {
    id: 'bench_dips', name: 'ベンチディップス', en: 'Bench Dips', equip: 'ベンチ', category: '腕', priority: 'パンチの伸び（腕を伸ばす力）',
    primary: ['triceps'], secondary: ['delt_front', 'pec'],
    anchorBone: 'upperarm_l',
    props: [{ type: 'bench', x: 0, z: -0.47, w: 0.32, l: 1.2, h: 0.45, rot: 90 }],
    tempo: { up: 1.0, top: 0.3, down: 1.8, bottom: 0.3 },
    phases: { up: '手のひらで押して上がる', top: '肘を伸ばしきる', down: '真下へゆっくり沈む', bottom: '肘が90°' },
    tempoText: '下ろし 2秒 → 押し上げ 1秒',
    last: { text: '目安：12回 × 3セット', kg: 0, reps: 12, sets: 3 },
    target: '二の腕の裏（上腕三頭筋）。パンチを伸ばし切る腕',
    steps: [
      'ベンチの端に手をつき、指先は前（お尻の方）へ向ける',
      'お尻をベンチから出し、膝を曲げて足を前につく',
      '肘を後ろへ曲げて、お尻を真下に下ろす',
      '肘が90°になったら、手のひらで押して上がる',
      '慣れたら脚を伸ばして負荷を上げる',
    ],
    mistakes: [
      { bad: '肘が外に開く', fix: '肘は真後ろへ曲げる' },
      { bad: '深く下ろしすぎて肩が前に出る', fix: '肘90°で止める' },
      { bad: 'お尻がベンチから離れすぎる', fix: '背中がベンチをこするくらい近く' },
      { bad: '脚の力で上がる', fix: '足は添えるだけ。腕で押す' },
    ],
    cam: { ty: 0.6, tz: -0.15, dist: 0.95, view: 'diag', off: V(2.9, 1.1, -1.4) },
    pose(rig, p) {
      rig.setRoot(V(0, lerp(0.22, 0.43, p), lerp(-0.15, -0.18, p)));
      trunk(rig, lerp(12, 6, p), 0, { pelvis: [0.4, 0], s1: [0.3, 0], s2: [0.2, 0], s3: [0.1, 0] });
      for (const [s, k] of SIDES) rig.legIK(s, V(k * 0.14, ANKLE_Y, 0.58), V(0.1 * k, 1, 0.3), footFlat(k * 6));
      for (const [s, k] of SIDES) {
        rig.armIK(s, V(k * 0.21, 0.5, -0.4), V(0, 0.2, -1), V(0, 0, -1));
        rig.aim('hand_' + s, V(0, 0, 1), { rest: V(0, -1, 0), want: V(0, -1, 0) });
        grip(rig, s, k, 0.08);
      }
    },
  },

  one_arm_row: {
    id: 'one_arm_row', name: 'ワンハンドロウ', en: 'One-Arm Dumbbell Row', equip: 'ダンベル ＋ ベンチ', category: '背中', priority: 'パンチの引き戻し・姿勢',
    sideNote: '（引く側）',
    primary: ['lats@l', 'trap_mid@l'], secondary: ['delt_rear@l', 'biceps@l'],
    props: [{ type: 'dumbbell', hand: 'l' }, { type: 'bench', x: -0.16, z: -0.3, w: 0.32, l: 1.2, h: 0.45 }],
    tempo: { up: 1.0, top: 0.4, down: 1.8, bottom: 0.4 },
    phases: { up: '肘を腰の方へ引き上げる', top: '肩甲骨を寄せて止める', down: 'ゆっくり伸ばす', bottom: '背中を伸ばしきる' },
    tempoText: '引く 1秒 → 止め → 下ろし 2秒（左右それぞれ）',
    last: { text: '目安：16kg × 左右10回 × 3セット', kg: 16, reps: 10, sets: 3 },
    target: '背中（広背筋・僧帽筋 中部）。猫背を防いでガードを保つ姿勢、引き戻す力',
    steps: [
      'ベンチに片膝と同じ側の手をつく。背中は床と平行',
      '反対の手でダンベルを持ち、肩の真下に垂らす',
      '肘を後ろ・上へ引き、ダンベルを腰の横へ',
      'トップで肩甲骨を背骨に寄せて1秒止める',
      '2秒かけて下ろし、背中が伸びるのを感じる',
    ],
    mistakes: [
      { bad: '上体をひねって引く', fix: '胸は床に向けたまま。肩のラインを水平に' },
      { bad: '手で引く（腕に効く）', fix: '肘で引く。手はフックの代わり' },
      { bad: '背中が丸まる', fix: '胸を張って、背中を一枚の板にする' },
      { bad: '肩がすくむ', fix: '肩を耳から遠ざけたまま引く' },
    ],
    cam: { ty: 0.75, dist: 1.0, view: 'diag', off: V(2.4, 1.7, 1.2) },
    pose(rig, p) {
      rig.setRoot(V(0, 0.93, -0.2));
      trunk(rig, 84, 0, { pelvis: [0.6, 0], s1: [0.18, 0], s2: [0.12, 0], s3: [0.1, 0] });
      rig.rotW('spine_03', AX.Y, -p * 6 * DEG);
      rig.rotW('neck_01', AX.X, -28 * DEG);
      rig.legIK('r', V(-0.16, 0.53, -0.66), V(0, -1, 0.6), V(0, -0.3, -1));
      plant(rig, 'l', 0.26, -0.12, { yaw: 8, pole: V(0.2, 0, 1) });
      rig.armIK('r', V(-0.19, 0.49, 0.24), V(-0.3, 0, -1), V(0, 0, -1));
      rig.aim('hand_r', V(0, 0, 1), { rest: V(0, -1, 0), want: V(0, -1, 0) });
      grip(rig, 'r', -1, 0.08);
      const sh = rig.wpos('upperarm_l');
      const w = sh.clone().add(V(lerp(0.07, 0.03, p), lerp(-0.45, -0.08, p), lerp(0.04, -0.3, p)));
      rig.armIK('l', w, V(0.15, 1, -0.4), V(-1, 0, 0));
      grip(rig, 'l', 1);
    },
  },

  arm_curl: {
    id: 'arm_curl', name: 'アームカール', en: 'Dumbbell Curl', equip: 'ダンベル', category: '腕', priority: 'クリンチ・ガードの保持',
    primary: ['biceps'], secondary: ['forearm', 'delt_front'],
    anchorBone: 'upperarm_l',
    props: [{ type: 'dumbbells' }],
    tempo: { up: 1.0, top: 0.35, down: 1.8, bottom: 0.35 },
    tempoText: '上げ 1秒 → 止め → 下ろし 2秒',
    last: { text: '目安：10kg × 10回 × 3セット', kg: 10, reps: 10, sets: 3 },
    target: '力こぶ（上腕二頭筋）。腕のシルエット',
    steps: [
      '足は腰幅。ダンベルを体の横で、手のひらを前に向けて持つ',
      '肘を脇腹につけ、肘の位置を固定',
      '小指側から巻き上げるように、肩の前まで持ち上げる',
      'トップで力こぶを固めて止める',
      '2秒かけて下ろし、肘を伸ばしきる手前で次へ',
    ],
    mistakes: [
      { bad: '体を反らして反動で上げる', fix: '重量を落とし、上体は動かさない' },
      { bad: '肘が前に出る', fix: '肘は脇腹の横で固定' },
      { bad: '下ろすのが速い', fix: '下ろし2秒。ここが一番効く' },
      { bad: '手首が反る', fix: '手首は真っ直ぐ' },
    ],
    pose(rig, p, t) {
      rig.rotW('spine_01', AX.X, 2 * DEG); breathe(rig, t); standSoft(rig, 6);
      const th = lerp(8, 140, p) * DEG;
      for (const [s, k] of SIDES) {
        rig.aim('upperarm_' + s, V(k * 0.16, -1, 0.06));
        rig.aim('lowerarm_' + s, V(k * 0.1, -Math.cos(th), Math.sin(th)), { rest: V(0, -1, 0), want: V(0, Math.sin(th), Math.cos(th)) });
        grip(rig, s, k);
      }
    },
  },

  shoulder_press: {
    id: 'shoulder_press', name: 'ショルダープレス', en: 'Dumbbell Shoulder Press', equip: 'ダンベル', category: '肩', priority: 'ガードを上げ続ける肩',
    primary: ['delt_front', 'delt_mid'], secondary: ['triceps', 'trap_upper'],
    anchorBone: 'upperarm_l',
    props: [{ type: 'dumbbells' }],
    tempo: { up: 1.0, top: 0.35, down: 1.8, bottom: 0.35 },
    phases: { up: '真上へ押し上げる', top: '頭の上で止める', down: 'ゆっくり耳の横まで', bottom: '肘は肩の高さ' },
    tempoText: '押し上げ 1秒 → 下ろし 2秒',
    last: { text: '目安：10kg × 10回 × 3セット', kg: 10, reps: 10, sets: 3 },
    target: '肩の前と横（三角筋）。ガードを上げ続ける肩の持久力にもつながる',
    steps: [
      '足は腰幅。ダンベルを肩の高さで、手のひらを前に向けて構える',
      '肘は体の少し前。前腕は床に垂直',
      'お腹を固めて、ダンベルを頭の真上へ押し上げる',
      'トップで腕を伸ばしきり、ダンベル同士は軽く近づける程度',
      '2秒かけて耳の横まで下ろす',
    ],
    mistakes: [
      { bad: '腰を反らして押す', fix: 'お腹とお尻を締め、肋骨を閉じる' },
      { bad: '肘が真後ろに引ける', fix: '肘は体の少し前（斜め前）に置く' },
      { bad: '下ろしが浅い', fix: '肘が肩の高さまで下ろす' },
      { bad: '首がすくむ', fix: '押しながら肩を下げる意識' },
    ],
    pose(rig, p, t) {
      rig.rotW('spine_01', AX.X, -2 * DEG); breathe(rig, t, 0.8); standSoft(rig, 6);
      for (const [s, k] of SIDES) {
        const sh = rig.wpos('upperarm_' + s);
        const w = sh.add(V(k * lerp(0.2, 0.08, p), lerp(0.06, 0.47, p), lerp(0.07, 0.02, p)));
        rig.armIK(s, w, V(k, -0.7, 0.25), V(0, 0, 1));
        grip(rig, s, k);
      }
    },
  },

  front_raise: {
    id: 'front_raise', name: 'フロントレイズ', en: 'Dumbbell Front Raise', equip: 'ダンベル', category: '肩', priority: 'ガードを上げ続ける肩',
    primary: ['delt_front'], secondary: ['delt_mid', 'pec'],
    anchorBone: 'upperarm_l',
    props: [{ type: 'dumbbells' }],
    tempo: { up: 1.0, top: 0.35, down: 1.8, bottom: 0.4 },
    tempoText: '上げ 1秒 → 止め → 下ろし 2秒',
    last: { text: '目安：6kg × 10回 × 3セット', kg: 6, reps: 10, sets: 3 },
    target: '肩の前（三角筋 前部）。肩の厚み',
    steps: [
      '足は腰幅。ダンベルを太ももの前で、手のひらを体に向けて持つ',
      '肘は軽く曲げて固定',
      '腕を前へ、肩の高さまで上げる',
      'トップで一瞬止める',
      '2秒かけて下ろす。反動を使わない',
    ],
    mistakes: [
      { bad: '体を反らして振り上げる', fix: '重量を落とし、上体は動かさない' },
      { bad: '肩より高く上げる', fix: '肩の高さで止める' },
      { bad: '肩がすくむ', fix: '肩を下げたまま腕だけ上げる' },
      { bad: '下ろすのが速い', fix: '下ろし2秒' },
    ],
    pose(rig, p, t) {
      rig.rotW('spine_01', AX.X, 3 * DEG); breathe(rig, t); standSoft(rig, 6);
      const th = lerp(14, 88, p) * DEG, th2 = th + 10 * DEG;
      for (const [s, k] of SIDES) {
        rig.aim('upperarm_' + s, V(k * 0.1, -Math.cos(th), Math.sin(th)));
        rig.aim('lowerarm_' + s, V(k * 0.06, -Math.cos(th2), Math.sin(th2)), { rest: V(0, -1, 0), want: V(0, -Math.sin(th2), -Math.cos(th2)) });
        grip(rig, s, k);
      }
    },
  },
};

// 図鑑の並び順と、まだ3D化していない種目
// 部位別の分け方（一覧・今日の筋トレで共通）
export const GROUPS = [
  { name: '下半身', ids: ['rdl', 'bulgarian', 'squat', 'lunge', 'jump_squat', 'box_jump'] },
  { name: '体幹', ids: ['mb_throw', 'russian_twist', 'crunch'] },
  { name: '上半身・押す', ids: ['bench_press', 'bench_dips', 'shoulder_press', 'front_raise'] },
  { name: '上半身・引く', ids: ['one_arm_row', 'side_raise', 'arm_curl'] },
];
export const ORDER = GROUPS.flatMap(g => g.ids);
export const COMING = [];
