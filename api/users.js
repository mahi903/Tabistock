// ユーザー数の集計（管理ページの「ユーザー」タブ用・管理者だけ）
// 返すもの：
//   total     登録アカウント数（Firebase Authentication の全員）
//   verified  確認メールまで済んだ人（＝実際にログインできる人）
//   today / week   今日・直近7日（今日をふくむ）の新規登録（日本時間）
//   todayV / weekV そのうち確認メールまで済んだ人
//   src       どこから登録したか { ios, web, unknown }（2026-11-30 から記録。それより前は unknown）
//   byUid     { uid: { v: 確認済みか, src } }（一覧に印を付けるため）
// メールアドレスなどの個人情報は返さない。
// 呼ばれ方：GET /api/users（Authorization: Bearer <IDトークン>）。admins に入っている人だけ。

import admin from "firebase-admin";
// Vercel の無料プランは、関数（api/ のファイル）が12個まで。数を増やさないよう、ログインできない人向けの2つの処理は
// 別ファイル（_ で始まるファイルは関数として数えられない）に書いて、この関数の POST から呼ぶ。
//   POST /api/users { action: "fixEmail", nick, pw, email }   … 打ち間違えたメールアドレスを直す（_fixEmail.js）
//   POST /api/users { action: "contact", nick, contact, text } … ログインなしのお問い合わせ（_contact.js）
import fixEmail from "./_fixEmail.js";
import contact from "./_contact.js";

function ensureApp() {
  if (admin.apps.length) return;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || "";
  if (privateKey.includes("\\n")) privateKey = privateKey.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) throw new Error("missing service account env vars");
  admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

// 日本時間の日付（YYYY-MM-DD）
const jstDay = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST") {
    const action = (req.body || {}).action;
    if (action === "fixEmail") return fixEmail(req, res);
    if (action === "contact") return contact(req, res);
    res.status(400).json({ error: "unknown action" }); return;
  }
  if (req.method !== "GET") { res.status(405).json({ error: "method not allowed" }); return; }
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
    if (!m) { res.status(401).json({ error: "no token" }); return; }
    ensureApp();
    const { uid } = await admin.auth().verifyIdToken(m[1]);
    const db = admin.firestore();
    if (!(await db.collection("admins").doc(uid).get()).exists) { res.status(403).json({ error: "admin only" }); return; }

    // 登録アカウントを全部読む（1000人ずつ）
    const users = [];
    let token;
    do {
      const page = await admin.auth().listUsers(1000, token);
      users.push(...page.users);
      token = page.pageToken;
    } while (token);

    // どこから登録したか（users/{uid}.src）
    const srcOf = {};
    (await db.collection("users").select("src").get()).forEach((d) => { srcOf[d.id] = d.get("src") || ""; });

    const now = Date.now(), today = jstDay(now);
    const week = new Set(Array.from({ length: 7 }, (_, i) => jstDay(now - i * 864e5)));
    const out = { total: 0, verified: 0, today: 0, todayV: 0, week: 0, weekV: 0, src: { ios: 0, web: 0, unknown: 0 }, byUid: {} };
    for (const u of users) {
      const v = !!u.emailVerified;
      const day = jstDay(new Date(u.metadata.creationTime).getTime());
      const src = srcOf[u.uid] === "ios" || srcOf[u.uid] === "web" ? srcOf[u.uid] : "unknown";
      out.total++; if (v) out.verified++;
      if (day === today) { out.today++; if (v) out.todayV++; }
      if (week.has(day)) { out.week++; if (v) out.weekV++; }
      out.src[src]++;
      out.byUid[u.uid] = { v, src };
    }
    res.status(200).json(out);
  } catch (e) {
    console.error("users error", e);
    res.status(500).json({ error: "server error" });
  }
}
