// 本物の地形の立体地図（旅と地理）：実際の標高データと衛星写真を立体にして、指で回したり広げたりできる。
// ほかのモデル（terrain3d.js など）は「しくみ」を単純にした絵。こちらは、その場所の本当の形をそのまま見せる。
// 重いので、記事の中でモデルが画面に近づいたときにだけ読みこむ：
//   real/three-orbit.js＝立体を描く部品（three.js と OrbitControls をまとめたもの。約0.5MB）
//   real/<場所>/dem.json＝標高（約30m間隔）／tex.jpg＝衛星写真／1.jpg…＝ピンの写真
// 場所は REAL に足していく。座標は、切り出した範囲の中の割合（u＝西から東へ 0〜1、v＝北から南へ 0〜1）。
// 出典（記事の中にも出す）：標高＝Mapzen Terrain Tiles（SRTMほか）／衛星写真＝Sentinel-2 cloudless by EOX（2016）／パイプと山の名前＝OpenStreetMap

import { REAL_TRIPS } from "./real-trips.js?v=3";

const V = "4";   // real/ の中身や real3d.css を入れかえたら上げる
const BASE = new URL("./real/", import.meta.url);
const url = (p) => new URL(p + "?v=" + V, BASE).href;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// 見た目（real3d.css）は、このファイルが読まれたときに1回だけつなぐ
if (typeof document !== "undefined" && !document.getElementById("r3d-css")) {
  const l = document.createElement("link"); l.id = "r3d-css"; l.rel = "stylesheet"; l.href = new URL("./real3d.css?v=" + V, import.meta.url).href;
  document.head.appendChild(l);
}

const REAL = {
  bigalmaty: {
    dir: "bigalmaty", aria: "ビッグアルマティ湖のまわりの、本物の地形の立体地図",
    wx: 8.947, wz: 11.113,          // 範囲の実寸（km）。東西・南北
    lake: 2509,                      // 湖面の高さ（m）。ここは平らに保つ
    lakeLabel: ["ビッグアルマティ湖", 0.5005, 0.535],
    // 水力発電所へ水を送るパイプ（湖のダム → 下流）
    pipe: [[0.5142, 0.4635], [0.5148, 0.4403], [0.5349, 0.3626], [0.5306, 0.3512], [0.4572, 0.2752], [0.4267, 0.2316], [0.4238, 0.2249]],
    peaks: [["ソヴィエト峰", 4317, 0.9677, 0.8047], ["トゥラン峰", 3970, 0.2667, 0.8536], ["カルニズナヤ峰", 4050, 0.1546, 0.9393], ["ビッグアルマティ峰", 3680, 0.0327, 0.4971], ["クロシュカ峰", 3724, 0.3837, 0.7828], ["ジェルタウ峰", 3409, 0.8439, 0.5061], ["アレリ峰", 3429, 0.8846, 0.1709], ["テレシコワ峰", 3435, 0.8408, 0.0606]],
    // ピンの写真（道のりの順）。位置はおおよそ
    photos: [
      ["1.jpg", "パイプの上を歩いて登りはじめる", 0.44, 0.25],
      ["2.jpg", "パイプ沿いの急な階段。ふり返ると谷", 0.52, 0.335],
      ["3.jpg", "パイプの上からふり返る。下に車道のヘアピンカーブ", 0.533, 0.357],
      ["4.jpg", "登りきると、ターコイズブルーの湖", 0.5115, 0.47],
      ["5.jpg", "湖を見下ろす大きなブランコ", 0.541, 0.487],
      ["6.jpg", "湖を見下ろす岩の上", 0.538, 0.5],
    ],
    // 視点：cam＝[u, v, 高さkm]、tgt＝見る地点[u, v]
    views: { all: { cam: [0.5, -0.42, 6.6], tgt: [0.505, 0.5] }, near: { cam: [0.5128, 0.4625, 2.548], tgt: [0.515, 0.585] }, top: { cam: [0.5005, 0.546, 5.4], tgt: [0.5005, 0.539] } },
    credit: "© OpenStreetMap contributors · Sentinel-2 cloudless by EOX (Copernicus Sentinel data 2016) · Mapzen",
  },
};

