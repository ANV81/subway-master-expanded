// Keep the canonical JSON grid for regeneration and validation; ship the
// compressed little-endian cent-unit grid for efficient browser loading.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.resolve(__dirname, '..');
const grid = JSON.parse(fs.readFileSync(path.join(root, 'json/demand.json')));
const rows = grid.length, cols = grid[0].length;
const bytes = Buffer.alloc(rows * cols * 4);
for (let i = 0; i < rows; i++) {
  if (grid[i].length !== cols) throw new Error('Nonrectangular demand grid');
  for (let j = 0; j < cols; j++) {
    const v = grid[i][j], cents = Math.round(v * 100);
    if (!Number.isFinite(v) || v < 0 || cents > 0xffffffff || cents / 100 !== v) {
      throw new Error('Demand value is not a nonnegative, representable cent-unit: ' + i + ',' + j);
    }
    bytes.writeUInt32LE(cents, (i * cols + j) * 4);
  }
}
const packed = zlib.gzipSync(bytes, { level: 9 });
fs.writeFileSync(path.join(root, 'json/demand.u32.gz'), packed);
console.log('Packed demand grid: ' + packed.length + ' bytes');
