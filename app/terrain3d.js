// 立体の地形モデル（旅と地理）：地面のブロックを立体で見せ、ステップのスライダーでなめらかに形が変わる。
// 指でドラッグすると向きを変えられる。外部ライブラリは使わず、canvas 2D にタイルを奥から順にぬる（hima3d.js と同じ考え方）。
// モデルは MODELS に足していく。1つのモデルは「高さの式」「色の式」「上にのる層（氷・水など）」「名前」でできている。
//   座標：x＝左右（0〜1）、y＝手前から奥（0〜1）、z＝高さ（0 が海面）。t＝ステップ（0, 1, 2…のあいだを連続で動く）

const INK = "#1b2330";
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (c, a = 1) => `rgba(${Math.round(clamp(c[0], 0, 255))},${Math.round(clamp(c[1], 0, 255))},${Math.round(clamp(c[2], 0, 255))},${a})`;

// ---------------- フィヨルドができるまで ----------------
// 谷を、海の出口（手前）から山の奥へ見ている。手前の切り口で、谷の形（V字→U字）がわかる。
const FJ = (() => {
  const ROCK = hex("#a99c88"), GREEN = hex("#8fae7c"), SNOW = hex("#f4f8fa"), CUT = hex("#d8cba5");
  const bend = (y) => 0.07 * Math.sin(y * 4.2 + 0.4) * ss(0.05, 0.5, y);          // 谷の曲がり
  const rough = (x, y) => 0.05 * Math.sin(x * 8 + y * 5) * Math.cos(y * 6 - x * 3);
  const vz = (x, y) => {   // 川がつくったV字の谷
    const d = Math.abs(x - 0.5 - bend(y)) / 0.5, fl = 0.03 + 0.2 * y;
    return fl + (1.05 - fl) * Math.pow(clamp(d), 1.15);
  };
  const uz = (x, y) => {   // 氷河がけずったU字の谷（底は海面より下）
    const d = Math.abs(x - 0.5 - bend(y)) / 0.5, fl = -0.42 + 0.3 * ss(0.55, 1, y);
    return fl + (1.05 - fl) * Math.pow(clamp(d * 1.02), 3.6);
  };
  const carve = (t) => ss(0.15, 1, t);
  const iceLv = (t) => (t <= 1 ? lerp(-0.6, 0.66, ss(0, 0.75, t)) : lerp(0.66, -0.7, ss(1, 1.75, t)));
  return {
    key: "fjord", aria: "フィヨルドができるまでの立体のモデル",
    steps: [
      ["①川が、V字の谷をつくる", "山から流れる川が、谷を少しずつ削っていく。ただし、川が削れるのは海面の高さまで。"],
      ["②氷河が、谷を深いU字に削る", "氷河期、谷は重い氷河で埋まる。氷は谷底も横もまとめて削り、海面より下まで深くえぐっていく。点線は、もとのV字の谷。"],
      ["③氷がとけて、海水が入る", "氷河期が終わって氷がとけると、海面より深い谷に海水が流れこむ。これがフィヨルド。"],
    ],
    size: [2, 2.6, 1.25], base: -0.75, view: { yaw: -0.3, pitch: 0.72 }, scale: 4.9, center: [0.5, 0.5, 0.12],
    cut: CUT,
    z: (x, y, t) => { const c = carve(t), e = ss(0.25, 0.9, Math.abs(x - 0.5 - bend(y)) / 0.5); return lerp(vz(x, y), uz(x, y), c) + rough(x, y) * e * ss(0, 0.3, y); },
    color: (x, y, z, t) => {
      const cold = t <= 1 ? ss(0.1, 0.8, t) : 1 - ss(1.1, 1.9, t);   // 氷河期は、山の上まで雪
      let c = mix(ROCK, GREEN, (1 - ss(0.25, 0.75, z)) * (1 - cold) * 0.9);
      c = mix(c, SNOW, Math.max(ss(0.82, 1.0, z) * 0.7, cold * ss(0.45, 0.8, z)));
      return c;
    },
    layers: [
      { top: (x, y, t) => iceLv(t) + 0.05 * (1 - Math.pow(Math.abs(x - 0.5 - bend(y)) / 0.5, 2)), color: () => [232, 243, 249], alpha: () => 1, line: true },
      { top: () => 0, color: () => [66, 136, 166], alpha: (t) => ss(1.25, 1.9, t) },
    ],
    // 手前の切り口に重ねる線：海面と、もとのV字
    front: (t, line, tag) => {
      line([[0, 0], [1, 0]], INK, 1.2, [5, 4]); tag("海面", 0.985, 0.07, INK, 10, "right");
      if (t > 0.5) line(Array.from({ length: 41 }, (_, i) => [i / 40, vz(i / 40, 0)]), "rgba(27,35,48,.55)", 1.3, [4, 4]);
    },
    // 地面の上に引く線：川
    lines: (t) => (t < 0.6 ? [{ pts: Array.from({ length: 41 }, (_, i) => [0.5 + bend(i / 40), i / 40, vz(0.5 + bend(i / 40), i / 40) + 0.01]), c: `rgba(59,130,160,${1 - ss(0.2, 0.6, t)})`, w: 3 }] : []),
    labels: (t) => [
      t < 0.5 && { s: "川", p: [0.5 + bend(0.35), 0.35, 0.16], c: "#2f6f9a" },
      t < 0.5 && { s: "V字の谷", p: [0.5, 0, 0.42] },
      t > 0.5 && t < 1.5 && { s: "氷河", p: [0.5 + bend(0.45), 0.45, 0.78], size: 13 },
      t > 0.5 && t < 1.5 && { s: "底と横を削る", p: [0.5, 0, -0.2], c: "#175243" },
      t >= 1.5 && { s: "海水が入る", p: [0.5 + bend(0.4), 0.4, 0.06], c: "#fff", halo: "#2f6f9a", size: 12 },
      t >= 1.5 && { s: "海面より深いU字の谷", p: [0.5, 0, -0.27], c: "#fff", halo: "#2f6f9a" },
    ],
  };
})();


// 共通：角のない「ふくらみ」（d＝中心からの距離÷半径。pが大きいほど、頭が平らで、ふちが切り立つ）
const bump = (d, p) => (d >= 1 ? 0 : Math.pow(1 - Math.pow(d, p), 1 / p * 1.4));
const stripe = (v, n) => 0.5 + 0.5 * Math.sin(v * n * Math.PI * 2);

// ---------------- アイスランド：プレートが離れて、新しい大地ができる ----------------
const RIFT = (() => {
  const MOSS = hex("#9aa884"), ROCKC = hex("#8c8377"), BASALT = hex("#4f5257"), LAVA = hex("#f0703a"), CRUST = hex("#cdbf9e"), MANTLE = hex("#f0c7a2");
  const gap = (t) => 0.13 * ss(0.1, 1, t) + 0.09 * ss(2.1, 3, t);          // 谷の幅の半分
  const mid = (y) => 0.5 + 0.025 * Math.sin(y * 7);                           // 割れ目の線（少し曲がる）
  const TOP = 0.3;
  const floor = (t) => TOP - 0.2 * ss(0.2, 1, t) + 0.13 * ss(2.2, 3, t);
  return {
    key: "rift", aria: "プレートが離れて新しい大地ができるまでの立体のモデル",
    steps: [
      ["①2つのプレートが、左右に引っぱられる", "西の北アメリカプレートと東のユーラシアプレートが、年に約2cmずつ離れていく。"],
      ["②地面が割れて、谷ができる", "引っぱられた地面に割れ目ができ、まん中が落ちこんで谷になる。シンクヴェトリルで歩けるのが、この谷。"],
      ["③下から、マグマが上がってくる", "すき間ができると、地下のマントルからマグマが上がってきて、割れ目から噴き出す。"],
      ["④固まって、新しい大地になる", "マグマは冷えて固まり、新しい大地に。これを何百万年もくり返して、島ができた。"],
    ],
    size: [2.4, 2.2, 1.3], base: -0.75, view: { yaw: -0.28, pitch: 0.62 }, scale: 4.3, center: [0.5, 0.5, -0.1],
    z: (x, y, t) => {
      const g = gap(t), d = Math.abs(x - mid(y));
      if (g < 0.004) return TOP + 0.012 * Math.sin(x * 23 + y * 9);
      const wall = ss(g, g + 0.035, d), fl = floor(t) + 0.018 * Math.sin(x * 40 + y * 13) * (1 - wall);
      const cone = 0.09 * ss(1.4, 2.1, t) * Math.exp(-((d / 0.035) ** 2)) * (0.6 + 0.4 * Math.sin(y * 19));   // 割れ目にそって盛り上がる溶岩
      return lerp(fl, TOP + 0.012 * Math.sin(x * 23 + y * 9), wall) + cone;
    },
    color: (x, y, z, t) => {
      const g = gap(t), d = Math.abs(x - mid(y)), inside = 1 - ss(g, g + 0.035, d);
      let c = mix(MOSS, ROCKC, 0.25 + 0.25 * Math.sin(x * 31 + y * 17));
      c = mix(c, ROCKC, inside * 0.8);
      c = mix(c, BASALT, inside * ss(2, 2.8, t));
      const hot = ss(1.3, 1.9, t) * (1 - ss(2.3, 3, t));
      c = mix(c, LAVA, hot * Math.exp(-((d / 0.03) ** 2)));
      return c;
    },
    cutAt: (x, y, zz, t) => {
      const d = Math.abs(x - mid(y)), g = gap(t);
      if (zz < -0.3 + 0.03 * Math.sin(x * 9)) return MANTLE;
      const w = 0.02 + 0.5 * g * ss(2.1, 3, t) + 0.02 * ss(-0.3, 0.3, -zz) ;
      if (t > 1.3 && d < w) return mix(LAVA, BASALT, ss(2.2, 3, t) * ss(-0.25, 0.1, zz));
      return CRUST;
    },
    lines: (t) => [
      { pts: [[0.3, 0.5, 0.5], [0.1, 0.5, 0.5]], c: INK, w: 2.6, arrow: true },
      { pts: [[0.7, 0.5, 0.5], [0.9, 0.5, 0.5]], c: INK, w: 2.6, arrow: true },
    ],
    labels: (t) => [
      { s: "北アメリカプレート", p: [0.21, 0.13, 0.34] }, { s: "ユーラシアプレート", p: [0.79, 0.87, 0.34] },
      { s: "西へ", p: [0.2, 0.5, 0.62] }, { s: "東へ", p: [0.8, 0.5, 0.62] },
      { s: "マントル（地下の熱い岩）", p: [0.5, 0, -0.55], c: "#9a4a22" },
      t > 0.5 && t < 1.5 && { s: "谷（ギャオ）", p: [0.5, 0.45, 0.2] },
      t >= 1.5 && t < 2.5 && { s: "マグマ", p: [0.5, 0, -0.2], c: "#fff", halo: "#c2552f", size: 12 },
      t >= 2.5 && { s: "新しい大地", p: [0.5, 0.45, 0.32], c: "#fff", halo: "#3b3f45", size: 12 },
    ],
  };
})();

// ---------------- モニュメント・バレー：台地→メサ→ビュート→細い塔 ----------------
const BUTTE = (() => {
  const SHALE = hex("#c9937a"), SAND = hex("#c65f38"), CAP = hex("#7a6a5c"), PLAIN = hex("#dba377"), UNDER = hex("#e2c9a4");
  const R = (t) => (t < 1 ? lerp(1.4, 0.3, ss(0, 1, t)) : t < 2 ? lerp(0.3, 0.15, ss(1, 2, t)) : lerp(0.15, 0.055, ss(2, 3, t)));
  const dist = (x, y) => {   // 中心からの距離（角の丸い四角に近い形。ふちは少しでこぼこ）
    const dx = (x - 0.5) * 1.0, dy = (y - 0.52) * 1.25, a = Math.atan2(dy, dx);
    return Math.pow(Math.pow(Math.abs(dx), 3) + Math.pow(Math.abs(dy), 3), 1 / 3) * (1 + 0.07 * Math.sin(a * 5 + 1) + 0.04 * Math.sin(a * 11));
  };
  const strata = (zz) => (zz > 0.86 ? CAP : zz > 0.36 ? mix(SAND, hex("#b5522f"), stripe(zz, 9) * 0.35) : zz > 0.05 ? mix(SHALE, hex("#b98168"), stripe(zz, 14) * 0.3) : UNDER);
  return {
    key: "butte", aria: "メサやビュートができるまでの立体のモデル",
    steps: [
      ["①地層が積み重なった、平らな台地", "下はやわらかい頁岩、その上にかたい砂岩、いちばん上にさらにかたい岩。"],
      ["②雨と川が、割れ目を削る", "雨や川が少しずつ台地を削り、テーブルのような形の「メサ」が残る。"],
      ["③やわらかい層から先に削れる", "下のやわらかい層が削れると、上の砂岩が崩れて崖になる。かたい岩が帽子のように守る部分だけが、塔の形の「ビュート」として残る。"],
      ["④最後は、細い塔になる", "さらに削れると、細い塔（スパイア）に。帽子の岩がなくなれば、やがて崩れて消えていく。"],
    ],
    size: [2.4, 2.2, 1.35], base: -0.25, view: { yaw: -0.3, pitch: 0.5 }, scale: 4.3, center: [0.5, 0.5, 0.3],
    z: (x, y, t) => {
      const r = R(t), d = dist(x, y);
      if (d < r) return 0.95;
      const cliff = 1 - ss(r, r + 0.012, d), talus = 1 - ss(r + 0.01, r + 0.01 + 0.13, d);
      return Math.max(0.05 + 0.31 * talus * talus + 0.006 * Math.sin(x * 37 + y * 23), cliff > 0 ? 0.36 + 0.59 * cliff : 0);
    },
    color: (x, y, z) => (z <= 0.075 ? mix(PLAIN, hex("#cf9468"), 0.5 + 0.5 * Math.sin(x * 19 + y * 29)) : z > 0.94 ? CAP : strata(z)),
    cutAt: (x, y, zz) => strata(zz),
    labels: (t) => [
      t < 0.5 && { s: "かたい岩（帽子の岩）", p: [0.5, 0, 0.9], c: "#fff", halo: "#5b4e43" },
      t < 0.5 && { s: "砂岩（かたい）", p: [0.5, 0, 0.6], c: "#fff", halo: "#9a4526" },
      t < 0.5 && { s: "頁岩（やわらかい）", p: [0.5, 0, 0.2] },
      t >= 0.5 && t < 1.5 && { s: "メサ", p: [0.5, 0.52, 1.08], size: 13 },
      t >= 1.5 && t < 2.5 && { s: "ビュート", p: [0.5, 0.52, 1.08], size: 13 },
      t >= 2.5 && { s: "スパイア（細い塔）", p: [0.5, 0.52, 1.08], size: 12 },
      t >= 0.5 && { s: "削られて平原に", p: [0.2, 0.12, 0.12] },
    ],
  };
})();

