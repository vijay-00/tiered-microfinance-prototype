/**
 * Builds the dashboard's Tamil Nadu district map from Guneet Narula's
 * district boundaries (MIT licence):
 * https://github.com/guneetnarula/indian-district-boundaries
 *   topojson/state-wise/tamilnadu.json
 *
 * Usage: node scripts/map/build-tamilnadu.cjs <path to tamilnadu.json>
 *
 * Decodes the TopoJSON, simplifies each shared border once (so neighbouring
 * districts still meet exactly), projects longitude and latitude onto a flat
 * map 1000 units wide, and writes src/data/map/tamilnadu.json: each district's
 * name and its outline rings, ready to draw as SVG and to hit-test points.
 */
const fs = require('fs');
const path = require('path');

const source = process.argv[2];
if (!source) {
  console.error('Usage: node scripts/map/build-tamilnadu.cjs <path to tamilnadu.json>');
  process.exit(1);
}
const topo = JSON.parse(fs.readFileSync(source, 'utf8'));
const [sx, sy] = topo.transform.scale;
const [tx, ty] = topo.transform.translate;

// Every arc in longitude and latitude.
const arcs = topo.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [x * sx + tx, y * sy + ty];
  });
});

// The projection: equirectangular, squeezed by the cosine of the middle latitude.
let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
for (const arc of arcs) for (const [lng, lat] of arc) {
  minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng);
  minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
}
const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
const WIDTH = 1000;
const k = WIDTH / ((maxLng - minLng) * kx);
const HEIGHT = Math.round((maxLat - minLat) * k);
const project = ([lng, lat]) => [(lng - minLng) * kx * k, (maxLat - lat) * k];

// Douglas-Peucker, on projected points, ends kept.
const TOLERANCE = 0.9;
function simplify(points) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const [px, py] = points[i];
      const d = Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > TOLERANCE) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
const simplified = arcs.map((arc) => simplify(arc.map(project)));
const arcPoints = (i) => (i >= 0 ? simplified[i] : [...simplified[~i]].reverse());

function ring(indexes) {
  const out = [];
  indexes.forEach((i, n) => {
    const pts = arcPoints(i);
    out.push(...(n === 0 ? pts : pts.slice(1)));
  });
  return out;
}

const object = Object.values(topo.objects)[0];
const districts = object.geometries
  .map((g) => {
    const polygons = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
    const rings = polygons
      .flatMap((polygon) => polygon.map(ring))
      .filter((r) => r.length >= 4)
      .map((r) => r.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
    return { name: g.properties.district, rings };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const out = {
  source: 'Guneet Narula, indian-district-boundaries (MIT licence), districts recognised in 2019',
  width: WIDTH,
  height: HEIGHT,
  projection: { minLng, maxLat, kx, k },
  districts,
};
const target = path.join(__dirname, '../../src/data/map/tamilnadu.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(out));
const points = districts.reduce((t, d) => t + d.rings.reduce((u, r) => u + r.length / 2, 0), 0);
console.log(`${districts.length} districts, ${points} points, ${fs.statSync(target).size} bytes, ${WIDTH}x${HEIGHT}`);
