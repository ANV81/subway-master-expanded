'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const json = p => JSON.parse(read(p));
const exists = p => assert(fs.existsSync(path.join(root, p)), 'Missing runtime asset: ' + p);

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

function assertIds(ids, limit, label) {
  assert(Array.isArray(ids), label + ' must be an array');
  assert(ids.every(id => Number.isInteger(id) && id >= 0 && id < limit), label + ' contains invalid IDs');
  assert.equal(new Set(ids).size, ids.length, label + ' contains duplicate IDs');
}

// Draw maps now contain geometry-only track points as well as station IDs.
// The loader rebuilds these derived maps; recognize only canonical, bounded
// coordinate keys, never treat them as passenger station references.
function validCoordinate(p) {
  return p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 &&
    Number.isFinite(p.lng) && Math.abs(p.lng) <= 180;
}
function coordinateKey(p) {
  return '@track:' + Number(p.lat.toFixed(7)) + ',' + Number(p.lng.toFixed(7));
}
function validDrawPoint(p, stations) {
  if (Number.isInteger(p)) return p >= 0 && !!stations[p];
  if (typeof p !== 'string' || !p.startsWith('@track:')) return false;
  const parts = p.slice(7).split(',');
  if (parts.length !== 2 || parts.some(v=>v==='')) return false;
  const coordinate = {lat:Number(parts[0]),lng:Number(parts[1])};
  return validCoordinate(coordinate) && coordinateKey(coordinate) === p;
}
function validateLoop(line, stations, label) {
  const loop = line.loop_path;
  if (loop === undefined) return;
  assert(loop && ['both','forward','reverse'].includes(loop.direction) &&
    Array.isArray(loop.points) && loop.points.length >= 2, label + ': invalid loop path');
  const served = new Set(line.stations);
  assert(served.size >= 2 && served.has(loop.points[0]) && served.has(loop.points.at(-1)),
    label + ': loop must begin and end at served stations');
  assert(loop.points.every(p=>Number.isInteger(p) ? p >= 0 && stations[p]?.active : validCoordinate(p)),
    label + ': invalid loop point');
  const keys = loop.points.map(p=>Number.isInteger(p)?String(p):coordinateKey(p));
  assert(keys.every((key,i)=>i===0 || key!==keys[i-1]), label + ': repeated consecutive loop point');
  assert(line.stations.every(id=>loop.points.includes(id)), label + ': loop misses a served station');
  if (loop.terminals !== undefined) {
    assertIds(loop.terminals,stations.length,label + ': loop terminals');
    assert(loop.terminals.every(id=>served.has(id)&&stations[id].active),label + ': invalid loop terminal');
  }
}