// ---------------- ハロン湾：海の底→陸→とがった岩山→海に沈んで島に ----------------
const KARST = (() => {
  const LIME = hex("#d6d0c2"), LIME2 = hex("#c3bcab"), GREEN = hex("#7fa06a"), SEA = [70, 140, 170];
  const TW = [[0.2, 0.25, 0.1, 0.5], [0.42, 0.18, 0.085, 0.42], [0.68, 0.24, 0.11, 0.5], [0.84, 0.43, 0.09, 0.44], [0.3, 0.52, 0.11, 0.48], [0.55, 0.47, 0.09, 0.5], [0.76, 0.66, 0.11, 0.5], [0.15, 0.76, 0.1, 0.46], [0.45, 0.78, 0.1, 0.5], [0.62, 0.9, 0.08, 0.4], [0.85, 0.86, 0.09, 0.45], [0.11, 0.5, 0.07, 0.38]];
  const towers = (x, y) => { let h = 0; for (const [cx, cy, r, hh] of TW) { const d = Math.hypot(x - cx, (y - cy) * 1.05) / r; if (d < 1) h = Math.max(h, hh * bump(d, 2.6)); } return h; };
  const topZ = (t) => lerp(-0.45, 0.5, ss(0, 1, t));
  const sea = (t) => lerp(0, 0.17, ss(2, 3, t));
  return {
    key: "karst", aria: "ハロン湾の岩山ができるまでの立体のモデル",
    steps: [
      ["①海の底で、石灰岩ができる", "大昔の海の底に貝殻などが積もって、厚い石灰岩の層ができた。"],
      ["②持ち上がって、陸になる", "大地の動きで石灰岩が持ち上がり、陸に。表面には、たくさんの割れ目。"],
      ["③雨が割れ目を溶かす", "雨水は少しだけ酸性で、石灰岩を溶かしていく。割れ目が広がって谷になり、とがった岩山が並ぶ地形に。"],
      ["④海面が上がり、岩山が島になる", "海面が上がって谷に海が入り、岩山の頭だけが島として残った。足元には、波がえぐったくびれも。"],
    ],
    size: [2.4, 2.3, 1.3], base: -0.85, view: { yaw: -0.3, pitch: 0.6 }, scale: 4.4, center: [0.5, 0.5, -0.1],
    z: (x, y, t) => {
      const e = ss(1, 2, t);
      if (e <= 0) return topZ(t);
      return lerp(0.5, 0.03 + Math.min(0.5, towers(x, y) + 0.015 * Math.sin(x * 30 + y * 22)), e);
    },
    color: (x, y, z, t) => {
      const e = ss(1.2, 2, t);
      let c = mix(LIME, LIME2, 0.5 + 0.5 * Math.sin(x * 40) * Math.sin(y * 34));
      if (t > 0.5 && t < 1.6) { const cr = Math.min(Math.abs(Math.sin(x * 13 + y * 3)), Math.abs(Math.sin(y * 11 - x * 4))); c = mix(c, hex("#6f6a5f"), (1 - ss(0, 0.07, cr)) * ss(0.6, 1, t) * (1 - e)); }   // 割れ目
      c = mix(c, GREEN, e * Math.max(ss(0.3, 0.46, z) * 0.85, (1 - ss(0.04, 0.12, z)) * 0.7));   // 岩山の頭と、谷の底は緑
      return c;
    },
    cutAt: (x, y, zz, t) => { const v = zz - topZ(Math.min(t, 1)); return mix(LIME, LIME2, stripe(v, 5) > 0.5 ? 0.9 : 0.1); },
    layers: [{ top: (x, y, t) => sea(t), color: () => SEA, alpha: () => 1 }],
    labels: (t) => [
      t < 0.5 && { s: "海", p: [0.5, 0.5, 0.04], c: "#fff", halo: "#2f6f9a", size: 13 },
      t < 0.5 && { s: "石灰岩の層", p: [0.5, 0, -0.62] },
      t >= 0.5 && t < 1.5 && { s: "持ち上がった石灰岩（割れ目だらけ）", p: [0.5, 0.5, 0.6] },
      t >= 1.5 && t < 2.5 && { s: "雨に溶け残った岩山", p: [0.5, 0.47, 0.66] },
      t >= 2.5 && { s: "島になった岩山", p: [0.55, 0.47, 0.66] },
      t >= 2.5 && { s: "海に沈んだ谷", p: [0.43, 0.33, 0.2], c: "#fff", halo: "#2f6f9a" },
    ],
  };
})();

// ---------------- ピナクルズ：砂丘→石灰岩→雨で溶ける→柱が現れる ----------------
const PINN = (() => {
  const SANDC = hex("#ecd699"), LIMEC = hex("#dcc78c"), HARD = hex("#b89a5e"), LOOSE = hex("#f3e6bd"), GREEN = hex("#9fb07a");
  const PL = [[0.12, 0, 0.03, 0.42], [0.33, 0, 0.035, 0.5], [0.56, 0, 0.03, 0.46], [0.8, 0, 0.035, 0.52], [0.22, 0.2, 0.03, 0.4], [0.47, 0.24, 0.035, 0.5], [0.7, 0.2, 0.028, 0.38], [0.9, 0.3, 0.03, 0.44], [0.1, 0.42, 0.032, 0.48], [0.35, 0.46, 0.03, 0.42], [0.6, 0.45, 0.036, 0.52], [0.82, 0.55, 0.03, 0.4], [0.2, 0.66, 0.034, 0.5], [0.45, 0.7, 0.03, 0.44], [0.7, 0.72, 0.034, 0.5], [0.9, 0.8, 0.028, 0.4], [0.3, 0.88, 0.03, 0.46], [0.58, 0.9, 0.032, 0.42]];
  const pillars = (x, y) => { let h = 0; for (const [cx, cy, r, hh] of PL) { const d = Math.hypot(x - cx, y - cy) / r; if (d < 1) h = Math.max(h, hh * bump(d, 3)); } return h; };
  const inPillar = (x, y) => { for (const [cx, cy, r] of PL) if (Math.hypot(x - cx, y - cy) < r * 0.8) return true; return false; };
  const dune = (x, y) => 0.3 + 0.3 * Math.exp(-(((x - 0.5) / 0.45) ** 2)) * (0.7 + 0.3 * Math.sin(y * 3 + 1)) + 0.04 * Math.sin(x * 14 + y * 6);
  const TOP = 0.56, FLOOR = 0.1;
  return {
    key: "pinnacle", aria: "ピナクルズの柱ができるまでの立体のモデル",
    steps: [
      ["①貝殻の砂が、風で砂丘になる", "海の貝殻が砕けてできた砂が、風で内陸へ運ばれて大きな砂丘に。"],
      ["②砂丘が固まって、石灰岩になる", "砂丘は長い時間をかけて固まり、石灰岩に。表面にはかたい層ができ、植物の根も入りこんだ。"],
      ["③雨水がしみこんで、溶かす", "しみこんだ雨水が、溶けやすいところから穴を広げていく。溶け残った部分は柱の形に。"],
      ["④砂が飛ばされて、柱が現れる", "まわりのくずれた砂が風で飛ばされ、溶け残った柱が地上に顔を出した。これがピナクルズ。"],
    ],
    size: [2.4, 2.2, 1.5], base: -0.3, view: { yaw: -0.28, pitch: 0.55 }, scale: 4.3, center: [0.5, 0.5, 0.15],
    z: (x, y, t) => {
      const a = ss(0.1, 1, t), e = ss(2.1, 3, t);
      const top = lerp(dune(x, y), TOP + 0.01 * Math.sin(x * 20 + y * 15), a);
      return e <= 0 ? top : lerp(top, FLOOR + 0.02 * Math.sin(x * 9 + y * 7) + Math.max(0, pillars(x, y) - 0.0), e);
    },
    color: (x, y, z, t) => {
      const a = ss(0.2, 1, t), e = ss(2.1, 3, t);
      let c = mix(SANDC, hex("#e3ca85"), 0.5 + 0.5 * Math.sin(x * 26 + y * 9));
      c = mix(c, mix(HARD, GREEN, 0.45 + 0.3 * Math.sin(x * 33) * Math.sin(y * 29)), a * (1 - e));
      if (e > 0) c = mix(c, z > FLOOR + 0.06 ? LIMEC : SANDC, e);
      return c;
    },
    cutAt: (x, y, zz, t) => {
      const a = ss(0.2, 1, t), d = ss(1.2, 2, t);
      if (zz < 0) return hex("#e6d4a6");
      let c = mix(SANDC, LIMEC, a);
      if (zz > TOP - 0.05 && t < 2.4) c = mix(c, HARD, a);                // 表面のかたい層
      else if (!inPillar(x, y)) c = mix(c, LOOSE, d);                      // 雨で溶けて、くずれた砂になったところ
      return c;
    },
    lines: (t) => [
      (t < 0.5 || t > 2.5) && { pts: [[0.15, 0.6, 1.0], [0.5, 0.6, 1.0]], c: INK, w: 2.6, arrow: true },
      ...(t > 1.5 && t < 2.5 ? [0.22, 0.45, 0.68, 0.9].map((x) => ({ pts: [[x, 0, 0.5], [x, 0, 0.2]], c: "#2f6f9a", w: 2.2, arrow: true, dash: [4, 4] })) : []),
    ],
    labels: (t) => [
      t < 0.5 && { s: "風", p: [0.33, 0.6, 1.12] }, t < 0.5 && { s: "砂丘", p: [0.5, 0.45, 0.75], size: 13 },
      t >= 0.5 && t < 1.5 && { s: "かたい層と、植物の根", p: [0.5, 0.5, 0.68] }, t >= 0.5 && t < 2.5 && { s: "石灰岩", p: [0.12, 0, 0.1] },
      t >= 1.5 && t < 2.5 && { s: "雨水がしみこむ", p: [0.5, 0.5, 0.68], c: "#2f6f9a" }, t >= 1.5 && t < 2.5 && { s: "溶け残った柱", p: [0.56, 0, 0.3] },
      t >= 2.5 && { s: "砂が飛ばされる", p: [0.33, 0.6, 1.12] }, t >= 2.5 && { s: "溶け残った柱（高さは最大5mほど）", p: [0.5, 0, -0.14] },
    ],
  };
})();

