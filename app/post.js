// Tabistock アプリ版：旅程の投稿・編集（1画面1ステップ）
// 保存の中身はサイトと共通（../post-core.js）。保存されるデータの形はサイトの post.html と同じ。
import { auth, db } from "../firebase-config.js";
import { doc, getDoc, addDoc, collection, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  COUNTRIES, STYLES, COST_ITEMS, PREF_GROUPS, MOVE_MODES, REGION_JP, COUNTRY_LL, COUNTRY_ISO, BUDGETS,
  esc, yen, cinfo, budgetFromYen, derivePrefs
} from "../tabistock-render.js";
import {
  SERVICE_CATS, COUNTRY_YOMI, acNorm, airlineMatches, daysVOf, nightsOf, currencyOf, languageOf, saveArticle, loadMyTransits, saveTransit, loadMyTrips
} from "../post-core.js";
import { costHead } from "../stay-cost.js";
import { collab, initCollabBox, loadCollabFrom, isMember, sameMembers, currentMembers, membersOf } from "../collab.js";

let C = null;          // app.js から渡される道具（bar / back / toast / haptic / シート / Leaflet など）
let F = null;          // フォームの中身
let S = null;          // 画面の状態
let root = null;       // このページの要素

const SAFETY = ["とても安全", "比較的安全", "普通", "やや注意が必要", "注意が必要"];
const STYLE_HEADS = { solo: "誰と行くか", nature: "旅のスタイル" };
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const AS_KEY = (uid, id, kind) => `tabistock-app-post-v1:${uid}:${id || (kind === "transit" ? "new-transit" : "new")}`;

const newLeg = () => ({ mode: "", trip: "oneway", from: "", to: "", transit: "", airline: "", price: "" });
// 地図のピンの、編集画面での呼び名。名前を付けていないピンのうち、写真の位置情報から入れたものは「◯枚目の写真」と出す
// （これは編集画面の中だけの呼び名。公開した記事の地図では、名前のないピンには名前を出さない）
const plLabel = (p) => p.name || (p.ph ? `**${p.ph}枚目の写真**` : "名前なしのピン");
const newDay = () => ({ summary: "", text: "", photos: [], places: [], open: false });
function blank() {
  return {
    countries: [], prefectures: [], notFromJapan: false, styles: [], dateStart: "", dateEnd: "",
    title: "", lead: "", safety: "", difficulty: 3, hero: [],
    costs: {}, legs: [newLeg()], flightWhen: "", flightSite: "",
    svc: {}, svcOther: {}, days: [newDay()], comment: "", agodaUrl: "", transitSel: null,
    // トランジット記事用
    airport: "", layover: "", body: "", places: [], parentId: null,
    planId: null   // 旅の計画から書き始めたときの、計画のID（記事には保存しない）
  };
}
const isDom = () => F.countries.length > 0 && F.countries.every((v) => v === "japan");
const isLocal = () => !isDom() && !!F.notFromJapan;
const isMove = () => isDom() || isLocal();
const total = () => COST_ITEMS.reduce((t, it) => t + (Number(F.costs[it.k]) || 0), 0);
const legFilled = (l) => [l.from, l.to, l.transit, l.airline, l.price].some((x) => String(x || "").trim());

// 入力例（国内／旅の途中から／海外）
const EX = {
  title: ["例：京都・大阪2泊3日｜青春18きっぷで巡る学生旅", "例：ベルギー留学中にヘルシンキ3泊｜学生ひとり旅", "例：モンゴル5泊6日｜大学生ひとり旅"],
  lead: ["例：鈍行列車で古都と食い倒れの街を巡る節約旅", "例：ブリュッセルから格安便で。冬のフィンランドをサウナ巡り", "例：ゴビ砂漠、バヤンザグ、ゲル泊を巡る冒険旅"],
  when: ["例：出発の1週間前", "例：出発の3週間前", "例：出発の2ヶ月前"],
  site: ["例：えきねっと／EX予約", "例：Skyscanner／Omio", "例：Trip.com"],
  from: ["例：東京", "例：ブリュッセル", "例：大阪"],
  to: ["例：京都", "例：ヘルシンキ", "例：上海"],
  air: ["例：JR東海／WILLER", "例：Ryanair／FlixBus", "例：ANA／エミレーツ"],
  sum: ["例：新幹線で京都へ。伏見稲荷と清水寺", "例：ブリュッセルから飛行機でヘルシンキへ", "例：上海経由でウランバートルへ"],
  comment: ["例：紅葉シーズンの京都は朝早く動くのが正解。バスは混むので電車と徒歩がおすすめ…", "例：ヨーロッパ内はLCCとバスで安く動ける。預け荷物の追加料金には要注意…", "例：4月でも朝晩はかなり寒いので防寒着は必須です。英語はほとんど通じないので…"]
};
const ex = (k) => EX[k][isDom() ? 0 : isLocal() ? 1 : 2];

const TRIP_STEPS = [
  { k: "basic", t: () => "基本情報", h: () => "行った国と時期、記事の一番上に出るタイトルや写真です。" },
  { k: "cost", t: () => "費用", h: () => "実際にかかった金額（円）。合計から予算が自動で決まります。" },
  { k: "move", t: () => (isMove() ? "移動" : "航空券"), h: () => (isMove() ? "区間ごとに手段と値段を書けます。" : "周遊で何回か取った場合は航路を追加できます。") },
  { k: "svc", t: () => "利用サービス", h: () => "使ったサービスを選んでください。無いものは「その他」に。" },
  { k: "days", t: () => "日程", h: () => "各日を一言で（必須）。文章・写真・場所は「＋」から。" },
  { k: "finish", t: () => "仕上げ", h: () => "投稿者コメントを書いたら完成です。" }
];
// トランジット記事（乗り継ぎの記録）は3ステップ
const TRANSIT_STEPS = [
  { k: "t_basic", t: () => "基本情報", h: () => "経由した国・空港と、乗り継ぎの時間です。" },
  { k: "t_rec", t: () => "乗り継ぎの記録", h: () => "空港での過ごし方や、市内に出たならその様子を。写真と場所も残せます。" },
  { k: "t_finish", t: () => "仕上げ", h: () => "どの旅行のときの乗り継ぎかを紐付けると、旅程の記事にも表示されます。" }
];
let STEPS = TRIP_STEPS;

// ---------- チェック（サイトの validate と同じ項目） ----------
function checks() {
  if (S.kind === "transit") return [
    { s: 0, l: "経由した国", ok: F.countries.length > 0 },
    { s: 0, l: "空港名", ok: !!F.airport.trim() },
    { s: 0, l: "乗り継ぎ時間", ok: !!F.layover }
  ];
  const dom = isDom(), move = isMove();
  const legs = F.legs.filter(legFilled);
  const filled = F.days.filter((d) => d.summary.trim()).length;
  return [
    { s: 0, k: "where", l: "国", ok: F.countries.length > 0 },
    ...(dom ? [{ s: 0, k: "where", l: "都道府県", ok: F.prefectures.length > 0 }] : []),
    { s: 0, k: "where", l: "旅行時期", ok: !!(F.dateStart && F.dateEnd && daysVOf(F.dateStart, F.dateEnd)) },
    { s: 0, k: "where", l: "旅スタイル", ok: F.styles.length > 0 },
    { s: 0, k: "hero", l: "トップ写真", ok: F.hero.length > 0 },
    { s: 0, k: "title", l: "タイトル", ok: !!F.title.trim() },
    { s: 0, k: "lead", l: "リード文", ok: !!F.lead.trim() },
    ...(!dom ? [{ s: 0, k: "facts", l: "治安", ok: !!F.safety }] : []),
    { s: 1, k: "cost", l: "費用", ok: total() > 0 },
    { s: 2, k: "move", l: move ? "移動（1区間以上）" : "航空券（1航路以上）", ok: legs.length > 0 },
    ...(!move ? [{ s: 2, k: "move", l: "予約時期", ok: !!F.flightWhen.trim() }, { s: 2, k: "move", l: "予約サイト", ok: !!F.flightSite.trim() }] : []),
    { s: 4, k: "days", l: `日程の一言（${filled}/${F.days.length}日）`, ok: F.days.length > 0 && filled === F.days.length },
    { s: 5, k: "comment", l: "投稿者コメント", ok: !!F.comment.trim() }
  ];
}
const stepOk = (i) => checks().filter((c) => c.s === i).every((c) => c.ok);

// ---------- 保存する形へ ----------
function toData() {
  const dom = isDom(), move = isMove(), t = total();
  const costs = {}; COST_ITEMS.forEach((it) => (costs[it.k] = Number(F.costs[it.k]) || 0));
  const flights = F.legs.filter(legFilled).map((l) => {
    const stops = l.transit ? l.transit.split(/[、,]/).map((s) => s.trim()).filter(Boolean) : [];
    const seq = [l.from.trim(), ...stops, l.to.trim()].filter(Boolean);
    return {
      route: seq.join(` ${l.trip === "round" ? "↔" : "→"} `), from: l.from.trim(), to: l.to.trim(), transit: l.transit.trim(),
      trip: l.trip, airline: l.airline.trim(), price: Number(l.price) || 0,
      mode: move ? (l.mode || (dom ? "shinkansen" : "plane")) : "plane"
    };
  });
  const services = [];
  SERVICE_CATS.forEach((cat) => {
    const items = [...(F.svc[cat.k] || [])];
    (F.svcOther[cat.k] || "").split(/[、,]/).map((s) => s.trim()).filter(Boolean).forEach((s) => items.push(s));
    if (items.length) services.push({ label: cat.k, items });
  });
  return {
    author: S.nickname,
    countries: F.countries.slice(), region: F.countries[0] ? (cinfo(F.countries[0]) || {}).r || "" : "",
    prefectures: dom ? F.prefectures.slice() : [], notFromJapan: isLocal(),
    budget: t > 0 ? budgetFromYen(t) : "", days_v: daysVOf(F.dateStart, F.dateEnd), styles: F.styles.slice(),
    title: F.title.trim(), lead: F.lead.trim(), dateStart: F.dateStart, dateEnd: F.dateEnd,
    currency: dom ? "" : currencyOf(F.countries), language: dom ? "" : languageOf(F.countries), safety: dom ? "" : F.safety,
    difficulty: F.difficulty,
    costs, flights, flightWhen: F.flightWhen.trim(), flightSite: F.flightSite.trim(),
    services, comment: F.comment.trim(), agodaUrl: (F.agodaUrl || "").trim(),
    heroPhotos: F.hero.slice(),
    days: F.days.map((d) => ({
      date: "", summary: d.summary.trim(), text: d.text.trim(), photos: d.photos.slice(),
      places: d.places.map((p) => ({ name: p.name || "", lat: p.lat, lng: p.lng, cc: p.cc || "", ...(p.ph && !p.name ? { ph: p.ph } : {}) })),
      lat: d.places.length ? d.places[0].lat : null, lng: d.places.length ? d.places[0].lng : null
    }))
  };
}
// プレビュー用：入力中の内容を、記事ページがそのまま描ける形にする（写真はまだアップロードしていないので端末内のURLを使う）
function previewData() {
  const pv = (arr) => arr.map((it) => it.url || (it.file ? (it._full = it._full || URL.createObjectURL(it.file)) : "")).filter(Boolean);
  if (S.kind === "transit") {
    const t = toTransit();
    return { type: "transit", status: "draft", authorId: C.me, authorNickname: S.nickname, countries: t.country ? [t.country] : [], region: t.region,
      airport: t.airport, layover: t.layover, title: t.title, body: t.body, heroUrls: pv(F.hero), places: t.places };
  }
  const d = toData();
  return { ...d, status: "draft", authorId: C.me, authorNickname: S.nickname, heroUrls: pv(F.hero),
    days: d.days.map((x, i) => ({ ...x, date: dayDate(i), photoUrls: pv(F.days[i].photos) })) };
}
function toTransit() {
  const c = F.countries[0] || "";
  return {
    author: S.nickname, country: c, region: c ? (cinfo(c) || {}).r || "" : "",
    airport: F.airport.trim(), layover: F.layover, title: F.title.trim(), body: F.body.trim(),
    photos: F.hero.slice(), places: F.places.map((p) => ({ name: p.name || "", lat: p.lat, lng: p.lng })), parentId: F.parentId || null
  };
}
function fromTransit(a) {
  const f = blank();
  Object.assign(f, {
    countries: (a.countries || []).filter((v) => cinfo(v)).slice(0, 1), airport: a.airport || "", layover: a.layover ? String(a.layover) : "",
    title: a.title || "", body: a.body || "", hero: (a.heroUrls || []).map((url) => ({ url })),
    places: (a.places || []).filter((p) => p && typeof p.lat === "number" && typeof p.lng === "number").map((p) => ({ name: p.name || "", lat: p.lat, lng: p.lng })),
    parentId: a.parentId || null
  });
  return f;
}
// 記事（Firestore）→ フォーム
function fromDoc(a) {
  const f = blank();
  Object.assign(f, {
    countries: (a.countries || []).filter((v) => cinfo(v)), prefectures: derivePrefs(a).slice(), notFromJapan: !!a.notFromJapan,
    styles: (a.styles || []).slice(), dateStart: a.dateStart || "", dateEnd: a.dateEnd || "",
    title: a.title || "", lead: a.lead || "", safety: a.safety || "", difficulty: a.difficulty || 3,
    hero: (a.heroUrls || []).map((url) => ({ url })),
    flightWhen: a.flightWhen || "", flightSite: a.flightSite || "", comment: a.comment || "", agodaUrl: a.agodaUrl || ""
  });
  COST_ITEMS.forEach((it) => { const v = (a.costs || {})[it.k]; if (v) f.costs[it.k] = String(v); });
  f.legs = (a.flights || []).map((x) => {
    let from = x.from || "", to = x.to || "", trip = x.trip || "", transit = x.transit || "";
    if (!from && !to && !trip && x.route) {   // 旧形式（route の文字列だけ）
      trip = /↔|⇄|⇔/.test(x.route) ? "round" : "oneway";
      const parts = x.route.split(/\s*(?:↔|⇄|⇔|→|⇒|⇨)\s*/).filter(Boolean);
      from = parts[0] || ""; to = parts.length > 1 ? parts[parts.length - 1] : ""; transit = parts.slice(1, -1).join("、");
    }
    return { mode: x.mode || "", trip: trip === "round" ? "round" : "oneway", from, to, transit, airline: x.airline || "", price: x.price ? String(x.price) : "" };
  });
  if (!f.legs.length) f.legs = [newLeg()];
  (a.services || []).forEach((s) => {
    const cat = SERVICE_CATS.find((c) => c.k === s.label); if (!cat) return;
    const others = [];
    (s.items || []).forEach((it) => { if (cat.opts.includes(it)) (f.svc[cat.k] = f.svc[cat.k] || []).push(it); else others.push(it); });
    if (others.length) f.svcOther[cat.k] = others.join("、");
  });
  f.days = (a.days || []).map((d) => {
    let places = Array.isArray(d.places) ? d.places.filter((p) => p && typeof p.lat === "number" && typeof p.lng === "number").map((p) => ({ name: p.name || "", lat: p.lat, lng: p.lng, cc: p.cc || "", ...(p.ph ? { ph: +p.ph } : {}) })) : [];
    if (!places.length && typeof d.lat === "number" && typeof d.lng === "number") places = [{ name: "", lat: d.lat, lng: d.lng, cc: "" }];
    const photos = (d.photoUrls || []).map((url) => ({ url }));
    return { summary: d.summary || "", text: d.text || "", photos, places, open: !!(d.text || photos.length || places.length) };
  });
  if (!f.days.length) f.days = [newDay()];
  return f;
}

