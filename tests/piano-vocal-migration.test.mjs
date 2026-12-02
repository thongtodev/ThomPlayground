import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { finalizeChart, GENERATOR_VERSION } from '../audio-worker/chart.mjs';

const sql = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const H = 'e'.repeat(64);
const chart = (notes, extra = {}) =>
  finalizeChart({
    schemaVersion: 3,
    generatorVersion: GENERATOR_VERSION,
    songId: H,
    audioHash: H,
    difficulty: 'vocal',
    durationMs: 30000,
    startMs: 0,
    endMs: 30000,
    approachMs: 2000,
    hitWindowMs: 150,
    bpm: 100,
    beats: [],
    vocals: [[5000, 20000]],
    phrases: [[5000, 20000]],
    notes,
    source: 'generator',
    ...extra,
  });
const notes = [
  { lane: 0, atMs: 5000, durationMs: 0 },
  { lane: 1, atMs: 5600, durationMs: 0 },
  { lane: 2, atMs: 6200, durationMs: 900 },
  { lane: 1, atMs: 12000, durationMs: 0 },
];
const fails = async (p, re) => {
  await assert.rejects(p, re);
};

test('piano vocal-v2 migration: worker publish, Admin edit with conflicts, drafts after regeneration, review songs stay hidden', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
      create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid,name text,bucket_id text,metadata jsonb);alter table storage.objects enable row level security;
      create schema realtime;create table realtime.messages(extension text);alter table realtime.messages enable row level security;
      create function realtime.topic() returns text language sql as $$select ''::text$$;create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$select$$;`);
    await db.exec(sql('supabase.sql'));
    for (const f of ['1.70.24-piano.sql', '1.70.25-piano-tile-scores.sql', '1.70.26-piano-stars.sql', '1.70.27-piano-sections.sql'])
      await db.exec(sql('migrations/' + f));
    const v2 = sql('migrations/1.70.28-piano-vocal-v2.sql');
    await db.exec(v2);
    await db.exec(v2); // re-runnable
    await db.exec('create or replace function public.is_game_admin() returns boolean language sql stable as $$select true$$;');
    const one = async (q, p) => (await db.query(q, p)).rows[0];

    // Worker: queue → claim → validating → publish.
    await db.query("insert into storage.objects(name,bucket_id) values ($1,'piano-audio')", [H + '.mp3']);
    await db.query("select piano_manage($1,'queue','Cây bàng.mp3')", [H]);
    await db.exec(`update piano_jobs set rights='allowed'`);
    const claim = async () => {
      const job = await one('select * from piano_claim()');
      await db.query("select piano_step($1,$2,'validating')", [H, job.lease]);
      return job.lease;
    };
    const meta = { mode: 'full-vocal', id: H, title: 'Cây bàng', artist: 'JGKiD', album: '', durationMs: 30000, generatorVersion: GENERATOR_VERSION };
    let t = await claim();
    const bad = chart(notes.map((n, i) => (i === 1 ? { ...n, atMs: 5100 } : n)));
    await fails(db.query('select piano_publish($1,$2,$3,$4,$5)', [H, t, meta, JSON.stringify([bad]), { passed: true }]), /Invalid report/);
    await fails(
      db.query('select piano_publish($1,$2,$3,$4,$5)', [H, t, meta, JSON.stringify([chart(notes, { generatorVersion: 'old-1' })]), { passed: true }]),
      /Invalid report/,
    );
    await db.query('select piano_publish($1,$2,$3,$4,$5)', [H, t, meta, JSON.stringify([chart(notes)]), { passed: true }]);
    let song = await one('select * from piano_songs where id=$1', [H]);
    assert.equal(song.revision, t);
    assert.equal(song.visible, true);
    assert.equal(song.manual, false);

    // Admin: metadata with optimistic concurrency.
    await db.query('select piano_admin_meta($1,$2,$3,null)', [H, song.updated_at, { title: 'Cây Bàng' }]);
    await fails(db.query('select piano_admin_meta($1,$2,$3,null)', [H, song.updated_at, { title: 'Khác' }]), /phiên khác/);
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.equal(song.metadata.title, 'Cây Bàng');
    await fails(db.query('select piano_admin_meta($1,$2,$3,null)', [H, song.updated_at, { cover: 'x' }]), /không hợp lệ/);

    // Admin: sections, then an edited beatmap becomes a new revision.
    await db.query('select piano_save_sections($1,$2,$3,$4)', [H, song.revision, JSON.stringify([{ name: 'Verse 1', startMs: 5000, endMs: 7000 }]), '[]']);
    const edited = chart(notes.map((n, i) => (i === 3 ? { ...n, lane: 3, atMs: 12040 } : n)));
    const r1 = (await one('select piano_save_chart($1,$2,$3) r', [H, song.revision, edited])).r;
    await fails(db.query('select piano_save_chart($1,$2,$3)', [H, song.revision, edited]), /phiên khác/); // stale base
    await fails(db.query('select piano_save_chart($1,$2,$3)', [H, r1, bad]), /chưa đạt/);
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.manual, song.metadata.sections.length], [r1, true, 1]);
    assert.equal((await one('select chart from piano_beatmaps where revision=$1', [r1])).chart.source, 'admin');

    // Regenerating a manually edited song creates a draft; the edited map keeps serving.
    await db.query("select piano_manage($1,'retry','')", [H]);
    t = await claim();
    await db.query('select piano_publish($1,$2,$3,$4,$5)', [H, t, meta, JSON.stringify([chart(notes)]), { passed: true }]);
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.draft_revision, song.metadata.title], [r1, t, 'Cây Bàng']);
    await fails(db.query('select piano_publish_draft($1,$2)', [H, r1]), /nháp/);
    await db.query('select piano_publish_draft($1,$2)', [H, t]);
    song = await one('select * from piano_songs where id=$1', [H]);
    assert.deepEqual([song.revision, song.draft_revision, song.manual], [t, null, false]);

    // A recording with weak vocals: stored for review, hidden, and cannot be shown.
    const W = 'f'.repeat(64);
    await db.query("insert into storage.objects(name,bucket_id) values ($1,'piano-audio')", [W + '.mp3']);
    await db.query("select piano_manage($1,'queue','instrumental.mp3')", [W]);
    await db.exec(`update piano_jobs set rights='allowed' where id='${W}'`);
    const job = await one('select * from piano_claim()');
    const weak = { ...chart([], { songId: W, audioHash: W }), notes: [] };
    await db.query('select piano_reject_chart($1,$2,$3,$4,$5)', [W, job.lease, { ...meta, id: W }, JSON.stringify([weak]), { passed: false, reasons: ['Tín hiệu giọng hát quá yếu'] }]);
    const review = await one('select * from piano_songs where id=$1', [W]);
    assert.equal(review.visible, false);
    assert.deepEqual(review.review, ['Tín hiệu giọng hát quá yếu']);
    await fails(db.query('select piano_admin_meta($1,$2,$3,true)', [W, review.updated_at, {}]), /rà soát/);
    await db.query("select piano_manage($1,'show','')", [W]);
    assert.equal((await one('select visible from piano_songs where id=$1', [W])).visible, false);
    const listed = (await db.query('select * from piano_admin_songs()')).rows;
    assert.deepEqual(listed.map((r) => r.id).sort(), [H, W]);
  } finally {
    await db.close();
  }
});
