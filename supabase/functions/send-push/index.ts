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
    return {
      onlyAdmin: false,
      channelId: "umum",
      title: "Pengumuman RT Baru",
      body: String(record.judul || record.isi || "Ada pengumuman baru."),
      data: { tab: "info", type: "pengumuman", id: String(record.id || "") },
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
    const table = String(payload.table || "");
    const type = String(payload.type || "");
    const record = (payload.record || {}) as Record<string, unknown>;
    if (type !== "INSERT") return new Response(JSON.stringify({ skipped: true }), { status: 200 });

    const msg = buildMessage(table, record);
    if (!msg) return new Response(JSON.stringify({ skipped: true }), { status: 200 });

    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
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
