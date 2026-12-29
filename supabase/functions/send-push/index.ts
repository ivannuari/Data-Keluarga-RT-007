import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const FCM_PROJECT_ID = Deno.env.get("FCM_PROJECT_ID")!;
const FCM_CLIENT_EMAIL = Deno.env.get("FCM_CLIENT_EMAIL")!;
const FCM_PRIVATE_KEY = (Deno.env.get("FCM_PRIVATE_KEY") || "").replace(/\\n/g, "\n");
const WEBHOOK_SECRET = Deno.env.get("PUSH_WEBHOOK_SECRET") || "";

function base64Url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(JSON.stringify({
    iss: FCM_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(FCM_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)),
  );
  const jwt = `${signingInput}.${base64Url(sig)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token error: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

function buildMessage(table: string, record: Record<string, unknown>) {
  if (table === "laporan") {
    const judul = String(record.judul || "Laporan warga");
    const isDarurat = judul.toUpperCase().startsWith("[DARURAT");
    const lokasi = record.lokasi ? ` (${String(record.lokasi)})` : "";
    return {
      onlyAdmin: !isDarurat,
      channelId: isDarurat ? "darurat" : "umum",
      title: isDarurat ? "DARURAT RT 007" : "Laporan Warga Baru",
      body: isDarurat ? `${judul}${lokasi}` : judul,
      data: { tab: "laporan", type: isDarurat ? "darurat" : "laporan", id: String(record.id || "") },
    };
  }
  if (table === "pengumuman") {
    const isPenting = String(record.tipe || "").toLowerCase() === "penting";
    return {
      onlyAdmin: false,
      channelId: isPenting ? "darurat" : "umum",
      title: isPenting ? "PENGUMUMAN PENTING RT 007" : "Pengumuman RT Baru",
      body: String(record.judul || record.isi || "Ada pengumuman baru."),
      data: { tab: "beranda", type: "pengumuman", id: String(record.id || "") },
    };
  }
  if (table === "berita") {
    return {
      onlyAdmin: false,
      channelId: "umum",
      title: "Berita RT Baru",
      body: String(record.judul || "Ada berita baru."),
      data: { tab: "beranda", type: "berita", id: String(record.id || "") },
    };
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (WEBHOOK_SECRET) {
    const auth = req.headers.get("x-webhook-secret") || "";
    if (auth !== WEBHOOK_SECRET) return new Response("Unauthorized", { status: 401 });
  }

  try {
    const payload = await req.json();
    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    if (payload.mode === "ronda_h1") {
      // Hitung tanggal besok di zona waktu WIB (UTC+7)
      const nowWib = new Date(Date.now() + 7 * 3600 * 1000);
      const tmr = new Date(nowWib.getTime() + 24 * 3600 * 1000);
      const isSat = tmr.getUTCDay() === 6;
      if (!isSat && !payload.force) {
        return new Response(JSON.stringify({ skipped: true, reason: "Besok bukan hari Sabtu" }), { status: 200 });
      }
      const y = tmr.getUTCFullYear();
      const m = String(tmr.getUTCMonth() + 1).padStart(2, "0");
      const d = tmr.getUTCDate();
      const bulan = `${y}-${m}-01`;
      const kelompok = Math.min(4, Math.max(1, Math.ceil(d / 7)));
      const { data: jadwal, error: jErr } = await sb
        .from("ronda_jadwal")
        .select("warga_id")
        .eq("bulan", bulan)
        .eq("kelompok", kelompok);
      if (jErr) throw jErr;
      const ids = (jadwal || []).map((x) => x.warga_id).filter(Boolean);
      if (!ids.length) {
        return new Response(JSON.stringify({ skipped: true, reason: "Belum ada jadwal ronda besok" }), { status: 200 });
      }
      const { data: wargaRows } = await sb.from("warga").select("id, nama").in("id", ids);
      const names = (wargaRows || []).map((w) => String(w.nama || "").trim()).filter(Boolean);
      const { data: tokens, error: tErr } = await sb.from("device_tokens").select("token, user_id");
      if (tErr) throw tErr;
      if (!tokens || !tokens.length) {
        return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
      }
      const accessToken = await getAccessToken();
      const endpoint = `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send`;
      const title = `Pengingat Ronda Besok Malam (Kelompok ${kelompok})`;
      const preview = names.slice(0, 5).join(", ") + (names.length > 5 ? ` +${names.length - 5} lainnya` : "");
      const body = preview ? `Petugas ronda: ${preview}` : "Cek jadwal ronda Anda di Portal RT 007.";
      let sent = 0;
      const staleTokens: string[] = [];
      await Promise.all(tokens.map(async ({ token }) => {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            message: {
              token,
              notification: { title, body },
              data: { tab: "ronda", type: "ronda" },
              android: { priority: "HIGH", notification: { channel_id: "umum", sound: "default" } },
            },
          }),
        });
        if (res.ok) sent++;
        else {
          const err = await res.json().catch(() => ({}));
          const details = JSON.stringify(err);
          if (err?.error?.status === "NOT_FOUND" || details.includes("UNREGISTERED") || details.includes("INVALID_ARGUMENT")) staleTokens.push(token);
        }
      }));
      if (staleTokens.length) await sb.from("device_tokens").delete().in("token", staleTokens);
      return new Response(JSON.stringify({ sent, kelompok, warga: names.length, removed: staleTokens.length }), {
        headers: { "Content-Type": "application/json" },
        status: 200,
      });
    }

    const table = String(payload.table || "");
    const type = String(payload.type || "");
    const record = (payload.record || {}) as Record<string, unknown>;
    if (type !== "INSERT") return new Response(JSON.stringify({ skipped: true }), { status: 200 });

    const msg = buildMessage(table, record);
    if (!msg) return new Response(JSON.stringify({ skipped: true }), { status: 200 });

    let query = sb.from("device_tokens").select("token");
    if (msg.onlyAdmin) query = query.eq("is_admin", true);
    const { data: rows, error } = await query;
    if (error) throw error;
    if (!rows || !rows.length) {
      return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
    }

    const accessToken = await getAccessToken();
    const endpoint = `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send`;
    const staleTokens: string[] = [];
    let sent = 0;

    await Promise.all(
      rows.map(async ({ token }) => {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: msg.title, body: msg.body },
              data: msg.data,
              android: {
                priority: "HIGH",
                notification: {
                  channel_id: msg.channelId,
                  sound: "default",
                },
              },
            },
          }),
        });
        if (res.ok) {
          sent++;
        } else {
          const err = await res.json().catch(() => ({}));
          const status = err?.error?.status || "";
          const details = JSON.stringify(err);
          if (status === "NOT_FOUND" || details.includes("UNREGISTERED") || details.includes("INVALID_ARGUMENT")) {
            staleTokens.push(token);
          }
        }
      }),
    );

    if (staleTokens.length) {
      await sb.from("device_tokens").delete().in("token", staleTokens);
    }

    return new Response(JSON.stringify({ sent, removed: staleTokens.length }), {
      headers: { "Content-Type": "application/json" },
      status: 200,
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      headers: { "Content-Type": "application/json" },
      status: 500,
    });
  }
});