// ---------- 自動保存（この端末だけ。写真ファイルは保存しない） ----------
function snap(f = F) {
  const strip = (arr) => arr.filter((it) => it.url).map((it) => ({ url: it.url }));
  return { ...f, hero: strip(f.hero), days: f.days.map((d) => ({ ...d, photos: strip(d.photos) })) };
}
const sig = (f) => JSON.stringify(snap(f));
let asTimer = null;
function dirty() {
  S.dirty = true;
  clearTimeout(asTimer);
  asTimer = setTimeout(autosave, 1200);
  drawProg();
}
function autosave() {
  clearTimeout(asTimer);
  if (!S || !S.uid || S.paused) return;
  try {
    const now = sig();
    if (now === S.base) localStorage.removeItem(S.asKey);
    else localStorage.setItem(S.asKey, JSON.stringify({ at: Date.now(), data: snap(), newPhotos: countNew() }));
  } catch (e) {}
}
const countNew = () => F.hero.filter((x) => x.file).length + F.days.reduce((t, d) => t + d.photos.filter((x) => x.file).length, 0);

// ---------- ページ ----------
// 投稿画面は重ねて開けるので（旅程の仕上げ → トランジットを追加 など）、
// 閉じたときに1つ前の投稿画面の状態に戻す
export async function pagePost(el, arg, ctx) {
  const prev = S ? { C, F, S, root, STEPS } : null;
  await openPost(el, arg, ctx);
  const mine = S;
  if (prev && mine) mine.stacked = true;
  // 写真を選んだあと、保存（アップロード）する前に戻ろうとしたら確かめる。写真ファイルはこの端末にも残せないため
  const prevGuard = window.tsBackGuard;
  window.tsBackGuard = () => {
    if (S !== mine || S.saving) return true;
    const n = countNew();
    return !n || confirm(`まだ保存していない写真が${n}枚あります。\nこのまま戻ると、選んだ写真は消えます（文章などの入力は残ります）。\n写真を残すには、キャンセルして「下書き保存」を押してください。\n\n戻りますか？`);
  };
  return () => {
    window.tsBackGuard = prevGuard;
    if (S === mine) { clearTimeout(asTimer); autosave(); }
    if (prev) ({ C, F, S, root, STEPS } = prev);
    else S = null;
  };
}
async function openPost(el, arg, ctx) {
  C = ctx; root = el;
  // arg … ""（旅程の新規） / "記事ID"（編集） / "transit"・"transit~旅程ID"（トランジットの新規。旅程IDがあれば最初から紐付け）
  let editId = arg || null, kind = "trip", presetParent = null;
  if (/^transit(~|$)/.test(arg || "")) { kind = "transit"; presetParent = arg.split("~")[1] || null; editId = null; }
  S = { step: 0, kind, edit: null, uid: ctx.me, nickname: "", isAdmin: false, transits: [], trips: [], dirty: false, asKey: "", base: "", paused: false };
  F = blank();
  STEPS = kind === "transit" ? TRANSIT_STEPS : TRIP_STEPS;
  Object.assign(collab, { me: null, ownerId: null, ids: [], invites: [], origInvites: [], tags: [], origTags: [], canManage: true });
  const T0 = kind === "transit" ? "トランジットを投稿" : "旅程を投稿";
  if (!ctx.me) { el.innerHTML = C.bar(T0) + '<div class="ps under2"><p class="fol-empty"><a href="#x-login">ログイン</a>すると投稿できます。</p></div>'; return; }
  el.innerHTML = C.bar(editId ? "投稿を編集" : T0) + '<div class="ps"><p class="loading" style="padding-top:140px">読み込み中…</p></div>';
  try {
    const u = await getDoc(doc(db, "users", ctx.me));
    S.nickname = (u.exists() && u.data().nickname) || (auth.currentUser && auth.currentUser.displayName) || "";
  } catch (e) {}
  try { S.isAdmin = (await getDoc(doc(db, "admins", ctx.me))).exists(); } catch (e) {}
  if (editId) {
    let a = null;
    try { const s = await getDoc(doc(db, "articles", editId)); if (s.exists()) a = s.data(); } catch (e) {}
    if (!a) { el.innerHTML = C.bar("投稿を編集") + '<div class="ps under2"><p class="empty">記事が見つかりませんでした</p></div>'; return; }
    if (!isMember(a, ctx.me) && !S.isAdmin) { el.innerHTML = C.bar("投稿を編集") + '<div class="ps under2"><p class="empty">この記事を編集する権限がありません</p></div>'; return; }
    if (a.type === "transit") { S.kind = "transit"; STEPS = TRANSIT_STEPS; F = fromTransit(a); }
    else F = fromDoc(a);
    S.edit = { id: editId, status: a.status || "pending", createdAt: a.createdAt || null, publishedAt: a.publishedAt || null, authorNickname: a.authorNickname || "" };
    collab.me = ctx.me;
    loadCollabFrom(a, { isAdmin: S.isAdmin });
    // 旅の計画から書き始めた記事なら、計画のときのメモをDAYカードにまた出す
    if (S.kind === "trip") { try { const M = await import("./plan.js?v=202612210735"); const pm = M.memosFor(ctx.me, editId); if (pm) { F.planId = pm.planId; F.days.forEach((d, i) => { if (pm.days[i]) d.memo = pm.days[i]; }); } } catch (e) {} }
  } else {
    collab.me = ctx.me; collab.ownerId = ctx.me;
    // 旅の計画の「投稿する」から来たとき：国・期間・費用（自分の分）を入れ、DAYカードに計画のメモを出す
    if (kind === "trip") {
      let pre = null;
      try { pre = JSON.parse(sessionStorage.getItem("tbs-plan-prefill") || "null"); sessionStorage.removeItem("tbs-plan-prefill"); } catch (e) {}
      if (pre && pre.planId) {
        F.planId = pre.planId;
        F.countries = (pre.countries || []).filter((v) => cinfo(v));
        F.dateStart = pre.dateStart || ""; F.dateEnd = pre.dateEnd || "";
        F.styles = (pre.styles || []).filter((v) => STYLES.some((x) => x.v === v));
        Object.keys(pre.costs || {}).forEach((k) => { if (COST_ITEMS.some((it) => it.k === k) && Number(pre.costs[k]) > 0) F.costs[k] = String(pre.costs[k]); });
        // 計画のマップで出した場所も、日ごとに引き継ぐ（記事の地図にそのままピンが立つ）
        if ((pre.days || []).length) F.days = pre.days.map((memo, i) => { const pl = ((pre.places || [])[i] || []).filter((x) => x && isFinite(x.lat) && isFinite(x.lng)).slice(0, 12); return { ...newDay(), memo: memo || "", ...(pl.length ? { places: pl.map((x) => ({ name: String(x.name || "").slice(0, 60), lat: +x.lat, lng: +x.lng, cc: x.cc || "" })) } : {}) }; });
      }
    }
    // 旅程から「トランジットを追加」で来たときは、その旅程に紐付け、共同投稿のメンバーもそろえておく
    if (presetParent) {
      try {
        const ps = await getDoc(doc(db, "articles", presetParent));
        if (ps.exists() && ps.data().type !== "transit" && isMember(ps.data(), ctx.me)) {
          F.parentId = presetParent;
          F.countries = [];
          collab.invites = membersOf(ps.data()).filter((u) => u !== ctx.me);
        }
      } catch (e) {}
    }
  }
  S.asKey = AS_KEY(ctx.me, S.edit && S.edit.id, S.kind);
  S.base = sig();
  shell();
  if (S.kind === "transit") loadMyTrips(ctx.me).then((l) => { S.trips = l; if (STEPS[S.step].k === "t_finish") drawStep(); }).catch(() => {});
  else loadMyTransits(ctx.me).then((l) => { S.transits = l; if (F.transitSel === null) F.transitSel = l.filter((t) => editId && t.parentId === editId).map((t) => t.id); if (S.orig) { if (S.orig.transitSel === null) S.orig.transitSel = l.filter((t) => editId && t.parentId === editId).map((t) => t.id); S.base = sig(S.orig); } else S.base = sig(); if (S.live) drawTransits(); else if (STEPS[S.step].k === "finish") drawStep(); }).catch(() => {});
  // 前回の入力が残っていれば
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(S.asKey) || "null"); } catch (e) {}
  if (saved && saved.data && JSON.stringify(saved.data) !== S.base) banner(saved);
  else if (saved) { try { localStorage.removeItem(S.asKey); } catch (e) {} }
}

