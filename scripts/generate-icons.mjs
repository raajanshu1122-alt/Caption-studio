// Generates all PWA icons from scripts/icon.svg.
// Run: npm run icons   (output is committed, so this only needs re-running when the art changes)
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = await readFile(path.join(root, "scripts/icon.svg"));
const outDir = path.join(root, "public/icons");
await mkdir(outDir, { recursive: true });

// "any" icons get rounded corners (transparent outside); maskable keeps full bleed
// because the launcher applies its own mask.
const roundedMask = (size) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${Math.round(size * 0.22)}" fill="#fff"/></svg>`,
  );

async function render(size, { rounded }) {
  let img = sharp(svg, { density: Math.ceil((72 * size) / 512) * 2 }).resize(size, size);
  if (rounded) img = img.composite([{ input: roundedMask(size), blend: "dest-in" }]);
  return img.png({ compressionLevel: 9 });
}

const jobs = [
  ["icon-192.png", 192, true],
  ["icon-512.png", 512, true],
  ["maskable-192.png", 192, false],
  ["maskable-512.png", 512, false],
  ["apple-touch-icon.png", 180, false], // iOS adds its own rounding
  ["favicon-32.png", 32, true],
];

for (const [name, size, rounded] of jobs) {
  await (await render(size, { rounded })).toFile(path.join(outDir, name));
  console.log(`icons: wrote public/icons/${name} (${size}x${size})`);
}
