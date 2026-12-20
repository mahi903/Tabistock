// Tabistock アプリ版：旅の計画（ログインした人みんなが使える。マップのタブだけは、まだ管理者にだけ出す）
// 行き先・期間・誰と・予算 → 予約と支払い（割り勘・外貨・添付）→ 日ごとの予定。帰ってきたら投稿フォームへ引き継ぐ。
// 保存先：Firestore の users/{uid}/plans/{計画ID}（本人だけ）。添付は Storage の plans/{uid}/{計画ID}/。
// 圏外でも使えるよう、中身はこの端末（localStorage）にも残し、添付はこの端末のキャッシュにも入れる。
import { db, storage, auth } from "../firebase-config.js";
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, runTransaction, onSnapshot, query, where, orderBy, startAt, endAt, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { COUNTRIES, COST_ITEMS, COUNTRY_LL, esc, yen, cinfo, fmtPeriod } from "../tabistock-render.js";
import { COUNTRY_CL, resizeImage } from "../post-core.js";

// 種類は投稿フォームの費用の項目と同じにしておく（記事にするとき、そのまま費用に入る）。書類は金額なし
const TYPES = [...COST_ITEMS.map((x) => ({ k: x.k, l: x.l })), { k: "doc", l: "書類" }];
const typeL = (k) => (TYPES.find((t) => t.k === k) || { l: "その他" }).l;
const CURS = [["JPY", "日本円"], ["KRW", "韓国ウォン"], ["TWD", "台湾ドル"], ["CNY", "人民元"], ["HKD", "香港ドル"], ["THB", "タイバーツ"], ["VND", "ベトナムドン"], ["SGD", "シンガポールドル"], ["MYR", "リンギット"], ["PHP", "フィリピンペソ"], ["IDR", "ルピア"], ["INR", "インドルピー"], ["USD", "米ドル"], ["EUR", "ユーロ"], ["GBP", "英ポンド"], ["CHF", "スイスフラン"], ["AUD", "豪ドル"], ["NZD", "NZドル"], ["CAD", "カナダドル"], ["MXN", "メキシコペソ"], ["TRY", "トルコリラ"], ["AED", "ディルハム"], ["EGP", "エジプトポンド"], ["MAD", "モロッコディルハム"], ["ZAR", "南アフリカランド"], ["KZT", "テンゲ"], ["UZS", "スム"], ["GEL", "ラリ"], ["MNT", "トゥグルグ"]];
// 国 → その国の通貨（ISO 4217）。通貨の選択肢を「円・その国の通貨・ドル」にしぼるために使う
const CUR_OF = {
  japan: "JPY", korea: "KRW", china: "CNY", taiwan: "TWD", hongkong: "HKD", mongolia: "MNT", thai: "THB", cambodia: "KHR", vietnam: "VND", malaysia: "MYR", singapore: "SGD", indonesia: "IDR", philippines: "PHP",
  india: "INR", nepal: "NPR", srilanka: "LKR", bhutan: "BTN", maldives: "MVR", pakistan: "PKR", bangladesh: "BDT", kazakhstan: "KZT", kyrgyzstan: "KGS", uzbekistan: "UZS", turkey: "TRY", qatar: "QAR", UAE: "AED",
  finland: "EUR", sweden: "SEK", norway: "NOK", estonia: "EUR", latvia: "EUR", lithuania: "EUR", croatia: "EUR", austria: "EUR", hungary: "HUF", slovakia: "EUR", france: "EUR", uk: "GBP", italy: "EUR", spain: "EUR", germany: "EUR", netherlands: "EUR", switzerland: "CHF", portugal: "EUR", greece: "EUR", czech: "CZK", poland: "PLN", belgium: "EUR", ireland: "EUR", denmark: "DKK", iceland: "ISK",
  usa: "USD", canada: "CAD", mexico: "MXN", peru: "PEN", bolivia: "BOB", chile: "CLP", argentina: "ARS", brazil: "BRL", morocco: "MAD", egypt: "EGP", kenya: "KES", "south-africa": "ZAR", australia: "AUD", "new-zealand": "NZD",
  "timor-leste": "USD", iraq: "IQD", palestine: "ILS", vatican: "EUR", "san-marino": "EUR", liechtenstein: "CHF", andorra: "EUR", kosovo: "EUR", ukraine: "UAH", greenland: "DKK", belize: "BZD", honduras: "HNL", "el-salvador": "USD", nicaragua: "NIO", "dominican-republic": "DOP", bahamas: "BSD", "puerto-rico": "USD",
  algeria: "DZD", "cape-verde": "CVE", seychelles: "SCR", mozambique: "MZN", malawi: "MWK", samoa: "WST", tonga: "TOP", vanuatu: "VUV", "cook-islands": "NZD", "papua-new-guinea": "PGK", macau: "MOP", laos: "LAK", myanmar: "MMK", brunei: "BND",
  tajikistan: "TJS", turkmenistan: "TMT", georgia: "GEL", armenia: "AMD", azerbaijan: "AZN", jordan: "JOD", israel: "ILS", lebanon: "LBP", oman: "OMR", saudi: "SAR", bahrain: "BHD", kuwait: "KWD", iran: "IRR",
  slovenia: "EUR", bosnia: "BAM", montenegro: "EUR", serbia: "RSD", albania: "ALL", "north-macedonia": "MKD", bulgaria: "EUR", romania: "RON", moldova: "MDL", malta: "EUR", cyprus: "EUR", luxembourg: "EUR", monaco: "EUR", russia: "RUB",
  cuba: "CUP", guatemala: "GTQ", costarica: "CRC", panama: "USD", jamaica: "JMD", colombia: "COP", ecuador: "USD", uruguay: "UYU", paraguay: "PYG", tunisia: "TND", tanzania: "TZS", ethiopia: "ETB", uganda: "UGX", rwanda: "RWF", ghana: "GHS", senegal: "XOF",
  namibia: "NAD", botswana: "BWP", zambia: "ZMW", zimbabwe: "USD", madagascar: "MGA", mauritius: "MUR", hawaii: "USD", guam: "USD", saipan: "USD", palau: "USD", fiji: "FJD", "new-caledonia": "XPF", tahiti: "XPF"
};
const curName = (c, p) => { const k = CURS.find((x) => x[0] === c); if (k) return k[1]; const v = ((p && p.countries) || []).find((x) => CUR_OF[x] === c); return (v && (COUNTRY_CL[v] || [])[0]) || ""; };
// この計画でよく使う通貨：円・行き先の国の通貨・ドル（＋すでに使っている通貨）
const localCurs = (p) => [...new Set((p.countries || []).map((v) => CUR_OF[v]).filter((c) => c && c !== "JPY"))];
function mainCurs(p) {
  const used = p.items.filter((x) => x.amount && x.cur).map((x) => x.cur);
  const dom = (p.countries || []).length > 0 && p.countries.every((v) => v === "japan");   // 国内だけの旅なら、ドルは出さない
  return [...new Set(["JPY", ...localCurs(p), ...(dom ? [] : ["USD"]), ...used])];
}
const WD = "日月火水木金土";
const FILE_MAX = 10 * 1024 * 1024;
const FILE_CACHE = "tabistock-planfiles";   // sw.js の KEEP にも入れてある（デプロイのたびに消されないように）

let C = null, root = null, P = null, TAB = "yoyaku", SYNC_ERR = null;
let DB = { plans: {}, dirty: [], gone: [] };