export const hasReal = (k) => !!REAL[k];

// 中身（旅の掲示板と、旅の記事で同じ）。立体地図だけを出す。出典は、地図のすみに小さく入れる（データの利用条件で、表示が必要なため）
const inner = (M) => `<div class="r3d-box"><canvas class="r3d-cv" aria-label="${esc(M.aria)}"></canvas><div class="r3d-lab"></div><p class="r3d-alt"></p><p class="r3d-src">${esc(M.credit)}</p><p class="r3d-load">立体の地図を読みこんでいます…</p></div>`;

// 旅の掲示板の記事の中に出す（b = { t: "model", k: "bigalmaty", cap: 説明 }）
export function realHtml(b) {
  return `<figure class="bfig"><div class="mdl r3d" data-mdl="r3d" data-k="${esc(b.k)}">${inner(REAL[b.k])}</div>${b.cap ? `<figcaption>${esc(b.cap)}</figcaption>` : ""}</figure>`;
}

// 旅の記事（旅程）に付ける：real-trips.js に書いた記事だけ、そのDAYの本文の下に立体地図を出す。
// root＝記事を描いた要素。アプリ（.days > .day > .body > .bin）とサイト（article.day-card > .day-content）の両方の形に対応
export function attachTripReal(articleId, root) {
  const rt = REAL_TRIPS[articleId], M = rt && REAL[rt.k];
  if (!M || !root) return;
  const appDay = root.querySelectorAll(".days > .day")[rt.day - 1], siteDay = root.querySelectorAll("article.day-card")[rt.day - 1];
  const host = (appDay && appDay.querySelector(".bin")) || (siteDay && siteDay.querySelector(".day-content"));
  if (!host || host.querySelector(".r3d")) return;
  // 最初は閉じておき、「〇〇のモデルを見る ＋」を押すと、ゆっくり開く（開いたときに、はじめて立体地図を読みこむ）
  host.insertAdjacentHTML("beforeend", `<div class="r3d-acc"><button type="button" class="r3d-tg" aria-expanded="false"><span>${esc(rt.label || "立体の地図を見る")}</span><span class="r3d-pm" aria-hidden="true">＋</span></button>
    <div class="r3d-accb"><div class="r3d-acci"><figure class="r3d-fig"><div class="r3d" data-k="${esc(rt.k)}">${inner(M)}</div>${rt.cap ? `<figcaption>${esc(rt.cap)}</figcaption>` : ""}</figure></div></div></div>`);
  const acc = host.querySelector(".r3d-acc"), tg = acc.querySelector(".r3d-tg");
  tg.addEventListener("click", () => {
    const on = !acc.classList.contains("on"); acc.classList.toggle("on", on); tg.setAttribute("aria-expanded", on);
    if (on) initReal(acc.querySelector(".r3d"));   // はじめて開いたときに読みこむ（2回目からは何もしない）
  });
}

// 画面に近づいたら読みこむ
export function initReal(root) {
  const M = REAL[root.dataset.k];
  if (!M || root.dataset.on) return;
  root.dataset.on = "1";
  if (!("IntersectionObserver" in window)) { start(root, M); return; }
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(root, M); } }, { rootMargin: "400px" });
  io.observe(root);
}

