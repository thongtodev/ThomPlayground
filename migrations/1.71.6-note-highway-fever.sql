-- Đêm Diễn Của Thơm: Fever time. Hit keys fill a bar, misses drain it; once full, the next 8 s count
-- every key's points twice (src/features/note-highway/config.js FEVER_*). The extra points are a bonus
-- on top of the accuracy score, like the fanchant hearts; the accuracy and the rank stay on the keys.
-- The bonus is bounded: none before 25 keys are hit (the bar needs 25 Perfect to fill), and never more
-- than the points of the keys hit (each key counts twice at most).
-- A new overload note_highway_score(…, combo, hearts, fever); the older ones stay for older clients.
-- Run after 1.71.5-note-highway-hold-combo-chant.sql. Re-runnable.
begin;

create or replace function public.note_highway_score(c uuid, player uuid, nickname text,
  p int, g int, b int, miss int, wrong int, combo int, hearts int, fever int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ note_highway_charts%rowtype; units int; ticks int; points int; acc numeric; fc boolean; ap boolean;
begin
  select ch.* into row_ from note_highway_charts ch join piano_songs s on s.id = ch.song_id
    where ch.chart_id = c and ch.status = 'published' and s.visible;
  if not found then raise exception 'Invalid result'; end if;
  units := row_.scoring_opportunities;
  select coalesce(sum(floor(coalesce((n->>'durationMs')::int, 0) / 150.0)), 0)::int into ticks
    from jsonb_array_elements(row_.chart->'notes') n where n->>'type' in ('hold', 'slide');
  if p + g + b + miss is distinct from units or least(p, g, b, miss, wrong, combo, hearts, fever) < 0
     or combo is null or combo > units + ticks or hearts is null or hearts > 9 or hearts > p + g + b
     or fever is null or fever % 10 <> 0 or fever > p * 100 + g * 70 + b * 10 or (fever > 0 and p + g + b < 25)
     or units <= 0 or length(trim(nickname)) not between 2 and 24 then
    raise exception 'Invalid result';
  end if;
  points := least(units * 100, greatest(0, p * 100 + g * 70 + b * 10 - 25 * wrong));
  acc := round(points::numeric / units, 2);
  points := points + 100 * hearts + fever;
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

revoke all on function public.note_highway_score(uuid,uuid,text,int,int,int,int,int,int,int,int) from public, anon, authenticated;
grant execute on function public.note_highway_score(uuid,uuid,text,int,int,int,int,int,int,int,int) to anon, authenticated;

commit;