// ---------- 日付・状態 ----------
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const D = (s) => new Date(s + "T00:00:00");
const today = () => iso(new Date());
// 日ごとの予定・リンク・写真・ピンは、日付ではなく「何日目か」（d1, d2, …）に付けて持つ。
// 日付を変えても、書いた予定は DAY の番号のまま残り、日付だけが付け替わる。
const isDn = (k) => /^d\d+$/.test(String(k));
const isDate = (k) => /^\d{4}-\d{2}-\d{2}$/.test(String(k));
const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return iso(d); };
const diffDays = (a, b) => Math.round((D(a) - D(b)) / 864e5);
// 日付ではなく、日数で日を数える計画か：「未定」にしてある、または「日付を入れる」を押したがまだ出発日を入れていない
const byCount = (p) => !!p.undated || (!p.from && Number(p.nDays) > 0);
// 出発日〜帰国日の日数（未定・片方だけ・逆になっているときは 0）
function rangeLen(p) {
  if (p.undated || !p.from || !p.to) return 0;
  const n = diffDays(p.to, p.from) + 1;
  return isNaN(n) || n < 1 ? 0 : Math.min(60, n);
}
// 何か書いてある、いちばんうしろの日
function lastUsed(p) {
  let m = 0; const hit = (k) => { if (isDn(k)) m = Math.max(m, Number(String(k).slice(1))); };
  Object.entries(p.days || {}).forEach(([k, v]) => { if ((v || "").trim()) hit(k); });
  for (const f of ["dlinks", "dphotos"]) Object.entries(p[f] || {}).forEach(([k, v]) => { if (v && v.length) hit(k); });
  (p.pins || []).forEach((x) => hit(x.day));
  return m;
}
// 日の並び：期間の日数ぶん。それより先まで予定が書いてあれば、消さずにその日まで出す（その日は、日付なしで出す）
function dayList(p) {
  const n = Math.min(60, Math.max(rangeLen(p), byCount(p) ? Number(p.nDays) || 0 : 0, lastUsed(p)));
  return Array.from({ length: n }, (_, i) => "d" + (i + 1));
}
// その日の日付（期間の外にはみ出した日・未定のときは、空）
const dateOf = (p, k) => { const i = Number(String(k).slice(1)) - 1; return i >= 0 && i < rangeLen(p) ? addDays(p.from, i) : ""; };
// 予約・支払いが、その日のものか（予約は、本当の日付で持っている。未定のときだけ d1, d2, …）
const onDay = (p, x, k) => !!x.date && (x.date === k || x.date === dateOf(p, k));
const fmtDay = (s) => { if (!s || isDn(s)) return ""; const d = D(s); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
const nights = (p) => { const n = rangeLen(p); return n ? (n > 1 ? `${n - 1}泊${n}日` : "日帰り") : ""; };
const titleOf = (p) => (p.place || "").trim() || (p.countries || []).map((v) => (cinfo(v) || {}).jp).filter(Boolean).join("・") || "行き先未定";
// 期間から「旅行前・旅行中・旅行済み」を決める
function status(p) {
  const t = today();
  if (!rangeLen(p)) return { k: "pre", l: "旅行前", s: "日程未定" };
  if (t < p.from) return { k: "pre", l: "旅行前", s: `あと${diffDays(p.from, t)}日` };
  if (t <= p.to) return { k: "mid", l: "旅行中", s: `DAY ${diffDays(t, p.from) + 1}` };
  return { k: "done", l: "旅行済み", s: "" };
}

// ---------- お金 ----------
const toJPY = (it, p) => (!it.amount ? 0 : it.cur === "JPY" ? it.amount : it.jpy ? it.jpy : it.amount * (Number((p.rates || {})[it.cur]) || 0));
// 割り勘：差額 = 払った額 − 自分の負担額。マイナスの人から、プラスの人へ送る（送る回数が少なくなる組み合わせ）
function settle(p) {
  const paid = {}, owed = {}; p.members.forEach((m) => { paid[m.id] = 0; owed[m.id] = 0; });
  let total = 0;
  p.items.forEach((it) => {
    const j = toJPY(it, p), f = (it.for || []).filter((id) => id in owed);
    if (!j || !f.length || !(it.payer in paid)) return;
    total += j; paid[it.payer] += j; f.forEach((id) => (owed[id] += j / f.length));
  });
  const bal = p.members.map((m) => ({ id: m.id, v: Math.round(paid[m.id] - owed[m.id]) }));
  const diff = bal.reduce((a, b) => a + b.v, 0);
  if (diff && bal.length) bal.slice().sort((a, b) => b.v - a.v)[0].v -= diff;
  const cr = bal.filter((b) => b.v > 0).map((b) => ({ ...b })).sort((a, b) => b.v - a.v);
  const de = bal.filter((b) => b.v < 0).map((b) => ({ id: b.id, v: -b.v })).sort((a, b) => b.v - a.v);
  const tr = []; let i = 0, j = 0;
  while (i < de.length && j < cr.length) {
    const x = Math.min(de[i].v, cr[j].v);
    if (x > 0) tr.push({ from: de[i].id, to: cr[j].id, v: x });
    de[i].v -= x; cr[j].v -= x; if (!de[i].v) i++; if (!cr[j].v) j++;
  }
  return { paid, owed, bal, tr, total };
}
// 為替レートの自動入力：1日1回更新の公開レート（円が基準）を取り、この端末に6時間おぼえておく
const FX_KEY = "tbs-fx", FX_TTL = 6 * 3600e3;
let FX = null, FX_ASK = null, RATE_OPEN = false;
try { FX = JSON.parse(localStorage.getItem(FX_KEY) || "null"); } catch (e) {}
function loadFx() {
  if (FX && FX.r && Date.now() - FX.at < FX_TTL) return Promise.resolve(FX);
  if (!FX_ASK) FX_ASK = fetch("https://open.er-api.com/v6/latest/JPY").then((r) => r.json()).then((j) => {
    if (j.result !== "success" || !j.rates) throw new Error("fx");
    FX = { at: Date.now(), r: j.rates }; try { localStorage.setItem(FX_KEY, JSON.stringify(FX)); } catch (e) {}
    return FX;
  }).catch(() => FX).finally(() => { FX_ASK = null; });
  return FX_ASK;
}
// 自動のレートを計画に入れる。自分で入れた値（ratesA に印がないもの）は変えない。旅行が終わったら、その時点の値で止める
function applyFx(p) {
  if (!FX || !FX.r) return false;
  const done = status(p).k === "done"; let ch = false;
  mainCurs(p).forEach((c) => {
    const x = Number(FX.r[c]); if (c === "JPY" || !x) return;
    const cur = Number((p.rates || {})[c]) || 0, auto = !!(p.ratesA || {})[c];
    if (cur && (!auto || done)) return;
    const v = Number((1 / x).toPrecision(4));
    p.rates = p.rates || {}; p.ratesA = p.ratesA || {};
    if (v !== cur) { p.rates[c] = v; ch = true; }
    if (!auto) { p.ratesA[c] = true; ch = true; }
  });
  return ch;
}
const nameOf = (p, id) => (p.members.find((m) => m.id === id) || { name: "?" }).name;

// ---------- 保存（この端末 ＋ サーバー）----------
// 計画は plans/{計画ID} に置く（共同投稿と同じ考え方）。
//   ownerId＝作った人 ／ memberIds＝書きこめる人（作った人も入る）／ inviteIds＝招待中の人（読めるだけ）
// 何人かが同時に書いても消えないよう、送るときは
//   「前にサーバーと合わせた中身（base）・この端末の中身・今のサーバーの中身」
// の3つを見比べて、それぞれが変えた所だけを重ねる。圏外なら、この端末にためておいて、つながったときに送る。
const LS = (uid) => `tabistock-plans-v1:${uid}`;
/* merge:start */
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function eq(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (isObj(a) && isObj(b)) { const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined); return ka.length === kb.length && ka.every((k) => eq(a[k], b[k])); }
  return false;
}
const idArr = (a) => a.every((y) => isObj(y) && y.id);
// b＝前に合わせた中身、l＝この端末、s＝サーバー。変えた側を取り、両方が変えたときは中まで見て重ねる（同じ所なら、この端末を取る）
function merge3(b, l, s) {
  if (eq(l, b)) return clone(s);
  if (eq(s, b) || eq(l, s)) return clone(l);
  if (isObj(l) && isObj(s)) {
    const B = isObj(b) ? b : {}, o = {};
    for (const k of new Set([...Object.keys(s), ...Object.keys(l)])) { const v = merge3(B[k], l[k], s[k]); if (v !== undefined) o[k] = v; }
    return o;
  }
  if (Array.isArray(l) && Array.isArray(s)) {
    const B = Array.isArray(b) ? b : [];
    if (idArr(l) && idArr(s) && idArr(B)) {   // 予約・同行者・ピン・写真など、id のある並び：1件ずつ重ねる
      const by = (a) => new Map(a.map((x) => [x.id, x])), mb = by(B), ml = by(l), ms = by(s), out = [];
      for (const id of new Set([...s.map((x) => x.id), ...l.map((x) => x.id)])) { const v = merge3(mb.get(id), ml.get(id), ms.get(id)); if (v !== undefined) out.push(v); }
      return out;
    }
    if ([l, s, B].every((a) => a.every((y) => !y || typeof y !== "object"))) {   // 国・メンバーの並びなど：足した分・外した分を重ねる
      const out = s.filter((x) => !(B.includes(x) && !l.includes(x)));
      l.forEach((x) => { if (!B.includes(x) && !out.includes(x)) out.push(x); });
      return out;
    }
  }
  return clone(l);
}
// t を s と同じ中身にする。開いているシートなどが持っている入れ物（配列や1件ずつの物）は、作り直さずにそのまま使う
function adopt(t, s) {
  for (const k of Object.keys(t)) if (!(k in s)) delete t[k];
  for (const k of Object.keys(s)) t[k] = adoptVal(t[k], s[k]);
  return t;
}
function adoptVal(t, s) {
  if (Array.isArray(s) && Array.isArray(t)) {
    const by = new Map(t.filter((x) => isObj(x) && x.id).map((x) => [x.id, x]));
    const next = s.map((x) => (isObj(x) && x.id && by.has(x.id) ? adopt(by.get(x.id), x) : clone(x)));
    t.length = 0; t.push(...next); return t;
  }
  if (isObj(s) && isObj(t)) return adopt(t, s);
  return clone(s);
}
/* merge:end */
const eqPlan = (a, b) => eq({ ...a, updatedAt: 0 }, { ...b, updatedAt: 0 });
const isOwner = (p) => !p.ownerId || p.ownerId === C.me;
const myMember = (p) => p.members.find((m) => m.uid === C.me) || p.members[0];
const filesOf = (p) => [...(p.items || []).flatMap((it) => it.files || []), ...Object.values(p.dphotos || {}).flat()];
const fpath = (p, f) => `planfiles/${p.id}/${f.id}${(String(f.path || "").match(/\.[a-z0-9]+$/i) || [".jpg"])[0]}`;
function loadLocal(uid) {
  try { const x = JSON.parse(localStorage.getItem(LS(uid)) || "null"); DB = x && x.plans ? x : { plans: {}, dirty: [], gone: [] }; }
  catch (e) { DB = { plans: {}, dirty: [], gone: [] }; }
  DB.base = DB.base || {};
  if (!uid) return;
  // 前の形（自分だけの計画）で、この端末に入っているものは、新しい形に直す
  let fixed = false;
  Object.values(DB.plans).forEach((p) => {
    if (p.ownerId) return;
    p.ownerId = uid; p.memberIds = [uid]; p.inviteIds = []; p.people = { [uid]: { n: (C && C.name) || "", ph: (C && C.photo) || "" } };
    if (p.members && p.members[0]) p.members[0].uid = uid;
    filesOf(p).forEach((f) => { if (!f.url) f.path = fpath(p, f); });
    p.updatedAt = Date.now(); if (!DB.dirty.includes(p.id)) DB.dirty.push(p.id); fixed = true;
  });
  Object.values(DB.plans).forEach((p) => { if (norm(p)) { if (!DB.dirty.includes(p.id)) DB.dirty.push(p.id); fixed = true; } });
  if (fixed) { try { localStorage.setItem(LS(uid), JSON.stringify(DB)); } catch (e) {} }
}
const saveLocal = () => { try { localStorage.setItem(LS(C.me), JSON.stringify(DB)); } catch (e) {} };
const pdoc = (id) => doc(db, "plans", id);
// この端末から計画をなくす（サーバーで消された・メンバーから外れた・自分で抜けた）
function dropLocal(id, msg) {
  const p = DB.plans[id]; if (p) filesOf(p).forEach((f) => cacheDel(f.id));
  delete DB.plans[id]; delete DB.base[id]; DB.dirty = DB.dirty.filter((x) => x !== id); saveLocal();
  if (P && P.id === id) { P = null; if (msg) C.toast(msg); if (root && root.isConnected) C.back(); }
}
const GONE_MSG = "この計画は消されたか、メンバーから外れました";
// 入力中やシートを開いている間は描き直さず、終わってから描き直す（打っている文字が飛ばないように）
let NEED_DRAW = false;
function softDraw() {
  if (!P || !root || !root.isConnected) return;
  const a = document.activeElement, bs = document.getElementById("bs");
  if ((bs && bs.classList.contains("show")) || (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) { NEED_DRAW = true; return; }
  draw();
}
// サーバーの中身を、この端末の計画に重ねる。この端末の見た目が変わったら true
function applyServer(id, s) {
  const l = DB.plans[id], b = DB.base[id];
  if (!l) { DB.plans[id] = { ...clone(s), id }; DB.base[id] = clone(s); if (norm(DB.plans[id]) && !DB.dirty.includes(id)) DB.dirty.push(id); return true; }
  if (b && eq(b, s)) return false;
  const m = merge3(b || s, clone(l), s), changed = !eq(l, m);
  adopt(l, m); DB.base[id] = clone(s);
  if (norm(l)) { if (!DB.dirty.includes(id)) DB.dirty.push(id); return true; }
  if (eqPlan(m, s)) DB.dirty = DB.dirty.filter((x) => x !== id); else if (!DB.dirty.includes(id)) DB.dirty.push(id);
  return changed;
}
// 日ごとの予定・リンク・写真・ピンに付いている「日」を、まとめて付け替える
function rekey(p, map) {
  for (const f of ["days", "dlinks", "dphotos"]) { const o = p[f]; if (!o) continue; const n = {}; Object.keys(o).forEach((k) => { n[map[k] || k] = o[k]; }); p[f] = n; }
  (p.pins || []).forEach((x) => { if (map[x.day]) x.day = map[x.day]; });
  (p.items || []).forEach((x) => { if (map[x.date]) x.date = map[x.date]; });   // 予定の DAY に並ぶ予約も、同じ日に付いたままにする
}
const UNDATED_DAYS = 5;   // 未定にしたとき、予定に最初から用意しておく日数（あとから足したり消したりできる）
// i 番めの日を消す。うしろの日の予定は1つずつ前につめる。期間の中の日なら、帰国日も1日早める
function dropDay(p, i) {
  const ds = dayList(p), k = ds[i], inRange = i < rangeLen(p), map = {}; for (let j = i + 1; j < ds.length; j++) map[ds[j]] = ds[j - 1];
  for (const f of ["days", "dlinks", "dphotos"]) if (p[f]) delete p[f][k];
  p.pins = (p.pins || []).filter((x) => x.day !== k);
  rekey(p, map);
  if (byCount(p)) p.nDays = Math.max(1, ds.length - 1); else if (inRange && rangeLen(p) > 1) p.to = addDays(p.to, -1);
}
// 日程を「未定」にする／日付を入れる方に戻す。予定は DAY の番号に付いているので、そのまま残る
function setUndated(p, on) {
  if (on) {
    const n = dayList(p).length, map = {}; for (let i = 0; i < rangeLen(p); i++) map[addDays(p.from, i)] = "d" + (i + 1);
    (p.items || []).forEach((x) => { if (map[x.date]) x.date = map[x.date]; });   // 予定の DAY に並ぶ予約も、同じ日に付けたままにする
    p.undated = true; p.nDays = n || UNDATED_DAYS; p.from = ""; p.to = "";
  } else { p.nDays = dayList(p).length || p.nDays || null; p.undated = false; }
}
// 出発日が入ったら、帰国日が空なら日数から入れ、日数で付けていた予約を日付に戻す
function settleDays(p) {
  if (p.undated || !p.from) return;
  const n = Math.max(Number(p.nDays) || 0, lastUsed(p));
  if (!p.to && n) p.to = addDays(p.from, n - 1);
  (p.items || []).forEach((x) => { if (isDn(x.date)) x.date = addDays(p.from, Number(x.date.slice(1)) - 1); });
  if (p.to) p.nDays = null;
}
// 前の版は、予定を日付に付けて持っていた。「何日目か」に付け直す。直したら true
function norm(p) {
  const stray = new Set();
  for (const f of ["days", "dlinks", "dphotos"]) Object.keys(p[f] || {}).forEach((k) => { if (isDate(k)) stray.add(k); });
  (p.pins || []).forEach((x) => { if (isDate(x.day)) stray.add(x.day); });
  if (!stray.size) return false;
  const map = {}, used = new Set([...Object.keys(p.days || {}), ...Object.keys(p.dlinks || {}), ...Object.keys(p.dphotos || {})].filter(isDn)), rest = [];
  [...stray].sort().forEach((k) => { const i = p.from ? diffDays(k, p.from) : -1; if (i >= 0 && i < 60 && !used.has("d" + (i + 1))) { map[k] = "d" + (i + 1); used.add(map[k]); } else rest.push(k); });
  let nx = Math.max(rangeLen(p), ...[...used].map((k) => Number(k.slice(1))), 0);
  rest.forEach((k) => { map[k] = "d" + (++nx); });   // 期間の外の日付に付いていた分は、うしろに並べて残す
  const items = (p.items || []).map((x) => x.date);
  rekey(p, map); (p.items || []).forEach((x, i) => { x.date = items[i]; });   // 予約の日付は、そのまま
  return true;
}
// 作っただけで、まだ何も入れていない計画
const isBlank = (p) => !DB.base[p.id] && !(p.countries || []).length && !p.place && !p.from && !p.to && !p.undated && p.budget == null && (p.members || []).length <= 1
  && !(p.inviteIds || []).length && !(p.notes || []).some((n) => (n.text || "").trim()) && !(p.items || []).length && !(p.refs || []).length && !(p.pins || []).length
  && !Object.values(p.days || {}).some((v) => v) && !Object.values(p.dlinks || {}).some((a) => a && a.length) && !Object.values(p.dphotos || {}).some((a) => a && a.length);
function dropBlank(id) {
  const p = DB.plans[id]; if (!p || !isBlank(p)) return false;
  delete DB.plans[id]; DB.dirty = DB.dirty.filter((x) => x !== id); saveLocal(); return true;
}
let LIST_PAINT = null;   // 計画の一覧を描き直す（計画のページから戻ったとき、直した中身をすぐ映すため）
const SYNCING = new Set();
let syncT = null;
async function syncOne(id) {
  const p = DB.plans[id]; if (!p || SYNCING.has(id) || isBlank(p)) return;
  SYNCING.add(id);
  const uid = C.me; let sent = null, out = null, gone = false;
  try {
    if (!DB.base[id]) {
      // まだサーバーに無い計画（作ったばかり・前の形から直したもの）は、そのまま作る。
      // 先に読もうとすると、「まだ無い計画」はルールで読めず、保存が止まってしまうため
      sent = clone(p); out = { ...sent, id, updatedAt: Date.now() };
      await setDoc(pdoc(id), out);
    } else await runTransaction(db, async (tx) => {
      const snap = await tx.get(pdoc(id)), s = snap.exists() ? snap.data() : null;
      sent = clone(DB.plans[id] || p); gone = !s;
      if (gone) return;
      out = merge3(DB.base[id], sent, s); norm(out);
      out.id = id; out.updatedAt = Date.now();
      tx.set(pdoc(id), out);
    });
    if (C.me !== uid) return;
    if (gone) { dropLocal(id, GONE_MSG); return; }
    const cur = DB.plans[id]; if (!cur) return;
    const now = merge3(sent, clone(cur), out);   // 送っている間にこの端末で変えた分を、上に重ねる
    const seen = !eqPlan(cur, now);
    adopt(cur, now); DB.base[id] = clone(out);
    const more = !eqPlan(now, out);
    if (more) { if (!DB.dirty.includes(id)) DB.dirty.push(id); } else DB.dirty = DB.dirty.filter((x) => x !== id);
    saveLocal();
    const hadErr = !!SYNC_ERR; SYNC_ERR = null;
    if ((seen || hadErr) && P && P.id === id) softDraw();
    if (more) { clearTimeout(syncT); syncT = setTimeout(() => syncOne(id), 900); }
  } catch (e) {
    if (C.me !== uid) return;
    if (e && e.code === "permission-denied" && DB.base[id]) { dropLocal(id, GONE_MSG); return; }
    const first = !SYNC_ERR; SYNC_ERR = e; if (first && P && root && root.isConnected) softDraw();
  } finally { SYNCING.delete(id); }
}
function touch(p) {
  p.updatedAt = Date.now();
  if (!DB.dirty.includes(p.id)) DB.dirty.push(p.id);
  saveLocal();
  clearTimeout(syncT); syncT = setTimeout(() => syncOne(p.id), 900);
}
function flush() { if (syncT) { clearTimeout(syncT); syncT = null; DB.dirty.slice().forEach(syncOne); } }
// サーバーにある自分の計画（作ったもの・参加しているもの）を取ってきて、この端末の中身と重ねる
async function pull() {
  if (!C.me) return;
  for (const id of DB.gone.slice()) { deleteDoc(pdoc(id)).then(() => { DB.gone = DB.gone.filter((x) => x !== id); saveLocal(); }).catch(() => {}); }
  let snap;
  try { snap = await getDocs(query(collection(db, "plans"), where("memberIds", "array-contains", C.me))); SYNC_ERR = null; }
  catch (e) { SYNC_ERR = e; return; }
  const seen = new Set(); let changed = false;
  snap.forEach((x) => {
    const s = x.data(), id = x.id;
    if (!(s.memberIds || []).includes(C.me) || DB.gone.includes(id)) return;
    seen.add(id);
    if (applyServer(id, s) && P && P.id === id) changed = true;
  });
  if (snap.metadata.fromCache && !navigator.onLine) SYNC_ERR = new Error("offline");
  // サーバーにあったのに、もう無い計画（消された・外された）は、この端末からもなくす
  if (!snap.metadata.fromCache) Object.keys(DB.plans).forEach((id) => { if (!seen.has(id) && DB.base[id]) dropLocal(id, GONE_MSG); });
  saveLocal();
  if (changed) softDraw();
  DB.dirty.slice().forEach(syncOne);
}
// 開いている計画は、ほかの人が書いた分がすぐ映るように、サーバーの変化を見ておく
function watch(id) {
  let un = () => {};
  try {
    un = onSnapshot(pdoc(id), (snap) => {
      if (!root || !root.isConnected || !P || P.id !== id) { un(); return; }
      if (snap.metadata && snap.metadata.hasPendingWrites) return;
      if (!snap.exists()) { if (DB.base[id]) dropLocal(id, GONE_MSG); return; }
      const s = snap.data();
      if (!(s.memberIds || []).includes(C.me)) { dropLocal(id, GONE_MSG); return; }
      if (applyServer(id, s)) { saveLocal(); softDraw(); }
    }, () => {});
  } catch (e) {}
  return () => { try { un(); } catch (e) {} };
}
// 自分のユーザーネームと写真（計画のメンバーに見せる分）
async function myProfile() {
  let n = C.name, ph = C.photo || "";
  try { const x = await getDoc(doc(db, "publicProfiles", C.me)); if (x.exists()) { n = x.data().nickname || n; ph = x.data().photoURL || ph; } } catch (e) {}
  return { n: n === "自分" ? "旅人" : n, ph };   // 名前が取れなかったときに、ほかの人の画面で「自分」と出ないように
}
// 自分が招待されている計画（まだ参加していないもの）
let INVITES = [];
async function loadInvites() {
  try {
    const snap = await getDocs(query(collection(db, "plans"), where("inviteIds", "array-contains", C.me)));
    const a = []; snap.forEach((x) => { const d = x.data(); if ((d.inviteIds || []).includes(C.me)) a.push({ ...d, id: x.id }); });
    INVITES = a;
  } catch (e) { INVITES = []; }
  C.dot(INVITES.length);
}
// 招待に答える：参加するなら、選んだ名前（なければ自分のユーザーネーム）に自分のアカウントを紐づける
async function answerInvite(v, join, memberId) {
  try {
    const me = join ? await myProfile() : null; let d = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(pdoc(v.id)); if (!snap.exists()) throw new Error("gone");
      d = snap.data();
      d.inviteIds = (d.inviteIds || []).filter((u) => u !== C.me);
      const up = { inviteIds: d.inviteIds, updatedAt: (d.updatedAt = Date.now()) };
      if (join) {
        d.memberIds = [...new Set([...(d.memberIds || []), C.me])];
        const m = memberId && d.members.find((x) => x.id === memberId && !x.uid);
        if (m) m.uid = C.me; else d.members.push({ id: "m" + Date.now().toString(36), name: me.n, uid: C.me });
        d.people = { ...(d.people || {}), [C.me]: me };
        Object.assign(up, { memberIds: d.memberIds, members: d.members, people: d.people });
      }
      tx.update(pdoc(v.id), up);
    });
    INVITES = INVITES.filter((x) => x.id !== v.id); C.dot(INVITES.length);
    if (join) { DB.plans[v.id] = { ...clone(d), id: v.id }; DB.base[v.id] = clone(d); saveLocal(); }
    C.haptic(); C.toast(join ? "計画に参加しました" : "招待を断りました");
  } catch (e) {
    if (e && (e.message === "gone" || e.code === "permission-denied")) { INVITES = INVITES.filter((x) => x.id !== v.id); C.dot(INVITES.length); C.toast("この招待は、取り消されています"); }
    else C.toast("通信できませんでした。もう一度ためしてください");
  }
}
// 参加している計画から、自分だけ抜ける（名前と支払いの記録は残る）
async function leavePlan(p) {
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(pdoc(p.id)); if (!snap.exists()) return;
      const d = snap.data();
      tx.update(pdoc(p.id), { memberIds: (d.memberIds || []).filter((u) => u !== C.me), members: (d.members || []).map((m) => { if (m.uid !== C.me) return m; const { uid, ...rest } = m; return rest; }), updatedAt: Date.now() });
    });
    dropLocal(p.id); return true;
  } catch (e) { C.toast("通信できませんでした。もう一度ためしてください"); return false; }
}
function newPlan(name) {
  const id = "pl" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const p = { id, ownerId: C.me, memberIds: [C.me], inviteIds: [], people: { [C.me]: { n: C.name, ph: C.photo || "" } }, countries: [], place: "", from: "", to: "", budget: null, members: [{ id: "m1", name: name || "自分", uid: C.me }], items: [], days: {}, rates: {}, refs: [], pins: [], articleId: null, createdAt: Date.now(), updatedAt: Date.now() };
  DB.plans[id] = p; saveLocal();   // 何か入れるまでは、サーバーへ送らない（空のまま戻ったら、なかったことにする）
  return p;
}

