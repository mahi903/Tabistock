// 旅の計画をPDFにする（試作）。
// ページを画像（A4・200dpi）としてキャンバスに描き、それをPDFに包む。日本語のフォントをPDFに埋めこまなくてよいので、アプリの中だけで作れる。
// 写真は切りぬかずに入れる：その日の写真は予定の下に、予約に付けた写真はその予約の下に。文字は画像になる（コピー・検索はできない）。リンクだけは、PDFの上に「押せる場所」を重ねてあるので開ける。
// data = { title, period, members, days:[{label,date,items:[],text,links:[{name,url}], photos:[Blob]}], items:[{type,name,sub,amount,sub2,photos:[Blob]}], total, split:[{from,to,amount}], notes:[] }
const PW = 595.28, PH = 841.89, S = 1654 / PW;   // A4（pt）と、キャンバスへの倍率
const MX = 44, TOP = 46, BOT = PH - 52, CW = PW - MX * 2;
const G = "#1f6f5b", INK = "#1b2330", MUT = "#7b818b", LINE = "#d3ccbd", OR = "#e2683b";
const FF = '"Noto Sans JP","Hiragino Sans","Hiragino Kaku Gothic ProN",sans-serif';
const font = (w, s) => `${w} ${s}px ${FF}`;
const NO_HEAD = "、。，．）」』】〕〉》！？ー…・：；,.!?)]}%";   // 行の先頭に来てはいけない文字
const NO_TAIL = "（「『【〔〈《([{";                               // 行の末尾に来てはいけない文字

const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
const toJpeg = (cv) => new Promise((res) => cv.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a))) : res(null)), "image/jpeg", 0.9));

// 写真は切りぬかず、全体が見える形で描く。先に大きさ（たて・よこ）を調べておき、読めない写真は外す
async function sizeOf(blob) {
  try { const bm = await createImageBitmap(blob); const r = { blob, w: bm.width, h: bm.height }; if (bm.close) bm.close(); return r.w && r.h ? r : null; } catch (e) {}
  const url = URL.createObjectURL(blob), im = await loadImg(url); URL.revokeObjectURL(url);
  return im && im.naturalWidth ? { blob, w: im.naturalWidth, h: im.naturalHeight } : null;
}
async function drawPhoto(ctx, ph, x, y, w, h) {
  let bm = null, url = "";
  try { bm = await createImageBitmap(ph.blob); } catch (e) { url = URL.createObjectURL(ph.blob); bm = await loadImg(url); }
  if (bm && bm.width) { ctx.drawImage(bm, x, y, w, h); if (bm.close) bm.close(); } else { ctx.fillStyle = "#eef0ee"; ctx.fillRect(x, y, w, h); }
  if (url) URL.revokeObjectURL(url);
}

