// 本モード（試作・管理者だけ）：旅程を「本の見開き」で読む。
// 1つのDAYが1ページ。横画面は左に写真・右に文章、縦画面は上に写真・下に文章。横スワイプでめくる。
export function openBook(d, C) {
  const esc = C.esc, days = d.days || [], n = days.length + 3;
  const hero = (d.heroUrls && d.heroUrls[0]) || C.thumb || "";
  const ft = (k) => `<div class="bkft"><span>${esc(C.title)}</span><span>${k} / ${n}</span></div>`;
  let h = `<section class="bksp"><div class="bkL bkone">${hero ? `<img src="${esc(hero)}" alt="">` : ""}</div><div class="bkR bktx bkcv"><div class="bkey">${esc(C.place || "")}</div><h1>${esc(C.title)}</h1>${d.lead ? `<p class="bkld">${esc(d.lead)}</p>` : ""}<p class="bkby">${esc(C.author || "")}${C.period ? "<br>" + esc(C.period) : ""}・${days.length}日間</p></div></section>`;
  days.forEach((x, i) => {
    const ph = x.photoUrls || [], cap = (x.places || []).filter((p) => p && p.name).slice(0, 2).map((p) => p.name).join("・");
    const left = ph.length
      ? `<div class="bkphs">${ph.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async">`).join("")}</div>${cap ? `<div class="bkcap">${esc(cap)}</div>` : ""}${ph.length > 1 ? `<div class="bkcnt">1 / ${ph.length}</div><div class="bktip">タップで次の写真</div>` : ""}`
      : `<b>${i + 1}</b>`;
    const body = String(x.text || "").split("\n").filter((p) => p.trim()).map((p) => `<p>${esc(p)}</p>`).join("");
    h += `<section class="bksp"><div class="bkL${ph.length ? "" : " bknop"}">${left}</div><div class="bkR bktx"><div class="bklab">DAY ${i + 1}${x.date ? `<span>${esc(x.date)}</span>` : ""}</div><h2>${esc(x.summary || "")}</h2><div class="bkrule"></div><div class="bkbody">${body}</div>${ft(i + 2)}</div></section>`;
  });
  const rows = (C.costs || []).map((c) => `<tr><td>${esc(c[0])}</td><td>${C.yen(c[1])}</td></tr>`).join("");
  h += `<section class="bksp"><div class="bkL bktx bkap"><div class="bklab">付録</div><h2>費用</h2><div class="bkrule"></div><div class="bkbody">${rows ? `<table>${rows}<tr class="t"><td>合計</td><td>${C.yen(C.total)}</td></tr></table>` : "<p>費用の記録はありません。</p>"}</div></div><div class="bkR bktx bkap"><div class="bklab">付録</div><h2>旅程</h2><div class="bkrule"></div><div class="bkbody"><ol>${days.map((x, i) => `<li><b>DAY ${i + 1}</b>${esc(x.summary || "")}</li>`).join("")}</ol></div>${ft(n - 1)}</div></section>`;
  h += `<section class="bksp"><div class="bkL bktx bkend"><p>おわり</p><small>${esc(C.author || "")}${C.author ? "さんの旅" : ""}</small><button data-bk="again">はじめから読む</button></div><div class="bkR bktx bkend"><p>Tabistock</p><small>若者のための、旅のプラットフォーム</small><button data-bk="close">記事に戻る</button></div></section>`;

  const root = document.createElement("div");
  root.id = "book";
  root.innerHTML = `<main class="bkrd">${h}</main><div class="bkbar"><button data-bk="close">✕ 閉じる</button><button data-bk="next">次へ →</button></div>`;
  document.body.appendChild(root);
  const rd = root.querySelector(".bkrd"), bar = root.querySelector(".bkbar");
  let cur = 0, ht = 0;
  const flash = () => { bar.classList.add("on"); clearTimeout(ht); ht = setTimeout(() => bar.classList.remove("on"), 2200); };
  const go = (dir) => rd.scrollBy({ left: dir * rd.clientWidth, behavior: "smooth" });
  const onKey = (e) => { if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape") close(); };
  const onSize = () => { const k = cur; requestAnimationFrame(() => { rd.scrollLeft = k * rd.clientWidth; }); };
  function close() {
    clearTimeout(ht); removeEventListener("keydown", onKey); removeEventListener("resize", onSize);
    root.classList.remove("on"); setTimeout(() => root.remove(), 420);
  }
  rd.addEventListener("scroll", () => { cur = Math.round(rd.scrollLeft / rd.clientWidth); }, { passive: true });
  root.querySelectorAll(".bkphs").forEach((p) => p.addEventListener("scroll", () => { const c = p.parentNode.querySelector(".bkcnt"); if (c) c.textContent = `${Math.round(p.scrollTop / p.clientHeight) + 1} / ${p.children.length}`; }, { passive: true }));
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-bk]");
    if (b) { const a = b.dataset.bk; if (a === "close") close(); else if (a === "next") { go(1); flash(); } else if (a === "again") rd.scrollTo({ left: 0 }); return; }
    const ps = e.target.closest(".bkphs");
    if (ps && ps.children.length > 1) { const k = Math.round(ps.scrollTop / ps.clientHeight) + 1; ps.scrollTo({ top: (k >= ps.children.length ? 0 : k) * ps.clientHeight, behavior: "smooth" }); return; }
    if (e.clientX / innerWidth > 0.88) go(1); else flash();
  });
  addEventListener("keydown", onKey); addEventListener("resize", onSize);
  requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.add("on"); flash(); }));
  return close;
}