// ---------- 添付（この端末のキャッシュ ＋ Storage）----------
const fkey = (fid) => `/__planfile/${fid}`;
async function cachePut(fid, blob) { try { const c = await caches.open(FILE_CACHE); await c.put(fkey(fid), new Response(blob, { headers: { "Content-Type": blob.type || "application/octet-stream" } })); } catch (e) {} }
async function cacheGet(fid) { try { const c = await caches.open(FILE_CACHE); const r = await c.match(fkey(fid)); return r ? await r.blob() : null; } catch (e) { return null; } }
async function cacheDel(fid) { try { const c = await caches.open(FILE_CACHE); await c.delete(fkey(fid)); } catch (e) {} }
async function upload(p, f, blob) {
  try {
    if (!DB.base[p.id]) await syncOne(p.id);   // 作ったばかりの計画は、先にサーバーへ送る（添付は、計画のメンバーだけが上げられるため）
    const r = ref(storage, f.path);
    await uploadBytes(r, blob, { contentType: f.type });
    f.url = await getDownloadURL(r);
    touch(p);
    if (P === p && root && root.isConnected) draw();
  } catch (e) { console.warn("plan file upload", e); }
}
// 圏外などで送れなかった添付を、開いたときにもう一度送る
async function retryUploads(p) {
  if (!navigator.onLine) return;
  for (const f of [...p.items.flatMap((it) => it.files || []), ...Object.values(p.dphotos || {}).flat()]) {
    if (f.url) continue;
    const b = await cacheGet(f.id);
    if (b) upload(p, f, b);
  }
}
async function openFile(f, del) {
  const blob = await cacheGet(f.id);
  const src = blob ? URL.createObjectURL(blob) : f.url;
  if (!src) { C.toast("この端末にはまだありません。通信できる場所で開いてください"); return; }
  const img = /^image\//.test(f.type || "");
  const v = document.createElement("div");
  v.className = "plv";
  v.innerHTML = `<div class="plvh"><b>${esc(f.name)}</b>${del ? '<button data-del class="plvd">消す</button>' : f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">別の画面で開く</a>` : ""}<button data-x aria-label="閉じる">✕</button></div>`
    + (img ? `<div class="plvb"><img src="${esc(src)}" alt=""></div>` : `<iframe class="plvb" src="${esc(src)}" title="${esc(f.name)}"></iframe>`);
  const close = () => { v.remove(); if (blob) URL.revokeObjectURL(src); };
  v.querySelector("[data-x]").onclick = close;
  if (del) v.querySelector("[data-del]").onclick = () => { if (!confirm("この写真を消しますか？")) return; close(); del(); };
  root.appendChild(v);
}

// ---------- 投稿フォームへの引き継ぎ ----------
// 国・期間・人数・自分の負担額（項目ごと）・日ごとのメモを渡す。添付や予約番号は渡さない。
function prefillOf(p) {
  const costs = {};
  p.items.forEach((it) => {
    const j = toJPY(it, p), f = it.for || [];
    if (!j || it.type === "doc" || !f.includes("m1")) return;
    costs[it.type] = (costs[it.type] || 0) + j / f.length;
  });
  Object.keys(costs).forEach((k) => (costs[k] = String(Math.round(costs[k]))));
  return { planId: p.id, countries: (p.countries || []).slice(), dateStart: p.from || "", dateEnd: p.to || "", styles: [p.members.length > 1 ? "friends" : "solo"], costs, days: dayMemos(p),
    places: dayList(p).map((d) => (p.pins || []).filter((x) => x.kind !== "stay" && x.day === d).map((x) => ({ name: x.name, lat: x.lat, lng: x.lng, cc: x.cc || "" }))) };
}
function dayMemos(p) {
  return dayList(p).map((d) => [((p.days || {})[d] || "").trim(), ...p.items.filter((i) => onDay(p, i, d) && i.type !== "doc").map((i) => `・${typeL(i.type)} ${i.name}`)].filter(Boolean).join("\n"));
}
function startPost(p) {
  try { sessionStorage.setItem("tbs-plan-prefill", JSON.stringify(prefillOf(p))); } catch (e) {}
  location.hash = "#p";
}
// 投稿フォームから呼ぶ：記事を保存したら、計画に記事IDを書いておく（次に開いたとき、メモをまた出せるように）
export function linkArticle(uid, planId, articleId) {
  try {
    // 計画のページを開いたままなら、その中身を直す（古い中身で上書きしないように）
    if (C && C.me === uid && DB.plans[planId]) {
      const p = DB.plans[planId];
      if (p.articleId === articleId) return;
      p.articleId = articleId; touch(p); flush();
      if (P && P.id === planId && root && root.isConnected) draw();
      return;
    }
    const x = JSON.parse(localStorage.getItem(LS(uid)) || "null");
    const p = x && x.plans && x.plans[planId];
    if (!p || p.articleId === articleId) return;
    p.articleId = articleId; p.updatedAt = Date.now();
    x.dirty = x.dirty || []; if (!x.dirty.includes(planId)) x.dirty.push(planId);
    localStorage.setItem(LS(uid), JSON.stringify(x));
    // サーバーへは、次に「旅の計画」を開いたときに送る（ほかの人の書いた分と重ねて送るため）
  } catch (e) {}
}
// 投稿フォームから呼ぶ：この記事に紐づいた計画の、日ごとのメモ（なければ null）
export function memosFor(uid, articleId) {
  try {
    const x = JSON.parse(localStorage.getItem(LS(uid)) || "null");
    const p = x && Object.values(x.plans || {}).find((q) => q.articleId === articleId);
    return p ? { planId: p.id, days: dayMemos(p) } : null;
  } catch (e) { return null; }
}

// ---------- 投稿タブに出す一覧 ----------
export async function renderPlanList(box, ctx) {
  C = ctx; loadLocal(ctx.me);
  const paint = () => {
    const ord = { mid: 0, pre: 1, done: 2 };
    const ps = Object.values(DB.plans).sort((a, b) => ord[status(a).k] - ord[status(b).k] || (a.from || "9").localeCompare(b.from || "9"));
    box.innerHTML = `
      ${INVITES.length ? `<div class="pll plinvs"><p class="plivh">招待 ${INVITES.length}件</p>${INVITES.map((v) => `<div class="plr inv"><div class="plra">
          <small class="plivf">${av(v, v.ownerId)}${esc(((v.people || {})[v.ownerId] || {}).n || "旅人")}さんからの招待</small>
          <b>${esc(titleOf(v))}</b>
          <small>${[v.undated ? "日程未定" : fmtPeriod(v.from, v.to), nights(v), (v.members || []).length + "人"].filter(Boolean).join(" ・ ")}</small>
          <div class="plivb"><button class="plok" data-join="${esc(v.id)}">参加する</button><button class="plwr" data-deny="${esc(v.id)}">断る</button></div></div></div>`).join("")}</div>` : ""}
      <div class="pll">${ps.map((p) => {
        const st = status(p), r = settle(p), n = p.members.length || 1;
        return `<div class="plr"><a class="plra" href="#t-${esc(p.id)}"><span class="plst ${st.k}">${st.l}</span><small class="plss">${esc(st.s)}</small>
          <b>${esc(titleOf(p))}</b>
          <small>${[fmtPeriod(p.from, p.to), nights(p), n > 1 ? n + "人" : "ひとり"].filter(Boolean).join(" ・ ")}</small>
          ${r.total ? `<small>今の合計 1人あたり <span class="num">${yen(Math.round(r.total / n))}</span></small>` : ""}</a>
          <button class="plmo" data-plmenu="${esc(p.id)}" aria-label="メニュー">⋯</button></div>`;
      }).join("")}
      <button class="plnew" id="plNew"><span>＋</span>新しい計画を作る</button></div>`;
    box.querySelector("#plNew").onclick = () => { const p = newPlan(ctx.name); C.haptic(); location.hash = "#t-" + p.id; };
    box.querySelectorAll("[data-join]").forEach((b) => (b.onclick = () => { const v = INVITES.find((x) => x.id === b.dataset.join); if (v) joinSheet(v, (mid) => answerInvite(v, true, mid).then(paint)); }));
    box.querySelectorAll("[data-deny]").forEach((b) => (b.onclick = () => { const v = INVITES.find((x) => x.id === b.dataset.deny); if (v && confirm("この招待を断りますか？")) answerInvite(v, false).then(paint); }));
        box.querySelectorAll("[data-plmenu]").forEach((b) => (b.onclick = () => { const p = DB.plans[b.dataset.plmenu]; if (p) planMenu(p, paint); }));
  };
  // 前に開いたまま閉じた、空の計画が残っていたら片づける（今開いている計画は別）
  Object.keys(DB.plans).forEach((id) => { if (!P || P.id !== id) dropBlank(id); });
  LIST_PAINT = () => { if (box.isConnected) paint(); };
  paint();
  await Promise.all([pull(), loadInvites()]);
  if (box.isConnected) paint();
}

// ---------- 計画のページ ----------
// 「帰り」の日付の欄：空のまま開いたときは、「行き」の日付の年・月から始まるようにする（毎回、今月から探さなくてよいように）。
// 開く直前に「行き」の日付を仮に入れておき、選ばずに閉じたら空に戻す
function linkDates(box) {
  const first = (t) => {
    if (!t || t.tagName !== "INPUT" || t.type !== "date" || t.value) return null;
    const w = t.closest(".pdt"), ins = w ? w.querySelectorAll('input[type="date"]') : [];
    return ins.length === 2 && ins[1] === t && ins[0].value ? ins[0] : null;
  };
  const open = (e) => { const t = e.target, a = first(t); if (a) { t.value = a.value; t.dataset.pre = a.value; } };
  box.addEventListener("pointerdown", open, true);
  box.addEventListener("focusin", open, true);
  box.addEventListener("input", (e) => { if (e.target.dataset) delete e.target.dataset.pre; }, true);
  box.addEventListener("focusout", (e) => { const t = e.target; if (t.dataset && t.dataset.pre !== undefined) { if (t.value === t.dataset.pre) t.value = ""; delete t.dataset.pre; } }, true);
}
export async function pagePlan(el, id, ctx) {
  C = ctx; root = el; loadLocal(ctx.me);
  if (!ctx.me) { el.innerHTML = C.bar("旅の計画") + '<div class="ps under2"><p class="fol-empty"><a href="#x-login">ログイン</a>すると使えます。</p></div>'; return; }
  P = DB.plans[id] || null;
  if (!P) {
    el.innerHTML = C.bar("旅の計画") + '<div class="ps under2"><p class="loading">読み込み中…</p></div>';
    await pull(); P = DB.plans[id] || null;
    if (!P) { el.innerHTML = C.bar("旅の計画") + '<div class="ps under2"><p class="empty">計画が見つかりませんでした</p></div>'; return; }
  } else {
    const before = P.updatedAt;
    pull().then(() => { if (P && root === el && el.isConnected && (P.updatedAt !== before || SYNC_ERR)) softDraw(); });
  }
  TAB = "kihon";   // 開いたときは、いつも「基本」から
  PIN_F = ""; PIN_MSG = "";
  el.innerHTML = C.bar(titleOf(P), '<button class="mo" id="plMenu" aria-label="メニュー">⋯</button>')
    + '<div class="ps under2 plp" id="plScroll"></div>';
  el.querySelector("#plMenu").onclick = menu;
  el.addEventListener("click", onClick);
  el.addEventListener("change", onChange);
  el.addEventListener("input", onInput);
  linkDates(el);
  el.addEventListener("focusout", () => setTimeout(() => { if (NEED_DRAW) softDraw(); }, 200));
  const unwatch = watch(id);
  RATE_OPEN = false;   // 為替レートは、開いたときは閉じておく
  el.addEventListener("toggle", (e) => { if (e.target.classList && e.target.classList.contains("plfx")) RATE_OPEN = e.target.open; }, true);
  draw();
  loadFx().then(() => { if (!P || root !== el || !el.isConnected || !applyFx(P)) return; touch(P); if (!el.contains(document.activeElement) || document.activeElement === document.body) draw(); });
  retryUploads(P);
  return () => { unwatch(); if (!dropBlank(id)) flush(); if (LIST_PAINT) LIST_PAINT(); if (MAP) { try { MAP.remove(); } catch (e) {} MAP = null; MAP_MS = {}; } if (root === el) { root = null; P = null; } };
}

function draw() {
  if (!P) return;
  NEED_DRAW = false;
  if (!root || !P) return;
  const sc = root.querySelector("#plScroll"); if (!sc) return;
  if (applyFx(P)) touch(P);   // 国や通貨が増えたら、その通貨のレートも自動で入れる
  if (MAP) { try { MAP.remove(); } catch (e) {} MAP = null; MAP_MS = {}; }   // 前の地図は片づける（描き直すたびに作り直す）
  const top = sc.scrollTop, p = P, st = status(p), r = settle(p);
  const tb = root.querySelector(".bar2 b"); if (tb) tb.textContent = titleOf(p);
  // マップ（場所の自動さがしにAIを使う）は、使い方が決まるまで管理者にだけ出す
  const tabs = [["kihon", "基本"], ["yoyaku", "予約・支払い"], ["yotei", "予定"], ["memo", "メモ"], ...(C.admin ? [["map", "マップ"]] : [])];
  if (TAB === "map" && !C.admin) TAB = "kihon";
  sc.innerHTML = `
    ${SYNC_ERR ? `<p class="plwarn">${navigator.onLine ? `サーバーに保存できていません。内容はこの端末に残してあります。${SYNC_ERR.code ? `（${esc(String(SYNC_ERR.code))}）` : ""}` : "圏外です。内容はこの端末に残し、つながったら送ります。"}</p>` : ""}
    <div class="pltabs">${tabs.map(([k, l]) => `<button class="${TAB === k ? "on" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>
    ${TAB === "kihon" ? tKihon(p) : TAB === "yotei" ? tYotei(p) : TAB === "memo" ? tMemo(p) : TAB === "map" ? tMap(p) : tYoyaku(p, r)}`;
  sc.querySelectorAll("textarea[data-day],textarea[data-note]").forEach(fit);   // 書いた長さに合わせて、入力欄の高さを決める（空白を残さない）
  sc.scrollTop = top;
  if (TAB === "map") mountMap();
  if (TAB === "yotei") fillThumbs();
}
function fit(t) { const sc = t.closest(".ps, .lvpb"), top = sc ? sc.scrollTop : 0; t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; if (sc && sc.scrollTop !== top) sc.scrollTop = top; }

function tKihon(p) {
  const cs = (p.countries || []).map((v) => (cinfo(v) || {}).jp).filter(Boolean).join("、");
  return `<div class="plsec">
    <div class="pf"><label class="qlb">国</label><button class="ppk" data-a="country"><span class="${cs ? "" : "ph"}">${esc(cs || "行き先の国を選ぶ")}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 9l6 6 6-6"/></svg></button></div>
    <div class="pf"><label class="qlb">タイトル<span class="po">任意</span></label><input class="pfi" data-k="place" value="${esc(p.place || "")}" placeholder="例：ソウル3泊4日"></div>
    <div class="pf"><label class="qlb">期間</label>${p.undated
      ? '<p class="plndt">未定</p>'
      : `<div class="pdt"><input type="date" data-k="from" value="${esc(p.from || "")}"><span>〜</span><input type="date" data-k="to" value="${esc(p.to || "")}"></div>`}
      ${!p.undated && p.from && p.to && !rangeLen(p) ? '<p class="qhint">帰国日が出発日より前になっています</p>' : ""}
      <button class="pldl plud" data-a="undated">${p.undated ? "日付を入れる" : "未定にする"}</button></div>
    <div class="pf"><label class="qlb">予算の目安<span class="po">1人あたり・円</span></label><input class="pfi" type="number" inputmode="numeric" min="0" step="1000" data-k="budget" value="${p.budget == null ? "" : esc(p.budget)}" placeholder="例：50000"></div>
  </div>
  <div class="plsec"><h3 class="plh">同行者</h3>
    <div class="plms">${p.members.filter((m) => m.uid !== C.me).map((m) => `<span class="plmc${m.uid ? " on" : ""}">${m.uid ? av(p, m.uid) : ""}${esc(m.name)}${m.uid ? `<small>${m.uid === p.ownerId ? "作った人" : "参加中"}</small>` : ""}${isOwner(p) ? `<button data-a="delm" data-v="${esc(m.id)}" aria-label="${esc(m.name)}を外す">✕</button>` : ""}</span>`).join("")}</div>
    ${(p.inviteIds || []).length ? `<div class="plivs">${p.inviteIds.map((u) => `<div class="pliv">${av(p, u)}<b>${esc(((p.people || {})[u] || {}).n || "旅人")}</b><small>招待中</small>${isOwner(p) ? `<button data-a="uninv" data-v="${esc(u)}">取り消す</button>` : ""}</div>`).join("")}</div>` : ""}
    <div class="pladd"><input class="pfi" id="plNewM" placeholder="友達の名前" maxlength="20"><button data-a="addm">追加</button></div>
    ${isOwner(p) ? '<button class="pldl plinvb" data-a="invite"><span>＋</span>アカウントを招待</button>' : ""}
    <p class="qhint">名前だけでも追加でき、割り勘に入ります。アカウントを招待すると、相手もこの計画を見たり、書きこんだりできます。</p>
  </div>` + tRefs(p);
}

function tYoyaku(p, r) {
  const n = p.members.length, used = [...new Set(p.items.filter((x) => x.amount && x.cur !== "JPY").map((x) => x.cur))];
  const fx = mainCurs(p).filter((c) => c !== "JPY");
  const rows = p.items.map((x) => {
    const j = toJPY(x, p), na = (x.files || []).length + (x.link ? 1 : 0), f = x.for || [];
    const sub = [x.date ? fmtDay(x.date) : "", j && n > 1 ? `${nameOf(p, x.payer)}が払った` : "", j && n > 1 ? (f.length === n ? "全員分" : f.map((id) => nameOf(p, id)).join("・") + "の分") : "", na ? `添付${na}件` : ""].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join(" ・ ");
    return `<button class="pli" data-item="${esc(x.id)}"><span class="ty ${x.type === "doc" ? "doc" : ""}">${esc(typeL(x.type))}</span>
      <span class="bd"><b>${esc(x.name)}</b><small>${sub}</small></span>
      <span class="am num">${j ? yen(Math.round(j)) : x.amount ? "レート未設定" : ""}${x.amount && x.cur !== "JPY" ? `<small>${Number(x.amount).toLocaleString("ja-JP")} ${esc(x.cur)}</small>` : ""}</span></button>`;
  }).join("");
  return `<div class="plis">${rows || '<p class="fol-empty">まだありません。</p>'}</div>
  <div class="pladdw"><button class="plcb" data-a="add">＋ 予約・支払いを追加</button></div>
  ${n < 2 ? "" : `<div class="plsec plwk"><h3 class="plh">割り勘</h3>
    ${(r.tr.length ? r.tr.map((t) => `<div class="plpay"><b>${esc(nameOf(p, t.from))}</b><i>→</i><b>${esc(nameOf(p, t.to))}</b><span class="num">${yen(t.v)}</span></div>`).join("") : '<p class="qhint">精算はありません。</p>')
        + `<details class="pldt"><summary>計算の中身を見る</summary><table><tr><th>メンバー</th><th>払った額</th><th>負担額</th><th>差額</th></tr>
          ${p.members.map((m) => { const v = r.bal.find((x) => x.id === m.id).v; return `<tr><td>${esc(m.name)}</td><td class="num">${yen(Math.round(r.paid[m.id]))}</td><td class="num">${yen(Math.round(r.owed[m.id]))}</td><td class="num ${v > 0 ? "pos" : v < 0 ? "neg" : ""}">${v > 0 ? "+" : v < 0 ? "−" : ""}${yen(Math.abs(v))}</td></tr>`; }).join("")}
          </table><p class="qhint">差額＝払った額−負担額。＋は受け取り、−は支払いです。</p></details>`}
  </div>`}
  ${fx.length ? `<div class="plsec plwk"><details class="pldt plfx" ${RATE_OPEN ? "open" : ""}><summary>為替レート<small>${fx.filter((c) => Number((p.rates || {})[c])).slice(0, 2).map((c) => `1 ${c}＝${Number(p.rates[c])}円`).join("　")}</small></summary>
    ${fx.map((c) => `<div class="plrate"><label for="plr-${c}">1 ${c}<small>${esc(curName(c, p))}</small></label><span>＝</span><input class="pfi" id="plr-${c}" type="number" inputmode="decimal" step="any" min="0" data-rate="${c}" value="${esc((p.rates || {})[c] ?? "")}" placeholder="${used.includes(c) ? "入れてください" : "未設定"}"><span>円</span><i class="plau">${(p.ratesA || {})[c] ? "自動" : "固定"}</i></div>`).join("")}
    <p class="qhint">${used.some((c) => !Number((p.rates || {})[c])) ? '<b class="plneed">レートが空の通貨は、まだ円に換算されていません。</b>' : ""}今のレートが自動で入ります（1日1回更新）。数字を変えるとその値で固定され、空にすると自動に戻ります。旅行が終わると、その時点の値で止まります。<br><a href="https://www.exchangerate-api.com" target="_blank" rel="noopener" style="color:inherit">Rates By Exchange Rate API</a></p></details></div>` : ""}`;
}

function tRefs(p) {
  const arts = (p.refs || []).map((id) => C.art(id)).filter(Boolean);
  return `<div class="plsec plrf"><h3 class="plh">参考にする旅</h3>
    ${arts.length ? `<div class="ogrid plog">${arts.map(C.card).join("")}</div>` : '<p class="qhint">保存した旅から選んで、ここに貼っておけます。</p>'}
    <button class="plcb sm" data-a="refs">${arts.length ? "選び直す" : "＋ 保存した旅から選ぶ"}</button></div>`;
}
// メモ：日にちに関係なく、思いついたことを書いておく場所（行きたい店、持ち物、決めることなど）。
// 1件ずつ分けて持つので、何人かが同時に書いても消えない
function tMemo(p) {
  const ns = p.notes || [], multi = p.members.length > 1;
  return `<div class="plsec plmemo">${ns.map((n) => `<div class="plnt">
      <textarea class="pfi" rows="1" data-note="${esc(n.id)}" placeholder="メモ">${esc(n.text || "")}</textarea>
      <div class="plnf">${multi && n.by ? `<small>${esc(nameOf(p, n.by))}</small>` : "<small></small>"}<button data-a="delnote" data-v="${esc(n.id)}" aria-label="このメモを消す">✕</button></div></div>`).join("")}
    <button class="pldl" data-a="addnote"><span>＋</span>メモを追加</button>
    ${ns.length ? "" : '<p class="qhint">行きたい店、持ち物、決めることなど、日にちに関係なく書いておけます。</p>'}</div>`;
}
function tYotei(p) {
  const ds = dayList(p), t = today();
  if (!ds.length) return '<p class="fol-empty">「基本」で出発日と帰国日を入れると、日ごとの欄が出ます。<br>日程がまだ決まっていないときは、期間を「未定」にすると、日付なしで書けます。</p>';
  return `<div class="plsec">${ds.map((d, i) => `<div class="pday pld"><div class="pdh"><b class="num">DAY ${i + 1}</b><small>${fmtDay(dateOf(p, d))}${dateOf(p, d) === t ? " ・ 今日" : ""}</small>${ds.length > 1 ? `<button class="pldx" data-a="delday" data-v="${i}" aria-label="DAY ${i + 1}を消す">✕</button>` : ""}</div>
    ${p.items.filter((x) => onDay(p, x, d)).map((x) => `<button class="pldi" data-item="${esc(x.id)}">${esc(typeL(x.type))} ・ ${esc(x.name)}</button>`).join("")}
    <textarea class="pfi" rows="1" data-day="${d}" placeholder="${i === 0 ? "行きたい場所、やりたいことなど" : ""}">${esc((p.days || {})[d] || "")}</textarea>
    ${((p.dlinks || {})[d] || []).map((l) => `<div class="plnl"><a href="${esc(l.url)}" target="_blank" rel="noopener"><span>${esc(l.name || linkLabel(l.url))}</span><svg class="plar" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a><button data-dlink="${d}" data-v="${esc(l.id)}" aria-label="リンクを直す">⋯</button></div>`).join("")}
    ${((p.dphotos || {})[d] || []).length ? `<div class="pldp">${p.dphotos[d].map((f) => `<button data-dphoto="${d}" data-v="${esc(f.id)}" aria-label="${esc(f.name)}"><img data-fid="${esc(f.id)}" alt=""></button>`).join("")}</div>` : ""}
    <div class="pldb"><button class="pldl" data-dlink="${d}"><span>＋</span>リンク</button><label class="pldl"><span>＋</span>写真<input type="file" accept="image/*" multiple hidden data-dfile="${d}"></label></div></div>`).join("")}
    <button class="pldl plday" data-a="addday"><span>＋</span>日を追加</button></div>`;
}

// ---------- マップ ----------
// 「予定」のメモと予約の名前から場所を取り出して（記事の投稿と同じ /api/extractPlaces）、地図にピンを立てる。
// 取り出すのは「場所を探す」を押したときだけ（AIを使うので、開くたびには動かさない）。自分で足したピンは、探し直しても消さない。
// ピンは計画に残す：p.pins = [{ id, name, lat, lng, cc, day: 日付か "", kind: "day" | "stay", src: "auto" | "manual" }]
let MAP = null, MAP_MS = {}, PIN_F = "", PIN_BUSY = false, PIN_MSG = "";
const pinSvg = (c) => `<svg width="22" height="29" viewBox="0 0 30 40"><path transform="translate(3,3)" d="M13 1C6.4 1 1 6.2 1 12.6 1 21 13 35 13 35S25 21 25 12.6C25 6.2 19.6 1 13 1Z" fill="#1b2330"/><path d="M13 1C6.4 1 1 6.2 1 12.6 1 21 13 35 13 35S25 21 25 12.6C25 6.2 19.6 1 13 1Z" fill="${c}" stroke="#1b2330" stroke-width="1.8"/><circle cx="13" cy="12.5" r="5" fill="#fff"/></svg>`;
const PIN_DAY = "#1f6f5b", PIN_STAY = "#e2683b";   // 宿だけオレンジ（どこに泊まるかが、ひと目でわかるように）
const pinGroup = (x, ds) => (x.kind === "stay" ? "stay" : ds.includes(x.day) ? x.day : "");
function tMap(p) {
  const ds = dayList(p), pins = p.pins || [], off = !navigator.onLine;
  const groups = [...ds.map((d, i) => ({ k: d, l: `DAY ${i + 1}`, s: fmtDay(dateOf(p, d)) })), { k: "stay", l: "宿", s: "" }, { k: "", l: "そのほか", s: "" }]
    .map((g) => ({ ...g, list: pins.filter((x) => pinGroup(x, ds) === g.k) })).filter((g) => g.list.length);
  if (PIN_F && !groups.some((g) => g.k === PIN_F)) PIN_F = "";
  return `${off ? '<p class="plwarn">圏外のため、地図は出せません。場所の一覧だけ出しています。</p>' : '<div class="plmap" id="plMap"></div>'}
  <div class="plsec plmp">
    <div class="plmb"><button class="plcb sm" data-a="pins" ${PIN_BUSY || off ? "disabled" : ""}>${pins.some((x) => x.src === "auto") ? "予定から場所を探し直す" : "予定と予約から場所を探す"}</button>
      <p class="qhint" id="plPinMsg">${esc(PIN_MSG || (pins.length ? "" : "「予定」のメモと、予約した宿の名前から場所を探して、地図に出します。"))}</p></div>
    ${groups.map((g) => `<div class="plpg"><button class="plph ${PIN_F === g.k ? "on" : ""}" data-pf="${esc(g.k)}"><b class="num">${g.l}</b><small>${g.s}</small><i>この${g.k === "stay" ? "宿" : g.k ? "日" : "場所"}だけ見る</i></button>
      ${g.list.map((x) => `<div class="plpr"><button class="nm" data-pin="${esc(x.id)}"><i class="${x.kind === "stay" ? "st" : ""}"></i><span>${esc(x.name)}</span></button><button data-pindel="${esc(x.id)}" aria-label="${esc(x.name)}を消す">✕</button></div>`).join("")}</div>`).join("")}
    <div class="pladd plpa"><input class="pfi" id="plNewPin" placeholder="場所を自分で追加（例：景福宮）" maxlength="60"><button data-a="addpin" ${off ? "disabled" : ""}>追加</button></div>
    <p class="qhint">${PIN_F ? "選んでいる日（宿）に追加されます。" : "日を選んでから追加すると、その日の場所になります。"}</p>
  </div>`;
}
async function mountMap() {
  const box = root && root.querySelector("#plMap"); if (!box || !P) return;
  const p = P;
  try { await C.loadLeaflet(); } catch (e) { box.innerHTML = '<p class="loading">地図を読み込めませんでした</p>'; return; }
  if (!box.isConnected || P !== p || MAP) return;
  const L = window.L, ds = dayList(p);
  const map = L.map(box, { scrollWheelZoom: false, minZoom: 2, attributionControl: true, zoomControl: false, doubleClickZoom: true });
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 18, className: "tstile" }).addTo(map);
  MAP = map; MAP_MS = {};
  (p.pins || []).forEach((x) => {
    const g = pinGroup(x, ds), lab = g === "stay" ? "宿" : g ? `DAY ${ds.indexOf(g) + 1}` : "";
    const icon = L.divIcon({ className: "tpin", html: pinSvg(x.kind === "stay" ? PIN_STAY : PIN_DAY), iconSize: [22, 29], iconAnchor: [10, 26], popupAnchor: [0, -24] });
    const m = L.marker([x.lat, x.lng], { icon }).addTo(map).bindPopup((lab ? lab + "　" : "") + esc(x.name));
    m._g = g; m.on("click", () => hiRow(x.id));
    MAP_MS[x.id] = m;
  });
  fitPins(true);
}
// 選んでいる日（宿）のピンに合わせて地図を動かす。ほかのピンは薄くする
function fitPins(first) {
  if (!MAP || !P) return;
  const L = window.L, all = Object.values(MAP_MS);
  const on = !!(root && root.querySelector("[data-pf].on"));   // 見出しを押して、日（宿）を選んでいるか
  const show = on ? all.filter((m) => m._g === PIN_F) : all;
  all.forEach((m) => m.setOpacity(show.includes(m) ? 1 : 0.25));
  if (show.length) MAP.fitBounds(L.featureGroup(show).getBounds().pad(0.3), { maxZoom: 14, animate: !first });
  else { const c = COUNTRY_LL[(P.countries || [])[0]] || COUNTRY_LL.japan || [36, 138]; MAP.setView(c, 5); }
}
function hiRow(id) {
  if (!root) return;
  root.querySelectorAll(".plpr").forEach((r) => r.classList.remove("hi"));
  const b = root.querySelector(`[data-pin="${id}"]`); if (!b) return;
  b.parentNode.classList.add("hi"); b.parentNode.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function focusPin(id) {
  const m = MAP_MS[id]; hiRow(id); C.haptic();
  if (!MAP || !m) return;
  const box = root.querySelector("#plMap"); if (box) box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  MAP.flyTo(m.getLatLng(), Math.max(MAP.getZoom(), 13), { duration: 0.6 }); m.openPopup();
}
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// 場所の名前 → 緯度・経度（OpenStreetMap の Nominatim。利用ルール：1秒に1回まで）
async function geocode(q) {
  if (!q) return null;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=en&addressdetails=1&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    const a = await r.json();
    if (a && a.length) return { lat: +(+a[0].lat).toFixed(5), lng: +(+a[0].lon).toFixed(5), cc: (a[0].address || {}).country_code || "" };
  } catch (e) {}
  return null;
}
const pinId = () => "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const setPinMsg = (t) => { PIN_MSG = t; const m = root && root.querySelector("#plPinMsg"); if (m) m.textContent = t; };
async function findPins() {
  if (PIN_BUSY || !P) return;
  const p = P, ds = dayList(p);
  const jobs = ds.map((d) => ({ day: d, kind: "day", text: [((p.days || {})[d] || "").trim(), ...p.items.filter((i) => onDay(p, i, d) && !["doc", "flight", "stay"].includes(i.type)).map((i) => i.name)].filter(Boolean).join("\n") })).filter((j) => j.text);
  const stays = p.items.filter((i) => i.type === "stay" && i.name).map((i) => i.name);
  if (stays.length) jobs.push({ day: "", kind: "stay", text: "泊まる場所：\n" + stays.join("\n") });
  if (!jobs.length) { setPinMsg("「予定」のメモか、宿の予約を先に入れてください。"); return; }
  let tok; try { tok = await auth.currentUser.getIdToken(); } catch (e) { setPinMsg("ログインを確認できませんでした。"); return; }
  const ces = (p.countries || []).map((v) => (cinfo(v) || {}).en).filter(Boolean);
  PIN_BUSY = true; C.haptic();
  if (TAB === "map" && P === p) draw();
  const got = []; let miss = 0;
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    setPinMsg(`場所を探しています…（${i + 1}/${jobs.length}）`);
    try {
      const r = await fetch("/api/extractPlaces", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ text: j.text, country: ces[0] || "", countries: ces }) });
      if (!r.ok) throw 0;
      const places = (((await r.json()) || {}).places || []).slice(0, 8);
      for (const pl of places) {
        const ll = await geocode((pl && pl.query) || (pl && pl.name)); await wait(1100);
        if (!ll) continue;
        const name = String((pl && pl.name) || (pl && pl.query) || "").slice(0, 60);
        if (got.some((x) => x.day === j.day && x.kind === j.kind && Math.abs(x.lat - ll.lat) < 0.0005 && Math.abs(x.lng - ll.lng) < 0.0005)) continue;
        got.push({ id: pinId(), name, lat: ll.lat, lng: ll.lng, cc: ll.cc, day: j.day, kind: j.kind, src: "auto" });
      }
    } catch (e) { miss++; }
  }
  PIN_BUSY = false;
  p.pins = [...(p.pins || []).filter((x) => x.src !== "auto"), ...got];
  touch(p);
  PIN_MSG = got.length ? `${got.length}か所を地図に出しました。ちがう場所は ✕ で消せます。` + (miss ? `（${miss}件は読み取れませんでした）` : "") : "場所を特定できませんでした。下の欄から、自分で追加できます。";
  if (P === p && root && root.isConnected && TAB === "map") draw();
}
async function addPin() {
  const inp = root.querySelector("#plNewPin"), text = (inp.value || "").trim();
  if (!text) { C.toast("場所の名前を入れてください"); return; }
  const p = P, en = ((cinfo((p.countries || [])[0]) || {}).en) || "";
  setPinMsg("探しています…");
  let ll = en ? await geocode(`${text}, ${en}`) : null;
  if (!ll) { if (en) await wait(1100); ll = await geocode(text); }
  if (!ll) { setPinMsg("見つかりませんでした。英語や現地の名前でも試せます。"); return; }
  if (P !== p) return;
  p.pins = [...(p.pins || []), { id: pinId(), name: text.slice(0, 60), lat: ll.lat, lng: ll.lng, cc: ll.cc, day: PIN_F && PIN_F !== "stay" ? PIN_F : "", kind: PIN_F === "stay" ? "stay" : "day", src: "manual" }];
  touch(p); PIN_MSG = ""; C.haptic(); draw();
}

