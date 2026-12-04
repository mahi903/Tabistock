// 登録のときにメールアドレスを打ち間違えた人が、自分で正しいアドレスに直すための受け口
// （間違えたアドレスには確認メールが届かないので、そのままではログインできない）
//
// 呼ばれ方：POST /api/users  { action: "fixEmail", nick: ユーザーネーム, pw: パスワード, email: 正しいメールアドレス }
// （関数の数を増やさないよう、api/users.js から呼ばれる。このファイル自体は関数にならない）
// やること：
//   1. ユーザーネーム（publicProfiles.nickname・重複なし）からアカウントを探す
//   2. パスワードが合っているか確かめる（Firebase のログインの窓口に、今のアドレス＋パスワードで聞く）
//   3. まだメールの確認が済んでいないアカウントに限り、アドレスを正しいものに書き換える
// 確認メールを送るのは、このあとアプリ側（新しいアドレスでログイン → 未確認なので確認メールが送られる）。
//
// 安全のための決まり：
//   - パスワードが合わなければ何もしない。ユーザーネームが無いときも、同じ文言を返す（名前の有無を探れないように）
//   - 確認が済んでいるアカウントのアドレスは、ここでは変えない（乗っ取りに使えないように）
//   - 今のアドレスなど、アカウントの情報は返さない

import admin from "firebase-admin";

// Firebase のウェブ用の鍵（firebase-config.js にも書いてある、公開前提のもの。秘密ではない）
const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || "AIzaSyC64CiQzn6RrpLKNv8ZEIWdtJ3vVqrxlsQ";

function ensureApp() {
  if (admin.apps.length) return;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  let privateKey = process.env.FIREBASE_PRIVATE_KEY || "";
  if (privateKey.includes("\\n")) privateKey = privateKey.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) throw new Error("missing service account env vars");
  admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
}

const BAD = "ユーザーネームかパスワードが違います。";
const emailOk = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 200;

// 今のアドレス＋パスワードでログインできるか（＝パスワードが合っているか）
async function passwordOk(email, pw) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${WEB_API_KEY}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: pw, returnSecureToken: false })
  });
  if (r.ok) return "ok";
  let code = "";
  try { code = ((await r.json()).error || {}).message || ""; } catch (e) {}
  return /TOO_MANY_ATTEMPTS/.test(code) ? "busy" : "ng";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ error: "method not allowed" }); return; }
  try {
    const body = req.body || {};
    const nick = String(body.nick || "").trim().slice(0, 30);
    const pw = String(body.pw || "").slice(0, 200);
    const email = String(body.email || "").normalize("NFKC").replace(/\s+/g, "").slice(0, 200);
    if (!nick || !pw || !email) { res.status(400).json({ msg: "ユーザーネーム・パスワード・正しいメールアドレスを入力してください。" }); return; }
    if (!emailOk(email)) { res.status(400).json({ msg: "メールアドレスの形が正しくありません。" }); return; }

    ensureApp();
    const db = admin.firestore();
    const hit = await db.collection("publicProfiles").where("nickname", "==", nick).limit(2).get();
    if (hit.size !== 1) { res.status(401).json({ msg: BAD }); return; }
    const uid = hit.docs[0].id;
    let user;
    try { user = await admin.auth().getUser(uid); } catch (e) { res.status(401).json({ msg: BAD }); return; }
    if (!user.email) { res.status(401).json({ msg: BAD }); return; }

    const pass = await passwordOk(user.email, pw);
    if (pass === "busy") { res.status(429).json({ msg: "何度も試されたため、少し時間をおいてからお試しください。" }); return; }
    if (pass !== "ok") { res.status(401).json({ msg: BAD }); return; }

    // ここから下は、本人（パスワードを知っている人）だけ
    if (user.emailVerified) { res.status(409).json({ msg: "このアカウントは、メールアドレスの確認が済んでいます。そのままログインしてください。", verified: true }); return; }
    if (user.email.toLowerCase() !== email.toLowerCase()) {
      try { await admin.auth().updateUser(uid, { email, emailVerified: false }); }
      catch (e) {
        const c = e && e.code;
        if (c === "auth/email-already-exists") { res.status(409).json({ msg: "このメールアドレスは、すでに別のアカウントで使われています。" }); return; }
        if (c === "auth/invalid-email") { res.status(400).json({ msg: "メールアドレスの形が正しくありません。" }); return; }
        throw e;
      }
      try { await db.collection("users").doc(uid).set({ email }, { merge: true }); } catch (e) { console.warn("users email sync failed", e && e.message); }
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error("fixEmail", e && e.message);
    res.status(500).json({ msg: "うまくいきませんでした。時間をおいてお試しください。" });
  }
}
