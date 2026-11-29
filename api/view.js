// 閲覧数を数えるサーバーレス関数
// 目的：どのページ（旅程記事・旅の掲示板の記事・旅ひろば・下のタブ）が
//       どれくらい開かれているかを、数だけ残す。
// 残すもの：ページごとの回数（合計・日ごと・アプリ／ウェブ別）だけ。
//          だれが開いたか（ユーザーID・IPアドレス・端末の情報）は残さない。
// 保存先：Firestore の views/{key}
//   key の形  a-<記事ID>     旅程記事
//             g-<記事ID>     旅の掲示板の記事
//             c-<質問ID>     旅ひろばの質問
//             t-<タブ名>     下のタブ・ホームの中のタブ
//   中身      n（合計） ios（アプリ） web（ウェブ） days.{YYYY-MM-DD}（日ごと・日本時間） last（最後に開かれた時刻）
// 呼ばれ方：
//   POST /api/view  { k: "a-xxxx", p: "ios" | "web" }   → 1回分を足す（ログイン不要）
//   GET  /api/view  （Authorization: Bearer <IDトークン>）→ 管理者だけ、全部の数を返す
// ルール（firestore.rules）は変えない：書き込み・読み出しは、この関数（管理者権限）だけが行う。

import admin from "firebase-admin";

function ensureApp() {
  if (admin.apps.length) return;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || "";
  if (privateKey.includes("\\n")) privateKey = privateKey.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) throw new Error("missing service account env vars");
  admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

// 受け付ける key：種類（a/g/c/t）＋英数字・_・- を60文字まで。それ以外は捨てる。
const KEY_RE = /^[agct]-[A-Za-z0-9_-]{1,60}$/;
// 下のタブ・ホームの中のタブは、決まった名前だけ数える。
const TABS = new Set(["home", "search", "post", "sodan", "ai", "me", "saved", "follow", "board"]);
// 日本時間の「今日」（YYYY-MM-DD）
const todayJst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

export default async function handler(req, res) {
  try {
    if (req.method === "POST") {
      let body = req.body;
      if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
      const k = body && typeof body.k === "string" ? body.k : "";
      const p = body && body.p === "ios" ? "ios" : "web";
      if (!KEY_RE.test(k) || (k[0] === "t" && !TABS.has(k.slice(2)))) { res.status(400).json({ error: "bad key" }); return; }
      ensureApp();
      const FV = admin.firestore.FieldValue;
      await admin.firestore().collection("views").doc(k).set({
        n: FV.increment(1),
        [p]: FV.increment(1),
        days: { [todayJst()]: FV.increment(1) },
        last: FV.serverTimestamp(),
      }, { merge: true });
      res.status(204).end();
      return;
    }

    if (req.method === "GET") {
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
      if (!m) { res.status(401).json({ error: "no token" }); return; }
      ensureApp();
      const { uid } = await admin.auth().verifyIdToken(m[1]);
      const db = admin.firestore();
      if (!(await db.collection("admins").doc(uid).get()).exists) { res.status(403).json({ error: "admin only" }); return; }
      const snap = await db.collection("views").get();
      const items = snap.docs.map((d) => {
        const v = d.data();
        return { k: d.id, n: v.n || 0, ios: v.ios || 0, web: v.web || 0, days: v.days || {} };
      });
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ today: todayJst(), items });
      return;
    }

    res.status(405).json({ error: "method not allowed" });
  } catch (e) {
    console.error("view error", e);
    res.status(500).json({ error: "server error" });
  }
}
