// YAMNet (AudioSet) voice classifier, run on 16 kHz mono PCM.
// Used only to answer "is somebody singing or rapping here?".
import * as ort from 'onnxruntime-web/wasm';
import { readFileSync } from 'node:fs';
ort.env.wasm.numThreads = 1;

export const YAMNET_RATE = 16000;
export const YAMNET_HOP_MS = 480;
const hop = 7680,
  windowSize = 15600,
  batch = 16;
// Speech, Singing, Choir, Chant, Child singing, Synthetic singing, Rapping, Humming.
const VOICE = [0, 24, 25, 27, 29, 30, 31, 32];
const INSTRUMENT_MUSIC = 132; // "Music"
let session;

/** Per 0.48 s window: max voice-class probability, rap probability and music probability. */
export async function yamnetVoice(pcm) {
  session ??= ort.InferenceSession.create(
    readFileSync(new URL('./model/yamnet.onnx', import.meta.url)),
    { executionProviders: ['wasm'] },
  );
  const model = await session;
  const voice = [],
    rap = [],
    music = [];
  for (let offset = 0; offset + windowSize <= pcm.length; offset += batch * hop) {
    const samples = pcm.subarray(offset, offset + (batch - 1) * hop + windowSize);
    const out = await model.run({
      [model.inputNames[0]]: new ort.Tensor('float32', Float32Array.from(samples), [samples.length]),
    });
    const data = out.output_0.data,
      count = Math.min(batch, 1 + Math.floor((samples.length - windowSize) / hop));
    for (let k = 0; k < count; k++) {
      const row = data.subarray(k * 521, (k + 1) * 521);
      let v = 0;
      for (const c of VOICE) v = Math.max(v, row[c]);
      voice.push(v);
      rap.push(row[31]);
      music.push(row[INSTRUMENT_MUSIC]);
    }
  }
  return { voice, rap, music, hopMs: YAMNET_HOP_MS, centerMs: (windowSize / 2 / YAMNET_RATE) * 1000 };
}
