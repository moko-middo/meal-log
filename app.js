import * as L from "./logic.js";
import { load, save, saveState } from "./store.js";
import * as AI from "./ai.js";
import { suggestDinner, dinnerComment } from "./dinner.js";
import { reviewDay } from "./review.js";
import { suggestSwaps } from "./swaps.js";
import * as R from "./recipes.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const WD = "日月火水木金土";
const today = () => L.ymd(new Date());
const md = (s) => { const d = L.toDate(s); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
const mealLabel = (k) => L.MEALS.find((m) => m.k === k).label;

let view = "day", span = 7, metric = "e", rEnd = null, sel = null; // 結果タブの表示
let state, cfg = null, meta = {}, date = today(), lastToday = today();
let ctx = {};          // 開いているシートの作業用データ
const tabs = "BroadcastChannel" in window ? new BroadcastChannel("meal-log") : null;

/* ---------- 保存 ---------- */
// state.rev は保存のたびに1つ増える番号。アプリを2つ開いていても、互いの記録を消さないために使う
let queue = Promise.resolve();
function persist(redo) {
  state.rev = (state.rev || 0) + 1;
  const snap = L.clone(state);
  queue = queue.then(async () => {
    let ok = await saveState(snap);
    for (let i = 0; !ok && i < 5; i++) {
      // 別の画面が先に保存していた：最新の記録を読み、同じ操作をやり直す
      state = await load("state");
      const rev = state.rev || 0;
      redo?.();
      state.rev = rev + 1;
      ok = await saveState(L.clone(state));
      render();
    }
    if (!ok) throw new Error("conflict");
    tabs?.postMessage("saved");
  }).catch(() => toast("保存できませんでした。アプリを開き直して、もう一度試してください。"));
  return queue;
}
function commit(fn, msg, undo = true) {
  const before = L.clone(state);
  const act = (f, redo) => { const rev = state.rev; f(); state.rev = rev; persist(redo); render(); };
  act(fn, fn);
  if (msg) toast(msg, undo && "元に戻す", () => act(() => { state = L.clone(before); })); // 別の画面が先に保存していたら、戻さずに最新を残す
}
function reload() {
  queue = queue.then(async () => {
    const s = await load("state");
    if (s && (s.rev || 0) >= (state.rev || 0)) { state = s; refresh(); }
  }).catch(() => {});
  return queue;
}
// 日付が変わっていたら今日へ。足りない日を埋める
function refresh() {
  const t = today();
  if (t !== lastToday) { if (date === lastToday) date = t; lastToday = t; }
  const before = JSON.stringify(state.days);
  L.fillUpTo(state, t);
  if (JSON.stringify(state.days) !== before) persist(() => L.fillUpTo(state, today()));
  render();
}

/* ---------- メイン画面 ---------- */
const KIND = { off: "", menuoff: "会社休み", weekend: "", holiday: "祝日", work: "" };
const chip = (act, id, label, on) => `<button type="button" class="chip" data-act="${act}" data-id="${esc(id)}" aria-pressed="${on}">${esc(label)}</button>`;
// 目標の線はいつも同じ位置（目標の1.2倍が右端）。色は棒の位置で決まり、進んだところまで見せる
const gauge = (n, v, g, big = "") => `<div class="gauge ${n.reach ? "reach" : "limit"} ${big}"><i style="clip-path:inset(0 ${100 - (g > 0 ? Math.min(100, (v / g) * (100 / 1.2)) : 0)}% 0 0 round 8px)"></i><u></u></div>`;

function renderTop(t) {
  const g = state.goals, kind = KIND[L.dayKind(state, date)], more = Math.round(t.e) - Math.round(g.e);
  $("top").innerHTML = `<div class="wrap">
    <div class="nav">
      <button type="button" data-act="prev" aria-label="前の日"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
      <button type="button" class="date" data-act="today">${date === today() ? "今日 " : ""}${md(date)}${kind ? ` ${kind}` : ""}</button>
      <button type="button" data-act="next" aria-label="次の日" ${date >= today() ? "disabled" : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>
      <button type="button" data-act="settings">設定</button>
    </div>
    <div class="kcal"><strong>${L.fmt("e", t.e)}</strong><span>/ ${L.fmt("e", g.e)} kcal</span>${L.isDone(state, date) ? '<span class="done">提出済み</span>' : ""}<span class="left">${more >= 0 ? `＋${more}` : `あと ${-more}`}</span></div>
    ${gauge(L.NUTS[0], t.e, g.e, "big")}
    <div class="grid">${L.NUTS.slice(1).map((n) => `<div><div class="t">${n.label}</div><div class="v">${L.fmt(n.k, t[n.k])}<small> / ${L.fmt(n.k, g[n.k])}g</small></div>${gauge(n, t[n.k], g[n.k])}</div>`).join("")}</div></div>`;
}
function itemRow(en) {
  const v = L.scaled(en);
  const sub = [en.r !== 1 && `${Math.round(en.r * 100)}%`, en.note, `P ${L.fmt("p", v.p)}　F ${L.fmt("f", v.f)}　C ${L.fmt("c", v.c)}　塩 ${L.fmt("n", v.n)}`, en.part && "糖質・食物繊維は推定"].filter(Boolean);
  return `<button type="button" class="item" data-act="edit" data-id="${esc(en.id)}"><span class="n">${esc(en.name)}${en.est ? ' <span class="est">推定</span>' : ""}${sub.map((s) => `<small>${esc(s)}</small>`).join("")}</span><span class="k">${L.fmt("e", v.e)} kcal</span></button>`;
}
function render() {
  $("dock").hidden = view !== "day";
  $("tabDay").removeAttribute("aria-current"); $("tabResult").removeAttribute("aria-current");
  $(view === "day" ? "tabDay" : "tabResult").setAttribute("aria-current", "page");
  if (view === "result") renderResult(); else renderDay();
}
function renderDay() {
  const day = state.days[date] || { sets: {}, entries: [] };
  const work = L.isWork(state, date), started = date >= state.start;
  renderTop(L.totals(day.entries));
  let h = "";
  if (backupDue()) h += `<div class="note"><span>1週間以上バックアップしていません。</span><div class="row"><button type="button" class="btn main" data-act="backup">ドライブに保存</button><button type="button" class="btn" data-act="backup-later">あとで</button></div></div>`;
  const ym = date.slice(0, 7), months = L.menuMonths(state);
  if (started && !months.includes(ym)) {
    if (meta.menuLaterOn !== today()) h += `<div class="note"><strong>${L.monthLabel(ym)}の弁当の献立を登録してください</strong><span>献立PDFを一度登録すると、載っている月の分は毎日自動で入ります。登録が遅れても、過ぎた日の分はあとから入ります。${cfg ? "" : "初回だけ、読み取りに使うAIのキーの設定があります。"}</span><div class="row"><button type="button" class="btn main" data-act="pick-file">献立PDFを選ぶ</button><button type="button" class="btn" data-act="menu-later">あとで</button></div></div>`;
  } else if (started && work && !state.menu[date] && !day.sets.l) h += `<div class="note"><span>この日の弁当は、登録した献立に載っていません。食べた場合は「話す」などで入れてください。</span></div>`;
  const wc = L.waterConf(state), w = L.waterOf(state, date);
  h += `<section class="water"><div class="wrow"><button type="button" class="wnum" data-act="water-edit" aria-label="水分 ${w}ml。押すと合計を直せます"><b>水分</b><strong>${w}</strong><small>/ ${wc.goal}ml</small></button><button type="button" class="btn" data-act="water-add">＋${wc.step}ml</button></div>
    ${gauge(L.WATER, w, wc.goal)}</section>`;
  for (const m of L.MEALS) {
    const list = day.entries.filter((e) => e.meal === m.k);
    let chips = "";
    if (m.k === "b") chips = state.breakfasts.map((s) => chip("breakfast", s.id, s.name, day.sets.b === s.id)).join("");
    if (m.k === "s") chips = state.proteins.map((p) => chip("protein", p.id, `プロテイン ${p.name}`, day.sets.p === p.id)).join("") + chip("fiber", "", "イージーファイバー", day.sets.f === "on") + `<button type="button" class="chip" data-act="protein-new">＋味を追加</button>`;
    if (m.k === "l" && L.hasBento(state, date)) chips = chip("bento", "on", "会社弁当", day.sets.l === "bento");
    if (m.k === "d" && !list.length && date === today() && !day.done && new Date().getHours() >= 12) chips = '<button type="button" class="chip" data-act="dinner">夕食どうする？</button>';
    h += `<section class="meal"><h2>${m.label}<span>${L.fmt("e", L.totals(list).e)} kcal</span></h2>${chips ? `<div class="chips">${chips}</div>` : ""}${list.map(itemRow).join("") || (chips ? "" : '<p class="empty">まだ記録がありません</p>')}</section>`;
  }
  if (day.entries.length) h += `<div class="off">${day.done ? `<p class="empty">提出済みです。あとから直した分も、結果に反映されます。</p><div class="row"><button type="button" class="btn main" data-act="show-result">結果を見る</button><button type="button" class="btn" data-act="undone">提出を取り消す</button></div>` : `<button type="button" class="btn main wide" data-act="done">${md(date)}の記録を提出</button>`}</div>`;
  $("main").innerHTML = h;
}

/* ---------- 結果タブ ---------- */
const short = (s) => { const d = L.toDate(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
// 1日の結果を言葉にする
function dayComment(t, w) {
  const g = state.goals, out = [], d = Math.round(t.e) - Math.round(g.e);
  out.push(d >= 0 ? `カロリーは目標に届きました（＋${d}kcal）。` : `カロリーはあと${-d}kcalでした。`);
  const less = L.NUTS.slice(1).filter((n) => n.reach && t[n.k] < g[n.k]).map((n) => `${n.label}はあと${L.fmt(n.k, g[n.k] - t[n.k])}g`);
  out.push(less.length ? `${less.join("、")}です。` : "たんぱく質と食物繊維は目標に届きました。");
  if (w != null) out.push(w >= goalOf("w") ? "水分は目標に届きました。" : `水分はあと${goalOf("w") - w}mlです。`);
  return out.join("");
}
function reviewHtml(d) {
  const { list, tail } = reviewDay(state.days[d].entries, state.goals, state.rice);
  if (!list.length) return "<p>脂質・炭水化物・糖質・塩分は、どれも目標内でした。</p>";
  const swaps = suggestSwaps(state.days[d].entries, state.goals);
  const swapHtml = swaps.length ? `<div class="review swaps"><h3>外で食べるなら、こんな選び方も</h3>${swaps.map((s) => `<div><b>${s.hi}</b><p>「${esc(s.name)}」のかわりに、${s.at}なら</p><ul>${s.picks.map((p) => `<li>${p.name}<small>${p.less}</small></li>`).join("")}</ul><p class="tip">${s.tip}</p></div>`).join("")}<p class="tip">数字はおおよその目安です。</p></div>` : "";
  return `<div class="review"><h3>どうすれば超えずに済んだか</h3>${list.map((x) => `<p><b>${x.title}</b>${esc(x.text)}</p>`).join("")}${tail ? `<p>${tail}</p>` : ""}</div>${swapHtml}`;
}
const goalOf = (k) => (k === "w" ? L.waterConf(state).goal : state.goals[k]);
const cmpRows = (nuts, w) => `<div class="cmp">${(w == null ? L.NUTS : [...L.NUTS, L.WATER]).map((n) => {
  const t = { ...nuts, w }, g = goalOf(n.k);
  return `<span>${n.label}</span>${gauge(n, t[n.k], g)}<span class="num">${L.fmt(n.k, t[n.k])}<small> / ${L.fmt(n.k, g)}${n.unit}</small></span>`;
}).join("")}</div>`;
function renderResult() {
  const end = rEnd || today(), { days, count, avg, avgW } = L.summarize(state, end, span), n = [...L.NUTS, L.WATER].find((x) => x.k === metric), g = state.goals;
  const val = (d) => (metric === "w" ? d.w : d.t?.[metric] ?? null);
  $("top").innerHTML = `<div class="wrap"><div class="nav">
      <button type="button" data-act="r-prev" aria-label="前の期間"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
      <button type="button" class="date" data-act="r-now">${short(days[0].date)}〜${short(end)}</button>
      <button type="button" data-act="r-next" aria-label="次の期間" ${end >= today() ? "disabled" : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button>
      <button type="button" data-act="settings">設定</button></div>
    <div class="kcal">${avg ? `<strong>${L.fmt("e", avg.e)}</strong><span>kcal　1日の平均</span>` : "<span>まだ結果がありません</span>"}<span class="left">提出 ${count}日</span></div>
    <div class="chips" style="padding-block:8px 16px">${chip("r-span", 7, "7日間", span === 7)}${chip("r-span", 30, "30日間", span === 30)}</div></div>`;
  let h = "";
  const picked = days.find((d) => d.date === sel && d.done);
  if (picked) h += `<section class="res"><h2>${md(picked.date)}の結果</h2><p>${dayComment(picked.t, picked.w)}</p>${reviewHtml(picked.date)}${cmpRows(picked.t, picked.w)}<div class="sel"><span></span><button type="button" class="btn" data-act="open-day" data-id="${picked.date}">この日の記録を開く</button></div></section>`;
  if (!count) h += `<p class="empty" style="padding-top:24px">記録の画面の下にある「提出」ボタンを押すと、ここに結果とグラフが出ます。</p>`;
  else {
    const goal = goalOf(metric), max = Math.max(goal, ...days.map((d) => val(d) || 0)) * 1.05 || 1;
    const every = span === 7 ? 1 : 5;
    h += `<section class="res"><h2>毎日の${n.label}（${n.unit}）</h2><div class="chips">${[...L.NUTS, L.WATER].map((x) => chip("r-metric", x.k, x.label, x.k === metric)).join("")}</div>
      <div class="chart"><div class="goal" style="bottom:${(goal / max) * 100}%"></div>${days.map((d) => {
        const v = val(d);
        return `<button type="button" data-act="r-sel" data-id="${d.date}" aria-pressed="${d.date === sel}" ${d.done ? "" : "disabled"} aria-label="${md(d.date)} ${v != null ? L.fmt(metric, v) + n.unit : d.done ? "記録なし" : "未提出"}">${v != null ? `${span === 7 ? `<span>${L.fmt(metric, v)}</span>` : ""}<i class="${L.level(n, v, goal) === "ng" ? (n.reach ? "lo" : "o") : ""}" style="height:${(v / max) * 100}%"></i>` : ""}</button>`;
      }).join("")}</div>
      <div class="axis ${span === 7 ? "" : "m"}" aria-hidden="true">${days.map((d, i) => `<span>${(span - 1 - i) % every ? "" : short(d.date)}</span>`).join("")}</div>
      <p>点線は目標（${L.fmt(metric, goal)}${n.unit}）です。${n.reach ? "濃い緑は目標に届いた日、薄い緑は届かなかった日です。" : "赤は目標を超えた日です。"}棒を押すと、その日の結果が上に出ます。空いている日は未提出${metric === "w" ? "か、水分の記録を始める前" : ""}です。</p></section>
      <section class="res"><h2>1日の平均と目標</h2><p>縦線が目標です。提出した${count}日の平均です。</p>${cmpRows(avg, avgW)}</section>`;
    const r = L.pfc(avg), rg = L.pfc(g);
    if (r && rg) h += `<section class="res"><h2>カロリーの内訳（PFCバランス）</h2><p>縦線が目標の割合です。</p><div class="cmp">${["p", "f", "c"].map((k) => `<span>${L.NUTS.find((x) => x.k === k).label}</span><div class="meter"><i style="width:${r[k]}%"></i><u style="left:${rg[k]}%"></u></div><span class="num">${Math.round(r[k])}%<small> / ${Math.round(rg[k])}%</small></span>`).join("")}</div></section>`;
    h += `<details class="res"><summary>数字の表で見る</summary><div class="tablewrap"><table><tr><th>日付</th>${L.NUTS.map((x) => `<th>${x.label}</th>`).join("")}<th>水分</th></tr>${days.filter((d) => d.done).reverse().map((d) => `<tr><td>${short(d.date)}</td>${L.NUTS.map((x) => `<td>${L.fmt(x.k, d.t[x.k])}</td>`).join("")}<td>${d.w ?? "−"}</td></tr>`).join("")}</table></div></details>`;
  }
  const yet = days.filter((d) => !d.done && d.date < today() && state.days[d.date]?.entries.length);
  if (yet.length) h += `<section class="res"><h2>まだ提出していない日</h2><p>押すと、その日の記録が開きます。</p><div class="chips">${yet.map((d) => chip("open-day", d.date, md(d.date), false)).join("")}</div></section>`;
  $("main").innerHTML = h;
}
function showResult(d) {
  view = "result"; sel = d;
  rEnd = d > L.addDays(today(), -span) ? null : d;
  render(); window.scrollTo(0, 0);
}

/* ---------- トースト・シート ---------- */
let toastTimer;
function toast(msg, action, fn) {
  const t = $("toast");
  t.textContent = "";
  t.append(Object.assign(document.createElement("span"), { textContent: msg }));
  if (action) { const b = Object.assign(document.createElement("button"), { type: "button", textContent: action }); b.onclick = () => { t.classList.remove("on"); fn(); }; t.append(b); }
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), action ? 7000 : 4500);
}
const sheet = $("sheet");
function openSheet(title, html, c = {}) {
  stopVoice(); stopCamera();
  ctx = c;
  $("sheetTitle").textContent = title;
  $("sheetBody").innerHTML = html;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const closeSheet = () => sheet.close();
// close は遅れて届くので、続けて別のシートを開いていたら何もしない
sheet.addEventListener("close", () => { if (sheet.open) return; stopVoice(); stopCamera(); ctx = {}; });
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
function showErr(msg) {
  let p = $("sheetErr");
  if (!p) { p = Object.assign(document.createElement("p"), { id: "sheetErr", className: "err" }); p.setAttribute("role", "alert"); $("sheetBody").append(p); }
  p.textContent = msg;
  p.scrollIntoView({ block: "nearest" });
}

/* ---------- 入力欄 ---------- */
const mealSelect = (id, v) => `<label>食事<select id="${id}">${L.MEALS.map((m) => `<option value="${m.k}" ${m.k === v ? "selected" : ""}>${m.label}</option>`).join("")}</select></label>`;
const show = (v) => (v == null ? "" : String(Math.round(v * 100) / 100));
const fields = (pre, n = {}) => `<div class="fields">${L.NUTS.map((x) => `<label>${x.label}（${x.unit}）<input id="${pre}-${x.k}" inputmode="decimal" autocomplete="off" value="${esc(show(n[x.k]))}"></label>`).join("")}</div>`;
// 数字を読む。空なら null、数字でなければエラー
function readNum(id, label) {
  const s = $(id).value.normalize("NFKC").replace(/,/g, "").trim();
  if (!s) return null;
  const v = Number(s);
  if (!Number.isFinite(v) || v < 0 || v > 10000) { $(id).focus(); throw new Error(`「${label}」は0以上の数字で入れてください。`); }
  return v;
}
function readFields(pre) {
  const n = {};
  for (const x of L.NUTS) n[x.k] = readNum(`${pre}-${x.k}`, x.label);
  if (n.e == null) { $(`${pre}-e`).focus(); throw new Error("カロリーを入れてください。"); }
  if (n.c == null && (n.s != null || n.b != null)) n.c = (n.s || 0) + (n.b || 0);
  if (n.s == null && n.c != null) n.s = Math.max(0, n.c - (n.b || 0));
  for (const x of L.NUTS) n[x.k] ??= 0;
  return n;
}
const readName = (id) => { const v = $(id).value.trim(); if (!v) { $(id).focus(); throw new Error("名前を入れてください。"); } return v.slice(0, 100); };
const defaultMeal = () => (date === today() ? L.mealByHour(new Date().getHours()) : "d");

/* ---------- 1品の追加・編集 ---------- */
function entrySheet({ mode, en, code, info, warn }) {
  const auto = mode === "edit" && ["b", "p", "f"].includes(en.auto);
  openSheet(mode === "edit" ? "記録を直す" : `${md(date)}に記録`, `
    ${info ? `<p>${esc(info)}</p>` : ""}${warn ? `<p class="err">${esc(warn)}</p>` : ""}
    <label>名前<input id="en-name" value="${esc(en.name)}" autocomplete="off"></label>
    ${en.note ? `<p>${esc(en.note)}</p>` : ""}
    ${mealSelect("en-meal", en.meal)}
    <div class="row"><label>食べた量（%）<input id="en-r" inputmode="decimal" value="${esc(show((en.r ?? 1) * 100))}"></label>${en.g ? `<label>重さ（g・ml）<input id="en-g" inputmode="decimal" value="${esc(show((en.r ?? 1) * en.g))}"></label>` : ""}</div>
    <div class="chips" style="padding:0">${[25, 50, 75, 100, 150, 200].map((v) => chip("ratio", v, en.recipe ? (v < 100 ? { 25: "1/4", 50: "半分", 75: "3/4" }[v] : `${v / 100}人分`) : `${v}%`, Math.round((en.r ?? 1) * 100) === v)).join("")}</div>
    ${en.rice ? `<label class="check"><input type="checkbox" id="en-rice"> ${R.RICE.name}（${R.RICE.nut.e}kcal）も一緒に記録</label>` : ""}
    <h3>${en.basis ? `${esc(en.basis)}の成分` : `100%${en.g ? `（${show(en.g)}g）` : ""}のときの成分`}</h3>
    ${en.part ? "<p>食物繊維（と糖質）は表示がないため推定です。</p>" : ""}
    ${fields("en", en.nut)}
    ${auto ? `<label class="check"><input type="checkbox" id="en-default"> 次からもこの内容にする</label>` : ""}
    <div class="sticky">${mode === "edit" ? '<button type="button" class="btn danger" data-act="entry-delete">削除</button>' : ""}<button type="button" class="btn main" data-act="entry-save">${mode === "edit" ? "保存" : "記録"}</button></div>${code ? `<button type="button" class="btn" data-act="cam-label" data-id="${code}">成分表示を撮り直す</button>` : ""}`, { mode, en, code });
  if (!en.name) $("en-name").focus();
}
function saveEntry() {
  const { mode, en, code } = ctx;
  const name = readName("en-name"), meal = $("en-meal").value, pctv = readNum("en-r", "食べた量");
  if (!pctv) throw new Error("食べた量を入れてください。");
  const target = date;
  const nut = readFields("en"), r = pctv / 100;
  if (mode === "new") {
    const rice = $("en-rice")?.checked;
    const same = L.NUTS.every(({ k }) => Math.abs((en.nut[k] || 0) - nut[k]) < 0.006), part = same && en.part;
    commit(() => {
      L.addEntry(state, target, { meal, name, nut, r, est: !!en.est, g: en.g, part, home: en.home });
      if (rice) L.addEntry(state, target, { ...R.RICE, meal, home: true });
      if (code) L.setProduct(state, code, { name, nut, basis: en.basis, g: en.g, part });
    }, `${name}${rice ? "とご飯" : ""} を記録しました`);
  } else {
    const asDefault = $("en-default")?.checked;
    commit(() => {
      const t = L.getDay(state, date).entries.find((x) => x.id === en.id);
      if (!t) return;
      if (JSON.stringify(t.nut) !== JSON.stringify(nut)) delete t.part;
      Object.assign(t, { name, meal, nut, r, edited: true });
      if (!t.auto && Object.hasOwn(state.foods, name)) state.foods[name].nut = { ...nut };
      if (asDefault) {
        const v = L.scaled(t);
        if (t.auto === "b") for (const s of state.breakfasts) for (const it of s.items) if (it.k === t.k) Object.assign(it, { name, nut: { ...v } });
        if (t.auto === "f") state.fiber = { name, nut: { ...v } };
        if (t.auto === "p") { const p = state.proteins.find((x) => x.id === state.days[date].sets.p); if (p) Object.assign(p, { name: name.replace(/^プロテイン\s*/, "") || p.name, nut: { ...v } }); }
      }
    }, "保存しました");
  }
  closeSheet();
}

/* ---------- 夕食の提案 ---------- */
function dinnerSheet(page = 0) {
  const t = L.totals(state.days[date]?.entries || []), list = suggestDinner(t, state.goals, page);
  openSheet("夕食どうする？", `<p style="font-size:16px;color:var(--ink)">${dinnerComment(t, state.goals)}</p>
    <div>${list.map((m, i) => `<button type="button" class="item" data-act="dinner-pick" data-id="${i}"><span class="n"><span class="est">${m.where}</span><br>${esc(m.name)}<small>P ${L.fmt("p", m.nut.p)}　塩 ${L.fmt("n", m.nut.n)}　食べると1日で${Math.round(t.e + m.nut.e)}kcal</small></span><span class="k">約${L.fmt("e", m.nut.e)} kcal</span></button>`).join("")}</div>
    <button type="button" class="btn" data-act="dinner-more">ほかの案</button>
    <p>数字はおおよそです。食べたら、押すと夕食に記録できます。</p>`, { list, page });
}

/* ---------- 履歴 ---------- */
function historySheet() {
  openSheet("履歴から記録", `<div class="chips" style="padding:0" id="htabs"></div><label>さがす<input id="hq" type="search" autocomplete="off"></label><div id="hlist"></div>`);
  const norm = (t) => t.normalize("NFKC").toLowerCase();
  const row = (act, id, name, sub, e) => `<div class="row" style="align-items:center;gap:0"><button type="button" class="item" data-act="${act}-pick" data-id="${esc(id)}"><span class="n">${esc(name)}${sub}</span><span class="k">${L.fmt("e", e || 0)} kcal</span></button><button type="button" class="x" style="flex:none" data-act="${act}-delete" data-id="${esc(id)}" aria-label="${esc(name)}を消す">消す</button></div>`;
  const draw = () => {
    const q = norm($("hq").value).trim(), products = Object.entries(state.products || {}), codes = ctx.tab === "codes";
    $("htabs").innerHTML = chip("history-tab", "foods", "記録したもの", !codes) + chip("history-tab", "codes", `バーコード登録（${products.length}）`, codes);
    const rows = codes
      ? products.filter(([c, p]) => norm(p.name).includes(q) || c.includes(q)).sort((a, b) => a[1].name.localeCompare(b[1].name, "ja"))
        .map(([c, p]) => row("product", c, p.name, `<small>${esc([p.basis, `番号 ${c}`].filter(Boolean).join("　"))}</small>`, p.nut.e))
      : Object.entries(state.foods).filter(([n]) => norm(n).includes(q)).sort((a, b) => b[1].last - a[1].last)
        .map(([n, f]) => row("history", n, n, f.est ? ' <span class="est">推定</span>' : "", f.nut.e));
    $("hlist").innerHTML = rows.slice(0, 200).join("")
      || `<p class="empty">${q ? "見つかりませんでした。" : codes ? "「撮る」でバーコードを写して記録した商品が、ここに並びます。" : "一度記録したものが、ここに並びます。"}</p>`;
  };
  $("hq").addEventListener("input", draw);
  ctx.draw = draw; ctx.tab = "foods";
  draw();
}

/* ---------- 自分のレシピ ---------- */
function recipeSheet() {
  openSheet("レシピから記録", `<label>さがす（料理名・材料）<input id="rq" type="search" autocomplete="off"></label><div class="chips" style="padding:0" id="rtabs"></div><div id="rlist"><p class="empty">レシピを読み込んでいます…</p></div>`);
  const c = ctx;
  let failed = false;
  c.cat = "";
  c.draw = () => {
    if (ctx !== c) return; // 読み込み中に別のシートへ移った
    $("rtabs").innerHTML = ["", ...R.CATS].map((k) => chip("recipe-cat", k, k || "全部", k === c.cat)).join("");
    if (!c.all) { if (failed) $("rlist").innerHTML = '<p class="empty">レシピを読み込めませんでした。電波のあるところで、もう一度開いてください。</p>'; return; }
    c.list = R.searchRecipes(c.all, $("rq").value, c.cat);
    $("rlist").innerHTML = c.list.map((r, i) => `<button type="button" class="item" data-act="recipe-pick" data-id="${i}"><span class="n">${esc(r.name)}${r.stale ? ' <span class="est">目安</span>' : ""}${r.rice ? "<small>ご飯は別</small>" : ""}</span><span class="k">${L.fmt("e", r.nut.e)} kcal</span></button>`).join("") || '<p class="empty">見つかりませんでした。</p>';
  };
  $("rq").addEventListener("input", c.draw);
  c.draw();
  // 前に読んだものをすぐ出して、新しい一覧が届いたら入れ替える
  const fresh = fetch(R.RECIPES_URL).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(R.parseRecipes);
  load("recipes").then((old) => { if (old && !c.all) { c.all = old; c.draw(); } }).catch(() => {});
  fresh.then((list) => { c.all = list; c.draw(); return save("recipes", list); }).catch(() => { failed = true; c.draw(); });
}

/* ---------- 話して記録 ---------- */
let rec = null;
function stopVoice() { const r = rec; rec = null; try { r?.abort(); } catch { /* 停止済み */ } }
function voice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (rec) { rec.stop(); return; }
  if (!SR) { $("say")?.focus(); showErr("このブラウザでは音声入力を使えません。キーボードのマイクで話してください。"); return; }
  const btn = $("mic"), box = $("say"), base = box.value.trim() ? box.value.trim() + "、" : "";
  const r = rec = new SR();
  r.lang = "ja-JP"; r.interimResults = true; r.continuous = false;
  r.onresult = (e) => {
    if (rec !== r) return;
    // Android では途中結果が積み重なって届くことがあるので、重なりをまとめる
    let out = "";
    for (const x of e.results) { const t = x[0].transcript; out = t.startsWith(out) ? t : out + t; }
    box.value = base + out;
  };
  r.onerror = (e) => {
    if (rec !== r || e.error === "aborted") return;
    showErr(e.error === "not-allowed" ? "マイクが許可されていません。Chromeのサイト設定でマイクを許可するか、文字で入れてください。" : e.error === "no-speech" ? "声が聞き取れませんでした。もう一度押して話してください。" : "音声入力が使えませんでした。文字で入れてください。");
  };
  r.onend = () => { if (rec === r) rec = null; if (btn.isConnected) { btn.classList.remove("listening"); btn.textContent = "続けて話す"; } };
  if ($("sheetErr")) $("sheetErr").textContent = "";
  try { r.start(); btn.classList.add("listening"); btn.textContent = "聞いています（押すと終わり）"; } catch { rec = null; }
}
function aiSheet() {
  if (!cfg) { keySheet("話して記録するには、AIのキーが必要です。"); return; }
  openSheet(`${md(date)}に話して記録`, `
    <label>食べたもの<textarea id="say" placeholder="例：昼に親子丼と味噌汁、おやつにバナナ1本"></textarea></label>
    <button type="button" class="btn" id="mic" data-act="mic">話す</button>
    <button type="button" class="btn main" data-act="estimate">成分を推定する</button>`);
  voice();
}
// モデルの提供が終わっていたら、一覧を取り直して一度だけやり直す
async function withModels(fn) {
  try { return await fn(cfg); } catch (e) {
    if (e.status !== 404) throw e;
    cfg = { ...cfg, models: await AI.listModels(cfg.key), at: Date.now() };
    await save("cfg", cfg);
    return fn(cfg);
  }
}
async function runEstimate(btn) {
  const text = $("say").value.trim().slice(0, 1000), my = ctx, target = date;
  if (!text) throw new Error("食べたものを話すか、入力してください。");
  stopVoice();
  btn.disabled = true; btn.textContent = "推定しています…";
  try {
    const items = L.itemsFromAI(await withModels((c) => AI.estimate(c, text)), defaultMeal());
    if (ctx !== my) return;
    if (!items.length) throw new Error("食べ物を読み取れませんでした。言い方を変えて試してください。");
    draftSheet(items, target);
  } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = "成分を推定する"; } }
}
function draftSheet(items, target) {
  openSheet(`${md(target)}の推定結果`, `<p>AIの推定値です。違うところは直してから記録してください。</p>
    ${items.map((it, i) => `<div class="draft" id="dr${i}"><label>名前<input id="d${i}-name" value="${esc(it.name)}"></label>${mealSelect(`d${i}-meal`, it.meal)}${fields(`d${i}`, it.nut)}<button type="button" class="btn danger" data-act="draft-remove" data-id="${i}">これは記録しない</button></div>`).join("")}
    <div class="sticky"><button type="button" class="btn main" data-act="draft-save">記録する</button></div>`, { n: items.length, target });
}
function saveDraft() {
  const out = [];
  for (let i = 0; i < ctx.n; i++) if ($(`dr${i}`)) out.push({ name: readName(`d${i}-name`), meal: $(`d${i}-meal`).value, nut: readFields(`d${i}`), est: true });
  if (!out.length) { closeSheet(); return; }
  const target = ctx.target;
  commit(() => out.forEach((o) => L.addEntry(state, target, o)), `${out.length}品を記録しました`);
  closeSheet();
}