try {
  const settings = vm.createContext({});
  vm.runInContext(read('js/subway-settings.js'), settings);
  const nyc = new Set(Object.keys(settings.EMPLOYMENT_BY_BOROUGH_MODIFIERS));
  vm.runInContext(read('js/subway-metro-data.js'), settings);
  const rows = settings.VOXELS_DIM_LAT, cols = settings.VOXELS_DIM_LNG;
  const grid = json('json/demand.json');
  assert.equal(grid.length, rows, 'Demand latitude dimension mismatch');
  const packed = zlib.gunzipSync(fs.readFileSync(path.join(root, 'json/demand.u32.gz')));
  assert.equal(packed.length, rows * cols * 4, 'Packed demand dimensions mismatch');
  grid.forEach((row, i) => {
    assert.equal(row.length, cols, 'Demand longitude dimension mismatch at row ' + i);
    row.forEach((v, j) => {
      if (!Number.isFinite(v) || v < 0) throw new Error('Invalid demand at ' + i + ',' + j);
      if (v !== packed.readUInt32LE((i * cols + j) * 4) / 100) throw new Error('Packed demand drift at ' + i + ',' + j + '; run npm run pack-demand');
    });
  });

  const html = read('index.html');
  for (const page of ['index.html', 'drive3d/index.html']) {
    for (const match of read(page).matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/gi)) {
      const asset = match[1];
      assert(!/^https?:/i.test(asset), 'External runtime library: ' + asset);
      // Query strings and fragments are URL metadata, not part of a local filename.
      const assetPath = asset.split(/[?#]/)[0];
      assert(assetPath, 'Empty runtime asset path: ' + asset);
      exists(path.join(path.dirname(page), assetPath));
    }
  }
  exists('drive3d/index.html');
  for (const file of walk('vendor').filter(f => f.endsWith('.css'))) {
    for (const match of read(file).matchAll(/url\(["']?([^)"']+)/g)) {
      const asset = match[1].split(/[?#]/)[0];
      if (asset && !asset.startsWith('data:') && !asset.startsWith('http')) exists(path.join(path.dirname(file), asset));
    }
  }
  for (const file of walk('js').filter(f => /subway-.*\.js$/.test(f))) {
    for (const match of read(file).matchAll(/["']((?:json|geojson|tools)\/[^"']+\.(?:json|geojson|gz|png))["']/g)) exists(match[1]);
  }
  // Zero bundled starting maps is valid until the replacement is supplied.
  const bundled = fs.existsSync(path.join(root, 'game-starters'))
    ? walk('game-starters').filter(f => f.endsWith('.json'))
    : [];
  for (const match of html.matchAll(/data-starter-file=["']([^"']+)["']/g)) {
    assert(/^game-starters\/[\w.-]+\.json$/.test(match[1]), 'Invalid starter path: ' + match[1]);
    exists(match[1]);
  }
  const fixtures = walk('tools/test-fixtures/legacy-starters').filter(f => f.endsWith('.json'));
  assert.equal(fixtures.length, 3, 'Missing legacy regression fixtures');
  for (const file of [...bundled, ...fixtures]) {
    const d = json(file);
    assert(Array.isArray(d.lines) && Array.isArray(d.stations) && Array.isArray(d.transfers), file + ': invalid top-level arrays');
    d.lines.forEach((l, id) => {
      assert.equal(l.id, id, file + ': line ID must match position');
      assert(typeof l.name === 'string' && typeof l.html === 'string' && typeof l.css === 'string', file + ': invalid line labels');
      assert(/^#[\da-f]{6}$/i.test(l.color_bg) && /^#[\da-f]{6}$/i.test(l.color_text), file + ': invalid line color');
      assertIds(l.stations, d.stations.length, file + ': line stations');
      assert(Array.isArray(l.draw_map) && l.draw_map.every(s => validDrawPoint(s,d.stations)), file + ': invalid draw map points');
      validateLoop(l,d.stations,file + ': ' + l.name);
      for (const s of l.stations) assert(d.stations[s].active && d.stations[s].lines.includes(id), file + ': dangling station membership');
      if (l.is_connector) assert(d.lines.some(p => p.name === l.connector_parent && !p.is_connector), file + ': missing connector parent');
    });
    d.stations.forEach((s, id) => {
      assert.equal(s.id, id, file + ': station ID must match position');
      assert(Number.isFinite(s.lat) && Math.abs(s.lat) <= 90 && Number.isFinite(s.lng) && Math.abs(s.lng) <= 180 &&
        typeof s.name === 'string' && typeof s.info === 'string' && typeof s.active === 'boolean', file + ': invalid station');
      assertIds(s.lines, d.lines.length, file + ': station lines');
      for (const line of s.lines) assert(s.active && d.lines[line].stations.includes(id), file + ': dangling line reference');
    });
    d.transfers.forEach(t => assert(Number.isInteger(t.s) && Number.isInteger(t.e) && t.s !== t.e &&
      d.stations[t.s]?.active && d.stations[t.e]?.active, file + ': invalid/inactive transfer endpoint'));
    console.log('Validated ' + file);
  }

  const features = json('geojson/neighborhoods.geojson').features;
  const countyKeys = new Set(features.map(f => f.properties.borough).filter(b => !nyc.has(b)));
  const modifiers = Object.keys(settings.EMPLOYMENT_BY_BOROUGH_MODIFIERS).filter(b => !nyc.has(b));
  assert.deepEqual([...countyKeys].sort(), modifiers.sort(), 'Metro county modifiers do not match neighborhoods');
  assert(modifiers.every(k => Number.isFinite(settings.EMPLOYMENT_BY_BOROUGH_MODIFIERS[k]) && settings.EMPLOYMENT_BY_BOROUGH_MODIFIERS[k] >= 0));

  const pythonCandidates = process.platform === 'win32' ? [['py','-3'], ['python']] : [['python3'], ['python']];
  const python = pythonCandidates.find(([exe, ...args]) => spawnSync(exe, [...args, '--version']).status === 0);
  assert(python, 'Python 3 is required for syntax validation');
  const [exe, ...args] = python;
  const scripts = walk('tools').filter(f => f.endsWith('.py') && !f.includes('metro_cache'));
  const compile = spawnSync(exe, [...args, '-m', 'py_compile', ...scripts], { cwd: root, encoding: 'utf8' });
  assert.equal(compile.status, 0, compile.stderr || 'Python compilation failed');
  for (const file of [...walk('js'), ...walk('tools'), ...walk('vendor'), ...walk('drive3d')].filter(f => f.endsWith('.js'))) {
    const result = spawnSync(process.execPath, ['--check', file], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, file + ': ' + result.stderr);
  }
  console.log('Validated ' + rows + ' × ' + cols + ' demand cells, packed grid, assets, ' + features.length + ' neighborhoods, ' + modifiers.length + ' county modifiers, and JS/Python syntax.');
} catch (err) {
  console.error('Validation failed: ' + err.message);
  process.exitCode = 1;
}
