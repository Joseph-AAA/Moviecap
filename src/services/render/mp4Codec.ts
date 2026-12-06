/**
 * Which video format an MP4 uses, read from its `moov` box (the file's
 * table of contents), so the phone's video chip can be asked to read it
 * (hardware decoding) only when it surely can: H.264 ("avc1" / "avc3").
 * Pure (no React Native imports) so it runs in `npm test`.
 */

export type VideoCodec = "h264" | "hevc" | "other";

const ascii = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

/** The video format named in a `moov` box's bytes. */
export function codecInMoov(moov: Uint8Array): VideoCodec {
  let found: VideoCodec = "other";
  for (let i = 0; i + 4 <= moov.length; i++) {
    // Sample entries: avc1/avc3 = H.264, hvc1/hev1 = H.265.
    if (moov[i] === 0x61 || moov[i] === 0x68) {
      const name = ascii(moov, i);
      if (name === "hvc1" || name === "hev1") return "hevc";
      if (name === "avc1" || name === "avc3") found = "h264";
    }
  }
  return found;
}

/**
 * Finds the top-level `moov` box: its place and length, or null. `read`
 * returns `length` bytes from `offset`.
 */
export async function findMoov(
  read: (offset: number, length: number) => Promise<Uint8Array> | Uint8Array,
  size: number,
): Promise<{ offset: number; length: number } | null> {
  let offset = 0;
  for (let guard = 0; guard < 1000 && offset + 8 <= size; guard++) {
    const head = await read(offset, 16);
    if (head.length < 8) return null;
    let length =
      ((head[0] << 24) >>> 0) + (head[1] << 16) + (head[2] << 8) + head[3];
    let header = 8;
    if (length === 1 && head.length >= 16) {
      // 64-bit length.
      length =
        (((head[8] << 24) >>> 0) + (head[9] << 16) + (head[10] << 8) + head[11]) *
          2 ** 32 +
        (((head[12] << 24) >>> 0) + (head[13] << 16) + (head[14] << 8) + head[15]);
      header = 16;
    } else if (length === 0) {
      length = size - offset;
    }
    if (length < header) return null;
    if (ascii(head, 4) === "moov") return { offset, length };
    offset += length;
  }
  return null;
}
