import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { digest } from './decode.mjs';
const folder = process.argv[2],
  url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_ANON_KEY,
  token = process.env.PIANO_ADMIN_TOKEN;
if (!folder || !url || !key || !token)
  throw Error(
    'Cần thư mục MP3, SUPABASE_URL, SUPABASE_ANON_KEY, PIANO_ADMIN_TOKEN',
  );
const names = (await readdir(folder))
  .filter((n) => /\.mp3$/i.test(n))
  .sort(
    (a, b) =>
      Number(b.startsWith('Bài Ka Tuổi Trẻ')) -
      Number(a.startsWith('Bài Ka Tuổi Trẻ')),
  );
for (const filename of names) {
  const bytes = await readFile(join(folder, filename)),
    h = digest(bytes),
    headers = { apikey: key, Authorization: 'Bearer ' + token };
  const response = await fetch(
    url + '/storage/v1/object/piano-audio/' + h + '.mp3',
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'audio/mpeg' },
      body: bytes,
    },
  );
  if (
    !response.ok &&
    !(
      /duplicate|already exists/i.test(await response.text()) &&
      [400, 409].includes(response.status)
    )
  )
    throw Error('Storage ' + response.status + ' ' + filename);
  const queued = await fetch(url + '/rest/v1/rpc/piano_manage', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'queue', h, filename }),
  });
  if (!queued.ok) throw Error('Queue ' + queued.status + ' ' + filename);
  console.log(filename);
}
