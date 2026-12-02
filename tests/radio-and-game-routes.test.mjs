import test from 'node:test';
import assert from 'node:assert/strict';
import { readFeatureSource as readFileSync } from './sourceHelpers.mjs';

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const redirects = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8');
const youtube = readFileSync(new URL('../src/core/validation/youtube.js', import.meta.url), 'utf8');
import {youtubeEmbed} from '../src/core/validation/youtube.js';

test('YouTube playlist iframe mounts immediately and requests muted autoplay', () => {
  const start = app.indexOf('function RadioPlayer');
  const end = app.indexOf('\nexport default', start);
  const radio = app.slice(start, end);
  assert.match(radio, /url\.searchParams\.set\('autoplay','1'\)/);
  assert.match(radio, /url\.searchParams\.set\('mute','1'\)/);
  assert.match(radio, /url\.searchParams\.set\('playsinline','1'\)/);
  assert.match(radio, /url\.searchParams\.set\('enablejsapi','1'\)/);
  assert.match(radio, /<iframe ref=\{iframeRef\}[^>]*src=\{playerUrl\}/);
  assert.doesNotMatch(radio, /\{open&&<div className="radio-video"/);
  assert.match(radio, /allow="autoplay; encrypted-media; picture-in-picture"/);
});

test('YouTube playlist parser accepts playlist links including short-domain URLs', () => {
  assert.match(youtube, /const list=u\.searchParams\.get\('list'\)/);
  assert.match(youtube, /if\(host==='youtu\.be'\)\{const list=u\.searchParams\.get\('list'\)/);
  assert.match(youtube, /embed\/videoseries\?list=/);
  assert.equal(youtubeEmbed('https://youtu.be/dQw4w9WgXcQ?list=PLabcdefghij1234'),'https://www.youtube-nocookie.com/embed/videoseries?list=PLabcdefghij1234');
});

test('Radio enables sound on first user interaction and has a manual volume control', () => {
  const start = app.indexOf('function RadioPlayer');
  const end = app.indexOf('\nexport default', start);
  const radio = app.slice(start, end);
  assert.match(radio, /window\.addEventListener\('pointerdown',unlock/);
  assert.match(radio, /window\.addEventListener\('keydown',unlock/);
  assert.match(radio, /command\('unMute'\);command\('playVideo'\)/);
  assert.match(radio, /className="radio-volume" onClick=\{toggleAudio\}/);
  assert.match(radio, /Tự phát · Chạm để bật tiếng/);
});

test('each mini-game has a direct URL and survives a page reload', () => {
  const model=readFileSync(new URL('../src/app/router/routeModel.js',import.meta.url),'utf8');
  const router=readFileSync(new URL('../src/app/router/useAppRouter.js',import.meta.url),'utf8');
  assert.match(model,/decodeURIComponent\(value\)/);
  assert.match(model,/allowedGameIds\.has\(gameId\)/);
  assert.match(model,/\/games\/\$\{encodeURIComponent\(gameId\)\}/);
  assert.match(router,/useState\(\(\)=>parseLocation\(window\.location\)\)/);
  assert.match(router,/commitNavigation\(window,path,\{replace\}\)/);
  assert.match(router,/window\.addEventListener\('popstate',sync\)/);
  assert.match(router,/window\.removeEventListener\('popstate',sync\)/);
  assert.match(app,/if\(configReady&&config\.gameAvailability\?\.\[id\]!==false/);
  assert.match(app,/router\.goGame\(id\)/);
});

test('Netlify serves the SPA entry point for direct game URLs', () => {
  assert.match(redirects, /^\/\*\s+\/index\.html\s+200/m);
});
