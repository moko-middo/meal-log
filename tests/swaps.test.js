import test from "node:test";
import assert from "node:assert/strict";
import { suggestSwaps } from "../swaps.js";
import { initialState } from "../logic.js";
const { goals: g } = initialState("2026-12-28");
const en = (name, f, c, n, x = {}) => ({ name, r: 1, nut: { e: f * 9 + c * 4 + 60, p: 15, f, c, s: c * 0.95, b: 2, n }, ...x });
const base = en("その他", 45, 150, 6);
const at = (name) => suggestSwaps([en(name, 60, 140, 8), base], g)[0]?.at;

test("マックとそば屋で、選べたものを出す", () => {
  const r = suggestSwaps([en("ソーセージマフィン 1個", 21.7, 28, 1.7), en("天ぷらそば 1杯", 15, 70, 3.2), base], g);
  assert.equal(r.length, 2);
  assert.match(r.find((x) => /マック/.test(x.hi)).picks[0].name, /エッグ/);
  assert.match(r.find((x) => /蕎麦/.test(x.hi)).picks[0].name, /そば/);
});
test("超えていない日と、決まった弁当には出さない", () => {
  assert.deepEqual(suggestSwaps([en("天ぷらそば", 15, 70, 3)], g), []);
  assert.deepEqual(suggestSwaps([en("ハンバーグ弁当", 60, 220, 8, { auto: "l" })], g), []);
});
test("名前で店をまちがえない", () => {
  assert.equal(at("焼きそば"), "中華の店");
  assert.equal(at("中華そば"), "ラーメン屋");
  assert.equal(at("カレーうどん"), "うどん屋さん");
  assert.equal(at("カレーパン"), undefined);
  assert.equal(at("天丼"), "天ぷらの店");
  assert.equal(at("ハンバーグ定食"), "ファミレス");
  assert.equal(at("おにぎり 鮭"), undefined);
  assert.equal(at("おでん（練り物） 3個"), undefined);
});
test("超えた成分が増えるものは勧めない", () => {
  assert.deepEqual(suggestSwaps([en("ミニチーズバーガー", 5, 10, 0.5), base, en("X", 20, 80, 3)], g), []);
});
