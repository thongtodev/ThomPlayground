import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const H = 'a'.repeat(64);
const chart = (notes, extra = {}) =>
  JSON.stringify({ game: 'note_highway', audioHash: H, hitWindowMs: 150, durationMs: 60000, generatorVersion: 't', notes, ...extra });
const tap = (lane, atMs) => ({ lane, atMs, type: 'tap', durationMs: 0 });

// The parts of the existing schema the migration builds on, reduced to what it uses.
const BASE = `
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql as $$ select null::uuid $$;
  create role anon; create role authenticated; create role service_role;
  create table public.piano_songs(id text primary key, revision uuid, metadata jsonb not null, visible boolean not null default true);
  create table public.admin_flag(on_ boolean);
  insert into public.admin_flag values (true);
  create or replace function public.is_game_admin() returns boolean language sql as $$ select on_ from public.admin_flag $$;
  create or replace function public.piano_chart_units(chart jsonb) returns int language sql immutable as $$
    select coalesce(sum(case when n->>'type' in ('hold','slide') then 1 + greatest(1, (n->>'durationMs')::int / 500) else 1 end), 0)::int
    from jsonb_array_elements(chart->'notes') n $$;
  insert into public.piano_songs values ('${H}', null, '{"durationMs":60000,"title":"Bài thử"}', true);
`;

