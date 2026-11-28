// 白夜と極夜：かたむいた地球と太陽の光。月のスライダーを動かすと、北極のまわりが「一日じゅう昼／一日じゅう夜」になるようすが見える
// 昼の長さは、緯度と太陽の位置から計算している（大気で光が曲がる分もふくむ。およその値）。

const INK = "#1b2330", NIGHT = "#161d29", GOLD = "#f2c14e", ORANGE = "#e2683b", GREEN = "#1f6f5b";
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const RAD = Math.PI / 180;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const CITY = [["トロムソ", 69.6, ORANGE], ["ストックホルム", 59.3, GREEN], ["東京", 35.7, INK]];
const DOY = [15, 46, 75, 106, 136, 172, 197, 228, 259, 289, 320, 355];   // 各月のまん中の日（6月と12月は夏至・冬至のころ）
const decl = (m) => { const lo = Math.floor(m), d = DOY[lo % 12] + (DOY[(lo + 1) % 12] - DOY[lo % 12] + (lo % 12 === 11 ? 365 : 0)) * (m - lo); return -23.44 * Math.cos(2 * Math.PI * (d + 10) / 365); };
// 昼の長さ（時間）。24＝太陽が沈まない、0＝太陽がのぼらない
export const dayLen = (lat, dec) => { const c = (Math.sin(-0.83 * RAD) - Math.sin(lat * RAD) * Math.sin(dec * RAD)) / (Math.cos(lat * RAD) * Math.cos(dec * RAD)); return c <= -1 ? 24 : c >= 1 ? 0 : 2 * Math.acos(c) / RAD / 15; };
const hm = (h) => (h >= 24 ? "沈まない" : h <= 0 ? "のぼらない" : `約${Math.floor(h + 1 / 120)}時間${Math.round((h - Math.floor(h + 1 / 120)) * 6) * 10 ? Math.round((h - Math.floor(h + 1 / 120)) * 6) * 10 + "分" : ""}`);

function draw(cv, state) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const W = cv.clientWidth || 340, H = Math.round(W * 0.78);
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + "px"; }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineJoin = "round"; g.lineCap = "round";
  const EH = W * 0.5, dec = decl(state.m), R = W * 0.17, ex = W * 0.56, ey = EH * 0.52;
  const tag = (s, x, y, c = "#fbf6ee", size = 11, al = "center", halo = NIGHT) => {
    g.font = `800 ${size}px "Noto Sans JP", sans-serif`; g.textAlign = al; g.textBaseline = "middle";
    g.lineWidth = 3.5; g.strokeStyle = halo; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y);
  };
  g.fillStyle = "#fbf6ee"; g.fillRect(0, 0, W, H);
  g.fillStyle = NIGHT; g.fillRect(0, 0, W, EH);
  // 太陽の光（左から）
  g.strokeStyle = GOLD; g.lineWidth = 1.6;
  for (let k = -3; k <= 3; k++) { const y = ey + k * R * 0.36; g.globalAlpha = 0.75; g.beginPath(); g.moveTo(W * 0.04, y); g.lineTo(W * 0.24, y); g.moveTo(W * 0.24 - 6, y - 4); g.lineTo(W * 0.24, y); g.lineTo(W * 0.24 - 6, y + 4); g.stroke(); }
  g.globalAlpha = 1; tag("太陽の光", W * 0.14, ey - R * 1.32, GOLD);
  // 地球：左半分が昼、右半分が夜。地軸は、夏は太陽のほうへ、冬は反対へかたむいて見える
  g.fillStyle = "#5aa6c4"; g.beginPath(); g.arc(ex, ey, R, 0, 7); g.fill();
  g.fillStyle = "#1d3345"; g.beginPath(); g.arc(ex, ey, R, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fill();
  const tilt = -dec * RAD;                                 // 北極が左（太陽の側）へたおれる角度
  const pt = (lat, s) => { const cx = Math.cos(lat * RAD) * s, cy = Math.sin(lat * RAD); return [ex + R * (cx * Math.cos(tilt) + cy * Math.sin(tilt)), ey - R * (cy * Math.cos(tilt) - cx * Math.sin(tilt))]; };   // s＝-1（左のはし）〜1（右のはし）
  g.save(); g.beginPath(); g.arc(ex, ey, R, 0, 7); g.clip();
  g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1; { const a = pt(0, -1), b = pt(0, 1); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
  for (const [name, lat, c] of CITY) {
    const a = pt(lat, -1), b = pt(lat, 1);
    g.strokeStyle = c === INK ? "#fbf6ee" : c; g.lineWidth = 3; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
  }
  g.restore();
  g.strokeStyle = "#fbf6ee"; g.lineWidth = 2; g.beginPath(); g.arc(ex, ey, R, 0, 7); g.stroke();
  { const n = pt(90, 0), s = pt(-90, 0), k = 1.22; g.setLineDash([4, 4]); g.lineWidth = 1.4; g.beginPath(); g.moveTo(ex + (n[0] - ex) * k, ey + (n[1] - ey) * k); g.lineTo(ex + (s[0] - ex) * k, ey + (s[1] - ey) * k); g.stroke(); g.setLineDash([]); tag("北極", ex + (n[0] - ex) * 1.36, ey + (n[1] - ey) * 1.36, "#fbf6ee", 10); }
  CITY.forEach(([name, lat, c], i) => {   // 線の色の見出し（右上）
    const x = W * 0.76, y = EH * 0.16 + i * 17, col = c === INK ? "#fbf6ee" : c;
    g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 16, y); g.lineTo(x - 4, y); g.stroke(); tag(name, x, y, "#fbf6ee", 10, "left");
  });
  tag("昼", ex - R * 0.5, ey + R * 1.2, GOLD, 11); tag("夜", ex + R * 0.5, ey + R * 1.2, "#9bb8c9", 11);

  // 昼の長さ（24時間の帯）
  const bx = W * 0.3, bw = W * 0.42, y0 = EH + (H - EH) * 0.2, gap = (H - EH) * 0.27, bh = 12;
  CITY.forEach(([name, lat, c], i) => {
    const h = dayLen(lat, dec), y = y0 + i * gap;
    tag(name, bx - 8, y, INK, 11, "right", "#fbf6ee");
    g.fillStyle = "#1d3345"; g.fillRect(bx, y - bh / 2, bw, bh);
    g.fillStyle = GOLD; g.fillRect(bx + bw * (1 - h / 24) / 2, y - bh / 2, bw * h / 24, bh);
    g.strokeStyle = INK; g.lineWidth = 1.2; g.strokeRect(bx, y - bh / 2, bw, bh);
    tag(lat > 66 && h >= 24 ? "白夜" : lat > 66 && h <= 0 ? "極夜" : hm(h), bx + bw + 6, y, h >= 24 || h <= 0 ? ORANGE : INK, 11, "left", "#fbf6ee");
  });
}