// 幅に合わせて折り返す（日本語は1文字ずつ、英数字は単語ごと。長すぎる単語やURLは途中で切る）
function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || "").split("\n")) {
    const toks = para.match(/[A-Za-z0-9@#$%&_\-+=\/:.~?']+|\s+|[\s\S]/gu) || [];
    let line = "";
    const push = () => { out.push(line.replace(/\s+$/, "")); line = ""; };
    for (let t of toks) {
      if (!line && /^\s+$/.test(t)) continue;
      if (ctx.measureText(line + t).width <= maxW) { line += t; continue; }
      if (NO_HEAD.includes(t) && line) { line += t; continue; }            // 句読点などは、はみ出しても前の行に付ける
      if (line && NO_TAIL.includes(line.slice(-1))) { const c = line.slice(-1); line = line.slice(0, -1); push(); line = c; }
      else if (line) push();
      if (/^\s+$/.test(t)) continue;
      while (ctx.measureText(t).width > maxW) {                            // 1語で幅を超えるもの（URLなど）は切る
        let k = t.length; while (k > 1 && ctx.measureText(t.slice(0, k)).width > maxW) k--;
        out.push(t.slice(0, k)); t = t.slice(k);
      }
      line = t;
    }
    out.push(line.replace(/\s+$/, ""));
  }
  return out;
}

// 1回分の組版。dry=true のときは描かずにページ数だけ数える
async function layout(d, logo, dry, total, onPage) {
  let cv = null, ctx = null, y = TOP, page = 0, links = [];
  const mc = document.createElement("canvas").getContext("2d");   // 数えるだけのときの、文字幅の計測用
  const open = () => {
    page++; y = TOP; links = [];
    if (dry) { ctx = mc; return; }
    cv = document.createElement("canvas"); cv.width = Math.round(PW * S); cv.height = Math.round(PH * S);
    ctx = cv.getContext("2d"); ctx.scale(S, S); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, PW, PH); ctx.textBaseline = "alphabetic";
  };
  const close = async () => {
    if (dry) return;
    ctx.strokeStyle = LINE; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(MX, PH - 38); ctx.lineTo(PW - MX, PH - 38); ctx.stroke();
    ctx.fillStyle = MUT; ctx.font = font(400, 7.5); ctx.textAlign = "left"; ctx.fillText(`${d.title}｜Tabistock`, MX, PH - 26);
    ctx.textAlign = "right"; ctx.fillText(`${page} / ${total}`, PW - MX, PH - 26); ctx.textAlign = "left";
    await onPage(cv, links); cv.width = cv.height = 0; cv = null;
  };
  const need = async (h) => { if (y + h > BOT) { await close(); open(); } };
  const T = (s, x, yy, f, col, align) => { if (dry) return; ctx.font = f; ctx.fillStyle = col; ctx.textAlign = align || "left"; ctx.fillText(s, x, yy); ctx.textAlign = "left"; };
  const W = (s, f) => { ctx.font = f; return ctx.measureText(s).width; };
  const rule = (yy, col, w) => { if (dry) return; ctx.strokeStyle = col || LINE; ctx.lineWidth = w || 0.6; ctx.beginPath(); ctx.moveTo(MX, yy); ctx.lineTo(PW - MX, yy); ctx.stroke(); };
  // 段落：折り返して、1行ずつ（ページの終わりをまたいでもよい）
  const para = async (s, x, w, f, size, lh, col) => {
    ctx.font = f; const ls = wrap(ctx, s, w);
    for (const l of ls) { await need(lh); T(l, x, y + size, f, col); y += lh; }
  };
  // 写真を並べる。rowH＝行の高さ。perRow を入れると「1行に何枚」で幅を決め、高さは写真の形に合わせる（maxH まで）
  const photos = async (list, x0, w0, rowH, perRow, maxH) => {
    const gap = 6; let i = 0;
    while (i < list.length) {
      const row = []; let x = x0, h = rowH;
      if (perRow) {
        const cw = (w0 - gap * (perRow - 1)) / perRow; h = 0;
        for (let k = 0; k < perRow && i < list.length; k++, i++) { const p = list[i]; let w = cw, hh = cw * p.h / p.w; if (hh > maxH) { hh = maxH; w = hh * p.w / p.h; } row.push({ p, x: x0 + k * (cw + gap), w, h: hh }); h = Math.max(h, hh); }
      } else {
        while (i < list.length) { const p = list[i]; let w = rowH * p.w / p.h, hh = rowH; if (w > w0) { w = w0; hh = w * p.h / p.w; } if (row.length && x + w > x0 + w0 + 0.5) break; row.push({ p, x, w, h: hh }); x += w + gap; i++; }
      }
      await need(h + gap + 4); y += 4;
      if (!dry) for (const r of row) await drawPhoto(ctx, r.p, r.x, y, r.w, r.h);
      y += h + 2;
    }
  };
  const section = async (name) => {
    await need(64); y += 16;
    if (!dry) { ctx.fillStyle = G; ctx.fillRect(MX, y, 3, 13); }
    T(name, MX + 9, y + 11.5, font(700, 12.5), INK); y += 20; rule(y, INK, 0.9); y += 10;
  };

  open();
  // ---- 見出し ----
  if (!dry && logo) { const h = 15, w = (logo.width / logo.height) * h; ctx.drawImage(logo, MX, y - 2, w, h); }
  T("旅の計画", PW - MX, y + 10, font(500, 8.5), MUT, "right");
  y += 34;
  await para(d.title, MX, CW, font(900, 23), 23, 31, INK);
  y += 4;
  if (d.period) { T(d.period, MX, y + 10, font(500, 10.5), G); y += 17; }
  if (d.members) await para(d.members, MX, CW, font(400, 9.5), 9.5, 15, MUT);
  y += 6;

  // ---- 予定 ----
  if (d.days.length) {
    await section("予定");
    for (const day of d.days) {
      const empty = !day.items.length && !day.text && !day.links.length && !(day.photos || []).length;
      await need(empty ? 22 : 40);
      T(day.label, MX, y + 10, font(800, 10), G);
      if (day.date) T(day.date, MX + W(day.label, font(800, 10)) + 8, y + 10, font(400, 9), MUT);
      y += 17;
      for (const it of day.items) { await need(15); if (!dry) { ctx.fillStyle = OR; ctx.fillRect(MX + 2, y + 4.2, 3.2, 3.2); } T(it, MX + 11, y + 9.5, font(500, 9.5), INK); y += 15; }
      if (day.text) await para(day.text, MX, CW, font(400, 10), 10, 17, INK);
      for (const l of day.links) {
        ctx.font = font(400, 8.5); const ls = wrap(ctx, `${l.name ? l.name + "  " : ""}${l.url}`, CW - 12);
        for (const s of ls) { await need(14); T("↗", MX, y + 9, font(700, 8.5), G); T(s, MX + 12, y + 9, font(400, 8.5), G); links.push({ x: MX, y, w: CW, h: 14, url: l.url }); y += 14; }
      }
      // その日の写真：高さをそろえて、たて・よこの形のまま左から並べる（入らなくなったら次の行へ）
      await photos(day.photos || [], MX, CW, 118, 0);
      y += 5; rule(y); y += 9;
    }
  }

  // ---- 予約・支払い ----
  if (d.items.length) {
    await section("予約・支払い");
    for (const it of d.items) {
      const aw = it.amount ? W(it.amount, font(700, 10)) + 14 : 0, tw = 46;
      ctx.font = font(500, 10); const ls = wrap(ctx, it.name, CW - tw - aw);
      const h = ls.length * 15 + (it.sub ? 13 : 0) + 9 + ((it.photos || []).length ? 60 : 0);
      await need(h);
      T(it.type, MX, y + 10, font(700, 8), G);
      ls.forEach((l, i) => T(l, MX + tw, y + 10 + i * 15, font(500, 10), INK));
      if (it.amount) T(it.amount, PW - MX, y + 10, font(700, 10), INK, "right");
      if (it.sub2) T(it.sub2, PW - MX, y + 22, font(400, 7.5), MUT, "right");
      let yy = y + ls.length * 15;
      if (it.sub) { T(it.sub, MX + tw, yy + 8, font(400, 8), MUT); yy += 13; }
      y = yy;
      // 予約に付けた写真（チケットの画面など）：字が読めるように大きめに、1行に2枚
      if ((it.photos || []).length) { await photos(it.photos, MX + tw, CW - tw, 0, 2, 260); y += 2; }
      y += 4; rule(y); y += 5;
    }
    if (d.total) { await need(24); y += 4; T("合計", MX, y + 11, font(700, 10.5), INK); T(d.total, PW - MX, y + 11, font(800, 12.5), INK, "right"); y += 20; }
  }
  if (d.split.length) {
    await section("割り勘");
    for (const t of d.split) { await need(18); T(`${t.from}  →  ${t.to}`, MX, y + 10, font(500, 10), INK); T(t.amount, PW - MX, y + 10, font(700, 10), INK, "right"); y += 14; rule(y + 2); y += 8; }
  }

  // ---- メモ ----
  if (d.notes.length) {
    await section("メモ");
    for (const n of d.notes) {
      await need(18); if (!dry) { ctx.fillStyle = G; ctx.fillRect(MX + 1, y + 5.5, 3.2, 3.2); }
      await para(n, MX + 11, CW - 11, font(400, 10), 10, 17, INK); y += 5;
    }
  }
  await close();
  return page;
}

