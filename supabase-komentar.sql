-- ==========================================================
-- Komentar Berita & Pelaporan/Pengajuan (khusus akun login)
-- Jalankan di SQL Editor Supabase
-- ==========================================================

create table if not exists public.komentar (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('berita', 'laporan')),
  target_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null,
  author_role text,
  isi text not null check (char_length(trim(isi)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_komentar_target
  on public.komentar (target_type, target_id, created_at asc);

alter table public.komentar enable row level security;

drop policy if exists "komentar_select_all" on public.komentar;
create policy "komentar_select_all" on public.komentar
  for select using (true);

drop policy if exists "komentar_insert_auth" on public.komentar;
create policy "komentar_insert_auth" on public.komentar
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "komentar_delete_owner_or_admin" on public.komentar;
create policy "komentar_delete_owner_or_admin" on public.komentar
  for delete to authenticated
  using (auth.uid() = user_id or public.is_admin());