// ---------- 日ごとの写真（時刻表やメモの写真など）----------
// p.dphotos = { 日付: [{ id, name, type, size, path, url }] }。保存の仕方は予約の添付と同じ（この端末のキャッシュ ＋ Storage）
const DPHOTO_MAX = 8;
let THUMB_URLS = [];
async function addDayPhotos(day, list) {
  const p = P; if (!p) return;
  p.dphotos = p.dphotos || {}; const arr = (p.dphotos[day] = p.dphotos[day] || []);
  for (const file of list) {
    if (!/^image\//.test(file.type)) { C.toast("写真を選んでください"); continue; }
    if (arr.length >= DPHOTO_MAX) { C.toast(`写真は1日${DPHOTO_MAX}枚までです`); break; }
    let blob = null;
    try { blob = await resizeImage(file, 1800, 0.86); } catch (e) {}   // 時刻表の小さい字が読めるよう、大きめに残す
    if (!blob) blob = file;
    if (blob.size > FILE_MAX) { C.toast(`${file.name} は大きすぎます`); continue; }
    const fid = "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const meta = { id: fid, name: file.name || "写真", type: blob.type || "image/jpeg", size: blob.size, path: `planfiles/${p.id}/${fid}.jpg`, url: null };
    await cachePut(fid, blob);
    arr.push(meta);
    if (navigator.onLine) upload(p, meta, blob);
  }
  touch(p); C.haptic();
  if (P === p && root && root.isConnected) draw();
}
function removeDayPhoto(day, id) {
  const p = P, arr = ((p.dphotos || {})[day] || []), f = arr.find((x) => x.id === id); if (!f) return;
  p.dphotos[day] = arr.filter((x) => x.id !== id);
  cacheDel(f.id); if (f.url) deleteObject(ref(storage, f.path)).catch(() => {});
  touch(p); draw();
}
// 小さい写真を出す（この端末にあればそれを、なければサーバーの分を出す）
async function fillThumbs() {
  THUMB_URLS.forEach((u) => URL.revokeObjectURL(u)); THUMB_URLS = [];
  if (!root || !P) return;
  const all = Object.values(P.dphotos || {}).flat();
  for (const img of root.querySelectorAll("img[data-fid]")) {
    const f = all.find((x) => x.id === img.dataset.fid); if (!f) continue;
    const blob = await cacheGet(f.id);
    if (!img.isConnected) continue;
    if (blob) { const u = URL.createObjectURL(blob); THUMB_URLS.push(u); img.src = u; } else if (f.url) img.src = f.url;
  }
}

// 日ごとのリンク（名前つき）。名前がなければ、URLを短くして出す
const linkLabel = (u) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
function dlinkSheet(day, id) {
  const list = ((P.dlinks || {})[day] || []), e = id ? list.find((l) => l.id === id) : null;
  C.sheet(`<div class="bsh"><h3>${e ? "リンクを直す" : "リンクを追加"}</h3>${e ? '<button id="plLd" style="color:#c0392b">消す</button>' : ""}</div>
   <div class="bsb plsheet">
    <div class="pf"><label class="qlb" for="plLu">URL</label><input class="pfi" id="plLu" type="url" inputmode="url" autocapitalize="off" autocomplete="off" value="${esc(e ? e.url : "")}" placeholder="https://…"></div>
    <div class="pf"><label class="qlb" for="plLn">名前<span class="po">任意</span></label><input class="pfi" id="plLn" maxlength="40" value="${esc(e ? e.name || "" : "")}" placeholder="例：行きたいカフェ"></div>
   </div><button class="ok" id="plLs">${e ? "保存する" : "追加"}</button>`, (bs) => {
    const g = (i) => bs.querySelector("#" + i);
    const put = (arr) => { P.dlinks = P.dlinks || {}; if (arr.length) P.dlinks[day] = arr; else delete P.dlinks[day]; touch(P); C.closeSheet(); draw(); };
    if (g("plLd")) g("plLd").onclick = () => put(list.filter((l) => l.id !== id));
    g("plLs").onclick = () => {
      let url = (g("plLu").value || "").trim(); const name = (g("plLn").value || "").trim();
      if (!url) { C.toast("URLを入れてください"); return; }
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;
      try { if (!new URL(url).hostname.includes(".")) throw 0; } catch (x) { C.toast("URLの形になっていません"); return; }
      if (!e && list.length >= 10) { C.toast("リンクは1日10個までです"); return; }
      C.haptic();
      put(e ? list.map((l) => (l.id === id ? { ...l, url, name } : l)) : [...list, { id: "l" + Date.now().toString(36), url, name }]);
    };
  });
}

// ---------- 操作 ----------
function onClick(e) {
  if (!P) return;
  const tab = e.target.closest("[data-tab]"); if (tab) { TAB = tab.dataset.tab; C.haptic(); draw(); root.querySelector("#plScroll").scrollTop = 0; return; }
  const item = e.target.closest("[data-item]"); if (item) { itemSheet(item.dataset.item); return; }
  const pd = e.target.closest("[data-pindel]"); if (pd) { P.pins = (P.pins || []).filter((x) => x.id !== pd.dataset.pindel); touch(P); draw(); return; }
  const pn = e.target.closest("[data-pin]"); if (pn) { focusPin(pn.dataset.pin); return; }
  const pf = e.target.closest("[data-pf]"); if (pf) { PIN_F = PIN_F === pf.dataset.pf ? "" : pf.dataset.pf; C.haptic(); root.querySelectorAll("[data-pf]").forEach((b) => b.classList.toggle("on", b.dataset.pf === PIN_F)); fitPins(); return; }
  const dl = e.target.closest("[data-dlink]"); if (dl) { dlinkSheet(dl.dataset.dlink, dl.dataset.v || null); return; }
  const dp = e.target.closest("[data-dphoto]"); if (dp) { const day = dp.dataset.dphoto, f = ((P.dphotos || {})[day] || []).find((x) => x.id === dp.dataset.v); if (f) openFile(f, () => removeDayPhoto(day, f.id)); return; }
  const a = e.target.closest("[data-a]"); if (!a) return;
  const k = a.dataset.a;
  if (k === "post") startPost(P);
  else if (k === "add") itemSheet(null);
  else if (k === "pins") findPins();
  else if (k === "addpin") addPin();
  else if (k === "country") countrySheet();
  else if (k === "refs") refsSheet();
  else if (k === "addnote") {
    P.notes = (P.notes || []).filter((n) => (n.text || "").trim());   // 空のまま残っているメモは片づける
    const id = "n" + Date.now().toString(36); P.notes.push({ id, text: "", by: myMember(P).id });
    draw(); const ta = root.querySelector(`textarea[data-note="${id}"]`); if (ta) ta.focus();
  }
  else if (k === "delnote") { const n = (P.notes || []).find((x) => x.id === a.dataset.v); if (n && (n.text || "").trim() && !confirm("このメモを消しますか？")) return; P.notes = (P.notes || []).filter((x) => x.id !== a.dataset.v); touch(P); draw(); }
  else if (k === "undated") { setUndated(P, !P.undated); touch(P); draw(); }
  else if (k === "addday") { const n = dayList(P).length; if (!n || n >= 60) return; if (byCount(P)) P.nDays = n + 1; else if (rangeLen(P)) P.to = addDays(P.to, 1); else return; touch(P); draw(); }
  else if (k === "delday") {
    const i = Number(a.dataset.v), d = dayList(P)[i], ph = ((P.dphotos || {})[d] || []); if (!d) return;
    const has = ((P.days || {})[d] || "").trim() || ((P.dlinks || {})[d] || []).length || ph.length;
    const cut = !byCount(P) && i < rangeLen(P) && rangeLen(P) > 1;   // 期間の中の日を消すと、帰国日が1日早まる
    if ((has || cut) && !confirm(`DAY ${i + 1} を消しますか？${has ? "\n書いた予定・リンク・写真も消えます。" : ""}${cut ? "\nうしろの日の予定は1日ずつ前につまり、帰国日が1日早まります。" : ""}`)) return;
    ph.forEach((f) => { cacheDel(f.id); if (f.url) deleteObject(ref(storage, f.path)).catch(() => {}); });
    dropDay(P, i); touch(P); draw();
  }
  else if (k === "invite") inviteSheet();
  else if (k === "uninv") { P.inviteIds = (P.inviteIds || []).filter((u) => u !== a.dataset.v); touch(P); draw(); }
  else if (k === "addm") {
    const inp = root.querySelector("#plNewM"), nm = (inp.value || "").trim();
    if (!nm) { C.toast("名前を入れてください"); return; }
    if (P.members.length + (P.inviteIds || []).length >= MEMBER_MAX) { C.toast(`メンバーは${MEMBER_MAX}人までです`); return; }
    P.members.push({ id: "m" + Date.now().toString(36), name: nm }); touch(P); C.haptic(); draw();
  } else if (k === "delm") {
    const id = a.dataset.v, m = P.members.find((x) => x.id === id); if (!m || !isOwner(P)) return;
    if (m.uid) {   // 参加している人：まずアカウントを外す（名前は、割り勘の記録のために残す）
      if (!confirm(`${m.name}さんを、この計画から外しますか？\n名前と支払いの記録は残ります。`)) return;
      P.memberIds = (P.memberIds || []).filter((u) => u !== m.uid); delete m.uid; touch(P); flush(); draw(); return;
    }
    if (P.items.some((i) => i.payer === id || (i.for || []).includes(id))) { C.toast(`${nameOf(P, id)}さんは支払いの記録に入っています。先に予約・支払いを直してください`); return; }
    P.members = P.members.filter((x) => x.id !== id); touch(P); draw();
  }
}
// 入力欄から離れたときの描き直しは、少し待ってからにする
//（欄の外のボタンを押して離れたとき、すぐ描き直すとそのボタンが作り直されて、押したことにならないため）
const later = () => setTimeout(softDraw, 300);
function onChange(e) {
  if (!P) return;
  const t = e.target;
  if (t.dataset.dfile) { const fs = [...t.files]; t.value = ""; if (fs.length) addDayPhotos(t.dataset.dfile, fs); return; }
  if (t.dataset.k) {
    const k = t.dataset.k;
    P[k] = k === "budget" ? (t.value === "" ? null : Math.max(0, Number(t.value) || 0)) : t.value;
    if (k === "from" || k === "to") settleDays(P);
    touch(P); later();
  } else if (t.dataset.rate) {
    const c = t.dataset.rate, v = Math.max(0, Number(t.value) || 0);
    P.rates = P.rates || {}; P.ratesA = P.ratesA || {}; delete P.ratesA[c];   // 自分で入れた値は固定。空にすると、次の描き直しで自動に戻る
    if (v) P.rates[c] = v; else delete P.rates[c];
    touch(P); later();
  }
}
function onInput(e) {
  if (!P) return;
  const t = e.target;
  if (t.dataset.day) { P.days = P.days || {}; P.days[t.dataset.day] = t.value; touch(P); fit(t); }
  else if (t.dataset.note) { const n = (P.notes || []).find((x) => x.id === t.dataset.note); if (n) { n.text = t.value; touch(P); fit(t); } }
  else if (t.dataset.k === "place") { P.place = t.value; touch(P); }
}

// 計画を消す（添付・日ごとの写真も消す）
function deletePlan(p) {
  filesOf(p).forEach((f) => { cacheDel(f.id); if (f.url) deleteObject(ref(storage, f.path)).catch(() => {}); });
  delete DB.plans[p.id]; delete DB.base[p.id]; DB.dirty = DB.dirty.filter((x) => x !== p.id); DB.gone.push(p.id); saveLocal();
  deleteDoc(pdoc(p.id)).then(() => { DB.gone = DB.gone.filter((x) => x !== p.id); saveLocal(); }).catch(() => {});
}
// メニュー：投稿に進む（書いた記事があれば、それを開く）・消す（作った人）／抜ける（参加した人）。計画のページの「…」と、一覧のカードの「…」で同じものを出す
function planMenu(p, after) {
  const own = isOwner(p);
  C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">${esc(titleOf(p))}</h3>
    ${p.articleId ? `<a class="srow" href="#p-${esc(p.articleId)}" data-m="open">この計画から書いた記事を開く</a><button class="srow" data-m="unlink">記事との紐づけを外す</button>` : '<button class="srow" data-m="post">この計画から投稿に進む</button>'}
    ${C.admin ? '<button class="srow" data-m="pdf">PDFにする</button>' : ""}
    <button class="srow red" data-m="${own ? "del" : "leave"}">${own ? "この計画を消す" : "この計画から抜ける"}</button></div>`, (bs) => {
    bs.querySelectorAll("[data-m]").forEach((b) => (b.onclick = async () => {
      const k = b.dataset.m;
      if (k === "open") { C.closeSheet(); return; }
      if (k === "post") { C.closeSheet(); startPost(p); return; }
      if (k === "pdf") { C.closeSheet(); makePdf(p); return; }
      if (k === "unlink") { p.articleId = null; touch(p); C.closeSheet(); after("unlink"); return; }
      if (k === "leave") {
        if (!confirm("この計画から抜けますか？\n名前と支払いの記録は、計画に残ります。")) return;
        C.closeSheet(); if (await leavePlan(p)) { C.toast("計画から抜けました"); after("leave"); }
        return;
      }
      if (!confirm(`この計画を消しますか？\n予約・支払いの記録と添付も消えます。${(p.memberIds || []).length > 1 ? "\n参加している人からも見られなくなります。" : ""}`)) return;
      deletePlan(p);
      C.closeSheet(); C.toast("計画を消しました"); after("del");
    }));
  });
}
// 計画をPDFにする（試作・管理者だけ）：予定（その日の写真つき）・予約と支払い・割り勘・メモを、A4のPDFにまとめる。予約の添付は、画像だけ入れる
const pdfIsImg = (f) => /^image\//.test(f.type || "") || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name || "");
function pdfData(p) {
  const n = p.members.length, ds = dayList(p), len = rangeLen(p);
  const y = (s) => `${D(s).getFullYear()}年${fmtDay(s)}`;
  const days = ds.map((k, i) => ({ label: `DAY ${i + 1}`, date: fmtDay(dateOf(p, k)),
    items: p.items.filter((x) => onDay(p, x, k)).map((x) => `${typeL(x.type)}・${x.name}`),
    text: String((p.days || {})[k] || "").trim(),
    links: ((p.dlinks || {})[k] || []).filter((l) => l && l.url).map((l) => ({ name: l.name || "", url: l.url })) }));
  let total = 0;
  const items = p.items.map((x) => {
    const j = toJPY(x, p), f = x.for || [], other = (x.files || []).filter((v) => !pdfIsImg(v)); total += j || 0;
    const when = x.date ? (isDn(x.date) ? `DAY ${String(x.date).slice(1)}` : fmtDay(x.date)) : "";
    return { type: typeL(x.type), name: x.name || "",
      sub: [when, j && n > 1 ? `${nameOf(p, x.payer)}が払った` : "", j && n > 1 ? (f.length === n ? "全員分" : f.map((id) => nameOf(p, id)).join("・") + "の分") : "", other.length ? "添付：" + other.map((f) => f.name).join("、") : ""].filter(Boolean).join(" ・ "),
      amount: j ? yen(Math.round(j)) : x.amount ? `${Number(x.amount).toLocaleString("ja-JP")} ${x.cur || ""}` : "",
      sub2: j && x.cur !== "JPY" ? `${Number(x.amount).toLocaleString("ja-JP")} ${x.cur}` : "" };
  });
  return { title: titleOf(p),
    period: len ? `${y(p.from)} – ${fmtDay(p.to)}（${len}日間）` : ds.length ? `日程は未定（${ds.length}日分）` : "",
    members: n > 1 ? "メンバー：" + p.members.map((m) => m.name).join("・") : "",
    days: days.some((d, i) => d.items.length || d.text || d.links.length || ((p.dphotos || {})[ds[i]] || []).length) ? days : [],
    items, total: total ? yen(Math.round(total)) : "",
    split: n > 1 ? settle(p).tr.map((t) => ({ from: nameOf(p, t.from), to: nameOf(p, t.to), amount: yen(t.v) })) : [],
    notes: (p.notes || []).map((x) => String(x.text || "").trim()).filter(Boolean) };
}
let PDF_BUSY = false;
async function makePdf(p) {
  if (PDF_BUSY) return; PDF_BUSY = true;
  C.toast("PDFを作っています…");
  try {
    const M = await import("./plan-pdf.js?v=202612081630");
    const data = pdfData(p), ds = dayList(p);
    // 写真：この端末にあればそれを、なければサーバーから取る。取れなかった写真は飛ばす
    const blobOf = async (f) => { let b = await cacheGet(f.id); if (!b && f.url && navigator.onLine) try { const res = await fetch(f.url); if (res.ok) b = await res.blob(); } catch (e) {} return b; };
    for (let i = 0; i < ds.length; i++) if (data.days[i]) data.days[i].photos = (await Promise.all(((p.dphotos || {})[ds[i]] || []).map(blobOf))).filter(Boolean);
    // 予約・支払いに付けた添付：画像はPDFに入れる。画像でないもの（PDFなど）は名前だけ書く
    for (let i = 0; i < p.items.length; i++) data.items[i].photos = (await Promise.all((p.items[i].files || []).filter(pdfIsImg).map(blobOf))).filter(Boolean);
    const r = await M.planPdf(data);
    const name = (titleOf(p).replace(/[\\/:*?"<>|\n]/g, " ").trim().slice(0, 40) || "旅の計画") + ".pdf";
    const file = new File([r.blob], name, { type: "application/pdf" }), url = URL.createObjectURL(r.blob);
    const can = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    // できあがってから、押してもらって共有する（作っている間に待つと、iPhoneは共有の画面を出してくれないことがある）
    C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">PDFができました</h3><p class="qhint" style="margin:0 0 10px">${esc(name)}（${r.pages}ページ・${(r.blob.size / 1048576).toFixed(1)}MB）</p>
      ${can ? '<button class="srow" data-m="share">共有・保存する</button><p class="qhint" style="margin:8px 0 0">共有の画面で「“ファイル”に保存」を選ぶと、この端末に残せます。</p>' : `<a class="srow" href="${url}" download="${esc(name)}">保存する</a>`}</div>`, (bs) => {
      const b = bs.querySelector('[data-m="share"]');
      if (b) b.onclick = async () => { try { await navigator.share({ files: [file] }); C.closeSheet(); } catch (e) { if (e && e.name !== "AbortError") C.toast("共有できませんでした"); } };
    });
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  } catch (e) { console.error(e); C.toast("PDFを作れませんでした"); }
  PDF_BUSY = false;
}
function menu() { planMenu(P, (k) => { if (k === "del") C.back(); else if (k !== "leave") draw(); }); }

