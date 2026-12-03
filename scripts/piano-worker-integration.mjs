import { PGlite } from '@electric-sql/pglite';
import {
  readdirSync,
  statSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
const db = new PGlite(),
  objects = new Map(),
  logs = [],
  tmp = mkdtempSync(join(tmpdir(), 'piano-integration-'));
const bulk = statSync(process.argv[2]).isDirectory(),
  files = bulk
    ? readdirSync(process.argv[2])
        .filter((f) => /\.mp3$/i.test(f))
        .map((f) => join(process.argv[2], f))
    : [process.argv[2]];
const query = async (sql, args = []) => (await db.query(sql, args)).rows;
async function route(req, res) {
  const chunks = [];
  for await (const x of req) chunks.push(x);
  const body = Buffer.concat(chunks);
  const path = req.url.split('?')[0],
    name = path.split('/').pop();
  if (path.includes('/storage/v1/object/')) {
    if (req.method === 'GET') {
      assert.ok(objects.has(name));
      return res.end(objects.get(name));
    }
    if (objects.has(name)) {
      res.statusCode = 409;
      return res.end('Duplicate');
    }
    objects.set(name, body);
    await query(
      "insert into storage.objects(bucket_id,name) values('piano-audio',$1)",
      [name],
    );
    return res.end('{}');
  }
  if (path === '/rest/v1/piano_config')
    return res.end(JSON.stringify(await query('select * from piano_config')));
  const p = JSON.parse(body),
    args = Object.values(p);
  const allowed = [
    'piano_manage',
    'piano_claim',
    'piano_step',
    'piano_publish',
    'piano_reject',
    'piano_reject_chart',
    'piano_publish_verses',
    'piano_reject_verses',
  ];
  assert.ok(allowed.includes(name));
  logs.push(name === 'piano_step' ? p.stage : name);
  const params = Object.keys(p).map((k, i) => k + '=> $' + (i + 1));
  const rows = await query(
    'select * from ' + name + '(' + params.join(',') + ')',
    args.map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : v)),
  );
  return res.end(
    JSON.stringify(name === 'piano_claim' ? rows : rows[0]?.[name] || null),
  );
}
const server = createServer((req, res) =>
  route(req, res).catch((e) => {
    res.statusCode = 400;
    res.end(e.message);
  }),
);
try {
  await db.exec(
    'create role anon;create role authenticated;create role service_role bypassrls;create schema storage;create table storage.buckets(id text primary key,name text,public boolean);create table storage.objects(bucket_id text,name text,metadata jsonb);create function is_game_admin() returns boolean language sql as $$select true$$;',
  );
  for (const m of ['1.70.24-piano', '1.70.25-piano-tile-scores', '1.70.26-piano-stars', '1.70.27-piano-sections', '1.70.28-piano-vocal-v2', '1.70.29-piano-chords', '1.70.30-piano-verses', '1.70.31-piano-verse-any-length', '1.70.32-piano-anti-spam'])
    await db.exec(readFileSync('migrations/' + m + '.sql', 'utf8'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const env = {
    ...process.env,
    SUPABASE_URL: 'http://127.0.0.1:' + server.address().port,
    SUPABASE_SERVICE_ROLE_KEY: 'local-test',
    SUPABASE_ANON_KEY: 'local-test',
    PIANO_ADMIN_TOKEN: 'local-test',
  };
  files.forEach((file, i) =>
    copyFileSync(
      resolve(file),
      join(tmp, bulk ? file.split(/[\/]/).at(-1) : 'sample.mp3'),
    ),
  );
  const run = promisify(execFile);
  await run(process.execPath, ['audio-worker/seed.mjs', tmp], { env });
  await run(process.execPath, ['audio-worker/seed.mjs', tmp], { env });
  const [{ count }] = await query('select count(*)::int count from piano_jobs');
  for (let i = 0; i < count; i++) {
    const { stdout } = await run(process.execPath, ['audio-worker/index.mjs', '--once'], {
      env,
      timeout: 900000,
    });
    assert.match(stdout, /✓ đã xuất bản|⚠ cần Admin rà soát/, 'the worker reports each song');
    if (process.env.PIANO_INT_LOG) process.stdout.write(stdout);
  }
  const jobs = await query('select state,attempts,report from piano_jobs');
  assert.equal(jobs.length, count);
  assert.ok(jobs.every((j) => j.state === 'published' && j.report.passed), JSON.stringify(jobs.map((j) => [j.state, j.attempts, j.error, j.report?.reasons, j.report?.errors])));
  if (process.env.PIANO_INT_DEBUG) console.log(logs);
  const [song] = await query('select metadata from piano_songs');
  const charts = await query(
    "select difficulty,jsonb_array_length(chart->'notes') as notes from piano_beatmaps order by notes",
  );
  assert.equal(charts.length, 2 * count, 'Star + Crown per song');
  assert.deepEqual([...new Set(charts.map((c) => c.difficulty))].sort(), ['crown', 'star']);
  assert.ok(jobs.every((j) => j.report.star.stats.notes > 0 && j.report.crown.stats.notes > 0));
  assert.ok(logs.includes('validating'));
  assert.equal(song.metadata.mode, 'verses');
  assert.equal(song.metadata.verses.length, 2);
  // Verse 1 score: recomputed on the server from the judgement counts.
  const [star] = await query("select b.song_id,b.revision,b.chart from piano_beatmaps b join piano_songs s on s.id=b.song_id and s.revision=b.revision where difficulty='star' limit 1");
  const units = (await query('select piano_chart_units($1) u', [star.chart]))[0].u;
  const submit = (p, miss) => query("select piano_verse_score($1,$2,1,$3,'00000000-0000-4000-8000-0000000000aa','Piano',$4,0,0,$5,0,1)", [star.song_id, star.revision, star.chart.revision, p, miss]);
  await submit(units, 0);
  await assert.rejects(submit(units + 1, 0), /Invalid result/);
  const [row] = await query('select tier,accuracy from piano_verse_scores');
  assert.deepEqual([row.tier, Number(row.accuracy)], [3, 100]);
  if (bulk) {
    const rows = await query(
      'select j.id,filename,state,attempts,revision,report from piano_jobs j join piano_songs s on s.id=j.id order by filename',
    );
    writeFileSync(
      'reports/local-publication.json',
      JSON.stringify(rows, null, 2),
    );
  } else
    writeFileSync(
      'reports/worker-integration.json',
      JSON.stringify(
        {
          environment:
            'Local HTTP adapter + PGlite; real MP3, vocal separation and Node worker',
          title: song.metadata.title,
          jobs: jobs.length,
          state: jobs[0].state,
          charts,
          logs,
        },
        null,
        2,
      ),
    );
} finally {
  server.close();
  await db.close();
  rmSync(tmp, { recursive: true, force: true });
}
