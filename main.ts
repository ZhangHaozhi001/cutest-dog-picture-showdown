// Cutest Dog Picture Showdown - writes the dog image to /output/entry.png
//
// The photograph ships in this repository as dog.jpg (1024x1024 JPEG,
// 153,214 bytes). The competition gate accepts a whole PNG or JPEG in
// /output/entry.png, so the program validates the asset against the gate
// and copies its bytes verbatim - no re-encoding, so the judged bytes are
// exactly the generated photograph.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GATE_MAX_BYTES = 1_048_576; // 1 MiB

const here = dirname(fileURLToPath(import.meta.url));
const bytes = readFileSync(join(here, "dog.jpg"));

// Self-check before writing: size inside the gate, and a whole JPEG
// (SOI marker FFD8 at the head, EOI marker FFD9 at the tail).
if (bytes.length < 1 || bytes.length > GATE_MAX_BYTES) {
  throw new Error(`image size ${bytes.length} is outside the 1 MiB gate`);
}
const isJpeg =
  bytes[0] === 0xff &&
  bytes[1] === 0xd8 &&
  bytes[bytes.length - 2] === 0xff &&
  bytes[bytes.length - 1] === 0xd9;
// A whole PNG starts with the full 8-byte signature, not just 0x89 0x50.
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng =
  bytes.length >= PNG_SIGNATURE.length &&
  PNG_SIGNATURE.every((b, i) => bytes[i] === b);
if (!isJpeg && !isPng) {
  throw new Error("image is neither a whole JPEG nor a PNG");
}

// The gate also caps the frame at 1024x1024. For a JPEG, read the frame
// size out of the first start-of-frame segment instead of trusting the
// asset name or metadata. Walk the marker segments: markers 0xD0-0xD7
// (RSTn), 0x01 (TEM) and 0xD8 (SOI) carry no length field, 0xFF bytes are
// padding, and every other marker is followed by a 2-byte length that
// covers the length field itself.
if (isJpeg) {
  let off = 2;
  let dims: [number, number] | null = null;
  while (off + 4 <= bytes.length) {
    if (bytes[off] !== 0xff) break;
    const marker = bytes[off + 1];
    if (marker === 0xff) {
      off += 1;
      continue;
    }
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      off += 2;
      continue;
    }
    const segLen = bytes.readUInt16BE(off + 2);
    if (segLen < 2) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (off + 9 > bytes.length) break;
      const height = bytes.readUInt16BE(off + 5);
      const width = bytes.readUInt16BE(off + 7);
      dims = [width, height];
      break;
    }
    off += 2 + segLen;
  }
  if (!dims) {
    throw new Error("no JPEG start-of-frame segment found");
  }
  if (dims[0] > 1024 || dims[1] > 1024) {
    throw new Error(`image frame ${dims[0]}x${dims[1]} exceeds the 1024x1024 gate`);
  }
}

// For a PNG, the frame size sits in the IHDR chunk that follows the
// 8-byte signature: a 4-byte length, the "IHDR" tag, then width and
// height as big-endian 32-bit integers at offsets 16 and 20.
if (isPng) {
  if (bytes.length < 24 || bytes.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("no PNG IHDR chunk found");
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width > 1024 || height > 1024) {
    throw new Error(`image frame ${width}x${height} exceeds the 1024x1024 gate`);
  }
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
writeFileSync(outPath, bytes);

// Read back and verify: the judged file must be the photograph, byte for byte.
const back = readFileSync(outPath);
if (!back.equals(bytes)) {
  throw new Error("read-back does not match the source image bytes");
}
console.log(`wrote ${bytes.length} bytes to ${outPath}`);
