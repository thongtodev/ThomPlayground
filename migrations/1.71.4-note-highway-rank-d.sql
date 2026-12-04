-- Đêm Diễn Của Thơm: rank C needs 50% accuracy; below it the rank is D (not reached).
-- Ranks: S ≥ 90, A ≥ 85, B ≥ 70, C ≥ 50, else D. Mirrors src/features/note-highway/config.js RANKS.
-- Run after 1.71.3-note-highway-rank-s90.sql. Re-runnable. Scores are unchanged; stored bests are re-ranked.
begin;

alter table public.note_highway_scores drop constraint if exists note_highway_scores_rank_check;
alter table public.note_highway_scores add constraint note_highway_scores_rank_check check (rank in ('S','A','B','C','D'));

create or replace function public.note_highway_rank(acc numeric) returns text
language sql immutable set search_path=public,pg_temp as $$
  select case when acc >= 90 then 'S' when acc >= 85 then 'A' when acc >= 70 then 'B' when acc >= 50 then 'C' else 'D' end
$$;

update public.note_highway_scores set rank = public.note_highway_rank(accuracy)
 where rank is distinct from public.note_highway_rank(accuracy);

commit;
