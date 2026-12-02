-- Hotfix for existing Supabase databases created before the two new game cover slots.
-- The canonical full allowlist remains in supabase.sql. This migration extends
-- the existing valid_slot check instead of copying its full allowlist here.
-- Safe to rerun; preserves all rows and every previously allowed slot.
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

  IF previous_rule NOT LIKE '%card-uno%'
     OR previous_rule NOT LIKE '%card-thom-diamond%' THEN
    EXECUTE 'ALTER TABLE public.game_assets DROP CONSTRAINT valid_slot';
    EXECUTE format(
      'ALTER TABLE public.game_assets ADD CONSTRAINT valid_slot CHECK ((%s) OR slot IN (%L, %L))',
      previous_rule,
      'card-uno', 'card-thom-diamond'
    );
  END IF;
END;
$migration$;
COMMIT;
