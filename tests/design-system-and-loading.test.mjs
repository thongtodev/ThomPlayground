import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readOnetProgress, readMinerProgress, ONET_PROGRESS_KEY, MINER_PROGRESS_KEY} from '../src/features/albums/albumProgress.js';

const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');

const fakeStorage = value => ({getItem: () => value});

test('legacy album progress keys and values remain compatible', () => {
  assert.equal(ONET_PROGRESS_KEY, 'thom-onet-progress-v1');
  assert.equal(MINER_PROGRESS_KEY, 'thom-miner-progress-v1');
  const onet = readOnetProgress(fakeStorage(JSON.stringify({collection:['a','a','b'],scoreVersion:2,best:{'1':2800},unlocked:2})));
  assert.deepEqual(onet.collection, ['a','b']);
  assert.equal(onet.best[1],2800);
  assert.equal(onet.unlocked,2);
  const miner = readMinerProgress(fakeStorage(JSON.stringify({unlocked:4,best:{2:{score:500}},rewards:{2:'photo-a'}})));
  assert.equal(miner.unlocked,4);
  assert.equal(miner.best[2].score,500);
  assert.equal(miner.rewards[2],'photo-a');
  assert.equal(readMinerProgress(fakeStorage('{')).unlocked,1);
  assert.deepEqual(readOnetProgress(fakeStorage('{')).collection,[]);
  assert.equal(readMinerProgress(fakeStorage(JSON.stringify({unlocked:999}))).unlocked,10);
});

test('album screen loads game UI only on expansion, not in the main chunk', () => {
  const source = read('AlbumsPage.jsx');
  for (const id of ['Puzzle','Jigsaw','Onet','Miner']) {
    assert.ok(source.includes("lazy(() => import('./games/" + id + "Game.jsx')"));
    assert.ok(!source.includes("from './games/" + id + "Game'"));
  }
  assert.match(source,/open&&\(album\.length\?<Suspense/);
  assert.match(source,/readOnetProgress\(\)/);
  assert.match(source,/readMinerProgress\(\)/);
});

test('admin and albums route screens are dynamically imported and preserve their routes', () => {
  const app = read('App.jsx');
  assert.ok(app.includes("React.lazy(() => import('./Admin.jsx'))"));
  assert.ok(app.includes("React.lazy(() => import('./AlbumsPage.jsx'))"));
  assert.match(app,/<Suspense fallback=/);
  assert.match(app,/route==='admin'\?<Admin/);
  assert.match(app,/route==='albums'/);
});

test('design token source precedes and preserves all feature CSS files', () => {
  const entry = read('styles.css');
  const names=[...entry.matchAll(/@import ['"]([^'"]+)['"]/g)].map(match=>match[1]);
  assert.equal(names[0],'./styles/00-design-tokens.css');
  assert.equal(names.length,20);
  assert.equal(names.at(-1),'./styles/19-notebook.css');
  const tokens=read('styles/00-design-tokens.css');
  const base=read('styles/01-base.css');
  for (const token of ['--ds-ink','--ds-cream','--ds-action','--ds-focus','--ds-radius-card','--ds-overlay']) {
    assert.ok(tokens.includes(token));
  }
  for (const alias of ['--ink','--cream','--paper','--muted','--coral','--yellow','--lav','--mint','--blue','--line']) {
    assert.ok(tokens.includes(alias+':'));
  }
  assert.match(base,/background: var\(--ds-action\)/);
  assert.match(base,/outline: 3px solid var\(--ds-focus\)/);
});

test('card fallback images come from game metadata, not per-game App conditionals', async () => {
  const {GAMES}=await import('../src/games/catalog.js');
  const diamond=GAMES.find(game=>game.id==='thom-diamond');
  assert.equal(diamond.cardImageFallback, '/thom-kim-cuong/tiles/tkc_01.webp');
  assert.ok(!read('App.jsx').includes("g.id==='thom-diamond'?"));
  assert.match(read('App.jsx'),/g\.cardImageFallback\|\|DEFAULT_IMAGE/);
});