// キャンバスの画像（JPEG）を1ページずつ並べただけの、最小限のPDFを書く
function buildPdf(pages) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
  const N = pages.length, base = (i) => 3 + i * 3;   // 1ページにつき：ページ・中身・画像
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Count ${N} /Kids [${pages.map((_, i) => `${base(i)} 0 R`).join(" ")}] >>`));
  pages.forEach((p, i) => {
    const b = base(i);
    const annots = p.links.map((l) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${l.x.toFixed(1)} ${(PH - l.y - l.h).toFixed(1)} ${(l.x + l.w).toFixed(1)} ${(PH - l.y).toFixed(1)}] /A << /S /URI /URI (${l.url}) >> >>`).join(" ");
    obj(b, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${b + 2} 0 R >> >> /Contents ${b + 1} 0 R${annots ? ` /Annots [${annots}]` : ""} >>`));
    const cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
    obj(b + 1, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(b + 2, () => { put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`); put(p.jpg); put("\nendstream"); });
  });
  const xref = len, cnt = 3 + N * 3;
  put(`xref\n0 ${cnt}\n0000000000 65535 f \n`);
  for (let n = 1; n < cnt; n++) put(String(offs[n]).padStart(10, "0") + " 00000 n \n");
  put(`trailer\n<< /Size ${cnt} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
// リンクはPDFの文字列に入れるので、かっこや日本語を安全な形にする。http(s) 以外は入れない
const safeUrl = (u) => { try { const x = new URL(u); if (!/^https?:$/.test(x.protocol)) return ""; return x.href.replace(/[()\\]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()).replace(/[^\x21-\x7e]/g, (c) => encodeURIComponent(c)); } catch (e) { return ""; } };

export async function planPdf(d) {
  // 使う文字のフォントを先に読みこむ（読みこむ前に描くと、別の書体になる）
  const all = JSON.stringify(d) + "旅の計画予定予約・支払い割り勘メモ合計｜Tabistock0123456789/→↗";
  try { await Promise.race([Promise.all([400, 500, 700, 800, 900].map((w) => document.fonts.load(font(w, 12), all))), new Promise((r) => setTimeout(r, 5000))]); } catch (e) {}
  const logo = await loadImg("/images/wordmark.png");
  for (const x of [...d.days, ...d.items]) x.photos = (await Promise.all((x.photos || []).map(sizeOf))).filter(Boolean);
  const total = await layout(d, null, true, 0, async () => {});
  const pages = [];
  await layout(d, logo, false, total, async (cv, links) => {
    const jpg = await toJpeg(cv); if (!jpg) throw new Error("jpeg");
    pages.push({ jpg, w: cv.width, h: cv.height, links: links.map((l) => ({ ...l, url: safeUrl(l.url) })).filter((l) => l.url) });
  });
  return { blob: buildPdf(pages), pages: total };
}