test('Đêm Diễn migration runs and its functions work: save, publish, roll back, hide, score, ranking', async () => {
  const db = new PGlite();
  try {
    await db.exec(BASE);
    const migration = read('migrations/1.71.0-note-highway.sql');
    await db.exec(migration);
    await db.exec(migration); // re-runnable
    const one = async (sql, params) => (await db.query(sql, params)).rows[0];

    // Admin saves two versions (regression: "column reference id is ambiguous" in note_highway_save).
    const v1 = (await one('select public.note_highway_save($1, $2::jsonb, 40) r', [H, chart([tap(0, 1000), tap(1, 2000)])])).r;
    const v2 = (await one('select public.note_highway_save($1, $2::jsonb, 45) r', [H, chart([tap(0, 1000), tap(1, 2000), tap(2, 3000)])])).r;
    assert.deepEqual([v1.version, v2.version], [1, 2]);
    const row = await one('select scoring_opportunities, max_score, total_notes, status from note_highway_charts where chart_id = $1', [v2.chartId]);
    assert.deepEqual(row, { scoring_opportunities: 3, max_score: 300, total_notes: 3, status: 'draft' });

    // Bad charts are refused.
    await assert.rejects(db.query('select public.note_highway_save($1, $2::jsonb, 0)', [H, chart([tap(5, 1000)])]));
    await assert.rejects(db.query('select public.note_highway_save($1, $2::jsonb, 0)', [H, chart([tap(0, 1000)], { hitWindowMs: 200 })]));

    // Publish v2, then roll back to v1: one live version at a time.
    await db.query('select public.note_highway_publish($1)', [v2.chartId]);
    await db.query('select public.note_highway_publish($1)', [v1.chartId]);
    const states = (await db.query('select chart_version, status from note_highway_charts order by chart_version')).rows;
    assert.deepEqual(states.map((r) => r.status), ['published', 'archived']);

    // A finished song on the live chart: the server recomputes the score (Bad = 10, Bad keeps Full Combo).
    await db.query('select public.note_highway_score($1, $2, $3, 1, 0, 1, 0, 0, 2)', [v1.chartId, '00000000-0000-0000-0000-000000000001', 'Chim Cá']);
    const s = await one('select best_score, rank, accuracy::float, full_combo, all_perfect from note_highway_scores');
    assert.deepEqual(s, { best_score: 110, rank: 'C', accuracy: 55, full_combo: true, all_perfect: false });
    // Below 50% is D (C not reached).
    assert.equal((await one('select public.note_highway_rank(49.99) r')).r, 'D');
    // Counts that do not add up to the chart are refused; a score on a chart that is not live too.
    await assert.rejects(db.query('select public.note_highway_score($1, $2, $3, 5, 0, 0, 0, 0, 5)', [v1.chartId, '00000000-0000-0000-0000-000000000001', 'Chim Cá']));
    await assert.rejects(db.query('select public.note_highway_score($1, $2, $3, 3, 0, 0, 0, 0, 3)', [v2.chartId, '00000000-0000-0000-0000-000000000001', 'Chim Cá']));
    // A better run raises the best; a worse one never lowers it.
    await db.query('select public.note_highway_score($1, $2, $3, 2, 0, 0, 0, 0, 2)', [v1.chartId, '00000000-0000-0000-0000-000000000001', 'Chim Cá']);
    await db.query('select public.note_highway_score($1, $2, $3, 0, 0, 0, 2, 0, 0)', [v1.chartId, '00000000-0000-0000-0000-000000000001', 'Chim Cá']);
    assert.deepEqual(await one('select best_score, rank, all_perfect from note_highway_scores'), { best_score: 200, rank: 'S', all_perfect: true });

    // 1.71.3: S from 90%. A stored best at 92% (rank A under the old 95% rule) becomes S; scores stay.
    await db.exec("update note_highway_scores set accuracy = 92, rank = 'A'");
    const s90 = read('migrations/1.71.3-note-highway-rank-s90.sql');
    await db.exec(s90);
    await db.exec(s90);
    assert.deepEqual(await one('select rank, best_score from note_highway_scores'), { rank: 'S', best_score: 200 });
    assert.equal((await one('select public.note_highway_rank(89.99) r')).r, 'A');
    // 1.71.4 after it: D below 50%, stored bests re-ranked, D accepted by the table.
    await db.exec("update note_highway_scores set accuracy = 30, rank = 'C'");
    const d50 = read('migrations/1.71.4-note-highway-rank-d.sql');
    await db.exec(d50);
    await db.exec(d50);
    assert.equal((await one('select rank from note_highway_scores')).rank, 'D');
    await db.exec("update note_highway_scores set accuracy = 100, rank = 'S'");

    const ranking = (await db.query('select * from public.note_highway_ranking($1)', ['x'])).rows;
    assert.deepEqual(ranking.map((r) => [r.player_name, Number(r.score)]), [['Chim Cá', 200]]);

    // 1.71.5: fanchant hearts add 100 each to the score (not the accuracy); the combo may climb along held keys.
    const chant = read('migrations/1.71.5-note-highway-hold-combo-chant.sql');
    await db.exec(chant);
    await db.exec(chant);
    const P2 = '00000000-0000-0000-0000-000000000002';
    const score10 = 'select public.note_highway_score($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)';
    await db.query(score10, [v1.chartId, P2, 'Cá Bay', 2, 0, 0, 0, 0, 2, 2]);
    assert.deepEqual(await one('select best_score, accuracy::float, rank from note_highway_scores where player_id = $1', [P2]),
      { best_score: 400, accuracy: 100, rank: 'S' });
    await assert.rejects(db.query(score10, [v1.chartId, P2, 'Cá Bay', 2, 0, 0, 0, 0, 3, 0])); // no held keys: combo ≤ units
    await assert.rejects(db.query(score10, [v1.chartId, P2, 'Cá Bay', 1, 0, 0, 1, 0, 1, 2])); // more hearts than hits
    await assert.rejects(db.query(score10, [v1.chartId, P2, 'Cá Bay', 2, 0, 0, 0, 0, 2, 10])); // at most 9 hearts
    // A 1.5 s hold: 4 units (start + 3 checkpoints) and 10 combo ticks.
    const v3 = (await one('select public.note_highway_save($1, $2::jsonb, 40) r', [H, chart([{ lane: 0, atMs: 1000, type: 'hold', durationMs: 1500 }, tap(1, 3000)])])).r;
    await db.query('select public.note_highway_publish($1)', [v3.chartId]);
    await db.query(score10, [v3.chartId, P2, 'Cá Bay', 5, 0, 0, 0, 0, 15, 0]);
    await assert.rejects(db.query(score10, [v3.chartId, P2, 'Cá Bay', 5, 0, 0, 0, 0, 16, 0]));
    assert.equal((await one('select max_combo from note_highway_scores where chart_id = $1', [v3.chartId])).max_combo, 15);

    // 1.71.6: Fever doubles key points: a bonus bounded by the points hit, none before 25 hits.
    const fever = read('migrations/1.71.6-note-highway-fever.sql');
    await db.exec(fever);
    await db.exec(fever);
    const score11 = 'select public.note_highway_score($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)';
    const v4 = (await one('select public.note_highway_save($1, $2::jsonb, 40) r', [H, chart(Array.from({ length: 30 }, (_, i) => tap(i % 4, 1000 + i * 300)))])).r;
    await db.query('select public.note_highway_publish($1)', [v4.chartId]);
    const P3 = '00000000-0000-0000-0000-000000000003';
    await assert.rejects(db.query(score11, [v4.chartId, P3, 'Cá Lửa', 20, 0, 0, 10, 0, 20, 0, 100])); // under 25 hits
    await assert.rejects(db.query(score11, [v4.chartId, P3, 'Cá Lửa', 30, 0, 0, 0, 0, 30, 0, 3010])); // more than the points hit
    await assert.rejects(db.query(score11, [v4.chartId, P3, 'Cá Lửa', 30, 0, 0, 0, 0, 30, 0, 105])); // not a sum of key points
    await db.query(score11, [v4.chartId, P3, 'Cá Lửa', 30, 0, 0, 0, 0, 30, 0, 500]);
    assert.deepEqual(await one('select best_score, accuracy::float, rank from note_highway_scores where player_id = $1', [P3]),
      { best_score: 3500, accuracy: 100, rank: 'S' });

    // Hide the song: nothing is live any more.
    await db.query('select public.note_highway_unpublish($1)', [H]);
    assert.equal((await one("select count(*)::int n from note_highway_charts where status = 'published'")).n, 0);

    // Admin-only functions refuse non-admins.
    await db.exec('update public.admin_flag set on_ = false');
    await assert.rejects(db.query('select public.note_highway_save($1, $2::jsonb, 0)', [H, chart([tap(0, 1000)])]), /Admin required/);
    await assert.rejects(db.query('select public.note_highway_publish($1)', [v1.chartId]), /Admin required/);
  } finally {
    await db.close();
  }
});

