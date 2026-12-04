// ログインできない人（確認メールが届かない人など）からのお問い合わせの受け口
// 送られた内容は、ログイン中の「お問い合わせ・ご要望」と同じ feedback に入り、管理者の受信箱（#x-inbox）に並ぶ。
//
// 呼ばれ方：POST /api/users  { action: "contact", nick: ユーザーネーム, contact: 連絡のつく連絡先, text: 内容 }
// （関数の数を増やさないよう、api/users.js から呼ばれる。このファイル自体は関数にならない）
// ログインなしで送れるので、いたずら対策をしている：
//   - 同じ送り元（IPアドレス）からは、1日5件まで（IPアドレスそのものは残さず、日ごとのハッシュだけを数える）
//   - 文字数の上限（内容は2000字・連絡先は200字）
//   - 人には見えない入力欄（hp）に何か入っていたら、機械からの送信とみなして捨てる

import admin from "firebase-admin";
import { createHash } from "node:crypto";

function ensureApp() {
  if (admin.apps.length) return;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || "";
  if (privateKey.includes("\\n")) privateKey = privateKey.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) throw new Error("missing service account env vars");
  admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

const DAY_MAX = 5;
const jstDay = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ error: "method not allowed" }); return; }
  try {
    const body = req.body || {};
    if (body.hp) { res.status(200).json({ ok: true }); return; }   // 機械からの送信は、受け取ったふりをして捨てる
    const nick = String(body.nick || "").trim().slice(0, 30);
    const contact = String(body.contact || "").trim().slice(0, 200);
    const text = String(body.text || "").trim().slice(0, 2000);
    if (!contact) { res.status(400).json({ msg: "返事を送れるよう、連絡のつく連絡先を入力してください。" }); return; }
    if (!text) { res.status(400).json({ msg: "内容を入力してください。" }); return; }

    ensureApp();
    const db = admin.firestore();
    const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
    const day = jstDay();
    const key = createHash("sha256").update(ip + "|" + day).digest("hex").slice(0, 32);
    const ref = db.collection("contactRate").doc(key);
    const over = await db.runTransaction(async (t) => {
      const s = await t.get(ref);
      const n = (s.exists && s.get("n")) || 0;
      if (n >= DAY_MAX) return true;
      t.set(ref, { n: n + 1, day }, { merge: true });
      return false;
    });
    if (over) { res.status(429).json({ msg: "今日はこれ以上送れません。明日もう一度お試しください。" }); return; }

    await db.collection("feedback").add({
      uid: "", nickname: nick, contact, kind: "mail", text, read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error("contact", e && e.message);
    res.status(500).json({ msg: "送れませんでした。時間をおいてお試しください。" });
  }
}
