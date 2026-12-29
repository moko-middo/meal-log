import test from "node:test";
import assert from "node:assert/strict";
import { reviewDay } from "../review.js";
import { initialState } from "../logic.js";
const { goals: g, rice } = initialState("2026-12-28");
const en = (name, c, n, f = 5, x = {}) => ({ name, r: 1, nut: { e: c * 4 + f * 9 + 40, p: 10, f, c, s: c * 0.95, b: c * 0.05, n }, ...x });
const run = (...e) => reviewDay(e, g, rice).list;

test("超えていなければ何も出さない", () => assert.deepEqual(run(en("おにぎり", 100, 2)), []));
test("減らす量で言い方が変わる", () => {
  assert.match(run(en("牛丼 1杯", 150, 3), en("カレー", 100, 3))[0].text, /「牛丼 1杯」（150\.0g）.*3分の1ほど/);
  assert.match(run(en("パスタ", 70, 4), en("サラダ", 10, 4))[0].text, /半分に/);
  assert.match(run(en("しょうゆラーメン", 70, 6), en("サラダ", 10, 2))[0].text, /汁を残して/);
  assert.doesNotMatch(run(en("汁なしラーメン", 70, 6), en("サラダ", 10, 2))[0].text, /汁を残して/);
  assert.match(run(en("A", 10, 5), en("B", 10, 5))[0].text, /「B」を、どちらも半分/);
  assert.match(run(en("A", 10, 5), en("B", 10, 5), en("C", 10, 5))[0].text, /収まらない/);
});
test("半分にすると本当に目標内になる", () => {
  const a = en("パスタ", 70, 4), b = en("サラダ", 10, 4);
  assert.ok(a.nut.n / 2 + b.nut.n <= g.n);
});
test("弁当はご飯とおかずに分け、プロテインは相手にしない", () => {
  const r = run(en("会社弁当 から揚げ", 95, 2.5, 14, { auto: "l" }), en("丼", 60, 1), en("ゼリー", 60, 0), en("プロテイン", 20, 0, 1, { auto: "p" }));
  assert.match(r[0].title, /^炭水化物 ＋.*・糖質 ＋/); assert.match(r[0].text, /弁当のご飯/); assert.doesNotMatch(JSON.stringify(r), /プロテイン/);
});
test("手で直した弁当は分けない・カロリーの補い方", () => {
  const e = [en("会社弁当 魚", 150, 2, 5, { auto: "l", edited: true }), en("うどん", 100, 1)];
  const r = reviewDay(e, g, rice); assert.match(r.list[0].text, /会社弁当 魚/); assert.match(r.tail, /補えます/);
});