// ---------------- カッパドキア：火山灰→凝灰岩とかたい岩→削られて妖精の煙突 ----------------
const CAPPA = (() => {
  const ASH = hex("#efe4cf"), TUFF = hex("#ead9bd"), CAPC = hex("#6f665d"), VOLC = hex("#8a7f74"), FLOORC = hex("#e3d0ac");
  const CH = [[0.16, 0.14, 0.07, 0.46], [0.38, 0.1, 0.06, 0.4], [0.6, 0.16, 0.075, 0.5], [0.28, 0.34, 0.07, 0.48], [0.5, 0.36, 0.06, 0.42], [0.74, 0.36, 0.07, 0.46], [0.14, 0.52, 0.06, 0.4], [0.4, 0.58, 0.07, 0.48], [0.62, 0.58, 0.06, 0.42], [0.86, 0.14, 0.055, 0.38]];
  const chim = (x, y) => { let h = 0; for (const [cx, cy, r, hh] of CH) { const d = Math.hypot(x - cx, y - cy) / r; if (d < 1) h = Math.max(h, hh * Math.pow(1 - d, 0.55) * (d < 0.3 ? 1 : 1)); } return h; };
  const capAt = (x, y) => { for (const [cx, cy, r] of CH) if (Math.hypot(x - cx, y - cy) < r * 0.3) return true; return false; };
  const volcano = (x, y) => { const d = Math.hypot(x - 0.78, (y - 0.86) * 1.1) / 0.3; return d < 1 ? 1.0 * Math.pow(1 - d, 1.3) - 0.12 * Math.exp(-((d / 0.12) ** 2)) : 0; };
  const PLAT = 0.5;
  return {
    key: "cappa", aria: "カッパドキアの妖精の煙突ができるまでの立体のモデル",
    steps: [
      ["①火山が噴火して、灰が積もる", "近くの火山が何度も噴火して、厚い火山灰が大地をおおった。"],
      ["②灰が固まり、上にかたい岩がのる", "積もった灰は固まって、やわらかい凝灰岩に。その上を、溶岩が固まったかたい岩がおおった。"],
      ["③雨や風が、割れ目から削る", "雨や雪どけの水、風が、割れ目からやわらかい凝灰岩を少しずつ削っていく。"],
      ["④かたい岩が帽子になって残る", "かたい岩がのった部分だけが、帽子をかぶった柱として残った。これが「妖精の煙突」。やわらかい岩は掘りやすく、人は中に家や教会をつくった。"],
    ],
    size: [2.4, 2.3, 1.4], base: -0.25, view: { yaw: -0.3, pitch: 0.55 }, scale: 4.4, center: [0.5, 0.5, 0.25],
    z: (x, y, t) => {
      const fill = lerp(0.14, PLAT, ss(0, 1, t)), e = ss(1.1, 3, t);
      const ground = e <= 0 ? fill : lerp(PLAT, 0.08 + Math.min(PLAT - 0.08, chim(x, y) * 1.0) + 0.012 * Math.sin(x * 25 + y * 19), e);
      return Math.max(ground + 0.01 * Math.sin(x * 17 + y * 11) * (1 - ss(0.5, 1, t)), volcano(x, y) + 0.1);
    },
    color: (x, y, z, t) => {
      if (volcano(x, y) + 0.1 > z - 0.002 && volcano(x, y) > 0.05) return mix(VOLC, hex("#5e554d"), ss(0.7, 1.0, z));
      const a = ss(0.5, 1, t), e = ss(1.1, 3, t);
      let c = mix(ASH, hex("#e3d8c2"), 0.5 + 0.5 * Math.sin(x * 21 + y * 13));
      c = mix(c, CAPC, a * (e <= 0 ? 1 : capAt(x, y) && z > 0.3 ? 1 : 1 - ss(0, 0.35, e)));   // 上をおおう、かたい岩
      if (e > 0.3 && !(capAt(x, y) && z > 0.3)) c = mix(c, z < 0.14 ? FLOORC : mix(TUFF, hex("#dcc7a4"), stripe(z, 9) * 0.5), ss(0.3, 0.6, e));
      return c;
    },
    cutAt: (x, y, zz, t) => (zz < 0.08 ? hex("#d9c8a8") : zz > PLAT - 0.05 && t > 0.5 ? mix(ASH, CAPC, ss(0.5, 1, t)) : mix(ASH, TUFF, ss(0.3, 1, t))),
    labels: (t) => [
      { s: "火山", p: [0.78, 0.86, 1.22] },
      t < 0.5 && { s: "火山灰が積もる", p: [0.35, 0.35, 0.3] },
      t >= 0.5 && t < 1.5 && { s: "かたい岩（溶岩が固まったもの）", p: [0.42, 0.3, 0.62], c: "#fff", halo: "#4d463f" },
      t >= 0.5 && t < 1.5 && { s: "やわらかい凝灰岩", p: [0.5, 0, 0.25] },
      t >= 1.5 && t < 2.5 && { s: "割れ目から削られる", p: [0.4, 0.3, 0.72] },
      t >= 2.5 && { s: "妖精の煙突", p: [0.4, 0.34, 0.74], size: 13 },
      t >= 2.5 && { s: "帽子（かたい岩）", p: [0.2, 0.06, 0.66], c: "#fff", halo: "#4d463f", size: 10 },
    ],
  };
})();

// ---------------- イグアスの滝：溶岩の段→滝→足元をえぐる→上流へ下がって峡谷 ----------------
const IGU = (() => {
  const BAS = hex("#6b6862"), BAS2 = hex("#55534e"), JUNGLE = hex("#6f9a5c"), WATER = hex("#4a93b5"), FOAM = hex("#f2f7f9"), POOL = hex("#3b7c9c");
  const H2 = 0.75, H1 = 0.42, H0 = 0.1;
  const chan = (x) => 1 - ss(0.2, 0.26, Math.abs(x - 0.5));            // 川の流れているところ
  const edge = (x, t, k) => {                                              // 段のふち（y）。kは上の段=1、下の段=0。滝は上流（奥）へ下がる
    const back = 0.3 * ss(2, 3, t) * Math.pow(Math.max(0, 1 - ((x - 0.5) / 0.24) ** 2), 0.5);
    return (k ? 0.42 : 0.26) + back + 0.012 * Math.sin(x * 33 + k * 2);
  };
  const ground = (x, y, t) => {
    const e1 = edge(x, t, 1), e0 = edge(x, t, 0);
    return H0 + (H1 - H0) * ss(e0 - 0.008, e0 + 0.008, y) + (H2 - H1) * ss(e1 - 0.008, e1 + 0.008, y);
  };
  const wet = (t) => ss(0.3, 1, t);
  return {
    key: "iguazu", aria: "イグアスの滝ができるまでの立体のモデル",
    steps: [
      ["①溶岩が何度も流れ、段ができる", "大昔、大量の溶岩が何度も流れ出て、玄武岩が階段のように重なった。"],
      ["②川が段差から落ちて、滝になる", "川が玄武岩の段差にさしかかり、2段の滝になって流れ落ちる。"],
      ["③落ちた水が、足元をえぐる", "落ちる水が、崖の下や岩と岩のさかいめを削っていく。支えを失った上の岩は、やがて崩れ落ちる。"],
      ["④滝は上流へ下がり、峡谷ができる", "崩れるたびに滝は少しずつ上流へ下がり、そのあとに峡谷が残った。いちばん奥が「悪魔の喉笛」。"],
    ],
    size: [2.4, 2.4, 1.3], base: -0.3, view: { yaw: -0.3, pitch: 0.62 }, scale: 4.5, center: [0.5, 0.5, 0.15],
    z: (x, y, t) => {
      const g = ground(x, y, t), e0 = edge(x, t, 0), e1 = edge(x, t, 1);
      const pool = 0.07 * ss(1.2, 2, t) * chan(x) * (Math.exp(-(((y - e0 + 0.04) / 0.035) ** 2)) + Math.exp(-(((y - e1 + 0.04) / 0.03) ** 2)) * 0.6);   // 滝つぼ
      return g - pool + 0.006 * Math.sin(x * 40 + y * 31);
    },
    color: (x, y, z, t) => {
      const w = wet(t) * chan(x), e0 = edge(x, t, 0), e1 = edge(x, t, 1);
      let c = mix(mix(BAS, BAS2, stripe(z, 6) * 0.6), JUNGLE, (1 - chan(x)) * (0.75 - 0.25 * ss(H1 - 0.02, H1 + 0.3, z) + 0.2 * Math.sin(x * 37 + y * 23)) * (Math.abs(z - H2) < 0.02 || Math.abs(z - H1) < 0.02 || z < H0 + 0.03 ? 1 : 0.15));
      if (w > 0) {
        const fall = Math.max(Math.exp(-(((y - e0) / 0.02) ** 2)), Math.exp(-(((y - e1) / 0.02) ** 2)));
        c = mix(c, mix(y < e0 - 0.03 ? POOL : WATER, FOAM, Math.min(1, fall + 0.5 * Math.exp(-(((y - e0 + 0.04) / 0.03) ** 2)) + 0.5 * Math.exp(-(((y - e1 + 0.035) / 0.025) ** 2)))), w);
      }
      return c;
    },
    cutAt: (x, y, zz) => (zz < -0.1 ? hex("#8a6a4a") : mix(BAS, BAS2, zz < H0 ? 0.9 : zz < H1 ? 0.5 : 0.1)),
    lines: (t) => [t > 2.5 && { pts: [[0.5, 0.36, 0.95], [0.5, 0.6, 0.95]], c: INK, w: 2.4, arrow: true }],
    labels: (t) => [
      t < 0.5 && { s: "玄武岩（溶岩が固まった岩）の段", p: [0.5, 0.6, 0.86] },
      t >= 0.5 && t < 2.5 && { s: "川", p: [0.5, 0.8, 0.82], c: "#fff", halo: "#2f6f9a", size: 13 },
      t >= 0.5 && t < 1.5 && { s: "2段の滝", p: [0.5, 0.34, 0.72] },
      t >= 1.5 && t < 2.5 && { s: "滝つぼが、足元をえぐる", p: [0.5, 0.12, 0.3] },
      t >= 2.5 && { s: "滝が上流へ下がる", p: [0.5, 0.48, 1.08] },
      t >= 2.5 && { s: "あとに残った峡谷", p: [0.5, 0.3, 0.3], c: "#fff", halo: "#2f6f9a" },
      t >= 2.5 && { s: "悪魔の喉笛", p: [0.5, 0.92, 0.9] },
    ],
  };
})();

// ---------------- グランド・キャニオン：地層→持ち上がる→川が削る→深く広い谷 ----------------
const CANYON = (() => {
  const LAY = ["#4a4650", "#8d8a86", "#b5553a", "#d8a468", "#c9794f", "#e6cf9c"].map(hex);   // 下から上へ
  const up = (t) => 0.5 * ss(0, 1, t);                                   // 持ち上がった高さ
  const TOP0 = 0.4;
  const layer = (zz, t) => { const v = (zz - up(t) + 0.2) / (TOP0 + 0.2); return v <= 0 ? LAY[0] : LAY[Math.min(5, Math.floor(clamp(v, 0, 0.999) * 6))]; };
  const river = (y) => 0.5 + 0.11 * Math.sin(y * 5.2 + 0.6) + 0.04 * Math.sin(y * 11);
  const cut = (x, y, t) => {
    const d = Math.abs(x - river(y)), dep = 0.16 * ss(1.1, 2, t) + 0.62 * ss(2, 3, t), wid = 0.04 + 0.34 * ss(2, 3, t);
    if (dep <= 0) return 0;
    const u = clamp(d / wid), prof = 1 - Math.pow(u, 0.8);              // 中心ほど深い
    const stepd = Math.round(prof * 5) / 5;                               // かたい層は崖、やわらかい層は斜面（階段のような谷の壁）
    return dep * lerp(prof, stepd, 0.55 * ss(2, 3, t)) * (1 + 0.1 * Math.sin(y * 23 + x * 9));
  };
  return {
    key: "canyon", aria: "グランド・キャニオンができるまでの立体のモデル",
    steps: [
      ["①地層が積み重なる", "海や砂漠、川の時代をくり返しながら、何億年もかけて地層が積み重なった。いちばん下の岩は約20億年前のもの。"],
      ["②大地が持ち上がる", "約7,000万〜3,000万年前、プレートの動きで、この一帯が平らなまま高く持ち上がった。これがコロラド高原。"],
      ["③コロラド川が削り始める", "約500〜600万年前、コロラド川が高原を下へ下へと削り始めた。"],
      ["④谷が深く、広くなる", "川が谷を深くし、流れこむ支流が谷を広げて、深さ約1.8kmの大峡谷に。いまも少しずつ削られ続けている。"],
    ],
    size: [2.4, 2.3, 1.35], base: -0.3, view: { yaw: -0.3, pitch: 0.6 }, scale: 4.4, center: [0.5, 0.5, 0.3],
    z: (x, y, t) => TOP0 + up(t) - cut(x, y, t),
    color: (x, y, z, t) => {
      const c = cut(x, y, t), d = Math.abs(x - river(y));
      if (t > 1.1 && d < 0.013) return hex("#4a93b5");
      return c < 0.012 ? mix(LAY[5], hex("#d9c08c"), 0.5 + 0.5 * Math.sin(x * 23 + y * 31)) : layer(z, t);
    },
    cutAt: (x, y, zz, t) => layer(zz, t),
    lines: (t) => [t > 0.4 && t < 1.5 && { pts: [[0.9, 0, 0.0], [0.9, 0, 0.45]], c: INK, w: 2.6, arrow: true }],
    labels: (t) => [
      t < 0.5 && { s: "積み重なった地層", p: [0.5, 0, 0.28], c: "#fff", halo: "#7a4a35" },
      { s: "いちばん下は約20億年前の岩", p: [0.5, 0, -0.2], c: "#fff", halo: "#3a3740", size: 10 },
      t >= 0.5 && t < 1.5 && { s: "コロラド高原", p: [0.5, 0.5, 1.0], size: 13 }, t >= 0.5 && t < 1.5 && { s: "持ち上がる", p: [0.78, 0, 0.25] },
      t >= 1.5 && t < 2.5 && { s: "コロラド川", p: [0.5, 0.5, 1.0], c: "#2f6f9a" },
      t >= 2.5 && { s: "深さ約1.8km", p: [0.5, 0.5, 1.04], size: 12 }, t >= 2.5 && { s: "コロラド川", p: [river(0.2), 0.2, 0.36], c: "#fff", halo: "#2f6f9a", size: 10 },
    ],
  };
})();

