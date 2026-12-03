-- JGKiD Piano Tiles · two challenges per song: Verse 1 STAR, Verse 2 CROWN.
-- Run after 1.70.29-piano-chords.sql. Re-runnable.
--  * one MP3, two segments of it (never cut): beatmaps 'star' (Verse 1) and
--    'crown' (Verse 2), schemaVersion 4, notes on the MP3 clock, each chart
--    with its own startMs/endMs; the segments may have a gap, never overlap
--  * key types: tap, rapid (fast run), hold, slide; chords: Double (Star and
--    Crown) and Triple (Crown); Hold + Tap on Crown
--  * scoring units: Tap/Rapid 1 per key, Hold/Slide 1 + one per 500 ms checkpoint
--    score = max(0, 100·Perfect + 70·Good + 30·Bad − 25·Wrong) ≤ units × 100
--  * Star 50/75/90 %, Crown 75/88/95 % (3 crowns: Miss + Wrong ≤ 1 %, Bad ≤ 2 %)
--  * the vocal analysis summary is kept on the job so Admin can move the
--    segments and re-generate both charts in the browser
--  * Admin edits are saved as a draft and go live with "Xuất bản"
--  * whole-song records and Admin "màn" sections are removed; all old Piano
--    scores are deleted
begin;

alter table public.piano_beatmaps drop constraint if exists piano_beatmaps_difficulty_check;
alter table public.piano_beatmaps add constraint piano_beatmaps_difficulty_check
  check (difficulty in ('easy','normal','hard','vocal','star','crown'));
alter table public.piano_jobs add column if not exists analysis jsonb;

-- Scoring units of a chart (same rule as noteUnits() in audio-worker/chart.mjs).
create or replace function public.piano_chart_units(chart jsonb) returns int
language sql immutable set search_path=public,pg_temp as $$
  select coalesce(sum(case when n->>'type' in ('hold','slide') then 1 + greatest(1, (n->>'durationMs')::int / 500) else 1 end), 0)::int
  from jsonb_array_elements(chart->'notes') n
$$;

-- Structural check of one verse chart (the worker and the editor run the full validator).
create or replace function public.piano_verse_chart_ok(h text, chart jsonb, duration int, lvl text) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare n jsonb; lane_end int[] := array[-1000000,-1000000,-1000000,-1000000];
  a int; d int; l int; t text; tl int; s int; e int; lo int; hi int; k int; chord_max int;
  g_at int := null; g_dur int; g_type text; g_size int := 0; g_lanes int[] := '{}'; g_during boolean := false;
  sus_end int := -1000000; sus_type text := null; sus_multi boolean := false;
