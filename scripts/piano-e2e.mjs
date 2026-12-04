// Browser acceptance run for JGKiD Piano Tiles (dev server + Playwright).
//
//   node scripts/piano-e2e.mjs [songId] [--report reports/piano-e2e.json]
//
// Uses the bundled library in public/piano. The Admin part edits one song;
// its files and the catalog are backed up first and restored at the end.
// Covers: Radio stops on /games/piano (direct URL, navigation, Back, reload),
// library search without diacritics, Verse 2 locked until 3 stars on Verse 1,
// loading state, touch play on a phone, pause in the middle of a hold + resume
// without a burst of misses, a long run of misses, the Admin loop (move the
// Verse 2 segment → regenerate Star and Crown → fix a note → test-play → save
// a draft → publish), then a separate player session that earns 3 stars on
// Verse 1 with the keyboard, unlocks Verse 2 and plays the Crown challenge.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const reportAt = args.includes('--report') ? args.splice(args.indexOf('--report'), 2)[1] : 'reports/piano-e2e.json';
const LIB = 'public/piano',
  catalogFile = path.join(LIB, 'catalog.json'),
  catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
const FILES = ['beatmaps.json', 'draft.json'];
const playable = catalog.filter((s) => s.visible !== false && s.revision && s.mode === 'verses');
const packOf = (id) => JSON.parse(fs.readFileSync(path.join(LIB, id, 'beatmaps.json'), 'utf8'));
// Default: the shortest playable song whose Star chart has a long hold with
// keys after it (to run out of hearts), no
// slide among its first keys (the game adds a lead-in before the first key).
const pick =
  args[0] ||
  playable
    .map((s) => ({ s, p: packOf(s.id) }))
    .filter(
      ({ p }) =>
        p.star.notes.some((n, i) => n.type === 'hold' && n.durationMs >= 700 && i > 8 && p.star.notes.length - i > 10) &&
        p.star.notes.slice(0, 8).every((n) => n.type !== 'slide'),
    )
    .sort((a, b) => a.p.star.endMs - a.p.star.startMs + (a.p.crown.endMs - a.p.crown.startMs) - (b.p.star.endMs - b.p.star.startMs + (b.p.crown.endMs - b.p.crown.startMs)))[0].s.id;
const song = catalog.find((s) => s.id === pick);
assert.ok(song, 'song not found: ' + pick);

const backup = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-e2e-'));
fs.copyFileSync(catalogFile, path.join(backup, 'catalog.json'));
for (const f of FILES) if (fs.existsSync(path.join(LIB, song.id, f))) fs.copyFileSync(path.join(LIB, song.id, f), path.join(backup, f));

process.env.VITE_SUPABASE_URL = 'http://piano-test.invalid';
process.env.VITE_SUPABASE_ANON_KEY = 'local-fixture';
const port = 4198,
  base = 'http://127.0.0.1:' + port;
const vite = await createServer({ server: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'warn' });
await vite.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
let lastPage = null;
const report = { song: { id: song.id, title: song.title, durationMs: song.durationMs }, steps: [] };
const step = (name, data = {}) => {
  report.steps.push({ name, ...data });
  console.log('✓ ' + name + (Object.keys(data).length ? ' ' + JSON.stringify(data) : ''));
};

