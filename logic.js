// 画面に関係しない計算と自動記録のルール
import { HOLIDAYS } from "./holidays.js";

// reach: 目標を超えたい / strict: 超えたくない / どちらもなし: 超えてもまあいい
export const NUTS = [
  { k: "e", label: "カロリー", unit: "kcal", digits: 0, reach: true },
  { k: "p", label: "たんぱく質", unit: "g", digits: 1, reach: true },
  { k: "f", label: "脂質", unit: "g", digits: 1, strict: true },
  { k: "c", label: "炭水化物", unit: "g", digits: 1 },
  { k: "s", label: "糖質", unit: "g", digits: 1 },
  { k: "b", label: "食物繊維", unit: "g", digits: 1, reach: true },
  { k: "n", label: "塩分", unit: "g", digits: 2 },
];
export const WATER = { k: "w", label: "水分", unit: "ml", digits: 0, reach: true };
export const MEALS = [
  { k: "b", label: "朝食" },
  { k: "l", label: "昼食" },
  { k: "d", label: "夕食" },
  { k: "s", label: "間食" },
];
const MEAL_KEYS = MEALS.map((m) => m.k);
const nut = (e, p, f, c, s, b, n) => ({ e, p, f, c, s, b, n });

let seq = 0;
export const uid = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);
export const clone = (o) => JSON.parse(JSON.stringify(o));

/* ---- 日付（端末の現地時間。"YYYY-MM-DD"） ---- */
export const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const toDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
export const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(toDate(s)) === s;

/* ---- 初期データ ---- */
export function initialState(today) {
  const egg = { k: "egg", name: "目玉焼き 1個", nut: nut(96, 7, 8.3, 0.1, 0.1, 0, 0.24) };
  const honey = { k: "honey", name: "はちみつ 大さじ1/4", nut: nut(17, 0, 0, 4.3, 4.3, 0, 0) };
  const yogurt = { k: "yogurt", name: "プレーンヨーグルト 100g", nut: nut(56, 3.6, 3, 4.9, 4.9, 0, 0.1) };
  return {
    app: "meal-log",
    v: 1,
    start: today,
    goals: nut(1750, 87.5, 58.3, 218.8, 200.8, 18, 6.5),
    breakfasts: [
      { id: "zen", name: "全粒粉", items: [{ k: "zen", name: "麦のめぐみ 全粒粉入り食パン 1/2枚", nut: nut(77, 2.9, 1.5, 14.1, 12, 2.1, 0.35) }, egg, honey, yogurt] },
      { id: "rye", name: "ライ麦", items: [{ k: "rye", name: "超熟ライ麦入り 1/2枚", nut: nut(75, 2.8, 1.1, 14.2, 12.9, 1.3, 0.35) }, clone(egg), clone(honey), clone(yogurt)] },
    ],
    proteins: [{ id: "gateau", name: "ガトーショコラ", nut: nut(120, 21, 2.3, 3.8, 3.3, 0.5, 0.2) }],
    current: { b: "zen", p: "gateau" }, // 前回と同じもの
    rice: { e: 298, p: 5.3, f: 0.8, n: 0, b: 2.7 }, // 弁当のご飯。b（食物繊維）だけ推定
    menu: {},  // 日付 → { off } または { main:[], side:[], e,p,f,n,b }（おかずのみの値）
    days: {},  // 日付 → { sets:{b,p,l}, off, entries:[] }
    foods: {}, // 名前 → { nut, est, count, last }
  };
}

/* ---- 栄養の計算 ---- */
export const scaled = (en) => Object.fromEntries(NUTS.map(({ k }) => [k, (en.nut[k] || 0) * (en.r ?? 1)]));
export function totals(entries) {
  const t = nut(0, 0, 0, 0, 0, 0, 0);
  for (const en of entries) { const v = scaled(en); for (const { k } of NUTS) t[k] += v[k]; }
  return t;
}
export const fmt = (k, v) => v.toFixed([...NUTS, WATER].find((n) => n.k === k).digits);
// 目標との関係。画面に出る桁にそろえて比べる
export function level(n, v, g) {
  const a = Number(fmt(n.k, v)), b = Number(fmt(n.k, g));
  if (!(b > 0)) return "";
  if (n.reach) return a >= b ? "ok" : "";
  return a > b ? (n.strict ? "over" : "soft") : "";
}
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// 炭水化物は献立に載っていないので、カロリーから逆算（4・9・4 kcal/g）
export const carbsFrom = (e, p, f) => Math.max(0, (e - 4 * p - 9 * f) / 4);
export function bentoNut(m, rice) {
  const e = m.e + rice.e, p = m.p + rice.p, f = m.f + rice.f;
  const c = carbsFrom(e, p, f);
  const b = Math.min(c, (m.b ?? 3) + rice.b);
  return { e: round(e), p: round(p), f: round(f), c: round(c), s: round(c - b), b: round(b), n: round(m.n + rice.n) };
}

