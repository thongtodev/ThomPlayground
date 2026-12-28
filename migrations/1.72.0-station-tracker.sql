-- Thơm Station · "Đang cày": songs the fandom streams now, with view/stream counts over time.
-- Run after 1.71.7-piano-bad-keeps-combo.sql. Re-runnable.
--  * station_focus: songs an admin pins, one row per song and platform, each with a target
--  * station_counts: counts over time. YouTube rows come from the hourly job (scripts/station-youtube.mjs,
--    service role, source 'auto'); Spotify rows are typed in by an admin once a day (source 'manual'),
--    because the Spotify API gives no stream counts
--  * station_latest: the newest count per song and platform, for the song list
-- Anyone may read; only admins may write. The service role bypasses RLS for the hourly job.
begin;

create table if not exists public.station_focus (
  track_id text not null,
  platform text not null check (platform in ('youtube','spotify')),
  target bigint not null check (target > 0),
  position int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (track_id, platform)
);

create table if not exists public.station_counts (
  track_id text not null,
  platform text not null check (platform in ('youtube','spotify')),
  counted_at timestamptz not null,
  count bigint not null check (count >= 0),
  source text not null check (source in ('auto','manual')),
  primary key (track_id, platform, counted_at)
);
create index if not exists station_counts_recent on public.station_counts (track_id, platform, counted_at desc);

create or replace view public.station_latest with (security_invoker = true) as
  select distinct on (track_id, platform) track_id, platform, count, counted_at, source
  from public.station_counts order by track_id, platform, counted_at desc;

alter table public.station_focus enable row level security;
alter table public.station_counts enable row level security;

drop policy if exists "Public may read station focus" on public.station_focus;
drop policy if exists "Admins may write station focus" on public.station_focus;
drop policy if exists "Public may read station counts" on public.station_counts;
drop policy if exists "Admins may write station counts" on public.station_counts;
create policy "Public may read station focus" on public.station_focus for select using (true);
create policy "Admins may write station focus" on public.station_focus for all to authenticated
  using (public.is_game_admin()) with check (public.is_game_admin());
create policy "Public may read station counts" on public.station_counts for select using (true);
-- Admins only type Spotify numbers; YouTube numbers come from the job.
create policy "Admins may write station counts" on public.station_counts for all to authenticated
  using (public.is_game_admin() and source = 'manual') with check (public.is_game_admin() and source = 'manual');

grant select on public.station_focus, public.station_counts, public.station_latest to anon, authenticated;
grant insert, update, delete on public.station_focus, public.station_counts to authenticated;

commit;
