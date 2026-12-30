// 自作のレシピアプリが公開している一覧（recipes.json）を読み、1人分の栄養を取り出す
import { NUTS } from "./logic.js";

export const RECIPES_URL = "../recipes/recipes.json";
export const CATS = ["主菜", "主食", "副菜", "汁物", "おやつ"];
// ご飯を含まないレシピに添えるご飯（150g）
export const RICE = { name: "ご飯 150g", g: 150, nut: { e: 234, p: 3.8, f: 0.5, c: 55.7, s: 53.4, b: 2.3, n: 0 } };

const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim());

export function parseRecipe({ path, md }) {
  const lines = String(md).replace(/\r\n?/g, "\n").split("\n");
  const name = lines.find((l) => /^# /.test(l))?.slice(2).trim();
  const at = lines.findIndex((l) => /^##\s*栄養/.test(l));
  if (!name || at < 0) return null;
  const end = lines.findIndex((l, i) => i > at && /^##?\s/.test(l));
  const body = lines.slice(at + 1, end < 0 ? undefined : end).map((l) => l.trim()).filter(Boolean);
  const [head, , row] = body.filter((l) => l.startsWith("|")).map(cells);
  if (!head || !row) return null;
  const nut = {};
  for (const { k, label } of NUTS) {
    const v = parseFloat((row[head.findIndex((h) => h.includes(label))] ?? "").normalize("NFKC").replace(/,/g, ""));
    if (Number.isFinite(v) && v >= 0) nut[k] = v;
  }
  if (nut.e == null) return null;
  for (const { k } of NUTS) nut[k] ??= 0;
  const notes = body.filter((l) => !/^([|>]|!\[)/.test(l));
  const note = notes.filter((l) => !l.includes("栄養素は目安です")).join(" ");
  const m = lines.findIndex((l) => /^##\s*材料/.test(l)), mEnd = lines.findIndex((l, i) => i > m && /^##?\s/.test(l));
  const items = m < 0 ? "" : lines.slice(m + 1, mEnd < 0 ? undefined : mEnd).filter((l) => l.trim().startsWith("|")).slice(2)
    .flatMap((l) => cells(l).filter((_, i) => i % 2 === 0)).join(" ");
  return { name: name.slice(0, 100), cat: CATS.find((c) => String(path).startsWith(c)) || CATS[0], nut, note, stale: notes.some((l) => l.includes("栄養素は目安です")), rice: /ご飯は含みません/.test(note), items };
}
export function parseRecipes(json) {
  if (!Array.isArray(json?.files)) throw new Error("レシピの一覧を読めませんでした。");
  return json.files.map(parseRecipe).filter(Boolean);
}
// ひらがな・カタカナ・全角半角のちがいを気にせずさがす
export const fold = (s) => s.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
export function searchRecipes(list, q, cat) {
  const w = fold(q).trim(), hit = list.filter((r) => !cat || r.cat === cat);
  if (!w) return hit;
  const byName = hit.filter((r) => fold(r.name).includes(w)); // 料理名に合うものを先に
  return [...byName, ...hit.filter((r) => !byName.includes(r) && fold(r.items).includes(w))];
}