/* ---- その日の種類 ---- */
export function dayKind(state, date) {
  const day = state.days[date];
  if (day?.off === true) return "off"; // 以前あった「今日は休み」ボタンで付けた印
  if (day?.off === false) return "work";
  const m = state.menu[date];
  if (m) return m.off ? "menuoff" : "work";
  const w = toDate(date).getDay();
  if (w === 0 || w === 6) return "weekend";
  if (HOLIDAYS.has(date)) return "holiday";
  return "work";
}
export const isWork = (state, date) => dayKind(state, date) === "work";
export const hasBento = (state, date) => !!state.menu[date] && !state.menu[date].off;

// 献立が登録されている月（"YYYY-MM"、古い順）
export const menuMonths = (state) => [...new Set(Object.keys(state.menu).map((d) => d.slice(0, 7)))].sort();
export const monthLabel = (ym) => `${Number(ym.slice(5))}月`;

/* ---- 自動記録 ---- */
export const getDay = (state, date) => (state.days[date] ??= { sets: {}, entries: [] });
const dropAuto = (day, slot) => { day.entries = day.entries.filter((e) => e.auto !== slot); };
const breakfastEntry = (it) => ({ id: uid(), meal: "b", name: it.name, nut: { ...it.nut }, r: 1, auto: "b", k: it.k });

// プロテインに混ぜるイージーファイバー1包（5.2g）。エネルギーと糖質は表示の幅の真ん中
const FIBER = { name: "イージーファイバー 1包", nut: nut(6, 0, 0, 4.6, 0.4, 4.2, 0) };
function addFiber(state, day) {
  const f = state.fiber || FIBER;
  day.entries.push({ id: uid(), meal: "s", name: f.name, nut: { ...f.nut }, r: 1, auto: "f" });
  day.sets.f = "on";
}
// 前回入れていたら、次からはプロテインと一緒に自動で入る
export function chooseFiber(state, date, on, today) {
  const day = getDay(state, date);
  dropAuto(day, "f");
  if (on) addFiber(state, day); else day.sets.f = "none";
  if (date >= today) state.current.f = on;
}
function addProtein(state, day, id) {
  const p = state.proteins.find((x) => x.id === id) || state.proteins[0];
  if (!p) return;
  day.entries.push({ id: uid(), meal: "s", name: `プロテイン ${p.name}`, nut: { ...p.nut }, r: 1, auto: "p" });
  day.sets.p = p.id;
}
function addBento(state, date, day) {
  const m = state.menu[date];
  day.entries.push({
    id: uid(), meal: "l", name: `会社弁当 ${m.main.join("・")}`, note: m.side.join("・"),
    nut: bentoNut(m, state.rice), r: 1, auto: "l", part: true,
  });
  day.sets.l = "bento";
}

// まだ決まっていない枠だけを埋める。消した・変えた枠は sets に残るので戻らない
// 昼を自分で記録してある日に、あとから弁当を重ねない
export function fillDay(state, date) {
  const day = getDay(state, date);
  if (!day.sets.b) {
    const set = state.breakfasts.find((x) => x.id === state.current.b) || state.breakfasts[0];
    day.entries.unshift(...set.items.map(breakfastEntry));
    day.sets.b = set.id;
  }
  if (isWork(state, date)) {
    if (!day.sets.p) {
      addProtein(state, day, state.current.p);
      if (state.current.f && !day.sets.f) addFiber(state, day);
    }
    if (!day.sets.l && hasBento(state, date) && !day.entries.some((e) => e.meal === "l")) addBento(state, date, day);
  }
}
export function fillUpTo(state, today) {
  for (let d = state.start; d <= today; d = addDays(d, 1)) fillDay(state, d);
}