function shell() {
  const editing = !!S.edit;
  const title = editing ? (S.edit.status === "draft" ? "下書きを編集" : "投稿を編集") : S.kind === "transit" ? "トランジットを投稿" : "旅程を投稿";
  // 記事の見た目のまま編集する画面：旅程の投稿・編集は、みんなこの画面から始まる（2026-12-10 に管理者だけの試作から全員へ）。
  // 右上のボタンで、今までのステップ式にいつでも戻せる（選んだ方は端末が覚える）。トランジット記事はステップ式のまま
  const canLive = S.kind === "trip";
  S.live = canLive && liveWanted();
  S.panel = null;
  // 一番上の一言（「公開される記事と同じ形です…」）は、この端末ではじめて開いた1回だけ出す
  if (S.live && S.note === undefined) { try { S.note = !localStorage.getItem("tbs-post-note"); localStorage.setItem("tbs-post-note", "1"); } catch (e) { S.note = false; } }
  const modeBtn = canLive ? `<button class="ppvw lvmode" id="pMode">${S.live ? "ステップ式" : "記事で編集"}</button>` : "";
  if (S.live) root.innerHTML = C.bar(title, '<button class="ppvw" id="pPv">プレビュー</button>' + modeBtn)
    + '<div class="ps pform plive" id="pScroll"><div id="pBan"></div><div class="pbd" id="pBody"></div></div>'
    + '<div class="pfoot"><button class="pdr" id="pDraft">下書き保存</button><button class="pnx" id="pNext"></button></div>';
  else root.innerHTML = C.bar(title, '<button class="ppvw" id="pPv">プレビュー</button>' + modeBtn + '<button class="pstn" id="pStepBtn"></button>')
    + `<div class="pprog" id="pProg">${STEPS.map(() => "<i></i>").join("")}</div>`
    + '<div class="ps pform" id="pScroll"><div id="pBan"></div><div id="pAnim"><div class="phd" id="pHead"></div><div class="pbd" id="pBody"></div></div></div>'
    + `<div class="pfoot"><button class="pbk" id="pPrev" aria-label="前のステップへ"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>戻る</button><button class="pdr" id="pDraft">下書き保存</button><button class="pnx" id="pNext"></button></div>`;
  if (!S.live) root.querySelector("#pStepBtn").onclick = stepSheet;
  root.querySelector("#pPv").onclick = () => C.preview(previewData());
  root.querySelector("#pDraft").onclick = () => submit("draft");
  if (!S.live) root.querySelector("#pPrev").onclick = () => goStep(S.step - 1);
  root.querySelector("#pNext").onclick = () => { if (!S.live && S.step < STEPS.length - 1) goStep(S.step + 1); else submit("publish"); };
  if (canLive) root.querySelector("#pMode").onclick = () => {
    // 「前回の入力が残っています」が出ている間は切り替えない（画面を作り直すと、その案内が消えてしまうため）
    if (S.paused) { C.toast("先に「続きから」か「消す」を選んでください"); return; }
    try { localStorage.setItem(LIVE_KEY, S.live ? "0" : "1"); } catch (e) {}
    C.haptic(); shell();
  };
  // 戻るボタン：この端末に保存してから閉じる
  root.querySelector("[data-back]").addEventListener("click", () => { if (S.dirty && !countNew()) { autosave(); if (!S.paused) C.toast("入力内容はこの端末に残しました"); } }, true);
  // 画面を作り直しても（ステップ式 ⇄ 記事で編集）、入力の受け取りは1回だけ付ける
  if (!root._pw) {
    root._pw = true;
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    linkDates(root);
    root.addEventListener("click", onClick);
    root.addEventListener("pointerdown", onPhDown);
    root.addEventListener("contextmenu", (e) => { if (e.target.closest && e.target.closest(".pth")) e.preventDefault(); });
    // タイトルやDAYの一言は1行だけ：改行のキーは「入力おわり」にする（日本語の変換中は何もしない）
    root.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && e.target.classList && e.target.classList.contains("lv1")) { e.preventDefault(); e.target.blur(); } });
  }
  drawStep();
}
// ステップの切り替え：今の画面を進む方向へ流しながら消し、次の画面を反対側からゆっくり出す
let stepAnim = null;
function goStep(i) {
  if (S.live) { const c = checks().find((x) => x.s === i && !x.ok); liveGo(c ? c.k : ["title", "cost", "move", "svc", "days", "comment"][i] || "title"); return; }
  i = Math.max(0, Math.min(STEPS.length - 1, i));
  if (i === S.step) return;
  const dir = i > S.step ? 1 : -1;
  S.step = i; C.haptic();
  const box = root.querySelector("#pAnim"), sc = root.querySelector("#pScroll");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!box.animate || reduce) { drawStep(); sc.scrollTop = 0; return; }
  if (stepAnim) stepAnim.cancel();
  const ease = "cubic-bezier(.3,.7,.3,1)";
  stepAnim = box.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-28 * dir}px)` }], { duration: 170, easing: "ease-in", fill: "forwards" });
  const out = stepAnim;
  out.onfinish = () => {
    drawStep(); sc.scrollTop = 0;
    out.cancel();   // 消すときの「透明のまま」を外してから、次の画面を出す
    stepAnim = box.animate([{ opacity: 0, transform: `translateX(${36 * dir}px)` }, { opacity: 1, transform: "none" }], { duration: 380, easing: ease });
    stepAnim.onfinish = () => (stepAnim = null);
  };
}
function drawProg() {
  if (S && S.live) return liveProg();
  const p = root && root.querySelector("#pProg"); if (!p) return;
  [...p.children].forEach((x, i) => { x.className = (i === S.step ? "cur " : "") + (stepOk(i) ? "ok" : ""); });
  const b = root.querySelector("#pStepBtn"); if (b) b.innerHTML = `<span class="num">${S.step + 1}</span>/${STEPS.length}`;
}
function drawStep() {
  if (S.live) { drawLive(); if (S.panel) drawPanel(); return; }
  const st = STEPS[S.step];
  root.querySelector("#pHead").innerHTML = `<small class="num">STEP ${S.step + 1}</small><h2>${esc(st.t())}</h2><p>${esc(st.h())}</p>`;
  root.querySelector("#pBody").innerHTML = BODY[st.k]();
  requestAnimationFrame(() => root.querySelectorAll(".pfauto").forEach(fitAuto));
  const last = S.step === STEPS.length - 1;
  const nx = root.querySelector("#pNext");
  nx.textContent = last ? (!S.edit ? "投稿する" : ["published", "hidden"].includes(S.edit.status) ? "この内容で更新する" : "更新して申請する") : "次へ";
  nx.classList.toggle("go", last);
  // 一度承認された記事は、下書きにすると公開が外れるので下書き保存を出さない
  root.querySelector("#pDraft").hidden = !!(S.edit && ["published", "hidden"].includes(S.edit.status));
  root.querySelector("#pPrev").hidden = S.step === 0;
  if (["basic", "days", "t_rec"].includes(st.k)) drawAllPhotos();
  if (st.k === "finish") mountFinish();
  if (st.k === "t_finish") mountTransitFinish();
  drawProg();
}

// ---------- 各ステップ ----------
const fld = (label, inner, opt = "") => `<div class="pf"><label class="qlb">${label}${opt ? `<span class="po">${opt}</span>` : ""}</label>${inner}</div>`;
const pick = (id, vals, ph) => `<button class="ppk" id="${id}"><span class="${vals ? "" : "ph"}">${esc(vals || ph)}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></button>`;
const LAYOVERS = Array.from({ length: 48 }, (_, i) => i + 1);
const BODY = {
  t_basic() {
    const c = F.countries[0];
    return fld("経由した国", pick("pkCountry", c ? cinfo(c).jp : "", "国を選ぶ"))
      + fld("空港名", `<input class="pfi" data-f="airport" value="${esc(F.airport)}" placeholder="例：仁川空港（ICN）">`)
      + fld("乗り継ぎ時間", `<select class="pfi" data-f="layover"><option value="">選んでください</option>${LAYOVERS.map((h) => `<option value="${h}" ${String(F.layover) === String(h) ? "selected" : ""}>${h}時間</option>`).join("")}</select>`)
      + fld("タイトル", `<input class="pfi" data-f="title" value="${esc(F.title)}" placeholder="例：仁川で乗り継ぎ10時間｜市内に出てチムジルバンと食べ歩き">`, "任意");
  },
  t_rec() {
    const pins = F.places.length ? F.places.map((p) => esc(plLabel(p))).join("、") : "";
    return fld("本文", `<textarea class="pfi" data-f="body" rows="8" placeholder="例：トランジットビザ不要で入国できました。空港鉄道で市内へ約1時間。明洞を散歩してチムジルバンで仮眠…">${esc(F.body)}</textarea>`, "任意")
      + fld("写真", `<div class="pph" data-ph="hero"></div><p class="qhint">1枚目が一覧のサムネになります。</p>`, "任意")
      + fld("場所", `<button class="ppk" data-tmap><span class="${pins ? "" : "ph"}">${pins || "地図でピンを置く"}</span><b>${F.places.length ? F.places.length + "か所" : ""}</b></button>`, "任意");
  },
  t_finish() {
    const miss = checks().filter((c) => !c.ok);
    return `<div class="pf"><label class="qlb">どの旅行のときの乗り継ぎ？<span class="po">任意</span></label><div id="pPar"></div></div>`
      + `<div class="pf pcol" id="pCollab"></div>`
      + `<div class="pchk">${miss.length ? `<p class="qlb">投稿まであと${miss.length}項目</p>${miss.map((c) => `<button class="pmis" data-jump="${c.s}"><span>${esc(c.l)}</span><small>${esc(STEPS[c.s].t())}</small>›</button>`).join("")}` : '<p class="pready">投稿の準備ができました</p>'}</div>`;
  },
  basic() { return BODY.where() + '<div class="pdiv"></div>' + BODY.top(); },
  where() {
    const cs = F.countries.map((v) => cinfo(v).jp).join("、");
    const n = nightsOf(F.dateStart, F.dateEnd);
    return fld("国", pick("pkCountry", cs, "国を選ぶ（複数可）") + '<p class="qhint">周遊なら複数選べます。1つ目の国で地域が決まります。</p>')
      + (isDom() ? fld("都道府県", pick("pkPref", F.prefectures.join("、"), "都道府県を選ぶ（複数可）")) : "")
      + (!isDom() && F.countries.length ? `<label class="pck"><input type="checkbox" data-f="notFromJapan" ${F.notFromJapan ? "checked" : ""}><span class="bx"></span>出発地が日本以外（留学先や世界一周中など）</label>` : "")
      + fld("旅行時期", `<div class="pdt"><input type="date" data-f="dateStart" value="${esc(F.dateStart)}"><span>〜</span><input type="date" data-f="dateEnd" value="${esc(F.dateEnd)}"></div><p class="qhint" id="pNights">${n > 0 ? `${n - 1}泊${n}日` : n < 0 || (F.dateStart && F.dateEnd && n < 1) ? "終了日が開始日より前になっています" : "開始日と終了日を選んでください"}</p>`)
      + fld("旅スタイル", pick("pkStyle", F.styles.map((v) => (STYLES.find((s) => s.v === v) || {}).l).filter(Boolean).join("、"), "選ぶ（複数可）"));
  },
  top() {
    return fld("トップ写真", `<div class="pph" data-ph="hero"></div><p class="qhint">1枚目が表紙（サムネ）になります。長押しで動かして並べ替え、タップで削除。</p>`)
      + fld("タイトル", `<input class="pfi" data-f="title" value="${esc(F.title)}" placeholder="${esc(ex("title"))}">`)
      + fld("リード文", `<textarea class="pfi pfauto" data-f="lead" rows="1" placeholder="${esc(ex("lead"))}">${esc(F.lead)}</textarea>`, "短い一言")
      + BODY.facts();
  },
  facts() {
    return (!isDom() ? fld("治安", `<div class="prad">${SAFETY.map((v) => `<button class="frow ${F.safety === v ? "on" : ""}" data-safety="${esc(v)}"><span class="bx rd"></span><span class="nm">${v}</span></button>`).join("")}</div>`) : "")
      + fld("旅の難易度", `<div class="pstar">${[1, 2, 3, 4, 5].map((v) => `<button data-star="${v}" class="${v <= F.difficulty ? "on" : ""}" aria-label="${v}">★</button>`).join("")}<small>${["", "かんたん", "やや易しい", "ふつう", "やや難しい", "難しい"][F.difficulty]}</small></div>`);
  },
  cost() {
    const mv = isMove(), t = total();
    const lab = (it) => (mv && it.k === "flight" ? "移動" : mv && it.k === "transit" ? "現地の交通" : it.l);
    const b = t > 0 ? BUDGETS.find((x) => x.v === budgetFromYen(t)) : null;
    return `<div class="pcost">${COST_ITEMS.map((it) => `<label class="pcr"><span>${lab(it)}</span><span class="yen"><small>¥</small><input type="number" inputmode="numeric" min="0" step="1000" data-cost="${it.k}" value="${esc(F.costs[it.k] || "")}" placeholder="0"></span></label>`).join("")}</div>
      <div class="ptot"><span>合計</span><b class="num" id="pTotal">${yen(t)}</b></div><p class="qhint" id="pBudget">${b ? `予算の区分：${b.l}` : "0円の項目は空のままでOKです"}</p>`;
  },
  move() {
    const mv = isMove(), w = mv ? "区間" : "航路";
    return F.legs.map((l, i) => `<div class="pleg" data-leg="${i}">
        <div class="plh"><b>${w} ${i + 1}</b>${F.legs.length > 1 ? `<button class="pxs" data-legdel="${i}">削除</button>` : ""}</div>
        ${mv ? `<div class="pf"><label class="qlb">手段</label><select class="pfi" data-lf="mode">${MOVE_MODES.map((m) => `<option value="${m.v}" ${(l.mode || (isDom() ? "shinkansen" : "plane")) === m.v ? "selected" : ""}>${m.l}</option>`).join("")}</select></div>` : ""}
        <div class="ptrip"><button data-trip="oneway" class="${l.trip !== "round" ? "on" : ""}">片道</button><button data-trip="round" class="${l.trip === "round" ? "on" : ""}">往復</button></div>
        <div class="prt"><input class="pfi" data-lf="from" value="${esc(l.from)}" placeholder="${esc(ex("from"))}"><span>${l.trip === "round" ? "↔" : "→"}</span><input class="pfi" data-lf="to" value="${esc(l.to)}" placeholder="${esc(ex("to"))}"></div>
        ${fld("乗り継ぎ", `<input class="pfi" data-lf="transit" value="${esc(l.transit)}" placeholder="例：ソウル（複数は「、」で区切り）">`, "任意")}
        <div class="p2c">${fld(mv ? "会社・便名" : "航空会社", `<div class="pac"><input class="pfi" data-lf="airline" autocomplete="off" value="${esc(l.airline)}" placeholder="${esc(ex("air"))}"><div class="pacl" hidden></div></div>`, "任意")}
        ${fld("値段", `<span class="yen"><small>¥</small><input class="pfi" type="number" inputmode="numeric" min="0" step="1000" data-lf="price" value="${esc(l.price)}" placeholder="0"></span>`)}</div>
      </div>`).join("")
      + `<button class="padd2" data-legadd>＋ ${w}を追加</button>`
      + `<div class="p2c" style="margin-top:22px">${fld("予約時期", `<input class="pfi" data-f="flightWhen" value="${esc(F.flightWhen)}" placeholder="${esc(ex("when"))}">`, mv ? "任意" : "")}${fld("予約サイト", `<input class="pfi" data-f="flightSite" value="${esc(F.flightSite)}" placeholder="${esc(ex("site"))}">`, mv ? "任意" : "")}</div>`;
  },
  svc() {
    return SERVICE_CATS.map((cat) => `<div class="psv"><p class="qlb">${esc(cat.k)}</p><div class="fgrid">${cat.opts.map((o) => `<button class="frow ${(F.svc[cat.k] || []).includes(o) ? "on" : ""}" data-svc="${esc(cat.k)}" data-o="${esc(o)}"><span class="bx"></span><span class="nm">${esc(o)}</span></button>`).join("")}</div>
      <input class="pfi sm" data-svco="${esc(cat.k)}" value="${esc(F.svcOther[cat.k] || "")}" placeholder="その他（${esc(cat.ex)}）"></div>`).join("")
      + (S.isAdmin ? fld("宿泊ホテルのAgodaリンク", `<input class="pfi" data-f="agodaUrl" value="${esc(F.agodaUrl)}" placeholder="https://px.a8.net/...">`, "管理者のみ") : "");
  },
  days() {
    return `<div id="pDays">${F.days.map(dayHtml).join("")}</div><button class="padd2" data-dayadd>＋ 日を追加</button>
      <div class="pauto"><button class="btn-g" id="pAuto">本文から場所を自動検出</button><p class="qhint">各日の文章をAIが読んで観光地を推定し、地図にピンを置きます。</p><p class="qhint" id="pAutoMsg" style="white-space:pre-line"></p></div>`;
  },
  finish() {
    const miss = checks().filter((c) => !c.ok);
    return fld("投稿者コメント", `<textarea class="pfi" data-f="comment" rows="6" placeholder="${esc(ex("comment"))}">${esc(F.comment)}</textarea><p class="qhint">安く抑えた工夫・こうしておけばよかった点・持ち物・現地のリアルな本音を。</p>`)
      + `<div class="pf"><label class="qlb">トランジット記事を紐付け<span class="po">任意</span></label><div id="pTr"></div><a class="qhint lk" href="#p-transit${S.edit ? "~" + esc(S.edit.id) : ""}">＋ トランジット記事を新しく投稿する</a></div>`
      + `<div class="pf pcol" id="pCollab"></div>`
      + `<div class="pchk" id="pChk">${miss.length ? `<p class="qlb">投稿まであと${miss.length}項目</p>${miss.map((c) => `<button class="pmis" data-jump="${c.s}"><span>${esc(c.l)}</span><small>${esc(STEPS[c.s].t())}</small>›</button>`).join("")}` : '<p class="pready">投稿の準備ができました</p>'}</div>`;
  }
};

function dayDate(i) {
  if (!F.dateStart) return "";
  const d = new Date(F.dateStart + "T00:00:00"); d.setDate(d.getDate() + i);
  return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
}
function dayHtml(d, i) {
  const pins = d.places.length ? d.places.map((p) => esc(plLabel(p))).join("、") : "";
  return `<div class="pday" data-day="${i}">
    <div class="pdh"><b class="num">DAY ${i + 1}</b><small></small><button class="pdm" data-daymenu="${i}" aria-label="並べ替え・追加・削除">⋯</button></div>
    ${d.memo ? `<div class="pdmemo"><small>計画のときのメモ</small>${esc(d.memo)}</div>` : ""}
    <div class="pdrow"><input class="pfi" data-df="summary" value="${esc(d.summary)}" placeholder="${i === 0 ? esc(ex("sum")) : "この日を一言で"}">
    <button class="pdx ${d.open ? "on" : ""}" data-dayopen="${i}" aria-label="${d.open ? "閉じる" : "文章・写真・場所を追加"}"><span>${d.open ? "−" : "＋"}</span></button></div>
    <div class="pdmore" ${d.open ? "" : "hidden"}>
      ${fld("その日の文章", `<textarea class="pfi" data-df="text" rows="5" placeholder="観光地を挙げるだけでもOK">${esc(d.text)}</textarea>`, "任意")}
      ${fld("写真", `<div class="pph" data-ph="d${i}"></div>`, "任意")}
      ${fld("場所", `<button class="ppk" data-daymap="${i}"><span class="${pins ? "" : "ph"}">${pins || "地図でピンを置く"}</span><b>${d.places.length ? d.places.length + "か所" : ""}</b></button>`, "任意")}
    </div></div>`;
}

// ---------- 記事の見た目のまま編集（試作・管理者だけ） ----------
// 公開後の記事と同じ並び・同じ見た目の画面を出し、タップしたところをそのまま埋めていく。
// タイトル・リード文・DAYの一言・コメントはその場で書く。国や費用などの細かい入力は、下から出る画面（中身はステップ式と同じ）で入れる。
// 保存される中身（F）も、保存の処理もステップ式と同じ。
const LIVE_KEY = "tbs-post-live";
const liveWanted = () => { try { return localStorage.getItem(LIVE_KEY) !== "0"; } catch (e) { return true; } };
const LCOL = ["#1f6f5b", "#e2683b", "#5aa88c", "#f3a07c", "#9cc9b6", "#c9a46b", "#7a8fa6", "#d9cbb2"];
const fullUrl = (it) => it.url || (it.file ? (it._full = it._full || URL.createObjectURL(it.file)) : "");
function livePeriod() {
  if (!F.dateStart || !F.dateEnd) return "";
  const a = F.dateStart.split("-"), b = F.dateEnd.split("-");
  return `${a[0]}.${a[1]}.${a[2]} – ${a[0] === b[0] ? "" : b[0] + "."}${b[1]}.${b[2]}`;
}
const lvAdd = (key, label, need) => `<div class="lvadd" data-lopen="${key}"><span>＋</span><b>${label}</b><small>${need ? "必須" : "任意"}</small></div>`;
const lvHead = (t, key, sub = "") => `<div class="dh"><h2>${t}</h2>${key ? `<small class="lved" data-lopen="${key}">編集</small>` : sub ? `<small class="lvsub">${sub}</small>` : ""}</div>`;

function liveHtml() {
  const d = toData(), dom = isDom(), mv = isMove(), t = total();
  const n = nightsOf(F.dateStart, F.dateEnd);
  const tags = [F.countries.map((v) => cinfo(v).jp).join("・"), dom ? F.prefectures.join("・") : "", n === 1 ? "日帰り" : n > 1 ? `${n - 1}泊${n}日` : "",
    ...F.styles.map((v) => { const x = STYLES.find((y) => y.v === v) || {}; return x.tag || x.l || ""; })].filter(Boolean);
  // 表紙：公開後の記事と同じく、横にめくれる写真＋下の真ん中の丸。右の真ん中の「＋」から、写真の追加・並べ替え・削除の画面を開く
  const hero = F.hero.length
    ? `<div class="lvg"><div class="gal">${F.hero.map((it) => `<div style="background-image:url('${esc(fullUrl(it))}')"></div>`).join("")}</div>${F.hero.length > 1 ? `<div class="dots">${F.hero.map((_, k) => `<i class="${k ? "" : "on"}"></i>`).join("")}</div>` : ""}<button class="lvgadd" data-lopen="hero" aria-label="写真を追加・編集">＋</button></div>`
    : `<label class="lvhero lvh0"><input type="file" accept="image/jpeg,image/png" multiple hidden data-phin="hero"><span>＋</span><b>表紙の写真を追加</b><small>1枚目が表紙になります</small></label>`;
  const stars = "★".repeat(F.difficulty) + "☆".repeat(5 - F.difficulty);
  const facts = dom ? [["旅行時期", livePeriod()], ["難易度", stars]]
    : [["通貨", F.countries.length ? currencyOf(F.countries) : ""], ["言語", F.countries.length ? languageOf(F.countries) : ""], ["治安", F.safety], ["難易度", stars]];
  const lab = (it) => (mv && it.k === "flight" ? "移動" : mv && it.k === "transit" ? "現地の交通" : it.l);
  const crow = COST_ITEMS.map((it) => [lab(it), Number(F.costs[it.k]) || 0]).filter((c) => c[1] > 0).sort((a, b) => b[1] - a[1]);
  const mvName = mv ? "移動" : "航空券";
  const emp = F.days.map((x) => !x.photos.length);
  return `<div class="lv">${S.note && !F.title.trim() && !F.hero.length ? '<p class="lvnote">公開される記事と同じ形です。タップしたところを、そのまま書いていけます。</p>' : ""}${hero}
    <div class="sheet">
      ${tags.length ? `<div class="meta lvtap" data-lopen="where">${tags.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : lvAdd("where", "国・時期・旅スタイルを選ぶ", true)}
      <textarea class="lvin lvh1 lv1 pfauto" data-f="title" data-lk="title" rows="1" placeholder="タイトルを書く">${esc(F.title)}</textarea>
      <textarea class="lvin lvlead pfauto" data-f="lead" data-lk="lead" rows="1" placeholder="リード文（この旅を短い一言で）">${esc(F.lead)}</textarea>
      <div class="sau"><b>${esc(S.nickname || "")}</b><span>${esc(dom ? "" : livePeriod())}</span></div>
      <div class="facts" style="grid-template-columns:repeat(${facts.length},1fr)">${facts.map((f) => `<div><small>${f[0]}</small>${esc(f[1] || "—")}</div>`).join("")}</div>
      ${t > 0 ? `<div class="cost lvtap" data-lopen="cost"><div class="h"><span>${d.flights.length ? costHead(d) : "この旅の費用"}</span><b>${yen(t)}</b></div>
        <div class="bar">${crow.map((c, i) => `<span style="flex:${c[1]};background:${LCOL[i % LCOL.length]}"></span>`).join("")}</div>
        <div class="lg">${crow.map((c, i) => `<button tabindex="-1"><i style="background:${LCOL[i % LCOL.length]}"></i>${esc(c[0])}<b>${yen(c[1])}</b></button>`).join("")}</div></div>`
        : `<div class="lvgap"></div>${lvAdd("cost", "かかった費用を入れる", true)}`}
      ${d.flights.length ? `${lvHead(mvName, "move")}<div class="rows2 lvtap" data-lopen="move">${d.flights.map((f, i) => `<div class="r2"><small>${mv ? "区間" : "航路"}${i + 1}</small><div>${esc(f.route || "")}<span>${esc(f.airline || "")}</span></div>${f.price ? `<b>${yen(f.price)}</b>` : ""}</div>`).join("")}
        ${d.flightWhen ? `<div class="r2"><small>予約時期</small><div>${esc(d.flightWhen)}</div></div>` : ""}${d.flightSite ? `<div class="r2"><small>予約サイト</small><div>${esc(d.flightSite)}</div></div>` : ""}</div>`
        : `${lvHead(mvName)}${lvAdd("move", mv ? "移動の手段と値段を入れる" : "航空券を入れる", true)}`}
      ${d.services.length ? `${lvHead("利用サービス", "svc")}<div class="rows2 lvtap" data-lopen="svc">${d.services.map((x) => `<div class="r2"><small>${esc(x.label || "")}</small><div>${(x.items || []).map(esc).join("<br>")}</div></div>`).join("")}</div>`
        : `${lvHead("利用サービス")}${lvAdd("svc", "使ったサービスを選ぶ", false)}`}
      ${lvHead("旅の記録", "", `${F.days.length}日間`)}
      <div class="days lvdays${emp.every(Boolean) ? " alln" : emp[0] ? " f0" : ""}">${F.days.map((x, i) => liveDay(x, i, emp)).join("")}</div>
      <div class="lvdadd"><button data-dayadd>＋ 日を追加</button>${n > F.days.length && n <= 60 ? `<button data-daysync>旅行時期の${n}日分にする</button>` : ""}</div>
      <div class="pauto lvauto"><button class="btn-g" id="pAuto">本文から場所を自動検出</button><p class="qhint">各日の文章をAIが読んで観光地を推定し、地図にピンを置きます。</p><p class="qhint" id="pAutoMsg" style="white-space:pre-line"></p></div>
      ${lvHead("投稿者のコメント")}
      <textarea class="lvin lvcm pfauto" data-f="comment" data-lk="comment" rows="3" placeholder="${esc(ex("comment"))}">${esc(F.comment)}</textarea>
      <p class="qhint">安く抑えた工夫・こうしておけばよかった点・持ち物・現地のリアルな本音を。</p>
      ${liveRows()}
    </div></div>`;
}
// 記事の下の「タグ付け」「トランジット記事」：使う人が少ないので、ふだんは1行ずつにたたんでおき、タップで入力画面を開く
function liveRows() {
  const co = collab.ids.length + collab.invites.length, tg = collab.tags.length, tr = (F.transitSel || []).length;
  const who = [co ? `共同投稿者${co}人` : "", tg ? `タグ${tg}人` : ""].filter(Boolean).join("・");
  const ic = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return `<div class="lvrows">
    <div class="lvrow" data-lopen="people">${ic('<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M6.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5"/>')}<b>タグ付け</b><span>${esc(who)}</span><i>›</i></div>
    <div class="lvrow" data-lopen="transit">${ic('<path d="M3 17h18M5 13l4-1 3-7 2 .5-1 6 5-1.2 1.5-2.3 1.5.4-1 4.6-13 3.5z"/>')}<b>トランジット記事</b><span>${tr ? tr + "件を紐付け" : ""}</span><i>›</i></div>
  </div>`;
}
// 旅の記録の1日：公開後の記事と同じ形。右の「＋」で、その場で下に開く（文章はそのまま書ける。写真は記事と同じ横めくり）
function liveDay(x, i, emp) {
  const mark = x.photos.length
    ? `<div class="th" data-lvth="${i}" ${x.photos[0].url ? `style="background-image:url('${esc(x.photos[0].url)}')"` : ""}></div>`
    : `<div class="tl${i && emp[i - 1] ? " up" : ""}${i < F.days.length - 1 && emp[i + 1] ? " dn" : ""}"><i></i></div>`;
  const ph = x.photos.length
    ? `<div class="dpw"><div class="dphotos">${x.photos.map((it) => `<img src="${esc(fullUrl(it))}" alt="">`).join("")}</div>${x.photos.length > 1 ? `<span class="dpc">1/${x.photos.length}</span>` : ""}<button class="lvgadd" data-lopen="day:${i}" aria-label="写真を追加・編集">＋</button></div>`
    : `<label class="lvdph0"><input type="file" accept="image/jpeg,image/png" multiple hidden data-phin="d${i}"><span>＋</span>写真を追加<small>（任意）</small></label>`;
  const pins = x.places.map(plLabel).join("、");
  return `<div class="day lvd${x.photos.length ? "" : " nd"}${x.open ? " open" : ""}" data-day="${i}">
    <div class="lvdr">${mark}<div class="lvdc"><small>DAY ${i + 1}</small>
      <textarea class="lvin lvsum lv1 pfauto" data-df="summary" rows="1" placeholder="${i === 0 ? esc(ex("sum")) : "この日を一言で"}">${esc(x.summary)}</textarea></div>
      <button class="pm" data-lvopen="${i}" aria-label="開く・閉じる">＋</button></div>
    <div class="body"><div class="bin">${x.memo ? `<div class="pdmemo"><small>計画のときのメモ</small>${esc(x.memo)}</div>` : ""}${ph}
      <textarea class="lvin lvtxt pfauto" data-df="text" rows="2" placeholder="この日の文章（任意）">${esc(x.text)}</textarea>
      ${PHOTO_SUG && sugOk(x).length ? `<div class="lvsug"><p>写真の位置情報から、場所が${sugOk(x).length}か所見つかりました。<small>${esc(sugOk(x).map((p) => p.name || `**${p.ph}枚目の写真**`).join("、"))}</small></p><div><button class="go" data-sugadd="${i}">地図に追加</button><button data-sugno="${i}">入れない</button></div></div>` : ""}
      <div class="lvdft"><button class="lvpl" data-daymap="${i}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 21s-6.5-5.8-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.2 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/></svg><span>${pins ? esc(pins) : "場所を追加"}</span></button><button class="lvdmn" data-daymenu="${i}">並べ替え・削除</button></div>
    </div></div></div>`;
}
function drawLive() {
  const body = root.querySelector("#pBody"); if (!body) return;
  body.innerHTML = liveHtml();
  body.querySelectorAll(".pfauto").forEach(fitAuto);
  requestAnimationFrame(() => body.querySelectorAll(".pfauto").forEach(fitAuto));
  // まだアップロードしていない写真（端末の中のファイル）は、小さくしたものをあとから当てはめる
  const gal = body.querySelector(".lvg .gal");
  if (gal) { const dots = body.querySelectorAll(".lvg .dots i"); gal.onscroll = () => { const k = Math.round(gal.scrollLeft / gal.clientWidth); dots.forEach((x, j) => x.classList.toggle("on", j === k)); }; }
  body.querySelectorAll(".lvd .dphotos").forEach((g) => (g.onscroll = () => { const c = g.parentNode.querySelector(".dpc"); if (c) c.textContent = `${Math.round(g.scrollLeft / g.clientWidth) + 1}/${g.children.length}`; }));
  body.querySelectorAll("[data-lvth]").forEach(async (el) => { const it = F.days[+el.dataset.lvth].photos[0]; if (it && it.file) { const u = await preview(it.file); el.style.backgroundImage = `url('${u}')`; } });
  root.querySelector("#pDraft").hidden = !!(S.edit && ["published", "hidden"].includes(S.edit.status));
  liveProg();
}
// 下のボタン：足りない項目があれば「投稿まであと◯項目」（押すと一覧）、そろえば「投稿する」
function liveProg() {
  const nx = root && root.querySelector("#pNext"); if (!nx) return;
  const miss = checks().filter((c) => !c.ok).length;
  nx.textContent = miss ? `投稿まであと${miss}項目` : !S.edit ? "投稿する" : ["published", "hidden"].includes(S.edit.status) ? "この内容で更新する" : "更新して申請する";
  nx.classList.toggle("go", !miss);
}
// 足りない項目の場所へ：その場で書く項目は入力欄へ、ほかは入力画面を開く
function liveGo(k) {
  const sc = root.querySelector("#pScroll");
  const focus = (el) => { if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); setTimeout(() => el.focus({ preventScroll: true }), 350); };
  if (k === "title" || k === "lead" || k === "comment") return focus(root.querySelector(`[data-lk="${k}"]`));
  if (k === "days") { const i = F.days.findIndex((x) => !x.summary.trim()); return focus(root.querySelector(`.lvd[data-day="${Math.max(i, 0)}"] .lvsum`)); }
  if (k === "hero" && !F.hero.length) { sc.scrollTo({ top: 0, behavior: "smooth" }); const h = root.querySelector(".lvh0"); if (h) { h.classList.remove("lvflash"); void h.offsetWidth; h.classList.add("lvflash"); } return; }
  if (k === "facts") { livePanel("where"); setTimeout(() => { const el = root.querySelector(".lvp [data-safety], .lvp [data-star]"); if (el) el.scrollIntoView({ block: "center", behavior: "smooth" }); }, 380); return; }
  livePanel(k);
}
// 下から出る入力画面（中身はステップ式の各ステップと同じもの）
const PANEL_T = { people: "タグ付け", transit: "トランジット記事", where: "基本情報", hero: "トップ写真", cost: "費用", move: () => (isMove() ? "移動" : "航空券"), svc: "利用サービス" };
function panelBody(key) {
  if (key.startsWith("day:")) {
    const i = +key.slice(4); if (!F.days[i]) return "";
    return `<div data-day="${i}">${fld("写真", `<div class="pph" data-ph="d${i}"></div><p class="qhint">長押しで動かして並べ替え、タップで削除。</p>`, "任意")}</div>`;
  }
  // タグ付け：上の切り替えで「タグ付け（一緒に行った人）」か「共同投稿者」を選ぶ。中身は collab.js の入力欄をそのまま使い、選んでいない方を隠す
  if (key === "people") return `<div class="lvpp" data-m="${S.pm}"><div class="seg lvseg${S.pm === "co" ? " rt" : ""}"><i class="knob"></i><button data-pm="tag" class="${S.pm === "tag" ? "on" : ""}">タグ付け</button><button data-pm="co" class="${S.pm === "co" ? "on" : ""}">共同投稿者</button></div><div class="pf pcol" id="pCollab"></div></div>`;
  if (key === "transit") return `<div class="pf"><p class="qhint" style="margin:14px 0 10px">乗り継ぎの過ごし方をまとめた記事を、この旅程につなげられます。</p><div id="pTr"></div><a class="qhint lk" href="#p-transit${S.edit ? "~" + esc(S.edit.id) : ""}">＋ トランジット記事を新しく投稿する</a></div>`;
  if (key === "hero") return fld("トップ写真", '<div class="pph" data-ph="hero"></div><p class="qhint">1枚目が表紙（サムネ）になります。長押しで動かして並べ替え、タップで削除。</p>');
  if (key === "where") return BODY.where() + BODY.facts();   // 基本情報：国・時期・スタイルに続けて、治安と難易度もここで入れられる
  return BODY[key] ? BODY[key]() : "";
}
function livePanel(key) {
  if (S.panel) return;
  if (key.startsWith("day:") && !F.days[+key.slice(4)]) return;
  S.panel = key;
  if (key === "people") S.pm = collab.ids.length + collab.invites.length && !collab.tags.length ? "co" : "tag";
  const title = key.startsWith("day:") ? `DAY ${+key.slice(4) + 1} の写真` : typeof PANEL_T[key] === "function" ? PANEL_T[key]() : PANEL_T[key] || "";
  const ov = document.createElement("div");
  ov.className = "pmap lvp";
  ov.innerHTML = `<div class="bar2"><b>${esc(title)}</b><button class="mo" id="lvDone" style="font-size:15px;font-weight:700;color:var(--green)">完了</button></div><div class="lvpb pform"><div class="pbd" id="lvBody"></div></div>`;
  root.appendChild(ov);
  drawPanel();
  requestAnimationFrame(() => ov.classList.add("open"));
  C.haptic();
  ov.querySelector("#lvDone").onclick = () => {
    if (document.activeElement && ov.contains(document.activeElement)) document.activeElement.blur();
    S.panel = null;
    ov.classList.remove("open"); setTimeout(() => ov.remove(), 300);
    drawLive();
  };
}
function drawPanel() {
  const body = root.querySelector("#lvBody"); if (!body || !S.panel) return;
  const sc = body.parentNode, top = sc.scrollTop;
  body.innerHTML = panelBody(S.panel);
  body.querySelectorAll("[data-ph]").forEach(drawPhotos);
  body.querySelectorAll(".pfauto").forEach(fitAuto);
  if (S.panel === "people") initCollabBox(body.querySelector("#pCollab"), { me: S.uid, onChange: drawTransits });
  if (S.panel === "transit") drawTransits();
  sc.scrollTop = top;
}


