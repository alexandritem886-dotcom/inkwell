import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'icons');
await mkdir(outDir, { recursive: true });

function iconSvg({ rounded = true, scale = 1 } = {}) {
  const bg = rounded
    ? `<rect x="0" y="0" width="512" height="512" rx="116" fill="url(#bg)"/>
       <rect x="26" y="26" width="460" height="460" rx="94" fill="none" stroke="#f1c692" stroke-opacity=".42" stroke-width="6"/>`
    : `<rect x="0" y="0" width="512" height="512" fill="url(#bg)"/>`;
  const s = scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2d5a4c"/>
      <stop offset="1" stop-color="#16332b"/>
    </linearGradient>
    <linearGradient id="ink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fbf6ea"/>
      <stop offset="1" stop-color="#e8dfcb"/>
    </linearGradient>
  </defs>
  ${bg}
  <g transform="translate(256 256) scale(${s}) translate(-256 -256)">
    <rect x="176" y="132" width="160" height="26" rx="9" fill="url(#ink)"/>
    <rect x="176" y="354" width="160" height="26" rx="9" fill="url(#ink)"/>
    <rect x="232" y="132" width="48" height="248" rx="6" fill="url(#ink)"/>
    <circle cx="344" cy="338" r="18" fill="#d9794f"/>
    <path d="M344 292 L357 319 L344 338 L331 319 Z" fill="#d9794f" opacity=".9"/>
  </g>
</svg>`;
}

const svgMain = iconSvg({ rounded: true, scale: 1 });
await writeFile(path.join(outDir, 'icon.svg'), svgMain, 'utf8');

async function render(svg, size, file) {
  await sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(outDir, file));
  console.log('wrote', file);
}

await render(svgMain, 192, 'icon-192.png');
await render(svgMain, 512, 'icon-512.png');
await render(iconSvg({ rounded: false, scale: 0.72 }), 512, 'maskable-512.png');
await render(iconSvg({ rounded: false, scale: 0.95 }), 180, 'apple-touch-icon.png');
await render(svgMain, 32, 'favicon-32.png');
