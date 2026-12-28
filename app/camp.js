// Tabistockキャンペーン #01「年末 旅くじ」
// ホームの1枚目・投稿タブの帯・詳細ページ（#x-camp）を出す。12/31（日本時間）を過ぎると、ホームと投稿タブからは自動で消える。
// 旅くじの枚数：11月までに公開された記事は1本で1枚、12/1以降に公開された旅程記事は1本で2枚、トランジット記事はいつでも1枚。運営者の記事は対象外。
const T = (s) => Date.parse(s) / 1000;
export const CAMP = {
  decStart: T("2026-12-01T00:00:00+09:00"),   // ここから後に公開された旅程記事は2枚
  end: T("2026-12-31T23:59:59+09:00"),        // 投稿の締め切り（12/25から延長）
  pubEnd: T("2027-01-02T23:59:59+09:00"),     // この時刻までに公開された記事が対象
};
export const campOn = () => Date.now() / 1000 <= CAMP.end;

// 記事1本ぶんの枚数
const ticketsOf = (d, pubSec) => {
  const p = pubSec(d) || 0;
  if (p > CAMP.pubEnd) return 0;
  return d.type !== "transit" && p >= CAMP.decStart ? 2 : 1;
};
// いまの状況：{ mine … 自分の枚数, total … 全員の枚数, people … 参加している人数 }
export function campState(all, me, pubSec, official) {
  const by = {};
  for (const d of all) { if (!d.authorId || official.has(d.authorId)) continue; const n = ticketsOf(d, pubSec); if (n) by[d.authorId] = (by[d.authorId] || 0) + n; }
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  return { mine: me && !official.has(me) ? by[me] || 0 : 0, total, people: Object.keys(by).length, out: !!me && official.has(me) };
}
// 3人のうちに入る確率の目安（w 枚を持っているとき。全体は total 枚、人数は people）
export function campProb(w, total, people) {
  if (w <= 0 || total <= 0) return 0;
  if (people <= 3) return 100;
  const p = 1 - Math.pow(1 - Math.min(1, w / total), 3);
  return Math.max(1, Math.min(99, Math.round(p * 100)));
}
// 「もう1本書いたら」の枚数と確率
const next = (s) => { const w = s.mine + 2, total = s.total + 2, people = s.people + (s.mine ? 0 : 1); return { w, p: campProb(w, total, people) }; };

// ---------- ホームの1枚目 ----------
export const campSlide = () => `<a class="feat cpf" href="#x-camp" aria-label="年末 旅くじ。旅程投稿で抽選3人にAmazonギフトカード。12月31日まで">
<img class="cpf-bg" src="./img/camp01-bg.webp" alt="">
<span class="cpf-tt"><small>Tabistockキャンペーン<i>#01</i></small><em>年末</em><b>旅くじ</b></span>
<img class="cpf-bg" src="./img/camp01-cut.webp" alt="">
<span class="cpf-tx">旅程投稿で抽選3人に<br>Amazonギフトカード<br>〜12/31<br><u>詳しくはこちら →</u></span>
<span class="cpf-by">キャンペーン主催：Tabistock</span>
<span class="cpf-fr"></span></a>`;

// ---------- 投稿タブの帯 ----------
export function campBand(s) {
  if (!campOn()) return "";
  const n = next(s);
  const head = `<span class="cpb-h"><b>年末 旅くじ</b><span>〜12/31　詳しく →</span></span>`;
  const note = `<span class="cpb-n">確率は今の時点の目安です。参加する人が増えると下がります。</span>`;
  if (!s.mine) return `<a class="cpb" href="#x-camp">${head}<span class="cpb-m">旅程を1本投稿すると、旅くじ<i>${n.w}</i>枚・当選確率 約<i>${n.p}</i>%</span>${note}</a>`;
  return `<a class="cpb" href="#x-camp">${head}
<span class="cpb-g"><span><small>あなたの旅くじ</small><b><i>${s.mine}</i> 枚</b></span><span><small>今の当選確率</small><b>約 <i class="g">${campProb(s.mine, s.total, s.people)}</i> %</b></span></span>
<span class="cpb-m line">もう1本投稿すると、${n.w}枚・約${n.p}%に</span>${note}</a>`;
}

