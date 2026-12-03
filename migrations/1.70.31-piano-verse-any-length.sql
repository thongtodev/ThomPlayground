-- JGKiD Piano Tiles · verses of any length.
-- Run after 1.70.30-piano-verses.sql. Re-runnable.
-- A verse only has to lie inside the song with its start before its end
-- (was 8–150 seconds).
begin;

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
  if e > duration or e <= s then return false; end if; -- any verse length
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

commit;
