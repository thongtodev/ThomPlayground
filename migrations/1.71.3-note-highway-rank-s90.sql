-- Đêm Diễn Của Thơm: rank S from 90% accuracy (was 95%). A ≥ 85, B ≥ 70, else C are unchanged.
-- Mirrors src/features/note-highway/config.js RANKS. Run after 1.71.0-note-highway.sql. Re-runnable.
-- Stored bests get their rank again from the accuracy they already hold (no score changes).
begin;

create or replace function public.note_highway_rank(acc numeric) returns text
language sql immutable set search_path=public,pg_temp as $$
  select case when acc >= 90 then 'S' when acc >= 85 then 'A' when acc >= 70 then 'B' else 'C' end
$$;

update public.note_highway_scores set rank = public.note_highway_rank(accuracy)
 where rank is distinct from public.note_highway_rank(accuracy);

commit;
