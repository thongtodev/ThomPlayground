// Small, dependency-free DSP helpers used by the beatmap generator.
// Everything is deterministic: identical PCM gives identical output.

/** In-place iterative radix-2 complex FFT. */
export function createFft(size) {
  if (size & (size - 1)) throw Error('FFT size must be a power of two');
  const bits = Math.log2(size),
    rev = new Uint32Array(size),
    cos = new Float64Array(size / 2),
    sin = new Float64Array(size / 2);
  for (let i = 0; i < size; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  for (let i = 0; i < size / 2; i++) {
    cos[i] = Math.cos((-2 * Math.PI * i) / size);
    sin[i] = Math.sin((-2 * Math.PI * i) / size);
  }
  return function fft(re, im, inverse = false) {
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    const sign = inverse ? -1 : 1;
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1,
        step = size / len;
      for (let start = 0; start < size; start += len)
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step],
            wi = sign * sin[k * step],
            a = start + k,
            b = a + half,
            xr = re[b] * wr - im[b] * wi,
            xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
    }
    if (inverse)
      for (let i = 0; i < size; i++) {
        re[i] /= size;
        im[i] /= size;
      }
  };
}

export function hann(size) {
  return Float64Array.from(
    { length: size },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
}

/** Median of a small numeric window (copied, so the source is untouched). */
export function median(values) {
  const a = Float64Array.from(values).sort();
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Running median along one axis of a frames×bins Float32Array matrix. */
export function medianFilter(data, frames, bins, length, axis) {
  const out = new Float32Array(data.length),
    half = length >> 1,
    buf = new Float64Array(length);
  for (let f = 0; f < frames; f++)
    for (let b = 0; b < bins; b++) {
      let n = 0;
      for (let k = -half; k <= half; k++) {
        const ff = axis === 'time' ? f + k : f,
          bb = axis === 'time' ? b : b + k;
        if (ff < 0 || ff >= frames || bb < 0 || bb >= bins) continue;
        buf[n++] = data[ff * bins + bb];
      }
      const w = buf.subarray(0, n).sort();
      out[f * bins + b] = w[n >> 1];
    }
  return out;
}

/** Windowed-sinc low-pass FIR followed by linear-phase resampling. */
export function resample(input, fromRate, toRate) {
  if (fromRate === toRate) return Float32Array.from(input);
  const cutoff = Math.min(0.5, (0.45 * toRate) / fromRate),
    taps = 63,
    half = taps >> 1,
    kernel = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - half,
      sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x),
      w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    kernel[i] = sinc * w;
    sum += kernel[i];
  }
  for (let i = 0; i < taps; i++) kernel[i] /= sum;
  const ratio = fromRate / toRate,
    length = Math.floor(input.length / ratio),
    out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const pos = i * ratio,
      base = Math.floor(pos);
    let acc = 0;
    for (let k = 0; k < taps; k++) {
      const j = base + k - half;
      if (j >= 0 && j < input.length) acc += input[j] * kernel[k];
    }
    out[i] = acc;
  }
  return out;
}

/** Exponential-free moving average over a symmetric window. */
export function smooth(values, radius) {
  const out = new Float32Array(values.length);
  let acc = 0,
    n = 0;
  const get = (i) => values[i];
  for (let i = 0; i < Math.min(radius, values.length); i++) {
    acc += get(i);
    n++;
  }
  for (let i = 0; i < values.length; i++) {
    const add = i + radius,
      drop = i - radius - 1;
    if (add < values.length) {
      acc += get(add);
      n++;
    }
    if (drop >= 0) {
      acc -= get(drop);
      n--;
    }
    out[i] = acc / n;
  }
  return out;
}

export function percentile(values, p) {
  const a = Float64Array.from(values).sort();
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))];
}
