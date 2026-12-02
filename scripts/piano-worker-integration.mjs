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
  for (const m of ['1.70.24-piano', '1.70.25-piano-tile-scores', '1.70.26-piano-stars', '1.70.27-piano-sections', '1.70.28-piano-vocal-v2'])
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
  for (let i = 0; i < count; i++)
    await run(process.execPath, ['audio-worker/index.mjs', '--once'], {
      env,
      timeout: 900000,
    });
  const jobs = await query('select state,attempts,report from piano_jobs');
  assert.equal(jobs.length, count);
  assert.ok(jobs.every((j) => j.state === 'published' && j.report.passed));
  const [song] = await query('select metadata from piano_songs');
  const charts = await query(
    "select difficulty,jsonb_array_length(chart->'notes') as notes from piano_beatmaps order by notes",
  );
  assert.equal(charts.length, count);
  assert.ok(charts.every(c=>c.difficulty==='vocal'));
  assert.ok(jobs.every(j=>j.report.stats.notes>0));
  assert.ok(logs.includes('validating'));
  const [master]=await query("select song_id,revision,chart from piano_beatmaps limit 1");
  assert.equal(master.chart.startMs,0);
  const n=master.chart.notes[0];
  const parts=[{name:'Verse 1',startMs:n.atMs,endMs:n.atMs+100}];
  await query('select piano_save_sections($1,$2,$3,$4)',[master.song_id,master.revision,JSON.stringify(parts),'[]']);
  await assert.rejects(query('select piano_save_sections($1,$2,$3,$4)',[master.song_id,master.revision,'[]','[]']));
  const key='part-'+n.atMs+'-'+(n.atMs+100);
  await query("select piano_star_score($1,$2,$3,$2,'Piano',1,0,0,0,1)",[master.song_id,master.revision,key]);
  await assert.rejects(query("select piano_star_score($1,$2,$3,$2,'Piano',2,0,0,0,1)",[master.song_id,master.revision,key]));
  assert.equal((await query("select stage_key from piano_star_scores"))[0].stage_key,key);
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
