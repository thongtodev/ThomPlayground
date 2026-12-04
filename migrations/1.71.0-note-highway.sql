-- Note Highway · its own charts and its own records.
-- Run after 1.70.32-piano-anti-spam.sql. Re-runnable. Piano Tiles tables and functions are not changed.
--  * Songs and MP3s are the Piano Tiles library (piano_songs, bucket piano-audio): nothing is copied.
--  * note_highway_charts: one whole-song chart per version; drafts, one published version per song,
--    older versions archived (rollback = publish an older version again).
--  * note_highway_scores: one best per player and chart. The server recomputes the score:
--    score = max(0, 100·Perfect + 70·Good + 10·Bad − 25·Wrong) ≤ units × 100,
--    the same rule and the same units as Piano Tiles (piano_chart_units).
--  * Ranks mirror src/features/note-highway/config.js RANKS: S ≥ 90, A ≥ 85, B ≥ 70, C ≥ 50, else D
--    (S was 95 before 1.71.3; C had no minimum before 1.71.4).
--  * Combo: a Bad keeps the combo (only Miss and Wrong break it), so Full Combo = no Miss and no Wrong.
begin;

create table if not exists public.note_highway_charts(
  chart_id uuid primary key default gen_random_uuid(),
  song_id text not null references public.piano_songs(id) on delete cascade,
  game_type text not null default 'note_highway' check (game_type = 'note_highway'),
  chart_version int not null check (chart_version > 0),
  chart jsonb not null,
  audio_hash text not null,
  duration_ms int not null,
  total_notes int not null,
  scoring_opportunities int not null,
  max_score int not null,
  difficulty_score numeric not null default 0,
  generator_version text,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (song_id, chart_version)
);
create unique index if not exists note_highway_one_published on public.note_highway_charts(song_id) where status = 'published';

alter table public.note_highway_charts enable row level security;
revoke all on public.note_highway_charts from public, anon, authenticated;
grant select on public.note_highway_charts to anon, authenticated;
grant all on public.note_highway_charts to service_role;
drop policy if exists note_highway_published on public.note_highway_charts;
create policy note_highway_published on public.note_highway_charts for select using (
  (status = 'published' and exists (select 1 from public.piano_songs s where s.id = song_id and s.visible))
  or public.is_game_admin());

-- Structural check (Admin runs the full validator in the browser before saving).
create or replace function public.note_highway_chart_ok(h text, c jsonb, duration int) returns boolean
language sql immutable set search_path=public,pg_temp as $$
  select c->>'game' = 'note_highway'
     and c->>'audioHash' = h
     and (c->>'hitWindowMs')::int = 150
     and abs((c->>'durationMs')::int - duration) <= 1500
     and jsonb_typeof(c->'notes') = 'array'
     and jsonb_array_length(c->'notes') between 1 and 6000
     and not exists (
       select 1 from jsonb_array_elements(c->'notes') n
       where (n->>'lane')::int not between 0 and 3
          or (n->>'atMs')::int < 0
          or (n->>'atMs')::int + coalesce((n->>'durationMs')::int, 0) > duration + 1500
          or n->>'type' not in ('tap','hold','slide','rapid'))
$$;

-- Admin: save a chart as the next draft version of a song.
create or replace function public.note_highway_save(h text, c jsonb, difficulty numeric) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare duration int; v int; units int; new_id uuid;
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select (s.metadata->>'durationMs')::int into duration from piano_songs s where s.id = h;
  if not found then raise exception 'Bài chưa có trong thư viện'; end if;
  if not public.note_highway_chart_ok(h, c, duration) then raise exception 'Bản đồ chưa đạt kiểm tra'; end if;
  perform pg_advisory_xact_lock(hashtext('note_highway:' || h));
  select coalesce(max(chart_version), 0) + 1 into v from note_highway_charts where song_id = h;
  units := public.piano_chart_units(c);
  insert into note_highway_charts(song_id, chart_version, chart, audio_hash, duration_ms, total_notes, scoring_opportunities,
      max_score, difficulty_score, generator_version)
    values (h, v, c, h, (c->>'durationMs')::int, jsonb_array_length(c->'notes'), units, units * 100,
      coalesce(difficulty, 0), c->>'generatorVersion')
    returning chart_id into new_id;
  return jsonb_build_object('chartId', new_id, 'version', v);
end $$;

