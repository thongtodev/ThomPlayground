-- JGKiD Piano Tiles + Đêm Diễn · keys on the rhythm grid, denser in the choruses.
-- Run after 1.72.0-station-tracker.sql. Re-runnable. Nothing in the tables changes shape.
--  * generator verse-4.0.0 (Piano Tiles, audio-worker/verse.mjs) and nh-2.0.0 (Đêm Diễn,
--    src/features/note-highway/generator.js): every key on the beat grid (sixteenths, or thirds in a
--    line sung in triplets), quiet parts thinner, choruses denser, the last big chorus densest, about
--    as many keys per song as before; Đêm Diễn also follows the drums in the intro, the breaks and
--    the outro, and adds drum keys between the sung keys in the choruses
--  * the analysis summary (piano_jobs.analysis) gains `music` (version 2: loudness and drum hits per
--    beat, audio-worker/music.mjs); summaries without it still work (shape from the singing alone)
--  * new charts are new revisions: their leaderboards start empty, as with every new chart
--  * to bring the songs over: upload-library.mjs, then index.mjs --drain (audio-worker), or
--    "Tạo lại từ âm thanh" per song in Admin (queues the song for the worker); Đêm Diễn charts
--    change when Admin presses "Tạo lại từ phân tích" (after the worker has run) and publishes
begin;

update public.piano_config set generator_version = 'verse-4.0.0';

commit;