/* ---------- 撮って記録（バーコード・成分表示） ---------- */
let stream = null, scanTimer = 0;
function stopCamera() { clearTimeout(scanTimer); stream?.getTracks().forEach((t) => t.stop()); stream = null; }
async function startCamera(my) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("このブラウザではカメラを使えません。");
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
  } catch (e) {
    throw new Error(e.name === "NotAllowedError" ? "カメラが許可されていません。Chromeのサイト設定でカメラを許可してください。" : "カメラを開けませんでした。ほかのアプリがカメラを使っていないか確認してください。");
  }
  if (ctx !== my || !sheet.open) { s.getTracks().forEach((t) => t.stop()); return null; }
  stopCamera(); stream = s;
  const v = $("camv");
  v.srcObject = s;
  await v.play().catch(() => {});
  return ctx === my ? v : null;
}
async function barcodeDetector() {
  try {
    const all = await BarcodeDetector.getSupportedFormats(), formats = ["ean_13", "ean_8", "upc_a"].filter((f) => all.includes(f));
    return formats.includes("ean_13") ? new BarcodeDetector({ formats }) : null;
  } catch { return null; }
}
async function scanSheet() {
  openSheet("撮って記録", `<div class="cam"><video id="camv" muted playsinline></video></div>
    <p id="scanMsg">商品のバーコードを枠の中に写してください。</p>
    <button type="button" class="btn main" data-act="cam-label">バーコードなしで成分表示を撮る</button>
    <details><summary>バーコードの番号を手で入れる</summary><div class="row" style="align-items:end"><label>番号<input id="code" inputmode="numeric" autocomplete="off"></label><button type="button" class="btn" data-act="code-ok">さがす</button></div></details>`, { scan: true });
  const my = ctx, det = await barcodeDetector();
  if (ctx !== my) return;
  if (!det) { $("scanMsg").textContent = "このブラウザではバーコードを読み取れません。番号を手で入れるか、成分表示を撮ってください。"; return; }
  const v = await startCamera(my);
  if (!v) return;
  let last = "";
  const tick = async () => {
    if (ctx !== my || !stream) return;
    const code = (await det.detect(v).catch(() => [])).map((x) => x.rawValue).find(L.validCode);
    if (ctx !== my) return;
    // 2回続けて同じ番号なら確定
    if (code && code === last) { navigator.vibrate?.(60); gotCode(code); return; }
    last = code || "";
    scanTimer = setTimeout(tick, 150);
  };
  tick();
}
function gotCode(code) {
  const p = L.getProduct(state, code);
  if (p) { entrySheet({ mode: "new", code, en: { ...p, meal: defaultMeal(), r: 1 }, info: "登録済みの商品です。" }); return; }
  if (cfg) { labelSheet({ code, msg: "初めての商品です。続けて、栄養成分表示を撮ってください。次からはバーコードだけで出ます。" }); return; }
  entrySheet({ mode: "new", code, en: { name: "", meal: defaultMeal(), nut: {}, r: 1 }, info: "初めての商品です。成分を入れると、次からはバーコードだけで出ます。AIのキーを設定すると、撮るだけで読み取れます。" });
}
// code: ひもづけるバーコード、protein: プロテインの味の追加から来たとき
async function labelSheet({ code, protein, msg }) {
  if (!cfg) { keySheet("成分表示の読み取りには、AIのキーが必要です。"); return; }
  openSheet("成分表示を撮る", `<p>${esc(msg || "栄養成分表示が枠いっぱいに、はっきり写るようにしてください。")}</p>
    <div class="cam label"><video id="camv" muted playsinline></video></div>
    <button type="button" class="btn main" id="shot" data-act="shot" disabled>撮る</button>
    <button type="button" class="btn" data-act="pick-photo">カメラアプリの写真を使う</button>
    ${protein ? "" : '<button type="button" class="btn" data-act="label-manual">手で入力する</button>'}`, { code, protein });
  if (await startCamera(ctx)) $("shot").disabled = false;
}
function toJpeg(src, w, h) {
  const k = Math.min(1, 2000 / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.88).split(",")[1];
}
async function photoPicked(file) {
  const { code, protein } = ctx;
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("写真を開けませんでした。"); }
  await readLabel(toJpeg(img, img.width, img.height), { code, protein });
}
async function readLabel(jpeg, from) {
  openSheet("成分表示を読み取っています", "<p>数秒かかります。この画面のまま待ってください。</p>", { ...from, jpeg });
  const my = ctx;
  let r, err;
  try { r = L.labelFromAI(await withModels((c) => AI.readLabel(c, jpeg))); if (!r) err = "成分表示を読み取れませんでした。明るい所で、近づけて撮り直してください。"; } catch (e) { err = e.message; }
  if (ctx !== my) return;
  if (err) {
    openSheet("読み取れませんでした", `<p class="err">${esc(err)}</p><button type="button" class="btn main" data-act="label-again">撮り直す</button><button type="button" class="btn" data-act="label-retry">同じ写真でもう一度</button>${from.protein ? "" : '<button type="button" class="btn" data-act="label-manual">手で入力する</button>'}`, { ...from, jpeg });
    return;
  }
  if (from.protein) {
    // プロテインは1食30gでそろえる
    const k = r.g ? 30 / r.g : 1, nut = Object.fromEntries(L.NUTS.map((n) => [n.k, r.nut[n.k] * k]));
    proteinSheet(null, { name: r.name, nut }, [r.g ? (r.g !== 30 && `${show(r.g)}gあたりの表示を、30g分に直しました。`) : `「${r.basis || "単位不明"}」の数字です。1食30g分か確認してください。`, r.warn].filter(Boolean).join(""));
    return;
  }
  entrySheet({ mode: "new", code: from.code, en: { ...r, meal: defaultMeal(), r: 1 }, info: "読み取った数字を、表示と見比べてください。", warn: r.warn });
}

