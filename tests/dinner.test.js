import test from "node:test";
import assert from "node:assert/strict";
import { suggestDinner, dinnerComment } from "../dinner.js";
import { initialState } from "../logic.js";
const g = initialState("2026-12-28").goals;
const day = (e, p, f, c, n) => ({ e, p, f, c, s: c * 0.95, b: c * 0.05, n });

test("食べ過ぎた日は軽め、食べていない日はしっかり", () => {
  const heavy = suggestDinner(day(1900, 60, 70, 230, 7), g), light = suggestDinner(day(500, 25, 15, 60, 1.5), g);
  for (const m of heavy) assert.ok(m.nut.e >= 150 && m.nut.e <= 330, m.name + m.nut.e);
  for (const m of light) assert.ok(m.nut.e >= 450, m.name + m.nut.e);
});
test("カロリーとたんぱく質に近づけ、脂質は超えない", () => {
  const t = day(1303, 46.7, 31, 208, 8.8), r = suggestDinner(t, g);
  for (const m of r) { assert.ok(t.e + m.nut.e >= g.e * 0.93 && t.e + m.nut.e <= g.e * 1.15, m.name); assert.ok(t.f + m.nut.f <= g.f, m.name); }
  assert.match(dinnerComment(t, g), /447kcal.*たんぱく質.*薄味/);
  console.log(r.map((m) => `${m.name} ${m.nut.e} P${m.nut.p} F${m.nut.f}`).join(" / "));
  const fat = suggestDinner(day(1200, 45, 55, 130, 4), g); for (const m of fat) assert.ok(m.nut.f <= 9, m.name + m.nut.f);
});
test("家・買う・外から1つずつ、次の案は別のもの", () => {
  const t = day(1000, 40, 30, 120, 3), a = suggestDinner(t, g), b = suggestDinner(t, g, 1);
  assert.deepEqual(a.map((m) => m.where), ["家で", "買って", "外で"]); a.forEach((m, i) => assert.notEqual(m.name, b[i].name));
  for (let i = 0; i < 12; i++) for (const m of suggestDinner(t, g, i)) assert.ok(m && Object.values(m.nut).every((v) => v >= 0));
  assert.match(dinnerComment(day(2000, 90, 60, 200, 4), g), /抜かずに/);
});