// ---------- 入力 ----------
// 1行の入力欄を、書いた長さに合わせてのばす
// 高さを測り直す一瞬だけ欄が縮むので、スクロールの位置がずれないように覚えておいて戻す
function fitAuto(t) { const sc = t.closest(".ps, .lvpb"), top = sc ? sc.scrollTop : 0; t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; if (sc && sc.scrollTop !== top) sc.scrollTop = top; }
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

function onInput(e) {
  const t = e.target;
  if (t.classList && t.classList.contains("lv1") && /[\r\n]/.test(t.value)) t.value = t.value.replace(/[\r\n]+/g, " ");   // 貼り付けた文の改行は空白に
  if (t.classList && t.classList.contains("pfauto")) fitAuto(t);   // 書いた分だけ縦にのびる
  if (t.dataset.f) { F[t.dataset.f] = t.type === "checkbox" ? t.checked : t.value; dirty(); return; }
  if (t.dataset.cost) {
    F.costs[t.dataset.cost] = t.value;
    const tt = total(), b = tt > 0 ? BUDGETS.find((x) => x.v === budgetFromYen(tt)) : null;
    root.querySelector("#pTotal").textContent = yen(tt);
    root.querySelector("#pBudget").textContent = b ? `予算の区分：${b.l}` : "0円の項目は空のままでOKです";
    dirty(); return;
  }
  const lw = t.closest("[data-leg]");
  if (lw && t.dataset.lf) {
    F.legs[+lw.dataset.leg][t.dataset.lf] = t.value;
    if (t.dataset.lf === "airline") acShow(t);
    dirty(); return;
  }
  const dw = t.closest("[data-day]");
  if (dw && t.dataset.df) { F.days[+dw.dataset.day][t.dataset.df] = t.value; dirty(); return; }
  if (t.dataset.svco) { F.svcOther[t.dataset.svco] = t.value; dirty(); }
}
function onChange(e) {
  const t = e.target;
  // 日付：画面を描き直すと入力欄が作り直され、iPhoneのカレンダーが開いた瞬間に閉じてしまう（今日の日付だけ入る）ので、下の「○泊○日」だけ書きかえる
  if (t.dataset.f === "dateStart" || t.dataset.f === "dateEnd") {
    F[t.dataset.f] = t.value; dirty();
    const n = nightsOf(F.dateStart, F.dateEnd), h = root.querySelector("#pNights");
    if (h) h.textContent = n > 0 ? `${n - 1}泊${n}日` : n < 0 || (F.dateStart && F.dateEnd && n < 1) ? "終了日が開始日より前になっています" : "開始日と終了日を選んでください";
    drawProg(); return;
  }
  if (t.dataset.f === "notFromJapan") { drawStep(); return; }
  if (t.dataset.phin) { addFiles(t.dataset.phin, [...t.files]); t.value = ""; }
}
// 旅行時期の日数ぶんDAYを用意（多すぎるときは後ろの空のDAYだけ消す）
function syncDays() {
  const n = nightsOf(F.dateStart, F.dateEnd);
  if (n < 1 || n > 60) return;
  while (F.days.length < n) F.days.push(newDay());
  const empty = (d) => !d.summary.trim() && !d.text.trim() && !d.photos.length && !d.places.length;
  while (F.days.length > n && F.days.length > 1 && empty(F.days[F.days.length - 1])) F.days.pop();
  dirty();
}
function onClick(e) {
  // 記事で編集：タップした部分の入力画面を開く（⋯ などのボタンはそのまま下の処理へ）
  if (S.live) { const lo = e.target.closest("[data-lopen]"); if (lo && !e.target.closest("[data-daymenu]")) { livePanel(lo.dataset.lopen); return; } }
  const t = e.target.closest("button,a"); if (!t) return;
  const d = t.dataset;
  if (d.daysync !== undefined) { syncDays(); drawStep(); return; }
  if (d.sugadd !== undefined) { sugAdd(+d.sugadd); return; }
  if (d.sugno !== undefined) { F.days[+d.sugno].sug = []; drawStep(); return; }
  if (d.lvopen !== undefined) { const x = F.days[+d.lvopen], el = t.closest(".lvd"); x.open = !x.open; el.classList.toggle("open", x.open); el.querySelectorAll(".pfauto").forEach(fitAuto); C.haptic(); return; }
  if (d.pm) { S.pm = d.pm; const w = t.closest(".lvpp"); w.dataset.m = d.pm; w.querySelector(".seg").classList.toggle("rt", d.pm === "co"); w.querySelectorAll("[data-pm]").forEach((b) => b.classList.toggle("on", b === t)); C.haptic(); return; }
  if (t.id === "pkCountry") return countrySheet(S.kind === "transit");
  if (t.id === "pkPref") return prefSheet();
  if (t.id === "pkStyle") return styleSheet();
  if (t.id === "pAuto") return autoDetect();
  if (d.safety) { F.safety = d.safety; root.querySelectorAll("[data-safety]").forEach((b) => b.classList.toggle("on", b === t)); C.haptic(); dirty(); return; }
  if (d.star) { F.difficulty = +d.star; drawStep(); dirty(); return; }
  if (d.trip) { const i = +t.closest("[data-leg]").dataset.leg; F.legs[i].trip = d.trip; drawStep(); dirty(); return; }
  if (d.legadd !== undefined) { F.legs.push(newLeg()); drawStep(); dirty(); return; }
  if (d.legdel !== undefined) { F.legs.splice(+d.legdel, 1); drawStep(); dirty(); return; }
  if (d.svc) {
    const arr = (F.svc[d.svc] = F.svc[d.svc] || []); const j = arr.indexOf(d.o);
    if (j >= 0) arr.splice(j, 1); else arr.push(d.o);
    t.classList.toggle("on", j < 0); C.haptic(); dirty(); return;
  }
  if (d.dayadd !== undefined) { F.days.push(newDay()); drawStep(); dirty(); return; }
  if (d.dayopen !== undefined) { const x = F.days[+d.dayopen]; x.open = !x.open; drawStep(); return; }
  if (d.daymenu !== undefined) return dayMenu(+d.daymenu);
  if (d.daymap !== undefined) return mapPage(F.days[+d.daymap].places, `DAY ${+d.daymap + 1} の場所`);
  if (d.tmap !== undefined) return mapPage(F.places, "乗り継ぎで行った場所");
  if (d.jump !== undefined) return goStep(+d.jump);
  if (d.th !== undefined && Date.now() - phDragEnd < 500) return;   // 並べ替えで指を離した直後のタップは無視
  if (d.th !== undefined) return photoMenu(t.closest("[data-ph]").dataset.ph, +d.th);
  if (d.ac !== undefined) {
    const inp = t.closest(".pac").querySelector("input");
    inp.value = d.ac; F.legs[+t.closest("[data-leg]").dataset.leg].airline = d.ac;
    t.closest(".pacl").hidden = true; dirty(); return;
  }
}
// 航空会社の候補
function acShow(inp) {
  const list = inp.parentElement.querySelector(".pacl");
  const m = airlineMatches(inp.value);
  if (!m.length || m.some((a) => a.name === inp.value)) { list.hidden = true; return; }
  list.innerHTML = m.map((a) => `<button data-ac="${esc(a.name)}">${esc(a.name)}</button>`).join("");
  list.hidden = false;
}
document.addEventListener("focusout", (e) => { if (e.target.dataset && e.target.dataset.lf === "airline") setTimeout(() => { const l = e.target.parentElement && e.target.parentElement.querySelector(".pacl"); if (l) l.hidden = true; }, 200); });