// ---------------- ウルル：砂や小石→海の底で岩に→地層が立ち上がる→ウルルだけが残る ----------------
const ULURU = (() => {
  const RED = hex("#c0562f"), RED2 = hex("#a8482a"), SANDC = hex("#d9a273"), MTN = hex("#8a8076"), SEA = [150, 188, 205], PLAIN = hex("#d6a071");
  const tilt = (t) => ss(1.15, 2, t) * 1.45;                               // 地層の傾き（ラジアン。最後はほぼ垂直）
  const beds = (x, zz, t) => { const a = tilt(t); return stripe(zz * Math.cos(a) + (x - 0.5) * Math.sin(a), 8); };
  const dome = (x, y) => { const d = Math.hypot((x - 0.52) / 0.3, (y - 0.5) / 0.2); return d < 1 ? 0.52 * bump(d, 3) : 0; };
  const mtn = (x, y) => 0.95 * Math.exp(-((x / 0.2) ** 2)) * (0.8 + 0.2 * Math.sin(y * 9));
  const fan = (x, y) => 0.12 + 0.3 * Math.exp(-(x / 0.55)) * (1 - 0.3 * Math.abs(y - 0.5));
  return {
    key: "uluru", aria: "ウルルができるまでの立体のモデル",
    steps: [
      ["①山から砂や小石が流れ出る", "約5億5,000万年前、西にあった高い山脈が削られ、砂や小石がふもとに扇のように積もった。"],
      ["②海に沈み、岩になる", "やがて海の底に沈み、上に積もったものの重みで押し固められて岩に。これがアルコースという砂岩。"],
      ["③地層が立ち上がる", "約4億〜3億年前、大地が横から押されて地層が折れ曲がった。ウルルの地層は、ほぼ垂直に。"],
      ["④まわりが削られ、ウルルだけが残る", "3億年ほどかけて、まわりのやわらかい岩が削られ、かたいウルルが平原に残った。赤いのは、岩にふくまれる鉄がさびた色。"],
    ],
    size: [2.5, 2.2, 1.3], base: -0.35, view: { yaw: -0.28, pitch: 0.58 }, scale: 4.5, center: [0.5, 0.5, 0.15],
    z: (x, y, t) => {
      const a = ss(0, 1, t), e = ss(2.1, 3, t);
      const z0 = Math.max(fan(x, y), mtn(x, y) + 0.1), flat = 0.4 + 0.008 * Math.sin(x * 21 + y * 17);
      const z2 = lerp(z0, flat, a);
      return e <= 0 ? z2 : lerp(flat, 0.08 + 0.008 * Math.sin(x * 21 + y * 17) + dome(x, y), e);
    },
    color: (x, y, z, t) => {
      const a = ss(0.2, 1, t), e = ss(2.1, 3, t);
      let c = mtn(x, y) + 0.1 > fan(x, y) && t < 0.6 ? MTN : mix(SANDC, hex("#cf9466"), 0.5 + 0.5 * Math.sin(x * 30 + y * 11));
      c = mix(c, mix(RED, RED2, beds(x, 0.4, t) * 0.5), a * ss(1.3, 1.9, t));       // 陸に出ると、赤い岩の地層が見える
      if (e > 0) c = mix(c, z > 0.12 ? mix(RED, RED2, beds(x, z, t) * 0.5) : mix(PLAIN, hex("#cc9364"), 0.5 + 0.5 * Math.sin(x * 23 + y * 37)), e);
      return c;
    },
    cutAt: (x, y, zz, t) => {
      const a = ss(0.3, 1, t), e = ss(2.1, 3, t);
      if (zz < -0.2) return hex("#c9b08c");
      let c = mix(SANDC, mix(RED, RED2, beds(x, zz, t) * 0.6), a);
      if (e > 0 && Math.abs(x - 0.52) > 0.3) c = mix(c, hex("#d8b48e"), e * 0.7);   // まわりは、やわらかい岩
      return c;
    },
    layers: [{ top: (x, y, t) => 0.62, color: () => SEA, alpha: (t) => ss(0.4, 1, t) * (1 - ss(1.2, 1.7, t)) }],
    lines: (t) => [
      t < 0.5 && { pts: [[0.2, 0.5, 0.75], [0.5, 0.5, 0.42]], c: INK, w: 2.4, arrow: true, dash: [5, 4] },
      t > 1.5 && t < 2.5 && { pts: [[0.02, 0, 0.72], [0.2, 0, 0.72]], c: INK, w: 2.6, arrow: true }, t > 1.5 && t < 2.5 && { pts: [[0.98, 0, 0.72], [0.8, 0, 0.72]], c: INK, w: 2.6, arrow: true },
    ],
    labels: (t) => [
      t < 0.5 && { s: "高い山脈", p: [0.06, 0.5, 1.2] }, t < 0.5 && { s: "砂や小石が流れ出る", p: [0.55, 0.5, 0.52] },
      t >= 0.5 && t < 1.5 && { s: "海", p: [0.5, 0.5, 0.66], c: "#fff", halo: "#2f6f9a", size: 13 }, t >= 0.5 && t < 1.5 && { s: "押し固められて岩に（アルコース）", p: [0.5, 0, 0.12], c: "#fff", halo: "#8a3d20", size: 10 },
      t >= 1.5 && t < 2.5 && { s: "横から押されて、地層が立つ", p: [0.5, 0.5, 0.95] },
      t >= 2.5 && { s: "ウルル（高さ348m）", p: [0.52, 0.5, 0.78], size: 13 }, t >= 2.5 && { s: "まわりは削られて平原に", p: [0.5, 0, -0.08] },
    ],
  };
})();

// ---------------- オーストラリアの平らさ：山ができる→境目から遠くなる→削られる→低く平らに ----------------
const FLAT = (() => {
  const ROCKC = hex("#a98a6c"), LOW = hex("#d2a878"), GREEN = hex("#a9b386"), SNOW = hex("#f4f6f7");
  // 高さは、最後のステップで同じ縮尺になるようにしている（1万m＝1.0。海面が0）
  const keep = (t) => 1 - ss(1, 3, t);                                    // 山がどれくらい残っているか
  const ridge = (x, y) => {
    const r = 0.55 * Math.exp(-(((x - 0.5 - 0.06 * Math.sin(y * 5)) / 0.2) ** 2)) + 0.28 * Math.exp(-(((x - 0.22) / 0.12) ** 2)) + 0.3 * Math.exp(-(((x - 0.8) / 0.13) ** 2));
    return 1.45 * r * (0.72 + 0.28 * Math.sin(y * 13 + x * 5) * Math.cos(y * 7 - x * 11));
  };
  const low = (x, y) => 0.033 + 0.012 * Math.sin(x * 9 + y * 7) * Math.cos(y * 5) + 0.19 * Math.exp(-(((x - 0.36) / 0.13) ** 2) - (((y - 0.3) / 0.2) ** 2));   // 低い平原と、コジオスコ山
  return {
    key: "flat", aria: "オーストラリアが平らになるまでの立体のモデル",
    steps: [
      ["①大陸がぶつかり、山ができる", "大昔、大陸どうしがぶつかって、高い山脈が押し上げられた。"],
      ["②プレートの境目から遠くなる", "オーストラリアはプレートの真ん中に。山を押し上げる力が届かず、新しい山がほとんどできなくなった。"],
      ["③何億年も削られ続ける", "雨や風、川が山を少しずつ削り、削られた砂や泥が低い土地を埋めていく。"],
      ["④低く、平らな大陸に", "平均の標高は約330m。いちばん高いコジオスコ山でも2,228mで、富士山より1,500mほど低い。"],
    ],
    size: [2.5, 2.2, 1.5], base: -0.22, view: { yaw: -0.28, pitch: 0.5 }, scale: 4.5, center: [0.5, 0.5, 0.2],
    z: (x, y, t) => lerp(low(x, y), 0.1 + ridge(x, y), keep(t)) + 0.004 * Math.sin(x * 31 + y * 27),
    color: (x, y, z) => { const c = mix(mix(LOW, GREEN, 0.4 + 0.3 * Math.sin(x * 17 + y * 23)), ROCKC, ss(0.12, 0.4, z)); return mix(c, SNOW, ss(0.62, 0.8, z)); },
    cutAt: (x, y, zz) => (zz < 0 ? hex("#c7a986") : hex("#b99873")),
    front: (t, line, tag) => {
      if (t > 2.5) {
        line([[0, 0], [1, 0]], INK, 1.2, [5, 4]); tag("海面", 0.985, -0.06, INK, 10, "right");
        line([[0.62, 0.033], [0.78, 0.378], [0.94, 0.033]], INK, 1.4, [4, 4]); tag("富士山 3,776m", 0.78, 0.46, INK, 10);
      }
    },
    lines: (t) => [
      t < 0.5 && { pts: [[0.02, 0.5, 0.9], [0.22, 0.5, 0.9]], c: INK, w: 2.6, arrow: true }, t < 0.5 && { pts: [[0.98, 0.5, 0.9], [0.78, 0.5, 0.9]], c: INK, w: 2.6, arrow: true },
    ],
    labels: (t) => [
      t < 0.5 && { s: "ぶつかる", p: [0.12, 0.5, 1.02] }, t < 0.5 && { s: "ぶつかる", p: [0.88, 0.5, 1.02] }, t < 1.5 && { s: "高い山脈", p: [0.5, 0.5, 1.02], size: 13 },
      t >= 0.5 && t < 1.5 && { s: "プレートの境目は、ずっと遠く", p: [0.5, 0, -0.1] },
      t >= 1.5 && t < 2.5 && { s: "雨や風、川に削られる", p: [0.5, 0.5, 1.02] },
      t >= 2.5 && { s: "コジオスコ山 2,228m", p: [0.36, 0.3, 0.32] }, t >= 2.5 && { s: "平均の標高 約330m", p: [0.75, 0.8, 0.1] }, t >= 2.5 && { s: "（高さは同じ縮尺）", p: [0.3, 0, -0.14], size: 10 },
    ],
  };
})();

// ---------------- パタゴニア：アンデス山脈を越える西風 ----------------
const PATA = (() => {
  const FOREST = hex("#6f9a5c"), ROCKC = hex("#9a8f82"), ICE = hex("#f1f6f9"), STEPPE = hex("#d9c48c"), SEA = [112, 170, 196];
  const prof = (x) => {   // 西（左）から東（右）への、山の形
    const andes = 0.95 * Math.exp(-(((x - 0.47) / 0.15) ** 2)), plain = 0.14 * ss(0.5, 0.75, x);
    return -0.12 + 0.2 * ss(0.1, 0.2, x) + andes + plain;
  };
  const zf = (x, y) => prof(x) * (0.86 + 0.14 * Math.sin(y * 8 + x * 4) * ss(0.2, 0.5, prof(x))) + 0.012 * Math.sin(x * 37 + y * 21);
  const WX = [0.07, 0.3, 0.47, 0.64, 0.86], MO = [100, 65, 35, 12, 8];   // 風の位置と、風に残っている水分（目安）
  const at = (arr, t) => { const i = Math.min(3, Math.floor(clamp(t, 0, 4))); return lerp(arr[i], arr[i + 1], clamp(t, 0, 4) - i); };
  return {
    key: "patagonia", aria: "アンデス山脈を越える西風の立体のモデル",
    slider: { label: "風を進める" },
    steps: [
      ["①太平洋の上", "海の上を渡るあいだに、西風は水分をたっぷり含んでいく。"],
      ["②西の斜面をのぼる", "山にぶつかった風は斜面をはい上がり、冷やされて雲になって雨を降らせる。チリ側に深い森が育つのはこのため。"],
      ["③山の上", "高いところでは、雨は雪に。降り積もった雪が固まって、巨大な氷原ができた。"],
      ["④東の斜面をくだる", "水分を落としきった風は、乾いたまま一気に吹きおろす。"],
      ["⑤東の平原", "雨がほとんど届かず、木の少ない草原が広がる。これがアルゼンチン側の景色。"],
    ],
    size: [3.0, 1.9, 1.25], base: -0.4, view: { yaw: -0.22, pitch: 0.5 }, scale: 4.7, center: [0.5, 0.5, 0.25],
    z: (x, y) => zf(x, y),
    color: (x, y, z) => {
      const west = 1 - ss(0.42, 0.5, x);
      let c = mix(mix(STEPPE, hex("#cbb57a"), 0.5 + 0.5 * Math.sin(x * 29 + y * 17)), mix(FOREST, hex("#5c8a4e"), 0.5 + 0.5 * Math.sin(x * 41 + y * 23)), west);
      c = mix(c, ROCKC, ss(0.5, 0.72, z));
      return mix(c, ICE, ss(0.72, 0.86, z));
    },
    cutAt: (x, y, zz) => (zz < -0.2 ? hex("#c9b594") : hex("#d8c8a8")),
    layers: [{ top: () => 0, color: () => SEA, alpha: () => 1 }],
    lines: (t) => {
      const X = at(WX, t), n = 28, pts = [], rest = [];
      for (let i = 0; i <= n; i++) { const x = lerp(0.0, 0.99, i / n); (x <= X ? pts : rest).push([x, 0.5, Math.max(0.2, zf(x, 0.5) + 0.22)]); }
      if (pts.length < 2) pts.push([X, 0.5, Math.max(0.2, zf(X, 0.5) + 0.22)]);
      return [rest.length > 1 && { pts: [pts[pts.length - 1], ...rest], c: "rgba(27,35,48,.35)", w: 1.6, dash: [4, 4] }, { pts, c: "#1f6f5b", w: 3.2, arrow: true }];
    },
    marks: (t) => {
      const X = at(WX, t), zz = Math.max(0.2, zf(X, 0.5) + 0.22);
      return [
        t < 2.6 && { type: "cloud", p: [X, 0.5, zz + 0.22], a: 1 - ss(2.1, 2.6, t), size: lerp(1.15, 0.7, clamp(t / 2.5)) },
        t > 0.5 && t < 1.6 && { type: "rain", p: [X, 0.5, zz + 0.1], a: ss(0.5, 0.9, t) * (1 - ss(1.3, 1.6, t)) },
        t > 1.5 && t < 2.6 && { type: "snow", p: [X, 0.5, zz + 0.1], a: ss(1.5, 1.9, t) * (1 - ss(2.2, 2.6, t)) },
      ];
    },
    hud: (g, W, H, t, tag) => {   // 風に残っている水分（目安）
      const mo = at(MO, t), x0 = 12, y0 = H - 16, w = 110;
      tag("風に残っている水分", x0, y0 - 14, INK, 10, "left");
      g.fillStyle = "#e6edf0"; g.fillRect(x0, y0 - 5, w, 9); g.fillStyle = "#3b82a0"; g.fillRect(x0, y0 - 5, w * mo / 100, 9);
      g.strokeStyle = INK; g.lineWidth = 1.2; g.strokeRect(x0, y0 - 5, w, 9);
    },
    labels: () => [
      { s: "太平洋", p: [0.06, 0.2, 0.03], c: "#fff", halo: "#2f6f9a" }, { s: "森（チリ）", p: [0.27, 0, -0.08] }, { s: "氷原", p: [0.47, 0.5, 1.02] }, { s: "乾いた草原（アルゼンチン）", p: [0.8, 0, -0.08] },
      { s: "西", p: [0.02, 0, -0.3], size: 10 }, { s: "東", p: [0.98, 0, -0.3], size: 10 },
    ],
  };
})();