/* ---------- プロテインの味 ---------- */
function proteinSheet(p, read, warn) {
  const v = p || read;
  openSheet(p ? "プロテインを直す" : "プロテインの味を追加", `
    <label>味の名前<input id="pr-name" value="${esc(v?.name)}" autocomplete="off"></label>
    ${p ? "" : '<button type="button" class="btn" data-act="protein-photo">袋の成分表示を撮って読み取る</button>'}${warn ? `<p class="err">${esc(warn)}</p>` : ""}
    <p>袋の成分表示から、1食30g分の数字を入れてください。</p>${fields("pr", v?.nut)}
    <div class="sticky">${p && state.proteins.length > 1 ? '<button type="button" class="btn danger" data-act="protein-delete">削除</button>' : ""}<button type="button" class="btn main" data-act="protein-save">${p ? "保存" : "追加して、この日に入れる"}</button></div>`, { p });
}
function saveProtein() {
  const name = readName("pr-name"), nut = readFields("pr"), id = ctx.p?.id;
  commit(() => {
    if (id) Object.assign(state.proteins.find((x) => x.id === id), { name, nut });
    else { const n = { id: L.uid(), name, nut }; state.proteins.push(n); L.chooseProtein(state, date, n.id, today()); }
  }, id ? "保存しました。次の記録から使います" : `${name} を追加しました`);
  closeSheet();
}

