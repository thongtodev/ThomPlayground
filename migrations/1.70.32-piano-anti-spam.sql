-- JGKiD Piano Tiles · anti-spam scoring.
-- Run after 1.70.31-piano-verse-any-length.sql. Re-runnable.
--  * Bad is worth 10 points (was 30) and breaks the combo:
--    score = max(0, 100·Perfect + 70·Good + 10·Bad − 25·Wrong) ≤ units × 100
--  * Full Combo needs no Miss, no Bad and no Wrong
--  * scores already saved are recomputed from their counts with the new rule
--    (stars/crowns already earned are kept)
begin;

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
  points := least(units * 100, greatest(0, p * 100 + g * 70 + b * 10 - 25 * wrong));
  acc := round(points::numeric / units, 2); -- 100 points per unit, so this is already a percentage
  if v = 1 then n := (acc >= 50)::int + (acc >= 75)::int + (acc >= 90)::int;
  else
    n := (acc >= 75)::int + (acc >= 88)::int + (acc >= 95)::int;
    if n = 3 and not (miss + wrong <= units * 0.01 and b <= units * 0.02) then n := 2; end if;
  end if;
  fc := miss = 0 and b = 0 and wrong = 0;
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


update public.piano_verse_scores s set
  score = x.points,
  accuracy = round(x.points::numeric / x.units, 2),
  full_combo = s.miss = 0 and s.bad = 0 and s.wrong = 0
from (select song_id, verse, chart_rev, player_id, perfect + good + bad + miss units,
        least((perfect + good + bad + miss) * 100, greatest(0, perfect * 100 + good * 70 + bad * 10 - 25 * wrong)) points
      from public.piano_verse_scores where perfect + good + bad + miss > 0) x
where s.song_id = x.song_id and s.verse = x.verse and s.chart_rev = x.chart_rev and s.player_id = x.player_id;

revoke all on function public.piano_verse_score(text,uuid,int,text,uuid,text,int,int,int,int,int,int) from public;
grant execute on function public.piano_verse_score(text,uuid,int,text,uuid,text,int,int,int,int,int,int) to anon, authenticated;

commit;