// ---------- 写真 ----------
const phArr = (key) => (key === "hero" ? F.hero : F.days[+key.slice(1)].photos);
async function preview(file) {
  if (file._pv) return file._pv;
  try {
    const bmp = await createImageBitmap(file, { resizeWidth: 360, resizeQuality: "low", imageOrientation: "from-image" });
    const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
    cv.getContext("2d").drawImage(bmp, 0, 0); bmp.close();
    const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.7));
    file._pv = URL.createObjectURL(blob);
  } catch (e) { file._pv = URL.createObjectURL(file); }
  return file._pv;
}
function drawPhotos(box) {
  const key = box.dataset.ph, arr = phArr(key);
  box.innerHTML = arr.map((it, i) => `<button class="pth" data-th="${i}" ${it.url ? `style="background-image:url('${esc(it.url)}')"` : ""}>${key === "hero" && i === 0 ? "<em>表紙</em>" : ""}<span class="num">${i + 1}</span></button>`).join("")
    + `<label class="pth add"><input type="file" accept="image/jpeg,image/png" multiple hidden data-phin="${key}"><span>＋</span><small>写真を追加</small></label>`;
  arr.forEach(async (it, i) => {
    if (!it.file) return;
    const u = await preview(it.file);
    const b = box.querySelector(`[data-th="${i}"]`); if (b) b.style.backgroundImage = `url('${u}')`;
  });
}
// 写真の並べ替え：長押しで浮かせて、入れたい場所まで動かして離す（横に並んだ写真の列。端まで持っていくと列が流れる）
let phDrag = null, phDragEnd = 0;
function onPhDown(e) {
  const th = e.target.closest(".pth[data-th]"); if (!th || phDrag || (e.pointerType === "mouse" && e.button)) return;
  const box = th.closest("[data-ph]"), x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
  let timer = setTimeout(start, 320), last = { x: x0, y: y0 };
  const early = (ev) => { if (ev.pointerId !== id) return; last = { x: ev.clientX, y: ev.clientY }; if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) stopWait(); };   // 長押しの前に動いたら、ふつうの横スクロール
  const stopWait = () => { clearTimeout(timer); window.removeEventListener("pointermove", early); window.removeEventListener("pointerup", stopWait); window.removeEventListener("pointercancel", stopWait); };
  window.addEventListener("pointermove", early); window.addEventListener("pointerup", stopWait); window.addEventListener("pointercancel", stopWait);
  function start() {
    stopWait();
    const r = th.getBoundingClientRect();
    const fl = th.cloneNode(true);
    fl.className = "pth pfloat"; fl.removeAttribute("data-th");
    fl.style.cssText += `;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    document.body.appendChild(fl);
    th.classList.add("pgone");
    requestAnimationFrame(() => fl.classList.add("up"));
    C.haptic();
    const d = phDrag = { th, box, fl, dx: last.x - r.left, dy: last.y - r.top, x: last.x, y: last.y, raf: 0 };
    const place = () => {
      fl.style.left = d.x - d.dx + "px"; fl.style.top = d.y - d.dy + "px";
      // 指の位置より右にある最初の写真の前へ入れる
      const others = [...box.querySelectorAll(".pth[data-th]")].filter((x) => x !== th);
      const before = others.find((x) => { const q = x.getBoundingClientRect(); return d.x < q.left + q.width / 2; }) || box.querySelector(".pth.add");
      if (before !== th.nextElementSibling) {
        const old = new Map(others.map((x) => [x, x.getBoundingClientRect().left]));
        box.insertBefore(th, before);
        others.forEach((x) => {   // ほかの写真は、すっと横へよける
          const dxm = old.get(x) - x.getBoundingClientRect().left; if (!dxm) return;
          x.style.transition = "none"; x.style.transform = `translateX(${dxm}px)`;
          requestAnimationFrame(() => { x.style.transition = "transform .18s cubic-bezier(.3,.7,.3,1)"; x.style.transform = ""; });
        });
        C.haptic();
      }
    };
    const edge = () => {   // 列の端まで持っていったら、列を流す
      const b = box.getBoundingClientRect(), v = d.x < b.left + 44 ? -9 : d.x > b.right - 44 ? 9 : 0;
      if (v) { const s0 = box.scrollLeft; box.scrollLeft += v; if (box.scrollLeft !== s0) place(); }
      d.raf = requestAnimationFrame(edge);
    };
    d.raf = requestAnimationFrame(edge);
    const move = (ev) => { if (ev.pointerId !== id) return; d.x = ev.clientX; d.y = ev.clientY; place(); };
    const noScroll = (ev) => { if (ev.cancelable) ev.preventDefault(); };   // 動かしている間は、画面や列をスクロールさせない
    const end = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
      document.removeEventListener("touchmove", noScroll);
      cancelAnimationFrame(d.raf);
      const arr = phArr(box.dataset.ph), order = [...box.querySelectorAll(".pth[data-th]")].map((x) => +x.dataset.th);
      const moved = order.some((v, k) => v !== k);
      if (moved) { const next = order.map((k) => arr[k]); arr.length = 0; arr.push(...next); dirty(); }
      // 浮かせた写真を、入った場所へ戻してから描き直す
      const q = th.getBoundingClientRect();
      fl.classList.remove("up"); fl.style.transition = "left .18s cubic-bezier(.3,.7,.3,1),top .18s cubic-bezier(.3,.7,.3,1),transform .18s,box-shadow .18s";
      fl.style.left = q.left + "px"; fl.style.top = q.top + "px";
      phDragEnd = Date.now(); phDrag = null;
      setTimeout(() => { fl.remove(); if (box.isConnected) { const sl = box.scrollLeft; drawPhotos(box); box.scrollLeft = sl; } }, 190);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    document.addEventListener("touchmove", noScroll, { passive: false });
  }
}
function drawAllPhotos() { root.querySelectorAll("[data-ph]").forEach(drawPhotos); }
function addFiles(key, files) {
  const ok = files.filter((f) => /^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/i.test(f.name));
  if (ok.length < files.length) C.toast("JPEG・PNGの写真だけ追加できます（HEICは変換してください）");
  phArr(key).push(...ok.map((file) => ({ file })));
  const box = root.querySelector(`[data-ph="${key}"]`); if (box) drawPhotos(box);
  dirty();
  if (S.live && !S.panel) drawLive();   // 記事で編集：表紙の枠から直接えらんだとき
  // 写真の位置情報から場所の候補を出す機能は、何枚も入れると鬱陶しいので一旦止めている（2026-12-17）。戻すときはこの行を生かす
  // if (S.live && /^d\d+$/.test(key)) photoPlaces(F.days[+key.slice(1)], ok);
}

const PHOTO_SUG = false;   // 一旦止めている（下書きに残っている候補も出さない）
// ---------- 写真の位置情報から、その日の場所の候補を作る（試作・記事で編集だけ） ----------
// 写真ファイルに入っている撮影場所（EXIFのGPS）を読む。読むのはこの端末の中だけで、写真を外へ送ることはしない。
// アップロードする写真は小さく作り直すので、位置情報そのものは公開される写真には残らない。地図に出るのは、本人が「追加」を押した場所だけ。
async function exifGps(file) {
  try {
    if (!/jpe?g$/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) return null;
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const mk = v.getUint16(o), len = v.getUint16(o + 2);
      if ((mk & 0xff00) !== 0xff00 || mk === 0xffda) return null;
      if (mk === 0xffe1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const u16 = (a) => v.getUint16(a, le), u32 = (a) => v.getUint32(a, le);
        const find = (ifd, tag) => { const n = u16(ifd); for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (u16(e) === tag) return e; } return 0; };
        const g = find(t + u32(t + 4), 0x8825); if (!g) return null;
        const gps = t + u32(g + 8);
        const dms = (tag) => { const e = find(gps, tag); if (!e) return NaN; const a = t + u32(e + 8); let x = 0; for (let k = 0; k < 3; k++) { const den = u32(a + k * 8 + 4); x += (den ? u32(a + k * 8) / den : 0) / [1, 60, 3600][k]; } return x; };
        const ref = (tag) => { const e = find(gps, tag); return e ? String.fromCharCode(v.getUint8(e + 8)) : ""; };
        let lat = dms(2), lng = dms(4);
        if (!isFinite(lat) || !isFinite(lng)) return null;
        if (ref(1) === "S") lat = -lat;
        if (ref(3) === "W") lng = -lng;
        if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (!lat && !lng)) return null;
        return { lat: +lat.toFixed(5), lng: +lng.toFixed(5) };
      }
      o += 2 + len;
    }
  } catch (e) {}
  return null;
}
const kmBetween = (a, b) => { const R = 6371, r = Math.PI / 180, dy = (b.lat - a.lat) * r, dx = (b.lng - a.lng) * r, h = Math.sin(dy / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dx / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
async function photoPlaces(day, files) {
  if (!day || !files.length) return;
  const got = await Promise.all(files.map(exifGps));
  // 何枚目の写真か（その日の写真の並びで）を一緒に覚えておく
  const pts = got.map((g, k) => g && { ...g, ph: day.photos.findIndex((it) => it.file === files[k]) + 1 }).filter(Boolean);
  if (!pts.length) { if (S.isAdmin) C.toast("写真に位置情報がありませんでした"); return; }   // 位置情報のない写真はふつうにあるので、知らせるのは管理者（動作の確認用）だけ
  // 近い写真（約300m以内）は1か所にまとめる。もう地図にある場所・もう候補にある場所は足さない
  const have = [...day.places, ...(day.sug || [])], add = [];
  for (const p of pts) if (![...have, ...add].some((q) => kmBetween(p, q) < 0.3)) add.push(p);
  if (!add.length) return;
  // 先に、それぞれがどの国（国内旅なら、どの都道府県）かと、はっきりした観光地かどうかを調べておく。調べる先には1秒に1回までしか聞けないので、順番に
  for (const p of add) { Object.assign(p, await reversePlace(p.lat, p.lng)); await new Promise((r) => setTimeout(r, 1100)); }
  day.sug = [...(day.sug || []), ...add];
  day.open = true;
  if (S.live && !S.panel && !root.querySelector(".lvin:focus")) drawLive();
}
// 候補のうち、載せてよいもの：この記事で選んだ国の中（国内旅なら、選んだ都道府県の中）で撮った写真だけ。
// 家を出るときや空港へ行くまでの写真の場所が、地図に出てしまわないようにするため。国がまだ選ばれていない間は、何も出さない。
function sugOk(day) {
  const sug = day.sug || [];
  if (!sug.length || !F.countries.length) return [];
  const ccs = F.countries.map((c) => COUNTRY_ISO[c]).filter(Boolean);
  const dom = isDom(), prefs = F.prefectures || [];
  return sug.filter((p) => p.cc && ccs.includes(p.cc) && (!dom || !prefs.length || prefs.some((x) => x.replace(/[都府県]$/, "") === (p.pref || "").replace(/[都府県]$/, ""))));
}
// 座標から、国・都道府県と、はっきりした観光地の名前を調べる。
// 名前を付けるのは、その場所そのものが名前のある観光地・自然・史跡・公園のときだけ（マチュピチュ、那智の滝など）。
// カフェ・店・宿・ただの道や地区は名前を付けない（位置が数十mずれると隣の店の名前になるし、地区の名前はどのピンも同じになるため）
const SIGHT = {
  tourism: ["attraction", "viewpoint", "museum", "theme_park", "zoo", "aquarium", "gallery"],
  natural: ["peak", "volcano", "waterfall", "beach", "cave_entrance", "bay", "cape", "glacier", "hot_spring", "geyser", "cliff", "valley", "water"],
  leisure: ["park", "nature_reserve", "garden"],
  historic: ["castle", "ruins", "archaeological_site", "monument", "temple", "shrine", "fort", "palace", "city_gate", "church", "monastery", "tomb"],
  amenity: ["place_of_worship"]
};
async function reversePlace(lat, lng) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ja&lat=${lat}&lon=${lng}`, { headers: { Accept: "application/json" } });
    if (!r.ok) return { name: "", cc: "", pref: "" };
    const j = (await r.json()) || {}, a = j.address || {};
    return { name: (SIGHT[j.category] || []).includes(j.type) ? j.name || "" : "", cc: a.country_code || "", pref: a.province || a.state || "" };
  } catch (e) { return { name: "", cc: "", pref: "" }; }
}
function sugAdd(i) {
  const day = F.days[i], ok = sugOk(day); if (!ok.length) return;
  day.sug = [];
  // 観光地は名前つきで入れる。それ以外は名前なしで入れ、編集画面では「◯枚目の写真」と呼ぶ（公開した地図には名前が出ない）
  day.places.push(...ok.map((p) => ({ name: p.name || "", lat: p.lat, lng: p.lng, cc: p.cc || "", ...(p.name ? {} : { ph: p.ph }) })));
  dirty(); drawStep(); C.haptic();
  C.toast(`場所を${ok.length}か所追加しました`);
}
function photoMenu(key, i) {
  const arr = phArr(key);
  const rows = [];
  if (i > 0) rows.push(`<button class="srow" data-pm="first">${key === "hero" ? "表紙にする" : "先頭にする"}</button>`, '<button class="srow" data-pm="left">1つ前へ</button>');
  if (i < arr.length - 1) rows.push('<button class="srow" data-pm="right">1つ後ろへ</button>');
  rows.push('<button class="srow red" data-pm="del">削除</button>');
  C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">写真 ${i + 1}/${arr.length}</h3>${rows.join("")}</div>`, (bs) => {
    bs.querySelectorAll("[data-pm]").forEach((b) => (b.onclick = () => {
      const a = b.dataset.pm;
      if (a === "del") arr.splice(i, 1);
      else if (a === "first") arr.unshift(arr.splice(i, 1)[0]);
      else { const j = i + (a === "left" ? -1 : 1); [arr[i], arr[j]] = [arr[j], arr[i]]; }
      C.closeSheet(); drawPhotos(root.querySelector(`[data-ph="${key}"]`)); dirty();
    }));
  });
}

