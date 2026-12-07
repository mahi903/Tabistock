// 本モード（試作・管理者だけ）：旅程を「本の見開き」で読む。記事を開いたままスマホを横にすると出て、縦に戻すと閉じる（app.js の bookSync）。
// 1つのDAYが1ページ。横画面は左に写真・右に文章、縦画面は上に写真・下に文章。横スワイプでめくる。
export function openBook(d, C) {
  const esc = C.esc, days = d.days || [], n = days.length + 2;
  const hero = (d.heroUrls && d.heroUrls[0]) || C.thumb || "";
  const ft = (k) => `<div class="bkft"><span>${esc(C.title)}</span><span>${k} / ${n}</span></div>`;
  let h = `<section class="bksp"><div class="bkL bkone">${hero ? `<img src="${esc(hero)}" alt="">` : ""}</div><div class="bkR bktx bkcv"><div class="bkey">${esc(C.place || "")}</div><h1>${esc(C.title)}</h1>${d.lead ? `<p class="bkld">${esc(d.lead)}</p>` : ""}<p class="bkby">${esc(C.author || "")}${C.period ? "<br>" + esc(C.period) : ""}・${days.length}日間</p></div></section>`;
  days.forEach((x, i) => {
    const ph = x.photoUrls || [], cap = (x.places || []).filter((p) => p && p.name).slice(0, 2).map((p) => p.name).join("・");
    const left = ph.length
      ? `<div class="bkphs">${ph.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`).join("")}</div>${cap ? `<div class="bkcap">${esc(cap)}</div>` : ""}${ph.length > 1 ? `<div class="bkcnt">1 / ${ph.length}</div>` : ""}`
      : `<b>${i + 1}</b>`;
    const body = String(x.text || "").split("\n").filter((p) => p.trim()).map((p) => `<p>${esc(p)}</p>`).join("");
    h += `<section class="bksp"><div class="bkL${ph.length ? "" : " bknop"}">${left}</div><div class="bkR bktx"><div class="bklab">DAY ${i + 1}${x.date ? `<span>${esc(x.date)}</span>` : ""}</div><h2>${esc(x.summary || "")}</h2><div class="bkrule"></div><div class="bkbody">${body}</div>${ft(i + 2)}</div></section>`;
  });
  // 費用は円グラフ（ドーナツ）で見せる。大きい項目から時計回り
  const cs = (C.costs || []).filter((c) => c[1] > 0), tot = C.total || cs.reduce((s, c) => s + c[1], 0), COL = C.cols || ["#1f6f5b"];
  let acc = 0;
  const arcs = cs.map((c, i) => {
    const a0 = (acc / tot) * Math.PI * 2, a1 = ((acc += c[1]) / tot) * Math.PI * 2, R = 52, r = 37, big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, ang) => `${(60 + rad * Math.sin(ang)).toFixed(2)} ${(60 - rad * Math.cos(ang)).toFixed(2)}`;
    if (cs.length === 1) return `<circle cx="60" cy="60" r="44.5" fill="none" stroke="${COL[0]}" stroke-width="15"/>`;
    return `<path d="M${p(R, a0)}A${R} ${R} 0 ${big} 1 ${p(R, a1)}L${p(r, a1)}A${r} ${r} 0 ${big} 0 ${p(r, a0)}Z" fill="${COL[i % COL.length]}" stroke="#fbf9f4" stroke-width="1"/>`;
  }).join("");
  const pie = cs.length ? `<div class="bkpie"><div class="bkpw"><svg viewBox="0 0 120 120" aria-hidden="true">${arcs}</svg><div class="bkpt"><small>合計</small><b>${C.yen(tot)}</b></div></div><ul>${cs.map((c, i) => `<li><i style="background:${COL[i % COL.length]}"></i><span>${esc(c[0])}</span><em>${Math.round((c[1] / tot) * 100)}%</em><b>${C.yen(c[1])}</b></li>`).join("")}</ul></div>` : "<p>費用の記録はありません。</p>";
  h += `<section class="bksp"><div class="bkL bktx bkap"><h2>費用</h2><div class="bkrule"></div><div class="bkbody">${pie}</div></div><div class="bkR bktx bkap"><h2>旅程</h2><div class="bkrule"></div><div class="bkbody"><ol>${days.map((x, i) => `<li><b>DAY ${i + 1}</b>${esc(x.summary || "")}</li>`).join("")}</ol></div>${ft(n)}</div></section>`;

  const root = document.createElement("div");
  root.id = "book";
  root.innerHTML = `<main class="bkrd">${h}</main>`;
  document.body.appendChild(root);
  const rd = root.querySelector(".bkrd");
  let cur = 0, W = 0;   // 今のページ番号と、そのときの幅（向きが変わって幅が変わったら、同じページ・同じ写真に合わせ直す）
  const go = (dir) => rd.scrollBy({ left: dir * rd.clientWidth, behavior: "smooth" });
  const onKey = (e) => { if (getComputedStyle(root).visibility !== "visible") return; if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape") close(); };
  const strips = [...root.querySelectorAll(".bkphs")];
  strips.forEach((p) => { p._k = 0; p._w = 0; });
  // 幅が変わったとき（縦⇄横）：スナップを一度切って、覚えておいたページと写真の位置にぴったり戻す
  const refit = () => {
    W = rd.clientWidth; rd.style.scrollSnapType = "none"; rd.scrollLeft = cur * W;
    strips.forEach((p) => { p._w = p.clientWidth; p.style.scrollSnapType = "none"; p.scrollLeft = p._k * p._w; });
    requestAnimationFrame(() => { rd.style.scrollSnapType = ""; strips.forEach((p) => (p.style.scrollSnapType = "")); });
  };
  const ro = new ResizeObserver(refit);
  function close() {
    removeEventListener("keydown", onKey); ro.disconnect();
    root.remove();
  }
  // 幅が変わっている途中のスクロールは数えない（ここでずれた番号を覚えると、写真と文章が半分ずつ見えてしまう）
  rd.addEventListener("scroll", () => { if (rd.clientWidth !== W) return; cur = Math.round(rd.scrollLeft / W); }, { passive: true });
  strips.forEach((p) => p.addEventListener("scroll", () => { if (p.clientWidth !== p._w) return; p._k = Math.round(p.scrollLeft / p._w); const c = p.parentNode.querySelector(".bkcnt"); if (c) c.textContent = `${p._k + 1} / ${p.children.length}`; }, { passive: true }));
  root.addEventListener("click", (e) => {
    const ps = e.target.closest(".bkphs");
    if (ps && ps.children.length > 1) {   // 写真の右側タップで次、左側タップで前
      const r = ps.getBoundingClientRect(), k = Math.round(ps.scrollLeft / ps.clientWidth) + (e.clientX > r.left + r.width / 2 ? 1 : -1);
      if (k >= 0 && k < ps.children.length) ps.scrollTo({ left: k * ps.clientWidth, behavior: "smooth" });
      return; }
    if (e.clientX / innerWidth > 0.88) go(1);
  });
  addEventListener("keydown", onKey); ro.observe(rd); refit();
  return close;
}