// ---------------- ウユニ塩湖：月ごとの雨と、鏡張り ----------------
const UYUNI = (() => {
  const RAIN = [42, 37, 27, 1, 1, 1, 1, 1, 2, 1, 10, 22];   // 月ごとの雨の量（mm、目安）
  const state = (m) => ([12, 1, 2, 3].includes(m) ? 2 : m === 11 || m === 4 ? 1 : 0);   // 0 乾いた白い大地 / 1 水が少し / 2 鏡張りのチャンス
  const TXT = [
    ["乾季：白い塩の大地", "水が干上がり、六角形の塩の模様が地平線まで続く。車で塩原の奥まで走れる時期。"],
    ["季節の変わり目", "ところどころに水たまりが残る時期。鏡張りになるかは、その年の雨しだい。"],
    ["雨季：鏡張りのチャンス", "雨の帯が南へ下りてきて、ウユニにも雨が降る。平らな塩の上に浅く水がたまり、風のない日は空を映す鏡に。"],
  ];
  const wetAt = (t) => { const i = Math.floor(clamp(t, 0, 11)), j = Math.min(11, i + 1); return lerp(state(i + 1), state(j + 1), clamp(t, 0, 11) - i) / 2; };
  const SALT = hex("#f6f4ee"), EDGE = hex("#d9d2c2"), MTN = hex("#a79685"), SKY = [176, 212, 232];
  const hexEdge = (x, y) => {   // 塩の六角形の模様：いちばん近い六角形のふちまでの近さ（0がふち）
    const px = x * 11, py = y * 11 * 0.92, m = (v, r) => ((v % r) + r) % r - r / 2;
    const ax = m(px, 1), ay = m(py, 1.7320508), bx = m(px - 0.5, 1), by = m(py - 0.8660254, 1.7320508);
    const gx = ax * ax + ay * ay < bx * bx + by * by ? ax : bx, gy = ax * ax + ay * ay < bx * bx + by * by ? ay : by;
    return 0.5 - Math.max(Math.abs(gx), Math.abs(gx) * 0.5 + Math.abs(gy) * 0.8660254);
  };
  const mtn = (x, y) => 0.42 * ss(0.8, 0.98, y) * (0.6 + 0.4 * Math.sin(x * 9 + 1) * Math.sin(x * 4)) + 0.3 * Math.exp(-(((x - 0.8) / 0.12) ** 2) - (((y - 0.72) / 0.12) ** 2));
  const dip = (x, y) => 0.012 * Math.sin(x * 7 + 1) * Math.sin(y * 6 + 2);   // ごくわずかなくぼみ（水たまりになるところ）
  return {
    key: "uyuni", aria: "ウユニ塩湖の雨季と乾季の立体のモデル", useM: true,
    slider: { label: "月", fmt: (st) => `${st + 1}月` },
    steps: RAIN.map((r, i) => { const [a, b] = TXT[state(i + 1)]; return [`${i + 1}月：${a}`, b]; }),
    size: [2.6, 2.4, 1.1], base: -0.22, view: { yaw: -0.25, pitch: 0.42 }, scale: 4.5, center: [0.5, 0.5, 0.12],
    z: (x, y) => 0.02 + dip(x, y) + mtn(x, y),
    color: (x, y, z, t) => {
      if (mtn(x, y) > 0.012) return mix(MTN, hex("#8c7b6b"), ss(0.1, 0.4, z));
      return mix(SALT, EDGE, (1 - ss(0.015, 0.05, hexEdge(x, y))) * 0.9);
    },
    cutAt: (x, y, zz) => (zz > -0.06 ? hex("#efeae0") : hex("#cdbfa6")),
    layers: [{ top: (x, y, t) => 0.02 - 0.014 + 0.03 * wetAt(t), color: (x, y) => mix(SKY, [222, 236, 244], 0.5 + 0.5 * Math.sin(x * 5 + y * 3)), alpha: () => 1 }],
    marks: (t) => [
      { type: "cloud", p: [0.3, 0.6, 0.75], size: 1.1 }, { type: "cloud", p: [0.7, 0.4, 0.85], size: 0.9 },
      wetAt(t) > 0.5 && { type: "rain", p: [0.3, 0.6, 0.62], a: ss(0.5, 1, wetAt(t)) }, wetAt(t) > 0.5 && { type: "rain", p: [0.7, 0.4, 0.72], a: ss(0.5, 1, wetAt(t)) },
    ],
    hud: (g, W, H, t, tag) => {   // 月ごとの雨の量
      const m = Math.round(clamp(t, 0, 11)), x0 = 12, bw = 9, gap = 3, y0 = H - 20, hmax = 34;
      tag("月ごとの雨の量（目安）", x0, y0 - hmax - 10, INK, 10, "left");
      RAIN.forEach((r, i) => {
        const h = Math.max(1.5, hmax * r / 42), x = x0 + i * (bw + gap);
        g.fillStyle = i === m ? "#1f6f5b" : "#c9d8d2"; g.fillRect(x, y0 - h, bw, h);
        if (i === m) { g.strokeStyle = INK; g.lineWidth = 1.2; g.strokeRect(x, y0 - h, bw, h); }
        g.font = `${i === m ? 800 : 500} 8px "Noto Sans JP", sans-serif`; g.textAlign = "center"; g.textBaseline = "top"; g.fillStyle = INK; g.fillText(String(i + 1), x + bw / 2, y0 + 3);
      });
      tag(`${m + 1}月：約${RAIN[m]}mm`, x0 + 12 * (bw + gap) + 6, y0 - 8, "#175243", 10, "left");
    },
    labels: (t) => [
      wetAt(t) > 0.75 && { s: "浅い水が、空を映す", p: [0.45, 0.3, 0.06], c: "#2f6f9a" },
      wetAt(t) < 0.25 && { s: "六角形の塩の模様", p: [0.45, 0.3, 0.06] },
      wetAt(t) >= 0.25 && wetAt(t) <= 0.75 && { s: "ところどころに水たまり", p: [0.45, 0.3, 0.06] },
    ],
  };
})();

// ---------------- サントリーニ島：火山の島→大噴火→くずれ落ちる→三日月の島 ----------------
const SANTO = (() => {
  const LAND = hex("#c9b58f"), GREENC = hex("#a9b184"), CLIFF = hex("#8c5b46"), ASH = hex("#e9e2d2"), LAVA = hex("#f0703a"), SEA = [70, 132, 176], DARK = hex("#4c4a4d");
  const pol = (x, y) => { const dx = x - 0.5, dy = (y - 0.5) * 1.05; return [Math.hypot(dx, dy), Math.atan2(dy, dx)]; };
  const cone = (r) => (r < 0.43 ? 0.78 * Math.pow(1 - r / 0.43, 1.25) : 0) - 0.3 * ss(0.4, 0.5, r);
  const gapA = (a) => Math.exp(-(((Math.abs(a) > Math.PI / 2 ? Math.PI - Math.abs(a) : 9) / 0.5) ** 2));   // 西側（左）の切れ目
  const cald = (r, a) => {   // くずれたあとの形：外側の輪だけが残る
    const rim = 0.29 + 0.02 * Math.sin(a * 3 + 1), inner = ss(rim - 0.012, rim + 0.012, r);
    const ring = Math.min(cone(r), 0.3 - 1.2 * Math.max(0, r - 0.31));
    return lerp(-0.34 + 0.05 * Math.sin(a * 2), lerp(ring, -0.2, gapA(a) * (r < 0.45 ? 1 : 0)), inner);
  };
  return {
    key: "santorini", aria: "サントリーニ島ができるまでの立体のモデル",
    steps: [
      ["①海の上に、大きな火山の島", "何十万年も噴火をくり返して、ひとつの大きな火山の島ができていた。地下には、大きなマグマだまり。"],
      ["②約3,600年前、大噴火が起きる", "地下のマグマが、軽石や火山灰になって一気に噴き出した。過去1万年で最大級の噴火のひとつ。"],
      ["③支えを失い、島の真ん中がくずれ落ちる", "マグマが出て空っぽになった地下に、山の真ん中が落ちこんだ。このくぼみを「カルデラ」という。そこへ海水が流れこんだ。"],
      ["④輪の形の島が残り、真ん中に新しい火山", "残ったふちが、いまのサントリーニ島。高さ300mほどの崖の上に、白い町が並ぶ。カルデラの真ん中では、新しい火山の島（ネア・カメニ）が育っている。"],
    ],
    size: [2.4, 2.3, 1.3], base: -0.85, view: { yaw: -0.3, pitch: 0.62 }, scale: 4.4, center: [0.5, 0.5, -0.1],
    z: (x, y, t) => {
      const [r, a] = pol(x, y), c = ss(1.15, 2, t);
      const z0 = cone(r) + 0.02 * Math.sin(a * 7) * ss(0.1, 0.3, r);
      const nea = 0.6 * ss(2.2, 3, t) * Math.exp(-((Math.hypot(x - 0.47, y - 0.52) / 0.09) ** 2));
      return (c <= 0 ? z0 : lerp(z0, cald(r, a), c)) + nea;
    },
    color: (x, y, z, t) => {
      const [r, a] = pol(x, y), c = ss(1.15, 2, t), er = ss(0.5, 1, t) * (1 - ss(2.2, 3, t));
      if (Math.hypot(x - 0.47, y - 0.52) < 0.12 && t > 2.2 && z > -0.05) return mix(DARK, hex("#6a6763"), stripe(z, 20));
      let col = mix(LAND, GREENC, 0.4 + 0.3 * Math.sin(a * 9 + r * 30));
      col = mix(col, ASH, er * 0.8);
      if (c > 0.3 && r < 0.31 && z > -0.02 && z < 0.27) col = mix(CLIFF, hex("#b89472"), stripe(z, 12));   // カルデラの崖（地層が見える）
      if (c > 0.6 && r >= 0.29 && r < 0.335 && z > 0.2 && Math.sin(a * 23) > 0.2 && gapA(a) < 0.3) col = mix(col, [255, 255, 255], ss(2, 2.6, t));   // 崖の上の白い町
      if (t < 1.6 && r < 0.05) col = mix(col, LAVA, ss(0.5, 1, t) * (1 - ss(1.2, 1.6, t)));
      return col;
    },
    cutAt: (x, y, zz, t) => {
      const d = Math.hypot((x - 0.5) / 0.22, (zz + 0.52) / 0.16);
      if (d < 1) return mix(LAVA, hex("#7b6a5e"), ss(0.9, 1.5, t));
      return zz < -0.3 ? hex("#b7a58c") : hex("#cdbc9c");
    },
    layers: [{ top: () => 0, color: () => SEA, alpha: () => 1 }],
    marks: (t) => [t > 0.5 && t < 1.7 && { type: "cloud", p: [0.5, 0.5, 1.15], size: 1.9, c: "#8f8a86", a: ss(0.5, 1, t) * (1 - ss(1.3, 1.7, t)) }, t > 0.5 && t < 1.7 && { type: "cloud", p: [0.56, 0.5, 1.45], size: 1.4, c: "#a8a39d", a: ss(0.6, 1, t) * (1 - ss(1.3, 1.7, t)) }],
    labels: (t) => [
      t < 0.5 && { s: "火山の島", p: [0.5, 0.5, 0.95], size: 13 },
      t < 1.5 && { s: "マグマだまり", p: [0.5, 0, -0.52], c: "#fff", halo: "#c2552f" },
      t >= 0.5 && t < 1.5 && { s: "軽石と火山灰が噴き出す", p: [0.5, 0.5, 1.75] },
      t >= 1.5 && t < 2.5 && { s: "カルデラ（海水が入る）", p: [0.5, 0.5, 0.08], c: "#fff", halo: "#2f6f9a" },
      t >= 1.5 && t < 2.5 && { s: "空になった地下", p: [0.5, 0, -0.52] },
      t >= 2.5 && { s: "サントリーニ島", p: [0.84, 0.3, 0.36], size: 12 }, t >= 2.5 && { s: "ネア・カメニ（新しい火山）", p: [0.47, 0.52, 0.5], size: 10 },
    ],
  };
})();

