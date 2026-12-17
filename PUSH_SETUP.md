# Panduan Setup APK & Push Notification (RT 007/016)

Setup proyek Capacitor Android dan backend Push Notification (Supabase + Firebase Cloud Messaging) sudah disiapkan. Ikuti langkah berikut untuk menyelesaikannya:

---

## 1. Setup Firebase (Gratis untuk FCM)
1. Buka [Firebase Console](https://console.firebase.google.com/) dan buat project baru (misal `warga-rt007`).
2. Tambahkan aplikasi **Android** dengan Package Name: `id.rt007.warga` (sesuai `capacitor.config.json`).
3. Unduh file **`google-services.json`** lalu taruh di:
   `android/app/google-services.json`
4. Di Firebase Console -> **Project Settings** -> **Service accounts** -> klik **Generate new private key** (unduh file JSON). Catat 3 nilai di dalamnya:
   - `project_id`
   - `client_email`
   - `private_key`

---

## 2. Setup Supabase (Database & Edge Function)
1. Buka **SQL Editor** di dasbor Supabase, lalu jalankan isi file `supabase-push.sql` untuk membuat tabel `device_tokens`.
2. Deploy Edge Function `send-push` menggunakan Supabase CLI:
   ```bash
   supabase functions deploy send-push --no-verify-jwt
   ```
3. Set *secrets* untuk Edge Function tersebut:
   ```bash
   supabase secrets set FCM_PROJECT_ID="isi-project-id"
   supabase secrets set FCM_CLIENT_EMAIL="isi-client-email"
   supabase secrets set FCM_PRIVATE_KEY="isi-private-key-lengkap"
   supabase secrets set PUSH_WEBHOOK_SECRET="buat-password-acak-sendiri"
   ```
4. Buat **Database Webhooks** di dasbor Supabase (**Database -> Webhooks -> Create a new hook**) untuk memanggil URL Edge Function `send-push` dengan header `x-webhook-secret: <PUSH_WEBHOOK_SECRET>`:
   - Webhook 1: Tabel **`laporan`**, Event **`INSERT`** (otomatis mengirim notifikasi **DARURAT** ke semua warga jika judul diawali `[DARURAT`, atau ke pengurus untuk laporan biasa).
   - Webhook 2: Tabel **`pengumuman`**, Event **`INSERT`** (kirim ke semua warga).
   - Webhook 3: Tabel **`berita`**, Event **`INSERT`** (kirim ke semua warga).

---

## 3. Build File APK
Setiap kali mengubah file web (`index.html`, `app.js`, `style.css`, `config.js`), jalankan:
```bash
npm run cap:sync
```
Lalu buka proyek Android di Android Studio untuk build APK:
```bash
npm run cap:open
```
Di Android Studio: pilih menu **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
