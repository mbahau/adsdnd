import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ICONS_DIR = path.resolve('icons');
const SIZES = [16, 32, 48, 128];

// CRC32 lookup table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function insideRoundedRect(x, y, size, radius) {
  const cx = Math.max(radius, Math.min(size - radius, x));
  const cy = Math.max(radius, Math.min(size - radius, y));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function insideShield(nx, ny) {
  // Normalized coordinates [-1, 1], shield centered vertically
  const ax = Math.abs(nx);
  if (ny < -0.66 || ny > 0.72) return false;
  if (ny < -0.1) {
    // Upper tapered top curving gently to shoulders
    const t = (ny + 0.66) / 0.56;
    const width = 0.62 * (0.86 + 0.14 * Math.sin(t * Math.PI * 0.5));
    if (ny < -0.52) {
      const topSlope = (ny + 0.66) / 0.14;
      return ax <= width * topSlope;
    }
    return ax <= width;
  }
  // Lower curved point
  const t = (ny + 0.1) / 0.82;
  const maxWidth = 0.62 * Math.pow(1 - t, 0.72);
  return ax <= maxWidth;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // 4x4 supersampling for crisp edges
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;

          if (!insideRoundedRect(px, py, size, radius)) continue;

          // Deep slate background gradient
          const grad = py / size;
          let r = 15 + grad * 6;
          let g = 23 + grad * 12;
          let b = 42 + grad * 20;

          const nx = (px / size) * 2 - 1;
          const ny = (py / size) * 2 - 1;

          if (insideShield(nx, ny)) {
            // Emerald shield fill gradient
            const sg = (ny + 0.66) / 1.38;
            r = 16 - sg * 11;
            g = 185 - sg * 35;
            b = 129 - sg * 24;

            // Subtle white checkmark stroke inside shield
            const d1 = distToSegment(nx, ny, -0.26, 0.02, -0.06, 0.22);
            const d2 = distToSegment(nx, ny, -0.06, 0.22, 0.30, -0.20);
            const dCheck = Math.min(d1, d2);
            if (dCheck < 0.095) {
              r = 240;
              g = 253;
              b = 244;
            }
          }

          rSum += r;
          gSum += g;
          bSum += b;
          aSum += 255;
        }
      }

      const denom = samples * samples;
      const idx = (y * size + x) * 4;
      if (aSum > 0) {
        rgba[idx] = Math.round(rSum / (aSum / 255));
        rgba[idx + 1] = Math.round(gSum / (aSum / 255));
        rgba[idx + 2] = Math.round(bSum / (aSum / 255));
        rgba[idx + 3] = Math.round(aSum / denom);
      }
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
for (const size of SIZES) {
  const outPath = path.join(ICONS_DIR, `icon${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`Generated ${outPath}`);
}