/* ---------- 設定 ---------- */
function settingsSheet() {
  const months = L.menuMonths(state).slice(-3).map(L.monthLabel).join("・");
  openSheet("設定", `
    <h3>会社弁当の献立</h3>
    <p>${months ? `登録済み：${months}。` : "まだ登録していません。"}登録した月は毎日自動で入ります。次の登録が必要な月になったら、最初の画面でお知らせします。</p>
    <button type="button" class="btn" data-act="pick-file">献立PDFを選ぶ</button>
    <h3>バックアップ</h3>
    <p>${meta.backupAt ? `最後の保存：${new Date(meta.backupAt).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" })}` : "まだ保存していません。"}　共有メニューで「ドライブ」を選んでください。</p>
    <div class="row"><button type="button" class="btn main" data-act="backup">ドライブに保存</button><button type="button" class="btn" data-act="pick-backup">ファイルから復元</button></div>
    <h3>AI（Gemini）</h3>
    <p>${cfg ? `設定済みです。使うモデル：${esc(cfg.models[0])}` : "話して記録、献立PDFの読み取りに使います。"}</p>
    <button type="button" class="btn" data-act="key">${cfg ? "キーを変える・消す" : "キーを設定する"}</button>
    <h3>プロテインの味</h3>
    <div class="chips" style="padding:0">${state.proteins.map((p) => `<button type="button" class="chip" data-act="protein-edit" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join("")}</div>
    <h3>1日の目標</h3>${fields("go", state.goals)}
    <h3>水分</h3><p>ボトルで飲んだ水とお茶だけを数えます。</p>
    <div class="fields"><label>1日の目標（ml）<input id="wa-goal" inputmode="numeric" value="${L.waterConf(state).goal}"></label><label>1回に足す量（ml）<input id="wa-step" inputmode="numeric" value="${L.waterConf(state).step}"></label></div>
    <h3>弁当のご飯</h3><p>おかずに足す値です。食物繊維は推定です。</p>
    <div class="fields">${[["e", "カロリー（kcal）"], ["p", "たんぱく質（g）"], ["f", "脂質（g）"], ["b", "食物繊維（g）"], ["n", "塩分（g）"]].map(([k, l]) => `<label>${l}<input id="ri-${k}" inputmode="decimal" value="${esc(show(state.rice[k]))}"></label>`).join("")}</div>
    <div class="sticky"><button type="button" class="btn main" data-act="settings-save">設定を保存</button></div>`);
}
function saveSettings() {
  const goals = readFields("go"), rice = {};
  for (const k of ["e", "p", "f", "b", "n"]) rice[k] = readNum(`ri-${k}`, "弁当のご飯") ?? 0;
  const goal = Math.round(readNum("wa-goal", "水分の目標") || 0), step = Math.round(readNum("wa-step", "1回に足す量") || 0);
  if (!goal || !step) throw new Error("水分の目標と、1回に足す量を入れてください。");
  commit(() => { state.goals = goals; state.rice = rice; state.water = { goal, step }; }, "保存しました");
  closeSheet();
}
function keySheet(msg) {
  openSheet("AIのキー", `${msg ? `<p>${esc(msg)}</p>` : ""}
    <ol><li><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a> を開いてログインする</li><li>「APIキーを作成」を押し、<b>新しいプロジェクト</b>を作って選ぶ（ほかのアプリと無料枠を分けるため）</li><li>できたキーをコピーして、下に貼る</li></ol>
    <label>APIキー<input id="key" type="password" autocomplete="off" spellcheck="false"></label>
    <p>キーはこの端末の中だけに保存し、バックアップには入れません。無料枠では、話した内容や献立PDFがGoogleの改善に使われることがあります。</p>
    <div class="sticky">${cfg ? '<button type="button" class="btn danger" data-act="key-delete">キーを消す</button>' : ""}<button type="button" class="btn main" data-act="key-save">確認して保存</button></div>`);
}
async function saveKey(btn) {
  const key = $("key").value.trim();
  if (!/^[\x21-\x7e]{20,200}$/.test(key)) throw new Error("キーを貼り付けてください。");
  btn.disabled = true; btn.textContent = "確認しています…";
  try {
    const models = await AI.listModels(key);
    cfg = { key, models, at: Date.now() };
    await save("cfg", cfg);
    closeSheet();
    toast("AIを使えるようになりました");
    const f = await load("pendingPdf"); // キー設定の前に選んだ献立PDF
    if (f) { await save("pendingPdf", undefined); await handleFile(f); }
  } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = "確認して保存"; } }
}

/* ---------- 献立・復元ファイル ---------- */
async function handleFile(file) {
  try {
    if (file.size > 30e6) throw new Error("ファイルが大きすぎます（30MBまで）。");
    if ((await file.slice(0, 1024).text()).includes("%PDF-")) { await readPdf(file); return; }
    let raw;
    try { raw = JSON.parse(await file.text()); } catch { throw new Error("読み込めるファイルではありません。献立PDFか、このアプリのファイルを選んでください。"); }
    if (raw?.type === "meal-log-menu") { menuSheet(L.menuFromFile(raw)); return; }
    const ok = L.checkState(raw);
    if (!ok) throw new Error("このアプリのバックアップではないか、壊れています。");
    openSheet("バックアップから復元", `<p>${Object.keys(ok.days).length}日分の記録があります。今の記録は、このバックアップの内容に置き換わります。</p><div class="sticky"><button type="button" class="btn main" data-act="restore">置き換える</button></div>`, { restore: ok });
  } catch (e) { openSheet("読み込めませんでした", ""); showErr(e.message); }
}
async function readPdf(file) {
  if (!cfg) {
    // キーを取りに行く間にアプリが閉じられてもいいように、端末に残しておく
    await save("pendingPdf", new Blob([await file.arrayBuffer()], { type: "application/pdf" }));
    keySheet("献立PDFを読み取るには、AIのキーが必要です。設定すると、選んだPDFを続けて読み取ります。");
    return;
  }
  openSheet("献立を読み取っています", `<p>1〜2分かかることがあります。この画面のまま待ってください。</p>`);
  const my = ctx;
  const b64 = await new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = () => ng(new Error("ファイルを開けませんでした。")); r.readAsDataURL(file); });
  try {
    const res = L.menuFromAI(await withModels((c) => AI.readMenu(c, b64)), today());
    if (ctx === my) menuSheet(res);
  } catch (e) { if (ctx === my) throw e; }
}
function menuSheet({ rows, rice }) {
  if (!rows.length) throw new Error("献立を見つけられませんでした。");
  const bad = rows.filter((r) => r.warn).length;
  openSheet("献立の確認", `<p>おかずだけの数字です。ご飯${rice ? `（${rice.e}kcal）` : ""}は自動で足します。${bad ? "" : "数字がおかしい日は見つかりませんでした。"}</p>
    ${bad ? `<p class="err">${bad}日分、確認が必要です。</p>` : ""}
    ${rows.map(({ date: d, m, warn }, i) => `<div class="day ${warn ? "warn" : ""}"><b><span>${md(d)}</span>${m.off ? "<span>休み</span>" : ""}</b>${m.off ? "" : `<div>${esc(m.main.join("・"))}</div><div class="fields">${[["e", "kcal"], ["p", "たんぱく"], ["f", "脂質"], ["n", "塩分"]].map(([k, l]) => `<label>${l}<input id="m${i}-${k}" inputmode="decimal" value="${esc(show(m[k]))}"></label>`).join("")}</div>`}${warn ? `<span class="err">${esc(warn)}</span>` : ""}</div>`).join("")}
    <div class="sticky"><button type="button" class="btn main" data-act="menu-save">${rows.length}日分を保存</button></div>`, { rows, rice });
}
function saveMenu() {
  const days = {};
  ctx.rows.forEach(({ date: d, m }, i) => {
    if (m.off) { days[d] = m; return; }
    const n = {};
    for (const k of ["e", "p", "f", "n"]) { n[k] = readNum(`m${i}-${k}`, `${md(d)}の数字`); if (n[k] == null) { $(`m${i}-${k}`).focus(); throw new Error(`${md(d)}の数字を入れてください。`); } }
    days[d] = { ...m, ...n };
  });
  const rice = ctx.rice;
  commit(() => L.applyMenu(state, days, rice, today()), `${[...new Set(Object.keys(days).map((d) => L.monthLabel(d.slice(0, 7))))].join("・")}の献立を登録しました`);
  closeSheet();
}