-- Admin: publish one version (a draft, or an archived one to roll back). The live version is archived.
create or replace function public.note_highway_publish(c uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ note_highway_charts%rowtype; duration int;
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select * into row_ from note_highway_charts where chart_id = c for update;
  if not found then raise exception 'Không tìm thấy phiên bản'; end if;
  select (s.metadata->>'durationMs')::int into duration from piano_songs s where s.id = row_.song_id;
  if not public.note_highway_chart_ok(row_.song_id, row_.chart, duration) then raise exception 'Bản đồ chưa đạt kiểm tra'; end if;
  update note_highway_charts set status = 'archived' where song_id = row_.song_id and status = 'published' and chart_id <> c;
  update note_highway_charts set status = 'published', published_at = now() where chart_id = c;
end $$;

-- Admin: take a song out of Note Highway (its versions stay, archived).
create or replace function public.note_highway_unpublish(h text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  update note_highway_charts set status = 'archived' where song_id = h and status = 'published';
end $$;

create or replace function public.note_highway_rank(acc numeric) returns text
language sql immutable set search_path=public,pg_temp as $$
  select case when acc >= 90 then 'S' when acc >= 85 then 'A' when acc >= 70 then 'B' when acc >= 50 then 'C' else 'D' end
$$;

create table if not exists public.note_highway_scores(
  chart_id uuid not null references public.note_highway_charts(chart_id) on delete cascade,
  song_id text not null references public.piano_songs(id) on delete cascade,
  player_id uuid not null,
  player_name text not null,
  best_score int not null,
  rank text not null check (rank in ('S','A','B','C','D')),
  accuracy numeric not null,
  max_combo int not null,
  perfect int not null, good int not null, bad int not null, miss int not null, wrong int not null,
  full_combo boolean not null default false,
  all_perfect boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (chart_id, player_id)
);
create index if not exists note_highway_scores_player on public.note_highway_scores(player_id);
alter table public.note_highway_scores enable row level security;
revoke all on public.note_highway_scores from public, anon, authenticated;
grant select on public.note_highway_scores to anon, authenticated;
grant all on public.note_highway_scores to service_role;
-- Rankings count only the version that is live now.
drop policy if exists note_highway_current on public.note_highway_scores;
create policy note_highway_current on public.note_highway_scores for select using (exists (
  select 1 from public.note_highway_charts ch join public.piano_songs s on s.id = ch.song_id
  where ch.chart_id = note_highway_scores.chart_id and ch.status = 'published' and s.visible));

-- A finished song. The server recomputes score and rank from the counts; a best never goes down.
create or replace function public.note_highway_score(c uuid, player uuid, nickname text,
  p int, g int, b int, miss int, wrong int, combo int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ note_highway_charts%rowtype; units int; points int; acc numeric; fc boolean; ap boolean;
begin
  select ch.* into row_ from note_highway_charts ch join piano_songs s on s.id = ch.song_id
    where ch.chart_id = c and ch.status = 'published' and s.visible;
  if not found then raise exception 'Invalid result'; end if;
  units := row_.scoring_opportunities;
  if p + g + b + miss is distinct from units or least(p, g, b, miss, wrong, combo) < 0
     or combo is null or combo > units or units <= 0 or length(trim(nickname)) not between 2 and 24 then
    raise exception 'Invalid result';
  end if;
  points := least(units * 100, greatest(0, p * 100 + g * 70 + b * 10 - 25 * wrong));
  acc := round(points::numeric / units, 2);
  fc := miss = 0 and wrong = 0;
  ap := p = units and wrong = 0;
  insert into note_highway_scores as cur(chart_id, song_id, player_id, player_name, best_score, rank, accuracy, max_combo,
      perfect, good, bad, miss, wrong, full_combo, all_perfect, updated_at)
    values (c, row_.song_id, player, trim(nickname), points, public.note_highway_rank(acc), acc, combo,
      p, g, b, miss, wrong, fc, ap, now())
  on conflict (chart_id, player_id) do update set
    best_score = greatest(cur.best_score, excluded.best_score),
    accuracy = greatest(cur.accuracy, excluded.accuracy),
    rank = public.note_highway_rank(greatest(cur.accuracy, excluded.accuracy)),
    max_combo = greatest(cur.max_combo, excluded.max_combo),
    full_combo = cur.full_combo or excluded.full_combo,
    all_perfect = cur.all_perfect or excluded.all_perfect,
    perfect = case when excluded.best_score > cur.best_score then excluded.perfect else cur.perfect end,
    good = case when excluded.best_score > cur.best_score then excluded.good else cur.good end,
    bad = case when excluded.best_score > cur.best_score then excluded.bad else cur.bad end,
    miss = case when excluded.best_score > cur.best_score then excluded.miss else cur.miss end,
    wrong = case when excluded.best_score > cur.best_score then excluded.wrong else cur.wrong end,
    player_name = excluded.player_name,
    updated_at = now()
  where excluded.best_score > cur.best_score or excluded.max_combo > cur.max_combo or excluded.accuracy > cur.accuracy
     or (excluded.full_combo and not cur.full_combo) or (excluded.all_perfect and not cur.all_perfect);
end $$;

-- Overall Note Highway ranking: total of the best scores on the live charts.
create or replace function public.note_highway_ranking(p_player text) returns table(id text, player_name text, score numeric, secondary numeric, "position" bigint)
language sql stable security invoker set search_path=public,pg_temp as $$
  with totals as (select player_id, (array_agg(s.player_name order by updated_at desc))[1] nickname, sum(s.best_score)::numeric points,
                    max(max_combo)::numeric streak
                  from note_highway_scores s group by player_id),
  ranked as (select *, row_number() over (order by points desc, streak desc, player_id) pos from totals)
  select player_id::text, nickname, points, streak, pos from ranked where pos <= 9 or player_id::text = p_player order by pos
$$;

revoke all on function public.note_highway_chart_ok(text,jsonb,int), public.note_highway_save(text,jsonb,numeric),
  public.note_highway_publish(uuid), public.note_highway_unpublish(text), public.note_highway_rank(numeric),
  public.note_highway_score(uuid,uuid,text,int,int,int,int,int,int), public.note_highway_ranking(text) from public, anon, authenticated;
grant execute on function public.note_highway_save(text,jsonb,numeric), public.note_highway_publish(uuid),
  public.note_highway_unpublish(text) to authenticated;
grant execute on function public.note_highway_score(uuid,uuid,text,int,int,int,int,int,int), public.note_highway_ranking(text),
  public.note_highway_rank(numeric) to anon, authenticated;

commit;
