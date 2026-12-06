const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0))
  ]);
}

function sdRoundedRect(px, py, cx, cy, halfW, halfH, r) {
  const dx = Math.abs(px - cx) - (halfW - r);
  const dy = Math.abs(py - cy) - (halfH - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom === 0 ? 0 : Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = Math.round(Math.min(255, buf[idx + 3] + a * 255 * (1 - buf[idx + 3] / 255)));
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const center = size / 2;

  // Rounded dark square (#18181b)
  const bgHalf = size * 0.48;
  const bgRadius = size * 0.22;

  // Inner rounded border (#f4f4f5)
  const frameHalf = size * 0.30;
  const frameRadius = size * 0.14;
  const frameStroke = Math.max(1.5, size * 0.055);

  // Play triangle
  const tx1 = size * 0.41;
  const ty1 = size * 0.36;
  const tx2 = size * 0.65;
  const ty2 = size * 0.50;
  const tx3 = size * 0.41;
  const ty3 = size * 0.64;

  // Red diagonal slash (#ef4444)
  const sx1 = size * 0.18;
  const sy1 = size * 0.82;
  const sx2 = size * 0.82;
  const sy2 = size * 0.18;
  const slashRadius = Math.max(2, size * 0.045);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const idx = (y * size + x) * 4;

      // Background rounded rect
      const bgDist = sdRoundedRect(px, py, center, center, bgHalf, bgHalf, bgRadius);
      if (bgDist < 0.75) {
        const bgAlpha = Math.max(0, Math.min(1, 0.75 - bgDist));
        buf[idx] = 24;
        buf[idx + 1] = 24;
        buf[idx + 2] = 27;
        buf[idx + 3] = Math.round(bgAlpha * 255);
      }

      // Inner frame stroke
      const frameDist = Math.abs(
        sdRoundedRect(px, py, center, center, frameHalf, frameHalf, frameRadius)
      );
      if (frameDist < frameStroke * 0.5 + 0.75) {
        const alpha = Math.max(0, Math.min(1, frameStroke * 0.5 + 0.75 - frameDist));
        blendPixel(buf, idx, 244, 244, 245, alpha);
      }

      // Play triangle (2x2 supersampling for clean edges)
      let triHits = 0;
      for (const ox of [0.25, 0.75]) {
        for (const oy of [0.25, 0.75]) {
          if (pointInTriangle(x + ox, y + oy, tx1, ty1, tx2, ty2, tx3, ty3)) {
            triHits++;
          }
        }
      }
      if (triHits > 0) {
        blendPixel(buf, idx, 244, 244, 245, triHits / 4);
      }

      // Diagonal red slash
      const slashDist = sdSegment(px, py, sx1, sy1, sx2, sy2);
      if (slashDist < slashRadius + 0.75) {
        const alpha = Math.max(0, Math.min(1, slashRadius + 0.75 - slashDist));
        blendPixel(buf, idx, 239, 68, 68, alpha);
      }
    }
  }

  return encodePNG(size, size, buf);
}

function main() {
  const outDir = path.resolve(__dirname, "..", "ig-no-reels");
  fs.mkdirSync(outDir, { recursive: true });

  for (const size of [48, 128]) {
    const png = renderIcon(size);
    const outPath = path.join(outDir, `icon-${size}.png`);
    fs.writeFileSync(outPath, png);
    console.log(`Generated ${outPath} (${png.length} bytes)`);
  }
}

main();