export function chooseBreakfast(state, date, id, today) {
  const day = getDay(state, date);
  const old = state.breakfasts.find((x) => x.id === day.sets.b);
  if (id === "none") { dropAuto(day, "b"); day.sets.b = "none"; return; }
  const next = state.breakfasts.find((x) => x.id === id);
  if (!next || old === next) return;
  if (old) {
    // 違うもの（パン）だけ入れ替える。卵を消した・量を変えた、はそのまま残す
    const oldKeys = new Set(old.items.map((i) => i.k)), nextKeys = new Set(next.items.map((i) => i.k));
    day.entries = day.entries.filter((e) => e.auto !== "b" || nextKeys.has(e.k));
    day.entries.unshift(...next.items.filter((i) => !oldKeys.has(i.k)).map(breakfastEntry));
  } else {
    day.entries.unshift(...next.items.map(breakfastEntry));
  }
  day.sets.b = id;
  if (date >= today) state.current.b = id;
}
export function chooseProtein(state, date, id, today) {
  const day = getDay(state, date);
  const had = day.sets.p && day.sets.p !== "none";
  dropAuto(day, "p");
  if (id === "none") { dropAuto(day, "f"); day.sets.p = day.sets.f = "none"; return; }
  addProtein(state, day, id);
  if (!had && state.current.f && day.sets.f !== "on") addFiber(state, day);
  if (date >= today) state.current.p = id;
}
export function chooseBento(state, date, on) {
  const day = getDay(state, date);
  dropAuto(day, "l");
  day.sets.l = "none";
  if (on && hasBento(state, date)) addBento(state, date, day);
}
export function removeEntry(state, date, id) {
  const day = getDay(state, date);
  const en = day.entries.find((e) => e.id === id);
  if (!en) return;
  day.entries = day.entries.filter((e) => e !== en);
  if (en.auto && !day.entries.some((e) => e.auto === en.auto)) day.sets[en.auto] = "none";
}

/* ---- 水分（ボトルで飲んだ水・お茶だけ） ---- */
export function waterConf(state) {
  const w = state.water || {};
  return { goal: w.goal || 2000, step: w.step || 500 }; // step: ボタン1回で足す量
}
export const waterOf = (state, date) => (state.days[date]?.water || []).reduce((s, x) => s + x.ml, 0);
export function addWater(state, date, ml) { (getDay(state, date).water ??= []).push({ ml }); }
export function setWater(state, date, ml) { getDay(state, date).water = ml > 0 ? [{ ml }] : []; }
// 水分を記録し始めた日。それより前は「0ml」ではなく「記録なし」
export const waterStart = (state) => Object.keys(state.days).filter((d) => state.days[d].water?.length).sort()[0] || null;

/* ---- 提出と結果 ---- */
export function setDone(state, date, done) {
  const day = getDay(state, date);
  if (done) day.done = Date.now(); else delete day.done;
}
export const isDone = (state, date) => !!state.days[date]?.done;
// たんぱく質・脂質・炭水化物がカロリーに占める割合（%）
export function pfc(t) {
  const v = { p: t.p * 4, f: t.f * 9, c: t.c * 4 }, sum = v.p + v.f + v.c;
  return sum ? { p: (v.p / sum) * 100, f: (v.f / sum) * 100, c: (v.c / sum) * 100 } : null;
}
// end までの n 日間。平均は提出した日だけで出す
export function summarize(state, end, n) {
  const from = waterStart(state);
  const days = Array.from({ length: n }, (_, i) => {
    const date = addDays(end, i - n + 1), done = isDone(state, date);
    return { date, done, t: done ? totals(state.days[date].entries) : null, w: done && from && date >= from ? waterOf(state, date) : null };
  });
  const got = days.filter((d) => d.done);
  const avg = got.length ? Object.fromEntries(NUTS.map(({ k }) => [k, got.reduce((s, d) => s + d.t[k], 0) / got.length])) : null;
  const wet = got.filter((d) => d.w != null);
  return { days, count: got.length, avg, avgW: wet.length ? wet.reduce((s, d) => s + d.w, 0) / wet.length : null };
}

/* ---- 記録と履歴 ---- */
export function addEntry(state, date, { meal, name, nut: n, r = 1, est = false, g, part }) {
  const more = { ...(g && { g }), ...(part && { part }) }; // g: 100%のときの重さ、part: 糖質・食物繊維が推定
  getDay(state, date).entries.push({ id: uid(), meal, name, nut: { ...n }, r, ...(est && { est: true }), ...more });
  const old = Object.hasOwn(state.foods, name) ? state.foods[name] : null;
  state.foods[name] = { nut: { ...n }, est, count: (old?.count || 0) + 1, last: Date.now(), ...more };
}

/* ---- 商品（バーコード → 成分） ---- */
// JANコードの最後の1桁は検算用。読み違いをここで落とす
export function validCode(code) {
  if (!/^(\d{8}|\d{12,13})$/.test(code)) return false;
  const d = [...code].map(Number), check = d.pop();
  const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === check;
}
export const getProduct = (state, code) => state.products?.[code] || null;
export function setProduct(state, code, { name, nut: n, basis = "", g, part }) {
  (state.products ??= {})[code] = { name, nut: { ...n }, basis, ...(g && { g }), ...(part && { part }) };
}

