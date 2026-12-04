-- Card images of the two music games: Phím Đàn Nhà Thơm (card-piano) and Đêm Diễn Của Thơm (card-note-highway).
-- Admin could not save a card image for them: public.game_assets.valid_slot did not allow these slots.
-- Same approach as 1.70.17-cover-slots.sql: extends the existing check instead of copying its whole list.
-- Safe to rerun; keeps every row and every slot allowed before.
BEGIN;
DO $migration$
DECLARE
  previous_rule text;
BEGIN
  SELECT pg_get_expr(c.conbin, c.conrelid)
    INTO previous_rule
    FROM pg_constraint AS c
   WHERE c.conrelid = 'public.game_assets'::regclass
     AND c.conname = 'valid_slot'
     AND c.contype = 'c';

  IF previous_rule IS NULL THEN
    RAISE EXCEPTION 'Missing public.game_assets.valid_slot; apply the base schema first';
  END IF;

  IF previous_rule NOT LIKE '%card-piano%'
     OR previous_rule NOT LIKE '%card-note-highway%' THEN
    EXECUTE 'ALTER TABLE public.game_assets DROP CONSTRAINT valid_slot';
    EXECUTE format(
      'ALTER TABLE public.game_assets ADD CONSTRAINT valid_slot CHECK ((%s) OR slot IN (%L, %L))',
      previous_rule,
      'card-piano', 'card-note-highway'
    );
  END IF;
END;
$migration$;
COMMIT;
