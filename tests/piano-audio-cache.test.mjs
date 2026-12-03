import test from 'node:test';
import assert from 'node:assert/strict';

// A tiny Cache Storage: insertion-ordered keys, like the browser's.
function fakeCaches() {
  const store = new Map();
  const cache = {
    match: async (k) => (store.has(k) ? new Response(store.get(k)) : undefined),
    put: async (k, res) => void store.set(k, await res.arrayBuffer()),
    keys: async () => [...store.keys()],
    delete: async (k) => store.delete(k),
  };
  return { store, api: { open: async () => cache } };
}

test('MP3 bytes: downloaded once with progress, then served from the device cache', async () => {
  const { store, api } = fakeCaches();
  globalThis.caches = api;
  globalThis.location = { origin: 'https://thom.example' };
  const mp3 = new Uint8Array(300000).map((_, i) => i % 251);
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push(String(url));
    if (options.method === 'POST') return Response.json({ signedURL: '/object/sign/piano-audio/x.mp3?token=' + calls.length });
    return new Response(mp3, { headers: { 'content-length': String(mp3.length) } });
  };
  const { audioBytes } = await import('../src/features/piano/repository.js');
  const song = { id: 'a'.repeat(64), bundled: false };

  const steps = [];
  const first = new Uint8Array(await audioBytes(song, (p) => steps.push(p)));
  assert.ok(Buffer.from(first).equals(Buffer.from(mp3)), 'first download: ' + first.length);
  assert.equal(steps.at(-1), 1);
  assert.ok(steps.length >= 1);
  await new Promise((r) => setTimeout(r, 10)); // the cache write runs in the background
  assert.equal(store.size, 1);
  const downloads = calls.length;

  const again = new Uint8Array(await audioBytes(song));
  assert.ok(Buffer.from(again).equals(Buffer.from(mp3)), 'from cache: ' + again.length);
  assert.equal(calls.length, downloads, 'no network request the second time');

  // Only the most recent songs stay on the device.
  for (let i = 0; i < 30; i++) await audioBytes({ id: String(i).padStart(64, '0'), bundled: false });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(store.size, 25);
  assert.ok(![...store.keys()].some((k) => k.includes('a'.repeat(64))), 'the oldest song was dropped');
});