/* ---------- バックアップ ---------- */
const DAY = 86400000;
const backupDue = () => Date.now() - (meta.backupAt || L.toDate(state.start).getTime()) > 7 * DAY && meta.laterOn !== today();
async function backup() {
  const now = new Date(), p = (n) => String(n).padStart(2, "0");
  const name = `meal-log-backup-${L.ymd(now)}-${p(now.getHours())}${p(now.getMinutes())}.txt`;
  const file = new File([JSON.stringify(state)], name, { type: "text/plain" });
  const title = document.title;
  try {
    if (navigator.canShare?.({ files: [file] })) {
      document.title = name; // ドライブでのファイル名になる
      await navigator.share({ files: [file], title: name });
    } else {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: name });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    meta.backupAt = Date.now(); await save("meta", meta); render(); closeSheet();
    toast("バックアップを書き出しました");
  } catch (e) { if (e.name !== "AbortError") toast("共有できませんでした。もう一度試してください。"); } finally { document.title = title; }
}

/* ---------- 操作 ---------- */
const find = (id) => state.days[date]?.entries.find((e) => e.id === id);
let picking = false; // ファイルを選んでいる間は、更新による読み直しをしない
const pick = (id) => { picking = true; $(id).click(); };
const go = (d) => { view = "day"; date = d; render(); window.scrollTo(0, 0); };
const ACT = {
  prev: () => go(L.addDays(date, -1)),
  next: () => { if (date < today()) go(L.addDays(date, 1)); },
  today: () => go(today()),
  settings: settingsSheet,
  "tab-day": () => { view = "day"; render(); window.scrollTo(0, 0); },
  "tab-result": () => { view = "result"; render(); window.scrollTo(0, 0); },
  done: () => { const d = date; commit(() => L.setDone(state, d, true), `${md(d)}の記録を提出しました`, false); showResult(d); },
  undone: () => commit(() => L.setDone(state, date, false), "提出を取り消しました"),
  "show-result": () => showResult(date), "open-day": (d) => go(d),
  "r-prev": () => { rEnd = L.addDays(rEnd || today(), -span); render(); },
  "r-next": () => { const e = L.addDays(rEnd || today(), span); rEnd = e >= today() ? null : e; render(); },
  "r-now": () => { rEnd = null; render(); },
  "r-span": (v) => { span = Number(v); render(); }, "r-metric": (k) => { metric = k; render(); },
  "r-sel": (d) => { sel = sel === d ? null : d; render(); },
  "add-ai": aiSheet, "add-history": historySheet, "add-recipe": recipeSheet,
  "recipe-cat": (k) => { ctx.cat = k; ctx.draw(); },
  "recipe-pick": (i) => { const x = ctx.list[i]; entrySheet({ mode: "new", en: { name: x.name, meal: defaultMeal(), nut: x.nut, r: 1, est: x.stale, note: [x.note, x.stale ? "分量を変えたあと計算し直していないので、栄養は目安です。" : ""].filter(Boolean).join(" "), basis: "1人分", recipe: true, rice: x.rice, home: true } }); },
  "add-manual": () => entrySheet({ mode: "new", en: { name: "", meal: defaultMeal(), nut: {}, r: 1 } }),
  edit: (id) => { const en = find(id); if (en) entrySheet({ mode: "edit", en }); },
  // 選ばれているボタンをもう一度押すと「なし」
  breakfast: (id) => { const off = state.days[date]?.sets.b === id; commit(() => L.chooseBreakfast(state, date, off ? "none" : id, today()), off ? "朝食を消しました" : ""); },
  protein: (id) => { const off = state.days[date]?.sets.p === id; commit(() => L.chooseProtein(state, date, off ? "none" : id, today()), off ? "プロテインを消しました" : ""); },
  "water-add": () => { const { step } = L.waterConf(state); commit(() => L.addWater(state, date, step), `水分を${step}ml足しました`); },
  "water-edit": () => {
    openSheet(`${md(date)}の水分`, `<label>この日の合計（ml）<input id="wa-total" inputmode="numeric" value="${L.waterOf(state, date)}"></label>
      <div class="chips" style="padding:0">${[-500, -250, 250, 500].map((v) => `<button type="button" class="chip" data-act="water-step" data-id="${v}">${v > 0 ? "＋" : "−"}${Math.abs(v)}</button>`).join("")}</div>
      <div class="sticky"><button type="button" class="btn main" data-act="water-save">保存</button></div>`);
  },
  "water-step": (v) => { $("wa-total").value = Math.max(0, (readNum("wa-total", "合計") || 0) + Number(v)); },
  "water-save": () => { const ml = Math.round(readNum("wa-total", "合計") || 0); commit(() => L.setWater(state, date, ml), `水分を${ml}mlにしました`); closeSheet(); },
  fiber: () => { const on = state.days[date]?.sets.f !== "on"; commit(() => L.chooseFiber(state, date, on, today()), on ? "" : "イージーファイバーを消しました"); },
  bento: () => { const off = state.days[date]?.sets.l === "bento"; commit(() => L.chooseBento(state, date, !off), off ? "弁当を消しました" : ""); },
  ratio: (id, b) => { $("en-r").value = id; if ($("en-g")) $("en-g").value = show((id / 100) * ctx.en.g); for (const c of b.parentElement.children) c.setAttribute("aria-pressed", c === b); },
  "entry-save": saveEntry,
  "entry-delete": () => { const { en } = ctx; commit(() => L.removeEntry(state, date, en.id), `${en.name} を消しました`); closeSheet(); },
  "history-pick": (n) => { const f = state.foods[n]; entrySheet({ mode: "new", en: { ...f, name: n, meal: defaultMeal(), r: 1 } }); },
  "history-tab": (t) => { ctx.tab = t; ctx.draw(); },
  "product-pick": (c) => entrySheet({ mode: "new", code: c, en: { ...L.getProduct(state, c), meal: defaultMeal(), r: 1 }, info: "登録済みの商品です。直して記録すると、登録の内容も変わります。" }),
  "product-delete": (c, b) => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "本当に消す"; return; }
    commit(() => { delete state.products?.[c]; }); ctx.draw();
  },
  "history-delete": (n) => { commit(() => { delete state.foods[n]; }); ctx.draw(); },
  dinner: () => dinnerSheet(), "dinner-more": () => dinnerSheet(ctx.page + 1),
  "dinner-pick": (i) => { const m = ctx.list[i]; entrySheet({ mode: "new", en: { name: m.name, meal: "d", nut: m.nut, r: 1, est: true } }); },
  "add-camera": scanSheet,
  "cam-label": (code) => labelSheet({ code }),
  "code-ok": () => { const c = $("code").value.normalize("NFKC").replace(/\D/g, ""); if (!L.validCode(c)) throw new Error("番号が違うようです。バーコードの下の数字を全部入れてください。"); gotCode(c); },
  shot: async () => { const v = $("camv"); if (!v.videoWidth) throw new Error("カメラの準備中です。もう一度押してください。"); const { code, protein } = ctx; await readLabel(toJpeg(v, v.videoWidth, v.videoHeight), { code, protein }); },
  "pick-photo": () => pick("photoFile"),
  "label-again": () => labelSheet({ code: ctx.code, protein: ctx.protein }),
  "label-retry": () => readLabel(ctx.jpeg, { code: ctx.code, protein: ctx.protein }),
  "label-manual": () => entrySheet({ mode: "new", code: ctx.code, en: { name: "", meal: defaultMeal(), nut: {}, r: 1 } }),
  "protein-photo": () => labelSheet({ protein: true, msg: "プロテインの袋の栄養成分表示を撮ってください。" }),
  mic: voice, estimate: (_, b) => runEstimate(b),
  "draft-remove": (i) => $(`dr${i}`).remove(), "draft-save": saveDraft,
  "protein-new": () => proteinSheet(), "protein-edit": (id) => proteinSheet(state.proteins.find((p) => p.id === id)),
  "protein-save": saveProtein,
  "protein-delete": () => { const { p } = ctx; commit(() => { state.proteins = state.proteins.filter((x) => x.id !== p.id); if (state.current.p === p.id) state.current.p = state.proteins[0].id; }, `${p.name} を消しました`); closeSheet(); },
  "settings-save": saveSettings,
  key: () => keySheet(), "key-save": (_, b) => saveKey(b),
  "key-delete": async () => { cfg = null; await save("cfg", undefined); closeSheet(); toast("キーを消しました"); },
  "pick-file": () => pick("file"), "pick-backup": () => pick("restoreFile"),
  "menu-later": async () => { meta.menuLaterOn = today(); render(); await save("meta", meta); },
  "menu-save": saveMenu,
  restore: () => { const s = ctx.restore; commit(() => { state = L.clone(s); L.fillUpTo(state, today()); }, "復元しました"); closeSheet(); },
  backup, "backup-later": async () => { meta.laterOn = today(); render(); await save("meta", meta); },
};
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || !state) return;
  try { await ACT[b.dataset.act]?.(b.dataset.id, b); } catch (err) { if (sheet.open) showErr(err.message); else toast(err.message); }
});
sheet.addEventListener("input", (e) => {
  if (e.target.id === "en-g" || (e.target.id === "en-r" && $("en-g"))) {
    const v = Number(e.target.value.normalize("NFKC")), g = ctx.en.g;
    if (Number.isFinite(v)) { if (e.target.id === "en-g") $("en-r").value = show((v / g) * 100); else $("en-g").value = show((v / 100) * g); }
  }
  if (e.target.id === "en-r" || e.target.id === "en-g") for (const c of sheet.querySelectorAll('[data-act="ratio"]')) c.setAttribute("aria-pressed", c.dataset.id === $("en-r").value.trim());
});
for (const id of ["file", "restoreFile", "photoFile"]) {
  $(id).addEventListener("change", async (e) => { const f = e.target.files[0]; try { if (f) await (id === "photoFile" ? photoPicked(f) : handleFile(f)); } catch (err) { showErr(err.message); } e.target.value = ""; picking = false; });
  $(id).addEventListener("cancel", () => { picking = false; if (id === "photoFile" && sheet.open && !stream) labelSheet({ code: ctx.code, protein: ctx.protein }).catch((e) => showErr(e.message)); });
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden && stream) { stopCamera(); if (!picking) closeSheet(); } // 画面を離れたらカメラを止める
  if (document.hidden || !state) return;
  reload();
  if (!picking) navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
});
// 新しい版が届いたら、操作の邪魔にならないときに読み直す
let newVersion = false;
const applyUpdate = () => { if (newVersion && !sheet.open && !picking) queue.then(() => {
  // 読み直しても、見ていた画面に戻る
  sessionStorage.setItem("place", JSON.stringify({ view, date, sel, span, metric, rEnd, on: today() }));
  location.reload();
}); };
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener("controllerchange", () => { newVersion = true; applyUpdate(); });
sheet.addEventListener("close", applyUpdate);
tabs?.addEventListener("message", reload);

