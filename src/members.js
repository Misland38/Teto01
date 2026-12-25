// Szarufakiosztás a tetőlapokra, műveletközpontú elemmodellel.
//
// Minden szarufa: nyersanyag (keresztmetszet, hossz) + műveletlista,
// minden művelethez szerszámmal. Ebből készül később a BTL-export,
// nem a kész 3D test visszafejtéséből.

function pointInPolygon(p, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

// Az ereszre merőleges sugár legtávolabbi kilépési pontja a lap alaprajzából.
function rayExitDistance(origin, dir, polygon) {
  const ts = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const det = dir.x * ey - dir.y * ex;
    if (Math.abs(det) < 1e-12) continue;
    const t = ((a.x - origin.x) * ey - (a.y - origin.y) * ex) / det;
    const u = ((a.x - origin.x) * dir.y - (a.y - origin.y) * dir.x) / det;
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  ts.sort((p, q) => p - q);
  let best = 0;
  let prev = 0;
  for (const t of ts) {
    const mid = {
      x: origin.x + dir.x * ((prev + t) / 2),
      y: origin.y + dir.y * ((prev + t) / 2),
    };
    if (t - prev > 1e-9 && pointInPolygon(mid, polygon)) best = t;
    prev = t;
  }
  return best;
}

export function layoutRafters(roof, options = {}) {
  const spacing = options.spacing ?? 0.9;
  const width = options.width ?? 0.08;
  const depth = options.depth ?? 0.2;
  const members = [];

  for (const face of roof.faces) {
    const edge = roof.edges[face.edgeIndex];
    if (!edge || edge.gable) continue;
    const pitchRad = (edge.pitch * Math.PI) / 180;
    // Eresz irány és befelé mutató alaprajzi irány.
    const ex = (edge.b.x - edge.a.x) / edge.len;
    const ey = (edge.b.y - edge.a.y) / edge.len;
    const inward = { x: edge.nx, y: edge.ny };
    // A lap ereszéle (kinyúlással együtt) a lap első két pontja.
    const eaveA = face.points[0];
    const eaveB = face.points[1];
    const eaveLen = Math.hypot(eaveB.x - eaveA.x, eaveB.y - eaveA.y);

    for (let u = spacing / 2; u < eaveLen - 0.04; u += spacing) {
      const origin = { x: eaveA.x + ex * u, y: eaveA.y + ey * u };
      const run = rayExitDistance(origin, inward, face.points);
      if (run < 0.2) continue;
      const length = run / Math.cos(pitchRad);
      const start = {
        x: origin.x,
        y: origin.y,
        z: eaveA.z + ((eaveB.z - eaveA.z) * u) / eaveLen,
      };
      const end = {
        x: origin.x + inward.x * run,
        y: origin.y + inward.y * run,
        z: start.z + run * Math.tan(pitchRad),
      };
      members.push({
        type: 'rafter',
        edgeIndex: face.edgeIndex,
        position: u,
        width,
        depth,
        length,
        pitch: edge.pitch,
        start,
        end,
        operations: [
          { type: 'sawCut', end: 'eave', angle: edge.pitch, tool: 'saw' },
          { type: 'sawCut', end: 'ridge', angle: 90 - edge.pitch, tool: 'saw' },
        ],
      });
    }
  }
  return members;
}