begin
  chord_max := case lvl when 'star' then 2 when 'crown' then 3 else null end;
  if chord_max is null or chart->>'schemaVersion' is distinct from '4' or chart->>'audioHash' is distinct from h
     or chart->>'difficulty' is distinct from lvl or chart->>'verse' is distinct from (case lvl when 'star' then '1' else '2' end)
     or (chart->>'durationMs')::int is distinct from duration or jsonb_typeof(chart->'notes') is distinct from 'array'
     or jsonb_typeof(chart->'startMs') is distinct from 'number' or jsonb_typeof(chart->'endMs') is distinct from 'number'
     or chart->>'startMs' !~ '^[0-9]+$' or chart->>'endMs' !~ '^[0-9]+$'
     or jsonb_array_length(chart->'notes') = 0 or jsonb_array_length(chart->'notes') > 5000
     or coalesce((chart->>'approachMs')::int, 0) not between 1200 and 3200
     or coalesce((chart->>'hitWindowMs')::int, 0) not between 80 and 250 then
    return false;
  end if;
  s := (chart->>'startMs')::int; e := (chart->>'endMs')::int;
  if e > duration or e - s not between 8000 and 150000 then return false; end if;
  for n in select value from jsonb_array_elements(chart->'notes') loop
    if jsonb_typeof(n->'lane') is distinct from 'number' or jsonb_typeof(n->'atMs') is distinct from 'number' or jsonb_typeof(n->'durationMs') is distinct from 'number'
       or n->>'lane' !~ '^[0-3]$' or n->>'atMs' !~ '^[0-9]+$' or n->>'durationMs' !~ '^[0-9]+$'
       or n->>'type' is null or n->>'type' not in ('tap','rapid','hold','slide') then
      return false;
    end if;
    a := (n->>'atMs')::int; d := (n->>'durationMs')::int; l := (n->>'lane')::int; t := n->>'type';
    if (t in ('hold','slide') and d < 200) or (t in ('tap','rapid') and d <> 0) or a < s or a + d > e or (g_at is not null and a < g_at) then
      return false;
    end if;
    if t = 'slide' then
      if jsonb_typeof(n->'toLane') is distinct from 'number' or n->>'toLane' !~ '^[0-3]$' or (n->>'toLane')::int = l then return false; end if;
      tl := (n->>'toLane')::int;
    else
      if n ? 'toLane' then return false; end if;
      tl := l;
    end if;
    lo := least(l, tl); hi := greatest(l, tl);
    if a = g_at then
      -- Another key of a chord: other lane, same type and length, at most chord_max keys.
      g_size := g_size + 1;
      if g_size > chord_max or l = any(g_lanes) or d <> g_dur or t <> g_type or t in ('slide','rapid') or g_during then return false; end if;
      g_lanes := g_lanes || l;
    else
      if g_at is not null and a - g_at < 150 then return false; end if;
      g_during := a < sus_end;
      -- Hold + Tap: Crown only, one tap in another lane while one hold sounds.
      if g_during and (lvl <> 'crown' or sus_type <> 'hold' or sus_multi or t in ('hold','slide')) then return false; end if;
      g_at := a; g_dur := d; g_type := t; g_size := 1; g_lanes := array[l];
    end if;
    for k in lo..hi loop
      if a - lane_end[k + 1] < 260 then return false; end if;
    end loop;
    if t in ('hold','slide') then
      if g_size > 1 then sus_multi := true;
      elsif a + d > sus_end then sus_end := a + d; sus_type := t; sus_multi := false;
      end if;
    end if;
    for k in lo..hi loop
      lane_end[k + 1] := greatest(lane_end[k + 1], a + d);
    end loop;
  end loop;
  return true;
end $$;

-- A star/crown pair: both valid, same recording, Verse 2 after Verse 1.
create or replace function public.piano_verse_pair_ok(h text, charts jsonb, duration int) returns boolean
language sql immutable set search_path=public,pg_temp as $$
  select jsonb_typeof(charts) = 'array' and jsonb_array_length(charts) = 2
    and public.piano_verse_chart_ok(h, charts->0, duration, 'star')
    and public.piano_verse_chart_ok(h, charts->1, duration, 'crown')
    and (charts->1->>'startMs')::int >= (charts->0->>'endMs')::int
$$;
create or replace function public.piano_verses_of(charts jsonb) returns jsonb
language sql immutable set search_path=public,pg_temp as $$
  select jsonb_build_array(
    jsonb_build_array((charts->0->>'startMs')::int, (charts->0->>'endMs')::int),
    jsonb_build_array((charts->1->>'startMs')::int, (charts->1->>'endMs')::int))
$$;

