-- Jalankan di SQL Editor Supabase untuk mengaktifkan pendaftaran & verifikasi akun warga.
create table if not exists public.akun_warga (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nama_kepala text not null,
  gang text,
  no_rumah text,
  kk_last4 text,
  no_kk text,
  status text not null default 'menunggu' check (status in ('terverifikasi', 'menunggu', 'ditolak')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.akun_warga enable row level security;

drop policy if exists "akun_warga_self_select" on public.akun_warga;
create policy "akun_warga_self_select"
  on public.akun_warga for select
  to authenticated
  using (auth.uid() = user_id or public.is_staff_rt());

drop policy if exists "akun_warga_staff_update" on public.akun_warga;
create policy "akun_warga_staff_update"
  on public.akun_warga for update
  to authenticated
  using (public.is_staff_rt())
  with check (public.is_staff_rt());

grant usage on schema public to authenticated;
grant select, insert, update on public.akun_warga to authenticated;

-- RPC verifikasi otomatis: mencocokkan Nama (Suami / Istri / anggota dewasa sesuai KK) + Gang + No. Rumah + 4 digit akhir No. KK
-- tanpa membuka akses baca tabel warga ke publik.
create or replace function public.daftar_verifikasi_warga(
  p_nama_kepala text,
  p_gang text,
  p_no_rumah text,
  p_kk_last4 text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_kk text;
  v_status text := 'menunggu';
begin
  if v_uid is null then
    raise exception 'Belum login';
  end if;

  select w.no_kk into v_kk
  from public.warga w
  where lower(trim(w.nama)) = lower(trim(p_nama_kepala))
    and (coalesce(trim(p_gang), '') = '' or lower(trim(coalesce(w.gang, ''))) = lower(trim(p_gang)))
    and (coalesce(trim(p_no_rumah), '') = '' or lower(trim(coalesce(w.no_rumah, ''))) = lower(trim(p_no_rumah)))
    and length(trim(coalesce(p_kk_last4, ''))) = 4
    and right(regexp_replace(coalesce(w.no_kk, ''), '\D', '', 'g'), 4) = trim(p_kk_last4)
  order by w.kepala_keluarga desc
  limit 1;

  if v_kk is not null and v_kk <> '' then
    v_status := 'terverifikasi';
  end if;

  insert into public.akun_warga (user_id, email, nama_kepala, gang, no_rumah, kk_last4, no_kk, status, updated_at)
  values (v_uid, v_email, trim(p_nama_kepala), nullif(trim(p_gang), ''), nullif(trim(p_no_rumah), ''), trim(p_kk_last4), v_kk, v_status, now())
  on conflict (user_id) do update set
    email = excluded.email,
    nama_kepala = excluded.nama_kepala,
    gang = excluded.gang,
    no_rumah = excluded.no_rumah,
    kk_last4 = excluded.kk_last4,
    no_kk = coalesce(excluded.no_kk, public.akun_warga.no_kk),
    status = case when excluded.status = 'terverifikasi' then 'terverifikasi' else public.akun_warga.status end,
    updated_at = now();

  return jsonb_build_object('status', v_status);
end;
$$;

grant execute on function public.daftar_verifikasi_warga(text, text, text, text) to authenticated;

-- RPC mengambil data anggota keluarga sendiri berdasarkan No. KK yang sudah terverifikasi.
create or replace function public.keluarga_saya()
returns table (
  id uuid,
  nama text,
  kepala_keluarga boolean,
  jenis_kelamin text,
  tanggal_lahir date,
  gang text,
  no_rumah text,
  status_mukim text,
  status_rumah text,
  domisili_ktp text,
  no_kk_mask text,
  no_ktp_mask text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    w.id,
    w.nama,
    w.kepala_keluarga,
    w.jenis_kelamin,
    w.tanggal_lahir,
    w.gang,
    w.no_rumah,
    w.status_mukim,
    w.status_rumah,
    w.domisili_ktp,
    case when length(coalesce(w.no_kk, '')) >= 4 then '••••' || right(w.no_kk, 4) else '' end as no_kk_mask,
    case when length(coalesce(w.no_ktp, '')) >= 4 then '••••' || right(w.no_ktp, 4) else '' end as no_ktp_mask
  from public.akun_warga a
  join public.warga w on w.no_kk = a.no_kk
  where a.user_id = auth.uid()
    and a.status = 'terverifikasi'
    and coalesce(a.no_kk, '') <> ''
  order by w.kepala_keluarga desc, w.tanggal_lahir asc nulls last, w.nama asc;
$$;

grant execute on function public.keluarga_saya() to authenticated;
