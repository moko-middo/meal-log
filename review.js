// 目標を超えた成分について、どの品をどれくらい減らせば収まったかを計算する（AIは使わない）
import { NUTS, scaled, totals, level, fmt } from "./logic.js";

const SOUP = /ラーメン|うどん|かけそば|味噌汁|みそ汁|スープ|豚汁|汁そば|ちゃんぽん/, DRY = /汁なし|焼きうどん|まぜそば|ざる|つけ麺/;
const label = (k) => NUTS.find((n) => n.k === k).label;

// 品ごとの量。同じ名前はまとめ、弁当は「ご飯」と「おかず」に分ける
function parts(entries, rice) {
  const map = new Map();
  const add = (name, v) => { const o = map.get(name) || { name, v: {} }; for (const { k } of NUTS) o.v[k] = (o.v[k] || 0) + (v[k] || 0); map.set(name, o); };
  for (const en of entries) {
    if (en.auto === "p" || en.auto === "f") continue; // プロテインとイージーファイバーは減らす相手にしない
    const v = scaled(en);
    if (en.auto === "l" && !en.edited) {
      const r = en.r ?? 1, c = Math.max(0, (rice.e - rice.p * 4 - rice.f * 9) / 4), b = rice.b || 0;
      const rv = { e: rice.e * r, p: rice.p * r, f: rice.f * r, c: c * r, s: Math.max(0, c - b) * r, b: b * r, n: rice.n * r };
      add("弁当のご飯", rv);
      add("弁当のおかず", Object.fromEntries(NUTS.map(({ k }) => [k, Math.max(0, v[k] - rv[k])])));
    } else add(en.name, v);
  }
  return [...map.values()];
}

function advice(need, list) {
  const keys = Object.keys(need), main = keys[0];
  // rate: その品をどれだけ減らせば収まるか（1なら全部）
  const rated = list.map((x) => ({ ...x, rate: Math.max(...keys.map((k) => (x.v[k] > 0 ? need[k] / x.v[k] : Infinity))) })).filter((x) => x.rate < Infinity).sort((a, b) => a.rate - b.rate);
  const [a, b] = rated;
  if (!a) return "";
  const top = `いちばん多かったのは「${a.name}」（${fmt(main, a.v[main])}g）です。`;
  if (main === "n" && a.rate <= 0.5 && SOUP.test(a.name) && !DRY.test(a.name)) return `${top}汁を残しておけば、収まる計算でした。`;
  if (a.rate <= 1 / 3) return `${top}3分の1ほど減らしておけば、収まる計算でした。`;
  if (a.rate <= 0.5) return `${top}半分にしておけば、収まる計算でした。`;
  if (b && keys.every((k) => (a.v[k] + b.v[k]) / 2 >= need[k])) return `${top}これと「${b.name}」を、どちらも半分にしておけば、収まる計算でした。`;
  if (a.rate <= 1) return `${top}これを軽いものに替えておけば、収まる計算でした。`;
  return `${top}${b ? `「${b.name}」（${fmt(main, b.v[main])}g）も多めです。` : ""}1品減らすだけでは収まらない量でした。`;
}

export function reviewDay(entries, goals, rice) {
  const t = totals(entries), list = parts(entries, rice), over = (k) => level(NUTS.find((n) => n.k === k), t[k], goals[k]) === "ng";
  const out = [];
  // 炭水化物と糖質はほぼ同じものなので、まとめて考える
  for (const group of [["f"], ["c", "s"], ["n"]]) {
    const ks = group.filter(over);
    if (!ks.length) continue;
    const need = Object.fromEntries(ks.map((k) => [k, t[k] - goals[k]]));
    out.push({ title: ks.map((k) => `${label(k)} ＋${fmt(k, need[k])}g`).join("・"), text: advice(need, list) });
  }
  const cut = Math.max(0, over("c") ? t.c - goals.c : 0, over("s") ? t.s - goals.s : 0);
  const tail = cut && t.e - cut * 4 < goals.e ? "ご飯や麺を減らした分のカロリーは、卵・鶏むね肉・豆腐などで補えます。" : "";
  return { list: out, tail };
}
