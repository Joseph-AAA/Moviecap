/**
 * Small, pure audio helpers for the Burmese voice track (no React Native
 * imports, so they run in `npm test`). Audio is 16-bit mono PCM.
 */

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64.length; i++) table[B64.charCodeAt(i)] = i;
  table["-".charCodeAt(0)] = 62; // base64url
  table["_".charCodeAt(0)] = 63;
  return table;
})();

/** Base64 (or base64url) text -> bytes. Whitespace and padding are ignored. */
export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/\-_]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    buffer = (buffer << 6) | B64_LOOKUP[clean.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export interface Pcm {
  sampleRate: number;
  samples: Int16Array;
}

const readAscii = (b: Uint8Array, at: number, len: number) =>
  String.fromCharCode(...Array.from(b.subarray(at, at + len)));

/**
 * Read a WAV file (16-bit PCM). Returns null if it isn't one, so raw PCM
 * (Gemini's "audio/L16") can be handled by the caller instead.
 */
export function parseWav(bytes: Uint8Array): Pcm | null {
  if (
    bytes.length < 44 ||
    readAscii(bytes, 0, 4) !== "RIFF" ||
    readAscii(bytes, 8, 4) !== "WAVE"
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sampleRate = 24000;
  let channels = 1;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
    } else if (id === "data") {
      // Some writers put 0 / 0xFFFFFFFF here when streaming: use the rest.
      const end =
        size === 0 || body + size > bytes.length ? bytes.length : body + size;
      const pcm = pcmFromBytes(bytes.subarray(body, end));
      return {
        sampleRate,
        samples: channels > 1 ? downmix(pcm, channels) : pcm,
      };
    }
    offset = body + size + (size % 2);
  }
  return null;
}

/** Little-endian 16-bit samples from bytes (copies, so alignment is safe). */
export function pcmFromBytes(bytes: Uint8Array): Int16Array {
  const count = Math.floor(bytes.length / 2);
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    const v = bytes[2 * i] | (bytes[2 * i + 1] << 8);
    out[i] = v >= 0x8000 ? v - 0x10000 : v;
  }
  return out;
}

function downmix(samples: Int16Array, channels: number): Int16Array {
  const out = new Int16Array(Math.floor(samples.length / channels));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += samples[i * channels + c];
    out[i] = Math.round(sum / channels);
  }
  return out;
}

/** "audio/L16;codec=pcm;rate=24000" -> 24000 (default 24000). */
export function rateFromMime(mime: string | undefined): number {
  const match = /rate=(\d+)/i.exec(mime ?? "");
  return match ? Number(match[1]) : 24000;
}

/** A 16-bit mono WAV file. */
export function wavBytes(samples: Int16Array, sampleRate: number): Uint8Array {
  const dataSize = samples.length * 2;
  const out = new Uint8Array(44 + dataSize);
  const view = new DataView(out.buffer);
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + i * 2, samples[i], true);
  return out;
}

/** Trim near-silence at both ends (TTS adds some), keeping a tiny margin. */
export function trimSilence(
  samples: Int16Array,
  sampleRate: number,
  threshold = 300,
): Int16Array {
  let start = 0;
  let end = samples.length;
  while (start < end && Math.abs(samples[start]) < threshold) start++;
  while (end > start && Math.abs(samples[end - 1]) < threshold) end--;
  const margin = Math.round(sampleRate * 0.03);
  return samples.subarray(
    Math.max(0, start - margin),
    Math.min(samples.length, end + margin),
  );
}

/**
 * How much faster a line must be spoken to fit before the next line
 * (1 = as is). Capped so speech stays understandable; a line that still
 * doesn't fit simply runs a little into the gap/next line.
 */
export function fitSpeed(
  lineSeconds: number,
  availableSeconds: number,
  max = 1.4,
): number {
  if (availableSeconds <= 0 || lineSeconds <= availableSeconds) return 1;
  return Math.min(
    max,
    Math.round((lineSeconds / availableSeconds) * 100) / 100,
  );
}

/**
 * Put each spoken line at its start time in one track of `totalSeconds`.
 * Overlaps are added together (clipped), so nothing is lost.
 */
export function placeLines(
  lines: { start: number; samples: Int16Array }[],
  sampleRate: number,
  totalSeconds: number,
): Int16Array {
  const out = new Int16Array(Math.ceil(totalSeconds * sampleRate));
  for (const line of lines) {
    const at = Math.round(line.start * sampleRate);
    for (let i = 0; i < line.samples.length && at + i < out.length; i++) {
      if (at + i < 0) continue;
      const v = out[at + i] + line.samples[i];
      out[at + i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
  }
  return out;
}

/** Breath between two spoken lines (seconds). */
export const LINE_GAP = 0.15;

/**
 * When each spoken line starts and how much it is sped up, so voices NEVER
 * overlap: a line starts at its own time, or right after the previous line
 * has finished (+ a short breath), whichever is later. A line that is too
 * long for its slot is first sped up (at most `maxSpeed`); if it still
 * doesn't fit, the following lines simply wait — and catch up again in the
 * next pause. Subtitles keep their own times.
 */
export function scheduleLines(
  lines: { start: number; seconds: number }[],
  totalSeconds: number,
  maxSpeed = 1.4,
  gap = LINE_GAP,
): { at: number; speed: number; end: number }[] {
  const plan: { at: number; speed: number; end: number }[] = [];
  let free = 0; // when the previous voice has finished (+ gap)
  lines.forEach((line, i) => {
    const at = Math.max(line.start, free);
    const nextStart = lines[i + 1]?.start ?? totalSeconds;
    const slot = Math.max(0, nextStart - at - gap);
    const speed = slot > 0 ? fitSpeed(line.seconds, slot, maxSpeed) : maxSpeed;
    const end = at + line.seconds / speed;
    plan.push({
      at: Math.round(at * 1000) / 1000,
      speed,
      end: Math.round(end * 1000) / 1000,
    });
    free = end + gap;
  });
  return plan;
}
