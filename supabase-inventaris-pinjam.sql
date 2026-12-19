-- Jalankan di SQL Editor Supabase untuk mengaktifkan sistem peminjaman Inventaris RT.
-- Data peminjam (nama, alamat/no rumah, telepon, keperluan) wajib diisi dan tidak boleh kosong/anonim.

create table if not exists public.inventaris_pinjam (
  id uuid primary key default gen_random_uuid(),
  inventaris_id uuid not null references public.inventaris(id) on delete cascade,
  barang_nama text not null,
  jumlah integer not null check (jumlah > 0),
  peminjam_nama text not null check (length(trim(peminjam_nama)) >= 3),
  peminjam_alamat text not null check (length(trim(peminjam_alamat)) >= 3),
  peminjam_telepon text not null check (length(regexp_replace(peminjam_telepon, '\D', '', 'g')) >= 8),
  keperluan text not null check (length(trim(keperluan)) >= 3),
  tanggal_pinjam date not null default current_date,
  tanggal_kembali date,
  status text not null default 'dipinjam' check (status in ('dipinjam', 'kembali')),
  dikembalikan_pada timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_inventaris_pinjam_item on public.inventaris_pinjam(inventaris_id, status);

alter table public.inventaris_pinjam enable row level security;

drop policy if exists "inventaris_pinjam_select_all" on public.inventaris_pinjam;
create policy "inventaris_pinjam_select_all"
  on public.inventaris_pinjam for select
  to anon, authenticated
  using (true);

drop policy if exists "inventaris_pinjam_insert_all" on public.inventaris_pinjam;
create policy "inventaris_pinjam_insert_all"
  on public.inventaris_pinjam for insert
  to anon, authenticated
  with check (
    length(trim(peminjam_nama)) >= 3
    and lower(trim(peminjam_nama)) not in ('anonim', 'anonymous', 'tidak ada', 'tanpa nama', '-')
    and length(trim(peminjam_alamat)) >= 3
    and length(regexp_replace(peminjam_telepon, '\D', '', 'g')) >= 8
    and length(trim(keperluan)) >= 3
  );

create or replace function public.is_staff_rt()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.pengurus
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and aktif = true
  );
$$;

drop policy if exists "inventaris_pinjam_staff_update" on public.inventaris_pinjam;
create policy "inventaris_pinjam_staff_update"
  on public.inventaris_pinjam for update
  to authenticated
  using (public.is_staff_rt())
  with check (public.is_staff_rt());

drop policy if exists "inventaris_pinjam_staff_delete" on public.inventaris_pinjam;
create policy "inventaris_pinjam_staff_delete"
  on public.inventaris_pinjam for delete
  to authenticated
  using (public.is_staff_rt());

grant select, insert on public.inventaris_pinjam to anon, authenticated;
grant update, delete on public.inventaris_pinjam to authenticated;
