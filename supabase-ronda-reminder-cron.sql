-- ==========================================================
-- Jadwal Pengingat Ronda H-1 (Setiap Hari Jumat 19:00 WIB / 12:00 UTC)
-- Pastikan ekstensi pg_cron dan pg_net aktif di Supabase -> Database -> Extensions
-- Ganti <WEBHOOK_SECRET> dengan PUSH_WEBHOOK_SECRET Anda (mis. rt007rahasia123)
-- ==========================================================

select cron.schedule(
  'pengingat-ronda-h1',
  '0 12 * * 5',
  $$
  select net.http_post(
    url := 'https://ohibhhdykxkceextpwzi.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', '<WEBHOOK_SECRET>'
    ),
    body := jsonb_build_object('mode', 'ronda_h1')
  );
  $$
);
