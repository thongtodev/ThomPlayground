// Browser acceptance run for JGKiD Piano Tiles (dev server + Playwright).
//
//   node scripts/piano-e2e.mjs [songId] [--report reports/piano-e2e.json]
//
// Uses the bundled library in public/piano. The Admin part edits one song;
// its files and the catalog are backed up first and restored at the end.
// Covers: Radio stops on /games/piano (direct URL, navigation, Back, reload),
// library search without diacritics, loading state, touch play on a phone,
// pause in the middle of a hold + resume without a burst of misses, a long run
// of misses, keyboard play of a whole song to the result screen, and the Admin
// loop (fix a note → create a part → listen → save → separate player session
// plays the part, then the whole song).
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
const playable = catalog.filter((s) => s.visible !== false && s.revision);
const chartOf = (id) => JSON.parse(fs.readFileSync(path.join(LIB, id, 'vocal.json'), 'utf8'));
// Default: the shortest playable song that has holds and an instrumental intro.
const pick =
  args[0] ||
  playable
    .map((s) => ({ s, c: chartOf(s.id) }))
    .filter(({ c }) => c.notes.some((n) => n.durationMs > 0) && c.notes[0].atMs > 4000)
    .sort((a, b) => a.s.durationMs - b.s.durationMs)[0].s.id;
const song = catalog.find((s) => s.id === pick);
assert.ok(song, 'song not found: ' + pick);

const backup = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-e2e-'));
fs.copyFileSync(catalogFile, path.join(backup, 'catalog.json'));
for (const f of ['vocal.json', 'draft.json'])
  if (fs.existsSync(path.join(LIB, song.id, f))) fs.copyFileSync(path.join(LIB, song.id, f), path.join(backup, f));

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
    if (p.endsWith('/piano_admin_songs')) return reply([]);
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
/** In-page player on the keyboard: hits every note from `from` to `to` (game ms). */
const autoplay = (page, opts) =>
  page.evaluate(
    ({ from = -Infinity, to = Infinity, skip = [] }) =>
      new Promise((resolve) => {
        const s = window.__pianoStage,
          codes = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
          ups = [],
          todo = s.map.notes.filter((n) => n.atMs >= from && n.atMs <= to && !skip.includes(n.id));
        const key = (type, lane) => window.dispatchEvent(new KeyboardEvent(type, { code: codes[lane], bubbles: true }));
        let i = 0;
        const tick = () => {
          if (window.__pianoStage !== s || !document.querySelector('.piano-stage canvas')) return resolve('ended');
          const t = s.now();
          while (i < todo.length && t >= todo[i].atMs - 4) {
            const n = todo[i++];
            key('keydown', n.lane);
            ups.push({ at: n.atMs + (n.durationMs || 60), lane: n.lane });
          }
          for (let k = ups.length - 1; k >= 0; k--)
            if (t >= ups[k].at) {
              key('keyup', ups[k].lane);
              ups.splice(k, 1);
            }
          if (i >= todo.length && !ups.length) return resolve('done');
          setTimeout(tick, 2);
        };
        tick();
      }),
    opts,
  );