// ---------- 選ぶシート（国・都道府県・スタイル） ----------
const frow = (attr, v, label, on, sub = "") => `<button class="frow ${on ? "on" : ""}" ${attr}="${esc(v)}"><span class="bx"></span><span class="nm">${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ""}</button>`;
function pickSheet(title, bodyFn, wire, onDone) {
  const draw = (bs) => {
    const st = bs.querySelector(".bsb") ? bs.querySelector(".bsb").scrollTop : 0;
    bs.innerHTML = `<div class="grab"></div><div class="bsh"><h3>${title}</h3><button id="pkDone" style="color:var(--green);font-weight:700;font-size:14px">完了</button></div><div class="bsb">${bodyFn()}<div style="height:16px"></div></div>`;
    bs.querySelector(".bsb").scrollTop = st;
    bs.querySelector("#pkDone").onclick = () => C.closeSheet();   // 閉じると onDone が呼ばれる
    wire(bs, () => draw(bs));
  };
  C.sheet("", draw, onDone);
}
function countrySheet(single) {
  let q = "";
  const toKata = (t) => t.replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
  const hit = (c) => { if (!q) return true; const qk = toKata(q), ql = q.toLowerCase(); return c.jp.includes(qk) || c.en.toLowerCase().includes(ql) || c.v.toLowerCase().includes(ql) || toKata(COUNTRY_YOMI[c.v] || "").includes(qk); };
  const list = () => {
    const regions = [...new Set(COUNTRIES.map((c) => c.r))];
    const html = regions.map((r) => { const cs = COUNTRIES.filter((c) => c.r === r && hit(c)); return cs.length ? `<div class="fsec"><div class="fhead"><b>${esc(REGION_JP[r] || r)}</b></div><div class="fgrid">${cs.map((c) => frow("data-c", c.v, c.jp, F.countries.includes(c.v))).join("")}</div></div>` : ""; }).join("");
    return html || '<p class="qhint" style="padding:20px 0">見つかりませんでした</p>';
  };
  const selHtml = () => F.countries.length ? F.countries.map((v, i) => `<button class="psel" data-c="${v}">${i === 0 ? "<em>地域</em>" : ""}${esc(cinfo(v).jp)}<span>×</span></button>`).join("") : '<span class="qhint">まだ選んでいません</span>';
  pickSheet(single ? "経由した国" : "国を選ぶ", () => `<input class="pfi psr" id="pkQ" placeholder="国名で検索（例：トルコ／turkey）" autocomplete="off">${single ? "" : `<div class="pselw" id="pkSel">${selHtml()}</div>`}<div id="pkList">${list()}</div>`,
    (bs) => {
      const qi = bs.querySelector("#pkQ"); qi.value = q;
      qi.oninput = () => { q = qi.value.trim(); bs.querySelector("#pkList").innerHTML = list(); };
      bs.querySelector(".bsb").onclick = (e) => {
        const b = e.target.closest("[data-c]"); if (!b) return;
        const v = b.dataset.c, j = F.countries.indexOf(v);
        if (single) { F.countries = [v]; dirty(); C.closeSheet(); return; }
        if (j >= 0) F.countries.splice(j, 1); else F.countries.push(v);
        C.haptic(); dirty();
        if (bs.querySelector("#pkSel")) bs.querySelector("#pkSel").innerHTML = selHtml();
        bs.querySelectorAll(`[data-c="${v}"].frow`).forEach((x) => x.classList.toggle("on", j < 0));
      };
    }, () => drawStep());
}
function prefSheet() {
  pickSheet("都道府県を選ぶ", () => PREF_GROUPS.map((g) => `<div class="fsec"><div class="fhead"><b>${esc(g.r)}</b></div><div class="fgrid">${g.list.map((p) => frow("data-p", p, p, F.prefectures.includes(p))).join("")}</div></div>`).join(""),
    (bs) => (bs.querySelector(".bsb").onclick = (e) => {
      const b = e.target.closest("[data-p]"); if (!b) return;
      const j = F.prefectures.indexOf(b.dataset.p);
      if (j >= 0) F.prefectures.splice(j, 1); else F.prefectures.push(b.dataset.p);
      b.classList.toggle("on", j < 0); C.haptic(); dirty();
    }), () => drawStep());
}
function styleSheet() {
  pickSheet("旅スタイル", () => STYLES.map((s) => (STYLE_HEADS[s.v] ? `${s.v === "solo" ? "" : "</div></div>"}<div class="fsec"><div class="fhead"><b>${STYLE_HEADS[s.v]}</b></div><div class="fgrid">` : "") + frow("data-s", s.v, s.l, F.styles.includes(s.v))).join("") + "</div></div>",
    (bs) => (bs.querySelector(".bsb").onclick = (e) => {
      const b = e.target.closest("[data-s]"); if (!b) return;
      const j = F.styles.indexOf(b.dataset.s);
      if (j >= 0) F.styles.splice(j, 1); else F.styles.push(b.dataset.s);
      b.classList.toggle("on", j < 0); C.haptic(); dirty();
    }), () => drawStep());
}
function stepSheet() {
  C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">ステップ</h3>${STEPS.map((s, i) => { const miss = checks().filter((c) => c.s === i && !c.ok).length; return `<button class="srow pss ${i === S.step ? "cur" : ""}" data-go-step="${i}"><span class="num">${i + 1}</span>${esc(s.t())}<small>${miss ? `あと${miss}` : "✓"}</small></button>`; }).join("")}</div>`,
    (bs) => bs.querySelectorAll("[data-go-step]").forEach((b) => (b.onclick = () => { C.closeSheet(); goStep(+b.dataset.goStep); })));
}
function dayMenu(i) {
  const n = F.days.length;
  const rows = [];
  if (i > 0) rows.push('<button class="srow" data-dm="up">↑ 上へ移動</button>');
  if (i < n - 1) rows.push('<button class="srow" data-dm="down">↓ 下へ移動</button>', '<button class="srow" data-dm="ins">＋ この後に1日追加</button>');
  if (n > 1) rows.push('<button class="srow red" data-dm="del">この日を削除</button>');
  C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">DAY ${i + 1}</h3>${rows.join("")}</div>`, (bs) => bs.querySelectorAll("[data-dm]").forEach((b) => (b.onclick = () => {
    const a = b.dataset.dm;
    if (a === "up") [F.days[i - 1], F.days[i]] = [F.days[i], F.days[i - 1]];
    else if (a === "down") [F.days[i + 1], F.days[i]] = [F.days[i], F.days[i + 1]];
    else if (a === "ins") F.days.splice(i + 1, 0, newDay());
    else if (a === "del") { const d = F.days[i]; if ((d.summary || d.text || d.photos.length) && !confirm(`DAY ${i + 1} を削除しますか？`)) return; F.days.splice(i, 1); }
    C.closeSheet(); drawStep(); dirty();
  })));
}