// ---------- 詳細ページ（#x-camp） ----------
const prize = (c, r, a) => `<div class="cpd-pr"><i style="background:${c}"></i><b>${r}</b><span>Amazonギフトカード <em>${a}</em>円分</span><small>1名</small></div>`;
const step = (n, t, d) => `<div class="cpd-st"><em>${n}</em><div><b>${t}</b><span>${d}</span></div></div>`;
const row = (k, v) => `<div class="cpd-rw"><span>${k}</span><b>${v}</b></div>`;
const NOTES = [
  "締め切りを12/25から12/31に延長しました。すでにお持ちの旅くじは、そのまま有効です。",
  "12/31（木）までに投稿し、1/2（土）までに公開された記事が対象です。",
  "トランジット記事は、公開された時期にかかわらず1本で1枚です。",
  "書いた本数だけ、旅くじの枚数が増えます。当選はお一人1回までです。",
  "共同投稿の記事は、投稿した人の旅くじになります。",
  "運営者の記事は対象外です。",
  "他人の文章や写真の転載、事実と異なる内容の記事は対象外です。当選後にわかった場合は、当選を取り消します。",
  "当選のご連絡から7日以内にお返事がない場合は、当選を無効とし、再抽選します。",
  "賞品の換金、当選した権利の譲渡はできません。",
  "やむを得ない事情により、内容を変更または中止することがあります。",
];
export function pageCamp(el, { bar, state }) {
  const s = state(), n = next(s), on = campOn();
  const mine = s.out ? "" : s.mine
    ? `<p class="cpd-me"><span>あなたの旅くじ</span><b>今 <em>${s.mine}</em> 枚<small>／ 当選確率 約${campProb(s.mine, s.total, s.people)}%</small></b></p>${on ? `<p class="cpd-mn">もう1本投稿すると、${n.w}枚・約${n.p}%に</p>` : ""}`
    : on ? `<p class="cpd-me"><span>あなたの旅くじ</span><b>まだ <em>0</em> 枚</b></p><p class="cpd-mn">旅程を1本投稿すると、${n.w}枚・約${n.p}%に</p>` : "";
  el.innerHTML = bar("キャンペーン") + `<div class="ps under2 cpd">
<div class="cpd-hero">${campSlide().replace('<a class="feat cpf" href="#x-camp"', '<div class="feat cpf"').replace("</a>", "</div>").replace("<br><u>詳しくはこちら →</u>", "")}</div>
<p class="cpd-ld">Tabistockに旅を残してくれたみなさんへ、感謝をこめて。旅程を投稿した人の中から、抽選で3名にAmazonギフトカードをプレゼントします。</p>
<h2>賞品</h2>${prize("#f0b43a", "1等", "3,000")}${prize("#c9ced2", "2等", "2,000")}${prize("#cf7a45", "3等", "1,000")}<hr>
<h2>参加のしかた</h2>${step(1, "旅程を投稿する", "昔の旅でも、書きかけの下書きの続きでも大丈夫です。")}${step(2, "公開されると、旅くじがもらえる", "応募の手続きはいりません。枚数が多いほど当たりやすくなります。")}${step(3, "1/3（日）に抽選", "当選した方には、アプリ内のメッセージでご連絡します。")}<hr>
<h2>くじの枚数</h2>
<div class="cpd-tb"><div><span>11月までに<br>公開された記事</span><b>1本で <em>1</em> 枚</b></div><div class="g"><span>12/1以降に<br>公開された記事</span><b>1本で <em>2</em> 枚</b></div></div>
<p class="cpd-up">投稿すればするほど、当たる確率がUP</p>
<p class="cpd-sm">記事を1本公開するたびに、旅くじが増えます。何本でも投稿できます。確率は今の時点の目安で、参加する人が増えると下がります。</p>
${mine}
<h2>期間</h2>${row("対象期間", "〜12/31（木）")}${row("抽選", "1/3（日）")}${row("主催", "Tabistock")}<hr>
<h2>注意事項</h2><ul>${NOTES.map((t) => `<li>${t}</li>`).join("")}</ul>
<p class="cpd-nt">本キャンペーンはTabistockによる提供です。本キャンペーンについてのお問い合わせはAmazonではお受けしておりません。Tabistockの<a href="#x-contact">お問い合わせ</a>までお願いいたします。<br>Amazon、Amazon.co.jpおよびそれらのロゴはAmazon.com, Inc.またはその関連会社の商標です。<br>本キャンペーンはTabistockが主催するもので、Apple Inc.は一切関与していません。</p>
${on ? `<a class="cpd-go" href="#p">旅程を投稿する</a>` : `<p class="cpd-end">投稿の受付は終了しました。抽選は1/3（日）です。</p>`}
</div>`;
}
