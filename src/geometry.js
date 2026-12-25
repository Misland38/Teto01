// Weighted straight skeleton alapú tetőgenerálás.
//
// Bemenet: zárt poligon (ereszvonal, méterben), szakaszonként hajlásszög
// fokban, vagy null / 90 oromfal esetén. Minden eresz azonos magasságban van.
//
// Módszer: hullámfront-szimuláció. Minden szakasz a saját sebességével
// tolódik befelé: s = cot(alfa), mert d = z / tan(alfa). A csúcsok a két
// szomszédos mozgó egyenes metszéspontjaként mozognak. Események:
//  - szakasz-összeomlás (a szakasz hossza nullára csökken),
//  - osztódás (homorú csúcs nekimegy egy szemközti szakasznak).
// A csúcsok pályái adják a skeleton éleit (él, vápa, gerinc), a skeleton
// gráf lapjai pedig a tetőfelületek.

const EPS = 1e-9;

function signedArea(points) {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function segmentsIntersect(a, b, c, d) {
  const orient = (p, q, r) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

export function validatePolygon(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return 'Legalább 3 pont kell a poligonhoz.';
  }
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) {
      return 'Van két egybeeső szomszédos pont.';
    }
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) {
        return 'A poligon önmagát metszi.';
      }
    }
  }
  if (Math.abs(signedArea(points)) < 1e-6) return 'A poligon területe nulla.';
  return null;
}

// CCW sorrendre hozza a poligont, a hajlásszögeket a szakaszokkal együtt mozgatva.
function normalize(points, pitches) {
  if (signedArea(points) > 0) {
    return { points: points.slice(), pitches: pitches.slice() };
  }
  const n = points.length;
  const rp = [];
  const rPitch = [];
  for (let i = 0; i < n; i++) {
    rp.push(points[(n - i) % n]);
  }
  // Az új i-edik szakasz (rp[i] -> rp[i+1]) az eredeti (n-1-i)-edik szakasz fordítottja.
  for (let i = 0; i < n; i++) {
    rPitch.push(pitches[(n - 1 - i + n) % n]);
  }
  return { points: rp, pitches: rPitch };
}

