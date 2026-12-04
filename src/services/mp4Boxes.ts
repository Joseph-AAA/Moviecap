/**
 * Looks at the top-level "boxes" of an MP4 file (ftyp, moov, mdat, moof...).
 *
 * A fragmented MP4 (the streaming layout some downloaders save) has many
 * `moof` + `mdat` chunks and a header with length 0. The phone's player can't
 * tell its length or seek in it, so the editor would wait forever.
 */

/** Reads `length` bytes at `offset` (fewer at the end of the file). */
export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>;

const HEADER = 16;
/** Enough to find a `moof`: it follows the `moov` right at the start. */
const MAX_BOXES = 64;

function boxType(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(
    bytes[at],
    bytes[at + 1],
    bytes[at + 2],
    bytes[at + 3],
  );
}

function u32(bytes: Uint8Array, at: number): number {
  return (
    bytes[at] * 0x1000000 +
    ((bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3])
  );
}

/** The types of the first top-level boxes, in order. */
export async function topLevelBoxes(
  readAt: ReadAt,
  fileSize: number,
): Promise<string[]> {
  const types: string[] = [];
  let offset = 0;
  while (offset + 8 <= fileSize && types.length < MAX_BOXES) {
    const head = await readAt(offset, HEADER);
    if (head.length < 8) break;
    const type = boxType(head, 4);
    if (!/^[\x20-\x7e]{4}$/.test(type)) break; // not an MP4 box
    let size = u32(head, 0);
    if (size === 1) {
      if (head.length < 16) break;
      size = u32(head, 8) * 0x100000000 + u32(head, 12);
    } else if (size === 0) {
      size = fileSize - offset; // runs to the end of the file
    }
    if (size < 8) break;
    types.push(type);
    offset += size;
  }
  return types;
}

/** True for the fragmented (streaming) MP4 layout. */
export function isFragmentedLayout(types: string[]): boolean {
  return types.includes("moof");
}
