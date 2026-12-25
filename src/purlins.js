// Szelemenek kézi elhelyezése a Szaruzat fülön.
// Típusok: 'talp' (talpszelemen az ereszvonalon), 'kozep' (középszelemen
// a tetőlap alatt, az eresszel párhuzamosan), 'tarej' (taréjszelemen a
// gerincvonal alatt). A szelemen paraméteresen tárolódik, így a tető
// módosításakor követi a geometriát.

export const PURLIN_TYPES = {
  talp: 'Talpszelemen',
  kozep: 'Középszelemen',
  tarej: 'Taréjszelemen',
};

// Visszaadja a szelemen tengelyének két végpontját (x, y, z) és hosszát,
// vagy null-t, ha az adott geometrián nem helyezhető el.
export function purlinSegment(roof, purlin, eaveHeight) {
  if (purlin.type === 'talp') {
    const edge = roof.edges[purlin.edgeIndex];
    if (!edge) return null;
    const z = eaveHeight - purlin.height / 2;
    return {
      start: { x: edge.a.x, y: edge.a.y, z },
      end: { x: edge.b.x, y: edge.b.y, z },
      length: edge.len,
    };
  }

  if (purlin.type === 'tarej') {
    // A tárolt végpontokhoz legközelebbi gerincszakasz.
    const ridges = roof.skeletonEdges.filter((e) => e.kind === 'ridge');
    if (ridges.length === 0) return null;
    let best = null;
    let bestDist = Infinity;
    for (const r of ridges) {
      const d =
        Math.hypot(r.a.x - purlin.a.x, r.a.y - purlin.a.y) +
        Math.hypot(r.b.x - purlin.b.x, r.b.y - purlin.b.y);
      const dSwap =
        Math.hypot(r.a.x - purlin.b.x, r.a.y - purlin.b.y) +
        Math.hypot(r.b.x - purlin.a.x, r.b.y - purlin.a.y);
      if (Math.min(d, dSwap) < bestDist) {
        bestDist = Math.min(d, dSwap);
        best = r;
      }
    }
    const drop = (purlin.rafterDepth ?? 0.2) + purlin.height / 2;
    return {
      start: { x: best.a.x, y: best.a.y, z: best.a.z - drop },
      end: { x: best.b.x, y: best.b.y, z: best.b.z - drop },
      length: Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y),
    };
  }

  if (purlin.type === 'kozep') {
    const edge = roof.edges[purlin.edgeIndex];
    const face = roof.faces.find((f) => f.edgeIndex === purlin.edgeIndex);
    if (!edge || edge.gable || !face) return null;
    // A lap legnagyobb befelé mért távolsága az ereszvonaltól.
    const dist = (p) => edge.nx * (p.x - edge.a.x) + edge.ny * (p.y - edge.a.y);
    const maxRun = Math.max(...face.points.map(dist));
    const d = maxRun * purlin.fraction;
    if (d <= 0.05 || d >= maxRun - 0.01) return null;
    // Az eresszel párhuzamos, d távolságú egyenes metszése a lap alaprajzával.
    const hits = [];
    for (let i = 0; i < face.points.length; i++) {
      const a = face.points[i];
      const b = face.points[(i + 1) % face.points.length];
      const da = dist(a) - d;
      const db = dist(b) - d;
      if ((da < 0 && db < 0) || (da > 0 && db > 0)) continue;
      if (Math.abs(da - db) < 1e-12) continue;
      const t = da / (da - db);
      hits.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    if (hits.length < 2) return null;
    const ex = (edge.b.x - edge.a.x) / edge.len;
    const ey = (edge.b.y - edge.a.y) / edge.len;
    hits.sort((p, q) => p.x * ex + p.y * ey - (q.x * ex + q.y * ey));
    const start = hits[0];
    const end = hits[hits.length - 1];
    const z =
      eaveHeight +
      d * Math.tan((edge.pitch * Math.PI) / 180) -
      ((purlin.rafterDepth ?? 0.2) + purlin.height / 2);
    return {
      start: { x: start.x, y: start.y, z },
      end: { x: end.x, y: end.y, z },
      length: Math.hypot(end.x - start.x, end.y - start.y),
    };
  }

  return null;
}
