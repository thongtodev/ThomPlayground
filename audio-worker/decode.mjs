// MP3 decoding and ID3 reading without FFmpeg. The worker only needs Node.js.
import { createHash } from 'node:crypto';
import { MPEGDecoder } from 'mpg123-decoder';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

let decoder;
/** Decode MP3 bytes to stereo float PCM (mono files are duplicated). */
export async function decodeMp3(bytes) {
  decoder ??= new MPEGDecoder();
  await decoder.ready;
  await decoder.reset();
  const out = decoder.decode(new Uint8Array(bytes));
  if (!out.samplesDecoded || !out.sampleRate) throw Error('Không giải mã được MP3');
  const [left, right = left] = out.channelData;
  const durationMs = Math.round((out.samplesDecoded / out.sampleRate) * 1000);
  if (!(durationMs > 3000 && durationMs <= 1800000)) throw Error('Thời lượng MP3 không hợp lệ');
  return {
    sampleRate: out.sampleRate,
    left: left.slice(0, out.samplesDecoded),
    right: right.slice(0, out.samplesDecoded),
    durationMs,
  };
}

function text(bytes, encoding) {
  let s;
  if (encoding === 0) s = Buffer.from(bytes).toString('latin1');
  else if (encoding === 3) s = Buffer.from(bytes).toString('utf8');
  else {
    let b = Buffer.from(bytes),
      le = encoding === 1;
    if (encoding === 1 && b[0] === 0xfe && b[1] === 0xff) {
      le = false;
      b = b.subarray(2);
    } else if (encoding === 1 && b[0] === 0xff && b[1] === 0xfe) b = b.subarray(2);
    if (!le) {
      const swapped = Buffer.alloc(b.length - (b.length % 2));
      for (let i = 0; i + 1 < b.length; i += 2) {
        swapped[i] = b[i + 1];
        swapped[i + 1] = b[i];
      }
      b = swapped;
    }
    s = b.subarray(0, b.length - (b.length % 2)).toString('utf16le');
  }
  return s.replace(/\0+$/, '').split('\0')[0].trim();
}
const synchsafe = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];

/** Read title/artist/album and the embedded cover from an ID3v2.3/2.4 tag. */
export function readId3(bytes) {
  const b = Buffer.from(bytes),
    tags = {};
  if (b.length < 10 || b.toString('latin1', 0, 3) !== 'ID3') return tags;
  const major = b[3],
    flags = b[5],
    size = synchsafe(b, 6);
  let tag = b.subarray(10, 10 + size);
  if (flags & 0x80 && major < 4) {
    const out = [];
    for (let i = 0; i < tag.length; i++) {
      out.push(tag[i]);
      if (tag[i] === 0xff && tag[i + 1] === 0) i++;
    }
    tag = Buffer.from(out);
  }
  let i = 0;
  if (flags & 0x40) i += major === 4 ? synchsafe(tag, 0) : tag.readUInt32BE(0) + 4;
  while (i + 10 <= tag.length) {
    const id = tag.toString('latin1', i, i + 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const len = major === 4 ? synchsafe(tag, i + 4) : tag.readUInt32BE(i + 4);
    const body = tag.subarray(i + 10, i + 10 + len);
    i += 10 + len;
    if (!len || body.length < len) break;
    if (id === 'TIT2') tags.title = text(body.subarray(1), body[0]);
    else if (id === 'TPE1') tags.artist = text(body.subarray(1), body[0]);
    else if (id === 'TALB') tags.album = text(body.subarray(1), body[0]);
    else if (id === 'APIC' && !tags.cover) {
      const enc = body[0];
      let p = 1;
      while (p < body.length && body[p]) p++;
      const mime = body.toString('latin1', 1, p).toLowerCase();
      p += 2; // terminator + picture type
      if (enc === 1 || enc === 2) {
        while (p + 1 < body.length && (body[p] || body[p + 1])) p += 2;
        p += 2;
      } else {
        while (p < body.length && body[p]) p++;
        p++;
      }
      const data = body.subarray(p);
      const jpeg = data[0] === 0xff && data[1] === 0xd8,
        png = data[0] === 0x89 && data[1] === 0x50;
      if (jpeg || png)
        tags.cover = { mime: png ? 'image/png' : 'image/jpeg', bytes: Buffer.from(data) };
      else if (/jpe?g|png/.test(mime) && data.length) tags.cover = { mime, bytes: Buffer.from(data) };
    }
  }
  return tags;
}