// ---------- 場所（地図でピン） ----------
async function reverseCountry(lat, lng) {
  try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=3&lat=${lat}&lon=${lng}`, { headers: { Accept: "application/json" } }); if (!r.ok) return ""; const j = await r.json(); return (j && j.address && j.address.country_code) || ""; } catch (e) { return ""; }
}
async function mapPage(places, label) {
  const day = { places };
  const ov = document.createElement("div");
  ov.className = "pmap";
  ov.innerHTML = `<div class="bar2"><b>${esc(label)}</b><button class="mo" id="pmDone" style="font-size:15px;font-weight:700;color:var(--green)">完了</button></div>
    <div class="pms"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="pmQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="場所を検索（例：ウユニ塩湖）"><div class="pmres" id="pmRes" hidden></div></div><div class="pmm" id="pmMap"></div><div class="pmed" id="pmEd" hidden><input class="pfi" id="pmEdIn" enterkeyhint="done" autocomplete="off"><div><button class="go" id="pmEdOk"></button><button class="del" id="pmEdDel">削除</button><button id="pmEdNo">やめる</button></div></div><div class="pml"><p class="qhint" id="pmHint"></p><div id="pmList"></div></div>`;
  root.appendChild(ov);
  requestAnimationFrame(() => ov.classList.add("open"));
  const close = () => { ov.classList.remove("open"); setTimeout(() => ov.remove(), 300); drawStep(); };
  ov.querySelector("#pmDone").onclick = close;
  try { await C.loadLeaflet(); } catch (e) { ov.querySelector("#pmMap").innerHTML = '<p class="loading">地図を読み込めませんでした</p>'; return; }
  const L = window.L;
  let center = [20, 0], zoom = 2;
  if (day.places.length) { center = [day.places[0].lat, day.places[0].lng]; zoom = 7; }
  else if (F.countries[0] && COUNTRY_LL[F.countries[0]]) { center = COUNTRY_LL[F.countries[0]]; zoom = 5; }
  const m = L.map(ov.querySelector("#pmMap"), { worldCopyJump: true, minZoom: 2, zoomControl: false, attributionControl: true }).setView(center, zoom);
  m.attributionControl.setPrefix(false);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 18 }).addTo(m);
  // 地図の操作：
  // ・何もない場所をタップ → まだピンは置かない。仮の印を出して、下に名前の入力欄を出す。「追加」で初めてピンになる（「やめる」で何も残らない）
  // ・今あるピンをタップ → そのピンの名前を直す入力欄を出す（新しいピンは置かない）。そこから削除もできる
  let mk = [], ed = null, tmp = null, lastPin = 0;
  const edBox = ov.querySelector("#pmEd"), edIn = ov.querySelector("#pmEdIn"), edOk = ov.querySelector("#pmEdOk"), edDel = ov.querySelector("#pmEdDel"), edNo = ov.querySelector("#pmEdNo");
  const icon = (k, on) => L.divIcon({ className: "", html: `<div class="ppinw"><div class="ppin${on ? " on" : ""}">${k + 1}</div></div>`, iconSize: [40, 40], iconAnchor: [20, 32] });
  const draw = () => {
    mk.forEach((x) => m.removeLayer(x));
    mk = day.places.map((p, k) => {
      const x = L.marker([p.lat, p.lng], { icon: icon(k, ed && ed.k === k), bubblingMouseEvents: false }).addTo(m);
      x.on("click", (e) => { if (e.originalEvent) L.DomEvent.stop(e.originalEvent); lastPin = Date.now(); editPin(k); });
      return x;
    });
    ov.querySelector("#pmList").innerHTML = day.places.map((p, k) => `<div class="pmr"><button class="num" data-pgo="${k}">${k + 1}</button><input class="pfi sm" data-pn="${k}" value="${esc(p.name)}" placeholder="${p.ph ? `**${p.ph}枚目の写真**` : "地点の名前（任意）"}"><button data-px="${k}" aria-label="削除">×</button></div>`).join("");
    ov.querySelector("#pmHint").textContent = day.places.length ? `ピン${day.places.length}個（ピンをタップで名前を編集・地図をタップで追加）` : "地図をタップすると、名前を入れてからピンを追加できます（複数OK）";
  };
  const closeEd = () => { if (tmp) { m.removeLayer(tmp); tmp = null; } ed = null; edBox.hidden = true; edIn.blur(); draw(); setTimeout(() => m.invalidateSize(), 50); };
  // 入力欄を出すと地図が低くなる（キーボードが出るとさらに狭くなる）ので、いま触っている場所が隠れないよう、地図の真ん中へ寄せる
  const openEd = (ll) => { edBox.hidden = false; setTimeout(() => { m.invalidateSize(); if (ll) m.panTo(ll, { animate: true, duration: 0.3 }); }, 60); };
  function editPin(k) {
    const p = day.places[k]; if (!p) return;
    if (tmp) { m.removeLayer(tmp); tmp = null; }
    ed = { k };
    edIn.value = p.name; edIn.placeholder = p.ph ? `**${p.ph}枚目の写真**` : "この場所の名前（任意）";
    edOk.textContent = "完了"; edDel.hidden = false; edNo.hidden = true;
    draw(); openEd([p.lat, p.lng]); C.haptic();
  }
  function newPin(ll) {
    const lat = +ll.lat.toFixed(5), lng = +ll.lng.toFixed(5);
    if (ed && ed.neu) { ed.neu = { lat, lng }; tmp.setLatLng([lat, lng]); return; }   // 入力中にほかの場所をタップ → 仮の印だけ動かす
    ed = { neu: { lat, lng } };
    tmp = L.marker([lat, lng], { icon: L.divIcon({ className: "", html: '<div class="ppinw"><div class="ppin tmp">＋</div></div>', iconSize: [40, 40], iconAnchor: [20, 32] }), interactive: false }).addTo(m);
    edIn.value = ""; edIn.placeholder = "この場所の名前（任意）";
    edOk.textContent = "追加"; edDel.hidden = true; edNo.hidden = false;
    draw(); openEd([lat, lng]); C.haptic();
    setTimeout(() => edIn.focus({ preventScroll: true }), 80);
  }
  m.on("click", (e) => { if (Date.now() - lastPin < 400) return; newPin(e.latlng); });
  edIn.oninput = () => { if (ed && ed.k !== undefined) { day.places[ed.k].name = edIn.value; const li = ov.querySelector(`[data-pn="${ed.k}"]`); if (li) li.value = edIn.value; dirty(); } };
  edIn.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); edOk.click(); } };
  edOk.onclick = () => {
    if (ed && ed.neu) {
      const p = { name: edIn.value.trim(), lat: ed.neu.lat, lng: ed.neu.lng, cc: "" };
      day.places.push(p); dirty(); C.haptic();
      reverseCountry(p.lat, p.lng).then((cc) => { if (cc) p.cc = cc; });
    } else if (ed && ed.k !== undefined) { const p = day.places[ed.k]; p.name = edIn.value.trim(); }
    closeEd();
  };
  edDel.onclick = () => { if (ed && ed.k !== undefined) { day.places.splice(ed.k, 1); dirty(); C.haptic(); } closeEd(); };
  edNo.onclick = closeEd;
  // 場所の検索：候補をタップするとピンを置いて、その場所へ移動する
  const q = ov.querySelector("#pmQ"), res = ov.querySelector("#pmRes");
  let qt = 0, qn = 0, hits = [];
  const ccs = (F.countries || []).map((c) => COUNTRY_ISO[c]).filter(Boolean);
  const JA = /[\u3040-\u30ff\u3400-\u9fff]/;
  const search = async (text, seq) => {
    const run = async (query, cc) => {
      const u = `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=ja&addressdetails=1&q=${encodeURIComponent(query)}${cc ? "&countrycodes=" + cc : ""}`;
      try { const r = await fetch(u, { headers: { Accept: "application/json" } }); return r.ok ? await r.json() : []; } catch (e) { return []; }
    };
    const find = async (query) => {
      let a = ccs.length ? await run(query, ccs.join(",")) : [];   // まず記事の国の中から探し、なければ世界中から
      if (!a.length) a = await run(query, "");
      return a;
    };
    const toHit = (x, label) => { const parts = String(x.display_name || "").split(",").map((t) => t.trim()); const nm = x.name || parts[0] || text; return { name: label && !JA.test(nm) ? label : nm, sub: (label && !JA.test(nm) && nm !== label ? nm + "・" : "") + parts.slice(1, 4).join("、"), lat: +(+x.lat).toFixed(5), lng: +(+x.lon).toFixed(5), cc: (x.address || {}).country_code || "" }; };
    let a = await find(text);
    if (seq !== qn) return;
    hits = a.map((x) => toHit(x, ""));
    // 日本語で少ししか見つからないときは、AI が英語・現地語の名前に言い換えて探し直す（海外の場所は日本語名が地図に無いことが多い）
    if (hits.length < 2 && JA.test(text)) {
      res.innerHTML = '<p class="none">別の呼び方でも探しています…</p>'; res.hidden = false;
      try {
        const tok = await auth.currentUser.getIdToken();
        const r = await fetch("/api/placeQuery", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ text, countries: (F.countries || []).map((v) => (cinfo(v) || {}).en).filter(Boolean) }) });
        const qs = r.ok ? (((await r.json()) || {}).queries || []) : [];
        for (const query of qs) {
          if (seq !== qn) return;
          await new Promise((ok) => setTimeout(ok, 1100));   // OpenStreetMap の利用ルール：1秒に1回まで
          for (const x of await find(query)) {
            const h = toHit(x, text);
            if (!hits.some((y) => Math.abs(y.lat - h.lat) < 0.0005 && Math.abs(y.lng - h.lng) < 0.0005)) hits.push(h);
          }
          if (hits.length >= 4) break;
        }
      } catch (e) {}
    }
    if (seq !== qn) return;
    hits = hits.slice(0, 6);
    res.innerHTML = hits.length ? hits.map((h, k) => `<button data-hit="${k}"><b>${esc(h.name)}</b><small>${esc(h.sub)}</small></button>`).join("") : '<p class="none">見つかりませんでした。英語や現地の名前でも試せます。地図をタップしてピンを置くこともできます</p>';
    res.hidden = false;
  };
  q.oninput = () => {
    clearTimeout(qt); const text = q.value.trim(); const seq = ++qn;
    if (text.length < 2) { res.hidden = true; return; }
    res.hidden = false; res.innerHTML = '<p class="none">検索中…</p>';
    qt = setTimeout(() => search(text, seq), 1000);
  };
  q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(qt); const text = q.value.trim(); if (text.length >= 1) search(text, ++qn); } };
  res.onclick = (e) => {
    const b = e.target.closest("[data-hit]"); if (!b) return;
    const h = hits[+b.dataset.hit];
    day.places.push({ name: h.name, lat: h.lat, lng: h.lng, cc: h.cc }); dirty(); C.haptic(); closeEd();
    m.flyTo([h.lat, h.lng], Math.max(m.getZoom(), 12), { duration: 0.7 });
    q.value = ""; res.hidden = true; q.blur();
  };
  ov.querySelector("#pmList").oninput = (e) => { const k = e.target.dataset.pn; if (k !== undefined) { day.places[+k].name = e.target.value; if (ed && ed.k === +k) edIn.value = e.target.value; dirty(); } };
  ov.querySelector("#pmList").onclick = (e) => {
    const b = e.target.closest("[data-px]"); if (b) { day.places.splice(+b.dataset.px, 1); dirty(); closeEd(); return; }
    const g = e.target.closest("[data-pgo]"); if (g) { const p = day.places[+g.dataset.pgo]; m.flyTo([p.lat, p.lng], Math.max(m.getZoom(), 13), { duration: 0.6 }); editPin(+g.dataset.pgo); }
  };
  draw();
  setTimeout(() => { m.invalidateSize(); if (day.places.length > 1) m.fitBounds(L.latLngBounds(day.places.map((p) => [p.lat, p.lng])).pad(0.3)); }, 320);
}
async function geocode(q) {
  if (!q) return null;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=en&addressdetails=1&q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    const a = await r.json();
    if (a && a.length) return [parseFloat(a[0].lat), parseFloat(a[0].lon), (a[0].address || {}).country_code || ""];
  } catch (e) {}
  return null;
}
async function autoDetect() {
  const msg = root.querySelector("#pAutoMsg"), btn = root.querySelector("#pAuto");
  const ces = F.countries.map((v) => (cinfo(v) || {}).en).filter(Boolean);
  let tok; try { tok = await auth.currentUser.getIdToken(); } catch (e) { msg.textContent = "ログインを確認できませんでした"; return; }
  btn.disabled = true;
  let pins = 0, hitDays = 0, miss = 0, empty = 0;
  for (let i = 0; i < F.days.length; i++) {
    msg.textContent = `解析中…（${i + 1}/${F.days.length}）`;
    const day = F.days[i], text = day.text.trim();
    if (!text) { empty++; continue; }
    try {
      const r = await fetch("/api/extractPlaces", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tok}` }, body: JSON.stringify({ text, country: ces[0] || "", countries: ces }) });
      if (!r.ok) throw 0;
      const places = ((await r.json()) || {}).places || [];
      const got = [];
      for (const p of places) { const ll = await geocode((p && p.query) || (p && p.name)); if (ll) got.push({ name: p.name || "", lat: +ll[0].toFixed(5), lng: +ll[1].toFixed(5), cc: ll[2] || "" }); }
      if (got.length) { day.places = got; day.open = true; hitDays++; pins += got.length; } else miss++;
    } catch (e) { miss++; }
  }
  btn.disabled = false;
  dirty();
  drawStep();
  root.querySelector("#pAutoMsg").textContent = `完了：${hitDays}日・合計${pins}個のピンを置きました。` + (miss ? `\n${miss}日は場所を特定できませんでした（地図で追加できます）。` : "") + (empty ? `\n${empty}日は文章が空でした。` : "");
}

// ---------- トランジットの仕上げ：旅程への紐付け・共同投稿者 ----------
function mountTransitFinish() {
  initCollabBox(root.querySelector("#pCollab"), { me: S.uid, onChange: drawParents });
  drawParents();
}
function drawParents() {
  const box = root.querySelector("#pPar"); if (!box) return;
  const items = S.trips.filter(sameMembers);
  if (F.parentId && !items.some((t) => t.id === F.parentId)) { const cur = S.trips.find((t) => t.id === F.parentId); if (cur) items.unshift(cur); }
  if (!items.length) { box.innerHTML = `<p class="qhint">${currentMembers().length > 1 ? "この記事と同じメンバーの旅程がありません。" : "紐付けできる旅程がまだありません。"}</p>`; return; }
  box.innerHTML = items.map((t) => `<button class="frow ptr ${F.parentId === t.id ? "on" : ""}" data-par="${esc(t.id)}"><span class="bx rd"></span><span class="tpi" style="background-image:url('${esc(t.thumbUrl || (t.heroUrls || [])[0] || "")}')"></span><span class="nm">${esc(t.title || "（無題）")}<small>${esc((t.countries || []).map((c) => (cinfo(c) || {}).jp).filter(Boolean).join("・"))}${t.status === "draft" ? "　下書き" : ""}</small></span></button>`).join("");
  box.onclick = (e) => {
    const b = e.target.closest("[data-par]"); if (!b) return;
    F.parentId = F.parentId === b.dataset.par ? null : b.dataset.par;   // もう一度押すと解除
    box.querySelectorAll("[data-par]").forEach((x) => x.classList.toggle("on", x.dataset.par === F.parentId));
    C.haptic(); dirty();
  };
}

// ---------- 仕上げ：トランジット・共同投稿者 ----------
function mountFinish() {
  initCollabBox(root.querySelector("#pCollab"), { me: S.uid, onChange: drawTransits });
  drawTransits();
}
function drawTransits() {
  const items = S.transits.filter(sameMembers);
  S.shownTransits = items;
  const box = root.querySelector("#pTr"); if (!box) return;
  if (!items.length) { box.innerHTML = `<p class="qhint">${currentMembers().length > 1 ? "この旅程と同じメンバーのトランジット記事がありません。" : "まだトランジット記事がありません。"}</p>`; return; }
  const sel = F.transitSel || [];
  box.innerHTML = items.map((t) => {
    const other = t.parentId && (!S.edit || t.parentId !== S.edit.id);
    return `<button class="frow ptr ${sel.includes(t.id) ? "on" : ""}" data-tr="${esc(t.id)}"><span class="bx"></span><span class="tpi" style="background-image:url('${esc((t.heroUrls || [])[0] || "")}')"></span><span class="nm">${esc(t.title || "トランジット記事")}<small>${esc([t.airport, t.layover ? `乗り継ぎ${t.layover}時間` : ""].filter(Boolean).join("・"))}${other ? "　※別の旅程に紐付け中" : ""}</small></span></button>`;
  }).join("");
  box.onclick = (e) => {
    const b = e.target.closest("[data-tr]"); if (!b) return;
    F.transitSel = F.transitSel || [];
    const j = F.transitSel.indexOf(b.dataset.tr);
    if (j >= 0) F.transitSel.splice(j, 1); else F.transitSel.push(b.dataset.tr);
    b.classList.toggle("on", j < 0); C.haptic(); dirty();
  };
}

// ---------- 前回の入力 ----------
// 前回の入力（この端末に自動で残したもの）があれば、聞かずにそのまま続きから出す
function banner(saved) {
  const b = root.querySelector("#pBan");
  const keepTr = F.transitSel;
  S.orig = F;   // もとの状態。「変更があるか」の基準（S.base）を作り直すときに使う
  F = { ...blank(), ...saved.data };
  if (F.transitSel === null) F.transitSel = keepTr;
  b.innerHTML = `<p class="pban2">前回の続きから再開しました。${saved.newPhotos ? "まだ保存していなかった写真は残らないので、選び直してください。" : ""}</p>`;
  S.dirty = true;
  drawStep();
}

// ---------- 投稿したあとのアンケート ----------
// 初めて投稿（申請）した直後に、投稿画面の上に出す。
// 1. 画面の真ん中に「投稿ありがとうございます！」  2. それが消えて、同じ真ん中にアンケート（書きにくかった点などを自由に書いてもらう）
// 送った内容は、お問い合わせ（feedback・種類は「投稿フォームについて」）として運営の受信箱に届く。書かずにスキップもできる。
function showSurvey(onDone) {
  const ov = document.createElement("div");
  ov.className = "pq";
  ov.innerHTML = `<button class="pq-skip" type="button">スキップ</button>
    <div class="pq-a">
      <svg class="pq-ck" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36"/><path d="M24 41l11 11 21-23"/></svg>
      <h2>投稿ありがとうございます！</h2>
      <p class="pq-sub">管理者の承認後に公開されます。<br>公開されると、パスポートにスタンプが押されます。</p>
    </div>
    <div class="fbk pq-b">
      <p class="fbk-lab">投稿してみて、どうでしたか？</p>
      <p class="fbk-lead">書きにくかった点、気になった点、付け加えてほしいものなど、自由に書いてください。今後の改善に使います。</p>
      <textarea maxlength="1900" placeholder="例：〇〇を追加してほしい"></textarea>
      <button class="fbk-send" type="button" disabled>送信する</button>
    </div>`;
  root.appendChild(ov);
  requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add("on")));
  setTimeout(() => ov.classList.add("s2"), 1900);   // お礼をしばらく見せてから、アンケートに切り替える
  const ta = ov.querySelector("textarea"), send = ov.querySelector(".fbk-send"), uid = S.uid, nickname = S.nickname || "";
  let closed = false;
  const close = () => { if (closed) return; closed = true; onDone(); };
  ta.oninput = () => { send.disabled = !ta.value.trim(); };
  // キーボードが出たときの位置は、iPhone側の動き（入力欄が見えるところまで自動で寄せる）にまかせる。
  // こちらでも上に動かすと、二重にずれて入力欄が画面の外に出てしまう
  ov.querySelector(".pq-skip").onclick = close;
  send.onclick = async () => {
    const text = ta.value.trim(); if (!text) return;
    send.disabled = true; send.textContent = "送信中…";
    try {
      await addDoc(collection(db, "feedback"), { uid, nickname, kind: "post", text: ("［投稿後アンケート］\n" + text).slice(0, 2000), read: false, createdAt: serverTimestamp() });
      C.haptic(); C.toast("送信しました。ありがとうございます");
      close();
    } catch (e) { console.error(e); C.toast("送れませんでした。時間をおいてもう一度お試しください"); send.disabled = false; send.textContent = "送信する"; }
  };
}

// ---------- 保存 ----------
async function submit(mode) {
  if (S.saving) return;
  if (S.kind === "transit" && mode === "draft" && !F.countries.length) { C.toast("下書きでも経由した国は必要です"); goStep(0); return; }
  if (S.kind !== "transit" && mode === "draft" && !F.title.trim()) { C.toast("下書きでもタイトルは必要です"); if (S.live) liveGo("title"); else goStep(0); return; }
  if (mode === "publish") {
    const miss = checks().filter((c) => !c.ok);
    if (miss.length) {
      C.sheet(`<div class="shs mmenu"><h3 style="font-size:15px">あと${miss.length}項目で投稿できます</h3>${miss.map((c) => `<button class="srow" data-j="${c.s}">${esc(c.l)}<small style="margin-left:auto;color:var(--muted)">${esc(STEPS[c.s].t())} ›</small></button>`).join("")}</div>`,
        (bs) => bs.querySelectorAll("[data-j]").forEach((b, n) => (b.onclick = () => { C.closeSheet(); if (S.live) liveGo(miss[n].k); else goStep(+b.dataset.j); })));
      return;
    }
  }
  S.saving = true;
  const ov = document.createElement("div");
  ov.className = "psave"; ov.innerHTML = '<div class="spin"></div><p id="psvMsg">保存の準備中…</p>';
  root.appendChild(ov);
  try {
    const progress = (t) => { const m = ov.querySelector("#psvMsg"); if (m) m.textContent = t; };
    const r = S.kind === "transit"
      ? await saveTransit({ d: toTransit(), mode, nickname: S.nickname, edit: S.edit, progress })
      : await saveArticle({
          d: toData(), mode, nickname: S.nickname, edit: S.edit,
          transits: { selected: F.transitSel || [], shown: S.shownTransits || S.transits.filter(sameMembers) },
          progress
        });
    // 次の保存で同じ写真を二重にアップロードしないよう、保存済みのURLに置き換える
    F.hero = r.heroUrls.map((url) => ({ url }));
    if (r.days) F.days.forEach((d, i) => (d.photos = ((r.days[i] || {}).photoUrls || []).map((url) => ({ url }))));
    try { localStorage.removeItem(S.asKey); localStorage.removeItem(AS_KEY(S.uid, r.id, S.kind)); } catch (e) {}
    S.edit = { ...(S.edit || { createdAt: null, publishedAt: null, authorNickname: S.nickname }), id: r.id, status: r.status };
    S.asKey = AS_KEY(S.uid, r.id, S.kind); S.base = sig(); S.dirty = false;
    ov.remove(); S.saving = false;
    C.haptic();
    C.onSaved(r.id);
    if (F.planId && S.kind === "trip") import("./plan.js?v=202612210735").then((M) => M.linkArticle(S.uid, F.planId, r.id)).catch(() => {});
    { const tb = root.querySelector(".bar2 b"); if (tb) tb.textContent = r.status === "draft" ? "下書きを編集" : "投稿を編集"; }
    if (mode === "draft") { C.toast("下書きを保存しました"); drawStep(); return; }
    // 旅程の投稿画面から開いたトランジットは、保存したら旅程の画面に戻り、その旅程に紐付け済みにする
    const finish = (S.stacked && S.kind === "transit") ? () => {
      const newId = r.id;
      C.back();
      setTimeout(() => {
        if (!S || S.kind !== "trip") return;
        loadMyTransits(S.uid).then((l) => {
          S.transits = l; F.transitSel = F.transitSel || [];
          if (!F.transitSel.includes(newId)) F.transitSel.push(newId);
          dirty(); if (S.live) drawTransits(); else if (STEPS[S.step].k === "finish") drawStep();
        }).catch(() => {});
      }, 450);
    } : () => C.done(r.id);
    // 初めて投稿（申請）したとき：お礼と、投稿フォームについてのアンケートを出す（スタンプは、公開されたあとにパスポートで押される）
    if (r.firstSubmit) { showSurvey(finish); return; }
    C.toast(r.status === "published" ? "記事を更新しました" : "更新しました。承認後に公開されます");
    finish();
  } catch (err) {
    console.error(err);
    ov.remove(); S.saving = false;
    C.toast("保存できませんでした：" + ((err && err.message) || err));
  }
}
