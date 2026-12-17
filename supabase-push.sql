-- Jalankan di SQL Editor Supabase untuk mengaktifkan tabel token Push Notification.
create table if not exists public.device_tokens (
  token text primary key,
  platform text not null default 'android',
  user_id uuid references auth.users(id) on delete set null,
  is_admin boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists idx_device_tokens_admin on public.device_tokens(is_admin);

alter table public.device_tokens enable row level security;

-- Aplikasi (warga maupun pengurus) boleh mendaftarkan / memperbarui token perangkat.
-- Pembacaan hanya dilakukan oleh Edge Function menggunakan service_role key.
drop policy if exists "device_tokens_insert_all" on public.device_tokens;
create policy "device_tokens_insert_all"
  on public.device_tokens for insert
  to anon, authenticated
  with check (true);

drop policy if exists "device_tokens_update_all" on public.device_tokens;
create policy "device_tokens_update_all"
  on public.device_tokens for update
  to anon, authenticated
  using (true)
  with check (true);
