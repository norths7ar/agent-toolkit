import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const iconsDir = path.join(distDir, "icons");

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

function renderIconPng(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: None

    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const cx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const cy = Math.max(radius - y, 0, y - (size - 1 - radius));
      const dist = Math.hypot(cx, cy);

      if (dist > radius + 0.6) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const alpha = dist <= radius - 0.6 ? 255 : Math.round(((radius + 0.6 - dist) / 1.2) * 255);

      // Soft Gemini-inspired blue gradient
      const t = (x + y) / (2 * size);
      let r = Math.round(37 + t * 32);
      let g = Math.round(99 + t * 44);
      let b = Math.round(235 + t * 14);

      // Minimal notebook glyph (cover outline + spine + page lines)
      const nx = x / size;
      const ny = y / size;
      const inBook = nx >= 0.27 && nx <= 0.75 && ny >= 0.2 && ny <= 0.8;
      const inInner = nx >= 0.34 && nx <= 0.68 && ny >= 0.27 && ny <= 0.73;
      const isSpine = nx >= 0.36 && nx <= 0.42 && ny >= 0.25 && ny <= 0.75;
      const isLine1 = nx >= 0.47 && nx <= 0.64 && ny >= 0.4 && ny <= 0.45;
      const isLine2 = nx >= 0.47 && nx <= 0.61 && ny >= 0.54 && ny <= 0.59;

      if ((inBook && !inInner) || isSpine || isLine1 || isLine2) {
        r = 255;
        g = 255;
        b = 255;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = Math.max(0, Math.min(255, alpha));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function run(): Promise<void> {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(iconsDir, { recursive: true });

  await Promise.all([
    build({
      entryPoints: [path.join(rootDir, "src/main-world.ts")],
      outfile: path.join(distDir, "main-world.js"),
      bundle: true,
      format: "iife",
      target: "chrome120",
      minify: false,
      sourcemap: false,
    }),
    build({
      entryPoints: [path.join(rootDir, "src/content.ts")],
      outfile: path.join(distDir, "content.js"),
      bundle: true,
      format: "iife",
      target: "chrome120",
      minify: false,
      sourcemap: false,
    }),
    build({
      entryPoints: [path.join(rootDir, "src/background.ts")],
      outfile: path.join(distDir, "background.js"),
      bundle: true,
      format: "esm",
      target: "chrome120",
      minify: false,
      sourcemap: false,
    }),
    copyFile(path.join(rootDir, "public/manifest.json"), path.join(distDir, "manifest.json")),
    writeFile(path.join(iconsDir, "icon-16.png"), renderIconPng(16)),
    writeFile(path.join(iconsDir, "icon-48.png"), renderIconPng(48)),
    writeFile(path.join(iconsDir, "icon-128.png"), renderIconPng(128)),
  ]);

  console.log("Built Gemini Notebook Dock -> dist/");
}

run().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
