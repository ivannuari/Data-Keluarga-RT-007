-- ==========================================================
-- Toko UMKM Warga RT 007 (Gratis, langsung terhubung ke WhatsApp)
-- Jalankan di SQL Editor Supabase
-- ==========================================================

create table if not exists public.toko_umkm (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  nama_toko text not null check (char_length(trim(nama_toko)) between 1 and 80),
  nama_pemilik text not null check (char_length(trim(nama_pemilik)) between 1 and 80),
  no_wa text not null check (char_length(trim(no_wa)) between 8 and 25),
  alamat text,
  kategori text not null default 'Makanan & Minuman',
  deskripsi text,
  promo_aktif boolean not null default false,
  promo_teks text,
  foto_path text,
  status text not null default 'Buka',
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.toko_produk add column if not exists status text not null default 'Buka';
alter table public.toko_produk add column if not exists promo_aktif boolean not null default false;
alter table public.toko_produk add column if not exists promo_teks text;
alter table public.toko_produk add column if not exists varian text;

alter table public.toko_umkm add column if not exists foto_path text;

create table if not exists public.toko_produk (
  id uuid primary key default gen_random_uuid(),
  toko_id uuid not null references public.toko_umkm(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  nama text not null check (char_length(trim(nama)) between 1 and 100),
  kategori text not null default 'Makanan & Minuman',
  harga integer not null check (harga >= 0),
  satuan text,
  deskripsi text,
  foto_path text,
  status text not null default 'Buka',
  aktif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.toko_produk add column if not exists status text not null default 'Buka';
alter table public.toko_produk add column if not exists promo_aktif boolean not null default false;
alter table public.toko_produk add column if not exists promo_teks text;
alter table public.toko_produk add column if not exists varian text;

create index if not exists idx_toko_produk_toko on public.toko_produk (toko_id, created_at desc);

alter table public.toko_umkm enable row level security;
alter table public.toko_produk enable row level security;

drop policy if exists "toko_umkm_select" on public.toko_umkm;
create policy "toko_umkm_select" on public.toko_umkm
  for select using (aktif = true or auth.uid() = owner_id or public.is_admin());

drop policy if exists "toko_umkm_write_owner" on public.toko_umkm;
create policy "toko_umkm_write_owner" on public.toko_umkm
  for all to authenticated
  using (auth.uid() = owner_id or public.is_admin())
  with check (auth.uid() = owner_id or public.is_admin());

drop policy if exists "toko_produk_select" on public.toko_produk;
create policy "toko_produk_select" on public.toko_produk
  for select using (aktif = true or auth.uid() = owner_id or public.is_admin());

drop policy if exists "toko_produk_write_owner" on public.toko_produk;
create policy "toko_produk_write_owner" on public.toko_produk
  for all to authenticated
  using (auth.uid() = owner_id or public.is_admin())
  with check (auth.uid() = owner_id or public.is_admin());

-- Izin unggah foto produk ke folder toko/<user_id>/ di bucket bukti
drop policy if exists "toko_foto_insert" on storage.objects;
create policy "toko_foto_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'bukti' and name like ('toko/' || auth.uid()::text || '/%'));

drop policy if exists "toko_foto_delete" on storage.objects;
create policy "toko_foto_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'bukti' and (name like ('toko/' || auth.uid()::text || '/%') or public.is_admin()));

grant usage on schema public to anon, authenticated;
grant select on public.toko_umkm, public.toko_produk to anon, authenticated;
grant insert, update, delete on public.toko_umkm, public.toko_produk to authenticated;
