-- Jalankan di SQL Editor Supabase agar fitur Vote / Polling di Pengumuman tersimpan untuk semua warga.
create table if not exists public.pengumuman_votes (
  pengumuman_id uuid not null references public.pengumuman(id) on delete cascade,
  voter_id text not null,
  option_idx integer not null check (option_idx >= 0 and option_idx < 10),
  created_at timestamptz not null default now(),
  primary key (pengumuman_id, voter_id)
);

create index if not exists idx_pengumuman_votes_peng on public.pengumuman_votes(pengumuman_id);

alter table public.pengumuman_votes enable row level security;

drop policy if exists "pengumuman_votes_select_all" on public.pengumuman_votes;
create policy "pengumuman_votes_select_all"
  on public.pengumuman_votes for select
  to anon, authenticated
  using (true);

drop policy if exists "pengumuman_votes_insert_all" on public.pengumuman_votes;
create policy "pengumuman_votes_insert_all"
  on public.pengumuman_votes for insert
  to anon, authenticated
  with check (length(trim(voter_id)) >= 6);

drop policy if exists "pengumuman_votes_update_all" on public.pengumuman_votes;
create policy "pengumuman_votes_update_all"
  on public.pengumuman_votes for update
  to anon, authenticated
  using (true)
  with check (length(trim(voter_id)) >= 6);

grant select, insert, update on public.pengumuman_votes to anon, authenticated;