/* ---------- 起動 ---------- */
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
  [state, cfg, meta] = await Promise.all([load("state"), load("cfg"), load("meta")]);
  cfg ||= null; meta ||= {};
  if (!state) { state = L.initialState(today()); L.fillUpTo(state, today()); await persist(() => {}); }
  try {
    const p = JSON.parse(sessionStorage.getItem("place"));
    sessionStorage.removeItem("place");
    if (p?.on === today()) ({ view, date, sel, span, metric, rEnd } = p);
  } catch { /* なければ今日を開く */ }
  refresh();
  const q = new URLSearchParams(location.search).get("share");
  if (q) {
    history.replaceState(null, "", "./");
    const c = q === "1" && await caches.open("meal-log-share");
    const r = c && await c.match("shared-file");
    if (r) { const f = await r.blob(); await c.delete("shared-file"); await handleFile(f); } else toast("共有されたファイルを受け取れませんでした。");
  }
  // モデルの一覧は2週間ごとに取り直す
  if (cfg && Date.now() - cfg.at > 14 * DAY) AI.listModels(cfg.key).then((models) => { cfg = { ...cfg, models, at: Date.now() }; return save("cfg", cfg); }).catch(() => {});
}
start().catch((e) => { console.error(e); $("main").innerHTML = '<p class="empty">データを開けませんでした。アプリを閉じて、開き直してください。</p>'; });
