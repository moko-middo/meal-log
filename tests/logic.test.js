import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../logic.js";

const T = "2026-12-28"; // 月曜
const M = (o = {}) => ({ main: ["A", "B"], side: ["c"], e: 300, p: 12, f: 14, n: 2.5, b: 3, ...o });
const fresh = (menu = { [T]: M() }, start = T) => { const s = L.initialState(start); s.menu = menu; return s; };
const autos = (s, d) => s.days[d].entries.map((e) => e.auto).join("");
const near = (a, b, tol = 0.06) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test("朝食の合計がカロミルの表示と合う", () => {
  const s = fresh({});
  const z = L.totals(s.breakfasts[0].items), r = L.totals(s.breakfasts[1].items);
  assert.equal(Math.round(z.e), 246); near(z.p, 13.5); near(z.n, 0.69, 0.001);
  assert.equal(Math.round(r.e), 244); near(r.f, 12.4); near(r.s, 22.2);
});
test("平日は朝食・プロテイン・弁当が入り、弁当にはご飯が足される", () => {
  const s = fresh(); L.fillUpTo(s, T);
  assert.equal(autos(s, T), "bbbbpl");
  const b = s.days[T].entries.at(-1).nut;
  assert.equal(b.e, 598); near(b.p, 17.3); near(b.f, 14.8); near(b.n, 2.5); near(b.c, 98.9, 0.1); near(b.s + b.b, b.c, 0.02);
});
test("何度開いても二重に入らない", () => {
  const s = fresh(); L.fillUpTo(s, T); L.fillUpTo(s, T);
  assert.equal(s.days[T].entries.length, 6);
});
test("土日・祝日・献立の休みは朝食だけ", () => {
  const s = fresh({ "2026-12-30": { off: true } }, "2026-12-30"); L.fillUpTo(s, "2027-01-03");
  for (const d of ["2026-12-30", "2027-01-01", "2027-01-02", "2027-01-03"]) assert.equal(autos(s, d), "bbbb", d);
  assert.equal(L.dayKind(s, "2027-01-01"), "holiday");
});
test("開かなかった日も埋まる。献立が後から来たら弁当も入る", () => {
  const s = fresh({}, "2027-01-06"); L.fillUpTo(s, "2027-01-08");
  assert.equal(autos(s, "2027-01-07"), "bbbbp");
  L.applyMenu(s, { "2027-01-07": M(), "2027-01-08": { off: true } }, null, "2027-01-08");
  assert.equal(autos(s, "2027-01-07"), "bbbbpl");
  assert.equal(autos(s, "2027-01-08"), "bbbb");
});
test("消したものは戻らない", () => {
  const s = fresh(); L.fillUpTo(s, T);
  L.removeEntry(s, T, s.days[T].entries.find((e) => e.auto === "l").id);
  L.chooseProtein(s, T, "none", T); L.chooseBreakfast(s, T, "none", T);
  L.fillUpTo(s, T); L.applyMenu(s, { [T]: M({ e: 300 }) }, null, T);
  assert.equal(s.days[T].entries.length, 0);
});
test("パンの切り替えはパンだけ入れ替わり、翌日も同じパン", () => {
  const s = fresh(); L.fillUpTo(s, T);
  L.removeEntry(s, T, s.days[T].entries.find((e) => e.k === "egg").id);
  L.chooseBreakfast(s, T, "rye", T);
  assert.deepEqual(s.days[T].entries.filter((e) => e.auto === "b").map((e) => e.k), ["rye", "honey", "yogurt"]);
  L.fillUpTo(s, "2026-12-29");
  assert.equal(s.days["2026-12-29"].sets.b, "rye");
  L.chooseBreakfast(s, T, "zen", "2026-12-29"); // 過去の日を直しても「前回」は変わらない
  assert.equal(s.current.b, "rye");
});
test("以前の「今日は休み」の印が残っていても、スイッチで入れられる", () => {
  const s = fresh(); s.days[T] = { sets: {}, entries: [], off: true }; L.fillUpTo(s, T); assert.equal(autos(s, T), "bbbb");
  L.chooseBento(s, T, true); L.chooseProtein(s, T, "gateau", T); L.fillUpTo(s, T); assert.equal(autos(s, T), "bbbblp");
});
test("献立の読み直しは、手で直した弁当を上書きしない", () => {
  const s = fresh(); L.fillUpTo(s, T);
  const b = s.days[T].entries.at(-1);
  L.applyMenu(s, { [T]: M({ e: 320 }) }, null, T); assert.equal(b.nut.e, 618);
  b.edited = true; L.applyMenu(s, { [T]: M({ e: 400 }) }, null, T); assert.equal(b.nut.e, 618);
});
test("献立の年と曜日、読み違いの検出", () => {
  assert.equal(L.resolveDate(1, 6, T), "2027-01-06");
  assert.equal(L.resolveDate(12, 1, T), "2026-12-01");
  assert.equal(L.resolveDate(2, 30, T), null);
  const { rows, rice } = L.menuFromAI({ rice: { kcal: 298, protein: 5.3, fat: 0.8, salt: 0 }, days: [
    { month: 1, day: 6, weekday: "水", main: ["x"], side: [], kcal: 300, protein: 15, fat: 15, salt: 2, fiber_estimate: 4 },
    { month: 1, day: 4, weekday: "月", off: true },
    { month: 1, day: 7, weekday: "木", main: ["x"], kcal: 250, protein: 90, fat: 10, salt: 2 },
    { month: 1, day: 8, weekday: "月", main: ["x"], kcal: 300, protein: 15, fat: 15, salt: 2 },
  ] }, T);
  assert.deepEqual(rows.map((r) => [r.date, r.warn]), [["2027-01-04", ""], ["2027-01-06", ""], ["2027-01-07", "カロリーと成分が合いません"], ["2027-01-08", "曜日が合いません"]]);
  assert.equal(rice.e, 298);
});
test("結果は提出した日だけで平均する", () => {
  const s = fresh({}, "2026-12-26"); L.fillUpTo(s, T);
  L.setDone(s, "2026-12-26", true); L.setDone(s, T, true);
  const r = L.summarize(s, T, 7);
  assert.equal(r.days.length, 7); assert.equal(r.days[0].date, "2026-12-22"); assert.equal(r.count, 2);
  near(r.avg.e, (246 + 366) / 2); assert.equal(r.days[5].t, null);
  L.setDone(s, T, false); assert.equal(L.summarize(s, T, 7).count, 1);
  assert.equal(L.summarize(L.initialState(T), T, 7).avg, null);
  const g = L.pfc(s.goals); near(g.p, 20, 0.1); near(g.f, 30, 0.1); near(g.c, 50, 0.1);
});
test("昼を自分で記録した日に、弁当を重ねない", () => {
  const s = fresh({}); L.fillUpTo(s, T); L.addEntry(s, T, { meal: "l", name: "うどん", nut: { e: 400 } });
  L.applyMenu(s, { [T]: M() }, null, T); assert.equal(autos(s, T), "bbbbp");
  L.chooseBento(s, T, true); assert.equal(s.days[T].sets.l, "bento");
});
test("バーコードの検算", () => {
  for (const c of ["4901234567894", "49123456", "036000291452"]) assert.ok(L.validCode(c), c);
  for (const c of ["4901234567890", "123", "490123456789a", ""]) assert.ok(!L.validCode(c), c);
});
test("成分表示の読み取り結果", () => {
  const raw = { name: "x", basis: "1袋(80g)当たり", basis_grams: 80, kcal: 400, protein: 8, fat: 20, carbs: 47, sugar: -1, fiber: -1, salt: 1.2, sodium_mg: -1, fiber_estimate: 2 };
  const a = L.labelFromAI(raw); assert.deepEqual(a.nut, { e: 400, p: 8, f: 20, c: 47, s: 45, b: 2, n: 1.2 }); assert.equal(a.part, true); assert.equal(a.warn, ""); assert.equal(a.g, 80);
  const b = L.labelFromAI({ ...raw, sugar: 44, salt: -1, sodium_mg: 500, basis_grams: -1 }); near(b.nut.b, 3); near(b.nut.n, 1.27); assert.equal(b.part, false); assert.equal(b.g, undefined);
  assert.match(L.labelFromAI({ ...raw, fat: -1 }).warn, /脂質/); assert.match(L.labelFromAI({ ...raw, fat: 2 }).warn, /合わない/);
  assert.equal(L.labelFromAI({ ...raw, kcal: -1 }), null);
});
test("水分：足す・直す・記録を始める前の日は平均に入れない", () => {
  const s = fresh({}, "2026-12-26"); L.fillUpTo(s, T);
  for (const d of ["2026-12-26", "2026-12-27", T]) L.setDone(s, d, true);
  assert.equal(L.summarize(s, T, 7).avgW, null);
  L.addWater(s, "2026-12-27", 500); L.addWater(s, "2026-12-27", 250);
  assert.equal(L.waterOf(s, "2026-12-27"), 750);
  const r = L.summarize(s, T, 7); assert.deepEqual(r.days.slice(4).map((d) => d.w), [null, 750, 0]); assert.equal(r.avgW, 375);
  assert.ok(L.checkState(L.clone(s)));
  L.setWater(s, "2026-12-27", 300); assert.equal(L.waterOf(s, "2026-12-27"), 300);
  L.setWater(s, "2026-12-27", 0); assert.equal(L.waterStart(s), null);
  s.water = { goal: 1800, bottles: [{ id: "pet", ml: 500 }] }; assert.deepEqual(L.waterConf(s), { goal: 1800, step: 500 }); // 前の版の設定
});
test("イージーファイバーは、前回入れていれば次からプロテインと一緒に入る", () => {
  const s = fresh({}); L.fillUpTo(s, T); assert.equal(autos(s, T), "bbbbp");
  L.chooseFiber(s, T, true, T); assert.equal(autos(s, T), "bbbbpf");
  L.chooseProtein(s, T, "gateau", T); assert.equal(autos(s, T), "bbbbfp"); // 味を変えても残る
  const D = "2026-12-29"; L.fillUpTo(s, D); assert.equal(autos(s, D), "bbbbpf");
  L.chooseProtein(s, D, "none", D); assert.equal(autos(s, D), "bbbb"); L.fillUpTo(s, D); assert.equal(autos(s, D), "bbbb");
  L.chooseProtein(s, D, "gateau", D); assert.equal(autos(s, D), "bbbbpf");
  L.chooseFiber(s, D, false, D); L.fillUpTo(s, "2026-12-30"); assert.equal(autos(s, "2026-12-30"), "bbbbp");
  assert.ok(L.checkState(L.clone(s)));
});
test("目標は達成か未達の2種類", () => {
  const g = L.initialState(T).goals, lv = (k, v) => L.level(L.NUTS.find((n) => n.k === k), v, g[k]);
  assert.deepEqual([lv("e", 1749), lv("e", 1750), lv("p", 90), lv("b", 10)], ["ng", "ok", "ok", "ng"]);
  assert.deepEqual([lv("f", 58.3), lv("f", 58.4), lv("c", 230), lv("s", 200), lv("n", 8.8)], ["ok", "ng", "ng", "ok", "ng"]);
  assert.deepEqual([L.level(L.WATER, 1500, 2000), L.level(L.WATER, 2000, 2000)], ["ng", "ok"]);
});
test("登録済みの月", () => {
  const s = fresh({ "2027-01-06": M(), "2026-12-28": M(), "2027-01-04": { off: true } });
  assert.deepEqual(L.menuMonths(s).map(L.monthLabel), ["12月", "1月"]);
});
test("AIの答えを整える", () => {
  const [a, b] = L.itemsFromAI({ items: [{ name: "親子丼", amount: "1杯", meal: "l", kcal: 700, protein: 30, fat: 18, carbs: 100, fiber: 2, salt: 3 }, { name: "謎", kcal: -5, meal: "zz", carbs: "x" }, { name: "" }] }, "d");
  assert.equal(a.name, "親子丼 1杯"); assert.equal(a.nut.s, 98); assert.equal(b.meal, "d"); assert.equal(b.nut.e, 0);
});
test("モデル選び", () => {
  const g = (name) => ({ name: "models/" + name, supportedGenerationMethods: ["generateContent"] });
  assert.deepEqual(L.rankModels(["gemini-2.5-flash", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-4-flash-lite-preview-01", "gemini-3.8-flash", "gemini-3-pro", "gemini-3.1-flash-image"].map(g)),
    ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-4-flash-lite-preview-01", "gemini-3.8-flash", "gemini-2.5-flash"]);
});
test("バックアップの往復と、壊れたファイルの拒否", () => {
  const s = fresh(); L.fillUpTo(s, T); L.addEntry(s, T, { meal: "d", name: "カレー", nut: { e: 1 }, est: true });
  assert.ok(L.checkState(L.clone(s)));
  assert.equal(L.checkState({ items: [] }), null);
  const bad = L.clone(s); bad.days[T].entries[0].nut.e = "<b>"; assert.equal(L.checkState(bad), null);
});