// Fake Supabase: nothing published online (players use the bundled library),
// Radio enabled, an Admin token accepted.
async function fixture(context) {
  await context.route('https://www.youtube.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }));
  await context.route('https://www.youtube-nocookie.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }));
  await context.route('http://piano-test.invalid/**', async (route) => {
    const req = route.request(),
      p = new URL(req.url()).pathname;
    const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (p.endsWith('/game_settings'))
      return reply([{ key: 'radio', value: { enabled: true, youtubeUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' } }]);
    if (p.endsWith('/is_game_admin')) return reply(req.headers().authorization === 'Bearer test-admin');
    return reply([]);
  });
}
async function newPage(viewport, touch = false) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  await fixture(context);
  const page = await context.newPage();
  lastPage = page;
  if (process.env.PIANO_E2E_DEBUG) page.on('response', (r) => r.url().includes('__piano-admin') && console.log('  ', r.request().method(), r.status(), r.url().split('__piano-admin/')[1]));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/youtube|Failed to load resource/i.test(m.text()) && errors.push(m.text()));
  return { context, page, errors };
}
const stage = (page, fn, arg) => page.evaluate(fn, arg);
const gameNow = (page) => stage(page, () => window.__pianoStage?.now());
const counts = (page) => stage(page, () => ({ ...window.__pianoStage.run.counts, combo: window.__pianoStage.run.combo }));
/** Wait until the game clock reaches t (ms). */
const until = (page, t) =>
  page.waitForFunction((x) => window.__pianoStage && window.__pianoStage.now() >= x, t, { polling: 'raf', timeout: 600000 });
/**
 * In-page player on the keyboard: plays every key from `from` to `to` (game
 * ms). Holds are held to their end; a slide is followed by pressing each key
 * on its path as the slide reaches it.
 */
const autoplay = (page, opts) =>
  page.evaluate(
    ({ from = -Infinity, to = Infinity }) =>
      new Promise((resolve) => {
        const s = window.__pianoStage,
          codes = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
          ups = [],
          path = [],
          todo = s.map.notes.filter((n) => n.atMs >= from && n.atMs <= to);
        const key = (type, lane) => window.dispatchEvent(new KeyboardEvent(type, { code: codes[lane], bubbles: true }));
        let i = 0;
        const tick = () => {
          if (window.__pianoStage !== s || !document.querySelector('.piano-stage canvas')) return resolve('ended');
          const t = s.now();
          while (i < todo.length && t >= todo[i].atMs - 4) {
            const n = todo[i++],
              end = n.atMs + (n.durationMs || 60);
            key('keydown', n.lane);
            ups.push({ at: end, lane: n.lane });
            if (n.type === 'slide') {
              const dir = Math.sign(n.toLane - n.lane);
              for (let k = n.lane + dir; k !== n.toLane + dir; k += dir) path.push({ n, lane: k, end });
            }
          }
          for (let k = path.length - 1; k >= 0; k--) {
            const { n, lane, end } = path[k],
              at = n.lane + (n.toLane - n.lane) * Math.min(1, Math.max(0, (t - n.atMs) / n.durationMs));
            if (Math.abs(at - lane) < 0.45) {
              key('keydown', lane);
              ups.push({ at: end, lane });
              path.splice(k, 1);
            }
          }
          for (let k = ups.length - 1; k >= 0; k--)
            if (t >= ups[k].at) {
              key('keyup', ups[k].lane);
              ups.splice(k, 1);
            }
          if (i >= todo.length && !ups.length && !path.length) return resolve('done');
          setTimeout(tick, 2);
        };
        tick();
      }),
    opts,
  );
const history = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('piano-verse-history') || '[]'));

try {
  const master = packOf(song.id);
  // ---------------------------------------------------------------- phone
  if (!process.env.PIANO_E2E_SKIP_PHONE) {
    const { context, page, errors } = await newPage({ width: 390, height: 844 }, true);
    await page.goto(base + '/');
    await page.locator('.radio-player').waitFor();
    await page.goto(base + '/games/piano');
    await page.getByRole('heading', { name: 'JGKiD Piano Tiles' }).waitFor();
    assert.equal(await page.locator('.radio-player').count(), 0, 'Radio must stop on a direct /games/piano visit');
    await page.goBack();
    await page.locator('.radio-player').waitFor();
    await page.goForward();
    await page.getByRole('heading', { name: 'JGKiD Piano Tiles' }).waitFor();
    assert.equal(await page.locator('.radio-player').count(), 0, 'Radio must stop after Back/Forward into Piano');
    await page.reload();
    await page.getByRole('heading', { name: 'JGKiD Piano Tiles' }).waitFor();
    assert.equal(await page.locator('.radio-player').count(), 0, 'Radio must stop after a reload');
    step('Radio dừng khi vào Piano (URL trực tiếp, Back/Forward, tải lại)');

    const folded = song.title
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase();
    await page.getByRole('searchbox').fill(folded);
    const row = page.locator('.piano-track', { hasText: song.title }).first();
    await row.waitFor();
    const shown = await page.locator('.piano-track').count();
    step('Tìm không dấu', { query: folded, results: shown });

    // Verse 2 stays locked until 3 stars on Verse 1.
    const crownButton = row.locator('.piano-verse.crown');
    assert.match(await crownButton.getAttribute('class'), /locked/);
    await crownButton.tap({ force: true }); // aria-disabled: still tappable, it explains the lock
    await page.getByRole('alert').getByText('Đạt 3★ ở Star để mở Crown').waitFor();
    assert.equal(await page.locator('.piano-stage canvas').count(), 0);
    step('Verse 2 khóa khi chưa có 3 sao ở Verse 1');

    await row.locator('.piano-verse.star').tap();
    await page.locator('.piano-loading').waitFor({ timeout: 2000 });
    await page.locator('.piano-stage canvas').waitFor({ timeout: 30000 });
    const map = await stage(page, () => window.__pianoStage.map);
    assert.equal(map.notes.length, master.star.notes.length);
    assert.equal(map.startMs, master.star.startMs);
    assert.ok(map.notes.every((n, i) => n.atMs === master.star.notes[i].atMs - master.star.startMs), 'Verse 1 keys, on the segment clock');
    step('Chạm Verse 1 → loading → vào thử thách Ngôi sao', { notes: map.notes.length, segment: [map.startMs, map.endMs], approachMs: map.approachMs });

    // No miss while the first tiles are still falling.
    await until(page, map.notes[0].atMs - 200);
    assert.equal((await counts(page)).Miss, 0);

    // Touch: the first beats on their lanes at the hit line (a double: two fingers).
    const box = await page.locator('.piano-stage canvas').boundingBox();
    const cdp = await context.newCDPSession(page);
    const point = (lane) => ({ x: box.x + (box.width * (lane + 0.5)) / 4, y: box.y + box.height * 0.8, id: lane });
    const touch = (type, lanes) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: lanes.map(point) });
    const beats = [];
    for (const n of map.notes.slice(0, 8)) {
      if (beats.at(-1)?.[0].atMs === n.atMs) beats.at(-1).push(n);
      else beats.push([n]);
    }
    beats.pop(); // the last group may be cut by slice()
    for (const g of beats) {
      await until(page, g[0].atMs - 12);
      await touch('touchStart', g.map((n) => n.lane));
      if (g[0].durationMs) await until(page, g[0].atMs + g[0].durationMs);
      await touch('touchEnd', []);
    }
    const tapped = beats.flat(),
      afterTouch = await counts(page);
    assert.ok(afterTouch.Perfect + afterTouch.Good >= tapped.length - 1, JSON.stringify(afterTouch));
    assert.equal(afterTouch.Wrong, 0);
    step('Chạm trên điện thoại', { keys: tapped.length, doubles: beats.filter((g) => g.length > 1).length, ...afterTouch });

    // Pause in the middle of a hold, then resume and finish the hold.
    const hold = map.notes.find((n, i) => n.type === 'hold' && n.durationMs >= 700 && n.atMs > tapped.at(-1).atMs + 1500 && map.notes.length - i > 10 && !map.notes.some((m) => m !== n && m.atMs === n.atMs));
    assert.ok(hold, 'no hold note to test');
    await autoplay(page, { from: tapped.at(-1).atMs + 1, to: hold.atMs - 1 });
    await until(page, hold.atMs - 10);
    await touch('touchStart', [hold.lane]);
    await until(page, hold.atMs + hold.durationMs / 2);
    const before = await counts(page);
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); // like a tab switch / incoming call
    await page.getByRole('dialog', { name: 'Tạm dừng' }).waitFor();
    const frozen = await gameNow(page);
    await page.waitForTimeout(1500);
    assert.ok(Math.abs((await gameNow(page)) - frozen) < 1, 'game clock must stop while paused');
    assert.deepEqual(await counts(page), before, 'nothing is judged while paused');
    await touch('touchEnd', []);
    await page.getByRole('button', { name: 'Tiếp tục' }).tap();
    await page.waitForFunction(() => window.__pianoStage.active());
    await touch('touchStart', [hold.lane]); // grab the hold again
    await until(page, hold.atMs + hold.durationMs + 20);
    await touch('touchEnd', []);
    const after = await counts(page);
    const holdGrade = await stage(page, (id) => window.__pianoStage.run.grades.get(id), hold.id);
    const missed = await stage(page, () => [...window.__pianoStage.run.missed]);
    assert.equal(after.Miss, before.Miss, 'no burst of misses after resuming: ' + JSON.stringify({ hold, missed: map.notes.filter((n) => missed.includes(n.id)), before, after, next: map.notes.filter((n) => n.atMs > hold.atMs - 200 && n.atMs < hold.atMs + hold.durationMs + 800) }));
    assert.ok(holdGrade && holdGrade !== 'Miss', 'hold judged at its start: ' + holdGrade);
    step('Tạm dừng giữa nốt giữ rồi tiếp tục', { hold: { atMs: hold.atMs, durationMs: hold.durationMs, grade: holdGrade }, missBefore: before.Miss, missAfter: after.Miss });

    // Misses in a row: each missed beat costs a heart; the 5th ends the run.
    const hearts = () => page.locator('.piano-hearts').getAttribute('aria-label');
    const lostBefore = await page.evaluate(() => window.__pianoStage.heartsLost());
    assert.equal(await hearts(), 'Còn ' + (5 - lostBefore) + ' trên 5 trái tim');
    await page.waitForFunction((m) => window.__pianoStage.heartsLost() > m, lostBefore, { timeout: 60000 });
    const oneLost = await page.evaluate(() => (window.__pianoStage.active() ? document.querySelector('.piano-hearts')?.getAttribute('aria-label') : '(hết tim)'));
    if (process.env.PIANO_E2E_SHOTS) await page.screenshot({ path: path.join(process.env.PIANO_E2E_SHOTS, 'hud-heart-lost.png') });
    const result = page.getByRole('region', { name: 'Kết quả' });
    await result.waitFor({ timeout: 60000 });
    const failText = (await result.innerText()).replace(/\s+/g, ' ');
    assert.match(failText, /Hết tim rồi, thử lại nha!/);
    assert.match(failText, /Không tính kỷ lục/);
    assert.doesNotMatch(failText, /Bảng xếp hạng/);
    assert.equal((await history(page)).length, 0, 'a failed run is not recorded');
    step('Trượt 5 lượt: mỗi lần mất 1 tim, hết tim thì dừng', { afterFirstMiss: oneLost, result: failText.slice(0, 120) });

    if (process.env.PIANO_E2E_SHOTS) await page.screenshot({ path: path.join(process.env.PIANO_E2E_SHOTS, 'out-of-hearts.png') });
    await result.getByRole('button', { name: 'Chọn bài khác' }).tap();
    await page.getByRole('searchbox').waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }

  // ---------------------------------------------------------------- Admin loop
  let published;
  {
    const { context, page, errors } = await newPage({ width: 1280, height: 900 });
    await page.goto(base + '/admin');
    await page.locator('input[type=password]').waitFor();
    await page.evaluate(() =>
      sessionStorage.setItem('thom-admin-session-v2', JSON.stringify({ access_token: 'test-admin', expires_at: Date.now() + 3600000 })),
    );
    await page.reload();
    await page.getByRole('button', { name: 'JGKiD Piano Tiles', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Tìm bài' }).fill(song.title.slice(0, 6));
    await page.locator('.piano-admin-list button', { hasText: song.title }).first().click();

    // Segment editor: move Verse 2 10 ms later, listen to it, regenerate.
    const segments = page.getByRole('region', { name: 'Chia đoạn Star và Crown' });
    await segments.waitFor();
    const verse2 = segments.locator('fieldset.verse-2');
    const start2 = verse2.locator('input[type=number]').first();
    assert.equal(Math.round(Number(await start2.inputValue()) * 1000), master.verses[1][0]);
    await verse2.getByRole('button', { name: 'Tiến 10 ms' }).first().click();
    assert.equal(Math.round(Number(await start2.inputValue()) * 1000), master.verses[1][0] + 10);
    await verse2.getByRole('button', { name: 'Nghe Crown' }).click();
    await page.waitForFunction((s) => [...document.querySelectorAll('.piano-workbench audio')].some((a) => !a.paused && a.currentTime * 1000 >= s), master.verses[1][0] + 10);
    await segments.getByRole('button', { name: /Dùng hai đoạn này/ }).click();
    await page.getByText('Đã tạo lại Star và Crown.').waitFor();
    step('Admin dời mốc Verse 2 thêm 10 ms, nghe đoạn, tạo lại Star và Crown', { verse2: [master.verses[1][0], master.verses[1][0] + 10] });

    // Difficulty analyzer and validator are shown for the pair.
    await page.getByRole('region', { name: 'Phân tích độ khó' }).waitFor();
    await page.getByRole('status', { name: 'Kiểm tra beatmap' }).waitFor();

    // Star tab: select a single tap and move it 20 ms later. Stop the preview
    // first (the editor view follows a playing audio) and reopen the tab so the
    // editor shows the start of Verse 1.
    await page.evaluate(() => document.querySelectorAll('.piano-workbench audio').forEach((a) => a.pause()));
    await page.getByRole('tab', { name: /Crown/ }).click();
    await page.getByRole('tab', { name: /Star/ }).click();
    const editor = page.getByRole('region', { name: 'Beatmap' });
    const canvas = editor.locator('canvas'),
      cbox = await canvas.boundingBox(),
      notes = master.star.notes,
      target = notes.find((n) => n.type === 'tap' && notes.filter((m) => Math.abs(m.atMs - n.atMs) < 400).length === 1),
      viewStart = Math.max(0, master.star.startMs - 1000);
    await canvas.click({ position: { x: ((target.atMs - viewStart) / 8000) * cbox.width, y: 26 + target.lane * 40 + 20 } });
    await page.getByRole('group', { name: 'Nốt đang chọn' }).waitFor();
    const insp = page.getByRole('group', { name: 'Nốt đang chọn' });
    const first = target;
    assert.equal(Math.round(Number(await insp.locator('input').first().inputValue()) * 1000), first.atMs, 'the clicked key is selected');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    assert.equal(Math.round(Number(await insp.locator('input').first().inputValue()) * 1000), first.atMs + 20);
    await editor.getByText('Đạt kiểm tra tự động').waitFor();
    const moved = (c, clock = 0) => c.notes.some((n) => n.lane === first.lane && n.atMs === first.atMs + 20 - clock);

    // Test-play the edited Star chart before saving.
    await editor.getByRole('button', { name: 'Chơi thử đoạn này' }).click();
    await page.locator('.piano-stage canvas').waitFor();
    await page.waitForFunction(() => window.__pianoStage?.active());
    const testMap = await stage(page, () => window.__pianoStage.map);
    assert.ok(moved(testMap, master.star.startMs), 'the edit is in the test play (segment clock)');
    assert.equal(testMap.startMs, master.star.startMs);
    await page.getByRole('button', { name: 'Tạm dừng' }).click();
    await page.getByRole('dialog', { name: 'Tạm dừng' }).getByRole('button', { name: 'Chọn bài khác' }).click();

    // Save as a draft (players still get the published pack), then publish.
    await page.getByRole('button', { name: 'Lưu bản nháp' }).click();
    await page.getByText('Đã lưu bản nháp.').waitFor();
    const draft = JSON.parse(fs.readFileSync(path.join(LIB, song.id, 'draft.json'), 'utf8'));
    assert.deepEqual(packOf(song.id), master, 'the published pack is unchanged until Publish');
    assert.ok(moved(draft.star));
    assert.equal(draft.crown.startMs, master.verses[1][0] + 10);
    await page.getByRole('button', { name: 'Xuất bản', exact: true }).click();
    await page.getByText('Đã xuất bản.').waitFor();
    published = packOf(song.id);
    assert.equal(published.star.source, 'admin');
    assert.ok(moved(published.star));
    assert.deepEqual(published.verses[1], [master.verses[1][0] + 10, master.verses[1][1]]);
    assert.notEqual(published.revision, master.revision);
    assert.equal(fs.existsSync(path.join(LIB, song.id, 'draft.json')), false);
    step('Admin sửa nốt Star, chơi thử, lưu nháp rồi xuất bản', {
      noteMs: [first.atMs, first.atMs + 20],
      revision: [master.revision, published.revision],
      star: published.star.notes.length,
      crown: published.crown.notes.length,
    });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // ------------------------------------------- separate player session (desktop)
  {
    const { context, page, errors } = await newPage({ width: 1280, height: 800 });
    await page.goto(base + '/games/piano');
    const row = page.locator('.piano-track', { hasText: song.title }).first();
    await row.locator('.piano-verse.star').click();
    await page.locator('.piano-stage canvas').waitFor({ timeout: 30000 });
    const star = await stage(page, () => window.__pianoStage.map);
    assert.equal(star.notes.length, published.star.notes.length);
    assert.equal(star.notes[0].atMs, published.star.notes[0].atMs - published.star.startMs);
    // Desktop keys: real key presses on the first beat (every key of a chord),
    // then the in-page player.
    const firstBeat = star.notes.filter((n) => n.atMs === star.notes[0].atMs),
      letters = firstBeat.map((n) => 'dfjk'[n.lane]);
    await until(page, firstBeat[0].atMs - 8);
    for (const l of letters) await page.keyboard.down(l);
    assert.ok((await counts(page)).Perfect + (await counts(page)).Good >= firstBeat.length, 'real key presses D/F/J/K register');
    if (firstBeat[0].durationMs) await until(page, firstBeat[0].atMs + firstBeat[0].durationMs);
    for (const l of letters) await page.keyboard.up(l);
    await autoplay(page, { from: firstBeat[0].atMs + 1 });
    // 3 stars: no result screen, the Crown challenge starts right away.
    const v1 = await counts(page);
    const result = page.getByRole('region', { name: 'Kết quả' });
    const intro = page.locator('.piano-intro');
    await intro.waitFor({ timeout: 60000 });
    const introText = await intro.innerText();
    assert.match(introText, /Mở khóa! ★★★ · Vào Crown/);
    assert.equal(await result.count(), 0, 'no result screen between the verses');
    const crown = await stage(page, () => window.__pianoStage.map);
    assert.equal(crown.difficulty, 'crown');
    const v1Record = (await history(page)).find((x) => x.verse === 1);
    assert.equal(v1Record?.tier, 3, 'Verse 1 is recorded before Verse 2 starts');
    step('Verse 1 bằng bàn phím: 3 sao → vào thẳng Verse 2', { keys: star.notes.length, counts: v1, intro: introText });
    assert.equal(crown.startMs, published.verses[1][0]);
    assert.equal(crown.notes.length, published.crown.notes.length);
    await autoplay(page, {});
    await result.waitFor({ timeout: 90000 });
    const crownText = (await result.innerText()).replace(/\s+/g, ' ');
    const crowns = await page.locator('.piano-result-stars [role=img]').getAttribute('aria-label');
    assert.match(crowns, /trên 3 vương miện$/);
    const c = await counts(page).catch(() => null);
    step('Verse 2 (Crown) bằng bàn phím đến màn kết quả', {
      keys: crown.notes.length,
      types: [...new Set(crown.notes.map((n) => n.type))],
      crowns,
      counts: c,
      result: crownText.slice(0, 220),
    });
    assert.equal(crowns, '3 trên 3 vương miện', crownText);
    assert.match(crownText, /Star: \d+ dép · ★★★/);

    const h = await history(page);
    assert.ok(h.some((x) => x.verse === 1 && x.rev === published.star.revision && x.tier === 3));
    assert.ok(h.some((x) => x.verse === 2 && x.rev === published.crown.revision));
    await page.getByRole('button', { name: 'Chọn bài khác' }).click();
    assert.doesNotMatch(await row.locator('.piano-verse.crown').getAttribute('class'), /locked/);
    step('Kỷ lục tách theo bài, Verse và phiên bản beatmap', { records: h.map((x) => [x.verse, x.rev, x.score, x.tier]) });
    assert.deepEqual(errors, []);
    await context.close();
  }
  report.passed = true;
} catch (e) {
  report.passed = false;
  report.error = e.stack;
  report.status = await lastPage?.locator('[role=status], [role=alert]').allInnerTexts().catch(() => []);
  console.error('status:', report.status);
  await lastPage?.screenshot({ path: path.join(os.tmpdir(), 'piano-e2e-fail.png') }).catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  // Restore the library exactly as it was.
  fs.copyFileSync(path.join(backup, 'catalog.json'), catalogFile);
  for (const f of FILES) {
    const saved = path.join(backup, f),
      live = path.join(LIB, song.id, f);
    if (fs.existsSync(saved)) fs.copyFileSync(saved, live);
    else fs.rmSync(live, { force: true });
  }
  fs.rmSync(backup, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(reportAt), { recursive: true });
  fs.writeFileSync(reportAt, JSON.stringify(report, null, 2));
  await browser.close();
  await vite.close();
}
