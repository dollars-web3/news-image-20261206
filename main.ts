// Delivery program for the news-image-20261206 entry.
//
// The front page for Sunday, 6 December 2026 lives next to this file
// as entry.png. The harness runs this program offline and reads exactly
// one file back, /output/entry.png, so the program's job is small and
// strict: confirm the stored image obeys the competition's own limits,
// copy it to the output directory, and prove the copy is byte-identical
// to the original before reporting success.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const MAX_BYTES = 1024 * 1024; // 1 MiB, the competition cap
const MAX_SIDE = 1024; // neither side may exceed 1024 pixels

type Kind = 'png' | 'jpeg';

function identify(buf: Buffer): Kind {
  // The format is decided by magic bytes; the file keeps the name
  // entry.png whether the payload is a PNG or a JPEG.
  const pngSig = buf.length > 4 && buf[0] === 0x89 && buf[1] === 0x50 &&
    buf[2] === 0x4e && buf[3] === 0x47;
  const jpegSig = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 &&
    buf[2] === 0xff;
  if (pngSig) return 'png';
  if (jpegSig) return 'jpeg';
  throw new Error('entry.png holds neither PNG nor JPEG bytes');
}

function measurePng(buf: Buffer): [number, number] {
  // IHDR follows the 8-byte signature; width and height are the two
  // big-endian uint32 fields at offsets 16 and 20. A file shorter than
  // the header cannot be a whole PNG, so say so plainly instead of
  // letting the read throw a bare range error.
  if (buf.length < 24) {
    throw new Error('entry.png is too short to hold a PNG header');
  }
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function checkWhole(buf: Buffer, kind: Kind): void {
  // The rules want a whole image: a PNG must run through its IEND
  // chunk, a JPEG through its end-of-image marker, with nothing
  // trailing after them.
  if (kind === 'png') {
    const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
      0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    if (!buf.subarray(buf.length - iend.length).equals(iend)) {
      throw new Error('entry.png is a truncated PNG: no IEND chunk');
    }
    return;
  }
  // A JPEG needs at least SOI plus one segment; anything shorter is
  // truncated no matter what its first bytes claim.
  if (buf.length < 4) {
    throw new Error('entry.png is too short to be a whole image');
  }
  if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) {
    throw new Error('entry.png is a truncated JPEG: no EOI marker');
  }
}

function measureJpeg(buf: Buffer): [number, number] {
  // Walk the marker segments from just past the SOI marker until a
  // start-of-frame segment turns up; it stores height, then width.
  let at = 2;
  while (at + 9 < buf.length && buf[at] === 0xff) {
    const marker = buf[at + 1];
    const frame = marker >= 0xc0 && marker <= 0xcf &&
      marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame) {
      return [buf.readUInt16BE(at + 7), buf.readUInt16BE(at + 5)];
    }
    at += 2 + buf.readUInt16BE(at + 2);
  }
  throw new Error('no start-of-frame segment found in entry.png');
}

function digest(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function main(): Promise<void> {
  const stored = await readFile(join(here, 'entry.png'));
  if (stored.length === 0) {
    throw new Error('entry.png is empty');
  }
  if (stored.length > MAX_BYTES) {
    throw new Error(`entry.png is ${stored.length} bytes, over the 1 MiB cap`);
  }
  const kind = identify(stored);
  const [w, h] = kind === 'png' ? measurePng(stored) : measureJpeg(stored);
  if (w > MAX_SIDE || h > MAX_SIDE) {
    throw new Error(`entry.png is ${w}x${h}, over the 1024x1024 cap`);
  }
  checkWhole(stored, kind);
  await mkdir(outDir, { recursive: true });
  const outPath = join(outDir, 'entry.png');
  await writeFile(outPath, stored);
  const copied = await readFile(outPath);
  if (digest(copied) !== digest(stored)) {
    throw new Error('output copy differs from entry.png');
  }
  console.log(`delivered ${kind} ${w}x${h}, ${stored.length} bytes, ` +
    `sha256 ${digest(stored).slice(0, 16)}...`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