// ---------------- サンゴ礁：島のまわりの礁→島が沈む→ラグーン→輪の形の環礁 ----------------
const REEF = (() => {
  const ISL = hex("#7c9a62"), ROCKC = hex("#6f6a63"), SANDC = hex("#f1e6c4"), CORAL = hex("#e8c9b0"), DEEP = [52, 112, 160], LAG = [112, 204, 205];
  const RR = 0.34;                                                         // 礁の輪の半径
  const pol = (x, y) => Math.hypot(x - 0.5, (y - 0.5) * 1.05) * (1 + 0.05 * Math.sin(Math.atan2(y - 0.5, x - 0.5) * 3));
  const sink = (t) => (t <= 1 ? 0.42 * ss(0, 1, t) : 0.42 + 0.36 * ss(1, 2, t));
  const island = (r, t) => 0.7 * Math.pow(Math.max(0, 1 - r / 0.36), 1.15) - 0.02 - sink(t);
  const reef = (r) => -0.012 - 0.5 * Math.min(1, ((r - RR) / 0.05) ** 2);
  return {
    key: "reef", aria: "サンゴ礁ができるまでの立体のモデル",
    steps: [
      ["①火山の島のまわりに、サンゴ礁ができる", "あたたかく浅い海で、島の岸にそってサンゴが育つ。これが「裾礁」。沖縄やバリ島、セブ島の多くがこの形。"],
      ["②島がゆっくり沈み、サンゴは上へ育つ", "島は少しずつ沈むが、サンゴは光の届く浅さを保って上へ育つ。島とサンゴ礁のあいだに、浅く静かな海「ラグーン」ができる。これが「堡礁」。ボラボラ島が有名。"],
      ["③島が沈みきり、輪の形だけが残る", "島が海の下に消えても、サンゴ礁の輪は残る。これが「環礁」。モルディブの島は、ほとんどがこの輪の上にある。"],
    ],
    size: [2.4, 2.3, 1.2], base: -0.75, view: { yaw: -0.28, pitch: 0.66 }, scale: 4.4, center: [0.5, 0.5, -0.1],
    z: (x, y, t) => {
      const r = pol(x, y), a = Math.atan2(y - 0.5, x - 0.5);
      const lagoon = r < RR ? -0.09 - 0.03 * ss(1, 2, t) : -0.55;
      const cay = 0.03 * ss(0.8, 2, t) * Math.max(0, Math.sin(a * 4 + 0.6)) * Math.exp(-(((r - RR) / 0.02) ** 2));   // 礁の上にできる砂の島
      return Math.max(island(r, t), reef(r) + cay, lagoon);
    },
    color: (x, y, z, t) => {
      const r = pol(x, y);
      if (island(r, t) >= z - 0.001 && z > -0.02) return z < 0.03 ? SANDC : mix(ISL, ROCKC, ss(0.3, 0.6, z + sink(t)));
      if (z > 0.002) return SANDC;
      return Math.abs(r - RR) < 0.06 ? mix(CORAL, hex("#d8a98f"), 0.5 + 0.5 * Math.sin(x * 70) * Math.sin(y * 64)) : hex("#d9cfae");
    },
    cutAt: (x, y, zz, t) => { const r = pol(x, y); return zz <= island(r, t) + 0.01 ? (zz < -0.6 ? hex("#5c5852") : ROCKC) : CORAL; },
    layers: [{ top: () => 0, color: (x, y) => (pol(x, y) < RR - 0.01 ? LAG : pol(x, y) < RR + 0.05 ? mix(LAG, DEEP, 0.45) : DEEP), alpha: () => 1 }],
    lines: (t) => [t > 0.4 && t < 1.6 && { pts: [[0.5, 0, 0.5 - sink(t)], [0.5, 0, 0.2 - sink(t)]], c: INK, w: 2.6, arrow: true }],
    labels: (t) => [
      t < 0.5 && { s: "火山の島", p: [0.5, 0.5, 0.82], size: 13 }, t < 0.5 && { s: "サンゴ礁（裾礁）", p: [0.5, 0.1, 0.1] },
      t >= 0.5 && t < 1.5 && { s: "ラグーン（浅く静かな海）", p: [0.5, 0.26, 0.08], c: "#175243" }, t >= 0.5 && t < 1.5 && { s: "島が沈む", p: [0.64, 0, 0.0] },
      t >= 0.5 && t < 1.5 && { s: "サンゴ礁（堡礁）", p: [0.5, 0.88, 0.14] },
      t >= 1.5 && { s: "環礁", p: [0.5, 0.5, 0.2], size: 13, c: "#175243" }, t >= 1.5 && { s: "沈んだ島", p: [0.5, 0, -0.45], c: "#fff", halo: "#4d4a45" }, t >= 1.5 && { s: "サンゴがつくった石灰岩", p: [0.5, 0, -0.14], size: 10 },
    ],
  };
})();

// ---------------- ハワイ：動かないホットスポットの上を、プレートが動く ----------------
const HAWAII = (() => {
  const GREENC = hex("#6f9a5c"), ROCKC = hex("#5f5a55"), LAVA = hex("#f0703a"), PLATE = hex("#8f8a84"), MANTLE = hex("#f0c7a2"), SEA = [58, 120, 168];
  const HX = 0.8, GAP = 0.2;                                               // ホットスポットの位置、島と島の間かく
  const shift = (t) => 0.1 + GAP * t;                                       // プレートが動いた量
  const isles = (t) => { const out = [], s = shift(t); for (let k = 0; k < 5; k++) { const d = s - k * GAP; if (d > -0.09) out.push([HX - Math.max(0, d), d]); } return out; };   // [位置, ホットスポットを離れてからの距離]
  const hOf = (d) => (d < 0.1 ? lerp(-0.25, 0.46, ss(-0.09, 0.1, d)) : 0.46 * (1 - 0.8 * ss(0.1, 0.72, d)) - 0.08 * ss(0.5, 0.75, d));   // 育つ → 削られて低くなる
  return {
    key: "hawaii", aria: "ハワイの島が一列に並ぶしくみの立体のモデル",
    steps: [
      ["①ホットスポットの上に、火山の島ができる", "地球の深いところから、熱い岩がわき上がってくる場所がある。これがホットスポット。その真上で、海底から火山が育って島になる。"],
      ["②プレートが動き、島はホットスポットから離れる", "島をのせた太平洋プレートは、年に7〜10cmほど北西へ動く。離れた島は噴火が止まり、ホットスポットの上では次の火山が育ちはじめる。"],
      ["③これをくり返して、島が一列に並ぶ", "ホットスポットは動かず、プレートだけが動くので、古い島から順に北西へ並んでいく。"],
      ["④古い島ほど、削られて低くなる", "いちばん古いカウアイ島は約500万年前の島で、深い谷が刻まれている。いちばん新しいハワイ島は、いまも噴火が続く。その沖では、次の島になる海底火山が育っている。"],
    ],
    size: [3.0, 1.8, 1.25], base: -0.9, view: { yaw: -0.2, pitch: 0.55 }, scale: 4.7, center: [0.5, 0.5, -0.2],
    z: (x, y, t) => {
      let h = -0.34;
      for (const [px, d] of isles(t)) { const top = hOf(d), r = Math.hypot(x - px, (y - 0.5) * 0.62) / 0.105; if (r < 1.6) h = Math.max(h, -0.34 + (top + 0.34) * Math.exp(-r * r * 1.1) * (1 + 0.1 * ss(0.3, 0.7, d) * Math.sin(Math.atan2(y - 0.5, x - px) * 7))); }
      return h;
    },
    color: (x, y, z, t) => {
      let c = z < 0 ? hex("#77726c") : mix(GREENC, ROCKC, ss(0.3, 0.55, z));
      for (const [px, d] of isles(t)) if (d < 0.1 && Math.hypot(x - px, (y - 0.5) * 0.62) < 0.02) c = LAVA;
      return c;
    },
    cutAt: (x, y, zz) => {
      if (zz > -0.52) return PLATE;
      const w = 0.035 + 0.05 * ss(-0.6, -0.9, zz);
      return Math.abs(x - HX) < w ? LAVA : MANTLE;
    },
    layers: [{ top: () => 0, color: () => SEA, alpha: () => 1 }],
    lines: () => [{ pts: [[0.6, 0, -0.43], [0.2, 0, -0.43]], c: "#fff", w: 2.6, arrow: true }],
    labels: (t) => {
      const L = isles(t), out = [{ s: "ホットスポット（動かない）", p: [HX - 0.02, 0, -0.74], c: "#fff", halo: "#c2552f", size: 10 }, { s: "太平洋プレート（北西へ動く）", p: [0.38, 0, -0.34], size: 10 }];
      if (t < 0.5) out.push({ s: "火山の島", p: [L[0][0], 0.5, 0.66], size: 12 });
      if (t >= 0.5 && t < 2.5) { out.push({ s: "噴火が止まった島", p: [L[0][0] - 0.06, 0.5, 0.62], size: 10 }); out.push({ s: "次の火山", p: [HX + 0.06, 0.5, 0.74], size: 10, c: "#c2552f" }); }
      if (t >= 2.5) { out.push({ s: "カウアイ島（古い）", p: [L[0][0], 0.5, 0.42], size: 10 }); out.push({ s: "ハワイ島（新しい）", p: [L[L.length - 2][0], 0.5, 0.7], size: 10 }); out.push({ s: "次の島（海底火山）", p: [HX + 0.06, 0.2, 0.06], size: 10, c: "#fff", halo: "#2f6f9a" }); }
      return out;
    },
  };
})();

// ---------------- ナミブ砂漠：冷たい海流がつくる、海辺の砂漠 ----------------
const NAMIB = (() => {
  const PALE = hex("#ead9a8"), RED = hex("#c8683a"), GRAV = hex("#cdbf9e"), SEA = [74, 128, 160];
  const zf = (x, y) => {
    if (x < 0.27) return -0.25;
    const land = 0.04 + 0.16 * ss(0.3, 1, x), d = ss(0.4, 0.55, x);
    const dune = d * (0.13 + 0.05 * Math.sin(y * 3)) * Math.pow(Math.abs(Math.sin((x * 1.0 + 0.06 * Math.sin(y * 4) + y * 0.1) * 22)), 0.8);
    return lerp(-0.25, land, ss(0.27, 0.31, x)) + dune;
  };
  return {
    key: "namib", aria: "ナミブ砂漠ができるしくみの立体のモデル",
    steps: [
      ["①海岸にそって、冷たい海流が流れる", "南極のほうから、冷たいベンゲラ海流が北へ流れてくる。海面の温度は、同じ緯度の海よりずっと低い。"],
      ["②海の上の空気が冷やされ、雨雲ができない", "冷たい海の上の空気は重く、上にあがれない。雨を降らせる高い雲が育たないので、海のすぐそばなのに雨が降らない。"],
      ["③届くのは、霧だけ", "冷やされた空気は、低い霧になって朝のうちに内陸へ流れこむ。砂漠の生きものは、この霧の水で生きている。"],
      ["④風が砂を運び、赤い砂丘ができる", "川が海へ運んだ砂を、風が内陸へ吹きもどす。砂は長い時間のあいだに鉄分がさびて赤くなるので、内陸の古い砂丘ほど赤い。"],
    ],
    size: [3.0, 1.9, 1.3], base: -0.5, view: { yaw: -0.22, pitch: 0.5 }, scale: 4.7, center: [0.5, 0.5, 0.15],
    z: (x, y) => zf(x, y),
    color: (x, y, z) => (x < 0.42 ? mix(GRAV, PALE, ss(0.33, 0.42, x)) : mix(PALE, RED, ss(0.45, 0.85, x) * (0.85 + 0.15 * Math.sin(x * 40 + y * 9)))),
    cutAt: (x, y, zz) => (zz < -0.25 ? hex("#b8a98a") : hex("#d9c9a0")),
    layers: [{ top: () => 0, color: () => SEA, alpha: () => 1 }],
    lines: (t) => [
      { pts: [[0.13, 0.12, 0.02], [0.13, 0.88, 0.02]], c: "#fff", w: 3, arrow: true },
      t > 0.5 && t < 2.5 && { pts: [[0.0, 0, 0.36], [0.62, 0, 0.36]], c: INK, w: 1.4, dash: [5, 4] },
      t > 2.5 && { pts: [[0.3, 0.5, 0.62], [0.62, 0.5, 0.62]], c: INK, w: 2.6, arrow: true },
    ],
    marks: (t) => [
      t > 1.5 && { type: "cloud", p: [lerp(0.2, 0.4, ss(1.5, 2.2, t)), 0.35, 0.2], size: 1.3, a: ss(1.5, 2, t) * (1 - 0.6 * ss(2.5, 3, t)) },
      t > 1.5 && { type: "cloud", p: [lerp(0.24, 0.5, ss(1.6, 2.3, t)), 0.7, 0.24], size: 1.1, a: ss(1.6, 2.1, t) * (1 - 0.6 * ss(2.5, 3, t)) },
    ],
    labels: (t) => [
      { s: "ベンゲラ海流（寒流）", p: [0.13, 0, -0.1], c: "#fff", halo: "#2f6f9a", size: 10 }, { s: "大西洋", p: [0.1, 0, -0.36], size: 10 },
      t >= 0.5 && t < 2.5 && { s: "あたたかい空気", p: [0.44, 0, 0.5], c: "#c2552f", size: 10 }, t >= 0.5 && t < 2.5 && { s: "冷たく重い空気", p: [0.44, 0, 0.22], c: "#2f6f9a", size: 10 },
      t >= 0.5 && t < 1.5 && { s: "雲が上へ育たない", p: [0.62, 0.5, 0.95] },
      t >= 1.5 && t < 2.5 && { s: "霧が内陸へ", p: [0.45, 0.5, 0.75] },
      t >= 2.5 && { s: "風が砂を運ぶ", p: [0.46, 0.5, 0.78] }, t >= 2.5 && { s: "内陸ほど赤い砂丘", p: [0.78, 0, -0.2] },
    ],
  };
})();

