import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import pianoLocalAdmin from './scripts/piano-local-admin.mjs';
import noteHighwayLocalAdmin from './scripts/note-highway-local-admin.mjs';

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const hostedLibrary = env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY;
  // Dev/preview only: durable Admin edits for the bundled library in public/piano.
  const plugins = [pianoLocalAdmin(), noteHighwayLocalAdmin()];
  // Two sites, one build: Thơm Playground (index.html) and Thơm Station (station/index.html).
  const input = { main: resolve('index.html'), station: resolve('station/index.html') };
  // Admin saves write into public/piano; that must not reload the open pages.
  const server = { watch: { ignored: ['**/public/piano/**', '**/audio-worker/.cache/**', '**/reports/**'] } };
  if (command !== 'build' || mode === 'music' || !hostedLibrary || env.VITE_PIANO_LOCAL === 'true') return { plugins, server, build: { rollupOptions: { input } } };
  // Production serves published songs through signed URLs. Keep the offline pack private.
  return {
    build: { copyPublicDir: false, rollupOptions: { input } },
    plugins: [
      ...plugins,
      {
        name: 'copy-playground-public-assets',
        writeBundle({ dir }) {
          const assets = resolve('public');
          cpSync(assets, dir, { recursive: true, filter: (path) => path !== resolve(assets, 'piano') });
        },
      },
    ],
  };
});
