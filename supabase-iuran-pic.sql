-- Jalankan di SQL Editor Supabase untuk mengaktifkan pencatatan Iuran Bulanan per rumah oleh PIC (khusus gangnya) & Ketua/Wakil (semua gang).

create table if not exists public.iuran_warga (
  bulan text not null,
  warga_id uuid not null references public.warga(id) on delete cascade,
  gang text not null,
  no_rumah text,
  nama_kepala text not null,
  nominal integer not null default 65000,
  status text not null default 'belum' check (status in ('belum', 'di_pic', 'disetor_rt')),
  dicatat_oleh text,
  updated_at timestamptz not null default now(),
  primary key (bulan, warga_id)
);

create index if not exists idx_iuran_warga_bulan_gang on public.iuran_warga(bulan, gang);

alter table public.iuran_warga enable row level security;

create or replace function public.pic_gang_saya()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select trim(coalesce(gang, ''))
  from public.pengurus
  where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and aktif = true
    and peran = 'pic'
  limit 1;
$$;

drop policy if exists "iuran_warga_select_auth" on public.iuran_warga;
create policy "iuran_warga_select_auth"
  on public.iuran_warga for select
  to authenticated
  using (true);

drop policy if exists "iuran_warga_write_admin_or_pic" on public.iuran_warga;
create policy "iuran_warga_write_admin_or_pic"
  on public.iuran_warga for all
  to authenticated
  using (
    public.is_admin()
    or (
      coalesce(public.pic_gang_saya(), '') <> ''
      and lower(trim(gang)) = lower(public.pic_gang_saya())
    )
  )
  with check (
    public.is_admin()
    or (
      coalesce(public.pic_gang_saya(), '') <> ''
      and lower(trim(gang)) = lower(public.pic_gang_saya())
      and status in ('belum', 'di_pic')
    )
  );

grant select, insert, update, delete on public.iuran_warga to authenticated;