/* ---- 献立 ---- */
export function applyMenu(state, days, rice, today) {
  if (rice) state.rice = { ...state.rice, ...rice };
  for (const [date, m] of Object.entries(days)) {
    state.menu[date] = m;
    const day = state.days[date];
    if (!day) continue;
    if (m.off && day.off !== false) {
      for (const s of ["p", "f", "l"]) if (day.sets[s] && day.sets[s] !== "none") { dropAuto(day, s); delete day.sets[s]; }
    } else if (day.sets.l === "bento") {
      const en = day.entries.find((e) => e.auto === "l");
      if (en && !en.edited && !m.off) Object.assign(en, { name: `会社弁当 ${m.main.join("・")}`, note: m.side.join("・"), nut: bentoNut(m, state.rice) });
    }
  }
  fillUpTo(state, today);
}

const toNum = (v, max = 10000) => { const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
const text = (v, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const texts = (v) => (Array.isArray(v) ? v.map((x) => text(x, 60)).filter(Boolean).slice(0, 12) : []);

// 献立表には年が書かれていないので、今日に一番近い年を選ぶ
export function resolveDate(month, day, today) {
  const y = toDate(today).getFullYear();
  const c = [y - 1, y, y + 1]
    .map((yy) => `${yy}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`).filter(isYmd);
  c.sort((a, b) => Math.abs(toDate(a) - toDate(today)) - Math.abs(toDate(b) - toDate(today)));
  return c[0] || null;
}
// 数字の読み違いらしい日に理由をつける
export function menuWarning(m, date, weekday) {
  if (weekday != null && weekday !== "" && "日月火水木金土"[toDate(date).getDay()] !== weekday) return "曜日が合いません";
  if (m.off) return "";
  if ([m.e, m.p, m.f, m.n].some((v) => v == null)) return "読めない数字があります";
  const c = (m.e - 4 * m.p - 9 * m.f) / 4;
  if (m.e < 100 || m.e > 800 || m.n > 8) return "数字が大きすぎるか小さすぎます";
  if (c < 0 || c > 80) return "カロリーと成分が合いません";
  return "";
}
export function menuFromAI(raw, today) {
  const rows = [];
  for (const d of Array.isArray(raw?.days) ? raw.days : []) {
    const date = resolveDate(Number(d.month), Number(d.day), today);
    if (!date) continue;
    const m = d.off ? { off: true } : {
      main: texts(d.main), side: texts(d.side),
      e: toNum(d.kcal), p: toNum(d.protein), f: toNum(d.fat), n: toNum(d.salt), b: toNum(d.fiber_estimate, 30) ?? 3,
    };
    if (!m.off && !m.main.length && m.e == null) continue;
    rows.push({ date, m, warn: menuWarning(m, date, d.weekday) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const r = raw?.rice, rice = r && { e: toNum(r.kcal, 1000), p: toNum(r.protein, 50), f: toNum(r.fat, 50), n: toNum(r.salt, 10) };
  return { rows, rice: rice && rice.e >= 50 && Object.values(rice).every((v) => v != null) ? rice : null };
}
// 献立ファイル（type: meal-log-menu）
export function menuFromFile(raw) {
  const rows = [];
  for (const [date, d] of Object.entries(raw?.menu || {})) {
    if (!isYmd(date)) continue;
    const m = d.off ? { off: true } : { main: texts(d.main), side: texts(d.side), e: toNum(d.e), p: toNum(d.p), f: toNum(d.f), n: toNum(d.n), b: toNum(d.b, 30) ?? 3 };
    rows.push({ date, m, warn: menuWarning(m, date) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const r = raw?.rice, rice = r && { e: toNum(r.e), p: toNum(r.p), f: toNum(r.f), n: toNum(r.n), b: toNum(r.b) };
  return { rows, rice: rice && Object.values(rice).every((v) => v != null) ? rice : null };
}

/* ---- AI の推定結果 ---- */
export function itemsFromAI(raw, defaultMeal) {
  return (Array.isArray(raw?.items) ? raw.items : []).slice(0, 30).map((i) => {
    const c = toNum(i.carbs) ?? 0, b = Math.min(c, toNum(i.fiber) ?? 0);
    return {
      name: [text(i.name, 60), text(i.amount, 30)].filter(Boolean).join(" "),
      meal: MEAL_KEYS.includes(i.meal) ? i.meal : defaultMeal,
      nut: { e: toNum(i.kcal) ?? 0, p: toNum(i.protein) ?? 0, f: toNum(i.fat) ?? 0, c, s: round(c - b), b, n: toNum(i.salt) ?? 0 },
    };
  }).filter((i) => i.name);
}

// 成分表示の写真から読み取った結果。書いていない値は -1 で届く
export function labelFromAI(raw) {
  const v = (k) => toNum(raw?.[k]), e = v("kcal");
  if (e == null) return null;
  let c = v("carbs"), s = v("sugar"), b = v("fiber"), part = false;
  const known = c != null || s != null;
  if (c == null) c = (s ?? 0) + (b ?? 0);
  if (b == null && s != null) b = Math.max(0, c - s);
  if (b == null) { b = Math.min(c, toNum(raw.fiber_estimate, 100) ?? 0); part = c > 0; }
  if (s == null) s = Math.max(0, c - b);
  const n = v("salt") ?? (v("sodium_mg") != null ? round((v("sodium_mg") * 2.54) / 1000) : null);
  const p = v("protein"), f = v("fat"), g = toNum(raw.basis_grams, 5000);
  const missing = [["たんぱく質", p], ["脂質", f], ["炭水化物", known ? c : null], ["塩分", n]].filter((x) => x[1] == null).map((x) => x[0]);
  const calc = (p ?? 0) * 4 + (f ?? 0) * 9 + c * 4;
  const warn = missing.length ? `${missing.join("・")}を読み取れませんでした。表示を見て入れてください。`
    : Math.abs(calc - e) > Math.max(30, e * 0.25) ? "カロリーと成分が合わないようです。表示と見比べてください。" : "";
  return { name: text(raw.name, 60), basis: text(raw.basis, 40), g: g || undefined, part, warn, nut: { e, p: p ?? 0, f: f ?? 0, c: round(c), s: round(s), b: round(b), n: n ?? 0 } };
}

// 使えるモデルから、いちばん新しい Flash-Lite を先頭にして並べる
export function rankModels(models) {
  const list = (models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => String(m.name).replace(/^models\//, ""))
    .map((name) => ({ name, m: /^gemini-(\d+(?:\.\d+)?)-flash(-lite)?(-preview.*|-\d{3})?$/.exec(name) }))
    .filter((x) => x.m)
    .map((x) => ({ name: x.name, ver: Number(x.m[1]), lite: !!x.m[2], pre: /preview/.test(x.name) }));
  list.sort((a, b) => b.lite - a.lite || a.pre - b.pre || b.ver - a.ver || a.name.length - b.name.length);
  return list.map((x) => x.name);
}

export const mealByHour = (h) => (h >= 4 && h < 10 ? "b" : h < 4 ? "d" : h < 11 ? "s" : h < 15 ? "l" : h < 17 ? "s" : "d");

/* ---- バックアップの確認 ---- */
export function checkState(raw) {
  const obj = (o) => o && typeof o === "object" && !Array.isArray(o);
  const okNut = (n) => obj(n) && NUTS.every(({ k }) => n[k] === undefined || toNum(n[k]) != null);
  if (!obj(raw) || raw.app !== "meal-log" || raw.v !== 1 || !isYmd(raw.start)) return null;
  if (!okNut(raw.goals) || !obj(raw.days) || !obj(raw.menu) || !obj(raw.foods) || !obj(raw.current) || !obj(raw.rice)) return null;
  if (!Array.isArray(raw.breakfasts) || !raw.breakfasts.length || !Array.isArray(raw.proteins)) return null;
  if (!raw.breakfasts.every((s) => Array.isArray(s.items) && s.items.every((i) => okNut(i.nut)))) return null;
  if (!raw.proteins.every((p) => okNut(p.nut))) return null;
  if (raw.fiber !== undefined && !(obj(raw.fiber) && okNut(raw.fiber.nut))) return null;
  if (raw.products !== undefined && (!obj(raw.products) || !Object.entries(raw.products).every(([k, p]) => /^\d{8,13}$/.test(k) && obj(p) && okNut(p.nut)))) return null;
  if (raw.water !== undefined && !(obj(raw.water) && toNum(raw.water.goal) != null)) return null;
  for (const [d, day] of Object.entries(raw.days)) {
    if (day?.water !== undefined && !(Array.isArray(day.water) && day.water.every((x) => obj(x) && toNum(x.ml) != null))) return null;
    if (!isYmd(d) || !obj(day.sets) || !Array.isArray(day.entries)) return null;
    if (!day.entries.every((e) => okNut(e.nut) && MEAL_KEYS.includes(e.meal))) return null;
  }
  return raw;
}
