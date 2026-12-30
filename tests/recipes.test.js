import test from "node:test";
import assert from "node:assert/strict";
import { parseRecipe, parseRecipes, searchRecipes, RICE } from "../recipes.js";
import { addEntry, initialState } from "../logic.js";
import { suggestSwaps } from "../swaps.js";
const md = (extra = "") => `---\n分類: 主食\n---\n\n# キーマカレー\n\n## 材料\n\n| 材料 | 分量 | 材料 | 分量 |\n|--|--|--|--|\n| 合びき肉 | 300g | 玉ねぎ | 1個 |\n\n## 手順\n\n1. 炒める\n\n## 栄養（1人分）\n\n| カロリー | たんぱく質 | 脂質 | 炭水化物 | 糖質 | 食物繊維 | 塩分 |\n|---|---|---|---|---|---|---|\n| 1,324kcal | 17.3g | 21.0g | 15.1g | 12.0g | 3.1g | 2.4g |\n\n${extra}\n## メモ\n\nご飯に合う\n`;
const r = parseRecipe({ path: "主食/キーマカレー.md", md: md("※ 分量が変わったので栄養素は目安です\n\nご飯は含みません（ご飯150gで約234kcal）\n") });

test("1人分の栄養と注意書きを読む", () => {
  assert.deepEqual(r.nut, { e: 1324, p: 17.3, f: 21, c: 15.1, s: 12, b: 3.1, n: 2.4 });
  assert.equal(r.cat, "主食"); assert.equal(r.stale, true); assert.equal(r.rice, true);
  assert.equal(r.note, "ご飯は含みません（ご飯150gで約234kcal）");
  assert.equal(parseRecipe({ path: "主食/a.md", md: md() }).stale, false);
});
test("栄養がないものは出さず、壊れた一覧は断る", () => {
  assert.deepEqual(parseRecipes({ files: [{ path: "主菜/x.md", md: "# x\n\n## 材料\n" }] }), []);
  assert.throws(() => parseRecipes({}));
});
test("ひらがなでも材料でもさがせる", () => {
  for (const q of ["きーま", "玉ねぎ", ""]) assert.equal(searchRecipes([r], q, "").length, 1);
  assert.equal(searchRecipes([r], "", "副菜").length, 0);
  assert.equal(searchRecipes([r], "300g", "").length, 0);
});
test("自分のレシピには、外食の選び方を出さない", () => {
  const s = initialState("2026-12-28"), d = "2026-12-28", e = { meal: "d", name: "カレー", nut: { e: 1500, p: 20, f: 90, c: 260, s: 250, b: 5, n: 9 } };
  addEntry(s, d, e); assert.equal(suggestSwaps(s.days[d].entries, s.goals).length, 1);
  s.days[d].entries = []; addEntry(s, d, { ...e, home: true }); addEntry(s, d, { ...RICE, meal: "d" });
  assert.deepEqual(suggestSwaps(s.days[d].entries, s.goals), []); assert.equal(s.foods["カレー"].home, true);
});
