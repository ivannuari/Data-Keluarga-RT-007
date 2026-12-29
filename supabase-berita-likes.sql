-- Jalankan di SQL Editor Supabase agar tombol Like (Jempol) di Beranda tersimpan untuk semua warga.
create table if not exists public.berita_likes (
  berita_id uuid not null references public.berita(id) on delete cascade,
  liker_id text not null,
  created_at timestamptz not null default now(),
  primary key (berita_id, liker_id)
);

create index if not exists idx_berita_likes_berita on public.berita_likes(berita_id);

alter table public.berita_likes enable row level security;

drop policy if exists "berita_likes_select_all" on public.berita_likes;
create policy "berita_likes_select_all"
  on public.berita_likes for select
  to anon, authenticated
  using (true);

drop policy if exists "berita_likes_insert_all" on public.berita_likes;
create policy "berita_likes_insert_all"
  on public.berita_likes for insert
  to anon, authenticated
  with check (length(trim(liker_id)) >= 6);

drop policy if exists "berita_likes_delete_all" on public.berita_likes;
create policy "berita_likes_delete_all"
  on public.berita_likes for delete
  to anon, authenticated
  using (true);

grant select, insert, delete on public.berita_likes to anon, authenticated;
