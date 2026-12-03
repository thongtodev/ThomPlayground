-- JGKiD Piano Tiles · chords ("phím đôi") and generator vocal-2.1.0.
-- Run after 1.70.28-piano-vocal-v2.sql. Re-runnable.
--  * notes sharing one atMs form a chord: at most 2 keys, distinct lanes,
--    same durationMs (two taps or two equal holds)
--  * the fall speed (approachMs, 1200–3200 ms) stays per beatmap; Admin edits
--    it in the beatmap editor (a new revision, like any other edit)
--  * every allowed recording is queued again so the worker adds chords
begin;

create or replace function public.piano_chart_ok(h text, chart jsonb, duration int) returns boolean
language plpgsql immutable set search_path=public,pg_temp as $$
declare n jsonb; lane_end int[] := array[-1000000,-1000000,-1000000,-1000000];
  a int; d int; l int;
  g_at int := null; g_end int := -1000000; g_dur int; g_size int := 0; g_lanes int[] := '{}';
  before_at int := -1000000; before_end int := -1000000;
begin
  if chart->>'schemaVersion' is distinct from '3' or chart->>'audioHash' is distinct from h or chart->>'difficulty' is distinct from 'vocal'
     or (chart->>'durationMs')::int is distinct from duration or jsonb_typeof(chart->'notes') is distinct from 'array'
     or jsonb_array_length(chart->'notes') = 0 or jsonb_array_length(chart->'notes') > 5000
     or coalesce((chart->>'approachMs')::int, 0) not between 1200 and 3200
     or coalesce((chart->>'hitWindowMs')::int, 0) not between 80 and 250 then
    return false;
  end if;
  for n in select value from jsonb_array_elements(chart->'notes') loop
    if jsonb_typeof(n->'lane') is distinct from 'number' or jsonb_typeof(n->'atMs') is distinct from 'number' or jsonb_typeof(n->'durationMs') is distinct from 'number'
       or n->>'lane' !~ '^[0-3]$' or n->>'atMs' !~ '^[0-9]+$' or n->>'durationMs' !~ '^[0-9]+$' then
      return false;
    end if;
    a := (n->>'atMs')::int; d := (n->>'durationMs')::int; l := (n->>'lane')::int;
    if a + d > duration or (n->>'type') is distinct from (case when d > 0 then 'hold' else 'tap' end)
       or a - lane_end[l + 1] < 260 or (g_at is not null and a < g_at) then
      return false;
    end if;
    if a = g_at then
      -- Second key of a chord.
      g_size := g_size + 1;
      if g_size > 2 or l = any(g_lanes) or d <> g_dur then return false; end if;
      g_lanes := g_lanes || l;
    else
      before_at := coalesce(g_at, -1000000); before_end := g_end;
      if a - before_at < 150 or a < before_end then return false; end if;
      g_at := a; g_end := a + d; g_dur := d; g_size := 1; g_lanes := array[l];
    end if;
    lane_end[l + 1] := a + d;
  end loop;
  return true;
end $$;

revoke all on function public.piano_chart_ok(text,jsonb,int) from public,anon,authenticated;

update public.piano_config set generator_version='vocal-2.1.0';
update public.piano_jobs set state='queued',attempts=0,error=null,lease=null,expires_at=null,ready_at=now()
where state in ('published','failed') and rights='allowed';
commit;