try {
  const master = chartOf(song.id);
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

    await row.locator('.piano-song').tap();
    await page.locator('.piano-loading').waitFor({ timeout: 2000 });
    await page.locator('.piano-stage canvas').waitFor({ timeout: 30000 });
    const map = await stage(page, () => window.__pianoStage.map);
    assert.equal(map.notes.length, master.notes.length);
    step('Chạm bài → loading → vào chơi cả bài', { notes: map.notes.length, approachMs: map.approachMs });

    // No miss while the first tiles are still falling.
    const firstAt = map.notes[0].atMs;
    await until(page, firstAt - 200);
    assert.equal((await counts(page)).Miss, 0);

    // Touch: tap the first notes on their lanes at the hit line.
    const box = await page.locator('.piano-stage canvas').boundingBox();
    const cdp = await context.newCDPSession(page);
    const point = (lane) => ({ x: box.x + (box.width * (lane + 0.5)) / 4, y: box.y + box.height * 0.8, id: lane });
    const touch = (type, lanes) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: lanes.map(point) });
    // Keys are played in falling order, so the first keys are all tapped (holds held).
    const taps = map.notes.slice(0, 6);
    for (const n of taps) {
      await until(page, n.atMs - 12);
      await touch('touchStart', [n.lane]);
      if (n.durationMs) await until(page, n.atMs + n.durationMs);
      await touch('touchEnd', []);
    }
    const afterTouch = await counts(page);
    assert.ok(afterTouch.Perfect + afterTouch.Great >= taps.length - 1, JSON.stringify(afterTouch));
    step('Chạm trên điện thoại', { taps: taps.length, ...afterTouch });

    // Pause in the middle of a hold, then resume and finish the hold.
    const hold = map.notes.find((n) => n.durationMs >= 700 && n.atMs > taps.at(-1).atMs + 1500);
    assert.ok(hold, 'no hold note to test');
    await autoplay(page, { from: taps.at(-1).atMs + 1, to: hold.atMs - 1 });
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
    assert.equal(after.Miss, before.Miss, 'no burst of misses after resuming');
    assert.ok(holdGrade && holdGrade !== 'Miss', 'hold judged on release: ' + holdGrade);
    step('Tạm dừng giữa nốt giữ rồi tiếp tục', { hold: { atMs: hold.atMs, durationMs: hold.durationMs, grade: holdGrade }, missBefore: before.Miss, missAfter: after.Miss });

    // Misses in a row: each one costs a heart; the 5th ends the run.
    const hearts = () => page.locator('.piano-hearts').getAttribute('aria-label');
    assert.equal(await hearts(), 'Còn ' + (5 - after.Miss) + ' trên 5 trái tim');
    await page.waitForFunction((m) => window.__pianoStage.run.counts.Miss > m, after.Miss, { timeout: 60000 });
    await page.waitForFunction(() => /Còn [0-4] trên 5/.test(document.querySelector('.piano-hearts')?.getAttribute('aria-label') || ''));
    const oneLost = await hearts();
    if (process.env.PIANO_E2E_SHOTS) await page.screenshot({ path: path.join(process.env.PIANO_E2E_SHOTS, 'hud-heart-lost.png') });
    const result = page.getByRole('region', { name: 'Kết quả' });
    await result.waitFor({ timeout: 60000 });
    const failText = (await result.innerText()).replace(/\s+/g, ' ');
    assert.match(failText, /Hết tim mất rồi, mình thử lại nha! Chim cá trượt 5 phím/);
    assert.match(failText, /Lượt này không tính kỷ lục/);
    assert.doesNotMatch(failText, /Bảng xếp hạng/);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('piano-history') || '[]').length);
    assert.equal(saved, 0, 'a failed run is not recorded');
    step('Trượt 5 phím: mỗi lần mất 1 tim, hết tim thì dừng bài', { afterFirstMiss: oneLost, result: failText.slice(0, 120) });

    if (process.env.PIANO_E2E_SHOTS) await page.screenshot({ path: path.join(process.env.PIANO_E2E_SHOTS, 'out-of-hearts.png') });
    await result.getByRole('button', { name: 'Chọn bài khác' }).tap();
    await page.getByRole('searchbox').waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }

  // ---------------------------------------------------------------- Admin loop
  let edited, part;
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
    const editor = page.getByRole('region', { name: 'Beatmap' });
    await editor.waitFor();
    // Select the first note on the timeline and move it 20 ms later.
    const canvas = editor.locator('canvas'),
      cbox = await canvas.boundingBox(),
      first = master.notes[0],
      viewStart = Math.max(0, master.phrases[0][0] - 1500);
    await canvas.click({ position: { x: ((first.atMs - viewStart) / 8000) * cbox.width, y: 26 + first.lane * 40 + 20 } });
    await page.getByRole('group', { name: 'Nốt đang chọn' }).waitFor();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.getByText('Đạt kiểm tra tự động').waitFor();
    // Test-play the edited map before saving.
    await page.getByRole('button', { name: /Chơi thử/ }).click();
    await page.locator('.piano-stage canvas').waitFor();
    await page.waitForFunction(() => window.__pianoStage?.active());
    const testFirst = await stage(page, () => window.__pianoStage.map.notes[0].atMs);
    assert.equal(testFirst, first.atMs + 20);
    await page.getByRole('button', { name: 'Tạm dừng' }).click();
    await page.getByRole('dialog', { name: 'Tạm dừng' }).getByRole('button', { name: 'Chọn bài khác' }).click();
    await page.getByRole('button', { name: 'Lưu beatmap' }).click();
    await page.getByText('Đã lưu beatmap chỉnh tay').waitFor();
    edited = chartOf(song.id);
    assert.equal(edited.source, 'admin');
    assert.equal(edited.notes[0].atMs, first.atMs + 20);
    assert.notEqual(edited.revision, master.revision);
    step('Admin sửa nốt, chơi thử, lưu', { noteMs: [first.atMs, edited.notes[0].atMs], revision: [master.revision, edited.revision] });

    // Create a part from exact values, listen to it, save.
    const startMs = Math.max(0, edited.phrases[0][0] - 600),
      endMs = Math.min(edited.durationMs, startMs + 20000);
    await page.getByRole('button', { name: 'Thêm màn từ vị trí đang phát' }).click();
    const row = page.locator('.piano-section-row').last();
    await row.getByLabel('Tên').fill('Verse thử');
    await row.getByLabel('Bắt đầu (giây)').fill((startMs / 1000).toFixed(3));
    await row.getByLabel('Kết thúc (giây)').fill((endMs / 1000).toFixed(3));
    await row.getByRole('button', { name: 'Nghe đoạn này' }).click();
    await page.waitForFunction((s) => {
      const a = document.querySelector('.piano-workbench audio');
      return a && !a.paused && a.currentTime * 1000 >= s;
    }, startMs);
    await page.getByRole('button', { name: 'Lưu các màn' }).click();
    await page.getByText('Đã lưu các màn.').first().waitFor();
    part = JSON.parse(fs.readFileSync(catalogFile, 'utf8')).find((s) => s.id === song.id).sections.at(-1);
    assert.deepEqual([part.name, part.startMs, part.endMs], ['Verse thử', startMs, endMs]);
    step('Admin tạo màn, nghe đoạn, lưu', part);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // ------------------------------------------- separate player session (desktop)
  {
    const { context, page, errors } = await newPage({ width: 1280, height: 800 });
    await page.goto(base + '/games/piano');
    const row = page.locator('.piano-track', { hasText: song.title }).first();
    await row.getByRole('button', { name: /Chọn màn/ }).click();
    await row.getByRole('button', { name: /Verse thử/ }).click();
    await page.locator('.piano-stage canvas').waitFor({ timeout: 30000 });
    const map = await stage(page, () => window.__pianoStage.map);
    assert.equal(map.startMs, part.startMs);
    assert.equal(map.notes.length, edited.notes.filter((n) => n.atMs >= part.startMs && n.atMs < part.endMs).length);
    await autoplay(page, {});
    await page.getByRole('region', { name: 'Kết quả' }).waitFor({ timeout: 60000 });
    const partResult = await page.getByRole('region', { name: 'Kết quả' }).innerText();
    assert.match(partResult, /Verse thử/);
    assert.match(partResult, /Chơi lại/);
    step('Người chơi khác chơi màn vừa tạo đến hết', { notes: map.notes.length, result: partResult.replace(/\s+/g, ' ').slice(0, 160) });

    // Whole song with the keyboard, to the end.
    await page.getByRole('button', { name: 'Chọn bài khác' }).click();
    await row.locator('.piano-song').click();
    await page.locator('.piano-stage canvas').waitFor({ timeout: 30000 });
    const whole = await stage(page, () => window.__pianoStage.map);
    assert.equal(whole.notes.length, edited.notes.length);
    assert.equal(whole.notes[0].atMs, edited.notes[0].atMs);
    // Desktop keys: one real key press on the first note, then the in-page player.
    await until(page, whole.notes[0].atMs - 8);
    await page.keyboard.down(['KeyD', 'KeyF', 'KeyJ', 'KeyK'][whole.notes[0].lane].slice(-1).toLowerCase());
    await page.keyboard.up(['KeyD', 'KeyF', 'KeyJ', 'KeyK'][whole.notes[0].lane].slice(-1).toLowerCase());
    assert.ok((await counts(page)).Perfect + (await counts(page)).Great >= 1, 'real key press D/F/J/K registers');
    await autoplay(page, { from: whole.notes[0].atMs + 1 });
    await page.getByRole('region', { name: 'Kết quả' }).waitFor({ timeout: whole.durationMs + 30000 });
    const text = await page.getByRole('region', { name: 'Kết quả' }).innerText();
    const stars = await page.locator('.piano-result-stars').getAttribute('aria-label');
    assert.match(stars, /^3 /);
    step('Chơi cả bài bằng bàn phím đến màn kết quả', { notes: whole.notes.length, stars, result: text.replace(/\s+/g, ' ').slice(0, 200) });
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('piano-history')));
    assert.ok(history.some((h) => h.level !== 'vocal' && h.rev === edited.revision));
    assert.ok(history.some((h) => h.level === 'vocal' && h.rev === edited.revision));
    step('Kỷ lục tách theo bài, phiên bản map và màn', { records: history.map((h) => [h.level, h.rev, h.score]) });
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
  for (const f of ['vocal.json', 'draft.json']) {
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