const MONTH = (m) => `${Math.round(m) + 1}月`;
function res(m) {
  const dec = decl(m), h = dayLen(69.6, dec), s = dayLen(59.3, dec), k = dayLen(35.7, dec);
  const head = h >= 24 ? "北極圏は白夜。太陽が一日じゅう沈まない" : h <= 0 ? "北極圏は極夜。太陽が一日じゅうのぼらない" : Math.abs(dec) < 6 ? "春分・秋分のころ。どこでも昼と夜がほぼ同じ" : dec > 0 ? "北半球が太陽のほうへかたむき、北ほど昼が長い" : "北半球が太陽と反対へかたむき、北ほど昼が短い";
  return `<span>${MONTH(m)}：${head}</span><b>昼の長さは、トロムソ（ノルウェー北部）で${h >= 24 ? "24時間" : h <= 0 ? "0時間" : hm(h)}、ストックホルムで${hm(s)}、東京で${hm(k)}。</b>`;
}

export function midnightHtml(b) {
  return `<figure class="bfig"><div class="mdl" data-mdl="msun">
    <p class="mdl-h">手で動かしてみよう</p>
    <canvas class="mdl-3d" style="touch-action:pan-y;cursor:default" aria-label="白夜と極夜のモデル"></canvas>
    <div class="mdl-res">${res(5)}</div>
    <label class="mdl-sl"><span>月</span><input type="range" class="mdl-m" min="1" max="12" step="1" value="6" aria-label="月"><b>6月</b></label>
  </div>${b && b.cap ? `<figcaption>${esc(b.cap)}</figcaption>` : ""}</figure>`;
}

export function initMidnight(root) {
  const cv = root.querySelector("canvas"), r = root.querySelector(".mdl-m");
  if (!cv || cv.dataset.on) return;
  cv.dataset.on = "1";
  const state = { m: 5 };
  let raf = 0, want = 5;
  const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frame = () => {
    raf = 0;
    if (!cv.isConnected) return;
    state.m = still || Math.abs(want - state.m) < 0.004 ? want : state.m + (want - state.m) * 0.12;   // ゆっくり動く
    draw(cv, state);
    if (state.m !== want) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  kick();
  r.addEventListener("input", () => {
    want = +r.value - 1;
    root.querySelector(".mdl-res").innerHTML = res(want);
    root.querySelector(".mdl-sl b").textContent = MONTH(want);
    kick();
  });
  window.addEventListener("resize", kick);
}
