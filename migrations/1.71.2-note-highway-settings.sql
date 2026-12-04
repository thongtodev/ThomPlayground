-- Đêm Diễn Của Thơm: Admin setting "noteHighway" ({ lockLandscape }) in public.game_settings.
-- public.game_settings.valid_setting did not allow this key, so saving it failed.
-- Same approach as 1.71.1-game-cover-slots.sql: extends the existing check instead of copying its whole list.
-- Safe to rerun; keeps every row and every key allowed before.
BEGIN;
DO $migration$
DECLARE
  previous_rule text;
BEGIN
  SELECT pg_get_expr(c.conbin, c.conrelid)
    INTO previous_rule
    FROM pg_constraint AS c
   WHERE c.conrelid = 'public.game_settings'::regclass
     AND c.conname = 'valid_setting'
     AND c.contype = 'c';

  IF previous_rule IS NULL THEN
    RAISE EXCEPTION 'Missing public.game_settings.valid_setting; apply the base schema first';
  END IF;

  IF previous_rule NOT LIKE '%noteHighway%' THEN
    EXECUTE 'ALTER TABLE public.game_settings DROP CONSTRAINT valid_setting';
    EXECUTE format('ALTER TABLE public.game_settings ADD CONSTRAINT valid_setting CHECK ((%s) OR key = %L)', previous_rule, 'noteHighway');
  END IF;
END;
$migration$;
COMMIT;
