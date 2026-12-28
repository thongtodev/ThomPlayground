// Thơm Station · hourly YouTube view counts (run by .github/workflows/station-youtube.yml).
// Every hour: pinned YouTube songs. Once a day (00:00 Vietnam time): every song with a YouTube link,
// so the song list can show views without storing 162 rows an hour.
// Needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and YOUTUBE_API_KEY. The keys never reach the browser.
import {readFileSync} from 'node:fs';
import {youtubeId} from '../src/station/youtubeId.js';

const {SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, YOUTUBE_API_KEY} = process.env;
const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'YOUTUBE_API_KEY'].filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing ${missing.join(', ')}`);
  process.exit(1);
}

const base = SUPABASE_URL.replace(/\/+$/, '');
const headers = {apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`};

const tracks = JSON.parse(readFileSync(new URL('../src/station/catalog.json', import.meta.url), 'utf8'));
const videoOf = new Map();
for (const track of tracks) {
  const link = (track.links || []).find((item) => youtubeId(item.url));
  if (link) videoOf.set(track.id, youtubeId(link.url));
}

const now = new Date();
now.setUTCMinutes(0, 0, 0); // one row per hour, so a re-run does not duplicate
const daily = now.getUTCHours() === 17; // 00:00 in Vietnam

const focusResponse = await fetch(`${base}/rest/v1/station_focus?select=track_id&platform=eq.youtube`, {headers});
if (!focusResponse.ok) throw new Error(`station_focus: HTTP ${focusResponse.status} ${await focusResponse.text()}`);
const pinned = new Set((await focusResponse.json()).map((row) => row.track_id));
const wanted = [...videoOf.keys()].filter((id) => daily || pinned.has(id));
if (!wanted.length) {
  console.log('No pinned YouTube songs this hour.');
  process.exit(0);
}

const rows = [];
for (let i = 0; i < wanted.length; i += 50) {
  const batch = wanted.slice(i, i + 50);
  const ids = batch.map((id) => videoOf.get(id)).join(',');
  const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${ids}&key=${YOUTUBE_API_KEY}`);
  if (!response.ok) throw new Error(`YouTube: HTTP ${response.status} ${await response.text()}`);
  const views = new Map((await response.json()).items.map((item) => [item.id, Number(item.statistics.viewCount)]));
  for (const trackId of batch) {
    const count = views.get(videoOf.get(trackId));
    if (Number.isFinite(count)) rows.push({track_id: trackId, platform: 'youtube', counted_at: now.toISOString(), count, source: 'auto'});
  }
}

const save = await fetch(`${base}/rest/v1/station_counts`, {
  method: 'POST',
  headers: {...headers, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal'},
  body: JSON.stringify(rows),
});
if (!save.ok) throw new Error(`station_counts: HTTP ${save.status} ${await save.text()}`);
console.log(`Saved ${rows.length} YouTube counts${daily ? ' (daily run: every song)' : ''}.`);