test('noteHighway setting: migration 1.71.2 allows the key, keeps the others, reruns safely; Admin validates it', async () => {
  const db = new PGlite();
  try {
    await db.exec("create table public.game_settings(key text primary key, value jsonb not null, constraint valid_setting check (key in ('radio','terminology')))");
    await db.exec(`insert into public.game_settings values ('radio', '{}')`);
    const migration = read('migrations/1.71.2-note-highway-settings.sql');
    await db.exec(migration);
    await db.exec(migration);
    await db.exec(`insert into public.game_settings values ('noteHighway', '{"lockLandscape":true}'), ('terminology', '{}')`);
    assert.equal((await db.query('select count(*)::int n from public.game_settings')).rows[0].n, 3);
    await assert.rejects(db.exec(`insert into public.game_settings values ('nope', '{}')`));
  } finally {
    await db.close();
  }
  const { GAME_SETTING_KEYS } = await import('../src/models/gameSettingsSchema.js');
  assert.ok(GAME_SETTING_KEYS.includes('noteHighway'));
  assert.match(read('supabase.sql'), /'terminology','noteHighway'\)\)/);
  const { validateAdminSetting } = await import('../src/admin/schema/settingsSchema.js');
  const { DEFAULT_CONFIG } = await import('../src/models/defaultGameConfig.js');
  assert.deepEqual(DEFAULT_CONFIG.noteHighway, { lockLandscape: true }); // phones play sideways unless Admin turns it off
  assert.deepEqual(validateAdminSetting('noteHighway', { lockLandscape: false }), {});
  assert.ok(validateAdminSetting('noteHighway', { lockLandscape: 'yes' }).lockLandscape);
  assert.ok(validateAdminSetting('noteHighway', { lockLandscape: true, extra: 1 }).value);
});
