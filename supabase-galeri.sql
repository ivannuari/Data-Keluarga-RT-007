-- ==========================================================
-- Galeri Dokumentasi Kegiatan RT 007
-- Jalankan di SQL Editor Supabase
-- ==========================================================

create table if not exists public.galeri_kegiatan (
  id uuid primary key default gen_random_uuid(),
  kegiatan text not null check (char_length(trim(kegiatan)) between 1 and 120),
  tanggal date not null default current_date,
  keterangan text,
  foto_path text not null,
  dibuat_oleh text,
  created_at timestamptz not null default now()
);

create index if not exists idx_galeri_tanggal
  on public.galeri_kegiatan (tanggal desc, created_at desc);

alter table public.galeri_kegiatan enable row level security;

drop policy if exists "galeri_select_all" on public.galeri_kegiatan;
create policy "galeri_select_all" on public.galeri_kegiatan
  for select using (true);

drop policy if exists "galeri_write_staff" on public.galeri_kegiatan;
create policy "galeri_write_staff" on public.galeri_kegiatan
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());