// ---------------- 死海：大地の裂け目にできた、海面より低い湖 ----------------
const DEADSEA = (() => {
  const HILL = hex("#d2b98c"), ROCKC = hex("#b99f78"), SALT = hex("#f5f3ee"), LAKE = [70, 150, 170];
  const LV0 = -0.38, LV1 = -0.44;                                           // 湖の水面（1万m＝1.0 ではなく、見やすく強調している）
  const level = (t) => (t <= 1 ? lerp(-0.95, LV0, ss(0.35, 1, t)) : lerp(LV0, LV1, ss(2, 3, t)));
  const valley = (x, y) => { const d = Math.abs(x - 0.5 - 0.03 * Math.sin(y * 5)) / 0.5; return 0.36 - 1.1 * (1 - ss(0.18, 0.5, d)) + 0.03 * Math.sin(x * 19 + y * 13) * ss(0.4, 0.7, d); };
  return {
    key: "deadsea", aria: "死海ができるしくみの立体のモデル",
    steps: [
      ["①大地が裂けて、深い谷ができる", "アフリカからつづく大地の裂け目（大地溝帯）の北のはし。2つのプレートがずれ動き、あいだが落ちこんで細長い谷になった。"],
      ["②川が流れこむ。でも、出口がない", "北からヨルダン川が流れこんで湖に。まわりより低いので、水が出ていく川はない。"],
      ["③水だけが蒸発して、塩が残る", "暑く乾いた土地なので、水はどんどん蒸発する。川が運んできた塩分だけが残り、塩の濃さは海の約10倍に。体が浮くのはこのため。"],
      ["④水面は、いまも下がり続けている", "川の水が農業などに使われ、流れこむ水が減った。湖面は海面より約430m低く、毎年1mほど下がっている。岸には白い塩が残る。"],
    ],
    size: [2.5, 2.2, 1.25], base: -0.95, view: { yaw: -0.28, pitch: 0.6 }, scale: 4.5, center: [0.5, 0.5, -0.25],
    z: (x, y, t) => lerp(0.36 + 0.03 * Math.sin(x * 19 + y * 13), valley(x, y), ss(0, 0.9, t)),
    color: (x, y, z, t) => {
      let c = mix(HILL, ROCKC, ss(0.2, -0.5, z) * 0.7 + 0.15 * Math.sin(x * 31 + y * 17));
      if (t > 2 && z < LV0 + 0.012 && z > level(t) - 0.01) c = mix(c, SALT, ss(2, 2.5, t));   // 水が引いたあとに残る塩
      return c;
    },
    cutAt: (x, y, zz) => mix(hex("#cdb58a"), hex("#b99f78"), stripe(zz, 5) > 0.5 ? 0.8 : 0.2),
    layers: [{ top: (x, y, t) => level(t), color: () => LAKE, alpha: () => 1 }],
    front: (t, line, tag) => { line([[0, 0], [1, 0]], INK, 1.2, [5, 4]); tag("海面（0m）", 0.985, 0.07, INK, 10, "right"); },
    lines: (t) => [
      t < 0.6 && { pts: [[0.4, 0.5, 0.6], [0.2, 0.5, 0.6]], c: INK, w: 2.6, arrow: true }, t < 0.6 && { pts: [[0.6, 0.5, 0.6], [0.8, 0.5, 0.6]], c: INK, w: 2.6, arrow: true },
      t > 0.5 && t < 2.5 && { pts: [[0.5, 1, -0.3], [0.5 + 0.03 * Math.sin(4), 0.8, level(t) + 0.01]], c: "#2f6f9a", w: 3, arrow: true },
      ...(t > 1.5 && t < 2.5 ? [0.42, 0.5, 0.58].map((x) => ({ pts: [[x, 0.4, LV0 + 0.05], [x, 0.4, LV0 + 0.42]], c: "#2f6f9a", w: 2, arrow: true, dash: [4, 4] })) : []),
    ],
    labels: (t) => [
      t < 0.5 && { s: "大地が裂ける", p: [0.5, 0.5, 0.74] },
      t >= 0.5 && t < 2.5 && { s: "ヨルダン川", p: [0.5, 1, -0.16], c: "#2f6f9a", size: 10 },
      t >= 0.5 && t < 1.5 && { s: "出口のない湖", p: [0.5, 0.4, LV0 + 0.1], c: "#fff", halo: "#2f6f9a" },
      t >= 1.5 && t < 2.5 && { s: "水だけが蒸発する", p: [0.5, 0.4, LV0 + 0.56], c: "#2f6f9a" },
      t >= 2.5 && { s: "死海（海面より約430m低い）", p: [0.5, 0.4, LV1 + 0.12], c: "#fff", halo: "#2f6f9a", size: 10 }, t >= 2.5 && { s: "岸に残った塩", p: [0.5, 0, -0.62] },
    ],
  };
})();

// ---------------- マッターホルン：氷河が四方から削った、とがった山 ----------------
const HORN = (() => {
  const ROCKC = hex("#8f8a86"), GREENC = hex("#8fae7c"), SNOW = hex("#f6f9fb"), ICE = [226, 240, 248];
  const uv = (x, y) => { const dx = x - 0.5, dy = (y - 0.5) * 1.05; return [Math.abs(dx + dy) * 0.707, Math.abs(dx - dy) * 0.707]; };
  const dome = (x, y) => 0.12 + 0.62 * Math.exp(-((Math.hypot(x - 0.5, y - 0.5) / 0.3) ** 2));
  const horn = (x, y) => { const [a, b] = uv(x, y), m = Math.max(a, b), n = Math.min(a, b); return Math.max(0.1 + 0.03 * Math.sin(x * 9 + y * 7), 0.98 - 2.3 * Math.pow(m, 0.68) + 0.85 * n); };
  const ice = (t) => (t <= 1 ? ss(0.1, 1, t) : 1 - ss(2.1, 3, t));
  return {
    key: "horn", aria: "マッターホルンのとがった形ができるまでの立体のモデル",
    steps: [
      ["①はじめは、なだらかな山", "アフリカとヨーロッパの大陸がぶつかり、押し上げられてできたアルプスの山。はじめは、もっと丸い形だった。"],
      ["②氷河期、四方の斜面に氷河ができる", "山の四方のくぼみに雪がたまり、氷河に。氷河は、すべり落ちながら岩をけずり取っていく。"],
      ["③くぼみが広がり、山がやせていく", "氷河は斜面をスプーンでえぐるように削る。四方から削られて、山はどんどん細くなる。"],
      ["④氷がとけて、とがった峰が現れる", "残ったのは、4つの面と鋭い尾根をもつピラミッドの形。このような山を「ホルン」と呼ぶ。マッターホルンは標高4,478m。"],
    ],
    size: [2.3, 2.3, 1.45], base: -0.15, view: { yaw: -0.5, pitch: 0.42 }, scale: 4.5, center: [0.5, 0.5, 0.4],
    z: (x, y, t) => lerp(dome(x, y), horn(x, y), ss(0.6, 2.4, t)),
    color: (x, y, z, t) => { const i = ice(t); let c = mix(GREENC, ROCKC, Math.max(ss(0.2, 0.42, z), i * 0.6)); return mix(c, SNOW, Math.max(ss(0.72, 0.9, z), i * ss(0.3, 0.55, z) * 0.85)); },
    cutAt: () => hex("#b3ada6"),
    layers: [{ top: (x, y, t) => -0.4 + 0.76 * ice(t) + 0.04 * Math.sin(x * 6) * Math.sin(y * 5), color: () => ICE, alpha: () => 1 }],
    labels: (t) => [
      t < 0.5 && { s: "なだらかな山", p: [0.5, 0.5, 0.92], size: 13 },
      t >= 0.5 && t < 2.5 && { s: "氷河", p: [0.24, 0.2, 0.52], size: 13 }, t >= 1.5 && t < 2.5 && { s: "四方から削られる", p: [0.5, 0.5, 1.12] },
      t >= 2.5 && { s: "ホルン（とがった峰）", p: [0.5, 0.5, 1.14], size: 12 }, t >= 2.5 && { s: "氷河が削ったくぼみ", p: [0.3, 0.12, 0.3], size: 10 },
    ],
  };
})();

// ---------------- 張家界：砂岩の台地→割れ目→石の柱の森 ----------------
const PILLAR = (() => {
  const SANDS = hex("#c9a37a"), SANDS2 = hex("#b58e68"), GREENC = hex("#5f8f55"), SEA = [70, 140, 170];
  const PL = [];
  for (let k = 0; k < 26; k++) PL.push([0.1 + ((k * 0.618034) % 1) * 0.8, 0.08 + ((k * 0.754877) % 1) * 0.84, 0.03 + ((k * 7) % 5) * 0.006, 0.5 + ((k * 3) % 7) * 0.035]);
  const pillars = (x, y) => { let h = 0; for (const [cx, cy, r, hh] of PL) { const d = Math.max(Math.abs(x - cx), Math.abs(y - cy) * 1.05) / r; if (d < 1) h = Math.max(h, hh * bump(d, 5)); } return h; };
  const topZ = (t) => lerp(-0.3, 0.72, ss(0, 1, t));
  return {
    key: "pillar", aria: "張家界の石の柱ができるまでの立体のモデル",
    steps: [
      ["①海の底に砂が積もり、厚い砂岩になる", "約4億年前、浅い海の底に石英の砂が厚く積もり、かたい砂岩の層になった。"],
      ["②持ち上がって台地に。たての割れ目が入る", "大地の動きで砂岩が持ち上がり、高い台地に。そのとき、岩にたての割れ目がたくさん入った。"],
      ["③水と氷が、割れ目を広げていく", "雨水が割れ目にしみこみ、冬は凍ってふくらむ。割れ目は少しずつ広がり、谷になっていく。"],
      ["④柱だけが残り、石の森になる", "割れ目のあいだの岩だけが、高さ200mをこえる柱として残った。その数は3,000本以上。頂上には木が生えている。"],
    ],
    size: [2.4, 2.3, 1.4], base: -0.6, view: { yaw: -0.3, pitch: 0.52 }, scale: 4.5, center: [0.5, 0.5, 0.1],
    z: (x, y, t) => { const e = ss(1.1, 3, t); return e <= 0 ? topZ(t) : lerp(0.72, 0.04 + 0.02 * Math.sin(x * 11 + y * 9) + Math.min(0.72, pillars(x, y)), e); },
    color: (x, y, z, t) => {
      const e = ss(1.1, 3, t);
      let c = mix(SANDS, SANDS2, stripe(z, 14) * 0.6);
      if (t > 0.5 && e < 0.5) { const cr = Math.min(Math.abs(Math.sin(x * 17 + y * 2)), Math.abs(Math.sin(y * 15 - x * 3))); c = mix(c, hex("#5d4a3a"), (1 - ss(0, 0.08, cr)) * ss(0.6, 1, t) * (1 - e * 2)); }
      if (t > 0.6) c = mix(c, GREENC, Math.max(e * (1 - ss(0.06, 0.14, z)) * 0.9, (z > 0.44 ? 0.75 : 0) * ss(0.7, 1.2, t)) * (z > 0.44 && e > 0 && e < 1 && pillars(x, y) < 0.3 ? 0 : 1));
      return c;
    },
    cutAt: (x, y, zz, t) => { const v = zz - topZ(Math.min(t, 1)); return mix(SANDS, SANDS2, stripe(v, 6) > 0.5 ? 0.85 : 0.15); },
    layers: [{ top: () => 0, color: () => SEA, alpha: () => 1 }],
    labels: (t) => [
      t < 0.5 && { s: "浅い海", p: [0.5, 0.5, 0.05], c: "#fff", halo: "#2f6f9a", size: 13 }, t < 0.5 && { s: "石英の砂岩の層", p: [0.5, 0, -0.45] },
      t >= 0.5 && t < 1.5 && { s: "台地（たての割れ目）", p: [0.5, 0.5, 0.86] },
      t >= 1.5 && t < 2.5 && { s: "割れ目が谷になる", p: [0.5, 0.5, 0.92] },
      t >= 2.5 && { s: "石の柱の森", p: [0.5, 0.5, 0.98], size: 13 },
    ],
  };
})();

const MODELS = { fjord: FJ, rift: RIFT, butte: BUTTE, karst: KARST, pinnacle: PINN, cappa: CAPPA, iguazu: IGU, canyon: CANYON, uluru: ULURU, flat: FLAT, patagonia: PATA, uyuni: UYUNI, santorini: SANTO, reef: REEF, hawaii: HAWAII, namib: NAMIB, deadsea: DEADSEA, horn: HORN, pillar: PILLAR };
export const hasTerrain = (k) => !!MODELS[k];

// ---------------- 描く ----------------
function build(M, t, fine) {
  const nx = fine ? 92 : 46, ny = fine ? 104 : 52, row = nx + 1;
  const z = new Float32Array(row * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) z[j * row + i] = M.z(i / nx, j / ny, t);
  const L = (M.layers || []).map((ly) => {
    const a = ly.alpha(t);
    if (a <= 0.01) return null;
    const top = new Float32Array(z.length);
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) top[j * row + i] = ly.top(i / nx, j / ny, t);
    return { top, a, ly };
  }).filter(Boolean);
  return { t, nx, ny, row, z, L, fine };
}

