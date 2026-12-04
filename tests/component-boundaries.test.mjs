import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const games = ['MinesGame', 'MoleGame', 'TicGame', 'ReactionGame', 'PuzzleGame', 'OnetGame', 'ConnectFourGame', 'SimonSaysGame', 'JigsawGame', 'MinerGame', 'UnoGame', 'ThomDiamondGame', 'PianoTilesGame', 'NoteHighwayGame'];

test('all fourteen games have a single registry entry and independent module', async () => {
  const {GAMES}=await import('../src/games/catalog.js');
  const {validateGameRegistry}=await import('../src/core/game-registry/registry.js');
  const app=read('App.jsx'), host=read('core/game-registry/GameHost.jsx');
  assert.deepEqual(validateGameRegistry().errors,[]);
  assert.equal(GAMES.length,games.length);
  for (const definition of GAMES) {
    const name=definition.entry;
    const source=read(`games/${name}.jsx`);
    assert.match(source,new RegExp(`function ${name}\\(`));
    assert.doesNotMatch(source,/from ['"]\.\.\/App/);
    assert.ok(existsSync(new URL(`../src/games/${name}.jsx`,import.meta.url)));
    assert.ok(!app.includes(`<${name} `));
  }
  assert.match(host,/import\.meta\.glob\('\.\.\/\.\.\/games\/\*Game\.jsx'\)/);
  assert.match(app,/<GameHost gameId=\{selected\}/);
});

test('stylesheet entry imports only existing files in a deliberate order', () => {
  const source = read('styles.css');
  const imports = [...source.matchAll(/@import ['"]([^'"]+)['"]/g)];
  assert.equal(imports.length, 20);
  assert.equal(imports[0][1], './styles/00-design-tokens.css');
  imports.forEach(([, file], index) => {
    assert.ok(existsSync(new URL('../src/' + file, import.meta.url)));
    assert.ok(file.includes(`/${String(index).padStart(2, '0')}-`));
  });
});

test('Onet receives the shared post-result callbacks via GameHost', () => {
  assert.match(read('games/OnetGame.jsx'), /function OnetGame\([\s\S]*?postResultActionsRef/);
  assert.match(read('App.jsx'), /onResultReady:showPendingGameResult,postResultActionsRef/);
  assert.match(read('core/game-registry/GameHost.jsx'),/postResultActionsRef:shared\.postResultActionsRef/);
  assert.match(read('core/game-registry/GameHost.jsx'),/onResultReady:shared\.onResultReady/);
});
