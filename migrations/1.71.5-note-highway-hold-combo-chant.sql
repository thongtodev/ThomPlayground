-- Đêm Diễn Của Thơm: the combo climbs along a held key, and fanchant hearts add to the score.
--  * Holding a hold/slide adds 1 to the combo every 150 ms (src/features/note-highway/config.js
--    HOLD_TICK_MS), so the longest combo can reach units + Σ floor(durationMs / 150) over the hold
--    and slide keys of the chart.
--  * Fanchant: up to 9 heart keys (3 chants × 3); each one hit adds 100 to the score.
--    The accuracy and the rank stay on the keys alone.
-- A new overload note_highway_score(…, combo, hearts); the old one (no hearts) stays for older clients.
-- Run after 1.71.4-note-highway-rank-d.sql. Re-runnable.
begin;

create or replace function public.note_highway_score(c uuid, player uuid, nickname text,
  p int, g int, b int, miss int, wrong int, combo int, hearts int) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare row_ note_highway_charts%rowtype; units int; ticks int; points int; acc numeric; fc boolean; ap boolean;
begin
  select ch.* into row_ from note_highway_charts ch join piano_songs s on s.id = ch.song_id
    where ch.chart_id = c and ch.status = 'published' and s.visible;
  if not found then raise exception 'Invalid result'; end if;
  units := row_.scoring_opportunities;
  select coalesce(sum(floor(coalesce((n->>'durationMs')::int, 0) / 150.0)), 0)::int into ticks
    from jsonb_array_elements(row_.chart->'notes') n where n->>'type' in ('hold', 'slide');
  if p + g + b + miss is distinct from units or least(p, g, b, miss, wrong, combo, hearts) < 0
     or combo is null or combo > units + ticks or hearts is null or hearts > 9 or hearts > p + g + b
     or units <= 0 or length(trim(nickname)) not between 2 and 24 then
    raise exception 'Invalid result';
  end if;
  points := least(units * 100, greatest(0, p * 100 + g * 70 + b * 10 - 25 * wrong));
  acc := round(points::numeric / units, 2);
  points := points + 100 * hearts;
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

revoke all on function public.note_highway_score(uuid,uuid,text,int,int,int,int,int,int,int) from public, anon, authenticated;
grant execute on function public.note_highway_score(uuid,uuid,text,int,int,int,int,int,int,int) to anon, authenticated;

commit;