function draw(cv, M, S, view) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const W = cv.clientWidth || 340, H = Math.round(W * 0.8);
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + "px"; }
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bare = !!cv.dataset.bare;   // 初回案内（onboard.html）用：背景なし・地名や図なしで、モデルだけを描く
  if (bare) g.clearRect(0, 0, W, H); else { g.fillStyle = "#fbf6ee"; g.fillRect(0, 0, W, H); }
  g.lineJoin = "round"; g.lineCap = "round";

  const [SX, SY, SZ] = M.size, [CX, CY, CZ] = M.center;
  const cy0 = Math.cos(view.yaw), sy0 = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const s = W / M.scale;
  const P = (x, y, z) => {
    const a = (x - CX) * SX, b = (y - CY) * SY, X = a * cy0 - b * sy0, Y = a * sy0 + b * cy0;
    return [W / 2 + X * s, H * 0.5 - (Y * sp + (z - CZ) * SZ * cp) * s];
  };
  const { t, nx, ny, row, z, L } = S;
  const shade = (dx, dy) => 1 + 0.17 * Math.tanh(dx * 0.5) - 0.07 * Math.tanh(dy * 0.5);   // 光は左手前の上から

  // 1. 地面と、その上の層（奥の列から手前へ）
  const quad = (p, q, r, u, st) => { g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.lineTo(r[0], r[1]); g.lineTo(u[0], u[1]); g.closePath(); g.fillStyle = st; g.fill(); g.strokeStyle = st; g.lineWidth = 0.6; g.stroke(); };
  for (let j = ny - 1; j >= 0; j--) {
    const y0 = j / ny, y1 = (j + 1) / ny;
    for (let n = 0; n < nx; n++) {
      const i = sy0 > 0 ? nx - 1 - n : n, a = j * row + i, b = a + 1, c = a + row + 1, d = a + row;
      const x0 = i / nx, x1 = (i + 1) / nx, zm = (z[a] + z[b] + z[c] + z[d]) / 4;
      const dx = ((z[b] + z[c]) - (z[a] + z[d])) / 2 * nx * SZ / SX, dy = ((z[c] + z[d]) - (z[a] + z[b])) / 2 * ny * SZ / SY;
      const col = M.color((x0 + x1) / 2, (y0 + y1) / 2, zm, t).map((v) => v * shade(dx, dy));
      quad(P(x0, y0, z[a]), P(x1, y0, z[b]), P(x1, y1, z[c]), P(x0, y1, z[d]), rgb(col));
      for (const { top, a: al, ly } of L) {
        const dA = top[a] - z[a], dB = top[b] - z[b], dC = top[c] - z[c], dD = top[d] - z[d];
        if (dA <= 0 && dB <= 0 && dC <= 0 && dD <= 0) continue;
        // 層が地面より上にあるところだけをぬる（ふちは、タイルの辺の上で高さがそろう点をつなぐ）
        const vs = [[x0, y0, top[a], dA], [x1, y0, top[b], dB], [x1, y1, top[c], dC], [x0, y1, top[d], dD]], pts = [];
        for (let k = 0; k < 4; k++) {
          const u = vs[k], v = vs[(k + 1) % 4];
          if (u[3] > 0) pts.push(P(u[0], u[1], u[2]));
          if ((u[3] > 0) !== (v[3] > 0)) { const f = u[3] / (u[3] - v[3]); pts.push(P(lerp(u[0], v[0], f), lerp(u[1], v[1], f), lerp(u[2], v[2], f))); }
        }
        if (pts.length < 3) continue;
        const st = rgb(ly.color((x0 + x1) / 2, (y0 + y1) / 2, t), al);
        g.beginPath(); pts.forEach((q, k) => (k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath();
        g.fillStyle = st; g.fill();
        if (al > 0.99) { g.strokeStyle = st; g.lineWidth = 0.6; g.stroke(); }
      }
    }
  }

  // 2. 切り口（手前と、見えている横の面）
  const face = (pt, n, zAt, topsAt) => {
    // 地面の中（cutAt があれば、地層などの色を場所ごとにぬる）
    if (M.cutAt) {
      const nz = S.fine ? 18 : 10, kn = S.fine ? 1 : 2;
      let zmax = M.base; for (let k = 0; k <= n; k++) zmax = Math.max(zmax, zAt(k));
      const dz = (zmax - M.base) / nz;
      for (let k = 0; k < n; k += kn) {
        const k1 = Math.min(n, k + kn), z0 = zAt(k), z1 = zAt(k1), u0 = k / n, u1 = k1 / n, um = (u0 + u1) / 2;
        for (let m = 0; m < nz; m++) {
          const za = M.base + m * dz, zb = za + dz;
          if (z0 <= za && z1 <= za) break;
          const [fx, fy] = pt(um);
          quad(P(...pt(u0), Math.min(za, z0)), P(...pt(u1), Math.min(za, z1)), P(...pt(u1), Math.min(zb, z1)), P(...pt(u0), Math.min(zb, z0)), rgb(M.cutAt(fx, fy, Math.min((za + zb) / 2, (z0 + z1) / 2), t)));
        }
      }
    } else {
      g.beginPath();
      for (let k = 0; k <= n; k++) { const p = P(...pt(k / n), zAt(k)); k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
      let p = P(...pt(1), M.base); g.lineTo(p[0], p[1]); p = P(...pt(0), M.base); g.lineTo(p[0], p[1]); g.closePath();
      g.fillStyle = rgb(M.cut); g.fill();
    }
    // 層（氷・水）
    L.forEach(({ a: al, ly }, li) => {
      const lc = ly.color(0.5, 0, t).map((v) => v * 0.84);   // 切り口は少し暗く
      for (let k = 0; k < n; k++) {
        const z0 = zAt(k), z1 = zAt(k + 1), t0 = topsAt(li, k), t1 = topsAt(li, k + 1), d0 = t0 - z0, d1 = t1 - z1;
        if (d0 <= 0 && d1 <= 0) continue;
        let u0 = k / n, u1 = (k + 1) / n, a0 = z0, a1 = z1, b0 = t0, b1 = t1;
        if (d0 <= 0) { const f = d0 / (d0 - d1); u0 = lerp(u0, u1, f); a0 = b0 = lerp(z0, z1, f); }
        if (d1 <= 0) { const f = d0 / (d0 - d1); u1 = lerp(k / n, u1, f); a1 = b1 = lerp(z0, z1, f); }
        const st = rgb(lc, al), q = [P(...pt(u0), a0), P(...pt(u1), a1), P(...pt(u1), b1), P(...pt(u0), b0)];
        g.beginPath(); q.forEach((v, m) => (m ? g.lineTo(v[0], v[1]) : g.moveTo(v[0], v[1]))); g.closePath();
        g.fillStyle = st; g.fill();
        if (al > 0.99) { g.strokeStyle = st; g.lineWidth = 0.6; g.stroke(); }
      }
    });
    // ふちの線
    g.beginPath();
    for (let k = 0; k <= n; k++) { const q = P(...pt(k / n), zAt(k)); k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }
    let p = P(...pt(1), M.base); g.lineTo(p[0], p[1]); p = P(...pt(0), M.base); g.lineTo(p[0], p[1]); g.closePath();
    g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();
  };
  const sideI = sy0 > 0 ? 0 : nx;   // 見えている横の面
  face((u) => [sideI / nx, u, 0].slice(0, 2), ny, (k) => z[k * row + sideI], (li, k) => L[li].top[k * row + sideI]);
  face((u) => [u, 0], nx, (k) => z[k], (li, k) => L[li].top[k]);

  // 3. 線と名前
  const tagAt = (str, x, y, c = INK, size = 11, al = "center", halo = "#fbf6ee") => {
    g.font = `800 ${size}px "Noto Sans JP", sans-serif`; g.textAlign = al; g.textBaseline = "middle";
    g.lineWidth = 3.5; g.strokeStyle = halo; g.strokeText(str, x, y); g.fillStyle = c; g.fillText(str, x, y);
  };
  for (const ln of (M.lines ? M.lines(t) : [])) {
    if (!ln) continue;
    const q = ln.pts.map((v) => P(...v));
    g.beginPath(); q.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.setLineDash(ln.dash || []); g.strokeStyle = ln.c; g.lineWidth = ln.w; g.stroke(); g.setLineDash([]);
    if (ln.arrow) {
      const [x1, y1] = q[q.length - 1], [x0, y0] = q[q.length - 2], an = Math.atan2(y1 - y0, x1 - x0), h = 8;
      g.beginPath(); g.moveTo(x1 - h * Math.cos(an - 0.5), y1 - h * Math.sin(an - 0.5)); g.lineTo(x1, y1); g.lineTo(x1 - h * Math.cos(an + 0.5), y1 - h * Math.sin(an + 0.5)); g.stroke();
    }
  }
  if (M.front) {
    const line = (pts, c, wd, dash) => {
      g.beginPath(); pts.forEach(([x, zz], k) => { const p = P(x, 0, Math.max(zz, M.base)); k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
      g.setLineDash(dash || []); g.strokeStyle = c; g.lineWidth = wd; g.stroke(); g.setLineDash([]);
    };
    M.front(t, line, (str, x, zz, c, size, al) => { const p = P(x, 0, zz); tagAt(str, p[0], p[1], c, size, al); });
  }
  for (const mk of (M.marks ? M.marks(t) : [])) {
    if (!mk) continue;
    const [x, y] = P(...mk.p), a = mk.a === undefined ? 1 : mk.a, k = mk.size || 1;
    g.globalAlpha = a;
    if (mk.type === "cloud") {
      g.fillStyle = mk.c || "#fff"; g.strokeStyle = INK; g.lineWidth = 1.3;
      g.beginPath(); [[-11, 3, 8], [0, -3, 11], [12, 3, 8], [1, 5, 8]].forEach(([dx, dy, r]) => { g.moveTo(x + (dx + r) * k, y + dy * k); g.arc(x + dx * k, y + dy * k, r * k, 0, 7); });
      g.stroke(); g.fill();
    } else if (mk.type === "rain") {
      g.strokeStyle = "#2f6f9a"; g.lineWidth = 2;
      for (let n = -1; n <= 1; n++) { g.beginPath(); g.moveTo(x + n * 9 + 2, y); g.lineTo(x + n * 9 - 2, y + 11); g.stroke(); }
    } else if (mk.type === "snow") {
      g.fillStyle = "#fff"; g.strokeStyle = INK; g.lineWidth = 1;
      [[-9, 0], [0, 5], [9, 1], [-3, 12], [6, 13]].forEach(([dx, dy]) => { g.beginPath(); g.arc(x + dx, y + dy, 2.4, 0, 7); g.fill(); g.stroke(); });
    }
    g.globalAlpha = 1;
  }
  if (M.hud && !bare) M.hud(g, W, H, t, tagAt);
  for (const lb of bare ? [] : M.labels(t)) {
    if (!lb) continue;
    const p = P(...lb.p);
    tagAt(lb.s, p[0], p[1], lb.c || INK, lb.size || 11, "center", lb.halo || "#fbf6ee");
  }
}

// ---------------- 記事の中に置く ----------------
const res = (M, st) => `<span>${M.steps[st][0]}</span><b>${M.steps[st][1]}</b>`;

const slText = (M, st) => (M.slider && M.slider.fmt ? M.slider.fmt(st) : `${st + 1} / ${M.steps.length}`);
export function terrainHtml(b) {
  const M = MODELS[b.k], n = M.steps.length, lab = (M.slider && M.slider.label) || "ステップ";
  const st = M.useM ? Math.min(n - 1, Math.max(0, (+b.m || 1) - 1)) : 0;   // 月で動かすモデルは、記事で決めた月から始める
  return `<figure class="bfig"><div class="mdl" data-mdl="t3d" data-k="${M.key}">
    <p class="mdl-h">手で動かしてみよう</p>
    <canvas class="mdl-3d" aria-label="${M.aria}"></canvas>
    <p class="mdl-hint">指でドラッグすると、向きを変えられます</p>
    <div class="mdl-res">${res(M, st)}</div>
    <label class="mdl-sl"><span>${lab}</span><input type="range" class="mdl-m" min="1" max="${n}" step="1" value="${st + 1}" aria-label="${lab}"><b>${slText(M, st)}</b></label>
  </div>${b.cap ? `<figcaption>${String(b.cap).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</figcaption>` : ""}</figure>`;
}

export function initTerrain(root) {
  const cv = root.querySelector("canvas"), r = root.querySelector(".mdl-m"), M = MODELS[root.dataset.k];
  if (!cv || !M || cv.dataset.on) return;
  cv.dataset.on = "1";
  const view = { ...M.view };
  let t = +r.value - 1, goal = t, S = build(M, t, true), raf = 0, idle = 0, drag = null;
  const paint = () => draw(cv, M, S, view);
  const settle = () => { clearTimeout(idle); idle = setTimeout(() => { if (!raf && !drag) { S = build(M, t, true); paint(); } }, 120); };
  const tick = () => {
    const dt = goal - t;
    const sp = cv.dataset.bare ? 2.3 : 1;   // 初回案内では、少し速く動かす
    t = Math.abs(dt) < 0.004 ? goal : t + clamp(dt * 0.06 * sp, -0.03 * sp, 0.03 * sp);   // ゆっくり、同じくらいの速さで近づく
    S = build(M, t, t === goal); paint();
    raf = t !== goal ? requestAnimationFrame(tick) : 0;
  };
  paint();
  r.addEventListener("input", () => {
    const st = +r.value - 1;
    goal = st;
    root.querySelector(".mdl-res").innerHTML = res(M, st);
    root.querySelector(".mdl-sl b").textContent = slText(M, st);
    if (!raf) raf = requestAnimationFrame(tick);
  });
  cv.addEventListener("pointerdown", (e) => { if (!raf) S = build(M, t, false); drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch }; cv.style.cursor = "grabbing"; try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
  cv.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const w = cv.clientWidth || 340;
    view.yaw = clamp(drag.yaw - ((e.clientX - drag.x) / w) * 2.2, -0.9, 0.9);
    view.pitch = clamp(drag.pitch + ((e.clientY - drag.y) / w) * 1.6, 0.25, 1.2);
    if (!raf) requestAnimationFrame(paint);
  });
  const up = () => { drag = null; cv.style.cursor = "grab"; settle(); };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  window.addEventListener("resize", paint);
}
