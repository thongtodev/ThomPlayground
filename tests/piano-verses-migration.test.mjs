import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { chartUnits, finalizeChart, validateChart } from '../audio-worker/chart.mjs';
import { generatePack } from '../audio-worker/verse.mjs';
import { analysisFixture, verseChart } from './pianoFixtures.mjs';

const sql = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const H = 'e'.repeat(64);
const fails = (p, re) => assert.rejects(p, re);

async function database() {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
    create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid,name text,bucket_id text,metadata jsonb);alter table storage.objects enable row level security;
    create schema realtime;create table realtime.messages(extension text);alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql as $$select ''::text$$;create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$select$$;`);
  await db.exec(sql('supabase.sql'));
  for (const f of ['1.70.24-piano', '1.70.25-piano-tile-scores', '1.70.26-piano-stars', '1.70.27-piano-sections', '1.70.28-piano-vocal-v2', '1.70.29-piano-chords'])
    await db.exec(sql('migrations/' + f + '.sql'));
  return db;
}

test('piano verses migration: old records deleted, worker publishes Star + Crown, Admin drafts, scores recomputed on the server', async () => {
  const db = await database();
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  try {
    // A song of the whole-song era, with sections, a manual edit and a score.
    const O = 'b'.repeat(64),
      oldRev = '00000000-0000-4000-8000-000000000001';
    await db.query(`insert into piano_jobs(id,filename,overrides) values ($1,'old.mp3','{"sections":[{"name":"V","startMs":0,"endMs":5000}]}')`, [O]);
    await db.query(`insert into piano_songs(id,revision,metadata,visible,manual) values ($1,$2,'{"mode":"full-vocal","title":"Old","sections":[{"name":"V","startMs":0,"endMs":5000}]}',true,true)`, [O, oldRev]);
    await db.query(`insert into piano_beatmaps values ($1,$2,'vocal','{}')`, [O, oldRev]);
    await db.query(`insert into piano_star_scores(song_id,revision,difficulty,stage_key,player_id,player_name,score,accuracy,combo) values ($1,$2,'vocal','vocal',gen_random_uuid(),'Bé',100,1,1)`, [O, oldRev]);

    const verses = sql('migrations/1.70.30-piano-verses.sql');
    await db.exec(verses);
    await db.exec(verses); // re-runnable
    const anyLength = sql('migrations/1.70.31-piano-verse-any-length.sql');
    await db.exec(anyLength);
    await db.exec(anyLength);
    await db.exec('create or replace function public.is_game_admin() returns boolean language sql stable as $$select true$$;');
    assert.equal((await one('select count(*)::int c from piano_star_scores')).c, 0, 'old Piano scores are deleted');
    const old = await one('select * from piano_songs where id=$1', [O]);
    assert.deepEqual([old.manual, 'sections' in old.metadata], [false, false]);
    assert.equal((await one('select overrides from piano_jobs where id=$1', [O])).overrides.sections, undefined);
    await fails(db.query("select piano_save_sections($1,$2,'[]','[]')", [O, oldRev]), /does not exist/);

    // SQL and JS checks agree on generated charts.
    const analysis = { ...analysisFixture(H) };
    const { pack, quality } = generatePack(analysis);
    assert.equal(quality.passed, true);
    const dur = analysis.durationMs;
    for (const [c, lvl] of [
      [pack.star, 'star'],
      [pack.crown, 'crown'],
    ]) {
      assert.equal((await one('select piano_verse_chart_ok($1,$2,$3,$4) ok', [H, c, dur, lvl])).ok, true, lvl);
      assert.equal((await one('select piano_chart_units($1) u', [c])).u, chartUnits(c.notes));
    }
    assert.equal((await one('select piano_verse_chart_ok($1,$2,$3,$4) ok', [H, pack.star, dur, 'crown'])).ok, false, 'a Star chart is not a Crown chart');
    const fixture = (level, notes) => ({ ...verseChart(level, notes), songId: H, audioHash: H, durationMs: dur });
    const okBoth = async (c) => [(await one('select piano_verse_chart_ok($1,$2,$3,$4) ok', [H, c, dur, c.difficulty])).ok, validateChart(c).passed];
    // Structural rules shared with the JS validator.
    const cases = [
      fixture('crown', [{ lane: 0, atMs: 52000, type: 'hold', durationMs: 1200 }, { lane: 3, atMs: 52500, type: 'tap', durationMs: 0 }]), // Hold + Tap
      fixture('star', [{ lane: 0, atMs: 12000, type: 'hold', durationMs: 1200 }, { lane: 3, atMs: 12500, type: 'tap', durationMs: 0 }]), // not on Star
      fixture('crown', [0, 1, 3].map((lane) => ({ lane, atMs: 52000, type: 'tap', durationMs: 0 }))), // Triple
      fixture('star', [0, 1, 3].map((lane) => ({ lane, atMs: 12000, type: 'tap', durationMs: 0 }))), // Triple on Star
      fixture('crown', [{ lane: 0, atMs: 52000, type: 'slide', durationMs: 800, toLane: 2 }, { lane: 1, atMs: 52900, type: 'tap', durationMs: 0 }]), // slide path busy
      fixture('crown', [{ lane: 0, atMs: 52000, type: 'slide', durationMs: 800, toLane: 2 }, { lane: 3, atMs: 53000, type: 'rapid', durationMs: 0 }]),
      fixture('star', [{ lane: 0, atMs: 9000, type: 'tap', durationMs: 0 }]), // outside the segment
    ];
    // Any verse length: a 1-second Star verse is accepted by SQL and JS alike.
    cases.push({ ...fixture('star', [{ lane: 0, atMs: 12000, type: 'tap', durationMs: 0 }]), startMs: 11800, endMs: 12800 });
    assert.deepEqual(await okBoth(cases.at(-1)), [true, true], 'a 1-second verse is valid');
    for (const c of cases) {
      const [s, j] = await okBoth(c);
      assert.equal(s, j, JSON.stringify(c.notes) + ' sql ' + s + ' js ' + j);
    }

    // Worker: queue → claim → validating → publish Star + Crown with the analysis.
    await db.query("insert into storage.objects(name,bucket_id) values ($1,'piano-audio')", [H + '.mp3']);
    await db.query("select piano_manage($1,'queue','Cây bàng.mp3')", [H]);
    const claim = async () => {
      await db.query("update piano_jobs set state='cancelled' where id<>$1 and state='queued'", [H]);
      const job = await one('select * from piano_claim()');
      await db.query("select piano_step($1,$2,'validating')", [H, job.lease]);
      return job.lease;
    };
    const meta = { mode: 'verses', id: H, title: 'Cây bàng', artist: 'JGKiD', album: '', durationMs: dur, generatorVersion: pack.star.generatorVersion };
    let t = await claim();
    const overlap = [pack.star, { ...pack.crown, startMs: pack.star.endMs - 1000 }];
    await fails(db.query('select piano_publish_verses($1,$2,$3,$4,$5,$6)', [H, t, meta, JSON.stringify(overlap), { passed: true }, analysis]), /Invalid report/);
    await fails(db.query('select piano_publish_verses($1,$2,$3,$4,$5,$6)', [H, t, meta, JSON.stringify([pack.crown, pack.star]), { passed: true }, analysis]), /Invalid report/);
    await db.query('select piano_publish_verses($1,$2,$3,$4,$5,$6)', [H, t, meta, JSON.stringify([pack.star, pack.crown]), { passed: true }, analysis]);
    let song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.visible, song.manual, song.metadata.mode], [t, true, false, 'verses']);
    assert.deepEqual(song.metadata.verses, pack.verses);
    assert.equal((await one('select count(*)::int c from piano_beatmaps where song_id=$1 and revision=$2', [H, t])).c, 2);
    assert.equal((await one('select analysis from piano_jobs where id=$1', [H])).analysis.onsets.length, analysis.onsets.length);

    // Scores: the server recomputes points and tiers; a best never goes down.
    const player = '00000000-0000-4000-8000-0000000000aa';
    const units = chartUnits(pack.star.notes);
    const submit = (v, cr, p, g, b, miss, wrong, combo) =>
      db.query('select piano_verse_score($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [H, song.revision, v, cr, player, 'Chim cá', p, g, b, miss, wrong, combo]);
    await fails(submit(1, pack.star.revision, units + 1, 0, 0, 0, 0, 1), /Invalid result/); // more units than the chart
    await fails(submit(1, 'r-wrong', units, 0, 0, 0, 0, 1), /Invalid result/); // other chart version
    await submit(1, pack.star.revision, units - 2, 0, 0, 2, 0, 10);
    let row = await one('select * from piano_verse_scores where verse=1');
    assert.equal(row.score, (units - 2) * 100);
    assert.equal(row.tier, (units - 2) / units >= 0.9 ? 3 : 2);
    assert.equal(row.full_combo, false);
    await submit(1, pack.star.revision, Math.floor(units / 2), 0, 0, units - Math.floor(units / 2), 4, 20); // lower score, higher combo
    row = await one('select * from piano_verse_scores where verse=1');
    assert.deepEqual([row.score, row.combo, row.miss], [(units - 2) * 100, 20, 2], 'best score and its counts kept, combo improved');
    await submit(1, pack.star.revision, units, 0, 0, 0, 0, units);
    row = await one('select * from piano_verse_scores where verse=1');
    assert.deepEqual([row.tier, row.full_combo, row.all_perfect, Number(row.accuracy)], [3, true, true, 100]);
    // Crown: 3 crowns only for a nearly clean run.
    const cu = chartUnits(pack.crown.notes);
    await submit(2, pack.crown.revision, cu - 1, 0, 0, 1, Math.ceil(cu * 0.01), 5);
    assert.equal((await one('select tier from piano_verse_scores where verse=2')).tier, 2);
    await submit(2, pack.crown.revision, cu, 0, 0, 0, 0, cu);
    assert.equal((await one('select tier from piano_verse_scores where verse=2')).tier, 3);
    assert.equal((await db.query('select * from piano_verse_ranking($1)', [player])).rows[0].score, String(units * 100 + cu * 100));

    // 1.70.32: Bad is worth 10 and breaks the combo (no Full Combo); saved scores are recomputed.
    const other = '00000000-0000-4000-8000-0000000000bb';
    const submitAs = (who, p, g, b, miss, wrong, combo) =>
      db.query('select piano_verse_score($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [H, song.revision, 1, pack.star.revision, who, 'Cò', p, g, b, miss, wrong, combo]);
    await submitAs(other, units - 4, 0, 4, 0, 0, 10);
    assert.equal((await one('select score from piano_verse_scores where player_id=$1', [other])).score, (units - 4) * 100 + 4 * 30, 'old rule');
    const antiSpam = sql('migrations/1.70.32-piano-anti-spam.sql');
    await db.exec(antiSpam);
    await db.exec(antiSpam); // re-runnable
    row = await one('select * from piano_verse_scores where player_id=$1', [other]);
    assert.deepEqual([row.score, Number(row.accuracy), row.full_combo], [(units - 4) * 100 + 40, Math.round((((units - 4) * 100 + 40) / units) * 100) / 100, false]);
    assert.equal((await one('select score from piano_verse_scores where player_id=$1 and verse=1', [player])).score, units * 100, 'clean runs unchanged');
    const third = '00000000-0000-4000-8000-0000000000cc';
    await submitAs(third, units - 1, 0, 1, 0, 0, units - 1);
    row = await one('select * from piano_verse_scores where player_id=$1', [third]);
    assert.deepEqual([row.score, row.full_combo], [(units - 1) * 100 + 10, false]);

    // Admin: save both charts as a draft (moved Crown segment), then publish.
    const [, v2] = pack.verses;
    const moved = generatePack(analysis, [pack.verses[0], [v2[0] + 4000, v2[1]]]).pack;
    await fails(db.query('select piano_save_verses($1,$2,$3)', [H, '00000000-0000-4000-8000-000000000009', JSON.stringify([moved.star, moved.crown])]), /phiên khác/);
    const broken = finalizeChart({ ...moved.crown, notes: [...moved.crown.notes, { lane: 0, atMs: moved.crown.endMs + 10, durationMs: 0, type: 'tap' }] });
    await fails(db.query('select piano_save_verses($1,$2,$3)', [H, song.revision, JSON.stringify([moved.star, broken])]), /chưa đạt/);
    const d = (await one('select piano_save_verses($1,$2,$3) r', [H, song.revision, JSON.stringify([moved.star, moved.crown])])).r;
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.draft_revision], [t, d], 'the served pack stays until Publish');
    assert.deepEqual((await one('select overrides from piano_jobs where id=$1', [H])).overrides.verses, moved.verses);
    await db.query('select piano_publish_draft($1,$2)', [H, d]);
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.draft_revision, song.manual], [d, null, true]);
    assert.deepEqual(song.metadata.verses, moved.verses);
    assert.equal((await one("select chart from piano_beatmaps where revision=$1 and difficulty='crown'", [d])).chart.source, 'admin');

    // Re-generation of an edited song becomes a draft; the edited pack keeps serving.
    await db.query("select piano_manage($1,'retry','')", [H]);
    t = await claim();
    await db.query('select piano_publish_verses($1,$2,$3,$4,$5,$6)', [H, t, meta, JSON.stringify([pack.star, pack.crown]), { passed: true }, analysis]);
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.draft_revision], [d, t]);

    // A recording with no usable vocals: kept for review, hidden.
    const W = 'f'.repeat(64);
    await db.query("insert into storage.objects(name,bucket_id) values ($1,'piano-audio')", [W + '.mp3']);
    await db.query("select piano_manage($1,'queue','instrumental.mp3')", [W]);
    const job = await one('select * from piano_claim()');
    await db.query('select piano_reject_verses($1,$2,$3,$4,$5,$6)', [W, job.lease, { ...meta, id: W }, '[]', { passed: false, reasons: ['Tín hiệu giọng hát quá yếu'] }, { phrases: [] }]);
    const review = await one('select * from piano_songs where id=$1', [W]);
    assert.deepEqual([review.visible, review.review], [false, ['Tín hiệu giọng hát quá yếu']]);
    assert.equal((await one('select state from piano_jobs where id=$1', [W])).state, 'failed');
  } finally {
    await db.close();
  }
});
