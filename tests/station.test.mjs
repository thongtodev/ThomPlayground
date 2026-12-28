import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const tracks=JSON.parse(read('src/station/catalog.json'));

test('Station catalog has every track with a category and only https links', ()=>{
 assert.ok(tracks.length>=160,'the shelf lost records');
 const titleKey=track=>`${track.category}|${track.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()}|${track.year}`;
 assert.equal(new Set(tracks.map(titleKey)).size,tracks.length,'same song twice in one category and year');
 const categories=new Set(['dsp','dalab','underground','soundcloud']);
 const ids=new Set();
 for(const track of tracks){
  assert.ok(categories.has(track.category),`${track.id}: unknown category`);
  assert.ok(!ids.has(track.id),`${track.id}: duplicate id`);
  ids.add(track.id);
  assert.ok(track.title&&track.artist,`${track.id}: missing title or artist`);
  for(const link of track.links){
   assert.match(link.url,/^https:\/\//,`${track.id}: ${link.url}`);
   assert.doesNotMatch(link.url,/[?&](list|start_radio|autoplay_ok)=/,`${track.id}: link opens a mix or autoplay`);
   if(/open\.spotify\.com\/search\//.test(link.url))assert.equal(link.label,'Tìm trên Spotify',`${track.id}: a search page must say so`);
  }
  if(track.primary)assert.match(track.primary,/^https:\/\//);
 }
});

test('Station only links out: no audio, embeds or uploads (copyright)', ()=>{
 const source=read('src/station/StationApp.jsx')+read('src/station/stationCatalog.js')+read('station/index.html');
 assert.doesNotMatch(source,/<audio|<video|<iframe|new Audio\(|AudioContext|supabase/i);
 assert.match(source,/target="_blank" rel="noopener noreferrer"/);
});

test('Station numbers are real: only read from Supabase, demo data stays in development', ()=>{
 const stats=read('src/station/stationStats.js');
 assert.doesNotMatch(stats,/<audio|<video|<iframe|new Audio\(|AudioContext|storage\/v1/i,'stats must not touch audio or storage');
 assert.doesNotMatch(stats,/method:\s*'(POST|PATCH|DELETE)'/,'visitors never write counts');
 assert.match(stats,/import\.meta\.env\?\.DEV&&/,'demo numbers only in development');
 assert.doesNotMatch(read('scripts/station-youtube.mjs'),/VITE_/,'the hourly job keys never reach the browser');
});

test('Station is its own page, built and routed beside the Playground', ()=>{
 assert.match(read('vite.config.js'),/station:\s*resolve\('station\/index\.html'\)/);
 const rewrites=JSON.parse(read('vercel.json')).rewrites.map(rule=>rule.source);
 assert.ok(rewrites.indexOf('/station/(.*)')<rewrites.indexOf('/(.*)'),'Station rewrite must come before the Playground catch-all');
 assert.doesNotMatch(read('src/station/main.jsx'),/['"]\.\.\/(?:styles\.css|App\.jsx)['"]/,'Station must not load the Playground notebook');
});

test('Station gains need a real earlier count', async ()=>{
 const {youtubeId}=await import('../src/station/youtubeId.js');
 assert.equal(youtubeId('https://www.youtube.com/watch?v=sVsltfVZUSY'),'sVsltfVZUSY');
 assert.equal(youtubeId('https://youtu.be/f1gQjTr-AGw'),'f1gQjTr-AGw');
 assert.equal(youtubeId('https://open.spotify.com/track/x'),null);
});