export function computeRoof(inputPoints, inputPitches, options = {}) {
  const eaveHeight = options.eaveHeight ?? 0;
  const overhang = options.overhang ?? 0;
  const error = validatePolygon(inputPoints);
  if (error) throw new Error(error);

  const { points, pitches } = normalize(inputPoints, inputPitches);
  const n = points.length;

  // Szakaszonkénti adatok: befelé mutató normális (CCW poligonnál balra),
  // sebesség s = cot(alfa); oromfalnál s = 0 (a szakasz nem mozdul).
  const edges = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const pitch = pitches[i];
    const gable = pitch == null || pitch >= 89.9;
    edges.push({
      index: i,
      a,
      b,
      len,
      nx: -dy / len,
      ny: dx / len,
      speed: gable ? 0 : 1 / Math.tan((pitch * Math.PI) / 180),
      pitch: gable ? null : pitch,
      gable,
    });
  }

  // Skeleton gráf: csomópontok koordináta-kulccsal (az egybeesők összeolvadnak).
  const nodes = new Map();
  const graphEdges = [];
  const nodeKey = (x, y, z) =>
    `${Math.round(x * 1e6)},${Math.round(y * 1e6)},${Math.round(z * 1e6)}`;
  function addNode(x, y, z) {
    const key = nodeKey(x, y, z);
    if (!nodes.has(key)) nodes.set(key, { x, y, z });
    return key;
  }
  function addGraphEdge(k1, k2, kind, edgeIndex = null) {
    if (k1 === k2) return;
    graphEdges.push({ from: k1, to: k2, kind, edgeIndex });
  }
  for (const e of edges) {
    if (e.gable) continue; // az oromfal éle nem tetőlap-határ, a pályák fedik
    addGraphEdge(
      addNode(e.a.x, e.a.y, eaveHeight),
      addNode(e.b.x, e.b.y, eaveHeight),
      'eave',
      e.index,
    );
  }

  function velocity(prevEdge, nextEdge) {
    const e1 = edges[prevEdge];
    const e2 = edges[nextEdge];
    const det = e1.nx * e2.ny - e2.nx * e1.ny;
    if (Math.abs(det) < 1e-12) return { vx: 0, vy: 0 };
    return {
      vx: (e1.speed * e2.ny - e2.speed * e1.ny) / det,
      vy: (e1.nx * e2.speed - e2.nx * e1.speed) / det,
    };
  }

  function makeVertex(x, y, prevEdge, nextEdge) {
    const v = velocity(prevEdge, nextEdge);
    return { x, y, vx: v.vx, vy: v.vy, prevEdge, nextEdge };
  }
  function refresh(loop) {
    for (const v of loop.verts) {
      const vel = velocity(v.prevEdge, v.nextEdge);
      v.vx = vel.vx;
      v.vy = vel.vy;
    }
  }

  let loops = [
    {
      verts: points.map((p, i) =>
        makeVertex(p.x, p.y, (i - 1 + n) % n, i),
      ),
    },
  ];

  let t = 0; // magasság az eresz fölött

  function findEvent(loop) {
    const verts = loop.verts;
    const m = verts.length;
    let best = null;
    const consider = (ev) => {
      if (!best || ev.dt < best.dt - 1e-12) best = ev;
    };
    // Szakasz-összeomlás
    for (let i = 0; i < m; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % m];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) {
        consider({ type: 'collapse', dt: 0, index: i });
        continue;
      }
      const closing = -(((b.vx - a.vx) * dx + (b.vy - a.vy) * dy) / len);
      if (closing > 1e-12) {
        consider({ type: 'collapse', dt: len / closing, index: i });
      }
    }
    // Osztódás: homorú csúcs nekimegy egy nem szomszédos szakasznak
    for (let i = 0; i < m; i++) {
      const v = verts[i];
      const prev = verts[(i - 1 + m) % m];
      const next = verts[(i + 1) % m];
      const cross =
        (v.x - prev.x) * (next.y - v.y) - (v.y - prev.y) * (next.x - v.x);
      if (cross >= -1e-12) continue; // nem homorú (CCW-nél a reflex negatív)
      for (let j = 0; j < m; j++) {
        if (j === i || j === (i - 1 + m) % m) continue;
        const a = verts[j];
        const b = verts[(j + 1) % m];
        const e = edges[a.nextEdge];
        // n·(v + vv·dt) = n·a + s·dt + (n·(a-v) kezdeti távolság)
        const dist0 = e.nx * (v.x - a.x) + e.ny * (v.y - a.y);
        const rate = e.nx * v.vx + e.ny * v.vy - e.speed;
        if (Math.abs(rate) < 1e-12) continue;
        const dt = -dist0 / rate;
        if (dt <= 1e-9) continue;
        const px = v.x + v.vx * dt;
        const py = v.y + v.vy * dt;
        const ax = a.x + a.vx * dt;
        const ay = a.y + a.vy * dt;
        const bx = b.x + b.vx * dt;
        const by = b.y + b.vy * dt;
        const ex = bx - ax;
        const ey = by - ay;
        const elen2 = ex * ex + ey * ey;
        if (elen2 < 1e-18) continue;
        const u = ((px - ax) * ex + (py - ay) * ey) / elen2;
        if (u <= 1e-7 || u >= 1 - 1e-7) continue;
        consider({ type: 'split', dt, vertexIndex: i, edgeIndex: j });
      }
    }
    return best;
  }

  // Önmagát érintő hurok szétvágása az érintési pontban (szimmetrikus,
  // egyszerre bekövetkező eseményeknél fordul elő).
  function splitSelfTouching() {
    for (let li = 0; li < loops.length; li++) {
      const verts = loops[li].verts;
      const m = verts.length;
      if (m < 4) continue;
      for (let i = 0; i < m; i++) {
        for (let j = i + 2; j < m; j++) {
          if (i === 0 && j === m - 1) continue;
          const a = verts[i];
          const b = verts[j];
          if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-7) continue;
          const aCopy = makeVertex(a.x, a.y, verts[j - 1].nextEdge, a.nextEdge);
          const bCopy = makeVertex(b.x, b.y, verts[(i - 1 + m) % m].nextEdge, b.nextEdge);
          const loopA = [aCopy, ...verts.slice(i + 1, j)];
          const loopB = [bCopy, ...verts.slice(j + 1), ...verts.slice(0, i)];
          loops.splice(li, 1, { verts: loopA }, { verts: loopB });
          refresh(loops[li]);
          refresh(loops[li + 1]);
          return true;
        }
      }
      // Csúcs egy nem szomszédos szakaszon fekszik: ott is vágni kell.
      for (let i = 0; i < m; i++) {
        const v = verts[i];
        for (let j = 0; j < m; j++) {
          if (j === i || j === (i - 1 + m) % m) continue;
          const a = verts[j];
          const b = verts[(j + 1) % m];
          const ex = b.x - a.x;
          const ey = b.y - a.y;
          const elen2 = ex * ex + ey * ey;
          if (elen2 < 1e-18) continue;
          const u = ((v.x - a.x) * ex + (v.y - a.y) * ey) / elen2;
          if (u <= 1e-7 || u >= 1 - 1e-7) continue;
          const px = a.x + ex * u;
          const py = a.y + ey * u;
          if (Math.hypot(v.x - px, v.y - py) > 1e-7) continue;
          const hitEdge = a.nextEdge;
          const p1 = makeVertex(v.x, v.y, hitEdge, v.nextEdge);
          const p2 = makeVertex(v.x, v.y, v.prevEdge, hitEdge);
          const loopA = [p1];
          for (let k = (i + 1) % m; ; k = (k + 1) % m) {
            loopA.push(verts[k]);
            if (k === j) break;
          }
          const loopB = [p2];
          for (let k = (j + 1) % m; k !== i; k = (k + 1) % m) {
            loopB.push(verts[k]);
          }
          loops.splice(li, 1, { verts: loopA }, { verts: loopB });
          refresh(loops[li]);
          refresh(loops[li + 1]);
          return true;
        }
      }
    }
    return false;
  }

  let guard = 0;
  while (loops.length > 0 && guard++ < 10000) {
    if (splitSelfTouching()) continue;
    // Terminális hurkok (2 csúcs = gerincszakasz, 1 csúcs = csúcs)
    let removedTerminal = false;
    loops = loops.filter((loop) => {
      if (loop.verts.length === 2) {
        const [a, b] = loop.verts;
        addGraphEdge(
          addNode(a.x, a.y, eaveHeight + t),
          addNode(b.x, b.y, eaveHeight + t),
          'ridge',
        );
        removedTerminal = true;
        return false;
      }
      if (loop.verts.length < 2) {
        removedTerminal = true;
        return false;
      }
      return true;
    });
    if (loops.length === 0) break;
    if (removedTerminal) continue;

    let best = null;
    let bestLoop = null;
    for (const loop of loops) {
      const ev = findEvent(loop);
      if (ev && (!best || ev.dt < best.dt - 1e-12)) {
        best = ev;
        bestLoop = loop;
      }
    }
    if (!best) break;

    const dt = Math.max(0, best.dt);
    if (options.debug) options.debug({t, dt, type: best.type, loops: loops.map(l=>l.verts.map(v=>[+v.x.toFixed(3),+v.y.toFixed(3),v.prevEdge,v.nextEdge]))});
    if (dt > EPS) {
      for (const loop of loops) {
        for (const v of loop.verts) {
          const k1 = addNode(v.x, v.y, eaveHeight + t);
          v.x += v.vx * dt;
          v.y += v.vy * dt;
          const k2 = addNode(v.x, v.y, eaveHeight + t + dt);
          addGraphEdge(k1, k2, 'skeleton');
        }
      }
      t += dt;
    }

    const verts = bestLoop.verts;
    const m = verts.length;
    if (best.type === 'collapse') {
      const i = best.index;
      const a = verts[i];
      const b = verts[(i + 1) % m];
      const merged = makeVertex(
        (a.x + b.x) / 2,
        (a.y + b.y) / 2,
        a.prevEdge,
        b.nextEdge,
      );
      const rest = [];
      for (let k = 0; k < m; k++) {
        if (k === i) rest.push(merged);
        else if (k !== (i + 1) % m) rest.push(verts[k]);
      }
      bestLoop.verts = rest;
      refresh(bestLoop);
    } else {
      // Osztódás
      const vi = best.vertexIndex;
      const ai = best.edgeIndex;
      const v = verts[vi];
      const a = verts[ai];
      const hitEdge = a.nextEdge;
      const p1 = makeVertex(v.x, v.y, hitEdge, v.nextEdge);
      const p2 = makeVertex(v.x, v.y, v.prevEdge, hitEdge);
      const loop1 = [p1];
      for (let k = (vi + 1) % m; ; k = (k + 1) % m) {
        loop1.push(verts[k]);
        if (k === ai) break;
      }
      const loop2 = [p2];
      for (let k = (ai + 1) % m; k !== vi; k = (k + 1) % m) {
        loop2.push(verts[k]);
      }
      const idx = loops.indexOf(bestLoop);
      loops.splice(
        idx,
        1,
        { verts: loop1 },
        { verts: loop2 },
      );
      refresh(loops[idx]);
      refresh(loops[idx + 1]);
    }
  }

  // Lapok kinyerése a skeleton gráfból (irányított élbejárás, lap balra).
  const outgoing = new Map();
  const directed = [];
  for (const e of graphEdges) {
    directed.push({ from: e.from, to: e.to, kind: e.kind, edgeIndex: e.edgeIndex });
    directed.push({ from: e.to, to: e.from, kind: e.kind, edgeIndex: e.edgeIndex });
  }
  for (const d of directed) {
    const a = nodes.get(d.from);
    const b = nodes.get(d.to);
    d.angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (!outgoing.has(d.from)) outgoing.set(d.from, []);
    outgoing.get(d.from).push(d);
  }
  for (const list of outgoing.values()) list.sort((p, q) => p.angle - q.angle);

  const visited = new Set();
  const faces = [];
  for (const start of directed) {
    if (visited.has(start)) continue;
    const walk = [];
    let current = start;
    let ok = true;
    for (let step = 0; step <= directed.length; step++) {
      if (visited.has(current)) {
        ok = current === start && walk.length >= 3;
        break;
      }
      visited.add(current);
      walk.push(current);
      const outs = outgoing.get(current.to) || [];
      if (outs.length === 0) {
        ok = false;
        break;
      }
      const reverse = Math.atan2(
        nodes.get(current.from).y - nodes.get(current.to).y,
        nodes.get(current.from).x - nodes.get(current.to).x,
      );
      // A visszafelé iránytól óramutató járásával megegyezően következő él
      // tartja a lapot bal oldalt.
      let nextEdge = outs[outs.length - 1];
      for (const o of outs) {
        if (o.angle < reverse - 1e-12) nextEdge = o;
        else break;
      }
      current = nextEdge;
      if (current === start) break;
    }
    if (!ok || walk.length < 3) continue;
    const pts = walk.map((d) => nodes.get(d.from));
    const area2 = signedArea(pts);
    if (area2 <= 1e-9) continue; // külső lap vagy degenerált
    let edgeIndex = null;
    for (const d of walk) {
      if (d.kind === 'eave') {
        // Csak az eredeti CCW irányú ereszél jelöli a lapot.
        const e = edges[d.edgeIndex];
        const from = nodes.get(d.from);
        if (Math.hypot(from.x - e.a.x, from.y - e.a.y) < 1e-6) {
          edgeIndex = d.edgeIndex;
          break;
        }
      }
    }
    if (edgeIndex === null) {
      // Illesszük a lapot ahhoz a síkhoz, amelyik a legjobban fedi.
      let bestErr = Infinity;
      for (const e of edges) {
        if (e.gable) continue;
        const tan = Math.tan((e.pitch * Math.PI) / 180);
        let err = 0;
        for (const p of pts) {
          const dist = e.nx * (p.x - e.a.x) + e.ny * (p.y - e.a.y);
          err += Math.abs(p.z - (eaveHeight + tan * dist));
        }
        if (err < bestErr) {
          bestErr = err;
          edgeIndex = e.index;
        }
      }
    }
    // 3D terület (Newell)
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      nx += (p.y - q.y) * (p.z + q.z);
      ny += (p.z - q.z) * (p.x + q.x);
      nz += (p.x - q.x) * (p.y + q.y);
    }
    faces.push({
      edgeIndex,
      points: pts.map((p) => ({ x: p.x, y: p.y, z: p.z })),
      planArea: area2,
      area: Math.hypot(nx, ny, nz) / 2,
    });
  }

  const ridgeHeight = Math.max(
    eaveHeight,
    ...[...nodes.values()].map((p) => p.z),
  );

  // Ereszkinyúlás: minden lapot a saját síkjában meghosszabbítunk a kifelé
  // eltolt ereszvonalig; a csípő-/vápavonalak meghosszabbítása adja az új sarkokat.
  if (overhang > 0) {
    for (const face of faces) {
      const e = edges[face.edgeIndex];
      if (!e || e.gable || face.points.length < 3) continue;
      const pts = face.points;
      // Az ereszél a lap első két pontja (a -> b).
      const a = pts[0];
      const b = pts[1];
      if (Math.hypot(a.x - e.a.x, a.y - e.a.y) > 1e-6 ||
          Math.hypot(b.x - e.b.x, b.y - e.b.y) > 1e-6) continue;
      const out = { x: -e.nx, y: -e.ny };
      const offA = { x: a.x + out.x * overhang, y: a.y + out.y * overhang };
      const dir = { x: b.x - a.x, y: b.y - a.y };
      const extend = (corner, inner) => {
        // A corner->inner egyenes meghosszabbítása az eltolt ereszvonalig (alaprajzban).
        const hx = corner.x - inner.x;
        const hy = corner.y - inner.y;
        const det = hx * dir.y - hy * dir.x;
        if (Math.abs(det) < 1e-12) {
          return {
            x: corner.x + out.x * overhang,
            y: corner.y + out.y * overhang,
            z: corner.z - overhang * Math.tan((e.pitch * Math.PI) / 180),
          };
        }
        const s = ((offA.x - corner.x) * dir.y - (offA.y - corner.y) * dir.x) / det;
        return {
          x: corner.x + hx * s,
          y: corner.y + hy * s,
          z: corner.z + (corner.z - inner.z) * s,
        };
      };
      const newA = extend(a, pts[pts.length - 1]);
      const newB = extend(b, pts[2]);
      // Oromfalnál a lap az oromfalon túl is kinyúlik (oromkinyúlás).
      const dirLen = Math.hypot(dir.x, dir.y);
      const ux = dir.x / dirLen;
      const uy = dir.y / dirLen;
      if (edges[(e.index - 1 + n) % n].gable) {
        newA.x -= ux * overhang;
        newA.y -= uy * overhang;
        pts[pts.length - 1] = {
          ...pts[pts.length - 1],
          x: pts[pts.length - 1].x - ux * overhang,
          y: pts[pts.length - 1].y - uy * overhang,
        };
      }
      if (edges[(e.index + 1) % n].gable) {
        newB.x += ux * overhang;
        newB.y += uy * overhang;
        pts[2] = { ...pts[2], x: pts[2].x + ux * overhang, y: pts[2].y + uy * overhang };
      }
      face.points = [newA, newB, ...pts.slice(2)];
      face.planArea = Math.abs(signedArea(face.points));
      let nx = 0, ny = 0, nz = 0;
      for (let i = 0; i < face.points.length; i++) {
        const p = face.points[i];
        const q = face.points[(i + 1) % face.points.length];
        nx += (p.y - q.y) * (p.z + q.z);
        ny += (p.z - q.z) * (p.x + q.x);
        nz += (p.x - q.x) * (p.y + q.y);
      }
      face.area = Math.hypot(nx, ny, nz) / 2;
    }
  }

  // Oromfal-profil: a skeleton csomópontjai az oromfal szakaszán, a fal
  // gerincig való feltöltéséhez.
  function gableProfile(e) {
    const pts = [];
    for (const p of nodes.values()) {
      const ex = e.b.x - e.a.x;
      const ey = e.b.y - e.a.y;
      const u = ((p.x - e.a.x) * ex + (p.y - e.a.y) * ey) / (e.len * e.len);
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const px = e.a.x + ex * u;
      const py = e.a.y + ey * u;
      if (Math.hypot(p.x - px, p.y - py) > 1e-7) continue;
      pts.push({ x: p.x, y: p.y, z: p.z, u: u * e.len });
    }
    pts.sort((p, q) => p.u - q.u);
    return pts;
  }

  return {
    points,
    pitches,
    edges: edges.map((e) => ({
      index: e.index,
      a: e.a,
      b: e.b,
      len: e.len,
      pitch: e.pitch,
      gable: e.gable,
      nx: e.nx,
      ny: e.ny,
      profile: e.gable ? gableProfile(e) : null,
    })),
    faces,
    skeletonEdges: graphEdges
      .filter((e) => e.kind !== 'eave')
      .map((e) => ({ a: nodes.get(e.from), b: nodes.get(e.to), kind: e.kind })),
    ridgeHeight,
    roofArea: faces.reduce((s, f) => s + f.area, 0),
    planArea: Math.abs(signedArea(points)),
  };
}
