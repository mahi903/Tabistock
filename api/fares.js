// 航空券の相場カレンダー用データ（Vercel サーバーレス関数）
// 役割：アプリの「航空券の相場」（app/fares.js）と flights.html から呼ばれ、相場データを返す。
//       2026-11-30 から、ログインなしで、だれでも見られる（それまでは「記事を1本以上公開した人」だけの先行公開だった）。
//
// 返すもの：{ ok: true, updated, fares, sky }
// データは api/_fares-data.js に置いてあるものをそのまま返すだけ（外部への問い合わせはしない）。
// 全員に同じ内容なので、CDN に1時間おいて、同じものを何度も作らないようにする。

import { UPDATED, FARES, SKY } from "./_fares-data.js";

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
  res.status(200).json({ ok: true, updated: UPDATED, fares: FARES, sky: SKY });
}
