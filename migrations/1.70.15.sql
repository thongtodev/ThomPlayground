-- v1.70.15: allow data-driven terminology overrides in Admin.
-- Execute ONCE on existing Supabase deployments before using the new Admin tab.
-- Safe: no data migration or change to any game score, game ID, or existing row.
BEGIN;
ALTER TABLE public.game_settings DROP CONSTRAINT IF EXISTS valid_setting;
ALTER TABLE public.game_settings ADD CONSTRAINT valid_setting CHECK (
  key IN (
    'rewards', 'radio', 'puzzleAlbum', 'moleAppearance',
    'gameAvailability', 'onetAlbum', 'jigsawAlbum', 'minerAlbum',
    'unoAssets', 'thomDiamondCrops', 'terminology'
  )
);
COMMIT;