-- Worker publication: analysis + [star, crown]. A manually edited song gets a draft.
create or replace function public.piano_publish_verses(h text, t uuid, meta jsonb, charts jsonb, quality jsonb, analysis jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ piano_songs%rowtype; dur int := (meta->>'durationMs')::int; m jsonb; existed boolean;
begin
  perform 1 from piano_jobs where id=h and lease=t and state='validating' and expires_at>now() for update;
  if not found then raise exception 'Lease expired'; end if;
  if (quality->>'passed') is distinct from 'true' or meta->>'mode' is distinct from 'verses' or charts->0->>'generatorVersion' not like 'verse-%'
     or jsonb_typeof(analysis) is distinct from 'object' or not public.piano_verse_pair_ok(h, charts, dur) then
    raise exception 'Invalid report';
  end if;
  update piano_jobs set analysis = $6 where id = h;
  m := (meta || (select overrides - 'sections' - 'verses' from piano_jobs where id=h)) || jsonb_build_object('verses', public.piano_verses_of(charts));
  select * into row_ from piano_songs where id=h for update;
  existed := found;
  if not existed then
    insert into piano_songs(id,revision,metadata,visible) select h,t,m,rights='allowed' from piano_jobs where id=h;
  end if;
  insert into piano_beatmaps(song_id,revision,difficulty,chart) values (h,t,'star',charts->0),(h,t,'crown',charts->1);
  if existed and row_.manual then
    update piano_songs set draft_revision=t, draft_quality=quality, updated_at=now() where id=h;
  elsif existed then
    update piano_songs set metadata=m, revision=t, review='[]', draft_revision=null, draft_quality=null, published_at=now(), updated_at=now(),
      visible=row_.visible and exists(select 1 from piano_jobs where id=h and rights='allowed')
    where id=h;
  end if;
  update piano_jobs set state='published',lease=null,report=quality,error=null where id=h;
end $$;

-- Worker: the charts failed the automatic checks, or no two sung segments were found.
create or replace function public.piano_reject_verses(h text, t uuid, meta jsonb, charts jsonb, quality jsonb, analysis jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare usable boolean;
begin
  perform 1 from piano_jobs where id=h and lease=t and expires_at>now() for update;
  if not found then raise exception 'Lease expired'; end if;
  if jsonb_typeof($6) = 'object' then update piano_jobs set analysis = $6 where id = h; end if;
  usable := jsonb_typeof(charts) = 'array' and jsonb_array_length(charts) = 2
    and charts->0->>'audioHash' = h and charts->1->>'audioHash' = h
    and charts->0->>'schemaVersion' = '4' and charts->1->>'schemaVersion' = '4'
    and charts->0->>'difficulty' = 'star' and charts->1->>'difficulty' = 'crown'
    and jsonb_typeof(charts->0->'notes') = 'array' and jsonb_typeof(charts->1->'notes') = 'array';
  if not exists(select 1 from piano_songs where id=h) then
    -- Hidden until an Admin fixes and approves it.
    insert into piano_songs(id,revision,metadata,visible,review)
      select h,t,(meta||(overrides - 'sections' - 'verses')),false,coalesce(quality->'reasons','[]') from piano_jobs where id=h;
    if usable then insert into piano_beatmaps(song_id,revision,difficulty,chart) values (h,t,'star',charts->0),(h,t,'crown',charts->1); end if;
  elsif usable then
    insert into piano_beatmaps(song_id,revision,difficulty,chart) values (h,t,'star',charts->0),(h,t,'crown',charts->1);
    update piano_songs set draft_revision=t, draft_quality=quality, updated_at=now() where id=h;
  end if;
  update piano_jobs set state='failed',lease=null,report=quality,error=left(coalesce(quality->'reasons',quality->'errors')::text,600) where id=h;
end $$;

-- Admin saves both charts (moved segments, re-generated or hand-edited notes) as a draft.
create or replace function public.piano_save_verses(h text, base uuid, charts jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ piano_songs%rowtype; r uuid := gen_random_uuid(); stamp jsonb := jsonb_build_object('source','admin','review',jsonb_build_object('needed',false,'reasons','[]'::jsonb));
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select * into row_ from piano_songs where id = h for update;
  if not found then raise exception 'Bài chưa có beatmap'; end if;
  if base is distinct from row_.revision and base is distinct from row_.draft_revision then
    raise exception 'Beatmap vừa được thay đổi ở phiên khác. Tải lại để xem bản mới.';
  end if;
  if not public.piano_verse_pair_ok(h, charts, (row_.metadata->>'durationMs')::int) then raise exception 'Beatmap chưa đạt kiểm tra'; end if;
  insert into piano_beatmaps(song_id, revision, difficulty, chart) values (h, r, 'star', (charts->0) || stamp), (h, r, 'crown', (charts->1) || stamp);
  update piano_songs set draft_revision = r, draft_quality = jsonb_build_object('passed', true, 'source', 'admin'), updated_at = now() where id = h;
  -- Re-generation from the audio keeps the segments Admin chose.
  update piano_jobs set overrides = overrides || jsonb_build_object('verses', public.piano_verses_of(charts)) where id = h;
  return r;
end $$;

create or replace function public.piano_publish_draft(h text, d uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ piano_songs%rowtype; c jsonb;
begin
  if public.is_game_admin() is not true then raise exception 'Admin required'; end if;
  select * into row_ from piano_songs where id = h for update;
  if not found or row_.draft_revision is distinct from d or d is null then raise exception 'Bản nháp đã thay đổi. Tải lại để xem bản mới.'; end if;
  if row_.draft_quality->>'passed' is distinct from 'true' then raise exception 'Bản nháp chưa đạt kiểm tra'; end if;
  select jsonb_agg(chart order by difficulty desc) into c from piano_beatmaps where song_id = h and revision = d and difficulty in ('star','crown');
  if not public.piano_verse_pair_ok(h, c, (row_.metadata->>'durationMs')::int) then raise exception 'Bản nháp chưa đạt kiểm tra'; end if;
  update piano_songs set revision = d, manual = (c->0->>'source' = 'admin' or c->1->>'source' = 'admin'), draft_revision = null, draft_quality = null,
    review = '[]', updated_at = now(), published_at = now(),
    metadata = metadata || jsonb_build_object('mode', 'verses', 'verses', public.piano_verses_of(c), 'generatorVersion', c->0->>'generatorVersion')
  where id = h;
end $$;

-- Old whole-song flows are gone.
drop function if exists public.piano_save_sections(text,uuid,jsonb,jsonb);
drop function if exists public.piano_save_chart(text,uuid,jsonb);
update public.piano_jobs set overrides = overrides - 'sections' where overrides ? 'sections';
update public.piano_songs set metadata = metadata - 'sections' where metadata ? 'sections';
-- Edits of the old whole-song maps do not carry over: every song is re-generated.
update public.piano_songs set manual = false, draft_revision = null, draft_quality = null where metadata->>'mode' is distinct from 'verses';

-- Records: one row per player, song, verse and chart revision. Old Piano scores are deleted.
-- Old score tables differ between databases: clear only the ones that exist.
do $$
declare t text;
begin
  foreach t in array array['piano_star_scores', 'piano_tile_scores', 'piano_scores'] loop
    if to_regclass('public.' || t) is not null then
      execute format('delete from public.%I', t);
    end if;
  end loop;
end $$;
create table if not exists public.piano_verse_scores(
  song_id text not null references public.piano_songs(id) on delete cascade,
  verse smallint not null check (verse in (1,2)),
  chart_rev text not null,
  player_id uuid not null,
  player_name text not null,
  score int not null,
  accuracy numeric not null,
  tier smallint not null,
  combo int not null,
  perfect int not null, good int not null, bad int not null, miss int not null, wrong int not null,
  full_combo boolean not null default false,
  all_perfect boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(song_id, verse, chart_rev, player_id)
);
alter table public.piano_verse_scores enable row level security;
revoke all on public.piano_verse_scores from public,anon,authenticated;
grant select on public.piano_verse_scores to anon,authenticated;
grant all on public.piano_verse_scores to service_role;
drop policy if exists piano_verse_current on public.piano_verse_scores;
create policy piano_verse_current on public.piano_verse_scores for select using (exists(
  select 1 from piano_songs s join piano_beatmaps b on b.song_id = s.id and b.revision = s.revision
  where s.id = piano_verse_scores.song_id and s.visible and b.difficulty = (case piano_verse_scores.verse when 1 then 'star' else 'crown' end)
    and b.chart->>'revision' = piano_verse_scores.chart_rev));

-- A finished verse. The server recomputes the score and the tier; a best never goes down.
create or replace function public.piano_verse_score(h text, r uuid, v int, cr text, player uuid, nickname text,
  p int, g int, b int, miss int, wrong int, combo int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare c jsonb; units int; points int; acc numeric; n int; fc boolean; ap boolean;
begin
  select bm.chart into strict c from piano_beatmaps bm join piano_songs s on s.id = bm.song_id and s.revision = bm.revision
    where s.visible and s.id = h and s.revision = r and bm.difficulty = (case v when 1 then 'star' when 2 then 'crown' end);
  units := public.piano_chart_units(c);
  if c->>'revision' is distinct from cr or p + g + b + miss is distinct from units or least(p, g, b, miss, wrong, combo) < 0
     or combo is null or combo > units or units <= 0 or length(trim(nickname)) not between 2 and 24 then
    raise exception 'Invalid result';
  end if;
  points := least(units * 100, greatest(0, p * 100 + g * 70 + b * 30 - 25 * wrong));
  acc := round(points::numeric / units, 2); -- 100 points per unit, so this is already a percentage
  if v = 1 then n := (acc >= 50)::int + (acc >= 75)::int + (acc >= 90)::int;
  else
    n := (acc >= 75)::int + (acc >= 88)::int + (acc >= 95)::int;
    if n = 3 and not (miss + wrong <= units * 0.01 and b <= units * 0.02) then n := 2; end if;
  end if;
  fc := miss = 0 and wrong = 0;
  ap := p = units and wrong = 0;
  insert into piano_verse_scores as cur(song_id, verse, chart_rev, player_id, player_name, score, accuracy, tier, combo,
      perfect, good, bad, miss, wrong, full_combo, all_perfect, updated_at)
    values (h, v, cr, player, trim(nickname), points, acc, n, combo, p, g, b, miss, wrong, fc, ap, now())
  on conflict (song_id, verse, chart_rev, player_id) do update set
    score = greatest(cur.score, excluded.score),
    accuracy = greatest(cur.accuracy, excluded.accuracy),
    tier = greatest(cur.tier, excluded.tier),
    combo = greatest(cur.combo, excluded.combo),
    full_combo = cur.full_combo or excluded.full_combo,
    all_perfect = cur.all_perfect or excluded.all_perfect,
    perfect = case when excluded.score > cur.score then excluded.perfect else cur.perfect end,
    good = case when excluded.score > cur.score then excluded.good else cur.good end,
    bad = case when excluded.score > cur.score then excluded.bad else cur.bad end,
    miss = case when excluded.score > cur.score then excluded.miss else cur.miss end,
    wrong = case when excluded.score > cur.score then excluded.wrong else cur.wrong end,
    player_name = excluded.player_name,
    updated_at = now()
  where excluded.score > cur.score or excluded.combo > cur.combo or excluded.tier > cur.tier or excluded.accuracy > cur.accuracy
     or (excluded.full_combo and not cur.full_combo) or (excluded.all_perfect and not cur.all_perfect);
end $$;

-- Overall Piano ranking: total of the best verse scores on the served charts.
create or replace function public.piano_verse_ranking(p_player text) returns table(id text, player_name text, score numeric, secondary numeric, "position" bigint)
language sql stable security invoker set search_path=public,pg_temp as $$
  with totals as (select player_id, (array_agg(s.player_name order by updated_at desc))[1] nickname, sum(s.score)::numeric points, max(combo)::numeric streak
                  from piano_verse_scores s group by player_id),
  ranked as (select *, row_number() over (order by points desc, streak desc, player_id) pos from totals)
  select player_id::text, nickname, points, streak, pos from ranked where pos <= 9 or player_id::text = p_player order by pos
$$;

revoke all on function public.piano_chart_units(jsonb), public.piano_verse_chart_ok(text,jsonb,int,text), public.piano_verse_pair_ok(text,jsonb,int),
  public.piano_verses_of(jsonb) from public, anon, authenticated;
revoke all on function public.piano_publish_verses(text,uuid,jsonb,jsonb,jsonb,jsonb), public.piano_reject_verses(text,uuid,jsonb,jsonb,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.piano_publish_verses(text,uuid,jsonb,jsonb,jsonb,jsonb), public.piano_reject_verses(text,uuid,jsonb,jsonb,jsonb,jsonb) to service_role;
revoke all on function public.piano_save_verses(text,uuid,jsonb), public.piano_publish_draft(text,uuid) from public, anon;
grant execute on function public.piano_save_verses(text,uuid,jsonb), public.piano_publish_draft(text,uuid) to authenticated;
revoke all on function public.piano_verse_score(text,uuid,int,text,uuid,text,int,int,int,int,int,int), public.piano_verse_ranking(text) from public;
grant execute on function public.piano_verse_score(text,uuid,int,text,uuid,text,int,int,int,int,int,int), public.piano_verse_ranking(text) to anon, authenticated;

update public.piano_config set generator_version = 'verse-3.0.0';
-- Every allowed recording is generated again: analysis summary + Star and Crown charts.
update public.piano_jobs set state='queued', attempts=0, error=null, lease=null, expires_at=null, ready_at=now()
where state in ('published','failed') and rights='allowed';
commit;