async function start(root, M) {
  const box = root.querySelector(".r3d-box"), cv = root.querySelector(".r3d-cv"), msg = root.querySelector(".r3d-load"), layer = root.querySelector(".r3d-lab"), alt = root.querySelector(".r3d-alt");
  let T, demJ, tex, renderer;
  try {
    [T, demJ] = await Promise.all([
      import(url("three-orbit.js")),
      fetch(url(M.dir + "/dem.json")).then((r) => { if (!r.ok) throw new Error("dem"); return r.json(); }),
    ]);
    tex = await new T.TextureLoader().loadAsync(url(M.dir + "/tex.jpg"));
    renderer = new T.WebGLRenderer({ canvas: cv, antialias: true });
  } catch (e) {
    console.error(e);
    msg.textContent = "立体の地図を読みこめませんでした。通信できる場所で、もう一度開いてみてください。";
    return;
  }
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const WX = M.wx, WZ = M.wz, TW = 960, TH = 1200, LAKE = M.lake;

  // ---- 標高を読んで、なめらかに細かくする（双三次補間）----
  const W = demJ.w, H = demJ.h, bin = atob(demJ.b64), g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) * demJ.scale;
  const cr = (p0, p1, p2, p3, t) => 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const tmp = new Float32Array(TW * H);
  for (let j = 0; j < H; j++) for (let x = 0; x < TW; x++) {
    const gx = (x / (TW - 1)) * (W - 1), i = Math.floor(gx), t = gx - i;
    const c = (k) => g[j * W + Math.max(0, Math.min(W - 1, i + k))];
    tmp[j * TW + x] = cr(c(-1), c(0), c(1), c(2), t);
  }
  const hr = new Float32Array(TW * TH);
  for (let y = 0; y < TH; y++) {
    const gy = (y / (TH - 1)) * (H - 1), j = Math.floor(gy), t = gy - j;
    const r = (k) => Math.max(0, Math.min(H - 1, j + k)) * TW;
    const r0 = r(-1), r1 = r(0), r2 = r(1), r3 = r(2), j1 = Math.min(H - 1, j + 1);
    for (let x = 0; x < TW; x++) {
      const i = Math.min(W - 2, Math.floor((x / (TW - 1)) * (W - 1)));
      const flat = g[j * W + i] === LAKE && g[j * W + i + 1] === LAKE && g[j1 * W + i] === LAKE && g[j1 * W + i + 1] === LAKE;   // 湖面は平らに保つ
      hr[y * TW + x] = flat ? LAKE : cr(tmp[r0 + x], tmp[r1 + x], tmp[r2 + x], tmp[r3 + x], t);
    }
  }
  const hPx = (fx, fy) => {
    fx = Math.max(0, Math.min(TW - 1.001, fx)); fy = Math.max(0, Math.min(TH - 1.001, fy));
    const x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, i = y * TW + x;
    return hr[i] * (1 - u) * (1 - v) + hr[i + 1] * u * (1 - v) + hr[i + TW] * (1 - u) * v + hr[i + TW + 1] * u * v;
  };
  const hUV = (u, v) => hPx(u * (TW - 1), v * (TH - 1));
  const xOf = (u) => (u - 0.5) * WX, zOf = (v) => (v - 0.5) * WZ;
  const hAt = (x, z) => hUV(x / WX + 0.5, z / WZ + 0.5) / 1000;      // km
  const P = (u, v, up = 0) => new T.Vector3(xOf(u), hUV(u, v) / 1000 + up, zOf(v));

  // ---- 立体の舞台 ----
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new T.Scene(), HAZE = new T.Color("#c4d8e8");
  scene.fog = new T.Fog(HAZE, 5, 34);
  const camera = new T.PerspectiveCamera(50, 1, 0.01, 300);
  const sky = new T.Mesh(new T.SphereGeometry(150, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { hz: { value: HAZE }, top: { value: new T.Color("#3d7fc6") } },
    vertexShader: "varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "uniform vec3 hz;uniform vec3 top;varying vec3 d;void main(){float t=pow(clamp(d.y*1.6,0.,1.),.55);gl_FragColor=vec4(mix(hz,top,t),1.);}",
  }));
  scene.add(sky);
  const MX = 320, MZ = 400, pos = new Float32Array((MX + 1) * (MZ + 1) * 3), uv = new Float32Array((MX + 1) * (MZ + 1) * 2);
  for (let j = 0; j <= MZ; j++) for (let i = 0; i <= MX; i++) {
    const k = j * (MX + 1) + i, u = i / MX, v = j / MZ;
    pos[k * 3] = xOf(u); pos[k * 3 + 1] = hUV(u, v) / 1000; pos[k * 3 + 2] = zOf(v);
    uv[k * 2] = u; uv[k * 2 + 1] = 1 - v;
  }
  const ind = new Uint32Array(MX * MZ * 6);
  for (let j = 0, q = 0; j < MZ; j++) for (let i = 0; i < MX; i++) {
    const a = j * (MX + 1) + i, b = a + 1, c = a + MX + 1, d = c + 1;
    ind[q++] = a; ind[q++] = c; ind[q++] = b; ind[q++] = b; ind[q++] = c; ind[q++] = d;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new T.BufferAttribute(uv, 2));
  geo.setIndex(new T.BufferAttribute(ind, 1));
  tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  scene.add(new T.Mesh(geo, new T.MeshBasicMaterial({ map: tex })));
  {   // 模型の側面
    const B0 = 1.25, sp = [], si = [];
    const edge = (n, f) => { const s = sp.length / 3; for (let k = 0; k <= n; k++) { const [u, v] = f(k / n); sp.push(xOf(u), hUV(u, v) / 1000, zOf(v), xOf(u), B0, zOf(v)); } for (let k = 0; k < n; k++) { const a = s + k * 2; si.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } };
    edge(MX, (t) => [t, 0]); edge(MX, (t) => [t, 1]); edge(MZ, (t) => [0, t]); edge(MZ, (t) => [1, t]);
    const sg = new T.BufferGeometry(); sg.setAttribute("position", new T.Float32BufferAttribute(sp, 3)); sg.setIndex(si);
    scene.add(new T.Mesh(sg, new T.MeshBasicMaterial({ color: "#4a4338", side: T.DoubleSide })));
  }
  if (M.pipe) {   // パイプ（実物は直径1mほど。見えるように太く描いている）
    const dense = [];
    for (let s = 0; s < M.pipe.length - 1; s++) { const a = M.pipe[s], b = M.pipe[s + 1], n = Math.max(2, Math.round(Math.hypot((b[0] - a[0]) * WX, (b[1] - a[1]) * WZ) / 0.03)); for (let k = 0; k < n; k++) dense.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    dense.push(M.pipe[M.pipe.length - 1]);
    scene.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(dense.map(([u, v]) => P(u, v, 0.003))), 400, 0.003, 6), new T.MeshBasicMaterial({ color: "#2b2f33" })));
    scene.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(dense.map(([u, v]) => P(u, v, 0.009))), 400, 0.0012, 5), new T.MeshBasicMaterial({ color: "#ffd24a", fog: false })));
  }

  // ---- 操作 ----
  const controls = new T.OrbitControls(camera, cv);
  controls.enableDamping = true; controls.dampingFactor = 0.09;
  controls.screenSpacePanning = false; controls.minDistance = 0.2; controls.maxDistance = 26;
  controls.maxPolarAngle = Math.PI * 0.497; controls.zoomSpeed = 0.9; controls.rotateSpeed = 0.55;
  controls.touches = { ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_PAN };
  let tween = null;
  const moveTo = (cp, tp, dur = 1.6) => {
    if (reduce) { camera.position.copy(cp); controls.target.copy(tp); wake(); return; }
    tween = { c0: camera.position.clone(), t0: controls.target.clone(), c1: cp, t1: tp, s: performance.now(), dur: dur * 1000 }; wake();
  };
  const viewPos = (v) => [new T.Vector3(xOf(v.cam[0]), v.cam[2], zOf(v.cam[1])), P(v.tgt[0], v.tgt[1])];
  root.querySelectorAll(".r3d-bar [data-v]").forEach((b) => b.addEventListener("click", () => { const [c, t] = viewPos(M.views[b.dataset.v]); moveTo(c, t); }));
  // 画面の点が指す地面を探して、そこへ寄る
  const ray = new T.Raycaster();
  const jump = (cx, cy) => {
    const r = cv.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
    const o = ray.ray.origin, d = ray.ray.direction, p = new T.Vector3();
    let step = 0.02, hit = false;
    for (let t = 0.02; t < 60; t += step) {
      p.copy(o).addScaledVector(d, t); step = Math.max(0.02, t * 0.012);
      if (Math.abs(p.x) > WX / 2 || Math.abs(p.z) > WZ / 2) continue;
      if (p.y <= hAt(p.x, p.z)) { hit = true; break; }
    }
    if (!hit) return;
    p.y = hAt(p.x, p.z);
    const off = camera.position.clone().sub(controls.target).multiplyScalar(0.55);
    if (off.length() < 0.35) off.setLength(0.35);
    moveTo(p.clone().add(off), p, 1.1);
  };
  cv.addEventListener("dblclick", (e) => jump(e.clientX, e.clientY));
  let lastTap = 0, lastXY = [0, 0], downXY = null;
  cv.addEventListener("pointerdown", (e) => { downXY = [e.clientX, e.clientY]; tween = null; wake(); });
  cv.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch" || !downXY) return;
    if (Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 8) return;
    const now = performance.now();
    if (now - lastTap < 320 && Math.hypot(e.clientX - lastXY[0], e.clientY - lastXY[1]) < 30) { jump(e.clientX, e.clientY); lastTap = 0; }
    else { lastTap = now; lastXY = [e.clientX, e.clientY]; }
  });

  // ---- 山の名前と、写真のピン ----
  const marks = [], pins = [];
  for (const [name, ele, u, v] of M.peaks || []) {
    const el = document.createElement("div"); el.className = "r3d-peak"; el.innerHTML = esc(name) + "<i>" + ele.toLocaleString("ja-JP") + " m</i>";
    layer.appendChild(el); marks.push({ el, p: P(u, v, 0.03), far: 30 });
  }
  if (M.lakeLabel) { const el = document.createElement("div"); el.className = "r3d-peak r3d-lake"; el.textContent = M.lakeLabel[0]; layer.appendChild(el); marks.push({ el, p: P(M.lakeLabel[1], M.lakeLabel[2], 0.01), far: 9 }); }
  // 写真を大きく見る（画面いっぱいに重ねる）
  const ph = document.createElement("div");
  ph.className = "r3d-ph"; ph.setAttribute("role", "dialog"); ph.setAttribute("aria-modal", "true"); ph.setAttribute("aria-label", "写真");
  ph.innerHTML = `<figure><img alt=""><figcaption><span class="r3d-phc"></span><span class="r3d-phn"><button type="button" data-d="-1">前へ</button><button type="button" data-d="1">次へ</button><button type="button" data-d="0">閉じる</button></span></figcaption></figure>`;
  document.body.appendChild(ph);
  const phImg = ph.querySelector("img"), phCap = ph.querySelector(".r3d-phc");
  let phIdx = 0, lastFocus = null;
  const openPhoto = (i) => {
    const n = M.photos.length; phIdx = (i + n) % n; const [src, cap] = M.photos[phIdx];
    phImg.src = url(M.dir + "/" + src); phImg.alt = cap; phCap.innerHTML = "<i>" + (phIdx + 1) + " / " + n + "</i>" + esc(cap);
    ph.classList.add("on");
    const p = pins[phIdx].p.clone(), off = camera.position.clone().sub(controls.target);   // 立体のほうも、その写真の場所へ寄せておく
    off.setLength(Math.max(0.9, Math.min(2.2, off.length()))); moveTo(p.clone().add(off), p, 1.0);
  };
  const closePhoto = () => { ph.classList.remove("on"); if (lastFocus && lastFocus.isConnected) lastFocus.focus(); };
  ph.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { +b.dataset.d ? openPhoto(phIdx + +b.dataset.d) : closePhoto(); } else if (e.target === ph) closePhoto(); });
  const onKey = (e) => { if (!ph.classList.contains("on")) return; if (e.key === "Escape") closePhoto(); if (e.key === "ArrowLeft") openPhoto(phIdx - 1); if (e.key === "ArrowRight") openPhoto(phIdx + 1); };
  addEventListener("keydown", onKey);
  (M.photos || []).forEach(([src, cap, u, v], i) => {
    const el = document.createElement("button"); el.type = "button"; el.className = "r3d-pin"; el.style.backgroundImage = 'url("' + url(M.dir + "/" + src) + '")'; el.setAttribute("aria-label", "写真を開く：" + cap);
    el.addEventListener("click", () => { lastFocus = el; openPhoto(i); ph.querySelector('[data-d="0"]').focus(); });
    layer.appendChild(el); const m = { el, p: P(u, v, 0.012), far: 14, pin: true }; marks.push(m); pins.push(m);
  });
  let showPins = true;
  const phBtn = root.querySelector(".r3d-bar [data-ph]");   // 視点や写真のボタン（.r3d-bar）は、いまは出していない。足せばそのまま動く
  if (phBtn) phBtn.addEventListener("click", () => { showPins = !showPins; phBtn.setAttribute("aria-pressed", showPins); wake(); });
  const sv = new T.Vector3(), tv = new T.Vector3();
  const seen = (p) => {   // 山のかげになっていないか
    for (let k = 1; k < 26; k++) { tv.lerpVectors(camera.position, p, k / 26); if (Math.abs(tv.x) < WX / 2 && Math.abs(tv.z) < WZ / 2 && hAt(tv.x, tv.z) > tv.y + 0.012) return false; }
    return true;
  };
  let vw = 1, vh = 1;
  const placeMarks = () => {
    for (const m of marks) {
      sv.copy(m.p).project(camera);
      const ok = sv.z < 1 && Math.abs(sv.x) < 1.05 && Math.abs(sv.y) < 1.05 && camera.position.distanceTo(m.p) < m.far && (!m.pin || showPins) && seen(m.p);
      if (!ok) { m.el.style.display = "none"; continue; }
      m.el.style.display = "";
      const X = ((sv.x + 1) / 2) * vw, Y = ((1 - sv.y) / 2) * vh;
      m.el.style.transform = m.pin ? `translate(${X}px,${Y}px)` : `translate(${X}px,${Y}px) translate(-50%,-100%)`;
    }
  };

  // ---- 描く。画面の外にあるあいだと、動きが止まっているあいだは休む ----
  const resize = () => {
    vw = box.clientWidth || 1; vh = box.clientHeight || 1; renderer.setSize(vw, vh, false);
    camera.aspect = vw / vh; camera.fov = vw < vh ? 62 : 50; camera.updateProjectionMatrix(); wake();
  };
  let raf = 0, visible = true, idle = 0, frame = 0, dead = false;
  const lastC = new T.Vector3(), lastT = new T.Vector3();
  function wake() { idle = 0; if (!raf && visible && !dead) raf = requestAnimationFrame(tick); }
  function dispose() {
    dead = true; removeEventListener("keydown", onKey); ph.remove(); ro && ro.disconnect(); vo && vo.disconnect();
    controls.dispose(); geo.dispose(); tex.dispose(); renderer.dispose();
  }
  function tick(now) {
    raf = 0;
    if (!root.isConnected) { dispose(); return; }   // 記事を閉じたら片づける
    if (tween) {
      const t = sat((now - tween.s) / tween.dur), e = ease(t);
      camera.position.lerpVectors(tween.c0, tween.c1, e); controls.target.lerpVectors(tween.t0, tween.t1, e);
      if (t >= 1) tween = null;
    }
    const tg = controls.target; tg.x = Math.max(-WX / 2, Math.min(WX / 2, tg.x)); tg.z = Math.max(-WZ / 2, Math.min(WZ / 2, tg.z));
    controls.update();
    const c = camera.position;
    if (Math.abs(c.x) < WX / 2 && Math.abs(c.z) < WZ / 2) { const gy = hAt(c.x, c.z) + 0.02; if (c.y < gy) c.y = gy; }
    sky.position.copy(c);
    renderer.render(scene, camera);
    placeMarks();
    if (frame++ % 6 === 0) alt.textContent = "カメラの高さ " + Math.round(c.y * 1000).toLocaleString("ja-JP") + " m";
    const moved = tween || lastC.distanceToSquared(c) > 1e-10 || lastT.distanceToSquared(tg) > 1e-10;
    lastC.copy(c); lastT.copy(tg);
    idle = moved ? 0 : idle + 1;
    if (idle < 40 && visible) raf = requestAnimationFrame(tick);
  }
  controls.addEventListener("start", wake);
  const ro = "ResizeObserver" in window ? new ResizeObserver(resize) : null; ro && ro.observe(box);
  const vo = "IntersectionObserver" in window ? new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); if (visible) wake(); }) : null; vo && vo.observe(box);
  { const [c, t] = viewPos(M.views.all); camera.position.copy(c); controls.target.copy(t); }   // 最初は、北の空から谷と湖を見下ろす
  msg.remove(); root.dataset.ready = "1";
  resize();
}
