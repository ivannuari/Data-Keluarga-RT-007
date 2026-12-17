-- Jalankan di SQL Editor Supabase agar PIC bisa melihat dan mengubah jadwal & absensi ronda
-- yang sama dengan Ketua/Wakil RT (data tersinkron untuk semua pengurus terkait).

create or replace function public.can_atur_ronda()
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
      and peran in ('ketua', 'wakil', 'pic')
  );
$$;

drop policy if exists "ronda_jadwal_pic_all" on public.ronda_jadwal;
create policy "ronda_jadwal_pic_all"
  on public.ronda_jadwal
  for all
  to authenticated
  using (public.can_atur_ronda())
  with check (public.can_atur_ronda());

drop policy if exists "ronda_absen_pic_all" on public.ronda_absen;
create policy "ronda_absen_pic_all"
  on public.ronda_absen
  for all
  to authenticated
  using (public.can_atur_ronda())
  with check (public.can_atur_ronda());