// ---------- アカウントの招待（共同投稿と同じ流れ：招待 → 相手が参加する）----------
// p.inviteIds＝招待中の人、p.memberIds＝参加した人、p.people＝その人たちの名前と写真、members[].uid＝名前とアカウントの紐づけ
const MEMBER_MAX = 12;
const av = (p, uid) => { const ph = ((p.people || {})[uid] || {}).ph; return `<span class="plav"${ph ? ` style="background-image:url('${esc(ph)}')"` : ""}></span>`; };
function inviteSheet() {
  const p = P;
  C.sheet(`<div class="shs plsheet"><h3>アカウントを招待</h3>
    <div class="pf"><label class="qlb">ユーザーネーム</label><input class="pfi" id="plIvQ" placeholder="ユーザーネームで探す" autocomplete="off" autocapitalize="off"></div>
    <div class="plivr" id="plIvR"></div>
    <p class="qhint">相手の「旅の計画」に招待が届きます。相手が参加すると、いっしょに書きこめるようになります。</p></div>`, (bs) => {
    const box = bs.querySelector("#plIvR"), found = {}; let t = null;
    bs.querySelector("#plIvQ").oninput = (e) => {
      clearTimeout(t); const q = e.target.value.trim();
      if (!q) { box.innerHTML = ""; return; }
      t = setTimeout(async () => {
        try {
          const snap = await getDocs(query(collection(db, "publicProfiles"), orderBy("nickname"), startAt(q), endAt(q + "\uf8ff"), limit(8)));
          const rows = [];
          snap.forEach((x) => {
            const u = x.id, d = x.data();
            if (u === C.me || (p.inviteIds || []).includes(u) || (p.memberIds || []).includes(u) || !String(d.nickname || "").startsWith(q)) return;
            found[u] = { n: d.nickname || "旅人", ph: d.photoURL || "" };
            rows.push(`<button class="pliv" data-u="${esc(u)}"><span class="plav"${found[u].ph ? ` style="background-image:url('${esc(found[u].ph)}')"` : ""}></span><b>${esc(found[u].n)}</b><small>招待する</small></button>`);
          });
          box.innerHTML = rows.join("") || '<p class="qhint">見つかりませんでした</p>';
        } catch (e) { box.innerHTML = '<p class="qhint">探せませんでした。通信を確かめてください</p>'; }
      }, 250);
    };
    box.onclick = (e) => {
      const b = e.target.closest("[data-u]"); if (!b) return;
      if (p.members.length + (p.inviteIds || []).length >= MEMBER_MAX) { C.toast(`メンバーは${MEMBER_MAX}人までです`); return; }
      const u = b.dataset.u;
      p.inviteIds = [...(p.inviteIds || []), u]; p.people = { ...(p.people || {}), [u]: found[u] };
      touch(p); flush(); C.notify({ toUid: u, type: "plan", articleId: p.id, articleTitle: titleOf(p) });
      C.haptic(); C.closeSheet(); C.toast(`${found[u].n}さんを招待しました`); draw();
    };
  });
}
// 招待された計画に参加する：名前だけで入っている同行者のうち、どれが自分かを選ぶ（割り勘の記録をそのまま引きつぐ）
function joinSheet(inv, done) {
  const free = (inv.members || []).filter((m) => !m.uid);
  if (!free.length) { done(null); return; }   // 名前が先に入っていなければ、選ぶものが無いので、そのまま参加する
  C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">あなたはどれですか？</h3>
    <p class="qhint" style="margin:0 0 6px">既に登録されている名前の中から、該当するものを選択してください。支払記録が引き継がれます。</p>
    ${free.map((m) => `<button class="srow" data-j="${esc(m.id)}">${esc(m.name)}</button>`).join("")}
    <button class="srow" data-j="">どれでもない（新しく入る）</button></div>`, (bs) => {
    bs.querySelectorAll("[data-j]").forEach((b) => (b.onclick = () => { C.closeSheet(); done(b.dataset.j || null); }));
  });
}

function countrySheet() {
  let sel = new Set(P.countries || []), q = "";
  const list = () => COUNTRIES.filter((c) => !q || c.jp.includes(q) || c.en.toLowerCase().includes(q.toLowerCase()))
    .map((c) => `<button class="frow ${sel.has(c.v) ? "on" : ""}" data-c="${esc(c.v)}"><span class="bx"></span><span class="nm">${esc(c.jp)}</span></button>`).join("") || '<p class="qhint" style="padding:14px 0">見つかりませんでした</p>';
  C.sheet(`<div class="bsh"><h3>国を選ぶ</h3></div><input class="pfi" id="plCq" placeholder="国名で探す" autocomplete="off"><div class="bsb" id="plCl" style="min-height:40vh">${list()}</div><button class="ok" id="plCok">決定</button>`, (bs) => {
    const box = bs.querySelector("#plCl");
    bs.querySelector("#plCq").oninput = (e) => { q = e.target.value.trim(); box.innerHTML = list(); };
    box.onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; const v = b.dataset.c; if (sel.has(v)) sel.delete(v); else sel.add(v); b.classList.toggle("on"); };
    bs.querySelector("#plCok").onclick = () => { P.countries = [...sel]; touch(P); C.closeSheet(); draw(); };
  });
}

// 保存した旅から、参考にする旅を選ぶ
function refsSheet() {
  const list = C.savedList(), sel = new Set((P.refs || []).filter((id) => list.some((d) => d.id === id)));
  if (!list.length) { C.sheet('<div class="bsh"><h3>保存した旅から選ぶ</h3></div><p class="qhint" style="padding:6px 0 18px">まだ保存した旅がありません。記事の保存ボタンで保存すると、ここで選べます。</p>'); return; }
  C.sheet(`<div class="bsh"><h3>保存した旅から選ぶ</h3></div><div class="bsb" id="plRl">${list.map((d) => `<button class="frow ${sel.has(d.id) ? "on" : ""}" data-r="${esc(d.id)}"><span class="bx"></span><span class="nm">${esc(d.title || "(無題)")}</span></button>`).join("")}</div><button class="ok" id="plRok">決定</button>`, (bs) => {
    bs.querySelector("#plRl").onclick = (e) => { const b = e.target.closest("[data-r]"); if (!b) return; const v = b.dataset.r; if (sel.has(v)) sel.delete(v); else sel.add(v); b.classList.toggle("on"); };
    bs.querySelector("#plRok").onclick = () => { P.refs = [...sel]; touch(P); C.closeSheet(); draw(); };
  });
}

// 予約・支払いを追加する／直す（下から出るシート）
function itemSheet(id) {
  const p = P, e = id ? p.items.find((i) => i.id === id) : null, multi = p.members.length > 1, st = status(p);
  const lastCur = (p.items.slice().reverse().find((i) => i.amount && i.cur !== "JPY") || {}).cur || localCurs(p)[0];
  const d = e ? JSON.parse(JSON.stringify(e)) : { id: "i" + Date.now().toString(36), type: "stay", name: "", date: st.k === "mid" ? today() : p.from || "", payer: myMember(p).id, amount: "", cur: st.k === "mid" && lastCur ? lastCur : "JPY", jpy: "", for: p.members.map((m) => m.id), link: "", files: [] };
  d.files = d.files || []; d.for = d.for || [];
  const newFiles = [];   // { meta, blob }
  const main = [...new Set([...mainCurs(p), d.cur || "JPY"])];
  const fileRows = () => d.files.map((f, i) => `<div class="plf"><button class="nm" data-open="${i}">${esc(f.name)}</button>${f.url ? "" : "<small>この端末だけ</small>"}<button data-rm="${i}" aria-label="添付を外す">✕</button></div>`).join("");
  const html = `<div class="bsh"><h3>${e ? "直す" : "予約・支払いを追加"}</h3>${e ? '<button id="plDel" style="color:#c0392b">消す</button>' : ""}</div>
   <div class="bsb plsheet">
    <div class="plsn">
      ${multi ? `<div class="plsr"><select class="pfi" id="plPy" aria-label="払った人">${p.members.map((m) => `<option value="${esc(m.id)}" ${m.id === d.payer ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select><b>が</b></div>
      <div class="plcks" id="plFo">${p.members.map((m) => `<button class="plck ${d.for.includes(m.id) ? "on" : ""}" data-v="${esc(m.id)}"><span class="bx"></span>${esc(m.name)}</button>`).join("")}</div>
      <div class="plsr"><b class="pre">の</b><input class="pfi" id="plNm" value="${esc(d.name)}" placeholder="タクシー代" maxlength="60" aria-label="内容"><b>を払って、</b></div>`
      : `<div class="plsr"><input class="pfi" id="plNm" value="${esc(d.name)}" placeholder="例：ホステル 2泊" maxlength="60" aria-label="内容"><b>に</b></div>`}
      <div class="plsr"><select class="pfi cu" id="plCu" aria-label="通貨"><optgroup label="この旅で使う通貨">${main.map((c) => `<option value="${c}" ${c === d.cur ? "selected" : ""}>${c} ${esc(curName(c, p))}</option>`).join("")}</optgroup><optgroup label="ほかの通貨">${CURS.filter(([c]) => !main.includes(c)).map(([c, l]) => `<option value="${c}">${c} ${l}</option>`).join("")}</optgroup></select><input class="pfi" id="plAm" type="number" inputmode="decimal" step="any" min="0" value="${esc(d.amount || "")}" placeholder="4800" aria-label="金額"><b>かかった。</b></div>
    </div>
    <p class="qhint">金額を空にすると、予約の控えや書類だけを残せます（割り勘には入りません）。</p>
    <div class="plg2"><div class="pf"><label class="qlb" for="plTy">種類</label><select class="pfi" id="plTy">${TYPES.map((t) => `<option value="${t.k}" ${t.k === d.type ? "selected" : ""}>${t.l}</option>`).join("")}</select></div>
      <div class="pf"><label class="qlb" for="plDt">日付<span class="po">任意</span></label><div class="pdt"><input type="date" id="plDt" value="${esc(d.date || "")}"></div></div></div>
    <div class="pf"><label class="qlb">スクショ・PDF<span class="po">10MBまで</span></label><div id="plFs">${fileRows()}</div><label class="plcb sm">＋ ファイルを選ぶ<input type="file" id="plFi" accept="image/*,application/pdf" multiple hidden></label></div>
    <div class="pf"><label class="qlb">予約リンク<span class="po">任意</span></label><input class="pfi" id="plLk" type="url" inputmode="url" value="${esc(d.link || "")}" placeholder="https://…">${d.link ? `<a class="qhint lk" href="${esc(d.link)}" target="_blank" rel="noopener">リンクを開く <svg class="plar" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a>` : ""}</div>
   </div><button class="ok" id="plSv">${e ? "保存する" : "追加"}</button>`;
  C.sheet(html, (bs) => {
    const g = (i) => bs.querySelector("#" + i);
    if (g("plFo")) g("plFo").onclick = (ev) => { const c = ev.target.closest(".plck"); if (!c) return; const v = c.dataset.v; d.for = d.for.includes(v) ? d.for.filter((x) => x !== v) : [...d.for, v]; c.classList.toggle("on"); C.haptic(); };
    const drawFiles = () => { g("plFs").innerHTML = fileRows(); };
    g("plFs").onclick = (ev) => {
      const o = ev.target.closest("[data-open]"), r = ev.target.closest("[data-rm]");
      if (o) { const f = d.files[+o.dataset.open]; C.closeSheet(); openFile(f); }
      else if (r) { const f = d.files.splice(+r.dataset.rm, 1)[0]; const k = newFiles.findIndex((x) => x.meta === f); if (k >= 0) newFiles.splice(k, 1); else (d._rm = d._rm || []).push(f); drawFiles(); }
    };
    g("plFi").onchange = (ev) => {
      [...ev.target.files].forEach((file) => {
        if (!/^image\/|^application\/pdf$/.test(file.type)) { C.toast("画像かPDFを選んでください"); return; }
        if (file.size > FILE_MAX) { C.toast(`${file.name} は10MBをこえています`); return; }
        const fid = "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const ext = (file.name.match(/\.[A-Za-z0-9]{1,5}$/) || [""])[0].toLowerCase();
        const meta = { id: fid, name: file.name, type: file.type, size: file.size, path: `planfiles/${p.id}/${fid}${ext}`, url: null };
        d.files.push(meta); newFiles.push({ meta, blob: file });
      });
      ev.target.value = ""; drawFiles();
    };
    if (g("plDel")) g("plDel").onclick = () => {
      if (!confirm("この1件を消しますか？")) return;
      (e.files || []).forEach((f) => { cacheDel(f.id); if (f.url) deleteObject(ref(storage, f.path)).catch(() => {}); });
      p.items = p.items.filter((i) => i.id !== e.id); touch(p); C.closeSheet(); draw();
    };
    g("plSv").onclick = async () => {
      const name = g("plNm").value.trim(), amount = Math.max(0, Number(g("plAm").value) || 0), cur = g("plCu").value;
      d.type = g("plTy").value; if (multi) d.payer = g("plPy").value;
      if (!name) { C.toast("内容を入れてください"); g("plNm").focus(); return; }
      if (d.type === "doc" && amount) { C.toast("書類には金額を入れられません。種類を選び直してください"); return; }
      if (amount && multi && !d.for.length) { C.toast("誰の分かを、1人以上選んでください"); return; }
      const jpy = null;   // 円での上書きはやめた（あとで通貨を円にして、数字を打ち直せばよい）
      const needRate = amount && cur !== "JPY" && !jpy && !Number((p.rates || {})[cur]) && !(FX && FX.r && Number(FX.r[cur]));   // 自動で入る通貨なら、案内は出さない
      const rm = d._rm || []; delete d._rm;
      Object.assign(d, { name, amount: amount || 0, cur: amount ? cur : "JPY", jpy, date: g("plDt").value || (isDn(d.date) ? d.date : ""), link: g("plLk").value.trim(), payer: multi ? d.payer : myMember(p).id, for: amount ? (multi ? d.for : [myMember(p).id]) : [] });
      const k = p.items.findIndex((i) => i.id === d.id);
      if (k >= 0) p.items[k] = d; else p.items.push(d);
      for (const x of newFiles) await cachePut(x.meta.id, x.blob);
      touch(p); C.haptic(); C.closeSheet(); draw();
      if (needRate) C.toast(`下の「為替レート」に、1 ${cur} が何円かを入れてください`);
      rm.forEach((f) => { cacheDel(f.id); if (f.url) deleteObject(ref(storage, f.path)).catch(() => {}); });
      newFiles.forEach((x) => { if (navigator.onLine) upload(p, x.meta, x.blob); });
    };
  });
}
