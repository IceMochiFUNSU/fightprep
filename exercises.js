// 種目データ ＋ 動き（ポーズ関数）
// pose(rig, p, t): p = 可動域 0(スタート)〜1(トップ)、t = 経過秒
// rig.rotW(骨名, 軸, 角度) は「休止姿勢(Tポーズ)の世界座標」で回す。子の骨 → 親の骨の順に呼ぶ。
import { AX, DEG, Q } from './viewer3d.js';

const lerp = (a, b, t) => a + (b - a) * t;

// 共通：軽く膝を緩めた立ち姿勢
function standSoft(rig, knee = 7) {
  for (const s of ['l', 'r']) {
    rig.rotW('foot_' + s, AX.X, -knee * DEG);
    rig.rotW('calf_' + s, AX.X, 2 * knee * DEG);
    rig.rotW('thigh_' + s, AX.X, -knee * DEG);
  }
}
// ダンベルを握る手（Tポーズで手のひらが下・指は外向き → 指を下へ巻き込む）
export function grip(rig, side, k, amt = 1) {
  const curl = [55, 78, 52];   // 付け根・中・先の曲げ角
  for (const f of ['index', 'middle', 'ring', 'pinky']) {
    const extra = f === 'pinky' ? 6 : f === 'ring' ? 3 : 0;
    for (let j = 3; j >= 1; j--) rig.rotW(`${f}_0${j}_${side}`, AX.Z, -k * (curl[j - 1] + extra) * amt * DEG);
  }
  // 親指：持ち手の下側から人差し指側へ回り込む
  rig.rotW(`thumb_03_${side}`, AX.Z, -k * 25 * amt * DEG);
  rig.rotW(`thumb_02_${side}`, AX.Z, -k * 15 * amt * DEG);
  rig.rotW(`thumb_01_${side}`, AX.Y, -k * 12 * amt * DEG);
}
function breathe(rig, t, amt = 1.2) { rig.rotW('spine_03', AX.X, Math.sin(t * 2.1) * amt * DEG); }

export const EXERCISES = {
  side_raise: {
    id: 'side_raise',
    name: 'サイドレイズ',
    en: 'Dumbbell Lateral Raise',
    equip: 'ダンベル',
    category: '肩',
    priority: '見た目枠（肩幅）',
    primary: ['delt_mid'],
    secondary: ['delt_front', 'delt_rear', 'trap_upper'],
    props: 'dumbbells',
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
      const down = lerp(80, 1, p) * DEG;     // 水平からの下げ角
      const fwd = lerp(14, 22, p) * DEG;     // 体の少し前（肩甲骨面）
      const elbow = lerp(12, 16, p) * DEG;   // 肘は軽く曲げて固定
      for (const [s, k] of [['l', 1], ['r', -1]]) {
        grip(rig, s, k);
        rig.rotW('hand_' + s, AX.Z, k * lerp(4, -6, p) * DEG);           // 手首は真っ直ぐ寄り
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
